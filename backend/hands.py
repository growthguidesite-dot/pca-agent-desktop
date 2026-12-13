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
import time

import control_overlay

IS_WINDOWS = platform.system() == "Windows"

# Child processes ko agent ke secrets kabhi inherit na hon (audit
# Phase 0): bridge token mil jaye to koi bhi local process /api drive
# kar sakta hai, owner token mil jaye to Worker drive ho sakta hai.
# Har Popen/run/browser launch env=child_env() se guzarta hai.
_SECRET_ENV_RE = re.compile(r"^PC_AGENT_.*(TOKEN|SECRET|KEY)$"
                            r"|^PC_AGENT_BRIDGE_(TOKEN|PORT)$", re.I)


def child_env(base=None):
    """Environment copy baghair agent secrets ke, child process ke liye."""
    env = dict(os.environ if base is None else base)
    return {k: v for k, v in env.items() if not _SECRET_ENV_RE.match(k)}


# Shell/terminal apps: in mein type+Enter = shell command chalana,
# yani run_code jaisa hassas kaam. Approval gate pc_agent mein hai,
# pehchan yahan ek jagah hai taake copies na banein.
_SHELL_PROCESSES = {
    "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "pwsh.exe",
    "windowsterminal", "windowsterminal.exe", "wt", "wt.exe",
    "conhost", "conhost.exe", "bash", "bash.exe", "wsl", "wsl.exe",
    "mintty", "mintty.exe", "alacritty", "alacritty.exe",
    "wezterm-gui", "wezterm-gui.exe", "hyper", "hyper.exe",
    "git-bash", "git-bash.exe", "ubuntu", "ubuntu.exe",
}
_SHELL_APP_NAMES = {
    "cmd", "command prompt", "powershell", "windows powershell", "pwsh",
    "windows terminal", "terminal", "conhost", "bash", "wsl",
    "git bash", "mintty", "alacritty", "wezterm", "hyper", "ubuntu",
}
_SHELL_TITLE_RE = re.compile(
    r"(command prompt|windows powershell|windows terminal|"
    r"administrator:\s*(cmd|command prompt|powershell)|"
    r"^(cmd|pwsh|bash|wsl|powershell)(\.exe)?(\s|:|-|$)|"
    r"[\\/](cmd|powershell|pwsh)\.exe\b|git bash|mintty)", re.I)


def is_shell_app(name):
    """App ka naam shell/terminal hai? (use_existing_app ke liye)"""
    clean = str(name or "").strip().lower()
    return clean in _SHELL_APP_NAMES or clean in _SHELL_PROCESSES


def is_shell_window(process, title=""):
    """Window shell/terminal ki hai? Process pehle, title baad mein."""
    if str(process or "").strip().lower() in _SHELL_PROCESSES:
        return True
    return bool(_SHELL_TITLE_RE.search(str(title or "")))


def foreground_window(_windows=None):
    """Samne wali window {title, process, handle} ya None.
    Windows ke baghair / parh na sakay to None (gate fail-open sirf
    wahan jahan Enter/newline wala gate pehle se maujood hai)."""
    windows = _windows
    if windows is None:
        if not IS_WINDOWS:
            return None
        try:
            windows = _running_windows()
        except Exception:
            return None
    return next((w for w in windows if w.get("foreground")), None)


def label_matches(requested, label):
    """Label matching exact ya word-boundary phrase par.

    Partial substring kabhi nahi: "Sen" maangne par "Send" wala
    button nahi dabega (audit Phase 0 bypass — "Sen" sensitive
    regex se bhi nahi pakda jata tha, is liye approval bhi nahi
    mangta tha aur click Send par chala jata tha). "Send" maangne
    par "Send message" chalega, lekin woh sensitive gate se
    guzrega kyunke requested label khud sensitive hai."""
    want = " ".join(str(requested or "").split()).lower()
    have = " ".join(str(label or "").split()).lower()
    if not want or not have:
        return False
    if want == have:
        return True
    pattern = r"(?<!\w)" + re.escape(want).replace(r"\ ", r"\s+") + r"(?!\w)"
    return bool(re.search(pattern, have))


def find_label_match(items, text):
    """Exact naam pehle, phir sab se chhota word-boundary match.
    Substring fallback bilkul nahi."""
    exact = [i for i in items or []
             if " ".join(str(i.get("name", "")).split()).lower()
             == " ".join(str(text or "").split()).lower()]
    if exact:
        return exact[0]
    bounded = [i for i in items or []
               if label_matches(text, i.get("name", ""))]
    if not bounded:
        return None
    return min(bounded, key=lambda i: len(str(i.get("name", ""))))


