"""PC Agent extra features (free, stdlib-first).

Implemented here so hands.py stays focused on mouse/keyboard:
screen understanding, resume checkpoints, file search + document reading,
browser extract/click/fill, code projects, shortcuts, PC health.
"""
import json, os, re, shutil, subprocess, sys, threading, time, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

HOME = Path.home()
# State lives with settings in %APPDATA%\PC Agent on Windows (survives
# upgrade/uninstall of the program folder; never written into install dir).
_APPDATA = os.environ.get("APPDATA")
STATE_DIR = (Path(_APPDATA) / "PC Agent" / "state") if _APPDATA else HOME / ".pc-agent"
CHECKPOINT = STATE_DIR / "checkpoint.json"
LAST_TASK = STATE_DIR / "last_task.json"
SHORTCUTS = STATE_DIR / "shortcuts.json"
HISTORY = STATE_DIR / "history.json"
HISTORY_CLEAR_PENDING = STATE_DIR / "history_clear_pending.json"
HISTORY_LIMIT = 500
INBOX = HOME / "Downloads" / "PC Agent Inbox"

def _ensure_state():
    STATE_DIR.mkdir(parents=True, exist_ok=True)

# 1 screen understanding -------------------------------------------------
ERROR_WORDS = ("error","failed","cannot","not found","warning","denied","invalid","unable")
def screen_understand(items=None, query=""):
    if items is None:
        import hands; items = hands.read_ui_list().get("items", [])
    q = str(query or "").lower().strip()
    buttons, fields, errors, matches = [], [], [], []
    for it in items:
        name = str(it.get("name") or "").strip(); typ = str(it.get("type") or "")
        if not name: continue
        low = name.lower()
        if any(w in low for w in ERROR_WORDS): errors.append(it)
        if "button" in typ.lower(): buttons.append(it)
        if any(x in typ.lower() for x in ("edit","document","combobox")): fields.append(it)
        if q and q in low: matches.append(it)
    return {"ok": True, "count": len(items), "buttons": buttons[:50],
            "fields": fields[:50], "errors": errors[:20], "matches": matches[:20],
            "summary": f"{len(items)} screen items, {len(buttons)} buttons, {len(fields)} fields, {len(errors)} possible errors."}

def click_text(text):
    found = screen_understand(query=text)["matches"]
    if not found: return {"ok": False, "error": f"Screen par '{text}' naam ka item nahi mila, is liye click nahi hua."}
    # Exact naam pehle: "Send" dhoondte hue "Send feedback" na dab jaye.
    exact = [i for i in found
             if str(i.get("name", "")).strip().lower()
             == str(text).strip().lower()]
    item = (exact or found)[0]
    import hands; return hands.click(item["x"], item["y"]) | {"clicked": item}

# 2 resume ---------------------------------------------------------------
def save_checkpoint(command, steps, done_count, task_id=None):
    _ensure_state()
    data = {"command": command, "steps": steps, "done_count": done_count,
            "task_id": task_id, "saved_at": time.time()}
    CHECKPOINT.write_text(json.dumps(data), encoding="utf-8"); return data

def load_checkpoint():
    try:
        data = json.loads(CHECKPOINT.read_text(encoding="utf-8"))
        if time.time() - float(data.get("saved_at", 0)) > 86400:
            clear_checkpoint(); return None  # stale plans never resume
        return data
    except Exception: return None

def clear_checkpoint():
    try: CHECKPOINT.unlink()
    except FileNotFoundError: pass
    return {"ok": True}

# Awareness: pichlay kaam ka natija disk par, taake app dobara khulay
# to bhi agent ko yaad rahe kaam kahan ruka tha, sifar se shuru na kare.
def save_last_task(command, outcome, answer=""):
    _ensure_state()
    data = {"command": str(command or "")[:500],
            "outcome": str(outcome or "")[:40],
            "answer": str(answer or "")[:500], "saved_at": time.time()}
    LAST_TASK.write_text(json.dumps(data), encoding="utf-8")
    return data

