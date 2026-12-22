"""PC Agent — local bridge backend (Phase 2).

Stdlib-only HTTP server bound to 127.0.0.1. The Tauri shell starts this
process; the bundled web UI talks to it with fetch(). It reuses the exact
Python hands from the Tkinter app (hands.py / pc_agent.py / voice.py /
settings_store.py, copied into this folder) so only the UI layer changed.

Security:
- Binds 127.0.0.1 only, on a free port chosen at launch (the Tauri shell
  reads the PC_AGENT_BRIDGE_READY line). Every /api/* call must carry
  X-PC-Agent-Bridge: 1 AND, when the shell provides one (production), the
  per-launch secret in X-PC-Agent-Token — so other local processes and
  websites cannot drive the agent. Host must be loopback (DNS-rebinding
  guard) and Origin, when present, must be a Tauri/localhost origin.
- Rate limits, request-size caps, strict body validation.
- OWNER_TOKEN is read via settings_store (DPAPI / Credential Manager /
  environment) and is NEVER returned to the UI, logged, or put in a URL/QR.
- Sensitive steps (send/delete/pay/post/delete_file/run_code) pause in
  the job runner until an on-screen YES/NO arrives via
  POST /api/jobs/<id>/approve (or the phone's approval field for remote
  queue items). A spoken "yes" never approves anything.
"""
import collections
import hashlib
import hmac
import io
import json
import os
import platform
import re
import secrets
import shutil
import socket
import ssl
import struct
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pc_agent
import settings_store
import features
import control_overlay
import vision
import base64

HOST = "127.0.0.1"
# 0 = pick a free port (production sidecar). A fixed port is only for dev;
# if it is busy we fall back to a free port and announce the real one.
PORT = int(os.environ.get("PC_AGENT_BRIDGE_PORT", "0"))
# Token env se nikaal kar rakho: os.environ mein reh jaye to har
# child process (shell command, browser, khuli app) usay inherit
# karke bridge drive kar sakta hai (audit Phase 0). Child env
# scrub hands.child_env() mein bhi hai, ye doosri teh hai.
BRIDGE_TOKEN = os.environ.pop("PC_AGENT_BRIDGE_TOKEN", "").strip()
MAX_BODY_BYTES = 262_144
MAX_COMMAND_CHARS = 4_000
# Bundled UI tauri.localhost se aati hai, signed remote UI pcui
# protocol se (Windows par http://pcui.localhost). Dono apne hi
# origins hain; pcui yahan na ho to remote UI ki har /api call 403
# khaati hai aur app jhoota OFFLINE dikhati hai (2026-12-13 defect).
# Asal darwaza phir bhi per-launch token hai, origin sirf doosri teh.
ALLOWED_ORIGINS = {"tauri://localhost", "http://tauri.localhost",
                   "https://tauri.localhost", "pcui://localhost",
                   "http://pcui.localhost", "https://pcui.localhost"}


def _origin_allowed(origin):
    if not origin:
        return True  # non-browser local caller; token header still required
    if origin in ALLOWED_ORIGINS:
        return True
    parsed = urllib.parse.urlparse(origin)
    return (parsed.scheme in ("http", "https")
            and parsed.hostname in ("127.0.0.1", "localhost"))


# ------------------------------------------------------------ rate limits
_rate_lock = threading.Lock()
_rate_hits = collections.defaultdict(collections.deque)
# (max hits, window seconds). UI polls system 1/s + job 2/s, hence general.
RATE_LIMITS = {"general": (900, 60), "command": (30, 60),
               "sensitive": (120, 60), "mic": (30, 60)}


def _rate_ok(bucket):
    limit, window = RATE_LIMITS[bucket]
    now = time.monotonic()
    with _rate_lock:
        hits = _rate_hits[bucket]
        while hits and hits[0] <= now - window:
            hits.popleft()
        if len(hits) >= limit:
            return False
        hits.append(now)
        return True

# ---------------------------------------------------------------- jobs
_jobs = {}
_jobs_lock = threading.RLock()
# Canonical idempotency (Phase 0/1 glue): desktop har nayi baat ke
# saath idempotency_key bhejta hai (pc-chat:<uuid> chat se,
# call-tool:<fc.id> call tool se). Wohi key dobara submit ho to
# wohi purana job wapas milta hai, kaam dobara nahi chalta; naya
# key ke saath wohi baat legit repeat hai aur chalegi. Registry
# hadd ke andar hai: purane mukammal job pehle nikalte hain.
_jobs_by_idempotency = {}
_IDEMPOTENCY_LIMIT = 200
_job_seq = [0]
_run_lock = threading.Lock()          # commands run one by one, never parallel
_remote_code = {"code": None, "expires_at": None}
_seen_queue_ids = set()
_live = {"connected": False, "last_event_at": None, "last_error": None}
_queue_wake = threading.Event()


def _clean_idempotency_key(value):
    """Desktop idempotency_key saaf karo; na-qabil-e-istemal ho to None.

    Key history ref ka hissa banti hai ("<key>:user"/"<key>:agent"),
    is liye whitespace/control aur hadd se lambi key qabool nahi.
    Ghalat key par command rukta nahi, bas canonical pehchan nahi
    banti aur purana job-uid ref istemal hota hai.
    """
    if not isinstance(value, str):
        return None
    key = value.strip()
    if not key or len(key) > 110:
        return None
    if any(c.isspace() or ord(c) < 32 for c in key):
        return None
    return key


def _canonical_ref(key, role):
    if not key:
        return None
    return "%s:%s" % (key, "agent" if role == "agent" else "user")


def _job_history_ref(job, role):
    """Job ki user/agent history pehchan, har source par ek hi.

    Idempotency key ho to ref usi se banta hai taake desktop local
    history, Worker conversation row aur desktop UI ki activity
    pehchan teeno mil jayein (cross-source duplicate yahin band
    hota hai). Phone queue par user ref queue wala hai (Worker ne
    wohi save kiya tha); warna job uid wala purana ref.
    """
    key = _clean_idempotency_key(job.get("idempotency_key"))
    if key:
        return _canonical_ref(key, role)
    if role != "agent" and job.get("queue_id") is not None:
        return "queue:%s:user" % job["queue_id"]
    return "job:%s:%s" % (job.get("uid", job.get("id")),
                          "agent" if role == "agent" else "user")


def _job_kind(job):
    return "call" if job.get("kind") == "call" else "chat"


def _new_job(command, source="laptop", queue_id=None,
             idempotency_key=None, kind=None):
    with _jobs_lock:
        _job_seq[0] += 1
        job_id = "job-%d" % _job_seq[0]
        job = {
            "id": job_id,
            # History ref ke liye har job ka unique nishan: app dobara
            # khulay to job-1 phir banta hai, ref takra na jaye.
            "uid": "%d-%d" % (int(time.time() * 1000), _job_seq[0]),
            "command": command, "source": source,
            "queue_id": queue_id, "status": "queued", "events": [],
            "idempotency_key": _clean_idempotency_key(idempotency_key),
            "kind": ("call" if kind == "call" or source == "call" or
                     str(idempotency_key or "").startswith("call-tool:")
                     else "chat"),
            "answer": None, "error": None, "quota": None,
            "approval": None, "timings": {},            # {"question": str} while waiting
            "_approval_event": threading.Event(),
            "_approval_value": None, "_stop_event": threading.Event(),
            "started_at": None, "finished_at": None,
        }
        _jobs[job_id] = job
        # Keep memory bounded: drop oldest finished jobs beyond 50.
        finished = [j for j in _jobs.values()
                    if j["status"] in ("done", "failed", "stopped")]
        for old in finished[:-50]:
            _jobs.pop(old["id"], None)
        return job


def _submit_job(command, source="laptop", idempotency_key=None,
                kind=None):
    """Command submit, canonical idempotency ke saath.

    Returns (job, created). Wohi key dobara aaye (double submit,
    retry, wohi tool call) to purana job hi wapas milta hai aur
    created False hota hai — caller naya thread nahi chalata, is
    liye kaam dobara nahi hota. Naya key = legit repeat, chalega.
    Check aur register ek hi lock mein hai taake do barabar submit
    ek saath aayein to bhi ek hi job bane.
    """
    key = _clean_idempotency_key(idempotency_key)
    with _jobs_lock:
        if key and key in _jobs_by_idempotency:
            return _jobs_by_idempotency[key], False
        job = _new_job(command, source=source,
                       idempotency_key=key, kind=kind)
        if key:
            _jobs_by_idempotency[key] = job
            while len(_jobs_by_idempotency) > _IDEMPOTENCY_LIMIT:
                old = next((k for k, j in _jobs_by_idempotency.items()
                            if j["status"] in ("done", "failed",
                                               "stopped")), None)
                if old is None:
                    break  # sab chal rahe hain, koi pehchan na girao
                del _jobs_by_idempotency[old]
        return job, True


def _event(job, kind, text):
    job["events"].append({"kind": kind, "text": str(text)[:500],
                          "at": round(time.time(), 3)})
    del job["events"][:-200]


def _public_job(job):
    return {k: v for k, v in job.items() if not k.startswith("_")}


def _push_history_entry(entry):
    """Ek history entry DATABASE (Worker conversation table) mein.

    Asal source database hai (user hidayat 2026-12-13) taake agent
    history read karke seekh sakay. Ref dedupe hai: wohi entry dobara
    jaye to DB mein duplicate nahi banta. Kamyab ho to local cache mein
    synced nishan lag jata hai; na ho to entry outbox mein rehti hai.
    """
    try:
        reply = pc_agent._req("POST", "/conversation", {
            "role": entry.get("role"), "source": entry.get("source"),
            "kind": entry.get("kind"), "text": entry.get("text"),
            "ref": entry.get("ref"),
            "canonical_id": entry.get("canonical_id") or entry.get("ref")},
            timeout=5)
        if isinstance(reply, dict) and reply.get("ok") and reply.get("saved"):
            features.mark_history_synced(entry.get("ref"), reply.get("id"))
            return reply
    except Exception:
        pass
    return None


def _flush_history_outbox(limit=50):
    """Offline reh gayi entries database mein bhej do (duplicate baghair).

    Pending history-clear ho to pehle DB saaf karo, warna purani
    entries clear ke baad wapas aa jayengi.
    """
    sent = 0
    try:
        if features.history_clear_pending():
            reply = pc_agent._req("DELETE", "/conversation", timeout=5)
            if isinstance(reply, dict) and reply.get("ok"):
                features.set_history_clear_pending(
                    False, features.history_cleared_at())
            else:
                return 0
        for entry in features.pending_history(limit):
            if _push_history_entry(entry):
                sent += 1
            else:
                break  # server band hai, baaki aglay chakkar mein
    except Exception:
        pass
    return sent


def _record_history(role, text, source="pc", kind="chat", ref=None,
                    idempotency_key=None):
    """Guftagu pehle local cache/outbox mein, phir foran DATABASE mein.

    History likhna kabhi asal kaam na rokay, is liye har ghalti yahin
    nigal jati hai aur entry outbox mein reh kar baad mein chali jati
    hai. Secret filter features mein hai (secret DB mein bhi nahi jata,
    kyunke cache mein hi save nahi hota).
    """
    try:
        ref = ref or _canonical_ref(
            _clean_idempotency_key(idempotency_key), role) or \
            "pc:%d:%s" % (int(time.time() * 1000),
                          "agent" if role == "agent" else "user")
        entry = features.append_history(role, text, source=source,
                                        kind=kind, ref=ref,
                                        canonical_id=ref)
        item = entry or {"role": "agent" if role == "agent" else "user",
                         "source": "phone" if source == "phone" else "pc",
                         "kind": "call" if kind == "call" else "chat",
                         "text": str(text or "").strip()[:4000],
                         "ref": ref, "canonical_id": ref}
        if item["text"] and not features.looks_secret(item["text"]):
            _push_history_entry(item)
        return entry
    except Exception:
        return None


def _job_source(job):
    return "phone" if job.get("source") == "remote-phone" else "pc"


