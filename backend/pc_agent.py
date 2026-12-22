"""PC Agent — Hands (laptop client), test setup.

Usage on the Owner's Windows laptop:
  pip install -r requirements.txt
  set PC_AGENT_WORKER_URL=https://pc-agent-office.<owner>.workers.dev
  set PC_AGENT_OWNER_TOKEN=<token from the Owner — never in a file>
  python pc_agent.py --command "open WhatsApp"
  python pc_agent.py --dictate          # speak -> clean English typing
  python pc_agent.py --queue            # show the command queue
  python pc_agent.py --quota            # free-limit meter
  python pc_agent.py --stop <task_id>   # "ruk jao"

Rules enforced here (Report Part 2):
- Orders only: the client does nothing unless a command is given.
- Ask before send / delete / pay / post: if the Worker says
  needs_approval, the client PRINTS the preview, asks the Owner, and
  only proceeds on an explicit yes. Drafts only — never sends blind.
- The client stores NO memory: no database, no facts file on the PC.
  Memory lives in D1 database #2 on the server.
- Stop command: --stop, or typing "ruk jao" / "stop" at the prompt.
"""
import argparse
import ast
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

import settings_store
import hands
from hands import (
    click, focus_app, list_running_apps, move_mouse, open_app,
    use_existing_app,
    open_browser_page, open_vscode_folder,
    read_ui_list,
    screenshot, type_text, keep_awake, allow_sleep,
    undo_action, write_file, run_code,
    scroll, right_click, double_click, hotkey, read_file, clipboard_paste,
    create_file, edit_file, delete_file,
)
from voice import log_voice_use, record_wav, speak
import features
import vision

SENSITIVE = {"send", "delete", "pay", "post"}
# Strict allowlist: an AI-planned step can ONLY run one of these actions.
# Anything else (including new/unknown Worker actions) is rejected locally,
# whatever the Worker/brain asks for.
ALLOWED_ACTIONS = frozenset({
    "open_app", "open_vscode_folder", "list_running_apps", "focus_app",
    "use_existing_app",
    "click", "move_mouse", "type",
    "read_ui_list", "screenshot",
    "browse_open", "browse_read", "write_file", "scroll", "right_click",
    "double_click", "hotkey", "read_file", "clipboard_paste", "create_file",
    "edit_file", "delete_file", "write_code", "screen_understand",
    "click_text", "screen_vision", "find_file", "read_document", "browser_task",
    "code_project", "run_tests", "save_shortcut", "list_shortcuts",
    "pc_health", "resume_task", "search_web", "run_code",
})
# Always approval-gated, enforced HERE on the desktop (not trusted to the
# Worker's needs_approval flag): send/delete/pay/post, file deletion, and
# running any code/command.
APPROVAL_ACTIONS = SENSITIVE | {"delete_file", "run_code", "run_tests"}
# Ek hi list hands mein hai (code_project bhi wohi use karta hai).
_EXECUTABLE_SUFFIXES = hands.EXECUTABLE_SUFFIXES
USER_AGENT = "PC-Agent/1.0"

def _redact_response(value, owner_token):
    if isinstance(value, str):
        return settings_store.redact_secrets(value, owner_token)
    if isinstance(value, list):
        return [_redact_response(item, owner_token) for item in value]
    if isinstance(value, dict):
        return {
            settings_store.redact_secrets(key, owner_token):
            _redact_response(item, owner_token)
            for key, item in value.items()
        }
    return value


def connection_credentials():
    return settings_store.load_connection_credentials()


def request(method, path, body=None, timeout=60, *, worker_url=None,
            owner_token=None, authenticated=True):
    if worker_url is None or owner_token is None:
        configured_url, configured_token = connection_credentials()
        worker_url = configured_url if worker_url is None else worker_url
        owner_token = configured_token if owner_token is None else owner_token
    worker_url = settings_store.validate_worker_url(worker_url)
    owner_token = str(owner_token).strip()
    if not str(path).startswith("/") or str(path).startswith("//") or "\\" in str(path):
        raise RuntimeError("Invalid Worker path.")
    if not worker_url or (authenticated and not owner_token):
        raise RuntimeError(
            "PC_AGENT_WORKER_URL and PC_AGENT_OWNER_TOKEN must be set. "
            "Set them in PC Agent Settings or in the user environment.")
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
    if authenticated:
        headers["Authorization"] = "Bearer " + owner_token
    req = urllib.request.Request(
        worker_url + path, data=data, method=method, headers=headers)
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        # Never follow redirects with the owner Bearer token attached.
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as r:
            raw = r.read(2_000_001)
            if len(raw) > 2_000_000:
                raise RuntimeError("Worker reply was too large.")
            return _redact_response(json.loads(raw.decode()), owner_token)
    except urllib.error.HTTPError as e:
        raw_error = e.read().decode(errors="replace")
        # Brain plan invalid (502) exception nahi hai: body mein
        # task_id aur saaf wajah hai, bridge usay failed job banaye,
        # jhoota done kabhi nahi (audit 2026-12-22).
        try:
            parsed_error = json.loads(raw_error)
        except Exception:
            parsed_error = None
        if isinstance(parsed_error, dict) and \
                parsed_error.get("error_code") == "brain_plan_invalid":
            return _redact_response(parsed_error, owner_token)
        body = settings_store.redact_secrets(raw_error[:500], owner_token)
        if e.code == 401:
            raise RuntimeError(
                f"Worker answered HTTP 401 Unauthorized — owner token may be invalid or expired: {body}"
            ) from e
        raise RuntimeError(f"Worker answered HTTP {e.code}: {body}") from e


