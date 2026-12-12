"""Exclusive-control overlay ka Windows hissa (backend taraf).

Overlay window khud Tauri shell banata hai (src/indicator.html): jab agent
kaam kar raha ho to woh poori screen par sab se upar aa jati hai, is liye
user ke aam mouse clicks neeche wali app tak nahi pohanchte, aur overlay
focused honay ki wajah se aam typing bhi wahin rukti hai. User "Control
mujhe do" button ya Esc dabaye to job stop ho jata hai aur overlay gayab.

Masla: agent ke apne clicks/typing bhi overlay par ruk jayenge. Is liye
sirf asal input injection ke lamhay (agent_input) overlay click-through
(WS_EX_TRANSPARENT + WS_EX_NOACTIVATE) hota hai aur pehle wali app ko
focus milta hai; poora step (read_ui, app launch, intezar) pass-through
NAHI rehta. Us chhotay se waqfay mein user ka click guzar sakta hai aur
typing ke dauran user ki typing bhi usi app mein ja sakti hai — ye
imaandaar hadd hai, report mein likhi hai. Esc ke liye global hotkey
watcher hai taake pass-through ke dauran bhi Esc se control wapas mile.

Windows ke ilawa har jagah ye module khamosh no-op hai. Koi bhi Win32
ghalti agent ke kaam ko nahi rokegi: sab best-effort hai, aur overlay
band reh jaye to bhi user ke paas button/Esc hamesha hai (overlay khud
kabhi user ko bahar band nahi karta).
"""
import contextlib
import sys
import threading

OVERLAY_TITLE = "PC Agent Control Overlay"

# Jin actions ko asal screen chahiye: in se pehle overlay pass-through.
GUI_ACTIONS = frozenset({
    "click", "move_mouse", "type", "scroll", "right_click",
    "double_click", "hotkey", "clipboard_paste", "click_text",
    "screenshot", "screen_understand", "screen_vision", "read_ui_list",
    "open_app", "focus_app", "open_vscode_folder", "use_existing_app",
})

_GWL_EXSTYLE = -20
_WS_EX_TRANSPARENT = 0x00000020
_WS_EX_NOACTIVATE = 0x08000000

_lock = threading.Lock()
_state = {"target_hwnd": None, "pass_through": False, "depth": 0}


def _user32():
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        return ctypes.windll.user32
    except Exception:
        return None


def _overlay_hwnd(user32):
    try:
        hwnd = user32.FindWindowW(None, OVERLAY_TITLE)
        return hwnd or None
    except Exception:
        return None


def _set_pass_through(user32, hwnd, on):
    """Overlay ko click-through karo (on=True) ya dobara band karo."""
    try:
        style = user32.GetWindowLongW(hwnd, _GWL_EXSTYLE)
        if on:
            style |= _WS_EX_TRANSPARENT | _WS_EX_NOACTIVATE
        else:
            style &= ~_WS_EX_TRANSPARENT
            style &= ~_WS_EX_NOACTIVATE
        user32.SetWindowLongW(hwnd, _GWL_EXSTYLE, style)
        return True
    except Exception:
        return False


def _focus_window(user32, hwnd):
    """Best-effort focus wapas do (AttachThreadInput wala mashhoor tareeqa,
    kyunke Windows aam tor par peeche wale process ko focus nahi deta)."""
    if not hwnd:
        return False
    try:
        if user32.GetForegroundWindow() == hwnd:
            return True
        import ctypes
        kernel32 = ctypes.windll.kernel32
        fg = user32.GetForegroundWindow()
        fg_thread = user32.GetWindowThreadProcessId(fg, None) if fg else 0
        my_thread = kernel32.GetCurrentThreadId()
        attached = False
        if fg_thread and fg_thread != my_thread:
            attached = bool(user32.AttachThreadInput(
                my_thread, fg_thread, True))
        try:
            user32.BringWindowToTop(hwnd)
            ok = bool(user32.SetForegroundWindow(hwnd))
        finally:
            if attached:
                user32.AttachThreadInput(my_thread, fg_thread, False)
        return ok
    except Exception:
        return False


def remember_foreground():
    """Job shuru honay par jo app samne thi, woh yaad rakho taake agent
    ki typing usi mein jaye, overlay mein nahi."""
    user32 = _user32()
    if user32 is None:
        return
    try:
        fg = user32.GetForegroundWindow()
        overlay = _overlay_hwnd(user32)
        with _lock:
            if fg and fg != overlay:
                _state["target_hwnd"] = fg
    except Exception:
        pass


