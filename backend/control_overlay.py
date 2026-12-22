"""Exclusive-control overlay ka Windows hissa (backend taraf).

Overlay window khud Tauri shell banata hai (src/indicator.html): jab agent
asal mouse/keyboard step chala raha ho to woh poori screen par sab se
upar aa jati hai, is liye user ke aam mouse clicks neeche wali app tak
nahi pohanchte. User "Control mujhe do" button ya Esc dabaye to job stop
ho jata hai aur overlay gayab.

Phase 1 fixes (2026-12-13 deep audit, overlay stuck + navigate race):

1. Capture ke baad stuck: pehle hidden_for_capture hamesha SW_SHOW kar
   deta tha, chahe overlay capture se pehle chhupa hi kyun na ho ya job
   capture ke dauran khatam ho gaya ho. Indicator page ka mode pehle hi
   "null" ho chuka hota tha, is liye woh dobara hide bhi nahi karta tha
   aur patti casual/small-talk par atki rehti thi. Ab restore sirf tab
   hota hai jab overlay capture se pehle asal mein nazar aa raha tha
   AUR GUI job abhi bhi active hai. end_job() har haal mein overlay
   hide karta hai (kaam khatam/error/casual, sab par), aur watchdog
   woh overlay bhi hata deta hai jo baghair active GUI job ke nazar
   aata rahe ya bohat der se bekaar khara ho.

2. Chrome navigate focus race: pehle har input primitive ke baad
   after_gui_step foran overlay ko focus de deta tha. Navigate sequence
   (ctrl+l -> URL type -> enter) ke beech mein focus Chrome se chhin
   jata tha, agli typing overlay mein rukti ya focus-check fail ho
   jata tha, intermittent. Ab overlay ko focus wapas dena deferred hai
   (REFOCUS_DELAY_S): sequence ke aglay primitive se pehle woh cancel
   ho jata hai, sirf asal idle par overlay focus leta hai. Aur
   before_gui_step target app ko focus de kar verify bhi karta hai ke
   foreground asal mein wohi window hai, tab input jata hai.

Masla jo rehta hai: sirf asal input injection ke lamhay (agent_input)
overlay click-through (WS_EX_TRANSPARENT + WS_EX_NOACTIVATE) hota hai
aur pehle wali app ko focus milta hai; poora step (read_ui, app launch,
intezar) pass-through NAHI rehta. Us chhotay se waqfay mein user ka
click guzar sakta hai aur typing ke dauran user ki typing bhi usi app
mein ja sakti hai — ye imaandaar hadd hai, report mein likhi hai. Esc
ke liye global hotkey watcher hai taake pass-through ke dauran bhi Esc
se control wapas mile.

Windows ke ilawa har jagah ye module khamosh no-op hai. Koi bhi Win32
ghalti agent ke kaam ko nahi rokegi: sab best-effort hai, aur overlay
band reh jaye to bhi user ke paas button/Esc hamesha hai (overlay khud
kabhi user ko bahar band nahi karta).
"""
import contextlib
import sys
import threading
import time

OVERLAY_TITLE = "PC Agent Control Overlay"
# PC Agent ki apni main window (tauri.conf.json title). Approval
# Approve dabane se yehi foreground ho jati hai; typing is mein
# kabhi nahi jani chahiye (audit 2026-12-22).
MAIN_TITLE = "PC Agent"


class InputBlockedError(RuntimeError):
    """Foreground verify na ho to input bhejna hi nahi: ghalat
    window mein typing se behtar hai saaf fail."""

# Sirf asal mouse/keyboard input walay actions. Screenshot, screen
# parhna, app kholna/focus karna, chat/research/casual is mein NAHI
# hain: un par control patti kabhi nahi aani chahiye. (Asal gate
# backend/bridge.py ka _GUI_ACTIONS hai; ye fehrist usi se milti
# julti rakhi hai taake dono jagah ek hi sach ho.)
GUI_ACTIONS = frozenset({
    "click", "move_mouse", "type", "scroll", "right_click",
    "double_click", "hotkey", "clipboard_paste", "click_text",
    "use_existing_app",
})

