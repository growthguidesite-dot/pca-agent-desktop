"""PC Agent — Hands: Windows-only actions.

Guarded imports: on a non-Windows machine (e.g. Muse's Linux VM) every
function raises a clear NotImplementedError instead of pretending to work.
On the Owner's Windows laptop, install requirements.txt first.

Abilities (Report Part 5):
  move_mouse, click, type_text, open_app, read_ui_list (primary "eyes"),
  screenshot (only when the Brain asks for one), keep_awake.
The client stores NO memory — no files, no database on the PC.
"""
import os
import re
import platform
import subprocess
import sys

IS_WINDOWS = platform.system() == "Windows"


def _need_windows(what):
    raise NotImplementedError(
        f"{what} needs Windows. This machine is {platform.system()}, "
        "so this step is BUILT-NOT-VERIFIED here; run it on the Owner's laptop."
    )


def keep_awake():
    """Ask Windows to stay awake while the agent runs (ES_CONTINUOUS |
    ES_SYSTEM_REQUIRED). No-op / honest error off Windows."""
    if not IS_WINDOWS:
        _need_windows("keep_awake")
    import ctypes
    ES_CONTINUOUS = 0x80000000
    ES_SYSTEM_REQUIRED = 0x00000001
    ctypes.windll.kernel32.SetThreadExecutionState(
        ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
    return {"ok": True, "kept_awake": True}


def allow_sleep():
    if not IS_WINDOWS:
        return {"ok": True, "kept_awake": False}
    import ctypes
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)
    return {"ok": True, "kept_awake": False}


def move_mouse(x, y):
    if not IS_WINDOWS:
        _need_windows("move_mouse")
    import pyautogui
    pyautogui.moveTo(int(x), int(y), duration=0.3)
    return {"ok": True, "x": int(x), "y": int(y)}


def click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("click")
    import pyautogui
    if x is not None and y is not None:
        pyautogui.click(int(x), int(y))
    else:
        pyautogui.click()
    return {"ok": True}


def type_text(text):
    if not IS_WINDOWS:
        _need_windows("type_text")
    import pyautogui
    pyautogui.typewrite(str(text), interval=0.01)
    return {"ok": True, "typed_chars": len(str(text))}


def open_app(name):
    """Open an installed app by name (e.g. 'WhatsApp'). Uses Windows start."""
    if not IS_WINDOWS:
        _need_windows("open_app")
    clean = str(name or "").strip()
    if not clean:
        raise ValueError("open_app needs an app name.")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}", clean):
        raise ValueError("open_app: app name contains a character that is not allowed.")
    aliases = {
        "visual studio code": "code", "vs code": "code", "vscode": "code",
        "google chrome": "chrome", "chrome": "chrome",
        "microsoft edge": "msedge", "edge": "msedge",
        "file explorer": "explorer", "explorer": "explorer",
        "command prompt": "cmd", "cmd": "cmd",
    }
    target = aliases.get(clean.lower(), clean)
    if target == "code":
        candidates = [
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"),
            r"C:\Program Files\Microsoft VS Code\Code.exe",
            r"C:\Program Files (x86)\Microsoft VS Code\Code.exe",
        ]
        exe = next((x for x in candidates if os.path.isfile(x)), None)
        if exe:
            subprocess.Popen([exe])
            return {"ok": True, "opened": clean, "path": exe}
    subprocess.Popen(f'start "" "{target}"', shell=True)  # noqa: S602
    return {"ok": True, "opened": clean, "target": target}


def read_ui_list():
    """Primary eyes: list every button/box/label on screen with name+position.
    Uses pywinauto's Desktop. Returns a plain list of dicts."""
    if not IS_WINDOWS:
        _need_windows("read_ui_list")
    from pywinauto import Desktop
    items = []
    for window in Desktop(backend="uia").windows():
        try:
            for el in window.descendants():
                try:
                    rect = el.rectangle()
                    items.append({
                        "window": window.window_text(),
                        "window_handle": int(window.handle),
                        "process_id": int(window.process_id()),
                        "name": el.window_text(),
                        "type": el.element_info.control_type,
                        "x": (rect.left + rect.right) // 2,
                        "y": (rect.top + rect.bottom) // 2,
                    })
                except Exception:
                    continue
        except Exception:
            continue
    return {"ok": True, "count": len(items), "items": items[:500]}


