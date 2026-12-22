"""Screen vision (hybrid): screenshot -> Worker -> Gemini vision.

Usool (user design 2026-12-12): pehle UI elements, element na mile ya
verify chahiye to SIRF EK screenshot vision se dekho. Continuous screen
sharing kabhi nahi. Screenshot memory mein rehta hai, disk par save
nahi hota, history mein nahi jata. GEMINI_API_KEY sirf Worker secret
hai, desktop par kabhi nahi aati; desktop sirf Worker ke /vision
endpoint ko owner token se bulata hai.
"""
import base64
import io
import re

MAX_DIM = 1280
JPEG_QUALITY = 70
# Password/OTP/card field wali screen vision ko nahi bhejte: pehle UI
# list se pehchano, ho to saaf mana karo (dhundla karna bharosay wala
# nahi, is liye rukna hi mehfooz hai).
_SENSITIVE_FIELD_RE = re.compile(
    r"password|passcode|otp|one[- ]?time|pin code|cvv|card number|"
    r"credit card|debit card|bank account", re.I)


def sensitive_screen(items):
    """UI items mein hassas field hai to us ka naam, warna None."""
    for it in items or []:
        name = str(it.get("name") or "")
        typ = str(it.get("type") or "")
        if _SENSITIVE_FIELD_RE.search(name) and any(
                w in typ.lower() for w in ("edit", "document", "combobox",
                                           "text", "field", "")):
            return name.strip() or "hassas field"
    return None


def _grab_screen():
    """Saari screens ek tasveer mein (multi-monitor), origin ke
    saath. ImageGrab all_screens na chale to primary monitor,
    origin (0,0). Returns (image, (left, top))."""
    try:
        from PIL import ImageGrab
        import control_overlay
        with control_overlay.hidden_for_capture():
            img = ImageGrab.grab(all_screens=True)
        # Virtual screen ka origin: doosra monitor left par ho to
        # left negative hota hai; click coordinates mein ye offset
        # lazmi hai warna click ghalat monitor par jayega.
        origin = (0, 0)
        try:
            import ctypes
            user32 = ctypes.windll.user32
            origin = (int(user32.GetSystemMetrics(76)),   # SM_XVIRTUALSCREEN
                      int(user32.GetSystemMetrics(77)))   # SM_YVIRTUALSCREEN
        except Exception:
            pass
        return img, origin
    except Exception:
        pass
    import pyautogui
    try:
        import control_overlay
        with control_overlay.hidden_for_capture():
            return pyautogui.screenshot(), (0, 0)
    except Exception:
        return pyautogui.screenshot(), (0, 0)


def capture_jpeg(_shot=None):
    """Screenshot memory mein, chhota JPEG. Disk par kuch nahi likha jata.
    Returns (base64, orig_w, orig_h, (origin_left, origin_top))."""
    origin = (0, 0)
    if _shot is None:
        _shot, origin = _grab_screen()
    from PIL import Image
    img = _shot.convert("RGB")
    orig_w, orig_h = img.size
    img.thumbnail((MAX_DIM, MAX_DIM))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=JPEG_QUALITY)
    data = buf.getvalue()
    if len(data) > 900_000:  # Worker hadd se neeche rakho
        img.thumbnail((900, 900))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=55)
        data = buf.getvalue()
    return (base64.b64encode(data).decode("ascii"), orig_w, orig_h,
            origin)


