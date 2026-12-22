"""Phase 0/1 integration glue — behavior regression tests.

Do interface khaaiyan band hui hain:
1. Phone approval: backend har awaiting_approval queue/update mein
   approval_question (asal sensitive step, secret-redacted) bhejta
   hai, warna Worker phone Approve fail-closed 409 kar deta tha.
2. Canonical idempotency: desktop idempotency_key (pc-chat:<uuid>,
   call-tool:<fc.id>) se history refs "<key>:user"/"<key>:agent"
   bante hain, wohi key dobara submit ho to kaam dobara nahi
   chalta, naya key ke saath wohi baat legit repeat hai.

Run: python -m unittest discover -s tests
"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-appdata-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import features  # noqa: E402
import pc_agent  # noqa: E402


class FakeWorker:
    """Worker ka nakli roop: conversation ref-dedupe ke saath."""

    def __init__(self):
        self.calls = []
        self.rows = []
        self.queue_approval = None

    def _save(self, role, source, kind, text, ref):
        for row in self.rows:
            if ref and row["ref"] == ref:
                return row["id"]
        row = {"id": len(self.rows) + 1, "role": role, "source": source,
               "kind": kind, "text": text, "ref": ref,
               "canonical_id": ref}
        self.rows.append(row)
        return row["id"]

    def req(self, method, path, body=None, timeout=60):
        self.calls.append((method, path, body))
        if method == "POST" and path == "/conversation":
            row_id = self._save(body.get("role"), body.get("source"),
                                body.get("kind"), body.get("text"),
                                body.get("canonical_id") or body.get("ref"))
            return {"ok": True, "id": row_id, "saved": True}
        if method == "POST" and path == "/command":
            # Worker bhi user line wohi canonical ref se save karta hai.
            if not body.get("queue_id"):
                self._save("user", "pc", body.get("kind") or "chat",
                           body.get("command"), body.get("history_ref"))
            return {"ok": True, "task_id": "task-glue-1",
                    "plan": {"steps": [],
                             "reply": "Theek hai yaar, sun raha hoon."},
                    "quota": None, "timings": {}}
        if method == "POST" and path == "/report":
            self._save("agent", "pc", body.get("kind") or "chat",
                       body.get("reply"), body.get("agent_history_ref"))
            return {"ok": True, "saved": "report+episode"}
        if method == "POST" and path == "/queue/update":
            return {"ok": True, "updated": body.get("queue_id"),
                    "status": body.get("status")}
        if method == "GET" and path == "/queue":
            if self.queue_approval is None:
                return {"ok": True, "queue": []}
            return {"ok": True, "queue": [
                {"id": 77, "approval": self.queue_approval}]}
        raise AssertionError("unexpected %s %s" % (method, path))

    def bodies(self, path):
        return [b for _, p, b in self.calls if p == path]


class GlueTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.orig = (features.STATE_DIR, features.HISTORY,
                     features.CHECKPOINT, features.LAST_TASK,
                     features.SHORTCUTS)
        features.STATE_DIR = Path(self.tmp.name)
        features.HISTORY = Path(self.tmp.name) / "history.json"
        features.CHECKPOINT = Path(self.tmp.name) / "checkpoint.json"
        features.LAST_TASK = Path(self.tmp.name) / "last_task.json"
        features.SHORTCUTS = Path(self.tmp.name) / "shortcuts.json"
        self.worker = FakeWorker()
        patcher = mock.patch.object(bridge.pc_agent, "_req",
                                    side_effect=self.worker.req)
        patcher.start()
        self.addCleanup(patcher.stop)
        self._jobs = dict(bridge._jobs)
        self._registry = dict(bridge._jobs_by_idempotency)
        bridge._jobs_by_idempotency.clear()
        bridge._rate_hits["command"].clear()

    def tearDown(self):
        bridge._jobs.clear()
        bridge._jobs.update(self._jobs)
        bridge._jobs_by_idempotency.clear()
        bridge._jobs_by_idempotency.update(self._registry)
        (features.STATE_DIR, features.HISTORY, features.CHECKPOINT,
         features.LAST_TASK, features.SHORTCUTS) = self.orig
        self.tmp.cleanup()


class PhoneApprovalGlueTests(GlueTestCase):
    def _ask_in_thread(self, job, question):
        ask = bridge._make_approval_callback(job)
        result = []
        thread = threading.Thread(
            target=lambda: result.append(ask(question)), daemon=True)
        thread.start()
        deadline = time.time() + 5
        while time.time() < deadline:
            updates = [b for b in self.worker.bodies("/queue/update")
                       if b.get("status") == "awaiting_approval"]
            if updates:
                return thread, result, updates[-1]
            time.sleep(0.02)
        self.fail("awaiting_approval queue/update gaya hi nahi")

    def test_shell_command_question_reaches_phone_redacted(self):
        job = bridge._new_job("purani files saaf karo",
                              source="remote-phone", queue_id=77)
        thread, result, update = self._ask_in_thread(
            job, "run_code: ye command chalani hai: del /q C:\\data\\*.tmp "
                 "--password hunter2 Authorization: Bearer abcdefgh12345678")
        question = update.get("approval_question") or ""
        self.assertIn("del /q", question, "asal shell command phone par")
        self.assertNotIn("hunter2", question, "password chhupa")
        self.assertNotIn("abcdefgh12345678", question, "bearer chhupa")
        # Phone se approve aaye to wohi round aage badhta hai.
        self.worker.queue_approval = "approved"
        thread.join(timeout=5)
        self.assertEqual(result, [True])

    def test_every_approval_round_sends_question(self):
        job = bridge._new_job("setup chalao", source="remote-phone",
                              queue_id=77)
        for text in ("create_file: chalane wali file likhni hai: "
                     "C:\\Users\\owner\\run.bat",
                     "screen par 'Send' dabana hai, ye hassas kaam hai",
                     ""):
            thread, result, update = self._ask_in_thread(job, text)
            self.assertTrue((update.get("approval_question") or "").strip(),
                            "har round mein approval_question lazmi: %r"
                            % text)
            job["_approval_value"] = False
            job["_approval_event"].set()
            thread.join(timeout=5)
            self.assertEqual(result, [False])
        questions = [b["approval_question"]
                     for b in self.worker.bodies("/queue/update")
                     if b.get("status") == "awaiting_approval"]
        self.assertIn("run.bat", questions[0],
                      "executable file naam phone tak")
        self.assertIn("Send", questions[1])
        self.assertIn("setup chalao", questions[2],
                      "khaali sawal par asal command fallback")

    def test_redaction_keeps_command_hides_secrets(self):
        out = bridge._redact_approval_question(
            "curl https://user:pass123@example.com/x "
            "api_key=sk-abcdefghijklmnop token: ghp_abcdefghijklmnop")
        self.assertIn("curl", out)
        self.assertIn("example.com", out)
        for secret in ("pass123", "sk-abcdefghijklmnop",
                       "ghp_abcdefghijklmnop"):
            self.assertNotIn(secret, out)


class ApprovalQuestionShapeTests(unittest.TestCase):
    def _question(self, step):
        seen = []
        result = pc_agent.do_step(
            step, approval_callback=lambda q: seen.append(q) or False)
        self.assertFalse(result["ok"])
        self.assertTrue(seen, "approval manga gaya")
        return seen[0]

    def test_run_code_question_has_actual_command(self):
        q = self._question({"action": "run_code",
                            "detail": "del /q C:\\data\\purana.txt"})
        self.assertIn("del /q", q)

    def test_executable_write_question_names_file_not_content(self):
        q = self._question({
            "action": "create_file",
            "detail": json.dumps({
                "path": "C:\\Users\\owner\\Desktop\\run.bat",
                "content": "echo hi\n" + "x" * 5000})})
        self.assertIn("run.bat", q)
        self.assertNotIn("xxxx", q, "file content sawal mein nahi")

    def test_code_project_question_names_executables(self):
        files = {"f%d.bat" % i: "echo hi\n" for i in range(12)}
        files["main.py"] = "x = 1\n"
        with tempfile.TemporaryDirectory() as tmp:
            q = self._question({
                "action": "code_project",
                "detail": json.dumps({"path": os.path.join(tmp, "p"),
                                      "files": files})})
        self.assertIn("f0.bat", q)
        self.assertIn("mazeed", q, "baqi filein chhupi nahi")


class CanonicalIdempotencyTests(GlueTestCase):
    def test_refs_derive_from_key_everywhere(self):
        key = "pc-chat:11111111-2222-3333-4444-555555555555"
        job, created = bridge._submit_job("Chrome kholo", source="laptop",
                                          idempotency_key=key)
        self.assertTrue(created)
        bridge._run_job(job)
        self.assertEqual(job["status"], "done")
        command_body = self.worker.bodies("/command")[0]
        self.assertEqual(command_body["idempotency_key"], key)
        self.assertEqual(command_body["history_ref"], key + ":user")
        self.assertEqual(command_body["agent_history_ref"], key + ":agent")
        report_body = self.worker.bodies("/report")[0]
        self.assertEqual(report_body["agent_history_ref"], key + ":agent")
        self.assertEqual(report_body["idempotency_key"], key)
        # Backend push + Worker command/report save: wohi canonical
        # ref, is liye conversation mein sirf do rows, duplicate nahi.
        self.assertEqual([r["ref"] for r in self.worker.rows],
                         [key + ":user", key + ":agent"])
        self.assertEqual([r["canonical_id"] for r in self.worker.rows],
                         [key + ":user", key + ":agent"])
        local = features.load_history()
        self.assertEqual([e["ref"] for e in local],
                         [key + ":user", key + ":agent"])
        self.assertEqual([e["canonical_id"] for e in local],
                         [key + ":user", key + ":agent"])

    def test_duplicate_submit_same_key_runs_once(self):
        key = "call-tool:fc-abc-123"
        job, created = bridge._submit_job("Chrome kholo", source="call",
                                          idempotency_key=key)
        self.assertTrue(created)
        self.assertEqual(job["kind"], "call")
        bridge._run_job(job)
        again, created_again = bridge._submit_job(
            "Chrome kholo", source="call", idempotency_key=key)
        self.assertFalse(created_again, "wohi key dobara submit ruka")
        self.assertIs(again, job, "wohi purana job wapas")
        self.assertEqual(len(self.worker.bodies("/command")), 1,
                         "kaam dobara nahi chala")

    def test_legit_repeat_new_key_not_suppressed(self):
        for key in ("pc-chat:pehla", "pc-chat:doosra"):
            job, created = bridge._submit_job(
                "Chrome kholo", source="laptop", idempotency_key=key)
            self.assertTrue(created, key)
            bridge._run_job(job)
            self.assertEqual(job["status"], "done")
        self.assertEqual(len(self.worker.bodies("/command")), 2)
        texts = [r["text"] for r in self.worker.rows
                 if r["role"] == "user"]
        self.assertEqual(texts, ["Chrome kholo", "Chrome kholo"],
                         "wohi baat naye key se dobara save hui")
        local_users = [e for e in features.load_history()
                       if e["role"] == "user"]
        self.assertEqual(len(local_users), 2)

    def test_cross_source_copy_merges_without_duplicate(self):
        features.append_history("user", "Chrome kholo", source="pc",
                                kind="chat", ref="pc-chat:k1:user",
                                canonical_id="pc-chat:k1:user")
        added = features.merge_history([{
            "id": 9, "role": "user", "source": "phone", "kind": "call",
            "text": "Chrome kholo", "ref": "pc-chat:k1:user",
            "canonical_id": "pc-chat:k1:user",
            "created_at": "2999-01-01T00:00:00Z"}])
        self.assertEqual(added, 0, "cross-source copy duplicate nahi")
        self.assertEqual(len(features.load_history()), 1)
        self.assertTrue(features.load_history()[0]["synced"],
                        "server copy se synced nishan lag gaya")


class CommandEndpointIdempotencyTests(GlueTestCase):
    def test_http_duplicate_submit_same_job_once(self):
        runs = []

        def fake_run(job):
            runs.append(job["id"])
            job["status"] = "done"
            job["answer"] = "Ho gaya yaar."

        server = bridge.make_server(0)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever,
                                  daemon=True)
        thread.start()

        def post(body):
            request = urllib.request.Request(
                "http://127.0.0.1:%d/api/command" % port, method="POST",
                headers={"Content-Type": "application/json",
                         "X-PC-Agent-Bridge": "1",
                         "X-PC-Agent-Token": "test-bridge-token"},
                data=json.dumps(body).encode())
            with urllib.request.urlopen(request, timeout=5) as resp:
                return json.loads(resp.read() or b"{}")

        try:
            with mock.patch.object(bridge, "_run_job", fake_run):
                first = post({"command": "Chrome kholo", "source": "pc",
                              "idempotency_key": "pc-chat:http-1"})
                second = post({"command": "Chrome kholo", "source": "pc",
                               "idempotency_key": "pc-chat:http-1"})
                third = post({"command": "Chrome kholo", "source": "pc",
                              "idempotency_key": "pc-chat:http-2"})
                time.sleep(0.3)
        finally:
            server.shutdown()
            server.server_close()
        self.assertFalse(first["duplicate"])
        self.assertTrue(second["duplicate"])
        self.assertEqual(second["job"]["id"], first["job"]["id"])
        self.assertFalse(third["duplicate"], "naya key legit repeat")
        self.assertNotEqual(third["job"]["id"], first["job"]["id"])
        self.assertEqual(len(runs), 2, "duplicate submit kaam dobara nahi")


if __name__ == "__main__":
    unittest.main()