def load_last_task():
    try:
        data = json.loads(LAST_TASK.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None

# Desktop chat history: ASAL SOURCE DATABASE HAI -------------------------
# User hidayat 2026-12-13: history desktop disk par nahi, database mein
# rakho taake agent usay read kar sakay aur seekh sakay. Is liye Worker
# DB (conversation table) asal source hai; ye local file sirf OFFLINE
# CACHE + OUTBOX hai: jo entry DB tak nahi pohanchi woh synced=False ke
# saath yahan rehti hai aur bridge baad mein bhej deta hai (ref dedupe,
# duplicate nahi banta). DB se aayi entries synced=True hoti hain.
_history_lock = threading.Lock()
# Worker ke looksSecret wala hi filter (worker/src/index.js SECRET_RE),
# taake dono jagah ek hi usool ho: secret history mein kabhi save nahi.
_SECRET_RE = re.compile(
    r"(password|passwd|pwd|passcode|token|secret|api[_\s-]?key|otp|"
    r"one[-\s]?time code|pin code|cvv|card number|credit card|"
    r"debit card|bank account|iban|private key|bearer\s|"
    r"sk-[a-z0-9]|ghp_[a-z0-9]|xox[bap]-)", re.I)

def looks_secret(text):
    text = str(text or "")
    if _SECRET_RE.search(text):
        return True
    digits = re.sub(r"[^0-9]", "", text)
    return 13 <= len(digits) <= 19 and bool(
        re.search(r"[0-9][0-9 -]{11,}[0-9]", text))

def _read_history():
    try:
        data = json.loads(HISTORY.read_text(encoding="utf-8"))
        entries = data.get("entries") if isinstance(data, dict) else data
        return [e for e in entries if isinstance(e, dict)] \
            if isinstance(entries, list) else []
    except Exception:
        return []  # file nahi/corrupt hai to khaali history, crash nahi

def _write_history(entries):
    _ensure_state()
    tmp = HISTORY.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"entries": entries[-HISTORY_LIMIT:]}),
                   encoding="utf-8")
    os.replace(tmp, HISTORY)  # atomic: aadhi file kabhi na likhi jaye

def _history_key(entry):
    return (str(entry.get("role") or ""), str(entry.get("source") or ""),
            str(entry.get("kind") or ""),
            " ".join(str(entry.get("text") or "").split()).lower())

def _is_duplicate(entries, entry):
    ref = entry.get("ref")
    for old in entries:
        if ref and old.get("ref") == ref:
            return True
        # Server sync wali copy ka ref alag hota hai (task_id:user) aur
        # local copy ka job:... is liye wohi baat qareebi waqt mein
        # dobara aye to duplicate maano, purani dohrai hui baat nahi.
        if _history_key(old) == _history_key(entry) and abs(
                float(old.get("ts") or 0) - float(entry.get("ts") or 0)) < 600:
            return True
    return False

def append_history(role, text, source="pc", kind="chat", ref=None, ts=None, synced=False, server_id=None):
    """Ek entry history mein. Secret/khaali/duplicate ho to None."""
    text = str(text or "").strip()[:4000]
    if not text or looks_secret(text):
        return None
    entry = {"role": "agent" if role == "agent" else "user",
             "source": "phone" if source == "phone" else "pc",
             "kind": "call" if kind == "call" else "chat",
             "text": text, "ref": str(ref)[:120] if ref else None,
             "synced": bool(synced),
             "server_id": int(server_id) if server_id else None,
             "ts": float(ts) if ts else time.time()}
    with _history_lock:
        entries = _read_history()
        if _is_duplicate(entries, entry):
            return None
        entry["id"] = max([int(e.get("id") or 0) for e in entries],
                          default=0) + 1
        entries.append(entry)
        _write_history(entries)
    return entry

def merge_history(server_messages):
    """Server conversation entries local history mein, duplicate baghair.

    Server band ho to bhi purani guftagu disk se dikhti hai; server wapas
    aye to wohi baatein dobara nahi banti (ref + qareebi-waqt dedupe).
    """
    added = 0
    for msg in server_messages or []:
        if not isinstance(msg, dict):
            continue
        ts = None
        created = str(msg.get("created_at") or "")
        if created:
            try:
                from datetime import datetime, timezone
                ts = datetime.fromisoformat(
                    created.replace("Z", "+00:00")).astimezone(
                        timezone.utc).timestamp()
            except Exception:
                ts = None
        ref = msg.get("ref") or (
            "server:%s" % msg["id"] if msg.get("id") is not None else None)
        if ts and ts <= history_cleared_at():
            continue  # clear ke baad purani DB copy wapas na aye
        if append_history(msg.get("role"), msg.get("text"),
                          source=msg.get("source"), kind=msg.get("kind"),
                          ref=ref, ts=ts, synced=True,
                          server_id=msg.get("id")):
            added += 1
    return added

def load_history(limit=HISTORY_LIMIT):
    with _history_lock:
        entries = _read_history()
    entries.sort(key=lambda e: float(e.get("ts") or 0))
    return entries[-max(1, min(int(limit or HISTORY_LIMIT), HISTORY_LIMIT)):]