def _req(method, path, body=None, timeout=60):
    worker_url, owner_token = connection_credentials()
    return request(
        method,
        path,
        body,
        timeout,
        worker_url=worker_url,
        owner_token=owner_token,
    )


def ask_owner(question):
    """Preview + explicit yes. Anything other than yes/no is a no."""
    print(f"\nI am about to do this: {question}")
    answer = input("Proceed? Type YES to continue, anything else to stop: ").strip().lower()
    return answer in ("yes", "y")


def search_web(query):
    """Internet research through the Worker (free DuckDuckGo, no Brain cost
    for this call itself). Returns the top results as plain text."""
    import urllib.parse
    query = str(query or "").strip()
    if not query:
        raise ValueError("search_web needs a search query.")
    response = _req("GET", "/search?q=" + urllib.parse.quote(query))
    results = response.get("results", []) if isinstance(response, dict) else []
    lines = [f"{i}. {r.get('title', '')} — {r.get('url', '')}\n   {r.get('snippet', '')}"
             for i, r in enumerate(results, 1)]
    return {"ok": True, "query": query, "text": "\n".join(lines) or "No results returned."}


def _coords(detail):
    parts = str(detail or "").split(",")
    if len(parts) < 2:
        raise ValueError("coordinates must be 'x,y'")
    x, y = int(parts[0]), int(parts[1])
    if not (-10000 <= x <= 20000 and -10000 <= y <= 20000):
        raise ValueError("coordinates out of range")
    return x, y


_FILE_PATH_KEYS = ("path", "file", "filename", "file_name", "name", "target")
_FILE_CONTENT_KEYS = ("content", "text", "code", "body", "data")
_FILE_OLD_KEYS = ("old", "old_text", "find", "search")
_FILE_NEW_KEYS = ("new", "new_text", "replace", "replacement")


def _normalize_file_path(path):
    """Windows path ke separators theek karo, safety guard se pehle.

    Brain kabhi JSON-escaped path bhejta hai (C:\\\\Users\\\\testing),
    kabhi forward slash (C:/Users/testing). Dono ko single backslash
    par lao taake Windows ko invalid naam na mile (WinError 123).
    Leading UNC (\\\\) waisa hi chhoro — usay guard reject karta hai,
    yahan chhupana nahi hai. Linux/POSIX path (forward slash, drive
    letter nahi) bilkul nahi chhedo.
    """
    text = str(path or "").strip().strip("\"'")
    if re.match(r"^[A-Za-z]:", text):
        text = re.sub(r"\\{2,}", r"\\", text.replace("/", "\\"))
    elif "\\" in text and not text.startswith("\\\\"):
        # Relative Windows path: Documents\\\\testing\\\\hello.py
        text = re.sub(r"\\{2,}", r"\\", text)
    return text


def _spec_from_mapping(spec):
    if not isinstance(spec, dict):
        return None
    out = {}
    for keys, field in ((_FILE_PATH_KEYS, "path"),
                        (_FILE_CONTENT_KEYS, "content"),
                        (_FILE_OLD_KEYS, "old"), (_FILE_NEW_KEYS, "new")):
        for key in keys:
            if spec.get(key) is not None:
                out[field] = str(spec[key])
                break
    if out.get("path"):
        out["path"] = _normalize_file_path(out["path"])
    return out if out.get("path", "").strip() else None


def _looks_like_path(text):
    text = str(text or "").strip().strip("\"'")
    if not text or len(text) > 500 or "\n" in text:
        return False
    if re.search(r"[\\/]", text):
        return True
    return bool(re.fullmatch(r"[\w .()\-]+\.[A-Za-z0-9]{1,12}", text))


def _extract_json_field(text, keys, literal_backslashes=False):
    """Adhooray JSON se bhi field nikaalo, masalan band brace ghayab ho.

    Path ke liye literal_backslashes=True: Windows path mein single
    backslash separator hai, JSON escape nahi. Warna \\testing ka \\t
    tab aur \\runneradmin ka \\r carriage-return ban jata hai aur
    Windows WinError 123 deta hai (CI run #26). Sirf escaped separator
    (\\\\) aur escaped quote kholo, baqi backslash waisa hi rakho.
    Content ke liye aam JSON unescape hi sahi hai (\\n = nayi line).
    """
    for key in keys:
        match = re.search(
            r"[\"']" + re.escape(key) + r"[\"']\s*:\s*\"((?:\\.|[^\"\\])*)\"?",
            text, re.S)
        if match:
            raw = match.group(1)
            if literal_backslashes:
                return re.sub(r'\\(\\|"|/)', r"\1", raw)
            try:
                return json.loads('"' + raw + '"')
            except Exception:
                return raw.replace("\\n", "\n").replace("\\t", "\t") \
                          .replace('\\"', '"').replace("\\\\", "\\")
    return None


