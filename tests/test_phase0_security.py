"""Phase 0 backend security fixes (audit 2026-12-13) — behavior tests.

Har test asal bartao check karta hai: approval mana ho to handler
chalta hi nahi, file banti hi nahi, click hota hi nahi. String
marker koi nahi. Windows asal bartao laptop par confirm hoga;
yahan foreground/UI injection se wohi raastay chalaye jate hain.
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import features  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402

CMD_FG = {"title": "Administrator: Command Prompt", "process": "cmd.exe",
          "handle": 201, "foreground": True}
PS_FG = {"title": "Windows PowerShell", "process": "powershell.exe",
         "handle": 202, "foreground": True}
NOTEPAD_FG = {"title": "Untitled - Notepad", "process": "notepad.exe",
              "handle": 203, "foreground": True}


class GateTestCase(unittest.TestCase):
    def setUp(self):
        self.questions = []
        self.calls = []
        patchers = [
            mock.patch.object(pc_agent, "read_ui_list",
                              lambda: {"ok": True, "items": []}),
            mock.patch.object(
                pc_agent, "type_text",
                lambda t, stop_event=None: self.calls.append(("type", t))
                or {"ok": True}),
            mock.patch.object(
                pc_agent, "hotkey",
                lambda k: self.calls.append(("hotkey", k)) or {"ok": True}),
            mock.patch.object(
                pc_agent, "clipboard_paste",
                lambda: self.calls.append(("paste",)) or {"ok": True}),
            mock.patch.object(
                pc_agent, "right_click",
                lambda x, y: self.calls.append(("right_click", x, y))
                or {"ok": True}),
            mock.patch.object(
                pc_agent, "click",
                lambda x, y: self.calls.append(("click", x, y))
                or {"ok": True}),
            mock.patch.object(
                pc_agent, "use_existing_app",
                lambda d, stop_event=None:
                self.calls.append(("existing", d)) or {"ok": True}),
        ]
        for patcher in patchers:
            patcher.start()
            self.addCleanup(patcher.stop)

    def ask_no(self, question):
        self.questions.append(question)
        return False

    def ask_yes(self, question):
        self.questions.append(question)
        return True

    def ask_never(self, question):
        raise AssertionError("approval nahi mangna chahiye tha: " + question)


class ShellGateTests(GateTestCase):
    def test_existing_shell_type_denied_handler_not_called(self):
        for app in ("Command Prompt", "PowerShell", "Windows Terminal",
                    "cmd"):
            self.calls.clear()
            r = pc_agent.do_step(
                {"action": "use_existing_app",
                 "detail": json.dumps({"app": app, "op": "type",
                                       "text": "del /q C:\\data"})},
                approval_callback=self.ask_no)
            self.assertFalse(r["ok"], app)
            self.assertTrue(r.get("stopped_by_owner"), app)
            self.assertEqual(self.calls, [], app)
        self.assertIn("del /q", self.questions[0])

    def test_existing_shell_enter_denied_approved_runs(self):
        step = {"action": "use_existing_app",
                "detail": json.dumps({"app": "PowerShell", "op": "hotkey",
                                      "keys": "enter"})}
        r = pc_agent.do_step(step, approval_callback=self.ask_no)
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])
        r = pc_agent.do_step(step, approval_callback=self.ask_yes)
        self.assertTrue(r["ok"], r)
        self.assertEqual(len(self.calls), 1)

    def test_plain_type_into_foreground_shell_gated(self):
        for fg in (CMD_FG, PS_FG):
            self.calls.clear()
            r = pc_agent.do_step({"action": "type", "detail": "whoami"},
                                 approval_callback=self.ask_no,
                                 _foreground_window=fg)
            self.assertFalse(r["ok"], fg)
            self.assertEqual(self.calls, [], fg)

    def test_plain_type_into_notepad_not_gated(self):
        r = pc_agent.do_step({"action": "type", "detail": "salam dost"},
                             approval_callback=self.ask_never,
                             _foreground_window=NOTEPAD_FG)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.calls, [("type", "salam dost")])

    def test_ctrl_v_paste_into_shell_or_unknown_gated(self):
        for fg in (CMD_FG, None):
            self.calls.clear()
            r = pc_agent.do_step({"action": "hotkey", "detail": "ctrl+v"},
                                 approval_callback=self.ask_no,
                                 _foreground_window=fg)
            self.assertFalse(r["ok"], fg)
            self.assertEqual(self.calls, [], fg)
        # Notepad mein paste aam kaam hai, approval nahi.
        r = pc_agent.do_step({"action": "hotkey", "detail": "ctrl+v"},
                             approval_callback=self.ask_never,
                             _foreground_window=NOTEPAD_FG)
        self.assertTrue(r["ok"], r)

    def test_shell_title_recognised_vscode_file_not_shell(self):
        fg = {"title": "C:\\Windows\\System32\\cmd.exe", "process": "",
              "handle": 204, "foreground": True}
        r = pc_agent.do_step({"action": "type", "detail": "whoami"},
                             approval_callback=self.ask_no,
                             _foreground_window=fg)
        self.assertFalse(r["ok"])
        fg = {"title": "cmd.py - Visual Studio Code", "process": "Code.exe",
              "handle": 205, "foreground": True}
        r = pc_agent.do_step({"action": "type", "detail": "x = 1"},
                             approval_callback=self.ask_never,
                             _foreground_window=fg)
        self.assertTrue(r["ok"], r)

    def test_paste_and_right_click_into_shell_gated(self):
        r = pc_agent.do_step({"action": "clipboard_paste", "detail": ""},
                             approval_callback=self.ask_no,
                             _foreground_window=CMD_FG)
        self.assertFalse(r["ok"])
        r = pc_agent.do_step({"action": "right_click", "detail": "10,10"},
                             approval_callback=self.ask_no,
                             _foreground_window=PS_FG, _ui_items=[])
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])


class NewlineAndDeleteGateTests(GateTestCase):
    def test_embedded_newline_type_gated(self):
        # Beech wala newline = pehli line foran bhej/chala deta hai.
        r = pc_agent.do_step({"action": "type",
                              "detail": "salam\nkaisa hai"},
                             approval_callback=self.ask_no,
                             _foreground_window=NOTEPAD_FG)
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])
        r = pc_agent.do_step({"action": "type", "detail": "salam\rkaisa"},
                             approval_callback=self.ask_no,
                             _foreground_window=NOTEPAD_FG)
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])

    def test_embedded_newline_existing_app_gated(self):
        r = pc_agent.do_step(
            {"action": "use_existing_app",
             "detail": json.dumps({"app": "Notepad", "op": "type",
                                   "text": "pehli\ndoosri"})},
            approval_callback=self.ask_no)
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])

    def test_delete_hotkey_gated_plain_and_existing(self):
        for keys in ("delete", "shift+delete", "ctrl+delete"):
            self.calls.clear()
            r = pc_agent.do_step({"action": "hotkey", "detail": keys},
                                 approval_callback=self.ask_no,
                                 _foreground_window=NOTEPAD_FG)
            self.assertFalse(r["ok"], keys)
            self.assertEqual(self.calls, [], keys)
        r = pc_agent.do_step(
            {"action": "use_existing_app",
             "detail": json.dumps({"app": "Notepad", "op": "hotkey",
                                   "keys": "delete"})},
            approval_callback=self.ask_no)
        self.assertFalse(r["ok"])
        self.assertEqual(self.calls, [])

    def test_ordinary_hotkey_not_gated(self):
        r = pc_agent.do_step({"action": "hotkey", "detail": "ctrl+s"},
                             approval_callback=self.ask_never,
                             _foreground_window=NOTEPAD_FG)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.calls, [("hotkey", "ctrl+s")])


class PartialLabelTests(unittest.TestCase):
    ITEMS = [
        {"name": "Send feedback", "x": 1, "y": 1, "window_handle": 102},
        {"name": "Send", "x": 2, "y": 2, "window_handle": 102},
        {"name": "Cancel", "x": 3, "y": 3, "window_handle": 102},
    ]

    def test_sen_does_not_click_send(self):
        clicks = []
        r = features.click_text(
            "Sen", _items=self.ITEMS,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True})
        self.assertFalse(r["ok"])
        self.assertEqual(clicks, [])

    def test_send_clicks_exact_send_not_feedback(self):
        clicks = []
        r = features.click_text(
            "Send", _items=self.ITEMS,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True})
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(2, 2)])

    def test_word_boundary_match_still_works(self):
        clicks = []
        items = [{"name": "Send message", "x": 5, "y": 5},
                 {"name": "New Folder (2)", "x": 6, "y": 6}]
        r = features.click_text(
            "Send", _items=items,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True})
        self.assertTrue(r["ok"], r)
        r = features.click_text(
            "New Folder", _items=items,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True})
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(5, 5), (6, 6)])

    def test_existing_app_sen_does_not_click_send(self):
        windows = [{"title": "Chat - Google Chrome",
                    "process": "chrome.exe", "process_id": 12,
                    "handle": 102, "foreground": True}]
        clicks = []
        r = hands.use_existing_app(
            {"app": "Chrome", "op": "click_text", "text": "Sen"},
            _windows=windows, _focus=lambda h: True,
            _read_ui=lambda: {"ok": True, "items": self.ITEMS},
            _click=lambda x, y: clicks.append((x, y)),
            _foreground=lambda: 102)
        self.assertFalse(r["ok"])
        self.assertEqual(clicks, [])
        r = hands.use_existing_app(
            {"app": "Chrome", "op": "click_text", "text": "Send"},
            _windows=windows, _focus=lambda h: True,
            _read_ui=lambda: {"ok": True, "items": self.ITEMS},
            _click=lambda x, y: clicks.append((x, y)),
            _foreground=lambda: 102)
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(2, 2)])


class CoordinateGateTests(GateTestCase):
    def test_click_inside_large_pay_button_bounds_gated(self):
        # Center (500, 100) click (60, 100) se bohat door hai, lekin
        # point button ke andar hai: purana center-distance gate
        # isay miss kar deta tha.
        items = [{"name": "Pay now", "x": 500, "y": 100,
                  "left": 50, "top": 80, "right": 950, "bottom": 120}]
        r = pc_agent.do_step({"action": "click", "detail": "60,100"},
                             approval_callback=self.ask_no,
                             _ui_items=items)
        self.assertFalse(r["ok"])
        self.assertIn("Pay now", self.questions[0])
        self.assertEqual(self.calls, [])

    def test_click_inside_cancel_bounds_not_gated(self):
        items = [{"name": "Cancel", "x": 100, "y": 100,
                  "left": 50, "top": 80, "right": 150, "bottom": 120},
                 {"name": "Pay now", "x": 500, "y": 100,
                  "left": 400, "top": 80, "right": 600, "bottom": 120}]
        r = pc_agent.do_step({"action": "click", "detail": "100,100"},
                             approval_callback=self.ask_never,
                             _ui_items=items)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.calls, [("click", 100, 100)])

    def test_overlapping_sensitive_bounds_gated(self):
        items = [{"name": "Cancel", "x": 100, "y": 100,
                  "left": 50, "top": 80, "right": 150, "bottom": 120},
                 {"name": "Delete", "x": 110, "y": 100,
                  "left": 60, "top": 80, "right": 160, "bottom": 120}]
        r = pc_agent.do_step({"action": "click", "detail": "100,100"},
                             approval_callback=self.ask_no,
                             _ui_items=items)
        self.assertFalse(r["ok"])
        self.assertIn("Delete", self.questions[0])


class CodeProjectGateTests(GateTestCase):
    def test_executable_denied_no_files_written(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "proj")
            spec = {"path": root,
                    "files": {"main.py": "x = 1\n",
                              "run.bat": "echo hi\n"}}
            r = pc_agent.do_step(
                {"action": "code_project", "detail": json.dumps(spec)},
                approval_callback=self.ask_no)
            self.assertFalse(r["ok"])
            self.assertIn("run.bat", self.questions[0])
            self.assertFalse(os.path.exists(os.path.join(root, "run.bat")))
            self.assertFalse(os.path.exists(os.path.join(root, "main.py")))

    def test_executable_approved_written_and_verified(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "proj")
            spec = {"path": root,
                    "files": {"main.py": "x = 1\n",
                              "setup.ps1": "Write-Host hi\n"}}
            r = pc_agent.do_step(
                {"action": "code_project", "detail": json.dumps(spec)},
                approval_callback=self.ask_yes)
            self.assertTrue(r["ok"], r)
            self.assertTrue(r.get("verified"), r)
            with open(os.path.join(root, "setup.ps1"),
                      encoding="utf-8") as fh:
                self.assertEqual(fh.read(), "Write-Host hi\n")

    def test_plain_project_no_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "proj")
            spec = {"path": root, "files": {"hello.py": "print(1)\n"}}
            r = pc_agent.do_step(
                {"action": "code_project", "detail": json.dumps(spec)},
                approval_callback=self.ask_never)
            self.assertTrue(r["ok"], r)
            self.assertTrue(os.path.isfile(os.path.join(root, "hello.py")))

    def test_direct_code_project_refuses_executable_and_ssh(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = os.path.join(tmp, "proj")
            with self.assertRaises(ValueError):
                features.code_project(
                    {"path": root,
                     "files": {"main.py": "x\n", "evil.vbs": "x\n"}})
            self.assertFalse(os.path.exists(os.path.join(root, "main.py")))
            with self.assertRaises(ValueError):
                features.code_project(
                    {"path": root,
                     "files": {".ssh/authorized_keys": "key\n"}})
            self.assertFalse(os.path.exists(
                os.path.join(root, ".ssh", "authorized_keys")))


class EnvScrubTests(unittest.TestCase):
    SECRETS = {"PC_AGENT_BRIDGE_TOKEN": "bridge-secret-value",
               "PC_AGENT_OWNER_TOKEN": "owner-secret-value",
               "PC_AGENT_BRIDGE_PORT": "54321",
               "PC_AGENT_TEST_KEEP": "keep-me"}

    def test_child_env_drops_secrets_keeps_rest(self):
        with mock.patch.dict(os.environ, self.SECRETS):
            env = hands.child_env()
        for key in ("PC_AGENT_BRIDGE_TOKEN", "PC_AGENT_OWNER_TOKEN",
                    "PC_AGENT_BRIDGE_PORT"):
            self.assertNotIn(key, env)
        self.assertEqual(env.get("PC_AGENT_TEST_KEEP"), "keep-me")

    def test_shell_child_does_not_inherit_secrets(self):
        with tempfile.TemporaryDirectory() as tmp:
            script = os.path.join(tmp, "show_env.py")
            with open(script, "w", encoding="utf-8") as fh:
                fh.write("import json, os\n"
                         "print(json.dumps({k: os.environ.get(k) for k in "
                         "('PC_AGENT_BRIDGE_TOKEN', 'PC_AGENT_OWNER_TOKEN',"
                         " 'PC_AGENT_TEST_KEEP')}))\n")
            with mock.patch.dict(os.environ, self.SECRETS):
                r = hands._run_shell(
                    '"%s" "%s"' % (sys.executable, script), timeout=30)
            self.assertTrue(r["ok"], r)
            seen = json.loads(r["stdout"].strip())
            self.assertIsNone(seen["PC_AGENT_BRIDGE_TOKEN"])
            self.assertIsNone(seen["PC_AGENT_OWNER_TOKEN"])
            self.assertEqual(seen["PC_AGENT_TEST_KEEP"], "keep-me")
            self.assertNotIn("bridge-secret-value", r["stdout"])

    def test_open_app_child_env_scrubbed(self):
        captured = {}

        def fake_popen(args, **kw):
            captured["args"] = args
            captured.update(kw)

        with mock.patch.dict(os.environ, self.SECRETS):
            r = hands.open_app("notepad", _windows=[], _popen=fake_popen)
        self.assertTrue(r["ok"], r)
        self.assertNotIn("PC_AGENT_BRIDGE_TOKEN", captured["env"])
        self.assertNotIn("PC_AGENT_OWNER_TOKEN", captured["env"])

    def test_bridge_import_removes_token_from_environ(self):
        env = dict(os.environ)
        env["PC_AGENT_BRIDGE_TOKEN"] = "bridge-secret-value"
        env["APPDATA"] = tempfile.mkdtemp(prefix="pca-test-")
        code = ("import os, bridge\n"
                "print('PC_AGENT_BRIDGE_TOKEN' in os.environ)\n"
                "print(bool(bridge.BRIDGE_TOKEN))\n")
        r = subprocess.run([sys.executable, "-c", code],
                           cwd=str(ROOT / "backend"), env=env,
                           capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.split(), ["False", "True"])


class RelativePathTests(GateTestCase):
    def test_relative_hello_py_resolves_to_home_not_cwd(self):
        with tempfile.TemporaryDirectory() as home, \
                tempfile.TemporaryDirectory() as elsewhere:
            old_cwd = os.getcwd()
            os.chdir(elsewhere)
            try:
                with mock.patch.dict(os.environ,
                                     {"HOME": home,
                                      "USERPROFILE": home}):
                    r = pc_agent.do_step(
                        {"action": "create_file",
                         "detail": json.dumps(
                             {"path": "testing/hello.py",
                              "content": "print('Hello World')\n"})},
                        approval_callback=self.ask_never)
                    r2 = pc_agent.do_step(
                        {"action": "create_file",
                         "detail": json.dumps(
                             {"path": "Documents/testing/hello.py",
                              "content": "print('hi')\n"})},
                        approval_callback=self.ask_never)
            finally:
                os.chdir(old_cwd)
            expected = os.path.realpath(
                os.path.join(home, "testing", "hello.py"))
            self.assertTrue(r["ok"], r)
            self.assertTrue(r.get("verified"), r)
            # Reported path wohi hai jahan file asal mein hai.
            self.assertEqual(os.path.realpath(r["path"]), expected)
            with open(expected, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), "print('Hello World')\n")
            self.assertFalse(os.path.exists(
                os.path.join(elsewhere, "testing", "hello.py")))
            expected2 = os.path.realpath(os.path.join(
                home, "Documents", "testing", "hello.py"))
            self.assertTrue(r2["ok"], r2)
            self.assertEqual(os.path.realpath(r2["path"]), expected2)
            with open(expected2, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), "print('hi')\n")

    def test_relative_code_project_root_resolves_to_home(self):
        with tempfile.TemporaryDirectory() as home:
            with mock.patch.dict(os.environ,
                                 {"HOME": home, "USERPROFILE": home}):
                r = features.code_project(
                    {"path": "myproj",
                     "files": {"hello.py": "print(1)\n"}})
            self.assertTrue(r["ok"], r)
            self.assertEqual(os.path.realpath(r["path"]),
                             os.path.realpath(os.path.join(home, "myproj")))
            self.assertTrue(os.path.isfile(
                os.path.join(home, "myproj", "hello.py")))


class BrowserExactMatchTests(unittest.TestCase):
    def test_browser_click_and_fill_use_exact_match(self):
        recorded = []

        class Locator:
            def __init__(self, kind, text, exact):
                self.kind, self.text, self.exact = kind, text, exact
                self.first = self

            def click(self, timeout=None):
                recorded.append(("click", self.text, self.exact))

            def fill(self, value):
                recorded.append(("fill", self.text, self.exact, value))

        class Page:
            url = "https://example.com/"

            def goto(self, url, timeout=None):
                self.url = url

            def title(self):
                return "Example"

            def inner_text(self, _sel):
                return "body text"

            def eval_on_selector_all(self, _sel, _js):
                return []

            def get_by_text(self, text, exact=False):
                return Locator("text", text, exact)

            def get_by_label(self, text, exact=False):
                return Locator("label", text, exact)

        class Context:
            pages = [Page()]

            def new_page(self):
                return self.pages[0]

            def close(self):
                pass

        class Chromium:
            def launch_persistent_context(self, profile, **kw):
                return Context()

        class Playwright:
            chromium = Chromium()

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        fake_pkg = types.ModuleType("playwright")
        fake_api = types.ModuleType("playwright.sync_api")
        fake_api.sync_playwright = Playwright
        with mock.patch.dict(sys.modules,
                             {"playwright": fake_pkg,
                              "playwright.sync_api": fake_api}):
            r = features.browser_task(
                {"url": "https://example.com", "action": "click",
                 "text": "Sen"})
            self.assertTrue(r["ok"], r)
            r = features.browser_task(
                {"url": "https://example.com", "action": "fill",
                 "fields": {"Name": "x"}, "submit_text": "Submit"})
            self.assertTrue(r["ok"], r)
        # Partial "Sen" exact match se "Send" ko nahi chhooyega.
        self.assertIn(("click", "Sen", True), recorded)
        self.assertIn(("fill", "Name", True, "x"), recorded)
        self.assertIn(("click", "Submit", True), recorded)


if __name__ == "__main__":
    unittest.main()