_GWL_EXSTYLE = -20
_WS_EX_TRANSPARENT = 0x00000020
_WS_EX_NOACTIVATE = 0x08000000
_SW_HIDE = 0
_SW_SHOW = 5

# Navigate jaisi sequence (ctrl+l, type, enter) ke primitives ke
# beech overlay focus na chheenay: idle refocus itni der baad.
REFOCUS_DELAY_S = 1.2
# Target app ko focus de kar foreground verify karnay ki hadd.
FOCUS_WAIT_S = 0.35
# Baghair active GUI job ke nazar aata overlay itni der baad watchdog
# hata dega (indicator poll race / SW_SHOW resurrection ka ilaaj).
WATCHDOG_NO_JOB_GRACE_S = 3.0
# Active job ke bawajood itni der koi GUI harkat na ho to patti hata
# do; job khud nahi rukta, agla GUI step overlay dobara le aayega.
WATCHDOG_IDLE_S = 180.0
# Pass-through (asal typing/click) ke beech watchdog is se pehle
# kabhi nahi torta, warna lambi typing overlay par ruk jayegi.
WATCHDOG_PASS_THROUGH_MAX_S = 900.0
WATCHDOG_INTERVAL_S = 1.0

_lock = threading.Lock()
_state = {
    "target_hwnd": None,
    "pass_through": False,
    "depth": 0,
    # Asal GUI job chal raha hai ya nahi. remember_foreground /
    # before_gui_step par True, end_job par False. Capture restore
    # aur watchdog isi se faisla karte hain.
    "job_active": False,
    "last_activity": 0.0,
    "visible_since": None,
    "capture_depth": 0,
    "refocus_gen": 0,
    # Approval sawal se pehle wala foreground: Approve dabane ke
    # baad typing/click usi asal window mein wapas jaye, PC Agent
    # ki apni window mein nahi.
    "approval_target_hwnd": None,
}
_refocus_timer = [None]
_watchdog_started = [False]
# Tests isay stub kar ke timer callback khud chala sakte hain.
_timer_factory = threading.Timer


def _now():
    return time.monotonic()


def _reset_state():
    """State saaf karo (tests aur app band honay jaisi surat ke liye)."""
    with _lock:
        _state.update({
            "target_hwnd": None, "pass_through": False, "depth": 0,
            "job_active": False, "last_activity": 0.0,
            "visible_since": None, "capture_depth": 0,
            "approval_target_hwnd": None,
        })
        _state["refocus_gen"] += 1
    timer = _refocus_timer[0]
    _refocus_timer[0] = None
    if timer is not None:
        try:
            timer.cancel()
        except Exception:
            pass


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


def _main_hwnd(user32):
    try:
        hwnd = user32.FindWindowW(None, MAIN_TITLE)
        return hwnd or None
    except Exception:
        return None


def _is_own_window(user32, hwnd):
    """Overlay ya PC Agent ki apni main window: agent ka input
    in mein kabhi target nahi banta."""
    if not hwnd:
        return False
    return hwnd == _overlay_hwnd(user32) or hwnd == _main_hwnd(user32)


def _is_visible(user32, hwnd):
    """True/False, ya None jab Win32 se pata na chale."""
    if not hwnd:
        return False
    try:
        return bool(user32.IsWindowVisible(hwnd))
    except Exception:
        return None


def _show(user32, hwnd, visible):
    try:
        user32.ShowWindow(hwnd, _SW_SHOW if visible else _SW_HIDE)
        return True
    except Exception:
        return False


def _hide_overlay(user32):
    hwnd = _overlay_hwnd(user32)
    if hwnd:
        _show(user32, hwnd, False)
    with _lock:
        _state["visible_since"] = None
    return bool(hwnd)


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
    except Exception:
        pass
    # Seedha tareeqa pehle: aksar kaam kar jata hai, aur verify bhi
    # ho jata hai ke foreground asal mein badla ya nahi.
    try:
        if user32.SetForegroundWindow(hwnd) and \
                user32.GetForegroundWindow() == hwnd:
            return True
    except Exception:
        pass
    try:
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


