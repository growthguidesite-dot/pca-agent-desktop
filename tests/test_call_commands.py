"""Call command defect 2026-12-13: model raw shell bhej raha tha
(start youtube / code / systeminfo) aur sab fail ho raha tha, phir
baghair result ke daawa. Ab shell safe action mein badalta hai, Chrome
URL ke saath khulta hai, aur final jawab asal result se banta hai.
Call alag agent nahi: wohi chat, inline."""
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import bridge  # noqa: E402
import hands  # noqa: E402


class ShellTranslateTests(unittest.TestCase):
    def test_transcript_commands(self):
        cases = {
            "start https://www.youtube.com": "YouTube Chrome mein kholo",
            "start chrome https://www.youtube.com": "YouTube Chrome mein kholo",
            "code": "VS Code kholo",
            "systeminfo": "PC ki system maloomat batao",
            "start chrome": "Chrome kholo",
        }
        for raw, want in cases.items():
            self.assertEqual(bridge._translate_shell_command(raw), want, raw)

    def test_natural_unchanged(self):
        self.assertEqual(bridge._translate_shell_command("YouTube kholo"),
                         "YouTube kholo")


class OpenAppUrlTests(unittest.TestCase):
    def test_chrome_url_launch(self):
        launched = []
        out = hands.open_app("Chrome", url="https://www.youtube.com",
                             _windows=[], _popen=lambda a, **kw: launched.append(a))
        self.assertTrue(out["ok"])
        self.assertEqual(out["url"], "https://www.youtube.com")
        self.assertIn("https://www.youtube.com", launched[0])

    def test_existing_chrome_navigates(self):
        win = [{"handle": 1, "title": "Google Chrome", "process": "chrome"}]
        with mock.patch.object(hands, "use_existing_app",
                               return_value={"ok": True}) as use:
            out = hands.open_app("Chrome", url="https://www.youtube.com",
                                 _windows=win, _focus=lambda h: True)
        self.assertTrue(out["ok"] and out["reused"])
        use.assert_called_once()

    def test_bad_url_rejected(self):
        with self.assertRaises(Exception):
            hands.open_app("Chrome", url="file:///etc/passwd",
                           _windows=[], _popen=lambda a, **kw: None)


class ResultSummaryTests(unittest.TestCase):
    def test_pc_health_actual_values(self):
        s = bridge._result_summary("pc_health", {
            "ok": True,
            "readings": {"cpu": 12, "ram": 55, "disk": 40,
                         "uptime": "2 ghante"},
            "battery": {"percent": 90}})
        self.assertIn("CPU 12%", s)
        self.assertIn("RAM 55%", s)
        self.assertIn("Battery 90%", s)

    def test_open_app_summary(self):
        s = bridge._result_summary("open_app", {
            "ok": True, "summary": "Chrome khula, YouTube"})
        self.assertEqual(s, "Chrome khula, YouTube")


class InlineUnifiedCallTests(unittest.TestCase):
    def test_desktop_inline_in_chat(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        side = html.index('id="sidechat"')
        overlay = html.index('id="callOverlay"')
        chatlog = html.index('id="chatlog"')
        self.assertTrue(side < overlay < chatlog,
                        "call bar chat panel ke andar, chatlog se pehle")
        self.assertIn(".chatmain .calloverlay{position:static", html)

    def test_one_agent_identity(self):
        js = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn("wohi PC Agent ho jo isi chat", js)
        self.assertIn("koi alag call agent", js)
        self.assertIn("normalizePcCommand", js)
        self.assertIn("RAW SHELL", js.upper())


class ControlOverlayTests(unittest.TestCase):
    def test_indicator_only_on_control(self):
        html = (ROOT / "src" / "indicator.html").read_text(encoding="utf-8")
        self.assertIn("j.control === true", html)
        self.assertNotIn('"queued", "running", "awaiting_approval"', html)

    def test_gui_actions_only_real_input(self):
        self.assertEqual(bridge._GUI_ACTIONS,
                         {"click", "click_text", "type", "hotkey",
                          "use_existing_app", "right_click", "double_click"})
        src = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        self.assertIn('job["control"] = action.lower() in _GUI_ACTIONS', src)

    def test_open_not_verified_is_honest_fail(self):
        with mock.patch.object(hands, "_verify_opened", return_value=False):
            out = hands.open_app("Chrome", _windows=[],
                                 _popen=lambda a, **kw: None)
        self.assertFalse(out["ok"])
        self.assertIn("nazar nahi aayi", out["error"])


class MicPermissionTests(unittest.TestCase):
    def test_webview2_mic_handler_own_origin_only(self):
        rust = (ROOT / "src-tauri" / "src" / "lib.rs").read_text(encoding="utf-8")
        self.assertIn("on_permission_request", rust)
        self.assertIn("PermissionKind::Microphone", rust)
        self.assertIn("tauri.localhost", rust)
        self.assertIn("pcui.localhost", rust)
        self.assertIn('webview.label() == "main"', rust)
        self.assertNotIn("PermissionKind::Camera => PermissionResponse::Allow", rust)
        cargo = (ROOT / "src-tauri" / "Cargo.toml").read_text(encoding="utf-8")
        self.assertIn('version = "2.12"', cargo)

    def test_mic_error_roman_urdu_not_raw(self):
        js = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn("callErrorMessage", js)
        self.assertIn("NotAllowedError", js)
        self.assertIn("Privacy & security", js)
        self.assertIn("Let desktop apps access your microphone", js)
        self.assertIn("ye mic ki permission nahi hai", js)
        self.assertIn("Dobara try karo", js)
        self.assertNotIn('setDiag(String((err && err.message) || err));', js)


if __name__ == "__main__":
    unittest.main()
