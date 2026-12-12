"""Control audit fixes (2026-12-13): approval bypass, focus, stop,
overlay pass-through scope. Asal Windows bartao laptop par confirm hoga."""
import json
import os
import pathlib
import sys
import threading
import time
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

import control_overlay  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402

WINDOWS = [
    {"title": "Chat - Google Chrome", "process": "chrome.exe",
     "process_id": 12, "handle": 102},
    {"title": "Mail - Google Chrome", "process": "chrome.exe",
     "process_id": 12, "handle": 104, "foreground": True},
    {"title": "Untitled - Notepad", "process": "notepad.exe",
     "process_id": 13, "handle": 103},
]


class ApprovalBypassTests(unittest.TestCase):
    def ask_no(self, questions):
        return lambda q: questions.append(q) or False

    def test_click_text_send_needs_approval(self):
        qs = []
        r = pc_agent.do_step({"action": "click_text", "detail": "Send"},
                             approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        self.assertTrue(r.get("stopped_by_owner"))
        self.assertIn("Send", qs[0])

    def test_coordinate_click_on_pay_needs_approval(self):
        qs = []
        items = [{"name": "Pay now", "x": 100, "y": 100}]
        r = pc_agent.do_step({"action": "click", "detail": "100,100"},
                             approval_callback=self.ask_no(qs),
                             _ui_items=items)
        self.assertFalse(r["ok"])
        self.assertIn("Pay now", qs[0])

    def test_enter_hotkey_needs_approval(self):
        qs = []
        r = pc_agent.do_step({"action": "hotkey", "detail": "enter"},
                             approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        self.assertEqual(len(qs), 1)

    def test_type_trailing_newline_needs_approval(self):
        qs = []
        r = pc_agent.do_step({"action": "type", "detail": "salam\n"},
                             approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        self.assertEqual(len(qs), 1)

    def test_existing_app_send_and_chrome_enter_gated(self):
        qs = []
        r = pc_agent.do_step(
            {"action": "use_existing_app",
             "detail": json.dumps({"app": "Chrome", "op": "click_text",
                                   "text": "Send"})},
            approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        r = pc_agent.do_step(
            {"action": "use_existing_app",
             "detail": json.dumps({"app": "Chrome", "op": "hotkey",
                                   "keys": "enter"})},
            approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        self.assertEqual(len(qs), 2)

    def test_existing_app_notepad_enter_not_gated(self):
        # Notepad mein Enter newline hai, approval nahi; handler mock.
        orig = pc_agent.use_existing_app
        pc_agent.use_existing_app = lambda d, stop_event=None: {"ok": True}
        try:
            r = pc_agent.do_step(
                {"action": "use_existing_app",
                 "detail": json.dumps({"app": "Notepad", "op": "hotkey",
                                       "keys": "enter"})},
                approval_callback=lambda q: False)
        finally:
            pc_agent.use_existing_app = orig
        self.assertTrue(r["ok"], r)

    def test_browser_form_submit_gated(self):
        qs = []
        r = pc_agent.do_step(
            {"action": "browser_task",
             "detail": json.dumps({"url": "https://example.com",
                                   "action": "fill",
                                   "fields": {"Name": "x"},
                                   "submit_text": "Submit"})},
            approval_callback=self.ask_no(qs))
        self.assertFalse(r["ok"])
        self.assertIn("submit", qs[0])

    def test_approval_then_stop_does_not_run(self):
        stop = threading.Event()

        def approve_then_stop(q):
            stop.set()
            return True

        r = pc_agent.do_step({"action": "click_text", "detail": "Send"},
                             approval_callback=approve_then_stop,
                             stop_event=stop)
        self.assertFalse(r["ok"])
        self.assertTrue(r.get("stopped"))


class FocusScopeTests(unittest.TestCase):
    def test_find_window_prefers_foreground_chrome(self):
        found = hands._find_window("Chrome", WINDOWS)
        self.assertEqual(found["handle"], 104)

    def test_click_scoped_strictly_to_window_handle(self):
        # Doosri Chrome window (same pid) ka "Send" item click nahi hoga.
        items = [{"window_handle": 102, "process_id": 12, "name": "Send",
                  "x": 1, "y": 1},
                 {"window_handle": 104, "process_id": 12,
                  "name": "Send feedback", "x": 2, "y": 2},
                 {"window_handle": 104, "process_id": 12, "name": "Send",
                  "x": 3, "y": 3}]
        clicks = []
        r = hands.use_existing_app(
            {"app": "Chrome", "op": "click_text", "text": "Send"},
            _windows=WINDOWS, _focus=lambda h: True,
            _read_ui=lambda: {"ok": True, "items": items},
            _click=lambda x, y: clicks.append((x, y)),
            _foreground=lambda: 104)
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(3, 3)])  # exact naam, sahi window

    def test_focus_lost_mid_navigate_aborts_before_enter(self):
        seq = iter([104, 104, 999, 999])
        hotkeys, typed = [], []
        r = hands.use_existing_app(
            {"app": "Chrome", "op": "navigate", "url": "example.com"},
            _windows=WINDOWS, _focus=lambda h: True,
            _hotkey=hotkeys.append, _type=typed.append,
            _foreground=lambda: next(seq, 999))
        self.assertFalse(r["ok"])
        self.assertNotIn("enter", hotkeys)


class StopTests(unittest.TestCase):
    def test_shell_stop_kills_quickly(self):
        if sys.platform == "win32":
            cmd = "ping -n 30 127.0.0.1"
        else:
            cmd = "sleep 30"
        stop = threading.Event()
        threading.Timer(0.6, stop.set).start()
        started = time.monotonic()
        r = hands._run_shell(cmd, stop_event=stop, timeout=120)
        elapsed = time.monotonic() - started
        self.assertTrue(r.get("stopped"), r)
        self.assertLess(elapsed, 10)

    def test_shell_timeout_kills(self):
        cmd = "ping -n 30 127.0.0.1" if sys.platform == "win32" \
            else "sleep 30"
        started = time.monotonic()
        r = hands._run_shell(cmd, timeout=1)
        self.assertEqual(r["error"], "command timed out")
        self.assertLess(time.monotonic() - started, 10)


class OverlayScopeTests(unittest.TestCase):
    def test_pass_through_only_around_primitives(self):
        bridge = (ROOT / "backend" / "bridge.py").read_text(
            encoding="utf-8")
        hands_src = (ROOT / "backend" / "hands.py").read_text(
            encoding="utf-8")
        # Poora step pass-through nahi raha.
        self.assertNotIn("control_overlay.before_gui_step()", bridge)
        self.assertIn("start_escape_watch", bridge)
        self.assertIn("control_overlay.agent_input()", hands_src)

    def test_indicator_waits_for_real_stop_and_heartbeat(self):
        html = (ROOT / "src" / "indicator.html").read_text(
            encoding="utf-8")
        self.assertIn("indicator_heartbeat", html)
        self.assertIn("Rok raha hoon, ek lamha", html)
        self.assertNotIn("stoppedUntil", html)

    def test_rust_all_monitors_and_watchdog(self):
        lib = (ROOT / "src-tauri" / "src" / "lib.rs").read_text(
            encoding="utf-8")
        self.assertIn("available_monitors", lib)
        self.assertIn("indicator_heartbeat", lib)
        self.assertIn("IndicatorState", lib)

    def test_agent_input_noop_off_windows(self):
        if sys.platform == "win32":
            self.skipTest("Windows par asal Win32")
        with control_overlay.agent_input():
            pass
        self.assertFalse(control_overlay.start_escape_watch(lambda: None))


if __name__ == "__main__":
    unittest.main()