# Executable/script files: likhna persistence ka raasta hai, is liye
# approval gate (pc_agent) aur code_project dono yehi list use karte
# hain. .py/.js... mein .js hai lekin .py nahi: hello.py aam kaam
# hai aur owner rule par baghair prompt banta hai; .pyw windowless
# chalti hai is liye gated hai.
EXECUTABLE_SUFFIXES = (
    ".exe", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".jse", ".wsf",
    ".scr", ".com", ".msi", ".msp", ".dll", ".lnk", ".reg", ".hta",
    ".jar", ".pyw", ".sh", ".cpl", ".inf", ".msc", ".pif", ".scf",
    ".url", ".gadget", ".application", ".xaml",
)


def is_executable_path(path):
    return str(path or "").strip().lower().endswith(EXECUTABLE_SUFFIXES)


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


def _glide_to(pyautogui, x, y):
    """Cursor narmi se wahan le jao jahan click hona hai, teleport nahi.
    User ki shikayat (2026-12-13): agent kabhi mouse use karta nazar
    nahi aaya, kyunke pyautogui.click(x, y) cursor ko foran wahan
    pahuncha kar click kar deta tha. Ab harkat nazar aati hai taake
    user dekh sakay agent kya kar raha hai. Caller agent_input()
    pass-through ke andar hota hai, overlay ham-ahang rehta hai."""
    x, y = int(x), int(y)
    try:
        cx, cy = pyautogui.position()
        dist = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
    except Exception:
        dist = 600
    # Asal bande jaisi tez harkat (user hidayat 2026-12-13: dheere
    # nahi, tezi se), lekin teleport bilkul nahi: chhoti doori
    # ~0.08s, lambi doori par bhi ~0.25s se zyada nahi.
    duration = min(0.25, max(0.08, dist / 4000.0))
    tween = getattr(pyautogui, "easeInOutQuad", None)
    if tween is not None:
        pyautogui.moveTo(x, y, duration=duration, tween=tween)
    else:
        pyautogui.moveTo(x, y, duration=duration)
    return x, y


def move_mouse(x, y):
    if not IS_WINDOWS:
        _need_windows("move_mouse")
    import pyautogui
    with control_overlay.agent_input():
        _glide_to(pyautogui, x, y)
    return {"ok": True, "x": int(x), "y": int(y)}


def click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("click")
    import pyautogui
    with control_overlay.agent_input():
        if x is not None and y is not None:
            _glide_to(pyautogui, x, y)
        pyautogui.click()
    return {"ok": True}


def type_text(text, stop_event=None):
    """Chunk mein type karo taake Stop lambi typing ke beech mein bhi
    foran asar kare (pehle 10000 haroof = ~100 second rukna parta tha).
    Ruk jaye to aadha typed saaf batao, poora dawa nahi."""
    if not IS_WINDOWS:
        _need_windows("type_text")
    import pyautogui
    text = str(text)
    typed = 0
    with control_overlay.agent_input():
        for i in range(0, len(text), 100):
            if stop_event is not None and stop_event.is_set():
                return {"ok": False, "stopped": True,
                        "typed_chars": typed,
                        "error": "stopped by Owner"}
            chunk = text[i:i + 100]
            # Asal bande jaisi tez typing (user hidayat 2026-12-13):
            # ~0.015s/harf, yani takreeban 65 haroof/second, tez
            # lekin phir bhi nazar aata hai ke keyboard chal raha hai.
            pyautogui.typewrite(chunk, interval=0.015)
            typed += len(chunk)
    return {"ok": True, "typed_chars": typed}


_APP_ALIASES = {
    "visual studio code": "code", "vs code": "code", "vscode": "code",
    "google chrome": "chrome", "chrome": "chrome",
    "microsoft edge": "msedge", "edge": "msedge",
    "file explorer": "explorer", "explorer": "explorer",
    "command prompt": "cmd", "cmd": "cmd",
}


def _clean_app_name(name):
    clean = str(name or "").strip()
    if not clean:
        raise ValueError("App ka naam chahiye.")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}", clean):
        raise ValueError("App ke naam mein ye nishan nahi chal sakte.")
    return clean


def _running_windows():
    """Visible top-level windows: title, process name, pid, handle."""
    import win32gui
    windows = []
    try:
        foreground = win32gui.GetForegroundWindow()
    except Exception:
        foreground = None

    def _collect(handle, _extra):
        if not win32gui.IsWindowVisible(handle):
            return
        title = win32gui.GetWindowText(handle).strip()
        if not title:
            return
        _tid, pid = win32gui.GetWindowThreadProcessId(handle)
        process = ""
        try:
            import psutil
            process = psutil.Process(pid).name()
        except Exception:
            pass
        windows.append({"title": title, "process": process,
                        "process_id": int(pid), "handle": int(handle),
                        "foreground": handle == foreground})

    win32gui.EnumWindows(_collect, None)
    return windows[:100]