def parse_file_spec(detail, step=None):
    """Brain ki file detail har aam format mein samjho.

    Asal ghalti (2026-12-13): create_file ki detail sahi JSON nahi thi,
    parse fail hua, hello.py bani hi nahi. Brain kabhi plain text,
    kabhi adhoora JSON, kabhi path/content alag fields mein bhej deta
    hai. Jo samajh aaye woh chalao; bilkul na samajh aaye to None, aur
    caller Roman Urdu wajah dega, raw English error nahi.
    """
    # 1) path/content step ke alag fields mein.
    if isinstance(step, dict):
        spec = _spec_from_mapping(step)
        if spec:
            return spec
    if isinstance(detail, dict):
        return _spec_from_mapping(detail)
    raw_text = str(detail or "")
    text = raw_text.strip()
    if not text:
        return None
    # Code fence hatao: ```json ... ```
    fence = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, re.S | re.I)
    if fence:
        text = fence.group(1).strip()
    # 2) Sahi JSON, ya JSON ke baad fazool text.
    for candidate in (text, text[text.find("{"):text.rfind("}") + 1]
                      if "{" in text and "}" in text else ""):
        if not candidate:
            continue
        try:
            spec = _spec_from_mapping(json.loads(candidate))
            if spec:
                return spec
        except Exception:
            pass
        # 3) Python dict jaisa single-quote format.
        try:
            spec = _spec_from_mapping(ast.literal_eval(candidate))
            if spec:
                return spec
        except Exception:
            pass
    # 4) Adhoora JSON: path/content regex se. Path literal rakho,
    # warna \testing ka \t tab ban kar Windows par fail hota hai.
    path = _extract_json_field(text, _FILE_PATH_KEYS,
                               literal_backslashes=True)
    if path and _looks_like_path(path):
        spec = {"path": _normalize_file_path(path)}
        for keys, field in ((_FILE_CONTENT_KEYS, "content"),
                            (_FILE_OLD_KEYS, "old"), (_FILE_NEW_KEYS, "new")):
            value = _extract_json_field(text, keys)
            if value is not None:
                spec[field] = value
        return spec
    # 5) Label wala plain text: "path: X" phir "content:" ke baad sab.
    labelled = re.match(
        r"(?:path|file|filename)\s*[:=]\s*(.+?)\s*\n"
        r"(?:content|text|code)\s*[:=]\s*\n?(.*)\Z", text, re.S | re.I)
    if labelled and _looks_like_path(labelled.group(1)):
        content = labelled.group(2)
        if raw_text.endswith("\n") and content and not content.endswith("\n"):
            content += "\n"
        return {"path": _normalize_file_path(labelled.group(1)),
                "content": content}
    # 6) Pehli line path, baqi content. Ya sirf path (khaali file).
    first, _, rest = text.partition("\n")
    if _looks_like_path(first):
        if raw_text.endswith("\n") and rest and not rest.endswith("\n"):
            rest += "\n"
        return {"path": _normalize_file_path(first), "content": rest}
    # 7) "path | content" ya "path :: content".
    for sep in ("|", "::"):
        if sep in text:
            left, _, right = text.partition(sep)
            if _looks_like_path(left):
                return {"path": _normalize_file_path(left),
                        "content": right.strip()}
    return None


def _file_error(action, spec, exc=None):
    """User ko Roman Urdu wajah, raw technical error sirf andar ke log mein."""
    name = os.path.basename(str((spec or {}).get("path", "")).strip()) \
        or "file"
    raw = str(exc or "")
    if isinstance(exc, FileExistsError) or "already exists" in raw:
        msg = (f"yaar {name} pehle se mojood hai aur us ka content "
               "alag hai, is liye maine usay chhera nahi.")
    elif "protected" in raw or "not allowed" in raw:
        msg = f"yaar {name} mehfooz jagah par hai, wahan likhna mana hai."
    elif "too large" in raw:
        msg = f"yaar {name} ka content bohat bara hai, file nahi ban saki."
    elif "not found" in raw and action == "edit_file":
        msg = (f"yaar {name} mein woh purana text nahi mila jo badalna "
               "tha, is liye koi tabdeeli nahi hui.")
    elif isinstance(exc, (PermissionError, OSError)):
        msg = (f"yaar {name} nahi ban saki, Windows ne us jagah likhne "
               "se roka hai.")
    else:
        msg = (f"yaar {name} nahi ban saki, file ka path ya content "
               "sahi nahi aaya tha.")
    return {"ok": False, "action": action, "error": msg,
            "error_detail": raw or "unparseable file detail"}


def _run_file_step(action, detail, step):
    spec = parse_file_spec(detail, step)
    if not spec:
        return _file_error(action, None)
    try:
        if action == "create_file":
            result = create_file(spec["path"], spec.get("content", ""))
        elif action == "edit_file" and "old" in spec:
            result = edit_file(spec["path"], spec["old"],
                               spec.get("new", ""))
        else:  # write_file, write_code, edit_file baghair old ke
            result = write_file(spec["path"], spec.get("content", ""))
    except Exception as exc:  # noqa: BLE001 — wajah Roman Urdu mein
        return _file_error(action, spec, exc)
    # Verify: file asal mein hai aur content wohi hai jo likha tha.
    # Baghair is ke "ho gaya" ka dawa nahi hoga.
    try:
        with open(result["path"], encoding="utf-8") as fh:
            on_disk = fh.read()
        expected = spec.get("content")
        result["verified"] = bool(
            os.path.isfile(result["path"])
            and (expected is None or "old" in spec
                 or on_disk == str(expected)))
    except Exception:
        result["verified"] = False
    if not result["verified"]:
        return _file_error(action, spec,
                           RuntimeError("verify failed: " + result["path"]))
    return result


def _step_target_path(detail, step=None):
    spec = parse_file_spec(detail, step)
    if spec:
        return spec["path"]
    return str(detail or "")


# GUI approval bypass band karo (audit 2026-12-13): pehle sirf
# send/delete/pay/post/delete_file/run_code/run_tests gated thay, lekin
# agent GUI click se "Send"/"Submit"/"Pay" dabaa kar, form submit karke
# ya Enter se message bhej kar wohi kaam baghair approval kar sakta tha.
# Ab hassas label wala GUI click, form submit aur bhejne wala Enter
# bhi approval maangta hai. Coordinate click par element ka naam UI
# list se pehchana jata hai; naam na mile to ye hadd report mein hai.
_SENSITIVE_GUI_RE = re.compile(
    r"\b(send|submit|post|publish|pay|payment|checkout|buy|purchase|"
    r"place order|order now|delete|remove|transfer|confirm|allow|"
    r"install|uninstall|approve|grant access|"
    r"sign in|log in|login|bhejo|bhej do|bhej dein|delete karo|"
    r"mita do|kharido|ada karo)\b", re.I)