def _awareness_state():
    """Plan se pehle maujooda haalat Worker ko: khuli apps/windows,
    adhoora checkpoint, pichlay kaam ka natija. Koi hissa fail ho to
    woh chhor do, kaam kabhi is ki wajah se na rukay."""
    state = {}
    try:
        import hands
        result = hands.list_running_apps()
        if result.get("ok"):
            state["running_apps"] = result.get("apps", [])[:30]
            # Maujooda folder/context: VS Code window title se
            # ("testing - Visual Studio Code" -> testing folder khula hai)
            for app in state["running_apps"]:
                title = str(app.get("title") or "")
                if "Visual Studio Code" in title and " - " in title:
                    folder = title.rsplit(" - Visual Studio Code", 1)[0]
                    folder = folder.split(" - ")[-1].strip()
                    if folder:
                        state["current_folder"] = (
                            folder + " (VS Code mein khula hai)")
                    break
    except Exception:
        pass
    try:
        cp = features.load_checkpoint()
        if cp:
            state["checkpoint"] = {"command": cp.get("command", ""),
                                   "done_count": cp.get("done_count", 0)}
    except Exception:
        pass
    try:
        last = features.load_last_task()
        if last:
            state["last_task"] = last
    except Exception:
        pass
    return state


_APPROVAL_SECRET_SUBS = (
    # URL ke andar wala password: https://user:pass@host
    (re.compile(r"(?i)\b([a-z][a-z0-9+.-]*://)[^/@\s]+@"),
     r"\1[REDACTED]@"),
    # password=... / token: ... / api_key=... wali shakal
    (re.compile(r"(?i)\b(password|passwd|pwd|passcode|token|secret|"
                r"api[_-]?key|access[_-]?key|otp|cvv)"
                r"(\s*[:=]\s*)[\"']?[^\s\"']+"),
     r"\1\2[REDACTED]"),
    # --password value / -token value wali shakal
    (re.compile(r"(?i)(--?(?:password|passwd|pwd|token|secret|"
                r"api[-_]?key|otp|cvv)\s+)[\"']?[^\s\"']+"),
     r"\1[REDACTED]"),
    (re.compile(r"(?i)\b(Basic\s+)[A-Za-z0-9+/=]{8,}"),
     r"\1[REDACTED]"),
    # Mashhoor key shakalain, chahe label saath na bhi ho
    (re.compile(r"\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{12,}|"
                r"gh[pousr]_[A-Za-z0-9]{12,}|"
                r"github_pat_[A-Za-z0-9_]{12,}|"
                r"xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|"
                r"AIza[0-9A-Za-z_-]{10,}|gsk_[A-Za-z0-9_-]{8,})\b"),
     "[REDACTED]"),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\."
                r"[A-Za-z0-9_-]{4,}\b"), "[REDACTED]"),
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"), "[REDACTED]"),
)


def _redact_approval_question(question, fallback=""):
    """Phone approval ke liye asal sensitive step, secret chhupa kar.

    Worker approval_question ke baghair phone Approve fail-closed
    409 kar deta hai, is liye har awaiting_approval update mein ye
    lazmi jata hai. Asal command/step text rehta hai (owner andha
    approve na kare), sirf secret valuein [REDACTED] hoti hain.
    Worker 600 harf par kaat-ta hai, yahan bhi wohi hadd hai.
    """
    text = str(question or "").strip() or str(fallback or "").strip()
    text = settings_store.redact_secrets(text)
    for pattern, replacement in _APPROVAL_SECRET_SUBS:
        text = pattern.sub(replacement, text)
    return text[:600]


def _queue_update(queue_id, status, task_id=None,
                  approval_question=None, approval_round=None):
    body = {"queue_id": queue_id, "status": status}
    if task_id:
        body["task_id"] = task_id
    if status == "awaiting_approval":
        # Har approval round mein asal step phone tak lazmi: tafseel
        # na ho to Worker phone Approve 409 se rok deta hai.
        body["approval_question"] = _redact_approval_question(
            approval_question)
        if approval_round:
            # Round identity: purani approval aglay sensitive step
            # par na lagay (audit 2026-12-22).
            body["approval_round"] = approval_round
            body["approval_id"] = approval_round
    return pc_agent._req("POST", "/queue/update", body)


def _stopped_ids_from_reply(reply):
    """Worker GET /queue ki dono shaklein: stopped row, ya
    stopped_ids/stopped list (hissa B contract)."""
    ids = set()
    if not isinstance(reply, dict):
        return ids
    for key in ("stopped_ids", "stopped", "stop_ids",
                "stopped_queue_ids", "expired_queue_ids"):
        value = reply.get(key)
        if isinstance(value, (list, tuple, set)):
            ids.update(str(v) for v in value if v is not None)
        elif value is not None and not isinstance(value, bool):
            ids.add(str(value))
    if reply.get("stopped_id") is not None:
        ids.add(str(reply["stopped_id"]))
    for row in reply.get("queue") or []:
        if isinstance(row, dict) and row.get("status") in (
                "stopped", "expired") \
                and row.get("id") is not None:
            ids.add(str(row["id"]))
    return ids


def _apply_queue_stops(reply):
    """Phone Stop asal mein chal raha job rokay: matching job ka
    stop event set karo, approval wait bhi foran khatam."""
    stopped = _stopped_ids_from_reply(reply)
    if not stopped:
        return []
    hit = []
    with _jobs_lock:
        jobs = list(_jobs.values())
    for job in jobs:
        if job.get("queue_id") is not None \
                and str(job["queue_id"]) in stopped \
                and job.get("status") in (
                    "queued", "running", "awaiting_approval"):
            job["_stop_event"].set()
            job["_approval_value"] = False
            job["_approval_event"].set()
            hit.append(job["id"])
    return hit


def _queue_snapshot(queue_id, approval_round=None):
    """Ek GET /queue se (stopped, phone_approval) dono.
    approval sirf tab jab round match kare ya Worker round echo
    hi na karta ho (purana Worker); ghalat round = purani
    approval, kabhi istemal nahi."""
    try:
        reply = pc_agent._req("GET", "/queue")
    except Exception:
        return False, None
    if not isinstance(reply, dict):
        return False, None
    stopped = str(queue_id) in _stopped_ids_from_reply(reply)
    approval = None
    for row in reply.get("queue") or []:
        if not isinstance(row, dict) \
                or str(row.get("id")) != str(queue_id):
            continue
        row_round = row.get("approval_round") or row.get("approval_id")
        if approval_round and row_round is not None \
                and str(row_round) != str(approval_round):
            continue
        value = str(row.get("approval") or "").strip().lower()
        if value == "approved":
            approval = True
        elif value == "denied":
            approval = False
    return stopped, approval


def _phone_approval(queue_id, approval_round=None):
    """Return True/False if the phone recorded a decision, else None."""
    return _queue_snapshot(queue_id, approval_round)[1]


def _make_approval_callback(job):
    def ask(question):
        # Clear any stale/pre-sent decision: approval only counts while
        # this question is actually being asked.
        job["_approval_event"].clear()
        job["_approval_value"] = None
        question_text = str(question or "").strip() or (
            "Sensitive step approval chahiye. Asal command: %s"
            % job.get("command", ""))
        # Approval se pehle wala foreground pin karo: Approve PC
        # Agent window mein dabega, lekin typing/click asal target
        # window mein hi jaye (audit 2026-12-22).
        try:
            control_overlay.pin_approval_target()
        except Exception:
            pass
        # Har approval round ki apni pehchan: purani approval
        # aglay sensitive step par kabhi na lagay.
        job["_approval_seq"] = int(job.get("_approval_seq") or 0) + 1
        round_id = "%s:%d:%s" % (
            job.get("uid", job.get("id")), job["_approval_seq"],
            hashlib.sha256(question_text.encode(
                "utf-8", "replace")).hexdigest()[:8])
        job["_approval_round_id"] = round_id
        job["approval"] = {"question": question_text,
                           "round": round_id}
        job["status"] = "awaiting_approval"
        _event(job, "approval", question_text)
        phone_allowed = job["queue_id"] is not None
        if job["queue_id"] is not None:
            try:
                reply = _queue_update(
                    job["queue_id"], "awaiting_approval",
                    approval_question=question_text,
                    approval_round=round_id)
                if isinstance(reply, dict) and not reply.get("ok", True):
                    # Queue update fail: row par purani approval
                    # pari ho sakti hai, is round mein phone
                    # approval bilkul qabool nahi (desktop phir
                    # bhi chalega).
                    phone_allowed = False
                    _event(job, "step",
                           "Phone approval signal failed: %s"
                           % reply.get("error", "worker ne mana kiya"))
            except Exception as exc:  # phone YES/NO just will not show
                phone_allowed = False
                _event(job, "step", "Phone approval signal failed: %s" % exc)
        deadline = time.time() + 600
        while time.time() < deadline:
            if job["_stop_event"].is_set():
                job["_approval_value"] = False
                break
            if job["_approval_event"].wait(0.5):
                break
            if job["queue_id"] is not None:
                stopped, phone = _queue_snapshot(
                    job["queue_id"], round_id)
                if stopped:
                    # Phone Stop approval wait bhi foran rokay.
                    job["_stop_event"].set()
                    job["_approval_value"] = False
                    break
                if phone_allowed and phone is not None:
                    job["_approval_value"] = phone
                    break
        approved = job["_approval_value"] is True \
            and not job["_stop_event"].is_set()
        job["approval"] = None
        job["_approval_event"].clear()
        job["_approval_value"] = None
        job["status"] = "running"
        if not approved:
            try:
                control_overlay.clear_approval_target()
            except Exception:
                pass
        _event(job, "step", "Approved on screen." if approved
               else "Not approved — step skipped.")
        return approved
    return ask


class _StoppedByOwner(Exception):
    pass


_STEP_LABELS = {
    "open_app": "app kholna", "open_vscode_folder": "VS Code mein folder kholna",
    "focus_app": "khuli app samne lana",
    "use_existing_app": "khuli app ko control karke use karna", "list_running_apps": "khuli apps dekhna",
    "create_file": "file banana", "write_file": "file likhna",
    "write_code": "code file likhna", "edit_file": "file badalna",
    "delete_file": "file delete karna", "read_file": "file parhna",
    "click": "click karna", "click_text": "screen par click karna",
    "type": "likhna", "screenshot": "screenshot lena",
    "run_code": "command chalana", "run_tests": "tests chalana",
    "search_web": "web par dhoondna", "screen_vision": "screen tasveer se dekhna", "pc_health": "PC ki halat dekhna",
}


def _step_label(step):
    action = str(step.get("action", "")).strip() if isinstance(step, dict) else ""
    label = _STEP_LABELS.get(action, "ek step")
    if action in ("create_file", "write_file", "write_code", "edit_file"):
        name = os.path.basename(
            pc_agent._step_target_path(step.get("detail", ""), step))
        if name and name != str(step.get("detail", "")):
            label += " (%s)" % name
    return label


def _friendly_reason(reason):
    """Raw English/technical error user tak kabhi na jaye."""
    text = str(reason or "").strip()
    # Pehle se Roman Urdu dost wali wajah ho to wohi rakho.
    if text.lower().startswith("yaar "):
        return text
    low = text.lower()
    if "no screen item" in low or "not found" in low and "screen" in low:
        return "screen par woh cheez nahi mili jis par click karna tha."
    if "already exists" in low:
        return "woh cheez pehle se mojood hai, maine usay chhera nahi."
    if "protected" in low or "not allowed" in low:
        return "yeh mehfooz jagah hai, wahan ye kaam mana hai."
    if "approval" in low:
        return "approval nahi mili, is liye woh step nahi chalaya."
    return "woh step mukammal nahi ho saka."


def _failure_answer(done, failures, summaries=None):
    """Fail par plan wala dawa kabhi na dohao.

    Asal ghalti (2026-12-13): plan ka reply pehle se 'hello.py likh diya'
    keh raha tha, step fail hua, phir bhi wohi dawa raw English error ke
    saath user ko chala gaya. Ab jawab sirf asal natijay se banta hai:
    kya ho gaya, kya nahi hua, wajah Roman Urdu mein.
    """
    failed = failures[0] if failures else {}
    parts = []
    if summaries:
        parts.extend(summaries)
    if done:
        parts.append("Yaar, " + ", ".join(_step_label(s) for s in done)
                     + " ho gaya.")
    else:
        parts.append("Yaar, ye kaam nahi ho saka.")
    parts.append("Lekin " + _step_label(failed.get("step"))
                 + " nahi ho saka. Wajah: "
                 + _friendly_reason(failed.get("reason")))
    parts.append("Jo nahi hua, usay ho gaya nahi keh raha. "
                 "Dobara kaho ge to wahin se koshish karunga.")
    return " ".join(parts)