def list_running_apps(_windows=None):
    """Chalti hui apps/windows ki list, taake brain ko pata ho kya
    pehle se khula hai aur dobara na kholay."""
    if _windows is None:
        if not IS_WINDOWS:
            _need_windows("list_running_apps")
        _windows = _running_windows()
    apps = [{"title": w.get("title", ""), "process": w.get("process", "")}
            for w in _windows]
    return {"ok": True, "count": len(apps), "apps": apps}


def _find_window(name, windows):
    clean = _clean_app_name(name)
    target = _APP_ALIASES.get(clean.lower(), clean).lower()
    # Process name match first (code.exe, chrome.exe...), phir title.
    # Ek hi app ki kai windows hon (maslan do Chrome) to jo samne hai
    # wohi chuno, pehli mili hui andhi window nahi.
    matches = [w for w in windows
               if str(w.get("process", "")).lower()
               in (target, target + ".exe")]
    if not matches:
        matches = [w for w in windows
                   if clean.lower() in str(w.get("title", "")).lower()]
    if not matches:
        return None
    return next((w for w in matches if w.get("foreground")), matches[0])


def _focus_window(handle):
    """Window samne lao aur VERIFY karo ke asal mein samne aayi.
    Windows aksar peeche wale process ko focus nahi deta, is liye
    AttachThreadInput wala tareeqa bhi try hota hai. True sirf tab
    jab foreground window wohi ho, warna False (jhoota dawa nahi)."""
    import time
    import win32con
    import win32gui
    if win32gui.IsIconic(handle):
        win32gui.ShowWindow(handle, win32con.SW_RESTORE)
    if win32gui.GetForegroundWindow() == handle:
        return True
    win32gui.SetForegroundWindow(handle)
    if win32gui.GetForegroundWindow() == handle:
        return True
    try:
        import win32api
        import win32process
        fg = win32gui.GetForegroundWindow()
        fg_thread = win32process.GetWindowThreadProcessId(fg)[0] if fg else 0
        my_thread = win32api.GetCurrentThreadId()
        attached = False
        if fg_thread and fg_thread != my_thread:
            attached = bool(win32process.AttachThreadInput(
                my_thread, fg_thread, True))
        try:
            win32gui.BringWindowToTop(handle)
            win32gui.SetForegroundWindow(handle)
        finally:
            if attached:
                win32process.AttachThreadInput(my_thread, fg_thread, False)
    except Exception:
        pass
    for _ in range(10):
        if win32gui.GetForegroundWindow() == handle:
            return True
        time.sleep(0.05)
    return win32gui.GetForegroundWindow() == handle


def _focus_verified(focus, handle):
    """Injected focus (tests) None de to purana rawaj: kamyab samjho.
    Asal _focus_window hamesha True/False deta hai."""
    result = focus(handle)
    return result is not False


def focus_app(name, _windows=None, _focus=None):
    """Khuli hui app ki window samne lao. Nayi copy kabhi nahi khulti."""
    clean = _clean_app_name(name)
    if _windows is None:
        if not IS_WINDOWS:
            _need_windows("focus_app")
        _windows = _running_windows()
    found = _find_window(clean, _windows)
    if not found:
        return {"ok": False,
                "error": f"'{clean}' khuli hui nahi mili, is liye samne nahi la saka."}
    if not _focus_verified(_focus or _focus_window, found["handle"]):
        return {"ok": False, "reused": True,
                "error": f"'{clean}' khuli hai lekin Windows ne usay samne "
                         "nahi aanay diya, is liye control nahi liya. "
                         "Us window par ek click karke phir kaho."}
    return {"ok": True, "focused": found.get("title", ""),
            "process": found.get("process", ""), "reused": True,
            "verified_foreground": True}


def _verify_opened(clean, _windows=None, timeout=8.0):
    """Launch ke baad asal window nazar aaye tab hi kamyabi.
    Baghair tasdeeq ke "done/khul gaya" jhoot hai (user 2026-12-13).
    Test injection (_windows diya gaya) par verify skip."""
    if _windows is not None or not IS_WINDOWS:
        return True
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if _find_window(clean, _running_windows()):
                return True
        except Exception:
            pass
        time.sleep(0.5)
    return False