_MESSAGING_APPS = ("chrome", "whatsapp", "telegram", "gmail", "outlook",
                   "teams", "slack", "discord", "messenger", "edge",
                   "msedge", "browser")


def _sensitive_gui_label(text):
    return bool(_SENSITIVE_GUI_RE.search(str(text or "")))


def _has_newline(text):
    # Beech wala newline bhi Enter hai: "salam\nkaisa" type karte hi
    # pehli line bhej/chala deta hai. Sirf aakhir wala check karna
    # bypass tha (audit Phase 0).
    return "\n" in str(text or "") or "\r" in str(text or "")


def _hotkey_keys(raw):
    return {k.strip().lower() for k in str(raw or "").split("+") if k.strip()}


def _gui_approval_question(action, detail, step, foreground=None):
    """Hassas GUI step ho to approval sawal, warna None.

    foreground: samne wali window {process, title} ya None. Plain
    type/hotkey/paste kisi app ka naam nahi batata, is liye shell
    pehchan samne wali window se hoti hai — cmd/PowerShell samne
    ho to type karna shell command likhna hai."""
    fg_shell = bool(foreground) and hands.is_shell_window(
        foreground.get("process"), foreground.get("title"))
    fg_name = (foreground or {}).get("title") or \
        (foreground or {}).get("process") or "terminal"
    if action == "click_text" and _sensitive_gui_label(detail):
        return f"screen par '{detail}' dabana hai, ye hassas kaam hai"
    if action == "hotkey":
        keys = _hotkey_keys(detail)
        if keys in ({"ctrl", "v"}, {"shift", "insert"}) and \
                (fg_shell or foreground is None):
            # Terminal mein paste = command chal sakta hai. Samne
            # wali window pehchani na jaye to bhi approval (fail-
            # closed), kyunke paste khud execute kar sakta hai.
            return ("paste karna hai aur samne terminal ho sakta "
                    "hai, paste mein nayi line ho to command foran "
                    "chal jayegi")
        if "delete" in keys:
            return "Delete dabana hai, is se cheez delete ho sakti hai"
        if keys == {"alt", "f4"}:
            return ("Alt+F4 dabana hai, is se samne wali window/app "
                    "band ho jayegi, unsaved kaam ja sakta hai")
        if keys in ({"ctrl", "w"}, {"ctrl", "shift", "w"}):
            return ("Ctrl+W dabana hai, is se tab/window band ho "
                    "jayegi, unsaved kaam ja sakta hai")
        if "enter" in keys:
            if fg_shell:
                return (f"'{fg_name}' mein Enter dabana hai, is se "
                        "shell command chal jayegi")
            return "Enter dabana hai, is se message/form bheja ja sakta hai"
    if action == "type":
        if fg_shell:
            return (f"'{fg_name}' (terminal) mein ye likhna hai: "
                    f"{str(detail)[:300]!r} — ye shell command ban "
                    "sakta hai")
        if _has_newline(detail):
            return ("text ke andar Enter (nayi line) hai, is se "
                    "message/form bheja ya command chal sakta hai")
    if action == "clipboard_paste" and (fg_shell or foreground is None):
        return (f"'{fg_name}' mein paste karna hai, ye terminal ho "
                "to paste ki nayi line command foran chala degi")
    if action == "right_click" and (fg_shell or foreground is None):
        # Windows Terminal / cmd mein right-click paste karta hai.
        return (f"'{fg_name}' mein right-click karna hai, ye "
                "terminal ho to paste ho kar command chal sakta hai")
    if action == "use_existing_app":
        try:
            spec = json.loads(detail) if isinstance(detail, str) else detail
        except Exception:
            spec = {}
        if isinstance(spec, dict):
            op = str(spec.get("op") or "").lower()
            app = str(spec.get("app") or "")
            shell = hands.is_shell_app(app)
            if op == "click_text" and _sensitive_gui_label(spec.get("text")):
                return (f"{app} mein '{spec.get('text')}' "
                        "dabana hai, ye hassas kaam hai")
            if op == "hotkey":
                keys = _hotkey_keys(spec.get("keys"))
                if shell and keys in ({"ctrl", "v"},
                                      {"shift", "insert"}):
                    return (f"{app} (terminal) mein paste karna hai, "
                            "paste mein nayi line ho to command foran "
                            "chal jayegi")
                if "delete" in keys:
                    return (f"{app} mein Delete dabana hai, is se "
                            "cheez delete ho sakti hai")
                if keys == {"alt", "f4"}:
                    return (f"{app} mein Alt+F4 dabana hai, is se "
                            "window/app band ho jayegi")
                if keys in ({"ctrl", "w"}, {"ctrl", "shift", "w"}):
                    return (f"{app} mein Ctrl+W dabana hai, is se "
                            "tab/window band ho jayegi")
                if "enter" in keys and shell:
                    return (f"{app} (terminal) mein Enter dabana hai, "
                            "is se shell command chal jayegi")
                if "enter" in keys and any(
                        a in app.lower() for a in _MESSAGING_APPS):
                    return (f"{app} mein Enter dabana hai, "
                            "is se message bheja ja sakta hai")
            if op == "type":
                if shell:
                    return (f"{app} (terminal) mein ye likhna hai: "
                            f"{str(spec.get('text') or '')[:300]!r} — "
                            "ye shell command ban sakta hai")
                if _has_newline(spec.get("text")):
                    return ("text ke andar Enter (nayi line) hai, is "
                            "se message/form bheja ya command chal "
                            "sakta hai")
    if action == "browser_task":
        try:
            spec = json.loads(detail) if isinstance(detail, str) else detail
        except Exception:
            spec = {}
        if isinstance(spec, dict):
            if spec.get("submit_text"):
                return (f"form submit karna hai "
                        f"('{spec.get('submit_text')}')")
            if spec.get("action") == "click" and \
                    _sensitive_gui_label(spec.get("text")):
                return f"web page par '{spec.get('text')}' dabana hai"
            for label in (spec.get("fields") or {}):
                if re.search(r"password|card|payment|cvv|otp|pin",
                             str(label), re.I):
                    return f"form mein hassas field '{label}' bharna hai"
    return None