def pending_history(limit=100):
    """Outbox: woh entries jo abhi database tak nahi pohanchin."""
    with _history_lock:
        entries = _read_history()
    out = [e for e in entries if not e.get("synced") and e.get("ref")]
    out.sort(key=lambda e: float(e.get("ts") or 0))
    return out[:max(1, min(int(limit or 100), 500))]

def mark_history_synced(ref, server_id=None):
    if not ref:
        return False
    with _history_lock:
        entries = _read_history()
        changed = False
        for e in entries:
            if e.get("ref") == ref and not e.get("synced"):
                e["synced"] = True
                if server_id:
                    e["server_id"] = int(server_id)
                changed = True
        if changed:
            _write_history(entries)
    return changed

def history_cleared_at():
    try:
        data = json.loads((STATE_DIR / "history_clear_pending.json").read_text(encoding="utf-8"))
        return float(data.get("cleared_at") or 0)
    except Exception:
        return 0.0

def history_clear_pending():
    try:
        data = json.loads((STATE_DIR / "history_clear_pending.json").read_text(encoding="utf-8"))
        return bool(data.get("pending"))
    except Exception:
        return False

def set_history_clear_pending(pending, cleared_at=None):
    _ensure_state()
    data = {"pending": bool(pending),
            "cleared_at": float(cleared_at or time.time())}
    (STATE_DIR / "history_clear_pending.json").write_text(json.dumps(data), encoding="utf-8")
    return data

def clear_history():
    """Local cache saaf. DB clear bridge karta hai; offline ho to
    pending tombstone reh jata hai taake purani DB copy merge se wapas
    na aye aur baad mein DB bhi saaf ho jaye."""
    with _history_lock:
        try:
            HISTORY.unlink()
        except FileNotFoundError:
            pass
    return {"ok": True}

# 3 file search + documents ---------------------------------------------
def find_file(query, roots=None, limit=20):
    q = str(query or "").lower().strip()
    if not q: raise ValueError("find_file needs a name or words.")
    roots = roots or [HOME/"Desktop", HOME/"Documents", HOME/"Downloads"]
    hits = []
    for root in roots:
        if not Path(root).exists(): continue
        for dirpath, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if d not in {"node_modules",".git","AppData"}]
            for name in files:
                if q in name.lower():
                    p = Path(dirpath)/name
                    hits.append({"path": str(p), "name": name, "size": p.stat().st_size})
                    if len(hits) >= limit: return {"ok": True, "files": hits}
    return {"ok": True, "files": hits}

def _xml_text(data):
    root = ET.fromstring(data)
    return " ".join(t.strip() for t in root.itertext() if t and t.strip())

def read_document(path, max_chars=12000):
    import hands
    p = Path(hands._guarded_read_path(path)); ext = p.suffix.lower()
    if p.stat().st_size > 25_000_000:
        return {"ok": False, "error": "Document is too large (25 MB limit)."}
    if ext in {".txt",".md",".csv",".json",".py",".js",".html",".log"}:
        text = p.read_text(encoding="utf-8", errors="replace")
    elif ext == ".docx":
        with zipfile.ZipFile(p) as z:
            if z.getinfo("word/document.xml").file_size > 20_000_000: raise ValueError("document too large")
            text = _xml_text(z.read("word/document.xml"))
    elif ext == ".xlsx":
        with zipfile.ZipFile(p) as z:
            parts=[]
            if "xl/sharedStrings.xml" in z.namelist(): parts.append(_xml_text(z.read("xl/sharedStrings.xml")))
            for n in z.namelist():
                if n.startswith("xl/worksheets/sheet"): parts.append(_xml_text(z.read(n)))
            text="\n".join(parts)
    elif ext == ".pdf":
        try:
            from pypdf import PdfReader
            text="\n".join((pg.extract_text() or "") for pg in PdfReader(str(p)).pages)
        except Exception:
            raw=p.read_bytes(); chunks=re.findall(rb"\(([^()]*)\)\s*Tj", raw)
            text=" ".join(c.decode("utf-8","replace") for c in chunks)
            if not text.strip():
                return {"ok": False, "error": "PDF text could not be extracted. Install pypdf or use a text PDF."}
    else:
        return {"ok": False, "error": f"Unsupported document type: {ext}"}
    return {"ok": True, "path": str(p), "text": text[:max_chars], "truncated": len(text)>max_chars}