def _wait_foreground(user32, hwnd, timeout=FOCUS_WAIT_S):
    """Input bhejnay se pehle verify: foreground wohi window hai.
    SetForegroundWindow async asar karta hai; baghair intezar typing
    overlay/purani window mein ja sakti hai (navigate race)."""
    if not hwnd:
        return False
    deadline = _now() + max(0.0, timeout)
    while True:
        try:
            if user32.GetForegroundWindow() == hwnd:
                return True
        except Exception:
            return False
        if _now() >= deadline:
            return False
        time.sleep(0.01)


def _cancel_refocus():
    with _lock:
        _state["refocus_gen"] += 1
    timer = _refocus_timer[0]
    _refocus_timer[0] = None
    if timer is not None:
        try:
            timer.cancel()
        except Exception:
            pass


def _refocus_overlay_if_idle(gen):
    """Deferred refocus: sirf tab jab beech mein koi naya GUI step,
    capture ya job-end na hua ho (gen wohi ho), depth 0 ho, job
    active ho aur overlay asal mein nazar aa raha ho."""
    with _lock:
        if gen != _state["refocus_gen"] or _state["depth"] > 0 \
                or not _state["job_active"] \
                or _state["capture_depth"] > 0:
            return False
    user32 = _user32()
    if user32 is None:
        return False
    overlay = _overlay_hwnd(user32)
    if not overlay or _is_visible(user32, overlay) is False:
        return False
    return _focus_window(user32, overlay)


def _schedule_refocus():
    _cancel_refocus()
    with _lock:
        gen = _state["refocus_gen"]
    try:
        timer = _timer_factory(
            REFOCUS_DELAY_S, _refocus_overlay_if_idle, args=(gen,))
        timer.daemon = True
        _refocus_timer[0] = timer
        timer.start()
    except Exception:
        pass
    return gen


def remember_foreground():
    """GUI job shuru honay par jo app samne thi, woh yaad rakho taake
    agent ki typing usi mein jaye, overlay mein nahi. Yehi woh nishan
    hai jis se capture-restore aur watchdog ko pata chalta hai ke
    asal GUI job active hai."""
    with _lock:
        _state["job_active"] = True
        _state["last_activity"] = _now()
    _start_watchdog()
    user32 = _user32()
    if user32 is None:
        return
    try:
        fg = user32.GetForegroundWindow()
        with _lock:
            # PC Agent ki apni window/overlay target kabhi nahi:
            # job aksar apni hi chat se shuru hota hai, aur purana
            # code usi ko target maan kar typing wapas apni window
            # mein bhej sakta tha (audit 2026-12-22).
            if fg and not _is_own_window(user32, fg):
                _state["target_hwnd"] = fg
            elif fg:
                _state["target_hwnd"] = None
    except Exception:
        pass


def pin_approval_target():
    """Approval sawal dikhanay se pehle asal foreground yaad rakho.
    User Approve PC Agent window mein dabata hai, is liye us ke
    baad foreground apni window hoti hai; agla GUI input pehle
    is pinned window ko wapas focus karega, warna typing apni
    window mein chali jati thi (audit 2026-12-22)."""
    user32 = _user32()
    if user32 is None:
        return None
    try:
        fg = user32.GetForegroundWindow()
    except Exception:
        return None
    if fg and not _is_own_window(user32, fg):
        with _lock:
            _state["approval_target_hwnd"] = fg
            _state["target_hwnd"] = fg
        return fg
    return None


def clear_approval_target():
    with _lock:
        _state["approval_target_hwnd"] = None