def open_app(name, new_window=False, url=None, _windows=None, _focus=None, _popen=None):
    """Open an app by name — lekin agar woh pehle se khuli hai to usi
    window ko samne lao, doosri copy mat kholo. Nayi window sirf tab
    jab owner wazeh kahe (new_window=True)."""
    if _windows is None and _popen is None and not IS_WINDOWS:
        _need_windows("open_app")
    clean = _clean_app_name(name)
    if url:
        url = validate_browse_url(url)
    if not new_window:
        windows = _windows
        if windows is None and IS_WINDOWS:
            try:
                windows = _running_windows()
            except Exception:
                windows = []
        if windows:
            found = _find_window(clean, windows)
            if found:
                if not _focus_verified(_focus or _focus_window,
                                       found["handle"]):
                    return {"ok": False, "opened": clean, "reused": True,
                            "error": f"'{clean}' pehle se khuli hai lekin "
                                     "Windows ne usay samne nahi aanay "
                                     "diya. Doosri copy nahi kholi. Us "
                                     "window par ek click karke phir kaho."}
                if url:
                    nav = use_existing_app(
                        {"app": clean, "op": "navigate", "url": url},
                        _windows=windows, _focus=_focus)
                    if not nav.get("ok"):
                        return nav
                    return {"ok": True, "opened": clean, "reused": True,
                            "url": url, "focused": found.get("title", ""),
                            "verified_foreground": True,
                            "summary": "%s mein %s khol diya hai." % (clean, url)}
                return {"ok": True, "opened": clean, "reused": True,
                        "focused": found.get("title", ""),
                        "verified_foreground": True}
    target = _APP_ALIASES.get(clean.lower(), clean)
    popen = _popen or subprocess.Popen
    if target == "code":
        exe = _vscode_exe()
        if exe:
            popen([exe, "--new-window"] if new_window else [exe],
                  env=child_env())
            if not _verify_opened(clean, _windows):
                return {"ok": False, "opened": clean,
                        "error": "'%s' kholne ki koshish ki lekin us ki "
                                 "window nazar nahi aayi, is liye ho gaya "
                                 "nahi keh sakta." % clean}
            return {"ok": True, "opened": clean, "path": exe, "reused": False,
                    "verified_window": True}
    if url:
        # URL sirf validate_browse_url se guzra hai (http/https public),
        # quotes hata kar start ko do alag hison mein do.
        safe_url = url.replace('"', "")
        if _popen is not None:
            popen(f'start "" "{target}" "{safe_url}"', env=child_env())
        else:
            subprocess.Popen(f'start "" "{target}" "{safe_url}"',
                             shell=True, env=child_env())  # noqa: S602
        if not _verify_opened(clean, _windows):
            return {"ok": False, "opened": clean, "url": url,
                    "error": "'%s' mein %s kholne ki koshish ki lekin "
                             "window nazar nahi aayi, ho gaya nahi keh "
                             "sakta." % (clean, url)}
        return {"ok": True, "opened": clean, "target": target,
                "url": url, "reused": False, "verified_window": True,
                "summary": "%s mein %s khol diya hai." % (clean, url)}
    if _popen is not None:
        popen(f'start "" "{target}"', env=child_env())
    else:
        subprocess.Popen(f'start "" "{target}"', shell=True,
                         env=child_env())  # noqa: S602
    if not _verify_opened(clean, _windows):
        return {"ok": False, "opened": clean,
                "error": "'%s' kholne ki koshish ki lekin us ki window "
                         "nazar nahi aayi, is liye ho gaya nahi keh "
                         "sakta." % clean}
    return {"ok": True, "opened": clean, "target": target, "reused": False,
            "verified_window": True}


_FOLDER_BASES = {"desktop": "Desktop", "documents": "Documents",
                 "downloads": "Downloads"}
_RESERVED_NAMES = ({"con", "prn", "aux", "nul"}
                   | {"com%d" % n for n in range(1, 10)}
                   | {"lpt%d" % n for n in range(1, 10)})


def validate_folder_name(name):
    """One plain folder name only — no path, no traversal, no Windows
    reserved names. Raises ValueError with a Roman Urdu reason."""
    clean = str(name or "").strip()
    if not clean or len(clean) > 80:
        raise ValueError("Folder ka naam khaali ya bohat lamba hai.")
    if clean in (".", "..") or any(c in clean for c in '/\\:*?"<>|') \
            or any(ord(c) < 32 for c in clean):
        raise ValueError("Folder ke naam mein ye nishan nahi chal sakte: / \\ : * ? \" < > |")
    if clean.endswith((".", " ")):
        raise ValueError("Folder ka naam dot ya space par khatam nahi ho sakta.")
    if clean.split(".")[0].lower() in _RESERVED_NAMES:
        raise ValueError("Ye naam Windows ne apne liye rakha hai, doosra naam rakho.")
    return clean