def _translate_shell_command(command):
    """Call model kabhi raw shell bhej de (start/code/systeminfo) to
    usay natural task mein badal do; shell approval wala rasta nahi.
    2026-12-13 13:39 transcript: yehi commands fail hui theen."""
    raw = str(command or "").strip()
    m = re.match(r"^start\s+(?:chrome\s+)?((?:https?://|www\.)\S+|[a-z0-9.-]+\.[a-z]{2,}(?:/\S*)?)$", raw, re.I)
    if m:
        label = "YouTube" if "youtube" in m.group(1).lower() else m.group(1)
        return "%s Chrome mein kholo" % label
    if re.match(r"^start\s+chrome$", raw, re.I):
        return "Chrome kholo"
    if re.match(r"^code$", raw, re.I):
        return "VS Code kholo"
    if re.match(r"^systeminfo$", raw, re.I):
        return "PC ki system maloomat batao"
    return raw


def _clip(text, limit=1200):
    text = str(text or "").strip()
    if len(text) <= limit:
        return text
    return text[:limit].rstrip() + " …(baqi kata hua hai)"


def _result_summary(action, result):
    """Step ke asal natijay ki report, taake jawab plan ka dawa na
    ho (audit 2026-12-22: read_file/find_file/browser/search ka
    asal natija final jawab tak jata hi nahi tha)."""
    if not isinstance(result, dict) or not result.get("ok"):
        return ""
    action = str(action or "").strip().lower()
    if result.get("summary") and action not in (
            "read_file", "read_document", "find_file", "search_web",
            "browse_open", "browse_read", "browser_task"):
        return str(result["summary"])
    if action == "pc_health":
        r = result.get("readings") or {}
        def fmt(v, suffix="%"):
            return ("%s%s" % (v, suffix)) if v is not None else "maloom nahi"
        parts = ["CPU %s" % fmt(r.get("cpu")), "RAM %s" % fmt(r.get("ram")),
                 "Disk %s" % fmt(r.get("disk"))]
        if r.get("uptime"):
            parts.append("Uptime %s" % r["uptime"])
        if result.get("battery"):
            parts.append("Battery %s%%" % result["battery"].get("percent"))
        return "PC ki asal halat: " + ", ".join(parts) + ". " + str(result.get("summary") or "")
    if action == "open_app" and result.get("opened"):
        return "%s khul gaya hai%s." % (
            result["opened"], " (khuli window samne la di)" if result.get("reused") else "")
    if action in ("read_file", "read_document"):
        name = os.path.basename(str(result.get("path") or "")) or "file"
        text = _clip(result.get("text"))
        if text:
            return "%s mein ye likha hai:\n%s" % (name, text)
        return "%s khaali hai ya us mein parhnay ko kuch nahi mila." % name
    if action == "find_file":
        files = result.get("files") or []
        if not files:
            return "Yaar woh file nahi mili."
        lines = ["%d file mili:" % len(files)]
        for f in files[:10]:
            if isinstance(f, dict):
                lines.append("- %s" % (f.get("path") or f.get("name")))
        if len(files) > 10:
            lines.append("…aur %d mazeed" % (len(files) - 10))
        return "\n".join(lines)
    if action == "search_web":
        text = _clip(result.get("text"))
        return ("Web search ka asal natija:\n" + text) if text else ""
    if action in ("browse_open", "browse_read", "browser_task"):
        title = str(result.get("title") or "").strip()
        text = _clip(result.get("text"))
        head = ("Page '%s' parha. " % title) if title else ""
        return (head + "Asal text:\n" + text).strip() if text else head.strip()
    if action == "list_running_apps":
        apps = result.get("apps") or []
        names = [str(a.get("title") or a.get("process") or "")
                 for a in apps if isinstance(a, dict)]
        names = [n for n in names if n]
        return ("Khuli apps: " + ", ".join(names[:15]) + ".") if names \
            else "Koi app khuli nazar nahi aayi."
    if action in ("create_file", "write_file", "write_code",
                  "edit_file") and result.get("path"):
        return "%s likh di hai aur disk par verify bhi ho gayi." \
            % os.path.basename(str(result["path"]))
    if action == "screenshot" and result.get("path"):
        note = str(result.get("note") or "").strip()
        return ("Screenshot le liya hai." + (" " + note if note else ""))
    if action in ("click_text", "use_existing_app"):
        clicked = result.get("clicked") or {}
        if isinstance(clicked, dict) and clicked.get("name"):
            return "'%s' daba diya hai." % clicked["name"]
        if result.get("url"):
            return "%s khol diya hai." % result["url"]
    if action == "screen_understand" and result.get("summary"):
        return str(result["summary"])
    if action == "list_shortcuts":
        shortcuts = result.get("shortcuts") or {}
        return ("Shortcuts: " + ", ".join(sorted(shortcuts)[:15]) + ".") \
            if shortcuts else "Koi shortcut save nahi hai."
    if result.get("summary"):
        return str(result["summary"])
    return ""


# Brain plan ki jaanch (audit 2026-12-22): JSON parse fail,
# unknown action, ya khaali steps par dawa wala reply — teeno
# surat mein pehle job done ban jata tha. Worker hissa B contract
# bana raha hai; backend defensive hai: invalid/error flag ho,
# steps kharab hon, ya steps khaali aur reply dawa jaisa ho to
# done nahi, saaf wajah ke saath fail. Casual chat jawab bina
# steps ke bilkul chalega.
_DAWA_RE = re.compile(
    r"\b(ho gaya|ho gayi|ho gaye|kar diya|kar di|bana diya|bana di|"
    r"khol diya|khol di|bhej diya|bhej di|likh diya|likh di|"
    r"delete kar diya|daba diya|chala diya|done|completed|finished|"
    r"i have|i've|i opened|i created|i sent|i saved|opened|created|"
    r"sent|saved)\b", re.I)


def _validate_plan(plan, worker_reply=None):
    """Returns (steps, answer, invalid_reason).
    invalid_reason ho to job done kabhi nahi banta."""
    if isinstance(worker_reply, dict) \
            and worker_reply.get("ok") is False:
        return [], "", (
            "Yaar brain se kaam ka plan nahi ban saka: %s Is liye "
            "kaam nahi hua, ho gaya nahi keh raha."
            % _clip(worker_reply.get("error") or "worker ne mana kiya",
                    200))
    for source in (worker_reply, plan):
        if isinstance(source, dict):
            for key in ("invalid", "plan_invalid", "invalid_plan",
                        "parse_error", "plan_error"):
                if source.get(key):
                    return [], "", (
                        "Yaar brain ka plan kharab aaya tha (%s), is "
                        "liye kaam shuru hi nahi kiya aur ho gaya "
                        "nahi keh raha. Wohi baat dobara keh do."
                        % str(source.get(key))[:120]
                        if not isinstance(source.get(key), bool)
                        else "Yaar brain ka plan kharab aaya tha, is "
                             "liye kaam shuru hi nahi kiya aur ho "
                             "gaya nahi keh raha. Wohi baat dobara "
                             "keh do.")
            err = source.get("error")
            if err and source is plan:
                return [], "", (
                    "Yaar brain ka plan nahi ban saka: %s Is liye "
                    "kaam nahi hua, ho gaya nahi keh raha."
                    % _clip(err, 200))
    if not isinstance(plan, dict):
        return [], "", ("Yaar brain ka plan samajh nahi aaya, is "
                        "liye kaam shuru nahi kiya. Wohi baat dobara "
                        "keh do.")
    steps = plan.get("steps")
    if steps is None:
        steps = []
    if not isinstance(steps, list) or len(steps) > 50:
        return [], "", ("Yaar brain ke plan ke steps kharab thay, "
                        "is liye kaam shuru nahi kiya.")
    reply = plan.get("reply")
    if reply is None:
        reply = ""
    if not isinstance(reply, str):
        # Structured reply object "[object Object]" ban kar user
        # tak kabhi na jaye.
        if not steps:
            return [], "", ("Yaar brain ka jawab kharab format mein "
                            "aaya, is liye kaam nahi hua. Dobara "
                            "keh do.")
        reply = ""
    for step in steps:
        if not isinstance(step, dict):
            return [], "", ("Yaar brain ke plan mein ek step kharab "
                            "tha, is liye koi step nahi chalaya.")
        action = str(step.get("action") or "").strip().lower()
        if action not in pc_agent.ALLOWED_ACTIONS:
            return [], "", (
                "Yaar brain ne ek aisa step bheja jo main nahi "
                "chala sakta ('%s'), is liye kaam wahin rok diya "
                "aur ho gaya nahi keh raha. Wohi baat doosray "
                "tareeqay se keh do." % (action or "khaali"))
    if not steps:
        casual = (plan.get("kind") == "chat" or plan.get("chat") is True
                  or plan.get("needs_steps") is False)
        if not reply.strip():
            return [], "", ("Yaar brain se jawab khaali aaya, kaam "
                            "nahi hua. Wohi baat dobara keh do.")
        if not casual and _DAWA_RE.search(reply):
            return [], "", (
                "Yaar brain ne kaam ho janay ka dawa kiya lekin "
                "asal mein koi step bheja hi nahi, is liye main "
                "ho gaya nahi keh sakta. Wohi kaam dobara keh do, "
                "main asal mein karke dunga.")
    return steps, reply.strip(), None


SCREEN_COMMAND = "__pc_agent_screen__"

# GUI step fail ho to foran haar nahi: pehle screen dobara parho
# (screen_understand/read_ui_list), phir wohi step ek dafa phir try
# karo. Sirf tab jab asal harkat hui hi nahi (item na mila / focus
# kho gaya), taake type/click do dafa na ho jaye. Hassas label
# (Send/Pay waghera) par retry nahi, approval dobara nahi mangna.
_GUI_RETRY_ACTIONS = {"click_text", "click", "use_existing_app"}
_GUI_SENSITIVE_WORDS = ("send", "submit", "pay", "delete", "post",
                        "bhejo", "kharido")


def _gui_retryable(step, result):
    if not isinstance(step, dict) or not isinstance(result, dict):
        return False
    action = str(step.get("action", "")).strip().lower()
    if action not in _GUI_RETRY_ACTIONS:
        return False
    detail = str(step.get("detail", "")).lower()
    if action == "use_existing_app" and "click_text" not in detail:
        return False
    if any(w in detail for w in _GUI_SENSITIVE_WORDS):
        return False
    error = str(result.get("error", "")).lower()
    return ("nahi mila" in error or "not found" in error
            or "samne nahi" in error or "focus" in error)


def _gui_recovery(step, ask, stop_event, do_step=None):
    """Screen dobara parh kar GUI step ek dafa phir try karo.
    Returns (result, tried) — tried False ho to retry hua hi nahi."""
    do_step = do_step or pc_agent.do_step
    try:
        do_step({"action": "screen_understand", "detail": ""},
                approval_callback=ask, stop_event=stop_event)
    except Exception:
        pass
    if stop_event is not None and stop_event.is_set():
        return {"ok": False, "stopped": True,
                "error": "stopped by Owner"}, True
    try:
        return do_step(step, approval_callback=ask,
                       stop_event=stop_event), True
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}, True


def _queue_stopped(queue_id):
    """Phone Stop: stopped row ya stopped_ids, dono shaklein.
    Pehle sirf stopped row dhoondta tha jo Worker deta hi nahi
    tha, is liye phone Stop asal mein rokta hi nahi tha."""
    try:
        reply = pc_agent._req("GET", "/queue")
    except Exception:
        return False
    return str(queue_id) in _stopped_ids_from_reply(reply)


def _screenshot_upload_allowed(job):
    """Screenshot phone store par sirf tab jaye jab phone se manga
    gaya ho (phone queue job / screen command). Desktop job ki
    tasveer khud upload ho jana audit wala raasta tha."""
    if job.get("command", "").strip() == SCREEN_COMMAND:
        return True
    return job.get("queue_id") is not None \
        or job.get("source") == "remote-phone"