def before_gui_step(kind="mouse"):
    """Agent ka asal input: overlay lamha bhar click-through + asal
    app ko focus, VERIFY ke saath. Nested input (navigate sequence)
    depth gin kar sirf sab se bahar walay par band hota hai.

    kind="keyboard" (type/hotkey/paste) par foreground verify
    lazmi hai: asal target samne na ho aur wapas focus bhi na ho
    sakay to InputBlockedError, ghalat window mein typing kabhi
    nahi. kind="mouse" par coordinates absolute hain, is liye
    target maloom na ho to bhi click chalta hai, lekin approval
    pin ho to pehle wohi window focus hogi."""
    _cancel_refocus()
    with _lock:
        _state["job_active"] = True
        _state["last_activity"] = _now()
    _start_watchdog()
    user32 = _user32()
    if user32 is None:
        return True
    with _lock:
        _state["depth"] += 1
        if _state["depth"] > 1:
            return True
        target = _state["target_hwnd"]
        pin = _state["approval_target_hwnd"]
    overlay = _overlay_hwnd(user32)
    try:
        fg = user32.GetForegroundWindow()
    except Exception:
        fg = None
    own = _is_own_window(user32, fg)
    if pin:
        # Approval ke baad pehla input: asal target pinned window
        # hai, chahe foreground ab PC Agent/overlay/kuch aur ho.
        desired = pin
    elif fg and not own:
        # Jo app asal mein samne hai (maslan abhi khuli hui, ya
        # navigate sequence mein Chrome) wohi target hai; purani
        # yaad wali app par typing nahi jayegi.
        desired = fg
        with _lock:
            _state["target_hwnd"] = fg
    else:
        desired = target
    if overlay:
        _set_pass_through(user32, overlay, True)
    with _lock:
        _state["pass_through"] = True
    verified = bool(desired) and fg == desired
    if desired and fg != desired:
        if _focus_window(user32, desired):
            verified = _wait_foreground(user32, desired)
        else:
            verified = _wait_foreground(user32, desired, timeout=0.05)
    if verified:
        with _lock:
            _state["target_hwnd"] = desired
            # Pin ek dafa kaam kar gaya, ab khatam: is ke baad
            # dialog/nayi window foreground le to wohi asal hai.
            _state["approval_target_hwnd"] = None
        return True
    if kind == "keyboard":
        with _lock:
            _state["depth"] = max(0, _state["depth"] - 1)
            _state["pass_through"] = False
        if overlay:
            _set_pass_through(user32, overlay, False)
        raise InputBlockedError(
            "Yaar asal window samne nahi aa saki, is liye typing "
            "nahi ki taake ghalat window mein na chali jaye. Us "
            "window par ek click karke phir kaho.")
    return False


def after_gui_step():
    """Input khatam: overlay dobara band (blocking) lekin focus FORAN
    overlay ko nahi — navigate jaisi sequence ka agla primitive abhi
    aana ho sakta hai aur focus chheenna wohi intermittent fail hai.
    Refocus deferred hai; sequence jaari rahe to cancel, asal idle
    ho to overlay focus le kar user ki typing rokta hai aur Esc
    kaam karta hai."""
    with _lock:
        _state["last_activity"] = _now()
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
            if fg and not _is_own_window(user32, fg):
                _state["target_hwnd"] = fg
            _state["pass_through"] = False
    except Exception:
        pass
    if overlay:
        _set_pass_through(user32, overlay, False)
        _schedule_refocus()


@contextlib.contextmanager
def hidden_for_capture():
    """Screenshot/vision ke lamhay overlay chhupa do taake patti
    tasveer mein na aye.

    Restore ka usool (stuck-overlay fix): SW_SHOW sirf tab jab
    overlay capture se pehle asal mein nazar aa raha tha AUR GUI job
    abhi bhi active hai. Casual screenshot par overlay pehle se
    chhupa hota hai — usay zinda karna hi woh bug tha jis se patti
    small-talk par atki rehti thi. Job capture ke dauran khatam ho
    jaye to bhi restore nahi hoga."""
    _cancel_refocus()
    user32 = _user32()
    hwnd = _overlay_hwnd(user32) if user32 else None
    with _lock:
        _state["capture_depth"] += 1
        outermost = _state["capture_depth"] == 1
        job_active = _state["job_active"]
    was_visible = _is_visible(user32, hwnd) if hwnd else False
    if user32 and hwnd and outermost:
        # Nazar aa raha ho ya atka hua ho, capture se pehle chhupao.
        if was_visible is not False:
            _show(user32, hwnd, False)
    try:
        yield
    finally:
        with _lock:
            _state["capture_depth"] = max(
                0, _state["capture_depth"] - 1)
            still_outermost = _state["capture_depth"] == 0
            job_active = _state["job_active"]
        if user32 and hwnd and still_outermost:
            if was_visible and job_active:
                _show(user32, hwnd, True)
                _schedule_refocus()
            elif was_visible and not job_active:
                # Atki hui patti thi; capture ke baad bhi chhupi rahe.
                _show(user32, hwnd, False)
                with _lock:
                    _state["visible_since"] = None