def ask_vision(mode, question="", target="", _capture=None, _req=None,
               _ui_items=None):
    """Worker /vision se screen ke baaray mein structured jawab lo.

    mode: "locate" (cheez kahan hai), "verify" (kaam hua ya nahi),
    "describe" (screen par kya hai). Coordinates asal screen pixels
    mein wapas aate hain (x, y) jab found ho.
    Vision na chale to ok=False aur saaf Roman Urdu wajah; caller purana
    UI wala rasta fallback rakhe, jhoota dawa kabhi na kare.
    """
    mode = str(mode or "describe").strip().lower()
    if mode not in ("locate", "verify", "describe"):
        mode = "describe"
    items = _ui_items
    if items is None:
        # Fail-closed (audit 2026-12-22): UI list parh na sakay to
        # hassas field ki jaanch ho hi nahi sakti, is liye screenshot
        # vision ko bhejna hi nahi. Pehle khaali list maan kar
        # tasveer chali jati thi.
        try:
            import hands
            listing = hands.read_ui_list()
            if not listing.get("ok"):
                raise RuntimeError(listing.get("error")
                                   or "screen list nahi mili")
            items = listing.get("items", [])
        except Exception as exc:
            return {"ok": False, "vision": False,
                    "error": "Yaar screen list parh nahi saka (%s), "
                             "is liye tasveer dekhna band rakha hai "
                             "taake hassas field ghalti se na chala "
                             "jaye." % type(exc).__name__}
    bad = sensitive_screen(items)
    if bad:
        return {"ok": False, "vision": False, "sensitive_screen": True,
                "error": "Yaar screen par hassas field hai (%s), is liye "
                         "tasveer dekhna band rakha hai. Woh hissa tum "
                         "khud kar lo, baqi main kar dun ga." % bad}
    try:
        captured = (_capture or capture_jpeg)()
        image, orig_w, orig_h = captured[0], captured[1], captured[2]
        origin = captured[3] if len(captured) > 3 else (0, 0)
        origin_x, origin_y = int(origin[0]), int(origin[1])
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "vision": False,
                "error": "Yaar screenshot nahi le saka (%s), is liye "
                         "tasveer se tasdeeq nahi hui." % type(exc).__name__}
    req = _req
    if req is None:
        import pc_agent
        req = pc_agent._req
    try:
        reply = req("POST", "/vision", {
            "mode": mode,
            "question": str(question or "")[:1000],
            "target": str(target or "")[:300],
            "image": image, "mime": "image/jpeg",
            "screen": {"w": orig_w, "h": orig_h}}, timeout=45)
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "vision": False,
                "error": "Yaar vision server tak baat nahi pohanchi (%s), "
                         "tasdeeq nahi hui." % type(exc).__name__}
    if not isinstance(reply, dict) or not reply.get("ok"):
        err = ""
        if isinstance(reply, dict):
            err = str(reply.get("error") or "")
        return {"ok": False, "vision": False,
                "error": err or "Yaar vision se jawab nahi aaya, "
                                 "tasdeeq nahi hui."}
    out = {"ok": True, "vision": True, "mode": mode,
           "found": bool(reply.get("found")),
           "done": reply.get("done") if isinstance(
               reply.get("done"), bool) else None,
           "label": str(reply.get("label") or "")[:200],
           "sensitive": bool(reply.get("sensitive")),
           "description": str(reply.get("description") or "")[:1000],
           "confidence": reply.get("confidence")}
    # Confidence kam ho to locate par click nahi: andaza lagana
    # ghalat jagah click kar sakta hai (audit 2026-12-22).
    try:
        confidence = float(reply.get("confidence"))
    except Exception:
        confidence = None
    if out["found"] and confidence is not None and confidence < 0.5:
        out["found"] = False
        out["description"] = (
            "Vision ko jagah ka pakka yaqeen nahi tha "
            "(confidence %.2f), is liye click nahi kiya. %s"
            % (confidence, out["description"])).strip()
    # Worker coordinates 0-1000 normalized deta hai; asal pixels
    # banao, virtual-screen origin jod kar, aur screen ke andar
    # clamp karke (x=1000 pehle screen se bahar pixel banta tha).
    try:
        nx, ny = float(reply["x"]), float(reply["y"])
        if out["found"] and 0 <= nx <= 1000 and 0 <= ny <= 1000:
            out["x"] = origin_x + min(
                max(0, int(round(nx / 1000.0 * orig_w))), orig_w - 1)
            out["y"] = origin_y + min(
                max(0, int(round(ny / 1000.0 * orig_h))), orig_h - 1)
        elif out["found"]:
            out["found"] = False
    except Exception:
        if out["found"]:
            out["found"] = False
    return out
