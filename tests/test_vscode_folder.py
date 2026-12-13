"""open_vscode_folder: 'VS open karke folder ka naam testing rakho' must
not depend on clicking a 'New Folder' screen item (that failed live:
"No screen item named 'New Folder'"). Folder is created directly in an
allowed base and VS Code is launched with that folder path."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import hands  # noqa: E402
import pc_agent  # noqa: E402


class VscodeFolderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = self.tmp.name
        for base in ("Desktop", "Documents", "Downloads"):
            os.makedirs(os.path.join(self.home, base))
        self.launched = []

    def tearDown(self):
        self.tmp.cleanup()

    def run_action(self, spec, exe=r"C:\Fake\Code.exe"):
        return hands.open_vscode_folder(
            spec, _popen=lambda args, **kw: self.launched.append(args),
            _home=self.home, _exe=exe)

    def test_testing_folder_created_and_opened_in_vscode(self):
        result = self.run_action(
            json.dumps({"name": "testing", "where": "Documents"}))
        folder = os.path.join(self.home, "Documents", "testing")
        self.assertTrue(result["ok"], result)
        self.assertTrue(os.path.isdir(folder))
        self.assertTrue(result["created"])
        # Launch command: VS Code exe + the folder path, no screen click.
        self.assertEqual(self.launched,
                         [[r"C:\Fake\Code.exe", "--reuse-window", folder]])

    def test_plain_name_defaults_to_documents(self):
        result = self.run_action("testing")
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["where"], "Documents")

    def test_existing_folder_opens_without_recreating(self):
        self.run_action("testing")
        result = self.run_action("testing")
        self.assertTrue(result["ok"], result)
        self.assertFalse(result["created"])

    def test_traversal_and_bad_names_blocked(self):
        for bad in ("../evil", "..\\evil", "a/b", "a\\b", "..", ".",
                    "C:\\Windows", "name?", "CON", "trail.", ""):
            with self.assertRaises(ValueError, msg=bad):
                self.run_action(bad)
        self.assertEqual(self.launched, [])

    def test_where_allowlist_only(self):
        with self.assertRaises(ValueError):
            self.run_action(json.dumps({"name": "x", "where": "C:\\Windows"}))

    def test_file_with_same_name_reports_honestly(self):
        Path(self.home, "Documents", "testing").write_text("x")
        result = self.run_action("testing")
        self.assertFalse(result["ok"])
        self.assertIn("file pehle se", result["error"])
        self.assertEqual(self.launched, [])

    def test_vscode_missing_folder_still_created_no_fake_success(self):
        result = hands.open_vscode_folder(
            "testing", _popen=lambda args, **kw: self.launched.append(args),
            _home=self.home, _exe="")
        # _exe="" falls back to real lookup; on this machine code may or
        # may not exist, so only assert honesty either way.
        self.assertTrue(os.path.isdir(
            os.path.join(self.home, "Documents", "testing")))
        if not result["ok"]:
            self.assertIn("VS Code is PC par nahi mila", result["error"])

    def test_action_allowlisted_no_approval(self):
        self.assertIn("open_vscode_folder", pc_agent.ALLOWED_ACTIONS)
        self.assertNotIn("open_vscode_folder", pc_agent.APPROVAL_ACTIONS)


if __name__ == "__main__":
    unittest.main()


class RunningAppsTests(unittest.TestCase):
    """Khuli app reuse: doosra VS/Chrome kabhi na khule."""

    WINDOWS = [
        {"title": "testing - Visual Studio Code", "process": "Code.exe",
         "process_id": 11, "handle": 101},
        {"title": "YouTube - Google Chrome", "process": "chrome.exe",
         "process_id": 12, "handle": 102},
    ]

    def test_list_running_apps(self):
        result = hands.list_running_apps(_windows=self.WINDOWS)
        self.assertTrue(result["ok"])
        self.assertEqual(result["count"], 2)
        self.assertEqual(result["apps"][0]["process"], "Code.exe")

    def test_open_app_reuses_open_vscode_no_second_copy(self):
        focused, launched = [], []
        result = hands.open_app(
            "VS Code", _windows=self.WINDOWS,
            _focus=focused.append, _popen=lambda a, **kw: launched.append(a))
        self.assertTrue(result["ok"], result)
        self.assertTrue(result["reused"])
        self.assertEqual(focused, [101])
        self.assertEqual(launched, [])  # doosra VS nahi khula

    def test_open_app_launches_when_not_running(self):
        launched = []
        result = hands.open_app(
            "Chrome", _windows=[self.WINDOWS[0]],
            _focus=lambda h: None, _popen=lambda a, **kw: launched.append(a))
        self.assertTrue(result["ok"], result)
        self.assertFalse(result["reused"])
        self.assertEqual(len(launched), 1)

    def test_new_window_only_when_explicit(self):
        focused, launched = [], []
        result = hands.open_app(
            "Chrome", new_window=True, _windows=self.WINDOWS,
            _focus=focused.append, _popen=lambda a, **kw: launched.append(a))
        self.assertFalse(result["reused"])
        self.assertEqual(focused, [])
        self.assertEqual(len(launched), 1)

    def test_focus_app_missing_is_honest(self):
        result = hands.focus_app("Notepad", _windows=self.WINDOWS,
                                 _focus=lambda h: None)
        self.assertFalse(result["ok"])
        self.assertIn("khuli hui nahi mili", result["error"])

    def test_focus_by_title(self):
        focused = []
        result = hands.focus_app("YouTube", _windows=self.WINDOWS,
                                 _focus=focused.append)
        self.assertTrue(result["ok"], result)
        self.assertEqual(focused, [102])

    def test_actions_allowlisted_no_approval(self):
        for action in ("list_running_apps", "focus_app"):
            self.assertIn(action, pc_agent.ALLOWED_ACTIONS)
            self.assertNotIn(action, pc_agent.APPROVAL_ACTIONS)
