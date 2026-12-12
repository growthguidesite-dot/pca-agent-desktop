"""History database tests (user hidayat 2026-12-13).

History desktop disk par nahi, DATABASE mein hai taake agent parh kar
seekh sakay. Local file sirf offline cache/outbox hai: server band ho
to entry reh jati hai, server miltay hi database mein chali jati hai,
ref dedupe se duplicate nahi banta. Clear database + cache dono.

Run: python -m unittest discover -s tests
"""
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-appdata-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import features  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


class FakeWorker:
    """Worker conversation DB ka nakli roop, ref dedupe ke saath."""

    def __init__(self):
        self.rows = []
        self.online = True
        self.calls = []

    def req(self, method, path, body=None, timeout=60):
        self.calls.append((method, path, body))
        if not self.online:
            raise RuntimeError("server band hai")
        if method == "POST" and path == "/conversation":
            for row in self.rows:
                if body.get("ref") and row["ref"] == body["ref"]:
                    return {"ok": True, "id": row["id"], "saved": True}
            row = dict(body, id=len(self.rows) + 1)
            self.rows.append(row)
            return {"ok": True, "id": row["id"], "saved": True}
        if method == "DELETE" and path == "/conversation":
            deleted = len(self.rows)
            self.rows = []
            return {"ok": True, "deleted": deleted, "db_cleared": True}
        if method == "GET" and path.startswith("/conversation"):
            return {"ok": True, "messages": list(self.rows)}
        raise AssertionError("unexpected %s %s" % (method, path))


class HistoryDatabaseTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.orig = (features.STATE_DIR, features.HISTORY)
        features.STATE_DIR = Path(self.tmp.name)
        features.HISTORY = Path(self.tmp.name) / "history.json"
        self.worker = FakeWorker()
        patcher = mock.patch.object(bridge.pc_agent, "_req",
                                    side_effect=self.worker.req)
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        features.STATE_DIR, features.HISTORY = self.orig
        self.tmp.cleanup()

    def test_record_goes_to_database(self):
        bridge._record_history("user", "VS mein testing folder banao",
                               ref="job:1:user")
        bridge._record_history("agent", "Folder bana diya yaar",
                               ref="job:1:agent")
        self.assertEqual([r["text"] for r in self.worker.rows],
                         ["VS mein testing folder banao",
                          "Folder bana diya yaar"],
                         "guftagu database mein gayi")
        self.assertEqual(features.pending_history(), [],
                         "sab synced, outbox khaali")
        self.assertTrue(all(e["synced"]
                            for e in features.load_history()))

    def test_offline_outbox_flushes_without_duplicate(self):
        self.worker.online = False
        bridge._record_history("user", "offline wali baat", ref="job:2:user")
        bridge._record_history("agent", "offline jawab", ref="job:2:agent")
        self.assertEqual(len(features.pending_history()), 2,
                         "server band: entries outbox mein")
        self.assertEqual(self.worker.rows, [])
        # Server wapas: flush database mein, duplicate baghair
        self.worker.online = True
        self.assertEqual(bridge._flush_history_outbox(), 2)
        self.assertEqual(len(self.worker.rows), 2)
        self.assertEqual(features.pending_history(), [])
        self.assertEqual(bridge._flush_history_outbox(), 0)
        self.assertEqual(len(self.worker.rows), 2, "dobara flush duplicate nahi")
        # Wohi ref phir record ho to bhi DB duplicate nahi
        bridge._record_history("user", "offline wali baat", ref="job:2:user")
        self.assertEqual(len(self.worker.rows), 2)

    def test_secret_never_reaches_database(self):
        bridge._record_history("user", "mera password hunter2 hai",
                               ref="job:3:user")
        self.assertEqual(self.worker.rows, [])
        self.assertEqual(features.load_history(), [])

    def test_clear_database_and_cache(self):
        bridge._record_history("user", "pehli baat", ref="job:4:user")
        server = bridge.make_server(0)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            request = urllib.request.Request(
                "http://127.0.0.1:%d/api/history" % port, method="DELETE",
                headers={"X-PC-Agent-Bridge": "1",
                         "X-PC-Agent-Token": "test-bridge-token"})
            with urllib.request.urlopen(request, timeout=5) as resp:
                body = json.loads(resp.read() or b"{}")
        finally:
            server.shutdown()
            server.server_close()
        self.assertTrue(body["ok"])
        self.assertTrue(body["db_cleared"], "database saaf hua")
        self.assertTrue(body["local_cleared"], "local cache bhi saaf")
        self.assertEqual(self.worker.rows, [])
        self.assertEqual(features.load_history(), [])

    def test_clear_offline_pending_then_database_clears(self):
        bridge._record_history("user", "purani baat", ref="job:5:user")
        self.assertEqual(len(self.worker.rows), 1)
        # Offline clear: cache saaf, DB clear pending tombstone
        self.worker.online = False
        features.clear_history()
        features.set_history_clear_pending(True)
        # Purani DB copy merge se wapas nahi aati
        added = features.merge_history([{
            "id": 1, "role": "user", "source": "pc", "kind": "chat",
            "text": "purani baat", "ref": "job:5:user",
            "created_at": "2020-01-01T00:00:00Z"}])
        self.assertEqual(added, 0)
        self.assertEqual(features.load_history(), [])
        # Server miltay hi pehle DB saaf, phir outbox
        self.worker.online = True
        bridge._flush_history_outbox()
        self.assertEqual(self.worker.rows, [], "database bhi saaf ho gaya")
        self.assertFalse(features.history_clear_pending())

    def test_job_history_refs_unique_and_passed_to_worker(self):
        job = bridge._new_job("hello.py banao", source="laptop")
        job["_stop_event"].set()
        bridge._run_job(job)
        refs = [r["ref"] for r in self.worker.rows]
        self.assertEqual(len(refs), 2)
        self.assertTrue(refs[0].endswith(":user"))
        self.assertTrue(refs[1].endswith(":agent"))
        self.assertIn(job["uid"], refs[0],
                      "ref har job ka unique, app restart par takraye nahi")
        # UI database wali history batati hai
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        self.assertIn("database mein save hoti hai", html)
        self.assertIn("database se clear kar dun", js)
        self.assertIn("pending_sync", js)


if __name__ == "__main__":
    unittest.main()