def screenshot(path):
    """Screenshot ONLY when the Brain asks for one. Saved to the given path."""
    if not IS_WINDOWS:
        _need_windows("screenshot")
    target = _guarded_path(path)
    if not target.lower().endswith(".png"):
        raise ValueError("screenshot path must end in .png")
    import pyautogui
    shot = pyautogui.screenshot()
    shot.save(target)
    return {"ok": True, "path": target}


_SENSITIVE_PARTS = (
    "\\.ssh\\", "\\.aws\\", "\\.gnupg\\", "\\appdata\\roaming\\pc agent\\",
    "\\start menu\\programs\\startup\\", "\\appdata\\local\\google\\chrome\\",
    "\\appdata\\roaming\\mozilla\\", "\\microsoft\\credentials\\",
    "\\microsoft\\vault\\",
)
_SENSITIVE_NAMES = {
    ".env", "id_rsa", "id_ed25519", "id_ecdsa", "credentials", ".netrc",
    "login data", "cookies", "sam", "system", "security",
}

def _normalised(path):
    target = str(path or "").strip()
    if not target:
        raise ValueError("A file path is needed.")
    if "\x00" in target or target.startswith(("\\\\", "//")):
        raise ValueError("Network/UNC paths are not allowed.")
    # Alternate data streams / drive-relative tricks: allow only a drive colon.
    rest = target[2:] if re.match(r"^[A-Za-z]:", target) else target
    if ":" in rest:
        raise ValueError("That path is not allowed.")
    return os.path.realpath(os.path.expandvars(os.path.expanduser(target)))

def _guarded_path(path):
    """Guard for file writes/deletes: never touch system folders, credential
    stores, the app's own settings, or a drive root. Resolves .. and
    symlinks' lexical form first so traversal cannot slip past prefixes."""
    target = _normalised(path)
    low = target.replace("/", "\\").lower() + "\\"
    if re.match(r"^[a-z]:\\$", low):
        raise ValueError("That folder is not allowed.")
    blocked = ("\\windows\\", "\\program files\\",
               "\\program files (x86)\\", "\\programdata\\")
    if any(b in low for b in blocked):
        raise ValueError("That folder is not allowed.")
    if any(b in low for b in _SENSITIVE_PARTS):
        raise ValueError("That folder is protected.")
    if os.path.basename(target).lower() in _SENSITIVE_NAMES:
        raise ValueError("That file is protected.")
    return target

def _guarded_read_path(path):
    """Reads are broader than writes (documents anywhere in the profile),
    but credential/secret files are never readable by an AI-planned step."""
    target = _normalised(path)
    low = target.replace("/", "\\").lower() + "\\"
    if any(b in low for b in _SENSITIVE_PARTS):
        raise ValueError("That folder is protected.")
    name = os.path.basename(target).lower()
    if name in _SENSITIVE_NAMES or name.startswith(".env") \
            or name.endswith((".pem", ".key", ".pfx", ".kdbx")) \
            or name in ("local state", "web data", "history"):
        raise ValueError("That file is protected.")
    if "\\windows\\system32\\config\\" in low:
        raise ValueError("That folder is protected.")
    return target

def write_file(path, content):
    """Junior-developer loop, small/medium work only (Plan §7): write one
    small piece at a time, save before the next. Big apps stay with Muse.
    Creates the file if it is new, overwrites it if it exists.
    Guard: never write into Windows, Program Files, or a drive root."""
    target = _guarded_path(path)
    if len(str(content)) > 2_000_000:
        raise ValueError("write_file content is too large (2 MB limit).")
    parent = os.path.dirname(target)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(target, "w", encoding="utf-8") as f:
        f.write(str(content))
    return {"ok": True, "path": target, "chars": len(str(content))}

def create_file(path, content=""):
    """Create a NEW file only. Refuses if the file already exists, so an
    existing file is never silently overwritten by a create step."""
    target = _guarded_path(path)
    if os.path.exists(target):
        raise FileExistsError(f"create_file: '{target}' already exists; use edit_file instead.")
    with open(target, "w", encoding="utf-8") as f:
        f.write(str(content))
    return {"ok": True, "path": target, "chars": len(str(content)), "created": True}

