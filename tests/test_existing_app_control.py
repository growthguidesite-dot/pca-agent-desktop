"""Existing app control: khuli app (Chrome) usi window mein use ho,
nayi copy kabhi na khule, focus verify ho, fail saaf ho."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import control_overlay  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402

WINDOWS = [
    {"title": "YouTube - Google Chrome", "process": "chrome.exe",
     "process_id": 12, "handle": 102},
    {"title": "testing - Visual Studio Code", "process": "Code.exe",
     "process_id": 11, "handle": 101},
    {"title": "Untitled - Notepad", "process": "notepad.exe",
     "process_id": 13, "handle": 103},
]


def run(spec, **kw):
    calls = {"focus": [], "hotkey": [], "type": [], "click": []}
    kw.setdefault("_windows", WINDOWS)
    kw.setdefault("_focus", lambda h: calls["focus"].append(h) or True)
    kw.setdefault("_hotkey", calls["hotkey"].append)
    kw.setdefault("_type", lambda t: calls["type"].append(t))
    kw.setdefault("_click", lambda x, y: calls["click"].append((x, y)))
    kw.setdefault("_foreground", lambda: 102)
    return hands.use_existing_app(spec, **kw), calls


class ExistingAppTests(unittest.TestCase):
    def test_chrome_navigate_same_window_no_new_copy(self):
        result, calls = run({"app": "Chrome", "op": "navigate",
                             "url": "youtube.com"})
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["reused"])
        self.assertEqual(calls["focus"], [102])
        self.assertEqual(calls["hotkey"], ["ctrl+l", "enter"])
        self.assertEqual(calls["type"], ["https://youtube.com"])
        self.assertTrue(result["still_foreground"])

    def test_chrome_tabs_and_history_ops(self):
        result, calls = run({"app": "Google Chrome", "op": "new_tab",
                             "url": "example.com"})
        self.assertTrue(result["ok"], result)
        self.assertEqual(calls["hotkey"], ["ctrl+t", "enter"])
        result, calls = run({"app": "Chrome", "op": "switch_tab",
                             "index": 2})
        self.assertEqual(calls["hotkey"], ["ctrl+2"])
        result, calls = run({"app": "Chrome", "op": "back"})
        self.assertEqual(calls["hotkey"], ["alt+left"])
        result, calls = run({"app": "Chrome", "op": "reload"})
        self.assertEqual(calls["hotkey"], ["ctrl+r"])

    def test_app_not_open_fails_honestly_no_launch(self):
        result, calls = run({"app": "Spotify", "op": "focus"})
        self.assertFalse(result["ok"])
        self.assertIn("khuli hui nahi mili", result["error"])
        self.assertIn("nayi copy bhi nahi kholi", result["error"])
        self.assertEqual(calls["focus"], [])

    def test_focus_failure_is_not_claimed(self):
        result, _ = run({"app": "Chrome", "op": "navigate",
                         "url": "example.com"},
                        _focus=lambda h: False)
        self.assertFalse(result["ok"])
        self.assertIn("samne nahi aanay diya", result["error"])

    def test_open_app_reuse_focus_failure_honest(self):
        launched = []
        result = hands.open_app("Chrome", _windows=WINDOWS,
                                _focus=lambda h: False,
                                _popen=lambda a, **kw: launched.append(a))
        self.assertFalse(result["ok"])
        self.assertEqual(launched, [])  # doosra Chrome nahi khula

    def test_chrome_op_on_other_app_rejected(self):
        result, calls = run({"app": "Notepad", "op": "navigate",
                             "url": "example.com"})
        self.assertFalse(result["ok"])
        self.assertEqual(calls["hotkey"], [])

    def test_generic_app_type_hotkey_scoped(self):
        result, calls = run({"app": "Notepad", "op": "type",
                             "text": "hello"}, _foreground=lambda: 103)
        self.assertTrue(result["ok"], result)
        self.assertEqual(calls["focus"], [103])
        self.assertEqual(calls["type"], ["hello"])
        result, calls = run({"app": "VS Code", "op": "hotkey",
                             "keys": "ctrl+s"}, _foreground=lambda: 101)
        self.assertEqual(calls["hotkey"], ["ctrl+s"])

    def test_read_ui_and_click_scoped_to_window(self):
        items = [
            {"window_handle": 102, "process_id": 12, "name": "Search",
             "type": "Edit", "x": 10, "y": 20},
            {"window_handle": 101, "process_id": 11, "name": "Search",
             "type": "Edit", "x": 99, "y": 99},
        ]
        result, calls = run({"app": "Chrome", "op": "read_ui"},
                            _read_ui=lambda: {"ok": True, "items": items})
        self.assertEqual(result["count"], 1)
        result, calls = run({"app": "Chrome", "op": "click_text",
                             "text": "Search"},
                            _read_ui=lambda: {"ok": True, "items": items})
        self.assertTrue(result["ok"], result)
        self.assertEqual(calls["click"], [(10, 20)])  # Chrome wala, VS nahi
        result, _ = run({"app": "Chrome", "op": "click_text",
                         "text": "Nope"},
                        _read_ui=lambda: {"ok": True, "items": items})
        self.assertFalse(result["ok"])

    def test_bad_url_and_unicode_type_rejected(self):
        with self.assertRaises(ValueError):
            run({"app": "Chrome", "op": "navigate",
                 "url": "http://127.0.0.1/admin"})
        with self.assertRaises(ValueError):
            run({"app": "Notepad", "op": "type", "text": "سلام"},
                _foreground=lambda: 103)

    def test_foreground_lost_not_claimed_done(self):
        # Focus kho jaye to press se PEHLE ruk jao, ghalat window
        # mein input kabhi na jaye.
        result, calls = run({"app": "Chrome", "op": "reload"},
                            _foreground=lambda: 999)
        self.assertFalse(result["ok"])
        self.assertIn("samne nahi rahi", result["error"])
        self.assertEqual(calls["hotkey"], [])

    def test_wiring_allowlist_overlay_no_approval(self):
        self.assertIn("use_existing_app", pc_agent.ALLOWED_ACTIONS)
        self.assertNotIn("use_existing_app", pc_agent.APPROVAL_ACTIONS)
        self.assertIn("use_existing_app", control_overlay.GUI_ACTIONS)
        # do_step JSON detail ko handler tak pohanchata hai
        orig = pc_agent.use_existing_app
        pc_agent.use_existing_app = lambda detail, stop_event=None: {
            "ok": True, "echo": json.loads(detail)}
        try:
            result = pc_agent.do_step({
                "action": "use_existing_app",
                "detail": json.dumps({"app": "Chrome", "op": "focus"})})
        finally:
            pc_agent.use_existing_app = orig
        self.assertTrue(result["ok"])
        self.assertEqual(result["echo"]["app"], "Chrome")


if __name__ == "__main__":
    unittest.main()
