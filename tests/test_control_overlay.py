"""Exclusive-control overlay tests.

User ki hidayat: agent screen use kare to user ki access band, sirf
"Control mujhe do" button ya Esc se control wapas aur agent foran ruke.
Ye tests wiring check karte hain; asal Windows behavior laptop par
confirm hoga.
"""
import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import control_overlay  # noqa: E402


class OverlayWiringTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "src" / "indicator.html").read_text(
            encoding="utf-8")
        cls.lib = (ROOT / "src-tauri" / "src" / "lib.rs").read_text(
            encoding="utf-8")
        cls.bridge = (ROOT / "backend" / "bridge.py").read_text(
            encoding="utf-8")
        cls.conf = json.loads((ROOT / "src-tauri" / "tauri.conf.json")
                              .read_text(encoding="utf-8"))

    def test_overlay_window_config(self):
        wins = {w["label"]: w for w in self.conf["app"]["windows"]}
        self.assertIn("indicator", wins)
        ind = wins["indicator"]
        self.assertEqual(ind["url"], "indicator.html")
        self.assertEqual(ind["title"], control_overlay.OVERLAY_TITLE)
        self.assertFalse(ind["visible"])       # sirf kaam ke waqt dikhe
        self.assertTrue(ind["alwaysOnTop"])
        self.assertFalse(ind["decorations"])
        self.assertTrue(ind["skipTaskbar"])

    def test_capability_includes_indicator(self):
        cap = json.loads((ROOT / "src-tauri" / "capabilities"
                          / "default.json").read_text(encoding="utf-8"))
        self.assertIn("indicator", cap["windows"])

    def test_rust_commands_and_screenshot_exclusion(self):
        self.assertIn("fn show_indicator", self.lib)
        self.assertIn("fn hide_indicator", self.lib)
        self.assertIn("show_indicator, hide_indicator", self.lib)
        self.assertIn("set_content_protected(true)", self.lib)
        self.assertIn("prevent_close", self.lib)

    def test_overlay_page_take_control(self):
        self.assertIn("Agent kaam kar raha hai", self.html)
        self.assertIn("Control mujhe do", self.html)
        self.assertIn("Escape", self.html)
        self.assertIn('"/stop"', self.html)
        self.assertIn("Rok raha hoon, ek lamha", self.html)
        # Approval par sirf patti, warna poori screen.
        self.assertIn('=== "awaiting_approval" ? "pill" : "full"', self.html)
        # Backend band ho to overlay user ko band na rakhe.
        self.assertIn("failCount >= 5", self.html)

    def test_bridge_wraps_gui_steps(self):
        self.assertIn("import control_overlay", self.bridge)
        # Pass-through poora step nahi, sirf input primitives ke gird
        # (hands.py agent_input); bridge Esc watcher shuru karta hai.
        self.assertNotIn("control_overlay.before_gui_step()", self.bridge)
        self.assertIn("start_escape_watch", self.bridge)
        # Esc watch sirf GUI steps par; chat/research par control wala
        # stop nahi (2026-12-13 gold rate par ghalat ruk gaya tha).
        self.assertIn('job["_gui"]', self.bridge)
        self.assertIn("chat/research", self.bridge)
        self.assertIn("control_overlay.end_job()", self.bridge)
        self.assertIn("Tum ne control le liya, main ruk gaya",
                      self.bridge)
        self.assertNotIn("Stopped at your word", self.bridge)

    def test_gui_actions_cover_screen_use(self):
        for action in ("click", "type", "hotkey", "scroll", "click_text",
                       "use_existing_app"):
            self.assertIn(action, control_overlay.GUI_ACTIONS)
        # Sirf asal mouse/keyboard par patti: screenshot/screen parhna/
        # app kholna casual hai, un par overlay kabhi nahi (Phase 1).
        for action in ("delete_file", "run_code", "write_file",
                       "screenshot", "screen_vision", "read_ui_list",
                       "open_app", "focus_app", "open_vscode_folder"):
            self.assertNotIn(action, control_overlay.GUI_ACTIONS)

    def test_non_windows_is_noop(self):
        if sys.platform == "win32":
            self.skipTest("Windows par asal Win32 chalta hai")
        # Koi exception nahi, khamosh no-op.
        control_overlay.remember_foreground()
        control_overlay.before_gui_step()
        control_overlay.after_gui_step()
        control_overlay.end_job()


if __name__ == "__main__":
    unittest.main()