@contextlib.contextmanager
def agent_input(kind="mouse"):
    """Sirf asal mouse/keyboard injection ke gird pass-through.
    kind="keyboard" par foreground verify fail ho to
    InputBlockedError uthta hai aur input hota hi nahi."""
    before_gui_step(kind=kind)
    try:
        yield
    finally:
        after_gui_step()


# ---- Watchdog -------------------------------------------------------
# Indicator page ka mode aur asal window kabhi alag ho jayein (poll
# race, capture resurrection, page hang) to backend khud overlay hata
# deta hai. User kabhi atki patti ke saath band nahi rehta.
def watchdog_tick(now=None):
    """Ek watchdog jaanch. Wapas: kya kiya ('hidden-no-job',
    'hidden-idle', 'reset-pass-through') ya None."""
    now = _now() if now is None else now
    user32 = _user32()
    if user32 is None:
        return None
    overlay = _overlay_hwnd(user32)
    if not overlay or _is_visible(user32, overlay) is False:
        with _lock:
            _state["visible_since"] = None
        return None
    with _lock:
        if _state["visible_since"] is None:
            _state["visible_since"] = now
        visible_since = _state["visible_since"]
        job_active = _state["job_active"]
        depth = _state["depth"]
        pass_through = _state["pass_through"]
        last_activity = _state["last_activity"]
        capture_depth = _state["capture_depth"]
    if capture_depth > 0:
        return None
    if not job_active and now - visible_since >= WATCHDOG_NO_JOB_GRACE_S:
        _cancel_refocus()
        _hide_overlay(user32)
        return "hidden-no-job"
    idle_limit = WATCHDOG_PASS_THROUGH_MAX_S if depth > 0 \
        else WATCHDOG_IDLE_S
    if job_active and last_activity \
            and now - last_activity >= idle_limit:
        _cancel_refocus()
        with _lock:
            _state["depth"] = 0
            _state["pass_through"] = False
        _set_pass_through(user32, overlay, False)
        _hide_overlay(user32)
        return "reset-pass-through" if (depth > 0 or pass_through) \
            else "hidden-idle"
    return None


def _start_watchdog():
    if sys.platform != "win32" or _watchdog_started[0]:
        return False
    _watchdog_started[0] = True

    def _watch():
        while True:
            time.sleep(WATCHDOG_INTERVAL_S)
            try:
                watchdog_tick()
            except Exception:
                pass

    thread = threading.Thread(target=_watch, daemon=True,
                              name="pc-agent-overlay-watchdog")
    thread.start()
    return True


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
    """Job khatam/ruka/fail — ya casual job jo GUI tha hi nahi: overlay
    har haal mein hide, pass-through theek, deferred refocus cancel.
    Pehle ye sirf pass-through theek karta tha aur chhupana indicator
    poll par chhor deta tha; poll ka mode asal window se alag ho jaye
    to patti atki rehti thi. Ab backend khud lazmi chhupata hai."""
    stop_escape_watch()
    _cancel_refocus()
    with _lock:
        _state["job_active"] = False
        _state["pass_through"] = False
        _state["depth"] = 0
        _state["visible_since"] = None
        _state["approval_target_hwnd"] = None
    user32 = _user32()
    if user32 is None:
        return
    overlay = _overlay_hwnd(user32)
    if overlay:
        _set_pass_through(user32, overlay, False)
        _show(user32, overlay, False)