def _click_target_label(x, y, ui_items=None):
    """Coordinate par kaun sa element hai, naam UI list se. Na mile
    to khaali string (approval gate naam par chalta hai).

    Pehle bounds: point jis element ke andar hai wohi asal target
    hai — bara "Send" button kinare se click ho to center door
    honay par bhi pakda jaye. Overlap ho to hassas label ko
    tarjeeh (fail-safe). Bounds na hon (purani list) to center se
    qareeb tareen element, 40px ke andar."""
    items = ui_items
    if items is None:
        try:
            items = read_ui_list().get("items", [])
        except Exception:
            return ""
    item = _click_target_item(x, y, items)
    return str(item.get("name") or "") if item else ""


# Bina naam walay (icon-only) controls: Send/Confirm/Allow jaisa
# kaam icon se bhi ho sakta hai, naam na ho to gate andha tha
# (audit 2026-12-22). In types par bina naam = approval lazmi.
_ICON_ONLY_TYPES = {"button", "menuitem", "tabitem", "splitbutton",
                    "hyperlink", "listitem", "treeitem", "checkbox",
                    "radiobutton", "menu"}


def _click_target_item(x, y, ui_items=None):
    """Coordinate par asal element (poora dict) ya None. Overlap
    ho to hassas label, phir bina-naam button, phir sab se chhota
    element (fail-safe tarjeeh)."""
    items = ui_items
    if items is None:
        try:
            items = read_ui_list().get("items", [])
        except Exception:
            return None
    containing = []
    for item in items or []:
        if not hands.item_usable(item):
            continue
        try:
            left, top = int(item["left"]), int(item["top"])
            right, bottom = int(item["right"]), int(item["bottom"])
        except Exception:
            continue
        if left <= x <= right and top <= y <= bottom:
            containing.append(
                (max(1, (right - left) * (bottom - top)), item))
    if containing:
        sensitive = [c for c in containing
                     if _sensitive_gui_label(c[1].get("name"))]
        if sensitive:
            return min(sensitive, key=lambda c: c[0])[1]
        icon_only = [c for c in containing
                     if not str(c[1].get("name") or "").strip()
                     and str(c[1].get("type") or "").strip().lower()
                     in _ICON_ONLY_TYPES]
        if icon_only:
            return min(icon_only, key=lambda c: c[0])[1]
        return min(containing, key=lambda c: c[0])[1]
    best, best_dist = None, None
    for item in items or []:
        if not hands.item_usable(item):
            continue
        try:
            dist = abs(int(item["x"]) - x) + abs(int(item["y"]) - y)
        except Exception:
            continue
        if dist <= 40 and (best_dist is None or dist < best_dist):
            best, best_dist = item, dist
    return best


def _matched_label_question(requested, items, foreground_handle=None,
                            app=""):
    """Asal matched label par approval gate (audit 2026-12-22):
    requested "message" se "Send message" dabay ya "now" se
    "Pay now", to gate requested text nahi, asal label dekhega.
    Wohi selection jo click karega (foreground pehle), taake gate
    aur click ek hi element par hon."""
    item = hands.select_label_match(items, requested,
                                    foreground_handle)
    if not item:
        return None
    label = str(item.get("name") or "")
    if _sensitive_gui_label(label):
        where = ("%s mein " % app) if app else "screen par "
        return (f"{where}'{label}' dabana hai, ye hassas kaam hai")
    return None


_FOREGROUND_UNSET = object()