def edit_file(path, old, new):
    """Edit a file: replace the first occurrence of `old` with `new`.
    Refuses if `old` is not found, so a silent no-op edit is impossible."""
    target = _guarded_path(path)
    with open(target, encoding="utf-8") as f:
        text = f.read()
    if old not in text:
        raise ValueError(f"edit_file: the text to replace was not found in '{target}'.")
    with open(target, "w", encoding="utf-8") as f:
        f.write(text.replace(old, new, 1))
    return {"ok": True, "path": target, "edited": True}

def delete_file(path):
    """Delete ONE file. The CALLER (pc_agent.py / app.py) must ask the Owner
    first — permission before deleting anything. Guarded like write_file."""
    target = _guarded_path(path)
    if not os.path.exists(target):
        raise FileNotFoundError(f"delete_file: '{target}' does not exist.")
    if os.path.isdir(target):
        raise ValueError("delete_file: folders are never deleted, only single files.")
    os.remove(target)
    return {"ok": True, "path": target, "deleted": True}

def scroll(amount, x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("scroll")
    import pyautogui
    if x is not None and y is not None:
        pyautogui.moveTo(int(x), int(y), duration=0.2)
    pyautogui.scroll(int(amount))
    return {"ok": True, "scrolled": int(amount)}

def right_click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("right_click")
    import pyautogui
    if x is not None and y is not None:
        pyautogui.rightClick(int(x), int(y))
    else:
        pyautogui.rightClick()
    return {"ok": True}

def double_click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("double_click")
    import pyautogui
    if x is not None and y is not None:
        pyautogui.doubleClick(int(x), int(y))
    else:
        pyautogui.doubleClick()
    return {"ok": True}

def hotkey(keys):
    if not IS_WINDOWS:
        _need_windows("hotkey")
    import pyautogui
    parts = [part.strip().lower() for part in str(keys).split("+") if part.strip()]
    allowed = ({"ctrl", "alt", "shift", "win", "enter", "esc", "tab", "space",
                "backspace", "delete", "home", "end", "pageup", "pagedown",
                "up", "down", "left", "right", "insert"}
               | {chr(c) for c in range(ord("a"), ord("z") + 1)}
               | {str(n) for n in range(10)}
               | {"f%d" % n for n in range(1, 13)})
    if not parts or len(parts) > 4 or any(k not in allowed for k in parts):
        raise ValueError("hotkey keys are not allowed.")
    if "win" in parts and any(k in parts for k in ("l", "r")):
        raise ValueError("That hotkey is not allowed.")
    pyautogui.hotkey(*parts)
    return {"ok": True, "hotkey": "+".join(parts)}

def read_file(path, max_chars=8000):
    target = _guarded_read_path(path)
    if not os.path.isfile(target):
        raise FileNotFoundError(f"read_file: '{target}' does not exist.")
    with open(target, encoding="utf-8", errors="replace") as f:
        text = f.read(int(max_chars) + 1)
    return {"ok": True, "path": target, "text": text[: int(max_chars)], "truncated": len(text) > int(max_chars)}

def clipboard_paste():
    if not IS_WINDOWS:
        _need_windows("clipboard_paste")
    import pyautogui
    pyautogui.hotkey("ctrl", "v")
    return {"ok": True}


def kill_process_tree(proc):
    """Kill a shell command AND its children (Stop must really stop)."""
    try:
        if IS_WINDOWS:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                           capture_output=True, timeout=10)
        else:
            import signal
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def run_code(command, stop_event=None, timeout=120):
    """Run a small script/test. The CALLER (pc_agent.py) must ask the Owner
    first — permission before running anything (Plan §7). Killable via
    stop_event so the Stop button actually stops it. Windows-only."""
    if not IS_WINDOWS:
        _need_windows("run_code")
    import time as _time
    kwargs = {} if IS_WINDOWS else {"start_new_session": True}
    proc = subprocess.Popen(str(command), shell=True, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, **kwargs)  # noqa: S602
    deadline = _time.monotonic() + timeout
    while True:
        try:
            out, err = proc.communicate(timeout=0.25)
            break
        except subprocess.TimeoutExpired:
            if stop_event is not None and stop_event.is_set():
                kill_process_tree(proc)
                out, err = proc.communicate()
                return {"ok": False, "returncode": proc.returncode,
                        "stdout": (out or "")[-4000:], "stderr": (err or "")[-4000:],
                        "stopped": True, "error": "stopped by Owner"}
            if _time.monotonic() > deadline:
                kill_process_tree(proc)
                out, err = proc.communicate()
                return {"ok": False, "returncode": proc.returncode,
                        "stdout": (out or "")[-4000:],
                        "stderr": ((err or "") + "\nTimed out.").strip()[-4000:],
                        "error": "command timed out"}
    return {"ok": proc.returncode == 0, "returncode": proc.returncode,
            "stdout": (out or "")[-4000:], "stderr": (err or "")[-4000:]}