def before_gui_step():
    """Agent ka asal input: overlay lamha bhar click-through + asal app
    ko focus. Nested input (maslan navigate ke andar ctrl+l, type,
    enter) depth gin kar sirf sab se bahar walay par band hota hai."""
    user32 = _user32()
    if user32 is None:
        return
    with _lock:
        _state["depth"] += 1
        if _state["depth"] > 1:
            return
        target = _state["target_hwnd"]
    overlay = _overlay_hwnd(user32)
    try:
        fg = user32.GetForegroundWindow()
    except Exception:
        fg = None
    if fg and fg != overlay:
        # Jo app asal mein samne hai (maslan abhi khuli hui) wohi
        # target hai; purani yaad wali app par typing nahi jayegi.
        target = fg
        with _lock:
            _state["target_hwnd"] = fg
    if overlay:
        _set_pass_through(user32, overlay, True)
    with _lock:
        _state["pass_through"] = True
    if fg == overlay or not fg:
        _focus_window(user32, target)


def after_gui_step():
    """Input khatam: overlay dobara band (blocking) aur focus overlay
    ko, taake user ki typing bhi rukay aur Esc kaam kare."""
    user32 = _user32()
    if user32 is None:
        return
    with _lock:
        _state["depth"] = max(0, _state["depth"] - 1)
        if _state["depth"] > 0:
            return
    overlay = _overlay_hwnd(user32)
    try:
        fg = user32.GetForegroundWindow()
        with _lock:
            if fg and fg != overlay:
                _state["target_hwnd"] = fg
            _state["pass_through"] = False
    except Exception:
        pass
    if overlay:
        _set_pass_through(user32, overlay, False)
        _focus_window(user32, overlay)


@contextlib.contextmanager
def hidden_for_capture():
    """Screenshot/vision ke lamhay overlay chhupa do taake patti
    tasveer mein na aye; baad mein waisa hi wapas. Indicator job ke
    baqi waqt nazar aata rehta hai, sirf capture ka lamha chhupta hai."""
    user32 = _user32()
    hwnd = _overlay_hwnd(user32) if user32 else None
    if user32 and hwnd:
        try:
            user32.ShowWindow(hwnd, 0)  # SW_HIDE
        except Exception:
            hwnd = None
    try:
        yield
    finally:
        if user32 and hwnd:
            try:
                user32.ShowWindow(hwnd, 5)  # SW_SHOW
            except Exception:
                pass


@contextlib.contextmanager
def agent_input():
    """Sirf asal mouse/keyboard injection ke gird pass-through."""
    before_gui_step()
    try:
        yield
    finally:
        after_gui_step()


# ---- Esc global hotkey watcher -------------------------------------
# Pass-through ke lamhay overlay focused nahi hota, is liye page wala
# Esc handler kaam nahi karta. Job ke dauran Windows global hotkey
# Esc pakadta hai; dabtay hi callback job stop kar deta hai. Best
# effort: RegisterHotKey fail ho to page wala Esc/button phir bhi hai.
_escape = {"thread": None, "callback": None, "stop": None}
_VK_ESCAPE = 0x1B
_WM_HOTKEY = 0x0312


def start_escape_watch(callback):
    if sys.platform != "win32" or callback is None:
        return False
    stop_escape_watch()
    stop = threading.Event()
    _escape.update({"callback": callback, "stop": stop})

    def _watch():
        try:
            import ctypes
            from ctypes import wintypes
            user32 = ctypes.windll.user32
            if not user32.RegisterHotKey(None, 1, 0, _VK_ESCAPE):
                return
            msg = wintypes.MSG()
            try:
                while not stop.is_set():
                    # 100ms peek taake stop par thread saaf band ho.
                    if user32.PeekMessageW(ctypes.byref(msg), None,
                                           0, 0, 1):
                        if msg.message == _WM_HOTKEY:
                            cb = _escape.get("callback")
                            if cb:
                                cb()
                            break
                    stop.wait(0.05)
            finally:
                user32.UnregisterHotKey(None, 1)
        except Exception:
            pass

    thread = threading.Thread(target=_watch, daemon=True,
                              name="pc-agent-esc-watch")
    _escape["thread"] = thread
    thread.start()
    return True


def stop_escape_watch():
    stop = _escape.get("stop")
    if stop is not None:
        stop.set()
    _escape.update({"thread": None, "callback": None, "stop": None})


def end_job():
    """Job khatam/ruka: overlay agar pass-through reh gaya ho to theek
    karo; overlay chhupana uski apni poll ka kaam hai (job khatam dekh
    kar khud gayab ho jati hai), is liye user kabhi band nahi rehta."""
    stop_escape_watch()
    user32 = _user32()
    if user32 is None:
        return
    with _lock:
        was = _state["pass_through"]
        _state["pass_through"] = False
        _state["depth"] = 0
    if was:
        overlay = _overlay_hwnd(user32)
        if overlay:
            _set_pass_through(user32, overlay, False)
