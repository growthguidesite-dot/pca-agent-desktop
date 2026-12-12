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
import base64

HOST = "127.0.0.1"
# 0 = pick a free port (production sidecar). A fixed port is only for dev;
# if it is busy we fall back to a free port and announce the real one.
PORT = int(os.environ.get("PC_AGENT_BRIDGE_PORT", "0"))
BRIDGE_TOKEN = os.environ.get("PC_AGENT_BRIDGE_TOKEN", "").strip()
MAX_BODY_BYTES = 262_144
MAX_COMMAND_CHARS = 4_000
ALLOWED_ORIGINS = {"tauri://localhost", "http://tauri.localhost",
                   "https://tauri.localhost"}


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
_jobs_lock = threading.Lock()
_job_seq = [0]
_run_lock = threading.Lock()          # commands run one by one, never parallel
_remote_code = {"code": None, "expires_at": None}
_seen_queue_ids = set()
_live = {"connected": False, "last_event_at": None, "last_error": None}
_queue_wake = threading.Event()


def _new_job(command, source="laptop", queue_id=None):
    with _jobs_lock:
        _job_seq[0] += 1
        job_id = "job-%d" % _job_seq[0]
        job = {
            "id": job_id, "command": command, "source": source,
            "queue_id": queue_id, "status": "queued", "events": [],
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


def _event(job, kind, text):
    job["events"].append({"kind": kind, "text": str(text)[:500],
                          "at": round(time.time(), 3)})
    del job["events"][:-200]


def _public_job(job):
    return {k: v for k, v in job.items() if not k.startswith("_")}


def _queue_update(queue_id, status, task_id=None):
    body = {"queue_id": queue_id, "status": status}
    if task_id:
        body["task_id"] = task_id
    return pc_agent._req("POST", "/queue/update", body)


def _phone_approval(queue_id):
    """Return True/False if the phone recorded a decision, else None."""
    try:
        rows = pc_agent._req("GET", "/queue").get("queue", [])
    except Exception:
        return None
    for row in rows:
        if str(row.get("id")) == str(queue_id):
            value = str(row.get("approval") or "").strip().lower()
            if value == "approved":
                return True
            if value == "denied":
                return False
    return None


def _make_approval_callback(job):
    def ask(question):
        # Clear any stale/pre-sent decision: approval only counts while
        # this question is actually being asked.
        job["_approval_event"].clear()
        job["_approval_value"] = None
        job["approval"] = {"question": str(question)}
        job["status"] = "awaiting_approval"
        _event(job, "approval", question)
        if job["queue_id"] is not None:
            try:
                _queue_update(job["queue_id"], "awaiting_approval")
            except Exception as exc:  # phone YES/NO just will not show
                _event(job, "step", "Phone approval signal failed: %s" % exc)
        deadline = time.time() + 600
        while time.time() < deadline:
            if job["_stop_event"].is_set():
                job["_approval_value"] = False
                break
            if job["_approval_event"].wait(0.5):
                break
            if job["queue_id"] is not None:
                phone = _phone_approval(job["queue_id"])
                if phone is not None:
                    job["_approval_value"] = phone
                    break
        approved = job["_approval_value"] is True
        job["approval"] = None
        job["_approval_event"].clear()
        job["_approval_value"] = None
        job["status"] = "running"
        _event(job, "step", "Approved on screen." if approved
               else "Not approved — step skipped.")
        return approved
    return ask


class _StoppedByOwner(Exception):
    pass


SCREEN_COMMAND = "__pc_agent_screen__"


def _queue_stopped(queue_id):
    try:
        rows = pc_agent._req("GET", "/queue").get("queue", [])
    except Exception:
        return False
    return any(str(r.get("id")) == str(queue_id)
               and r.get("status") == "stopped" for r in rows or [])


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


def _run_job(job):
    with _run_lock:  # sequential: one command at a time
        if job["_stop_event"].is_set():
            job["status"] = "stopped"
            job["answer"] = "Stopped before it started. Nothing was done."
            job["finished_at"] = time.time()
            return
        job["status"] = "running"
        job["started_at"] = time.time(); job["timings"]["pc_started_at"] = int(job["started_at"]*1000)
        _event(job, "step", "Thinking…")
        task_id = None
        attachments = []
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
                effective = shortcut["command"] if shortcut.get("ok") else job["command"]
                reply = pc_agent._req(
                    "POST", "/command",
                    {"command": effective, "source": job["source"]})
                task_id = reply.get("task_id"); job["timings"].update(reply.get("timings") or {}); job["timings"]["brain_done_at"] = int(time.time()*1000)
                job["quota"] = reply.get("quota")
                plan = reply.get("plan") or {}
                steps = plan.get("steps") or []
            if not isinstance(steps, list) or len(steps) > 50:
                raise RuntimeError("Worker plan had too many steps.")
            if job["_stop_event"].is_set():
                raise _StoppedByOwner()
            answer = str(plan.get("reply") or "").strip()
            done, failures = [], []
            ask = _make_approval_callback(job)
            features.save_checkpoint(job["command"], steps, 0, task_id)
            for step_index, step in enumerate(steps):
                if (job["queue_id"] is not None
                        and _queue_stopped(job["queue_id"])):
                    job["_stop_event"].set()
                if job["_stop_event"].is_set():
                    failures.append({"step": step,
                                     "reason": "stopped by Owner"})
                    break
                action = str(step.get("action", "")).strip() if isinstance(step, dict) else ""
                _event(job, "step", "Running: %s" % (action or "step"))
                try:
                    result = pc_agent.do_step(step, approval_callback=ask, stop_event=job['_stop_event'])
                except Exception as exc:  # noqa: BLE001
                    result = {"ok": False, "error": str(exc)}
                if result.get("stopped") or job["_stop_event"].is_set():
                    failures.append({"step": step,
                                     "reason": "stopped by Owner"})
                    break
                if result.get("stopped_by_owner"):
                    failures.append({"step": step,
                                     "reason": "stopped by Owner at approval"})
                    break
                if result.get("ok"):
                    if action == "screenshot" and result.get("path"):
                        att = _upload_screenshot_to_phone(result["path"])
                        if att:
                            attachments.append(att)
                    done.append(step)
                    features.save_checkpoint(job["command"], steps, step_index + 1, task_id)
                    _event(job, "step", "Done: %s" % action)
                else:
                    failures.append({"step": step,
                                     "reason": result.get("error", "failed")})
                    break
            if failures and failures[0]["reason"].startswith("stopped by Owner"):
                outcome = "stopped"  # noqa: F841 (set again below for clarity)
                outcome = "stopped"
                job["answer"] = answer or "Stopped at your word. Nothing else was done."
            elif failures:
                outcome = "failed"
                job["answer"] = (answer + " " if answer else "") + \
                    "One step could not finish: %s" % failures[0]["reason"]
            else:
                outcome = "done"
                job["answer"] = answer or "Done."
            if outcome == "done": features.clear_checkpoint()
            job["status"] = outcome
            if task_id:
                try:
                    pc_agent._req("POST", "/report", {
                        "task_id": task_id, "command": job["command"],
                        "steps_done": done, "failures": failures,
                        "outcome": outcome, "reply": answer,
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
            job["answer"] = "Stopped at your word. Nothing else was done."
            if job["queue_id"] is not None:
                try:
                    _queue_update(job["queue_id"], "stopped", task_id=task_id)
                except Exception:
                    pass
        except Exception as exc:  # noqa: BLE001 — honest, no traceback to UI
            job["status"] = "failed"
            job["error"] = settings_store.redact_secrets(str(exc))
            job["answer"] = "Could not run that: %s" % job["error"]
            if job["queue_id"] is not None:
                try:
                    _queue_update(job["queue_id"], "failed", task_id=task_id)
                except Exception:
                    pass
        finally:
            job["finished_at"] = time.time(); job["timings"]["pc_finished_at"] = int(job["finished_at"]*1000); job["timings"]["pc_total_ms"] = int((job["finished_at"]-(job["started_at"] or job["finished_at"]))*1000)
            job["approval"] = None


def _check_queue_once():
    reply = pc_agent._req("GET", "/queue")
    rows = reply.get("queue", []) if isinstance(reply, dict) else []
    if not isinstance(rows, list):
        return
    for row in rows[:100]:
        if not isinstance(row, dict):
            continue
        qid = row.get("id")
        if row.get("source") != "remote-phone" or row.get("status") != "queued" or qid in _seen_queue_ids:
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
            _check_queue_once()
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
                elif event.get("type") == "approval" \
                        and isinstance(event.get("approved"), bool) \
                        and event.get("queue_id") is not None:
                    with _jobs_lock:
                        jobs = list(_jobs.values())
                    for job in jobs:
                        # Only while actually awaiting approval.
                        if str(job.get("queue_id")) == str(event.get("queue_id")) \
                                and job.get("status") == "awaiting_approval":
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
    import ctypes
    return int(ctypes.windll.kernel32.GetTickCount64() // 1000)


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
        uptime = max(0, int(time.time() - psutil.boot_time()))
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
                  else "mic" if path.startswith("/api/mic/")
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
                job = _new_job(command, source="laptop")
                threading.Thread(target=_run_job, args=(job,),
                                 daemon=True).start()
                return self._send({"ok": True, "job": _public_job(job)})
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
                    job["answer"] = "Stopped at your word. Nothing else was done."
                return self._send({"ok": True, "job": _public_job(job)})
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
