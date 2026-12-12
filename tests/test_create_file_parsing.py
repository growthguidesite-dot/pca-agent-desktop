"""create_file parsing + jhoota dawa na honay ke tests (2026-12-13 ghalti).

Asal waqia: brain ne create_file ki detail sahi JSON mein nahi bheji,
step fail hua, hello.py bani nahi, phir bhi jawab mein dawa tha ke
script likh diya aur raw English error user ko dikha.
Run: python -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402


class CreateFileParsingTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.orig_ui = pc_agent.read_ui_list
        pc_agent.read_ui_list = lambda: {"ok": True, "items": []}
        self.addCleanup(setattr, pc_agent, "read_ui_list", self.orig_ui)

    def path(self, name="hello.py"):
        return os.path.join(self.tmp.name, "testing", name)

    def assert_file(self, result, path, content):
        self.assertTrue(result["ok"], result)
        self.assertTrue(result.get("verified"), result)
        with open(path, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), content)

    def test_sahi_json(self):
        p = self.path()
        result = pc_agent.do_step({"action": "create_file", "detail": json.dumps(
            {"path": p, "content": "print('Hello World')\n"})})
        self.assert_file(result, p, "print('Hello World')\n")

    def test_detail_dict_aur_alag_fields(self):
        p = self.path("a.py")
        result = pc_agent.do_step({"action": "create_file",
                                   "detail": {"path": p, "content": "x=1\n"}})
        self.assert_file(result, p, "x=1\n")
        p2 = self.path("b.py")
        result = pc_agent.do_step({"action": "create_file", "detail": "",
                                   "path": p2, "content": "y=2\n"})
        self.assert_file(result, p2, "y=2\n")

    def test_plain_text_pehli_line_path(self):
        p = self.path()
        result = pc_agent.do_step({"action": "create_file",
                                   "detail": p + "\nprint('Hello World')\n"})
        self.assert_file(result, p, "print('Hello World')\n")

    def test_label_wala_plain_text(self):
        p = self.path()
        result = pc_agent.do_step({"action": "create_file", "detail":
                                   "path: %s\ncontent:\nprint('hi')\n" % p})
        self.assert_file(result, p, "print('hi')\n")

    def test_adhoora_json(self):
        p = self.path()
        detail = '{"path": "%s", "content": "print(\'Hello World\')\\n"' % p
        result = pc_agent.do_step({"action": "create_file", "detail": detail})
        self.assert_file(result, p, "print('Hello World')\n")

    def test_windows_path_adhoora_json_backslash_kharab_na_ho(self):
        # CI run #26 (Windows): adhooray JSON mein single-backslash
        # Windows path tha; \testing ka \t tab ban gaya aur create_file
        # WinError 123 par fail hua. Linux par temp path forward-slash
        # hota hai is liye ye wahan pakda nahi gaya — is liye Windows
        # path yahan seedha likh kar har OS par test karo.
        win = (r"C:\Users\runneradmin\AppData\Local\Temp"
               r"\tmp123\testing\hello.py")
        detail = ('{"path": "%s", "content": '
                  '"print(\'Hello World\')\\n"' % win)
        spec = pc_agent.parse_file_spec(detail)
        self.assertEqual(spec["path"], win)
        self.assertNotIn("\t", spec["path"])
        self.assertNotIn("\r", spec["path"])
        self.assertEqual(spec["content"], "print('Hello World')\n")

    def test_windows_path_doubled_backslash_normalize(self):
        # JSON-escaped path adhooray JSON mein: doubled separator
        # single ho jaye, warna Windows invalid naam deta hai.
        detail = (r'{"path": "C:\\Users\\runneradmin\\testing\\hello.py", '
                  r'"content": "x\n"')
        spec = pc_agent.parse_file_spec(detail)
        self.assertEqual(
            spec["path"],
            r"C:\Users\runneradmin\testing\hello.py")
        # Sahi JSON aur alag fields mein bhi doubled path normalize ho.
        spec = pc_agent.parse_file_spec(
            "", {"path": r"C:\\Users\\testing\\a.py", "content": "x=1\n"})
        self.assertEqual(spec["path"], r"C:\Users\testing\a.py")
        # Forward slash wala drive path bhi backslash par aaye.
        spec = pc_agent.parse_file_spec(
            "", {"path": "C:/Users/testing/b.py", "content": "y=2\n"})
        self.assertEqual(spec["path"], r"C:\Users\testing\b.py")
        # POSIX path bilkul na chhedo.
        spec = pc_agent.parse_file_spec(
            "", {"path": "/tmp/testing/c.py", "content": "z=3\n"})
        self.assertEqual(spec["path"], "/tmp/testing/c.py")

    def test_hands_guard_doubled_backslash_aur_safety(self):
        self.assertEqual(
            hands._collapse_windows_separators(
                r"C:\\Users\\testing\\hello.py"),
            r"C:\Users\testing\hello.py")
        self.assertEqual(
            hands._collapse_windows_separators("C:/Users/testing/hello.py"),
            r"C:\Users\testing\hello.py")
        # Collapse safety kamzor na kare: doubled Windows folder bhi
        # blocked list mein phanse, UNC ab bhi reject ho.
        with self.assertRaises(ValueError):
            hands._guarded_path(r"C:\\Windows\\System32\\evil.py")
        with self.assertRaises(ValueError):
            hands._guarded_path(r"\\server\share\evil.py")

    def test_code_fence_aur_single_quote(self):
        p = self.path()
        detail = "```json\n%s\n```" % json.dumps(
            {"path": p, "content": "print(1)\n"})
        self.assert_file(pc_agent.do_step(
            {"action": "create_file", "detail": detail}), p, "print(1)\n")
        p2 = self.path("c.py")
        detail = "{'path': %r, 'content': 'print(2)\\n'}" % p2
        self.assert_file(pc_agent.do_step(
            {"action": "create_file", "detail": detail}), p2, "print(2)\n")

    def test_khaali_detail_roman_urdu_error(self):
        result = pc_agent.do_step({"action": "create_file", "detail": ""})
        self.assertFalse(result["ok"])
        self.assertIn("nahi ban saki", result["error"])
        self.assertNotIn("Expecting value", result["error"])
        self.assertNotIn("needs JSON", result["error"])

    def test_mojooda_file_wohi_content_ok_alag_content_fail(self):
        p = self.path()
        os.makedirs(os.path.dirname(p))
        with open(p, "w", encoding="utf-8") as fh:
            fh.write("print('Hello World')\n")
        result = pc_agent.do_step({"action": "create_file", "detail": json.dumps(
            {"path": p, "content": "print('Hello World')\n"})})
        self.assertTrue(result["ok"], result)
        result = pc_agent.do_step({"action": "create_file", "detail": json.dumps(
            {"path": p, "content": "print('alag')\n"})})
        self.assertFalse(result["ok"])
        self.assertIn("pehle se mojood", result["error"])
        with open(p, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), "print('Hello World')\n")


class FailureAnswerTest(unittest.TestCase):
    def test_fail_par_plan_wala_dawa_nahi(self):
        done = [{"action": "open_vscode_folder",
                 "detail": '{"name":"testing","where":"Documents"}'}]
        failures = [{"step": {"action": "create_file",
                              "detail": "Documents/testing/hello.py"},
                     "reason": "yaar hello.py nahi ban saki, file ka path "
                               "ya content sahi nahi aaya tha."}]
        answer = bridge._failure_answer(done, failures)
        self.assertIn("VS Code mein folder kholna ho gaya", answer)
        self.assertIn("file banana (hello.py) nahi ho saka", answer)
        self.assertIn("Jo nahi hua, usay ho gaya nahi keh raha", answer)
        self.assertNotIn("likh diya", answer)
        self.assertNotIn("One step could not finish", answer)
        self.assertNotIn("Expecting value", answer)

    def test_raw_english_error_roman_urdu_ban_jata_hai(self):
        reason = bridge._friendly_reason(
            "create_file needs JSON path+content: Expecting value: "
            "line 1 column 1 (char 0)")
        self.assertNotIn("Expecting", reason)
        self.assertIn("nahi ho saka", reason)


if __name__ == "__main__":
    unittest.main()