def _upload_screenshot_to_phone(path):
    """Downscale a screenshot to JPEG and send it to the phone via the
    Worker's existing to-phone file store. Returns attachment dict/None."""
    try:
        from PIL import Image
        with Image.open(path) as img:
            img = img.convert("RGB")
            img.thumbnail((1280, 1280))
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=72)
            data = buf.getvalue()
            if len(data) > 1_800_000:
                img.thumbnail((900, 900))
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=55)
                data = buf.getvalue()
        name = "pc-screen-%d.jpg" % int(time.time())
        reply = pc_agent._req("POST", "/files/to-phone", {
            "name": name,
            "data": base64.b64encode(data).decode("ascii")})
        if reply.get("ok") and reply.get("id") is not None:
            return {"id": reply["id"], "name": name, "kind": "screenshot"}
    except Exception:
        pass
    return None


def _record_job_answer(job):
    if job.get("answer"):
        _record_history("agent", job["answer"], source=_job_source(job),
                        kind=_job_kind(job),
                        ref=_job_history_ref(job, "agent"),
                        idempotency_key=job.get("idempotency_key"))


# SCREEN VISION + VERIFY LOOP (hybrid) ------------------------------
# Pehle UI elements; element na mile ya GUI kaam ke baad shak ho to
# EK screenshot vision. Ek job mein vision hadd, replan hadd 3.
_VISION_MAX_PER_JOB = 16
_REPLAN_MAX = 3
_GUI_ACTIONS = {"click", "click_text", "type", "hotkey",
                "use_existing_app", "right_click", "double_click"}


def _vision_ask(job, mode, question="", target=""):
    """Vision hadd ke andar; hadd poori ho to None (wajah event mein)."""
    used = int(job.get("_vision_calls") or 0)
    if used >= _VISION_MAX_PER_JOB:
        job["_verify_error"] = ("is kaam mein vision ki hadd (%d "
                                "tasveerein) poori ho gayi"
                                % _VISION_MAX_PER_JOB)
        _event(job, "step", "Vision ki hadd is kaam mein poori ho gayi")
        return None
    job["_vision_calls"] = used + 1
    _event(job, "step", "Screen tasveer se dekh raha hoon (vision)")
    try:
        return vision.ask_vision(mode, question=question, target=target)
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


def _needs_vision_verify(done):
    return any(isinstance(s, dict)
               and str(s.get("action", "")).lower() in _GUI_ACTIONS
               for s in done or [])


_SCREEN_ERROR_WORDS = ("error", "failed", "not responding",
                       "something went wrong", "nahi ho saka")


def _observations_text(job):
    obs = job.get("_observations") or []
    if not obs:
        return ""
    lines = []
    for o in obs[-8:]:
        line = "%s ke baad screen: %d items" % (o["action"], o["count"])
        if o.get("names"):
            line += " (" + ", ".join(o["names"][:8]) + ")"
        if o.get("errors"):
            line += "; error jaisi cheez: " + ", ".join(o["errors"][:3])
        if o.get("unreadable"):
            line += "; screen parhi nahi ja saki: " + o["unreadable"]
        lines.append(line)
    return "\nHar GUI step ke baad ki asal screen:\n" + "\n".join(lines)


def _observe_after_gui(job, step, result):
    """Har GUI action ke baad screen dobara parho (observe) — yehi
    screenshot->action->dobara dekho wala loop hai. do_step nayi UI
    list result["screen"] mein deta hai; pehle bridge usay parhta hi
    nahi tha, is liye click khaali jagah par bhi "done" ban jata tha.
    Screen na mile to ek dafa read_ui_list se parho; phir bhi na mile
    to observation mein saaf likho ke parhi nahi gayi."""
    action = str(step.get("action", "")).lower() \
        if isinstance(step, dict) else ""
    screen = result.get("screen") if isinstance(result, dict) else None
    if not isinstance(screen, dict) or "items" not in screen:
        try:
            screen = pc_agent.do_step(
                {"action": "read_ui_list", "detail": ""},
                stop_event=job["_stop_event"])
        except Exception as exc:  # noqa: BLE001
            screen = {"ok": False, "error": str(exc)}
    items = screen.get("items") if isinstance(screen, dict) else None
    if not isinstance(items, list):
        obs = {"action": action, "count": 0, "names": [],
               "errors": [],
               "unreadable": str((screen or {}).get("error")
                                 or "screen list nahi mili")[:200]}
    else:
        names = [str(it.get("name") or "").strip() for it in items
                 if isinstance(it, dict) and str(it.get("name") or "").strip()]
        obs = {"action": action, "count": len(items),
               "names": names[:20],
               "errors": [n for n in names
                          if any(w in n.lower()
                                 for w in _SCREEN_ERROR_WORDS)][:5],
               "unreadable": ""}
    job.setdefault("_observations", []).append(obs)
    if obs["unreadable"]:
        _event(job, "step", "Step ke baad screen parhi nahi gayi: %s"
               % obs["unreadable"])
    else:
        _event(job, "step",
               "Screen dobara parh li: %d items%s"
               % (obs["count"],
                  ("; error jaisi cheez dikhi: "
                   + ", ".join(obs["errors"][:2])) if obs["errors"] else ""))
    return obs


def _vision_verify(job):
    """None = vision dastiyab nahi (natija waisa hi rakho, dawa nahi)."""
    out = _vision_ask(
        job, "verify",
        question="Owner ka hukum tha: %s. Kya ye kaam screen par "
                 "visibly poora ho gaya hai?" % job["command"])
    if not out or not out.get("ok"):
        if out and out.get("error"):
            job["_verify_error"] = str(out["error"])
            _event(job, "step", str(out["error"]))
        return None
    if out.get("done") is None:
        job["_verify_error"] = ("vision ne pakki tasdeeq nahi di, "
                                "andaza nahi laga raha")
        _event(job, "step",
               "Vision se pakki tasdeeq nahi hui, andaza nahi laga raha")
        return None
    return out


def _replan_steps(job, verdict, done):
    try:
        reply = pc_agent._req("POST", "/replan", {
            "command": job["command"],
            "observation": (verdict.get("description") or "")
            + _observations_text(job),
            "done_steps": done[-10:],
            "state": _awareness_state()}, timeout=90)
    except Exception:
        return []
    plan = (reply or {}).get("plan") or {}
    steps, _answer, invalid = _validate_plan(plan, reply)
    if invalid or not steps:
        return []
    return steps


def _click_target_text(step):
    action = str(step.get("action", "")).lower()
    detail = step.get("detail", "")
    if action == "click_text":
        return str(detail or "").strip()
    if action == "use_existing_app":
        try:
            spec = json.loads(detail) if isinstance(detail, str) else detail
        except Exception:
            spec = {}
        if isinstance(spec, dict) and spec.get("op") == "click_text":
            return str(spec.get("text") or "").strip()
    return ""


def _vision_locate_click(job, step, ask):
    """Element UI mein na mile to vision coordinates se click.
    Hassas label par approval lazmi, vision se bypass nahi."""
    target = _click_target_text(step)
    if not target:
        return None
    out = _vision_ask(job, "locate", target=target)
    if not out or not out.get("ok"):
        return {"ok": False,
                "error": (out or {}).get("error")
                or "vision dastiyab nahi"}
    if not out.get("found"):
        return {"ok": False,
                "error": "Screen par '%s' tasveer mein bhi nahi mila."
                         % target}
    label = out.get("label") or target
    if out.get("label") and target:
        # Vision ka label target se bilkul alag ho to click nahi:
        # ghalat cheez dab sakti hai (audit 2026-12-22).
        label_words = {w for w in re.findall(r"[a-z0-9]+",
                                             label.lower())
                       if len(w) > 2}
        target_words = {w for w in re.findall(r"[a-z0-9]+",
                                              target.lower())
                        if len(w) > 2}
        if label_words and target_words \
                and not (label_words & target_words):
            return {"ok": False,
                    "error": "Screen par '%s' ki jagah '%s' mila, "
                             "ye wohi cheez nahi lagti, is liye "
                             "click nahi kiya." % (target, label)}
    if out.get("sensitive") or pc_agent._sensitive_gui_label(label) \
            or pc_agent._sensitive_gui_label(target) \
            or not str(out.get("label") or "").strip():
        # Bina label wala icon: Send/Confirm jaisa hassas kaam ho
        # sakta hai, approval ke baghair nahi dabega.
        if not ask("screen par '%s' dabana hai, ye hassas kaam hai"
                   % label):
            return {"ok": False, "stopped_by_owner": True,
                    "error": "stopped by Owner at approval"}
        if job["_stop_event"].is_set():
            return {"ok": False, "stopped": True,
                    "error": "stopped by Owner"}
    return pc_agent.do_step(
        {"action": "click",
         "detail": "%d,%d" % (out["x"], out["y"])},
        approval_callback=ask, stop_event=job["_stop_event"])


def _execute_steps(job, steps, ask, done, attachments, task_id):
    """Steps chalao, pehle fail par ruk kar failures wapas do.
    GUI fail par: pehle UI dobara parh kar retry, phir vision locate."""
    failures = []
    for step_index, step in enumerate(steps):
        if (job["queue_id"] is not None
                and _queue_stopped(job["queue_id"])):
            job["_stop_event"].set()
        if job["_stop_event"].is_set():
            failures.append({"step": step, "reason": "stopped by Owner"})
            break
        action = str(step.get("action", "")).strip() \
            if isinstance(step, dict) else ""
        _event(job, "step", "Running: %s" % (action or "step"))
        # Overlay sirf is lamhay: asal GUI input chal raha hai.
        job["control"] = action.lower() in _GUI_ACTIONS
        try:
            result = pc_agent.do_step(step, approval_callback=ask,
                                      stop_event=job["_stop_event"])
        except Exception as exc:  # noqa: BLE001
            result = {"ok": False, "error": str(exc)}
        finally:
            job["control"] = False
            # Approval pin sirf usi step ke liye tha; agla step
            # purani window par focus na yank kare.
            try:
                control_overlay.clear_approval_target()
            except Exception:
                pass
        if result.get("stopped") or job["_stop_event"].is_set():
            failures.append({"step": step, "reason": "stopped by Owner"})
            break
        if result.get("stopped_by_owner"):
            failures.append({"step": step,
                             "reason": "stopped by Owner at approval"})
            break
        if result.get("ok"):
            if action == "screenshot" and result.get("path") \
                    and _screenshot_upload_allowed(job):
                att = _upload_screenshot_to_phone(result["path"])
                if att:
                    attachments.append(att)
            if action.lower() in _GUI_ACTIONS:
                _observe_after_gui(job, step, result)
            done.append(step)
            _summ = _result_summary(action, result)
            if _summ:
                job.setdefault("_summaries", []).append(_summ)
            features.save_checkpoint(job["command"], steps,
                                     step_index + 1, task_id)
            _event(job, "step", "Done: %s" % action)
            continue
        # GUI step fail: pehle screen dobara parh kar retry (sirf jab
        # asal harkat hui hi nahi), phir vision locate, phir sach.
        tried = []
        if _gui_retryable(step, result):
            _event(job, "step",
                   "GUI step nahi hua, screen dobara parh kar doosra "
                   "tareeqa try kar raha hoon")
            job["control"] = True
            try:
                retry, _t = _gui_recovery(step, ask, job["_stop_event"])
            finally:
                job["control"] = False
            tried.append("UI dobara parh kar")
            if retry.get("stopped") or job["_stop_event"].is_set():
                failures.append({"step": step,
                                 "reason": "stopped by Owner"})
                break
            if retry.get("ok"):
                _observe_after_gui(job, step, retry)
                done.append(step)
                _summ = _result_summary(action, retry)
                if _summ:
                    job.setdefault("_summaries", []).append(_summ)
                _event(job, "step", "Done (doosray tareeqay se): %s"
                       % action)
                continue
            result = retry
        if _click_target_text(step) and (
                "nahi mila" in str(result.get("error", "")).lower()
                or "not found" in str(result.get("error", "")).lower()):
            _event(job, "step",
                   "Element nahi mila, tasveer dekh kar dhoond raha hoon")
            job["control"] = True
            try:
                vres = _vision_locate_click(job, step, ask)
            finally:
                job["control"] = False
            if vres is not None:
                tried.append("tasveer dekh kar")
                if vres.get("stopped") or job["_stop_event"].is_set():
                    failures.append({"step": step,
                                     "reason": "stopped by Owner"})
                    break
                if vres.get("stopped_by_owner"):
                    failures.append(
                        {"step": step,
                         "reason": "stopped by Owner at approval"})
                    break
                if vres.get("ok"):
                    _observe_after_gui(job, step, vres)
                    done.append(step)
                    _summ = _result_summary(action, vres)
                    if _summ:
                        job.setdefault("_summaries", []).append(_summ)
                    _event(job, "step",
                           "Done (tasveer dekh kar): %s" % action)
                    continue
                result = vres
        reason = _friendly_reason(result.get("error", "failed"))
        if tried:
            reason += " Tareeqay try kiye: %s, phir bhi nahi hua." \
                % ", ".join(tried)
        failures.append({"step": step, "reason": reason,
                         "error_detail": result.get("error_detail", "")})
        break
    return failures