def do_step(step, approval_callback=None, stop_event=None,
            _ui_items=None, _foreground_window=_FOREGROUND_UNSET):
    """Do ONE Brain step, then return the new screen state (UI list).

    Desktop-side enforcement, independent of the Worker: strict action
    allowlist, approval for sensitive actions, stop check before running.
    """
    if not isinstance(step, dict):
        return {"ok": False, "action": "", "error": "invalid step"}
    action = str(step.get("action", "")).strip().lower()
    detail = step.get("detail", "")
    if detail is None:
        detail = ""
    if not isinstance(detail, str):
        detail = json.dumps(detail)
    if len(detail) > 500_000:
        return {"ok": False, "action": action, "error": "step detail too large"}
    if action not in ALLOWED_ACTIONS:
        return {"ok": False, "action": action,
                "error": f"action not allowed: {action or '(empty)'}"}
    if stop_event is not None and stop_event.is_set():
        return {"ok": False, "action": action, "stopped_by_owner": True,
                "error": "stopped by Owner"}
    needs_approval = action in APPROVAL_ACTIONS
    # Plain type/hotkey/paste/right-click app ka naam nahi batata:
    # samne wali window shell ho to ye shell command hai. Sirf in
    # actions par foreground parho, har step par nahi.
    foreground = _foreground_window
    if foreground is _FOREGROUND_UNSET:
        foreground = hands.foreground_window() if action in (
            "type", "hotkey", "clipboard_paste", "right_click",
            "click_text", "use_existing_app") else None
    fg_handle = foreground.get("handle") \
        if isinstance(foreground, dict) else None
    gui_question = _gui_approval_question(action, detail, step,
                                          foreground=foreground)
    if gui_question:
        needs_approval = True
    # click_text/use_existing_app click_text: gate asal matched
    # label par, sirf requested text par nahi ("message" ->
    # "Send message", "now" -> "Pay now" bypass band).
    _gate_items = _ui_items
    if action in ("click_text", "use_existing_app") \
            and not gui_question:
        requested, app_name = "", ""
        if action == "click_text":
            requested = detail.strip()
        else:
            try:
                _spec = json.loads(detail) \
                    if isinstance(detail, str) else detail
            except Exception:
                _spec = {}
            if isinstance(_spec, dict) \
                    and str(_spec.get("op") or "").lower() \
                    == "click_text":
                requested = str(_spec.get("text") or "").strip()
                app_name = str(_spec.get("app") or "")
        if requested and not _sensitive_gui_label(requested):
            if _gate_items is None:
                try:
                    _gate_items = read_ui_list().get("items", [])
                except Exception:
                    _gate_items = []
            pool = _gate_items
            if app_name:
                mine = [i for i in pool or []
                        if app_name.lower()
                        in str(i.get("window") or "").lower()
                        or app_name.lower()
                        in str(i.get("process") or "").lower()]
                if mine:
                    pool = mine
            matched_q = _matched_label_question(
                requested, pool, fg_handle, app=app_name)
            if matched_q:
                gui_question = matched_q
                needs_approval = True
    if action in ("click", "right_click", "double_click"):
        try:
            _x, _y = _coords(detail)
            _item = _click_target_item(_x, _y, _ui_items)
        except Exception:
            _item = None
        if _item:
            _label = str(_item.get("name") or "")
            block = hands._window_block_reason(
                _item.get("window_handle"))
            if block:
                return {"ok": False, "action": action,
                        "error": block}
            if _label and _sensitive_gui_label(_label):
                gui_question = (f"screen par '{_label}' dabana hai, "
                                "ye hassas kaam hai")
                needs_approval = True
            elif not _label.strip() and str(
                    _item.get("type") or "").strip().lower() \
                    in _ICON_ONLY_TYPES:
                # Icon-only button: naam nahi, kaam hassas ho
                # sakta hai (Send/Confirm/Allow icon). Approval
                # ke baghair nahi dabega.
                gui_question = (
                    "screen par bina naam wala button (icon) dabana "
                    "hai, ye Send/Confirm jaisa hassas kaam ho "
                    "sakta hai")
                needs_approval = True
    if action == "edit_file":
        # edit_file bina "old" ke poori file overwrite/truncate
        # kar deta tha, approval bhi nahi (audit Raasta 1).
        # Purana text badalna aam kaam hai, poori file badalna
        # approval maangta hai.
        _spec = parse_file_spec(detail, step)
        if _spec and "old" not in _spec and not gui_question:
            gui_question = (
                "edit_file: '%s' ki poori file naye content se "
                "badal jayegi (purana content mit jayega)"
                % _spec.get("path", "file"))
            needs_approval = True
    if action in ("write_file", "create_file", "edit_file", "write_code"):
        # Ordinary document/code writes keep the Owner's no-prompt rule, but
        # writing an executable/script (persistence risk) always asks.
        if hands.is_executable_path(_step_target_path(detail, step)):
            # Approval sawal mein asal file ka naam lazmi (phone par
            # bhi yehi jata hai): sirf action/detail JSON ho to lambi
            # content ke peeche file naam chhup sakta tha.
            gui_question = (
                "%s: chalane wali (executable/script) file likhni "
                "hai: %s" % (action, _step_target_path(detail, step)))
            needs_approval = True
    approved_executable = False
    if action == "code_project":
        # code_project bhi create_file wala usool: executable/script
        # file project ke andar ho to approval lazmi (audit Phase 0
        # — pehle .bat/.ps1 baghair approval ban jati thi).
        executable_files = [name for name
                            in features.code_project_files(detail)
                            if hands.is_executable_path(name)]
        if executable_files:
            gui_question = ("project mein chalane wali "
                            "(executable/script) file likhni hai: "
                            + ", ".join(executable_files[:10])
                            + (" aur %d mazeed" % (len(executable_files) - 10)
                               if len(executable_files) > 10 else ""))
            needs_approval = True
    if needs_approval:
        ask = approval_callback or ask_owner
        if action == "delete_file":
            question = f"delete this file: {_step_target_path(detail, step)}"
        elif action in ("run_code", "run_tests"):
            # Shell command asal shakal mein sawal mein lazmi, taake
            # phone/desktop par owner andha approve na kare.
            command_text = detail
            if action == "run_tests":
                try:
                    spec = json.loads(detail)
                except Exception:
                    spec = None
                if isinstance(spec, dict):
                    command_text = str(spec.get("command")
                                       or "python -m pytest -q")
                    if spec.get("path"):
                        command_text += " (folder: %s)" % spec["path"]
            question = f"{action}: ye command chalani hai: {command_text}"
        else:
            question = gui_question or f"{action}: {detail}"
        if not ask(question[:2000]):
            return {"ok": False, "action": action, "stopped_by_owner": True}
        # Approval ke dauran Stop aa gaya ho to approved step bhi na chale.
        if stop_event is not None and stop_event.is_set():
            return {"ok": False, "action": action, "stopped": True,
                    "error": "stopped by Owner"}
        approved_executable = True
    if action == "open_app":
        # detail: plain naam, ya JSON {"name": "...", "new_window": true}
        # nayi window sirf tab jab owner wazeh kahe; warna khuli app reuse.
        try:
            spec = json.loads(detail)
        except Exception:
            spec = None
        if isinstance(spec, dict):
            result = open_app(spec.get("name", ""),
                              new_window=bool(spec.get("new_window")),
                              url=spec.get("url"))
        else:
            result = open_app(detail)
    elif action == "list_running_apps":
        result = list_running_apps()
    elif action == "focus_app":
        result = focus_app(detail)
    elif action == "use_existing_app":
        # Khuli app (maslan Chrome) user se control le kar usi window
        # mein kaam; nayi copy kabhi nahi. Approval nahi: user ne khud
        # "is ko use karo" kaha hota hai, hassas kaam phir bhi gated hai.
        result = use_existing_app(detail, stop_event=stop_event)
    elif action == "open_vscode_folder":
        result = open_vscode_folder(detail)
    elif action == "click":
        x, y = _coords(detail)
        result = click(x, y)
    elif action == "move_mouse":
        x, y = _coords(detail)
        result = move_mouse(x, y)
    elif action == "type":
        if len(detail) > 10000:
            return {"ok": False, "action": action, "error": "typed text too long"}
        result = type_text(detail, stop_event=stop_event)
    elif action == "read_ui_list":
        result = read_ui_list()
    elif action == "screenshot":
        result = screenshot(detail or "screenshot.png")
    elif action == "browse_open":
        result = open_browser_page(detail)
    elif action == "browse_read":
        result = open_browser_page(detail)
    elif action == "write_file":
        result = _run_file_step(action, detail, step)
    elif action == "scroll":
        parts = (detail or "0").split(",")
        if len(parts) == 3:
            result = scroll(int(parts[2]), int(parts[0]), int(parts[1]))
        else:
            result = scroll(int(parts[0]))
    elif action == "right_click":
        x, y = _coords(detail)
        result = right_click(x, y)
    elif action == "double_click":
        x, y = _coords(detail)
        result = double_click(x, y)
    elif action == "hotkey":
        result = hotkey(detail)
    elif action == "read_file":
        result = read_file(detail)
    elif action == "clipboard_paste":
        result = clipboard_paste()
    elif action == "create_file":
        result = _run_file_step(action, detail, step)
    elif action == "edit_file":
        result = _run_file_step(action, detail, step)
    elif action == "delete_file":
        try:
            target = json.loads(detail).get("path", detail)
        except Exception:
            target = detail
        result = delete_file(target)
    elif action == "write_code":
        # Writing code is a file write: allowed without a permission prompt
        # under the Owner's 2026-12-09 rule; only file DELETE needs approval.
        result = _run_file_step(action, detail, step)
    elif action == "screen_understand":
        result = features.screen_understand(query=detail)
    elif action == "screen_vision":
        # EK screenshot Gemini vision se (Worker ke zariye). Sirf dekhna
        # hai, approval nahi; hassas click is ke baad bhi gated hai.
        try:
            spec = json.loads(detail) if detail.strip().startswith("{") else {}
        except Exception:
            spec = {}
        if not isinstance(spec, dict):
            spec = {}
        result = vision.ask_vision(
            spec.get("mode") or ("locate" if spec.get("target") else "describe"),
            question=spec.get("question") or (detail if not spec else ""),
            target=spec.get("target") or "")
    elif action == "click_text":
        # Approval ke baad screen badal sakti hai: gate walay items
        # sirf tab istemal karo jab approval hua hi nahi.
        result = features.click_text(
            detail,
            _items=None if needs_approval else (_gate_items or None),
            _foreground_handle=fg_handle)
    elif action == "find_file":
        result = features.find_file(detail)
    elif action == "read_document":
        result = features.read_document(detail)
    elif action == "browser_task":
        try: spec=json.loads(detail)
        except Exception: spec={"url":detail}
        result = features.browser_task(spec)
    elif action == "code_project":
        result = features.code_project(
            detail, allow_executable=approved_executable)
    elif action == "run_tests":
        result = features.run_tests(detail, stop_event=stop_event)
    elif action == "save_shortcut":
        spec=json.loads(detail); result=features.save_shortcut(spec["name"],spec["command"])
    elif action == "list_shortcuts":
        result = features.list_shortcuts()
    elif action == "pc_health":
        result = features.pc_health()
    elif action == "resume_task":
        cp=features.load_checkpoint()
        result={"ok":bool(cp),"checkpoint":cp,"error":None if cp else "No unfinished task saved."}
    elif action == "search_web":
        result = search_web(detail)
    elif action == "run_code":
        result = run_code(detail, stop_event=stop_event)
    else:
        return {"ok": False, "action": action, "error": f"unknown action: {action}"}
    # Screen loop (Report Part 7, Step 5): after every action, return the
    # new UI list — unless the step itself was the UI list.
    if action not in ("read_ui_list","screen_understand","screen_vision","find_file","read_document","pc_health","list_shortcuts","resume_task","list_running_apps"):
        try:
            result["screen"] = read_ui_list()
        except Exception as e:  # noqa: BLE001 — screen read is best-effort
            result["screen_error"] = str(e)
    return result