def _vscode_exe():
    candidates = [
        os.path.expandvars(r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"),
        r"C:\Program Files\Microsoft VS Code\Code.exe",
        r"C:\Program Files (x86)\Microsoft VS Code\Code.exe",
    ]
    exe = next((x for x in candidates if os.path.isfile(x)), None)
    if exe:
        return exe
    import shutil
    return shutil.which("code")


def open_vscode_folder(spec, _popen=None, _home=None, _exe=None):
    """Create a folder (Desktop/Documents/Downloads only) and open THAT
    folder in VS Code directly — no screen clicking, so a missing
    'New Folder' screen item can never fail this. spec is a plain name
    or JSON {"name": "testing", "where": "Documents"}.
    No approval: same owner rule as create_file / open_app."""
    import json as _json
    if isinstance(spec, str) and spec.strip().startswith("{"):
        try:
            spec = _json.loads(spec)
        except Exception:
            raise ValueError("Folder ki tafseel samajh nahi aayi.")
    if isinstance(spec, dict):
        name, where = spec.get("name"), spec.get("where") or "Documents"
    else:
        name, where = spec, "Documents"
    clean = validate_folder_name(name)
    base_name = _FOLDER_BASES.get(str(where).strip().lower())
    if not base_name:
        raise ValueError("Folder sirf Desktop, Documents ya Downloads mein ban sakta hai.")
    if not IS_WINDOWS and _popen is None:
        _need_windows("open_vscode_folder")
    home = _home or os.path.expanduser("~")
    folder = os.path.join(home, base_name, clean)
    # Belt and braces: the resolved folder must stay inside the base.
    base_real = os.path.realpath(os.path.join(home, base_name))
    if os.path.dirname(os.path.realpath(folder)) != base_real:
        raise ValueError("Folder ka rasta mehfooz nahi hai.")
    if os.path.isfile(folder):
        return {"ok": False, "path": folder,
                "error": f"'{clean}' naam ki file pehle se {base_name} mein hai, "
                         "is liye folder nahi bana. Doosra naam bata do."}
    existed = os.path.isdir(folder)
    os.makedirs(folder, exist_ok=True)
    exe = _exe or _vscode_exe()
    if not exe:
        return {"ok": False, "path": folder, "created": not existed,
                "error": f"Folder '{clean}' {base_name} mein ban gaya hai, lekin "
                         "VS Code is PC par nahi mila, is liye khula nahi."}
    popen = _popen or subprocess.Popen
    # --reuse-window: khula VS ho to folder usi window mein khule,
    # doosra VS na khule. Khula na ho to nayi window khud ban jati hai.
    popen([exe, "--reuse-window", folder], env=child_env())
    return {"ok": True, "path": folder, "name": clean, "where": base_name,
            "created": not existed, "opened_in": "Visual Studio Code",
            "reused_window": True}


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
                        # Bounds: coordinate click ka approval gate
                        # yehi dekhta hai ke point kis element ke
                        # andar hai. Sirf center se bara "Send"
                        # button kinare par click honay se bach
                        # jata tha (center door hota tha).
                        "left": int(rect.left), "top": int(rect.top),
                        "right": int(rect.right),
                        "bottom": int(rect.bottom),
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

def _collapse_windows_separators(target):
    """JSON-escaped Windows path (C:\\\\Users\\\\testing) ya forward
    slash (C:/Users/testing) ko single backslash par lao. Guard checks
    is ke BAAD chalte hain, is liye ye safety kamzor nahi karta —
    C:\\\\Windows\\\\... bhi collapse ho kar blocked list mein phansta
    hai. Leading UNC yahan nahi chhedte, woh neeche reject hota hai."""
    if re.match(r"^[A-Za-z]:", target):
        return re.sub(r"\\{2,}", r"\\", target.replace("/", "\\"))
    if "\\" in target and not target.startswith("\\\\"):
        return re.sub(r"\\{2,}", r"\\", target)
    return target

def _home_dir():
    return os.path.expanduser("~")


def _normalised(path, _home=None):
    target = str(path or "").strip()
    if not target:
        raise ValueError("A file path is needed.")
    if "\x00" in target or target.startswith(("\\\\", "//")):
        raise ValueError("Network/UNC paths are not allowed.")
    target = _collapse_windows_separators(target)
    # Alternate data streams / drive-relative tricks: allow only a drive colon.
    rest = target[2:] if re.match(r"^[A-Za-z]:", target) else target
    if ":" in rest:
        raise ValueError("That path is not allowed.")
    target = os.path.expandvars(os.path.expanduser(target))
    # Relative path ghar (home) se resolve ho, process ke cwd se
    # kabhi nahi (audit Phase 1 hello.py): backend ka cwd install
    # folder / System32 ho sakta hai, wahan hello.py banana ghalat
    # jagah hai aur user ko file milti hi nahi. "testing/hello.py"
    # => ~/testing/hello.py, "Documents/testing/hello.py" =>
    # ~/Documents/testing/hello.py. Drive-relative "C:hello.py"
    # bhi yehi rule: drive ka cwd bharosay ke qabil nahi.
    drive_relative = re.match(r"^[A-Za-z]:(?![\\/])", target)
    if drive_relative:
        target = target[2:].lstrip("\\/")
    if not os.path.isabs(target) \
            and not re.match(r"^[A-Za-z]:[\\/]", target) \
            and not target.startswith("\\"):
        home = _home or _home_dir()
        # Windows-style relative path Linux test par bhi wohi matlab
        # rakhe: separator dono qabool, join home se.
        parts = [p for p in re.split(r"[\\/]+", target)
                 if p not in ("", ".")]
        target = os.path.join(home, *parts) if parts else home
    return os.path.realpath(target)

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
        # Wohi file wohi content ke saath pehle se ho to maqsad poora hai,
        # fail karna ghalat hoga. Content alag ho to kabhi overwrite nahi.
        try:
            with open(target, encoding="utf-8") as f:
                if f.read() == str(content):
                    return {"ok": True, "path": target,
                            "chars": len(str(content)), "created": False,
                            "already_existed": True}
        except Exception:
            pass
        raise FileExistsError(f"create_file: '{target}' already exists; use edit_file instead.")
    parent = os.path.dirname(target)
    if parent:
        os.makedirs(parent, exist_ok=True)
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
    with control_overlay.agent_input():
        if x is not None and y is not None:
            _glide_to(pyautogui, x, y)
        pyautogui.scroll(int(amount))
    return {"ok": True, "scrolled": int(amount)}

def right_click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("right_click")
    import pyautogui
    with control_overlay.agent_input():
        if x is not None and y is not None:
            _glide_to(pyautogui, x, y)
        pyautogui.rightClick()
    return {"ok": True}

def double_click(x=None, y=None):
    if not IS_WINDOWS:
        _need_windows("double_click")
    import pyautogui
    with control_overlay.agent_input():
        if x is not None and y is not None:
            _glide_to(pyautogui, x, y)
        pyautogui.doubleClick()
    return {"ok": True}

def _hotkey_parts(keys):
    parts = [part.strip().lower() for part in str(keys).split("+") if part.strip()]
    allowed = ({"ctrl", "alt", "shift", "win", "enter", "esc", "tab", "space",
                "backspace", "delete", "home", "end", "pageup", "pagedown",
                "up", "down", "left", "right", "insert"}
               | {chr(c) for c in range(ord("a"), ord("z") + 1)}
               | {str(n) for n in range(10)}
               | {"f%d" % n for n in range(1, 13)})
    if not parts or len(parts) > 4 or any(k not in allowed for k in parts):
        raise ValueError("Ye hotkey allowed nahi hai.")
    if "win" in parts and any(k in parts for k in ("l", "r")):
        raise ValueError("Ye hotkey allowed nahi hai.")
    return parts


def hotkey(keys):
    if not IS_WINDOWS:
        _need_windows("hotkey")
    import pyautogui
    parts = _hotkey_parts(keys)
    with control_overlay.agent_input():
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
    with control_overlay.agent_input():
        pyautogui.hotkey("ctrl", "v")
    return {"ok": True}


# Existing app control (user hidayat 2026-12-13): jo app pehle se chal
# rahi ho, maslan Chrome, user kahe "is ko use karo" to agent control
# le kar USI window ke andar kaam kare, nayi copy/profile kabhi na
# khole. Har op se pehle window focus + verify, op ke baad foreground
# aur title dobara check, taake "ho gaya" sirf verify par kaha jaye.
class _StoppedExisting(Exception):
    pass


class _FocusLostExisting(Exception):
    pass


_EXISTING_OPS = {"focus", "read_ui", "click_text", "type", "hotkey"}
_CHROME_OPS = {"navigate", "new_tab", "switch_tab", "back", "forward",
               "reload", "address_bar"}


def _is_chrome(name, window):
    target = _APP_ALIASES.get(str(name or "").strip().lower(),
                              str(name or "").strip()).lower()
    process = str((window or {}).get("process", "")).lower()
    return target == "chrome" or process in ("chrome", "chrome.exe")


def _chrome_url(raw):
    text = str(raw or "").strip()
    if not text or any(c.isspace() for c in text) or len(text) > 2000:
        raise ValueError("Web address saaf likho, masalan youtube.com.")
    if "://" not in text:
        text = "https://" + text
    return validate_browse_url(text)


def use_existing_app(spec, _windows=None, _focus=None, _hotkey=None,
                     _type=None, _read_ui=None, _click=None,
                     _foreground=None, stop_event=None):
    """Khuli hui app ke andar kaam. spec JSON/dict:
    {"app": "Chrome", "op": "navigate", "url": "youtube.com"}
    {"app": "Chrome", "op": "new_tab"|"switch_tab"|"back"|"forward"|
     "reload"|"address_bar", "index": 2}
    {"app": "<koi bhi khuli app>", "op": "focus"|"read_ui"|
     "click_text"|"type"|"hotkey", "text": "...", "keys": "ctrl+s"}
    App khuli na ho to saaf fail, nayi copy KHUD kabhi nahi khulti."""
    import json as _json
    if isinstance(spec, str):
        try:
            spec = _json.loads(spec)
        except Exception:
            raise ValueError("Existing app ki tafseel samajh nahi aayi.")
    if not isinstance(spec, dict):
        raise ValueError("Existing app ki tafseel samajh nahi aayi.")
    app = _clean_app_name(spec.get("app") or spec.get("name"))
    op = str(spec.get("op") or "focus").strip().lower()
    if op not in _EXISTING_OPS | _CHROME_OPS:
        raise ValueError(f"'{op}' wala kaam existing app mein nahi hota.")
    if _windows is None:
        if not IS_WINDOWS:
            _need_windows("use_existing_app")
        _windows = _running_windows()
    found = _find_window(app, _windows)
    if not found:
        return {"ok": False, "reused": False,
                "error": f"'{app}' khuli hui nahi mili, is liye usay use "
                         "nahi kar saka aur nayi copy bhi nahi kholi. "
                         "Pehle kholne ko kaho to khol dunga."}
    chrome = _is_chrome(app, found)
    if op in _CHROME_OPS and not chrome:
        return {"ok": False, "reused": True,
                "error": f"'{op}' sirf Chrome ke liye hai, '{app}' par nahi."}
    if not _focus_verified(_focus or _focus_window, found["handle"]):
        return {"ok": False, "reused": True,
                "error": f"'{app}' khuli hai lekin Windows ne usay samne "
                         "nahi aanay diya, is liye control nahi liya. "
                         "Us window par ek click karke phir kaho."}

    def _still_mine():
        """Har input se pehle dobara check: wohi window samne hai?
        Popup ya user click focus le jaye to ghalat window mein type/
        Enter nahi jayega, kaam wahin ruk jayega."""
        if stop_event is not None and stop_event.is_set():
            raise _StoppedExisting()
        try:
            if _foreground is not None:
                fg = _foreground()
            elif IS_WINDOWS:
                import win32gui
                fg = win32gui.GetForegroundWindow()
            else:
                fg = found["handle"]
        except Exception:
            fg = found["handle"]
        if fg != found["handle"]:
            raise _FocusLostExisting()

    def press(keys):
        _still_mine()
        parts = _hotkey_parts(keys)
        if _hotkey is not None:
            _hotkey("+".join(parts))
        else:
            hotkey("+".join(parts))

    def write(text):
        _still_mine()
        text = str(text or "")
        if not text:
            raise ValueError("Likhnay ke liye text chahiye.")
        if len(text) > 2000:
            raise ValueError("Text bohat lamba hai.")
        if any(ord(c) > 127 for c in text):
            raise ValueError("Ye text is tareeqay se type nahi ho sakta, "
                             "sirf English haroof chalte hain.")
        (_type or (lambda t: type_text(t, stop_event=stop_event)))(text)

    result = {"ok": True, "app": app, "op": op, "reused": True,
              "window": found.get("title", ""),
              "process": found.get("process", ""),
              "verified_foreground": True}
    try:
        if op == "focus":
            pass
        elif op == "read_ui":
            items = (_read_ui or read_ui_list)().get("items", [])
            mine = [i for i in items
                    if i.get("window_handle") == found["handle"]]
            result.update({"count": len(mine), "items": mine[:200]})
        elif op == "click_text":
            text = str(spec.get("text") or "").strip()
            if not text:
                raise ValueError("Click ke liye item ka naam chahiye.")
            items = (_read_ui or read_ui_list)().get("items", [])
            mine = [i for i in items
                    if i.get("window_handle") == found["handle"]]
            # Exact / word-boundary match hi chalega, substring kabhi
            # nahi: "Sen" maangne par "Send" nahi dabega aur "Send"
            # dhoondte hue "Send feedback" exact "Send" se pehle
            # nahi aayega (find_label_match).
            match = find_label_match(mine, text)
            if not match:
                return {"ok": False, "reused": True,
                        "error": f"'{app}' ki window mein '{text}' naam ka "
                                 "item nahi mila, is liye click nahi hua."}
            _still_mine()
            (_click or click)(match["x"], match["y"])
            result["clicked"] = {"name": match.get("name", ""),
                                 "x": match["x"], "y": match["y"]}
        elif op == "type":
            write(spec.get("text"))
            result["typed_chars"] = len(str(spec.get("text") or ""))
        elif op == "hotkey":
            press(spec.get("keys") or "")
            result["hotkey"] = "+".join(_hotkey_parts(spec.get("keys") or ""))
        elif op == "address_bar":
            press("ctrl+l")
        elif op == "navigate":
            url = _chrome_url(spec.get("url") or spec.get("text"))
            press("ctrl+l")
            write(url)
            press("enter")
            result["url"] = url
        elif op == "new_tab":
            press("ctrl+t")
            if spec.get("url"):
                url = _chrome_url(spec.get("url"))
                write(url)
                press("enter")
                result["url"] = url
        elif op == "switch_tab":
            index = spec.get("index")
            if index is None:
                press("ctrl+tab")
            else:
                index = int(index)
                if not 1 <= index <= 8:
                    raise ValueError("Tab number 1 se 8 tak rakho.")
                press(f"ctrl+{index}")
                result["index"] = index
        elif op == "back":
            press("alt+left")
        elif op == "forward":
            press("alt+right")
        elif op == "reload":
            press("ctrl+r")
    except _StoppedExisting:
        return {"ok": False, "stopped": True, "reused": True,
                "error": "stopped by Owner"}
    except _FocusLostExisting:
        return {"ok": False, "reused": True,
                "error": f"'{app}' ki window samne nahi rahi, "
                         "is liye aage kuch nahi kiya taake ghalat "
                         "window mein type ya Enter na chala jaye."}
    # Verify: kaam ke baad bhi wohi app samne hai ya nahi, title kya hai.
    try:
        if _foreground is not None:
            fg = _foreground()
        elif IS_WINDOWS:
            import win32gui
            fg = win32gui.GetForegroundWindow()
        else:
            fg = found["handle"]
        result["still_foreground"] = fg == found["handle"]
        if IS_WINDOWS and _windows is not None:
            pass  # tests mein asal title dobara nahi parha jata
        elif IS_WINDOWS:
            import win32gui
            result["title_after"] = win32gui.GetWindowText(
                found["handle"]).strip()
    except Exception:
        result["still_foreground"] = None
    if result.get("still_foreground") is False:
        result["ok"] = False
        result["error"] = (f"'{app}' par kaam shuru kiya lekin woh window "
                           "samne nahi rahi, is liye natija confirm nahi.")
    return result


def kill_process_tree(proc):
    """Kill a shell command AND its children (Stop must really stop)."""
    try:
        if IS_WINDOWS:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                           capture_output=True, timeout=10,
                           env=child_env())
        else:
            import signal
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def _run_shell(command, stop_event=None, timeout=120, cwd=None):
    """Shell command chalao; Stop har 0.25s check, kill poora tree.
    Kill ke baad bhi pipe band na ho to hamesha ke liye atko mat:
    aakhri communicate par bhi timeout hai."""
    import time as _time
    kwargs = {"env": child_env()} if IS_WINDOWS else {
        "start_new_session": True, "env": child_env()}
    if cwd:
        kwargs["cwd"] = cwd
    proc = subprocess.Popen(str(command), shell=True, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, **kwargs)  # noqa: S602
    deadline = _time.monotonic() + timeout
    while True:
        try:
            out, err = proc.communicate(timeout=0.25)
            break
        except subprocess.TimeoutExpired:
            stopped = stop_event is not None and stop_event.is_set()
            if stopped or _time.monotonic() > deadline:
                kill_process_tree(proc)
                try:
                    out, err = proc.communicate(timeout=5)
                except subprocess.TimeoutExpired:
                    for stream in (proc.stdout, proc.stderr):
                        try:
                            stream.close()
                        except Exception:
                            pass
                    out, err = "", ""
                if stopped:
                    return {"ok": False, "returncode": proc.returncode,
                            "stdout": (out or "")[-4000:],
                            "stderr": (err or "")[-4000:],
                            "stopped": True, "error": "stopped by Owner"}
                return {"ok": False, "returncode": proc.returncode,
                        "stdout": (out or "")[-4000:],
                        "stderr": ((err or "") + "\nTimed out.").strip()[-4000:],
                        "error": "command timed out"}
    return {"ok": proc.returncode == 0, "returncode": proc.returncode,
            "stdout": (out or "")[-4000:], "stderr": (err or "")[-4000:]}


def run_code(command, stop_event=None, timeout=120):
    """Run a small script/test. The CALLER (pc_agent.py) must ask the Owner
    first — permission before running anything (Plan §7). Killable via
    stop_event so the Stop button actually stops it. Windows-only."""
    if not IS_WINDOWS:
        _need_windows("run_code")
    return _run_shell(command, stop_event=stop_event, timeout=timeout)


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
            str(profile_dir), headless=False, channel="msedge",
            env=child_env())
    except Exception:
        return playwright.chromium.launch_persistent_context(
            str(profile_dir), headless=False, env=child_env())