def _dost_failure_reason(exc):
    """Exact wajah dost lehje mein (2026-12-13 raat: generic fail ko
    model "access nahi hai" bana deta tha). Access ki kami kabhi
    wajah nahi hai; asal wajah auth/network/provider hai."""
    raw = str(exc or "")
    low = raw.lower()
    if "401" in raw or "unauthorized" in low or "owner token" in low:
        return ("Yaar kaam is liye shuru nahi hua ke server se pehchan "
                "nahi mili (owner token ka masla lagta hai). Settings "
                "mein Worker URL aur owner token check karo, phir wohi "
                "kaam dobara keh do. Ye access ki kami nahi hai.")
    if "403" in raw or "forbidden" in low:
        return ("Yaar server ne command rok diya (403), pehchan ya "
                "ijazat ka masla hai. App dobara kholo, phir wohi kaam "
                "dobara keh do. Ye access ki kami nahi hai.")
    if any(x in low for x in ("urlopen", "timed out", "timeout",
                              "connection", "network", "dns",
                              "name resolution", "unreachable")):
        return ("Yaar internet ya server se rabta nahi ho raha, is "
                "liye kaam shuru nahi hua. Internet check karke wohi "
                "kaam dobara keh do. Ye access ki kami nahi hai.")
    if "429" in raw or "quota" in low or "rate" in low:
        return ("Yaar server ki had (quota/rate) aa gayi hai, is liye "
                "kaam abhi shuru nahi hua. Thodi dair baad wohi kaam "
                "dobara keh do. Ye access ki kami nahi hai.")
    return ("Yaar ye kaam shuru nahi ho saka, technical masla aaya: "
            + settings_store.redact_secrets(raw)[:180]
            + " Dobara koshish karo, phir bhi na ho to mujhe batao. "
              "Ye access ki kami nahi hai.")


def _run_job(job):
    # User ki baat pehle history mein, taake kaam fail/ruk bhi jaye to
    # guftagu disk par mehfooz rahe, app band honay par gayab na ho.
    _record_history(
        "user",
        "Phone se screen manga" if job["command"].strip() == SCREEN_COMMAND
        else job["command"],
        source=_job_source(job), kind=_job_kind(job),
        # Canonical ref: idempotency key ho to "<key>:user", phone
        # queue par queue wala ref (DB mein wohi pehle se hai), warna
        # job uid. Worker ko bhi yehi ref jata hai, duplicate band.
        ref=_job_history_ref(job, "user"),
        idempotency_key=job.get("idempotency_key"))
    with _run_lock:  # sequential: one command at a time
        if job["_stop_event"].is_set():
            job["status"] = "stopped"
            job["answer"] = "Tum ne control le liya, main shuru honay se pehle hi ruk gaya. Kuch nahi kiya."
            job["finished_at"] = time.time()
            _record_job_answer(job)
            return
        job["status"] = "running"
        job["_gui"] = False
        job["control"] = False
        job["started_at"] = time.time(); job["timings"]["pc_started_at"] = int(job["started_at"]*1000)
        _event(job, "step", "Thinking…")
        task_id = None
        attachments = []
        reply = {}
        try:
            if job["command"].strip() == SCREEN_COMMAND:
                # Screenshot-on-demand from phone Chat: no Brain round trip.
                task_id = "screen-%d" % int(time.time() * 1000)
                shot = os.path.join(tempfile.gettempdir(),
                                    "pc-agent-screen.png")
                plan = {"steps": [{"action": "screenshot",
                                   "detail": shot}],
                        "reply": "PC ki screen bhej di hai."}
                steps = plan["steps"]
            else:
                shortcut = features.get_shortcut(job["command"])
                effective = _translate_shell_command(shortcut["command"] if shortcut.get("ok") else job["command"])
                reply = pc_agent._req(
                    "POST", "/command",
                    {"command": effective, "source": job["source"],
                     "queue_id": job["queue_id"],
                     "idempotency_key": job.get("idempotency_key"),
                     "kind": _job_kind(job),
                     "history_ref": _job_history_ref(job, "user"),
                     "agent_history_ref": _job_history_ref(job, "agent"),
                     "state": _awareness_state()})
                task_id = reply.get("task_id"); job["timings"].update(reply.get("timings") or {}); job["timings"]["brain_done_at"] = int(time.time()*1000)
                job["quota"] = reply.get("quota")
                plan = reply.get("plan")
            # Plan jaanch: invalid/unknown/khaali-steps-dawa ho to
            # job done nahi, saaf wajah ke saath fail. Casual chat
            # bina steps ke chalega. Screen command apna plan hai,
            # woh jaanch se bahar hai.
            plan_invalid = None
            if job["command"].strip() == SCREEN_COMMAND:
                steps = plan["steps"]
            else:
                steps, _plan_answer, plan_invalid = _validate_plan(
                    plan, reply if isinstance(reply, dict) else None)
            # Control overlay/Esc sirf asal mouse/keyboard action par.
            # Chat, sochna, research, app kholna, screenshot: kabhi nahi
            # (user 2026-12-13: "kya kar raha hai" par bhi control liya).
            job["_gui"] = any(
                isinstance(st, dict) and str(st.get("action", "")).lower()
                in _GUI_ACTIONS
                for st in steps)
            if job["_gui"]:
                control_overlay.remember_foreground()
                # Esc global hotkey sirf asal GUI kaam par; chat/research
                # par overlay/control wala nizam bilkul nahi.
                control_overlay.start_escape_watch(
                    lambda: job["_stop_event"].set())
            if job["_stop_event"].is_set():
                raise _StoppedByOwner()
            answer = _plan_answer if job["command"].strip() \
                != SCREEN_COMMAND else str(
                    plan.get("reply") or "").strip()
            done, failures = [], []
            ask = _make_approval_callback(job)
            if plan_invalid:
                failures = [{"step": {"action": "plan"},
                             "reason": plan_invalid}]
                _event(job, "step", plan_invalid)
            else:
                features.save_checkpoint(job["command"], steps, 0,
                                         task_id)
                failures = _execute_steps(job, steps, ask, done,
                                          attachments, task_id)
            # VERIFY LOOP: GUI kaam ke baad shak ho to EK screenshot
            # vision se tasdeeq. Na hua ho to brain asal haalat dekh
            # kar naya plan banaye, zyada se zyada 3 chakkar. Vision
            # na chale to jhoota dawa nahi, purana natija barqarar.
            replans = 0
            gui_done = _needs_vision_verify(done)
            job["_verified"] = not gui_done
            while (not failures and gui_done
                   and replans <= _REPLAN_MAX):
                verdict = _vision_verify(job)
                if verdict is None:
                    # Vision dastiyab nahi: purana fail-open ye tha ke
                    # plan ka dawa hi jawab ban jata tha. Ab unverified
                    # saaf likha jayega, "ho gaya" nahi kaha jayega.
                    job["_verified"] = False
                    break
                if verdict.get("done"):
                    job["_verified"] = True
                    _event(job, "step",
                           "Vision se tasdeeq ho gayi: kaam ho gaya")
                    break
                if replans >= _REPLAN_MAX:
                    failures.append({
                        "step": {"action": "screen_vision"},
                        "reason": "yaar screen dekh kar tasdeeq hui ke "
                                  "kaam abhi poora nahi hua, aur "
                                  "koshishon ki hadd poori ho gayi. "
                                  + str(verdict.get("description")
                                        or "")})
                    break
                replans += 1
                _event(job, "step",
                       "Vision ne kaha kaam adhoora hai, naya plan "
                       "bana raha hoon (%d/%d)" % (replans, _REPLAN_MAX))
                new_steps = _replan_steps(job, verdict, done)
                if not new_steps:
                    failures.append({
                        "step": {"action": "screen_vision"},
                        "reason": "yaar screen dekh kar tasdeeq hui ke "
                                  "kaam adhoora hai, lekin naya plan "
                                  "nahi ban saka. "
                                  + str(verdict.get("description")
                                        or "")})
                    break
                failures = _execute_steps(job, new_steps, ask, done,
                                          attachments, task_id)
            if failures and failures[0]["reason"].startswith("stopped by Owner"):
                outcome = "stopped"  # noqa: F841 (set again below for clarity)
                outcome = "stopped"
                job["answer"] = ("Tum ne control le liya, main ruk gaya. Aadha kaam ho sakta hai, aage kuch nahi kiya." if job.get("_gui") else "Yaar tum ne rok diya, main ruk gaya. Kuch aage nahi kiya.")
            elif failures:
                outcome = "failed"
                # Plan ka reply dawa ho sakta hai jo fail ke baad jhoota
                # hai, is liye fail par jawab asal natijay se banta hai.
                job["answer"] = plan_invalid or _failure_answer(
                    done, failures, job.get("_summaries"))
            else:
                outcome = "done"
                if gui_done and not job.get("_verified"):
                    wajah = job.get("_verify_error") or \
                        "screen se tasdeeq nahi ho saki"
                    job["answer"] = (
                        "Yaar steps chal gaye lekin screen dekh kar "
                        "tasdeeq nahi ho saki: %s Is liye 'ho gaya' "
                        "nahi keh sakta, screen par ek nazar khud "
                        "dekh lo." % wajah)
                else:
                    job["answer"] = answer or "Yaar kaam ka natija saaf nahi mila, ho gaya nahi keh sakta."
                    _sums = job.get("_summaries") or []
                    if _sums and not any(x in job["answer"] for x in _sums):
                        job["answer"] = " ".join(_sums)
            if outcome == "done" and job.get("_verified", True):
                features.clear_checkpoint()
            job["status"] = outcome
            try:
                features.save_last_task(job["command"], outcome,
                                        job.get("answer") or "")
            except Exception:
                pass
            if task_id:
                try:
                    pc_agent._req("POST", "/report", {
                        "task_id": task_id, "command": job["command"],
                        "source": job["source"],
                        "steps_done": done, "failures": failures,
                        "outcome": outcome,
                        # Plan wala dawa nahi, asal natija wala jawab:
                        # fail par phone/desktop par jhoota "ho gaya"
                        # kabhi na jaye, conversation sync bhi yehi hai.
                        "reply": job.get("answer") or answer,
                        "agent_history_ref":
                            _job_history_ref(job, "agent"),
                        "idempotency_key": job.get("idempotency_key"),
                        "kind": _job_kind(job),
                        "timings": job["timings"],
                        "attachments": attachments})
                except Exception:
                    pass
            if job["queue_id"] is not None:
                try:
                    _queue_update(job["queue_id"],
                                  "done" if outcome == "done" else outcome,
                                  task_id=task_id)
                except Exception:
                    pass
        except _StoppedByOwner:
            job["status"] = "stopped"
            job["answer"] = ("Tum ne control le liya, main ruk gaya. Aadha kaam ho sakta hai, aage kuch nahi kiya." if job.get("_gui") else "Yaar tum ne rok diya, main ruk gaya. Kuch aage nahi kiya.")
            if job["queue_id"] is not None:
                try:
                    _queue_update(job["queue_id"], "stopped", task_id=task_id)
                except Exception:
                    pass
        except Exception as exc:  # noqa: BLE001 — honest, no traceback to UI
            job["status"] = "failed"
            job["error"] = settings_store.redact_secrets(str(exc))
            job["answer"] = _dost_failure_reason(exc)
            if job["queue_id"] is not None:
                try:
                    _queue_update(job["queue_id"], "failed", task_id=task_id)
                except Exception:
                    pass
        finally:
            _record_job_answer(job)  # done/failed/stopped, asal jawab hi
            control_overlay.end_job()
            job["finished_at"] = time.time(); job["timings"]["pc_finished_at"] = int(job["finished_at"]*1000); job["timings"]["pc_total_ms"] = int((job["finished_at"]-(job["started_at"] or job["finished_at"]))*1000)
            job["approval"] = None