# 4 browser --------------------------------------------------------------
def browser_task(spec):
    if isinstance(spec, str): spec={"url":spec}
    url=spec.get("url"); action=spec.get("action","read")
    if not url: raise ValueError("browser_task needs url.")
    if action not in ("read","click","fill"): raise ValueError("browser_task action not allowed.")
    import hands; url=hands.validate_browse_url(url)
    from playwright.sync_api import sync_playwright
    profile=HOME/".pc-agent-browser"
    with sync_playwright() as pw:
        ctx=hands.launch_agent_browser(pw, profile)
        page=ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(url, timeout=30000)
        hands.validate_browse_url(page.url)  # redirect target re-checked
        result={"ok":True,"url":page.url,"title":page.title()}
        if action=="click" and spec.get("text"): page.get_by_text(spec["text"]).first.click(timeout=10000)
        if action=="fill":
            for label,value in (spec.get("fields") or {}).items():
                page.get_by_label(label).fill(str(value))
            if spec.get("submit_text"): page.get_by_text(spec["submit_text"]).first.click(timeout=10000)
        result["text"]=page.inner_text("body")[:8000]
        result["links"]=page.eval_on_selector_all("a", "els=>els.slice(0,50).map(a=>({text:a.innerText,href:a.href}))")
        ctx.close(); return result

# 5 code project ---------------------------------------------------------
def code_project(spec):
    if isinstance(spec,str): spec=json.loads(spec)
    import hands
    root=Path(hands._guarded_path(str(Path(spec["path"]).expanduser()) + "/.pc-agent-project"))
    root=root.parent; root.mkdir(parents=True,exist_ok=True)
    if len(spec.get("files") or {}) > 200: raise ValueError("Too many files in one project step.")
    written=[]
    for rel,content in (spec.get("files") or {}).items():
        target=(root/rel).resolve()
        if root.resolve() not in target.parents and target!=root.resolve(): raise ValueError("File outside project.")
        target.parent.mkdir(parents=True,exist_ok=True); target.write_text(str(content),encoding="utf-8"); written.append(str(target))
    result={"ok":True,"path":str(root),"written":written}
    if spec.get("open_vscode"):
        import hands; result["vscode"]=hands.open_app("Visual Studio Code")
    return result

def run_tests(spec, stop_event=None):
    if isinstance(spec,str): spec={"command":spec}
    cmd=spec.get("command") or "python -m pytest -q"; cwd=spec.get("path") or str(HOME)
    import hands as _hands
    return _hands._run_shell(cmd, stop_event=stop_event, timeout=180, cwd=cwd)

# 6 shortcuts ------------------------------------------------------------
def _load_shortcuts():
    try: return json.loads(SHORTCUTS.read_text(encoding="utf-8"))
    except Exception: return {}
def save_shortcut(name, command):
    if not str(name).strip() or len(str(name))>80 or len(str(command))>2000: raise ValueError("Shortcut name/command too long or empty.")
    _ensure_state(); data=_load_shortcuts(); data[str(name).lower().strip()]=str(command)
    SHORTCUTS.write_text(json.dumps(data,indent=2),encoding="utf-8")
    return {"ok":True,"name":name,"command":command}
def list_shortcuts(): return {"ok":True,"shortcuts":_load_shortcuts()}
def get_shortcut(name):
    cmd=_load_shortcuts().get(str(name).lower().strip())
    return {"ok":bool(cmd),"command":cmd}

# 7 health ---------------------------------------------------------------
def pc_health():
    import bridge
    r=bridge.system_readings(); alerts=[]
    if r["cpu"]>80: alerts.append("CPU bohat zyada hai")
    if r["ram"]>85: alerts.append("RAM bohat zyada hai")
    if r["disk"]>90: alerts.append("Disk taqreeban full hai")
    battery=None
    try:
        import psutil; b=psutil.sensors_battery()
        if b: battery={"percent":round(b.percent),"plugged":bool(b.power_plugged)}
        if battery and battery["percent"]<20 and not battery["plugged"]: alerts.append("Battery kam hai")
    except Exception: pass
    return {"ok":True,"readings":r,"battery":battery,"alerts":alerts,
            "summary":"; ".join(alerts) if alerts else "PC health theek hai."}

# 8 phone file inbox -----------------------------------------------------
def save_inbox_file(name, data_bytes):
    if len(data_bytes) > 10_000_000: raise ValueError("Inbox file too large (10 MB limit).")
    INBOX.mkdir(parents=True,exist_ok=True)
    safe=Path(str(name)).name or "file.bin"; target=INBOX/safe
    if target.exists(): target=INBOX/(target.stem+"-"+str(int(time.time()))+target.suffix)
    target.write_bytes(data_bytes); return {"ok":True,"path":str(target),"size":len(data_bytes)}