def run_command(command, source="laptop"):
    started = time.time()
    try:
        keep_awake()
    except Exception as e:  # noqa: BLE001 — off Windows, keep-awake is unavailable
        print(f"NOTE: keep_awake unavailable here ({e}); continuing — Worker part is still testable.")
    try:
        reply = _req("POST", "/command", {"command": command, "source": source})
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"Worker call failed: {e}", "elapsed_s": round(time.time() - started, 2)}
    task_id = reply.get("task_id", "")
    plan = reply.get("plan", {})
    steps = plan.get("steps", [])
    print(f"Task {task_id} — Brain reply: {plan.get('reply', '')}")
    if reply.get("memories"):
        print("Memories used:", reply["memories"])
    if reply.get("needs_approval"):
        print("NOTE: this plan contains a sensitive step. It will pause for approval.")
    done, failures = [], []
    for i, step in enumerate(steps, 1):
        print(f"Step {i}/{len(steps)}: {step}")
        try:
            result = do_step(step)
        except Exception as e:  # noqa: BLE001
            result = {"ok": False, "error": str(e)}
        if result.get("stopped_by_owner"):
            failures.append({"step": step, "reason": "stopped by Owner at approval"})
            break
        if result.get("ok"):
            done.append(step)
        else:
            failures.append({"step": step, "reason": result.get("error", "failed")})
            break  # stop on first failure; report honestly
    outcome = "done" if not failures else ("stopped" if any(
        f.get("reason", "").startswith("stopped by Owner") for f in failures) else "failed")
    report = {"task_id": task_id, "command": command, "steps_done": done,
              "failures": failures, "outcome": outcome,
              "elapsed_s": round(time.time() - started, 2),
              "reply": plan.get("reply", "")}
    try:
        _req("POST", "/report", {"task_id": task_id, "command": command,
                                 "steps_done": done, "failures": failures,
                                 "outcome": outcome, "reply": plan.get("reply", "")})
    except Exception as e:  # noqa: BLE001
        print(f"WARNING: work report could not be saved to the server: {e}")
    print("\n--- WORK REPORT ---")
    print(json.dumps(report, indent=2))
    return report