def _check_queue_once():
    reply = pc_agent._req("GET", "/queue")
    # Phone Stop pehle: chal raha/approval par atka job asal mein
    # rukay, naya kaam claim karnay se pehle.
    _apply_queue_stops(reply)
    rows = reply.get("queue", []) if isinstance(reply, dict) else []
    if not isinstance(rows, list):
        return
    stopped_ids = _stopped_ids_from_reply(reply)
    for row in rows[:100]:
        if not isinstance(row, dict):
            continue
        qid = row.get("id")
        if row.get("source") != "remote-phone" or row.get("status") != "queued" or qid in _seen_queue_ids or str(qid) in stopped_ids:
            continue
        command = str(row.get("command") or "").strip()
        if not command or len(command) > MAX_COMMAND_CHARS:
            continue
        _seen_queue_ids.add(qid)
        if len(_seen_queue_ids) > 5000:
            _seen_queue_ids.clear()
            _seen_queue_ids.add(qid)
        job = _new_job(command, source="remote-phone", queue_id=qid)
        try:
            claim = _queue_update(qid, "running")  # atomic claim
            if isinstance(claim, dict) and claim.get("claimed") is False:
                continue  # another PC instance won this item
        except Exception:
            pass  # older Worker without claim support: proceed as before
        job["timings"]["queue_seen_at"] = int(time.time()*1000)
        threading.Thread(target=_run_job, args=(job,), daemon=True).start()
    try:
        files = pc_agent._req("GET", "/files/pending").get("files", [])
        for f in (files or [])[:20]:
            if not isinstance(f, dict) or not f.get("name") or not f.get("data"):
                continue
            raw = base64.b64decode(str(f["data"]), validate=True)
            if len(raw) > 10_000_000:
                continue
            features.save_inbox_file(f["name"], raw)
            pc_agent._req("POST", "/files/ack", {"id": f["id"]})
    except Exception:
        pass

def _queue_poller():
    """Fallback only: live WebSocket push wakes this immediately; otherwise
    check every 15s for reconnect/offline recovery (not 1s polling)."""
    while True:
        _queue_wake.wait(15.0)
        _queue_wake.clear()
        try:
            _flush_history_outbox()
            _check_queue_once()
        except Exception:
            continue


# ------------------------------------------------- background research
# PC har waqt on rahega (owner hidayat 2026-12-13): agent background
# mein khud research karke seekhta rahe. Desktop sirf tick bhejta
# hai; waqt ki hadd, mauzu, quota aur knowledge sab Worker par hai.
# Owner ka kaam chal raha ho, CPU zyada busy ho, ya battery kam aur
# plug na laga ho to tick nahi jata, PC sust nahi hota.
def _owner_busy():
    with _jobs_lock:
        return any(j.get("status") in ("running", "awaiting_approval",
                                       "queued")
                   for j in _jobs.values())


def _research_tick_once():
    if _owner_busy():
        return "owner_busy"
    try:
        cpu = _cpu_percent()
    except Exception:
        cpu = None
    if cpu is not None and cpu > 70:
        return "cpu_busy"
    try:
        import psutil
        battery = psutil.sensors_battery()
        if battery is not None and not battery.power_plugged \
                and battery.percent is not None and battery.percent < 30:
            return "battery_low"
    except Exception:
        pass
    reply = pc_agent._req("POST", "/world", {"action": "research_tick"})
    if isinstance(reply, dict) and reply.get("ok"):
        return "ticked"
    return "worker_error"


def _background_research_loop():
    while True:
        time.sleep(60)
        try:
            _research_tick_once()
        except Exception:
            continue

# ---------------------------------------------------------- live WebSocket
def _ws_send(sock, payload, opcode=0x81):
    data = payload.encode() if isinstance(payload, str) else payload
    mask = os.urandom(4)
    header = bytearray([opcode])
    if len(data) < 126:
        header.append(0x80 | len(data))
    elif len(data) < 65536:
        header.append(0x80 | 126); header += struct.pack("!H", len(data))
    else:
        header.append(0x80 | 127); header += struct.pack("!Q", len(data))
    header += mask
    sock.sendall(bytes(header) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

def _ws_recv_exact(sock, count):
    chunks = []
    while count:
        chunk = sock.recv(count)
        if not chunk:
            raise ConnectionError("websocket closed")
        chunks.append(chunk); count -= len(chunk)
    return b"".join(chunks)

MAX_WS_FRAME = 65_536


def _ws_recv(sock):
    first, second = _ws_recv_exact(sock, 2)
    if not (first & 0x80) or (first & 0x70):
        raise ConnectionError("invalid websocket frame (fragmented/RSV)")
    opcode = first & 0x0f; length = second & 0x7f
    if length == 126:
        length = struct.unpack("!H", _ws_recv_exact(sock, 2))[0]
    elif length == 127:
        length = struct.unpack("!Q", _ws_recv_exact(sock, 8))[0]
    if length > MAX_WS_FRAME:
        raise ConnectionError("websocket frame too large")
    mask = _ws_recv_exact(sock, 4) if second & 0x80 else None
    data = _ws_recv_exact(sock, length) if length else b""
    if mask:
        data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    return opcode, data

def _live_ws_loop():
    """Outbound PC -> Cloudflare Durable Object hub. Heartbeat + reconnect
    with backoff. Queue in D1 remains durable fallback."""
    delay = 1.0
    while True:
        sock = None
        try:
            worker_url, token = settings_store.load_connection_credentials()
            if not worker_url or not token:
                time.sleep(5); continue
            worker_url = settings_store.validate_worker_url(worker_url)
            parsed = urllib.parse.urlparse(worker_url)
            host = parsed.hostname; port = parsed.port or 443
            if not host:
                raise ConnectionError("invalid worker url")
            raw = socket.create_connection((host, port), timeout=15)
            sock = ssl.create_default_context().wrap_socket(raw, server_hostname=host)
            sock.settimeout(35)
            key = base64.b64encode(os.urandom(16)).decode()
            request = (
                "GET /pc/ws HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\n"
                "Connection: Upgrade\r\nSec-WebSocket-Key: %s\r\n"
                "Sec-WebSocket-Version: 13\r\nAuthorization: Bearer %s\r\n"
                "User-Agent: PC-Agent/1.0\r\n\r\n" % (host, key, token))
            sock.sendall(request.encode())
            response = b""
            while b"\r\n\r\n" not in response:
                if len(response) > 16384:
                    raise ConnectionError("websocket handshake too large")
                chunk = sock.recv(4096)
                if not chunk:
                    raise ConnectionError("websocket handshake closed")
                response += chunk
            if b" 101 " not in response.split(b"\r\n", 1)[0]:
                raise ConnectionError("websocket handshake failed")
            accept = base64.b64encode(hashlib.sha1(
                (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()
            ).digest()).decode()
            if ("sec-websocket-accept: " + accept).encode() not in response.lower().replace(b"sec-websocket-accept:", b"sec-websocket-accept: "):
                # Case-insensitive header name; value is case-sensitive base64.
                if accept.encode() not in response:
                    raise ConnectionError("websocket accept key mismatch")
            _live.update(connected=True, last_error=None, last_event_at=time.time())
            delay = 1.0; _queue_wake.set()
            last_ping = 0.0
            while True:
                if time.time() - last_ping > 20:
                    _ws_send(sock, json.dumps({"type": "ping", "at": int(time.time()*1000)}))
                    last_ping = time.time()
                try:
                    opcode, data = _ws_recv(sock)
                except socket.timeout:
                    continue
                _live["last_event_at"] = time.time()
                if opcode == 8:
                    raise ConnectionError("websocket closed by server")
                if opcode == 9:  # ping -> pong
                    _ws_send(sock, b"", opcode=0x8A)
                    continue
                if opcode != 1:
                    continue
                try:
                    event = json.loads(data.decode())
                except Exception:
                    continue
                if not isinstance(event, dict):
                    continue
                if event.get("type") in ("queue", "hello"):
                    _queue_wake.set()
                elif event.get("type") in (
                        "queue_status", "queue_stop", "stopped") \
                        and event.get("queue_id") is not None:
                    # Hub ka stop signal pehle ignore hota tha
                    # (audit 2026-12-22): chal raha job asal mein
                    # rukay.
                    if str(event.get("status") or "stopped") \
                            == "stopped":
                        _apply_queue_stops(
                            {"stopped_ids": [event["queue_id"]]})
                    _queue_wake.set()
                elif event.get("type") == "approval" \
                        and isinstance(event.get("approved"), bool) \
                        and event.get("queue_id") is not None:
                    with _jobs_lock:
                        jobs = list(_jobs.values())
                    for job in jobs:
                        # Only while actually awaiting approval,
                        # aur round match kare to hi (purani
                        # approval aglay step par na lagay).
                        event_round = (event.get("approval_round")
                                       or event.get("approval_id"))
                        if str(job.get("queue_id")) == str(event.get("queue_id")) \
                                and job.get("status") == "awaiting_approval" \
                                and (event_round is None
                                     or str(event_round) == str(
                                         job.get("_approval_round_id"))):
                            job["_approval_value"] = event["approved"]
                            job["_approval_event"].set()
        except Exception as exc:
            _live.update(connected=False, last_error=settings_store.redact_secrets(str(exc))[:200])
        finally:
            if sock:
                try: sock.close()
                except Exception: pass
        time.sleep(delay); delay = min(30.0, delay * 2)


# ---------------------------------------------------------------- system
# Real readings only. psutil is preferred; without it, Windows uses
# Win32 APIs via ctypes and Linux uses /proc. Anything unknown is
# returned as None so the UI shows "—" instead of a fake 0%.
_last_cpu = {"total": None, "idle": None, "pct": None}


def _cpu_pct_from_times(prev_total, prev_idle, total, idle):
    """Pure helper: CPU busy % between two (total, idle) samples."""
    if prev_total is None or total <= prev_total:
        return None
    dt, di = total - prev_total, idle - prev_idle
    return max(0.0, min(100.0, 100.0 * (1 - di / dt)))


def _ram_pct(total, available):
    if not total:
        return None
    return max(0.0, min(100.0, 100.0 * (1 - available / total)))


def _windows_uptime_seconds():
    """Seconds since boot, excluding sleep/hibernate time.

    GetTickCount64 and psutil.boot_time() both keep counting across
    Fast Startup shutdowns and hibernation, so a PC switched on this
    morning can report days of "uptime" — the wrong value the user
    saw. QueryInterruptTimePrecise counts only awake time since boot
    (100 ns units), which matches what a person means by uptime.
    Returns None when unavailable so the UI shows a dash, not a guess.
    """
    import ctypes
    try:
        ticks = ctypes.c_ulonglong(0)
        if ctypes.windll.kernel32.QueryInterruptTimePrecise(
                ctypes.byref(ticks)):
            seconds = int(ticks.value // 10_000_000)
            if 0 <= seconds < 10 * 365 * 86400:
                return seconds
    except Exception:
        pass
    try:
        return int(ctypes.windll.kernel32.GetTickCount64() // 1000)
    except Exception:
        return None


def _windows_ram_percent():
    import ctypes

    class _MemStatus(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong),
                    ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong),
                    ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong),
                    ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong),
                    ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]

    status = _MemStatus()
    status.dwLength = ctypes.sizeof(_MemStatus)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    return _ram_pct(status.ullTotalPhys, status.ullAvailPhys)


