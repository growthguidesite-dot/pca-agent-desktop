"""Awareness/continuity, moods proxy, conversation sync — backend tests.

Run: python -m unittest discover -s tests
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-appdata-"))
# bridge import se pehle wohi token jo test_bridge use karta hai,
# warna health auth test import-order par fail hota hai
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import features  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402


class LastTaskTest(unittest.TestCase):
    def test_last_task_persists_and_reloads(self):
        with tempfile.TemporaryDirectory() as tmp:
            orig_dir, orig_last = features.STATE_DIR, features.LAST_TASK
            features.STATE_DIR = Path(tmp)
            features.LAST_TASK = Path(tmp) / "last_task.json"
            try:
                self.assertIsNone(features.load_last_task())
                features.save_last_task("hello.py banao", "failed",
                                        "File nahi bani thi")
                loaded = features.load_last_task()
                self.assertEqual(loaded["command"], "hello.py banao")
                self.assertEqual(loaded["outcome"], "failed")
                self.assertIn("nahi bani", loaded["answer"])
            finally:
                features.STATE_DIR, features.LAST_TASK = orig_dir, orig_last


class AwarenessStateTest(unittest.TestCase):
    def test_state_has_running_apps_checkpoint_last_task(self):
        orig_apps = hands.list_running_apps
        orig_cp, orig_last = features.load_checkpoint, features.load_last_task
        hands.list_running_apps = lambda: {"ok": True, "apps": [
            {"title": "testing - Visual Studio Code", "process": "Code.exe"}]}
        features.load_checkpoint = lambda: {
            "command": "VS mein testing folder banao", "done_count": 1}
        features.load_last_task = lambda: {
            "command": "hello.py banao", "outcome": "failed",
            "answer": "File nahi bani thi"}
        try:
            state = bridge._awareness_state()
        finally:
            hands.list_running_apps = orig_apps
            features.load_checkpoint = orig_cp
            features.load_last_task = orig_last
        self.assertEqual(state["running_apps"][0]["process"], "Code.exe")
        self.assertIn("testing", state["current_folder"])
        self.assertEqual(state["checkpoint"]["done_count"], 1)
        self.assertEqual(state["last_task"]["outcome"], "failed")

    def test_state_survives_failures(self):
        orig_apps = hands.list_running_apps
        hands.list_running_apps = lambda: (_ for _ in ()).throw(
            RuntimeError("no windows"))
        try:
            state = bridge._awareness_state()  # kabhi crash nahi
        finally:
            hands.list_running_apps = orig_apps
        self.assertNotIn("running_apps", state)


class RunJobAwarenessTest(unittest.TestCase):
    def test_command_carries_state_and_report_has_truthful_reply(self):
        calls = []

        def fake_req(method, path, body=None):
            calls.append((method, path, body))
            if path == "/command":
                return {"ok": True, "task_id": "task-x", "plan": {
                    "steps": [{"action": "create_file", "detail": "{}"}],
                    "reply": "hello.py likh diya yaar."}}
            return {"ok": True}

        orig_req, orig_step = pc_agent._req, pc_agent.do_step
        orig_state = bridge._awareness_state
        pc_agent._req = fake_req
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": False, "error": "file nahi bani"}
        bridge._awareness_state = lambda: {
            "running_apps": [{"title": "VS Code", "process": "Code.exe"}],
            "last_task": {"command": "folder banao", "outcome": "done"}}
        try:
            job = bridge._new_job("hello.py banao", source="remote-phone",
                                  queue_id=42)
            bridge._run_job(job)
        finally:
            pc_agent._req, pc_agent.do_step = orig_req, orig_step
            bridge._awareness_state = orig_state
        command_body = [c[2] for c in calls if c[1] == "/command"][0]
        self.assertEqual(command_body["queue_id"], 42)
        self.assertEqual(
            command_body["state"]["running_apps"][0]["process"], "Code.exe")
        self.assertEqual(command_body["state"]["last_task"]["outcome"],
                         "done")
        report = [c[2] for c in calls if c[1] == "/report"][0]
        self.assertEqual(report["source"], "remote-phone")
        self.assertEqual(report["outcome"], "failed")
        # Plan ka jhoota dawa report/conversation mein nahi jata
        self.assertNotIn("likh diya", report["reply"])
        self.assertEqual(job["status"], "failed")


class DesktopUiWiringTest(unittest.TestCase):
    def _read(self, rel):
        root = os.path.join(os.path.dirname(__file__), "..")
        with open(os.path.join(root, rel), encoding="utf-8") as fh:
            return fh.read()

    def test_mood_select_and_sync_history_in_desktop_ui(self):
        html = self._read("src/index.html")
        for mood in ("normal", "mazak", "shararat", "gussa", "serious"):
            self.assertIn('value="%s"' % mood, html)
        self.assertIn('id="moodSelect"', html)
        self.assertIn('id="syncHistory"', html)
        js = self._read("src/bridge.js")
        self.assertIn("/api/mood", js)
        self.assertIn("/api/conversation", js)
        self.assertIn("syncConversation", js)

    def test_desktop_call_mood_and_transcript(self):
        js = self._read("src/live-call.js")
        self.assertIn("moodInstruction", js)
        self.assertIn("flushTranscript", js)
        self.assertIn("/api/conversation", js)
        self.assertIn('"call"', js)


if __name__ == "__main__":
    unittest.main()