def main():
    parser = argparse.ArgumentParser(description="PC Agent — laptop client (test setup)")
    parser.add_argument("--command", help="Command to run, e.g. 'open WhatsApp'")
    parser.add_argument("--quota", action="store_true", help="Show the free-limit meter")
    parser.add_argument("--queue", action="store_true", help="Show the command queue")
    parser.add_argument("--stop", metavar="TASK_ID", help="Stop a running task ('ruk jao')")
    parser.add_argument("--dictate", action="store_true", help="Speak, then type clean English")
    parser.add_argument("--undo-step", metavar="JSON", help="Undo one step, e.g. '{\"action\": \"type\", \"detail\": \"hello\"}' — reversal only where possible")
    parser.add_argument("--enqueue", metavar="COMMAND", help="Add a command to the queue (run later, one by one)")
    parser.add_argument("--run-queue", action="store_true", help="Run queued commands one by one, in order")
    args = parser.parse_args()

    if args.undo_step:
        try:
            step = json.loads(args.undo_step)
        except Exception as e:  # noqa: BLE001
            print(f"Undo needs a JSON step: {e}")
            return 2
        try:
            print(json.dumps(undo_action(step), indent=2))
        except Exception as e:  # noqa: BLE001 — e.g. Undo needs Windows
            print(json.dumps({"ok": False, "error": str(e)}, indent=2))
        return 0
    if args.enqueue:
        print(json.dumps(_req("POST", "/queue", {"command": args.enqueue, "source": "laptop"}), indent=2))
        return 0
    if args.run_queue:
        queued = _req("GET", "/queue").get("queue", [])
        print(f"{len(queued)} queued command(s). Running one by one.")
        for item in queued:
            print(f"\n--- queued #{item['id']}: {item['command']} ---")
            run_command(item["command"], source=item.get("source", "laptop"))
            _req("POST", "/queue/update", {"queue_id": item["id"], "status": "done"})
        return 0

    if args.quota:
        print(json.dumps(_req("GET", "/quota"), indent=2))
        return 0
    if args.queue:
        print(json.dumps(_req("GET", "/queue"), indent=2))
        return 0
    if args.stop:
        print(json.dumps(_req("POST", "/stop", {"task_id": args.stop}), indent=2))
        return 0
    if args.dictate:
        keep_awake()
        wav = record_wav("dictation.wav", seconds=10)
        with open(wav["path"], "rb") as f:
            import urllib.request as u
            boundary = "----pcagent"
            body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"audio\"; "
                    f"filename=\"dictation.wav\"\r\nContent-Type: audio/wav\r\n\r\n").encode() + f.read() + \
                   f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"seconds\"\r\n\r\n10\r\n--{boundary}--\r\n".encode()
            worker_url, owner_token = connection_credentials()
            if not worker_url or not owner_token:
                raise RuntimeError("PC_AGENT_WORKER_URL and PC_AGENT_OWNER_TOKEN must be set.")
            req = u.Request(worker_url + "/voice/stt", data=body, method="POST",
                            headers={"Authorization": "Bearer " + owner_token,
                                     "Content-Type": f"multipart/form-data; boundary={boundary}",
                                     "User-Agent": USER_AGENT})
            try:
                with u.urlopen(req, timeout=60) as r:
                    stt = json.loads(r.read().decode())
            except urllib.error.HTTPError as e:
                message = settings_store.redact_secrets(
                    e.read().decode(errors="replace")[:500], owner_token
                )
                raise RuntimeError(f"Worker answered HTTP {e.code}: {message}") from e
        log_voice_use(10, 1, stt.get("quota"))
        print("Heard:", stt.get("text", ""))
        type_text(stt.get("text", ""))
        return 0
    if args.command:
        if args.command.strip().lower() in ("ruk jao", "stop"):
            print("Stop: no task was running from this client. Use --stop <task_id> for a running task.")
            return 0
        report = run_command(args.command)
        if not report.get("outcome"):
            print(json.dumps(report, indent=2))
        return 0 if report.get("outcome") == "done" else 1
    parser.print_help()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    finally:
        try:
            allow_sleep()
        except Exception:
            pass