def _windows_cpu_times():
    import ctypes

    class _FileTime(ctypes.Structure):
        _fields_ = [("dwLowDateTime", ctypes.c_ulong),
                    ("dwHighDateTime", ctypes.c_ulong)]

        def value(self):
            return (self.dwHighDateTime << 32) | self.dwLowDateTime

    idle, kernel, user = _FileTime(), _FileTime(), _FileTime()
    if not ctypes.windll.kernel32.GetSystemTimes(
            ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
        return None
    # kernel time includes idle time on Windows
    return kernel.value() + user.value(), idle.value()


def _cpu_percent():
    try:
        import psutil
        return float(psutil.cpu_percent(interval=None))
    except Exception:
        pass
    try:
        if platform.system() == "Windows":
            total, idle = _windows_cpu_times()
        else:  # Linux /proc/stat delta
            with open("/proc/stat", encoding="utf-8") as fh:
                parts = [int(x) for x in fh.readline().split()[1:]]
            idle, total = parts[3] + parts[4], sum(parts)
        pct = _cpu_pct_from_times(_last_cpu["total"], _last_cpu["idle"],
                                  total, idle)
        if pct is not None:
            _last_cpu["pct"] = pct
        _last_cpu["total"], _last_cpu["idle"] = total, idle
        return _last_cpu["pct"]
    except Exception:
        return None


def system_readings():
    cpu = _cpu_percent()
    ram = disk = uptime = None
    is_windows = platform.system() == "Windows"
    try:
        import psutil
        ram = float(psutil.virtual_memory().percent)
        disk = float(psutil.disk_usage("C:\\" if is_windows else "/").percent)
        uptime = (_windows_uptime_seconds() if is_windows
                  else max(0, int(time.time() - psutil.boot_time())))
    except Exception:
        try:
            if is_windows:
                ram = _windows_ram_percent()
                uptime = _windows_uptime_seconds()
            else:
                with open("/proc/meminfo", encoding="utf-8") as fh:
                    info = {ln.split(":")[0]: int(ln.split()[1])
                            for ln in fh if ":" in ln}
                ram = _ram_pct(info["MemTotal"], info["MemAvailable"])
                with open("/proc/uptime", encoding="utf-8") as fh:
                    uptime = int(float(fh.read().split()[0]))
        except Exception:
            pass
        try:
            usage = shutil.disk_usage("C:\\" if is_windows else "/")
            disk = 100.0 * usage.used / usage.total
        except Exception:
            disk = None

    def _round(v):
        return None if v is None else round(v)

    return {"ok": True, "cpu": _round(cpu), "ram": _round(ram),
            "disk": _round(disk), "uptime_seconds": uptime,
            "platform": platform.system()}


# ---------------------------------------------------------------- mic
_mic = {"stop": None, "chunks": [], "started": None, "error": None}
_mic_lock = threading.Lock()  # one recording/transcription at a time (quota)


def mic_start():
    try:
        if not settings_store.load_settings().get("microphone_enabled", True):
            return {"ok": False, "error": "Microphone is turned off in Settings."}
    except Exception:
        pass
    if _mic["stop"] is not None:
        return {"ok": False, "error": "Microphone is already recording."}
    try:
        import sounddevice as sd
    except Exception as exc:
        return {"ok": False,
                "error": "Microphone needs sounddevice on the laptop: %s" % exc}
    _mic.update(stop=threading.Event(), chunks=[],
                started=time.monotonic(), error=None)

    def _record():
        try:
            def callback(indata, frames, _t, status):
                if status:
                    _mic["error"] = str(status)
                _mic["chunks"].append(indata.copy())
            with sd.InputStream(samplerate=16000, channels=1,
                                dtype="float32", callback=callback):
                while not _mic["stop"].wait(0.04):
                    if time.monotonic() - _mic["started"] >= 60:
                        break
        except Exception as exc:  # noqa: BLE001
            _mic["error"] = str(exc)

    threading.Thread(target=_record, daemon=True).start()
    return {"ok": True, "recording": True}


def mic_stop_and_transcribe():
    if not _mic_lock.acquire(blocking=False):
        return {"ok": False, "error": "Transcription already in progress."}
    try:
        return _mic_stop_and_transcribe()
    finally:
        _mic_lock.release()


def _mic_stop_and_transcribe():
    if _mic["stop"] is None:
        return {"ok": False, "error": "Microphone was not recording."}
    _mic["stop"].set()
    time.sleep(0.15)
    chunks, started = _mic["chunks"], _mic["started"]
    _mic.update(stop=None, chunks=[], started=None)
    if _mic["error"] and not chunks:
        return {"ok": False, "error": "Microphone error: %s" % _mic["error"]}
    if not chunks:
        return {"ok": False, "error": "I didn't hear anything — try again, or type it."}
    try:
        import numpy as np
        import soundfile as sf
        audio = np.concatenate(chunks, axis=0)
        seconds = len(audio) / 16000.0
        buf = io.BytesIO()
        sf.write(buf, audio, 16000, format="WAV", subtype="PCM_16")
        wav = buf.getvalue()
    except Exception as exc:
        return {"ok": False, "error": "Could not prepare audio: %s" % exc}
    worker_url, owner_token = settings_store.load_connection_credentials()
    if not worker_url or not owner_token:
        return {"ok": False, "error": "Set the Worker URL and owner token in Settings first."}
    boundary = "----PCAgent" + secrets.token_hex(12)
    body = (
        ("--%s\r\nContent-Disposition: form-data; name=\"audio\"; "
         "filename=\"voice.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
         % boundary).encode() + wav +
        ("\r\n--%s\r\nContent-Disposition: form-data; name=\"seconds\"\r\n\r\n%.2f"
         "\r\n--%s--\r\n" % (boundary, seconds, boundary)).encode())
    req = urllib.request.Request(
        worker_url + "/voice/stt", data=body, method="POST",
        headers={"Authorization": "Bearer " + owner_token,
                 "Content-Type": "multipart/form-data; boundary=" + boundary,
                 "User-Agent": pc_agent.USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        return {"ok": False, "error": "Speech-to-text failed (HTTP %d)." % exc.code}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "Speech-to-text failed: %s" % exc}
    text = str(data.get("text") or "").strip()
    if not text:
        return {"ok": False, "error": "I didn't hear anything — try again, or type it."}
    return {"ok": True, "text": text, "seconds": round(seconds, 2),
            "quota": data.get("quota")}

LIVE_MODELS = ("gemini-4-live", "gemini-3.8-live",
               "gemini-3.1-flash-live-preview")


def live_token(model=None):
    """Mint a single-use Gemini Live ephemeral token via the Worker.

    The real GEMINI_API_KEY stays a Worker secret; the desktop UI only
    ever receives the short-lived token. Owner auth uses the stored
    Worker URL + owner token, same as speech-to-text.
    """
    worker_url, owner_token = settings_store.load_connection_credentials()
    if not worker_url or not owner_token:
        return {"ok": False,
                "error": "Pehle Settings mein Worker URL aur owner token lagao."}
    chosen = model if model in LIVE_MODELS else LIVE_MODELS[0]
    req = urllib.request.Request(
        worker_url + "/remote/live-token",
        data=json.dumps({"model": chosen}).encode(), method="POST",
        headers={"Authorization": "Bearer " + owner_token,
                 "Content-Type": "application/json",
                 "User-Agent": pc_agent.USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = str(json.loads(exc.read().decode()).get("error") or "")
        except Exception:
            pass
        return {"ok": False, "error": "Live call token nahi mila (HTTP %d)%s"
                % (exc.code, (": " + detail) if detail else "")}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "Live call token nahi mila: %s" % exc}
    if not data.get("token"):
        return {"ok": False, "error": str(data.get("error") or
                                          "Live call token nahi mila.")}
    return {"ok": True, "token": data["token"],
            "model": data.get("model") or chosen,
            "mood": data.get("mood"),
            # Core memories + skills, live call instruction ke liye
            "context": data.get("context") or ""}


# ---------------------------------------------------------------- HTTP
_server = None


class Handler(BaseHTTPRequestHandler):
    server_version = "PCAgentBridge/1.0"
    timeout = 15

    def log_message(self, *_args):  # never log requests (may carry settings)
        pass

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin and _origin_allowed(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers",
                             "Content-Type, X-PC-Agent-Bridge, X-PC-Agent-Token")
            self.send_header("Access-Control-Allow-Methods",
                             "GET, POST, DELETE, OPTIONS")
            self.send_header("Vary", "Origin")

    def _send(self, payload, status=200, content_type="application/json"):
        body = payload if isinstance(payload, bytes) else \
            json.dumps(payload).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        """Return dict body, or None after sending a 400/413."""
        raw_len = self.headers.get("Content-Length")
        try:
            length = int(raw_len) if raw_len is not None else 0
        except ValueError:
            self._send({"ok": False, "error": "invalid Content-Length"}, 400)
            return None
        if length < 0 or length > MAX_BODY_BYTES:
            self._send({"ok": False, "error": "request body too large"}, 413)
            return None
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            value = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send({"ok": False, "error": "body must be JSON"}, 400)
            return None
        if not isinstance(value, dict):
            self._send({"ok": False, "error": "body must be a JSON object"}, 400)
            return None
        return value

    def _guard(self):
        host = (self.headers.get("Host") or "").strip().lower()
        host_name = host.rsplit(":", 1)[0] if ":" in host else host
        if host_name not in ("127.0.0.1", "localhost", "[::1]"):
            return False  # DNS-rebinding guard
        if not _origin_allowed(self.headers.get("Origin", "")):
            return False
        if self.headers.get("X-PC-Agent-Bridge") != "1":
            return False
        if BRIDGE_TOKEN:
            supplied = self.headers.get("X-PC-Agent-Token") or ""
            if not hmac.compare_digest(supplied, BRIDGE_TOKEN):
                return False
        return True

    def _preflight(self, bucket="general"):
        if not self._guard():
            self._send({"ok": False, "error": "bridge authentication required"}, 403)
            return False
        if not _rate_ok(bucket):
            self._send({"ok": False, "error": "too many requests — slow down"}, 429)
            return False
        return True

    def _fail(self, exc):
        # Honest but bounded; never leak tracebacks or internal names.
        msg = settings_store.redact_secrets(str(exc))[:300]
        if isinstance(exc, RuntimeError):
            return self._send({"ok": False, "error": msg}, 502)
        return self._send({"ok": False, "error": "The bridge hit an internal error."}, 500)

    def do_OPTIONS(self):
        origin = self.headers.get("Origin", "")
        if origin and not _origin_allowed(origin):
            return self._send({"ok": False, "error": "origin not allowed"}, 403)
        return self._send({}, status=204)

    def do_GET(self):
        if not self._preflight():
            return
        path = urllib.parse.urlparse(self.path).path
        try:
            if path == "/api/health":
                worker_url, token = settings_store.load_connection_credentials()
                return self._send({"ok": True, "bridge": True,
                                   "configured": bool(worker_url and token),
                                   "live": dict(_live)})
            if path == "/api/system":
                return self._send(system_readings())
            if path == "/api/persona":
                return self._send(pc_agent._req("GET", "/persona"))
            if path == "/api/mood":
                return self._send(pc_agent._req("GET", "/mood"))
            if path == "/api/wishes":
                return self._send(pc_agent._req("GET", "/wishes"))
            if path == "/api/world":
                return self._send(pc_agent._req("GET", "/world"))
            if path == "/api/history":
                # Asal history database mein hai; ye local cache hai jo
                # offline bhi dikhta hai. Outbox peeche se flush hota hai.
                threading.Thread(target=_flush_history_outbox,
                                 daemon=True).start()
                return self._send({"ok": True,
                                   "messages": features.load_history(),
                                   "pending_sync":
                                       len(features.pending_history())})
            if path == "/api/conversation":
                query = urllib.parse.parse_qs(
                    urllib.parse.urlparse(self.path).query)
                after = (query.get("after") or ["0"])[0]
                limit = (query.get("limit") or ["80"])[0]
                if not after.isdigit() or not limit.isdigit():
                    return self._send({"ok": False,
                                       "error": "after/limit number hon"},
                                      400)
                _flush_history_outbox()
                reply = pc_agent._req(
                    "GET", "/conversation?after=%s&limit=%s"
                    % (after, limit))
                # Server sync wali baatein local history mein merge,
                # duplicate baghair, taake offline bhi dikhen.
                try:
                    features.merge_history(reply.get("messages"))
                except Exception:
                    pass
                # Purana Worker canonical_id na de to ref hi canonical
                # hai; UI ki pehchan dono shakal mein ek rehti hai.
                if isinstance(reply, dict) and isinstance(
                        reply.get("messages"), list):
                    for msg in reply["messages"]:
                        if isinstance(msg, dict) and not msg.get(
                                "canonical_id") and msg.get("ref"):
                            msg["canonical_id"] = msg["ref"]
                return self._send(reply)
            if path == "/api/quota":
                return self._send(pc_agent._req("GET", "/quota"))
            if path == "/api/settings":
                return self._send({"ok": True,
                                   "settings": settings_store.load_settings()})
            if path == "/api/memory":
                return self._send(pc_agent._req("GET", "/memory"))
            if path == "/api/skills":
                return self._send(pc_agent._req("GET", "/skills"))
            if path == "/api/pc-health":
                return self._send(features.pc_health())
            if path == "/api/shortcuts":
                return self._send(features.list_shortcuts())
            if path == "/api/resume":
                cp = features.load_checkpoint()
                return self._send({"ok": bool(cp), "checkpoint": cp})
            if path == "/api/remote/status":
                return self._send({"ok": True, "paired": bool(_remote_code["code"]),
                                   "code": _remote_code["code"],
                                   "expires_at": _remote_code["expires_at"]})
            if path == "/api/jobs":
                # Recent jobs (newest last) so the desktop UI can discover
                # remote-phone jobs it did not start itself. Without this
                # a phone command ran on the PC but never appeared in the
                # desktop app, because the UI only polled its own job id.
                with _jobs_lock:
                    jobs = [_public_job(j) for j in _jobs.values()]
                return self._send({"ok": True, "jobs": jobs[-20:]})
            if path.startswith("/api/jobs/"):
                job = _jobs.get(path.rsplit("/", 1)[-1])
                if not job:
                    return self._send({"ok": False, "error": "unknown job"}, 404)
                return self._send({"ok": True, "job": _public_job(job)})
            return self._send({"ok": False, "error": "not found"}, 404)
        except Exception as exc:  # noqa: BLE001
            return self._fail(exc)

    def do_DELETE(self):
        if not self._preflight("sensitive"):
            return
        parsed = urllib.parse.urlparse(self.path)
        try:
            query = urllib.parse.parse_qs(parsed.query)
            if parsed.path == "/api/history":
                # Confirm UI mein ho chuka; ab DATABASE aur local cache
                # dono saaf. DB na mile to pending tombstone reh jata
                # hai, purani copy merge se wapas nahi ayegi aur server
                # miltay hi DB bhi saaf ho jayega.
                cleared_at = time.time()
                db_ok = False
                try:
                    reply = pc_agent._req("DELETE", "/conversation",
                                          timeout=5)
                    db_ok = bool(isinstance(reply, dict)
                                 and reply.get("ok"))
                except Exception:
                    db_ok = False
                features.clear_history()
                features.set_history_clear_pending(not db_ok, cleared_at)
                return self._send({"ok": True, "db_cleared": db_ok,
                                   "local_cleared": True,
                                   "pending_db_clear": not db_ok})
            if parsed.path in ("/api/skills", "/api/memory"):
                ident = (query.get("id") or [""])[0]
                if not ident.isdigit():
                    return self._send({"ok": False, "error": "id is required"}, 400)
                return self._send(pc_agent._req(
                    "DELETE", "%s?id=%s" % (parsed.path, ident)))
            return self._send({"ok": False, "error": "not found"}, 404)
        except Exception as exc:  # noqa: BLE001
            return self._fail(exc)

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        bucket = ("command" if path == "/api/command"
                  else "mic" if path.startswith("/api/mic/") or path == "/api/live/token"
                  else "sensitive")
        if not self._preflight(bucket):
            return
        body = self._body()
        if body is None:
            return
        try:
            if path == "/api/shutdown":
                self._send({"ok": True, "shutting_down": True})
                if _server is not None:
                    threading.Thread(target=_server.shutdown, daemon=True).start()
                return
            if path == "/api/command":
                command = str(body.get("command") or "").strip()
                if not command:
                    return self._send({"ok": False, "error": "command is required"}, 400)
                if len(command) > MAX_COMMAND_CHARS:
                    return self._send({"ok": False, "error": "command is too long"}, 400)
                source = ("call" if body.get("source") == "call"
                          else "laptop")
                job, created = _submit_job(
                    command, source=source,
                    idempotency_key=body.get("idempotency_key"),
                    kind=body.get("kind"))
                if created:
                    threading.Thread(target=_run_job, args=(job,),
                                     daemon=True).start()
                return self._send({
                    "ok": True, "job": _public_job(job),
                    "duplicate": not created,
                    "idempotency_key": job.get("idempotency_key")})
            if path.startswith("/api/jobs/") and path.endswith("/approve"):
                job = _jobs.get(path.split("/")[3])
                if not job:
                    return self._send({"ok": False, "error": "unknown job"}, 404)
                if job["status"] != "awaiting_approval":
                    return self._send(
                        {"ok": False, "error": "job is not awaiting approval"}, 409)
                if not isinstance(body.get("approved"), bool):
                    return self._send(
                        {"ok": False, "error": "approved must be true or false"}, 400)
                job["_approval_value"] = body["approved"]
                job["_approval_event"].set()
                return self._send({"ok": True, "job": _public_job(job)})
            if path.startswith("/api/jobs/") and path.endswith("/stop"):
                job = _jobs.get(path.split("/")[3])
                if not job:
                    return self._send({"ok": False, "error": "unknown job"}, 404)
                job["_stop_event"].set()
                job["_approval_value"] = False
                job["_approval_event"].set()
                if job["status"] in ("queued", "awaiting_approval"):
                    job["status"] = "stopped"
                    job["answer"] = ("Tum ne control le liya, main ruk gaya. Aadha kaam ho sakta hai, aage kuch nahi kiya." if job.get("_gui") else "Yaar tum ne rok diya, main ruk gaya. Kuch aage nahi kiya.")
                return self._send({"ok": True, "job": _public_job(job)})
            if path == "/api/live/token":
                return self._send(live_token(body.get("model")))
            if path == "/api/mic/start":
                return self._send(mic_start())
            if path == "/api/mic/stop":
                return self._send(mic_stop_and_transcribe())
            if path == "/api/memory":
                return self._send(pc_agent._req("POST", "/memory", body))
            if path == "/api/skills":
                return self._send(pc_agent._req("POST", "/skills", body))
            if path == "/api/shortcuts":
                return self._send(features.save_shortcut(
                    body.get("name", ""), body.get("command", "")))
            if path == "/api/resume":
                cp = features.load_checkpoint()
                if not cp:
                    return self._send({"ok": False, "error": "No unfinished task."})
                job = _new_job(cp["command"], source="laptop")
                threading.Thread(target=_run_job, args=(job,), daemon=True).start()
                return self._send({"ok": True, "job": _public_job(job), "checkpoint": cp})
            if path == "/api/settings":
                updates = body.get("settings") or {}
                if not isinstance(updates, dict):
                    return self._send({"ok": False, "error": "settings must be an object"}, 400)
                token = body.get("owner_token")  # write-only, never echoed
                saved = settings_store.save_settings(
                    updates, token=token,
                    clear_token=body.get("clear_token") is True)
                return self._send({"ok": True, "settings": saved})
            if path == "/api/persona":
                return self._send(pc_agent._req(
                    "POST", "/persona", {"persona": body.get("persona")}))
            if path == "/api/mood":
                return self._send(pc_agent._req(
                    "POST", "/mood", {"mood": body.get("mood")}))
            if path == "/api/wishes":
                return self._send(pc_agent._req(
                    "POST", "/wishes",
                    {"action": body.get("action"), "key": body.get("key"),
                     "status": body.get("status"),
                     "force": body.get("force") is True}))
            if path == "/api/world":
                return self._send(pc_agent._req(
                    "POST", "/world",
                    {"action": body.get("action"), "key": body.get("key"),
                     "status": body.get("status"),
                     "hours": body.get("hours"),
                     "enabled": body.get("enabled") is True}))
            if path == "/api/conversation":
                # Desktop call transcript pehle local history mein (server
                # band ho tab bhi mehfooz), phir server par taake mobile
                # par bhi wohi guftagu dikhe. Ref dono jagah ek hi, is
                # liye sync merge par duplicate nahi banta. Secret
                # filter local bhi hai aur Worker par bhi.
                role = "agent" if body.get("role") == "agent" else "user"
                ref = body.get("ref") or body.get("canonical_id")
                if not (isinstance(ref, str) and ref.strip()
                        and len(ref.strip()) <= 120
                        and not any(c.isspace() for c in ref.strip())):
                    ref = _canonical_ref(_clean_idempotency_key(
                        body.get("idempotency_key")), role)
                    # Call transcript ki key pehle se role wali hoti
                    # hai (call:<uuid>:user); wohi ref hai, dohra
                    # suffix kabhi na lage.
                    raw_key = _clean_idempotency_key(
                        body.get("idempotency_key"))
                    if raw_key and raw_key.endswith((":" + role,)):
                        ref = raw_key
                ref = ref or "call:%d:%s" % (
                    int(time.time() * 1000), role)
                # _record_history cache + database dono karta hai;
                # server band ho to outbox se baad mein chala jayega.
                entry = _record_history(
                    body.get("role"), body.get("text"), source="pc",
                    kind=body.get("kind") or "call", ref=ref)
                row = next((e for e in features.load_history()
                            if e.get("ref") == ref), None)
                saved = bool(row and row.get("synced"))
                return self._send({"ok": True, "saved": saved,
                                   "queued": not saved, "ref": ref,
                                   "canonical_id": ref,
                                   "idempotency_key":
                                       body.get("idempotency_key")})
            if path == "/api/remote/pair":
                reply = pc_agent._req("POST", "/remote/pair", {})
                _remote_code["code"] = reply.get("code")
                _remote_code["expires_at"] = reply.get("expires_at")
                qr_svg = None
                try:
                    import qrcode
                    import qrcode.image.svg
                    img = qrcode.make(reply.get("remote_url") or "",
                                      image_factory=qrcode.image.svg.SvgPathImage)
                    buf = io.BytesIO()
                    img.save(buf)
                    qr_svg = buf.getvalue().decode()
                    # qrcode's SVG starts with an XML declaration; the UI
                    # only accepts a bare <svg> element, so strip the
                    # prolog (otherwise QR silently falls back to URL).
                    start = qr_svg.find("<svg")
                    qr_svg = qr_svg[start:] if start >= 0 else None
                except Exception:
                    qr_svg = None  # UI shows code + link instead
                return self._send({"ok": True, "code": reply.get("code"),
                                   "remote_url": reply.get("remote_url"),
                                   "expires_at": reply.get("expires_at"),
                                   "qr_svg": qr_svg})
            if path == "/api/remote/revoke":
                code = body.get("code") or _remote_code["code"]
                reply = pc_agent._req("POST", "/remote/revoke", {"code": code})
                _remote_code.update(code=None, expires_at=None)
                return self._send(reply)
            return self._send({"ok": False, "error": "not found"}, 404)
        except Exception as exc:  # noqa: BLE001
            return self._fail(exc)


class _BridgeServer(ThreadingHTTPServer):
    # ThreadingHTTPServer sets allow_reuse_address=1. On Windows
    # SO_REUSEADDR lets a second process bind a port that is already
    # listening, so a busy fixed port would silently be shared instead
    # of raising OSError and falling back to a free port.
    allow_reuse_address = False
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(
                socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_server(port=None):
    """Bind loopback; a busy fixed port falls back to a free port."""
    requested = PORT if port is None else port
    try:
        server = _BridgeServer((HOST, requested), Handler)
    except OSError:
        if requested == 0:
            raise
        server = _BridgeServer((HOST, 0), Handler)
    return server


def main():
    global _server
    _cpu_percent()  # prime the delta-based CPU reading
    _server = make_server()
    actual_port = _server.server_address[1]
    threading.Thread(target=_queue_poller, daemon=True).start()
    threading.Thread(target=_background_research_loop, daemon=True).start()
    threading.Thread(target=_live_ws_loop, daemon=True).start()
    # Machine-readable handshake for the Tauri shell (stdout pipe).
    print("PC_AGENT_BRIDGE_READY " + json.dumps(
        {"host": HOST, "port": actual_port}), flush=True)
    print("PC Agent bridge on http://%s:%d" % (HOST, actual_port), flush=True)
    try:
        _server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        _server.server_close()


if __name__ == "__main__":
    main()