def undo_action(step):
    """Close only the exact, still-matching window opened by the app."""
    action = str(step.get("action", "")).lower()
    if action == "close_window":
        if not IS_WINDOWS:
            _need_windows("undo opened window")
        import time
        import win32con
        import win32gui

        try:
            handle = int(step["window_handle"])
            expected_pid = int(step["process_id"])
            expected_title = str(step["window_title"])
        except (KeyError, TypeError, ValueError) as exc:
            return {"ok": False, "error": f"Missing or invalid window identity: {exc}"}
        if not win32gui.IsWindow(handle):
            return {"ok": False, "error": "The original window is no longer open."}
        _thread_id, actual_pid = win32gui.GetWindowThreadProcessId(handle)
        actual_title = win32gui.GetWindowText(handle)
        if actual_pid != expected_pid or actual_title != expected_title:
            return {
                "ok": False,
                "error": "The window identity changed; refusing to close a different window.",
            }
        win32gui.PostMessage(handle, win32con.WM_CLOSE, 0, 0)
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline and win32gui.IsWindow(handle):
            time.sleep(0.1)
        if win32gui.IsWindow(handle):
            return {
                "ok": False,
                "error": "A close request was sent, but the window remains open. "
                         "It may have unsaved work or require confirmation.",
            }
        return {
            "ok": True,
            "undone": "open_app",
            "closed_window": expected_title,
        }
    return {"ok": False, "undone": action,
            "error": f"Cannot safely undo {action}: this action has no verified reversible operation."}


def open_browser_page(url):
    """The agent's OWN browser (Playwright, separate profile) — never the
    Owner's logged-in Chrome (blocked since Chrome 136; extension phase later)."""
    if not IS_WINDOWS:
        _need_windows("open_browser_page")
    url = validate_browse_url(url)
    from playwright.sync_api import sync_playwright
    profile_dir = os.path.join(os.path.expanduser("~"), ".pc-agent-browser")
    with sync_playwright() as p:
        browser = launch_agent_browser(p, profile_dir)
        page = browser.new_page()
        page.goto(url, timeout=30000)
        validate_browse_url(page.url)  # redirect target re-checked
        text = page.inner_text("body")[:8000]
        browser.close()
    return {"ok": True, "url": url, "text": text}


if __name__ == "__main__":
    print(f"platform={platform.system()} windows={IS_WINDOWS}")
    print("Hands module loaded. Windows actions raise NotImplementedError off Windows.")


def validate_browse_url(url):
    """AI-planned browsing: http/https to public hosts only (no loopback,
    LAN, or cloud-metadata SSRF through the agent's browser)."""
    import ipaddress
    from urllib.parse import urlparse
    text = str(url or "").strip()
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or not host \
            or parsed.username or parsed.password:
        raise ValueError("Only http/https web addresses can be opened.")
    if re.fullmatch(r"[0-9]+", host) or re.fullmatch(r"0x[0-9a-fA-F]+", host) \
            or re.fullmatch(r"[0-9]+(\.[0-9]+){1,3}", host) and \
            any(part.startswith("0") and len(part) > 1
                for part in host.split(".")):
        raise ValueError("Non-canonical IP addresses cannot be opened.")
    if host == "localhost" or host.endswith((".local", ".internal", ".lan")):
        raise ValueError("Local addresses cannot be opened by the agent browser.")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and not ip.is_global:
        raise ValueError("Private addresses cannot be opened by the agent browser.")
    return text


def launch_agent_browser(playwright, profile_dir):
    """Use installed Microsoft Edge (present on Windows 10/11) so a clean PC
    needs no Playwright browser download; fall back to bundled Chromium."""
    try:
        return playwright.chromium.launch_persistent_context(
            str(profile_dir), headless=False, channel="msedge")
    except Exception:
        return playwright.chromium.launch_persistent_context(
            str(profile_dir), headless=False)
