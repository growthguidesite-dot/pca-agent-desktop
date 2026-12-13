"""Desktop chat history persistence tests.

Masla (2026-12-13): desktop guftagu save nahi hoti thi, app band karke
kholo to gayab. Ab backend state file mein persist hoti hai.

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

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-appdata-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import features  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


class HistoryFileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.orig = (features.STATE_DIR, features.HISTORY)
        features.STATE_DIR = Path(self.tmp.name)
        features.HISTORY = Path(self.tmp.name) / "history.json"

    def tearDown(self):
        features.STATE_DIR, features.HISTORY = self.orig
        self.tmp.cleanup()

    def test_history_persists_across_reload(self):
        self.assertEqual(features.load_history(), [])
        features.append_history("user", "VS mein testing folder banao",
                                ref="job:1:user")
        features.append_history("agent", "Ho gaya yaar, folder bana diya",
                                ref="job:1:agent")
        # App dobara khulna = file se fresh parhna, memory se nahi
        raw = json.loads(features.HISTORY.read_text(encoding="utf-8"))
        self.assertEqual(len(raw["entries"]), 2)
        loaded = features.load_history()
        self.assertEqual([e["role"] for e in loaded], ["user", "agent"])
        self.assertIn("testing folder", loaded[0]["text"])
        self.assertTrue(all(e["ts"] > 0 for e in loaded), "waqt save hai")
        self.assertEqual(loaded[0]["source"], "pc")
        self.assertEqual(loaded[0]["kind"], "chat")

    def test_phone_and_call_entries(self):
        features.append_history("user", "kaisa hai yaar", source="phone",
                                kind="call")
        entry = features.load_history()[0]
        self.assertEqual((entry["source"], entry["kind"]), ("phone", "call"))

    def test_secret_never_saved(self):
        for text in ("mera password hunter2 hai",
                     "OTP 123456 aaya hai",
                     "card 4111 1111 1111 1111 hai",
                     "token sk-abcdefghij hai"):
            self.assertIsNone(features.append_history("user", text), text)
        self.assertEqual(features.load_history(), [])
        self.assertFalse(features.HISTORY.exists())

    def test_limit_500_and_clear(self):
        for i in range(520):
            features.append_history("user", "message number %d" % i,
                                    ts=1000 + i)
        loaded = features.load_history()
        self.assertEqual(len(loaded), 500)
        self.assertIn("message number 519", loaded[-1]["text"])
        self.assertIn("message number 20", loaded[0]["text"])
        features.clear_history()
        self.assertEqual(features.load_history(), [])
        self.assertFalse(features.HISTORY.exists())

    def test_dedupe_ref_and_server_merge(self):
        features.append_history("user", "Chrome kholo", ref="job:7:user",
                                ts=2000)
        # Wohi ref dobara: duplicate nahi
        self.assertIsNone(features.append_history(
            "user", "Chrome kholo", ref="job:7:user", ts=2001))
        # Server sync copy: wohi canonical ref (backend/Worker ab
        # ek hi ref istemal karte hain) merge par duplicate nahi
        # banta, chahe source/kind alag hon (cross-source copy).
        added = features.merge_history([
            {"id": 5, "role": "user", "source": "phone", "kind": "call",
             "text": "Chrome kholo", "ref": "job:7:user",
             "canonical_id": "job:7:user",
             "created_at": "1970-01-01T00:33:25Z"},
            {"id": 6, "role": "agent", "source": "pc", "kind": "chat",
             "text": "Chrome khol diya yaar", "ref": "job:7:agent",
             "canonical_id": "job:7:agent",
             "created_at": "1970-01-01T00:33:30Z"},
            {"id": 7, "role": "user", "source": "phone", "kind": "call",
             "text": "mera password hunter2 hai", "ref": None,
             "created_at": "1970-01-01T00:33:40Z"},
        ])
        self.assertEqual(added, 1, "sirf agent jawab naya, baaki dedupe/secret")
        texts = [e["text"] for e in features.load_history()]
        self.assertEqual(texts, ["Chrome kholo", "Chrome khol diya yaar"])
        # Legit repeat: wohi baat nayi pehchan ke saath foran dobara
        # kahi jaye to woh nayi entry hai, text se kabhi nahi dabti.
        self.assertIsNotNone(features.append_history(
            "user", "Chrome kholo", ref="pc-chat:naya-key:user",
            ts=2001))

    def test_corrupt_file_is_empty_not_crash(self):
        features.HISTORY.write_text("{aadhi file", encoding="utf-8")
        self.assertEqual(features.load_history(), [])
        features.append_history("user", "nayi baat")
        self.assertEqual(len(features.load_history()), 1)


class HistoryBridgeTest(unittest.TestCase):
    """Endpoints + job recording + UI wiring."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.orig = (features.STATE_DIR, features.HISTORY)
        features.STATE_DIR = Path(cls.tmp.name)
        features.HISTORY = Path(cls.tmp.name) / "history.json"
        cls.server = bridge.make_server(0)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(
            target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        features.STATE_DIR, features.HISTORY = cls.orig
        cls.tmp.cleanup()

    def req(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(
            "http://127.0.0.1:%d%s" % (self.port, path), method=method,
            headers={"Content-Type": "application/json",
                     "X-PC-Agent-Bridge": "1",
                     "X-PC-Agent-Token": "test-bridge-token"}, data=data)
        with urllib.request.urlopen(request, timeout=5) as resp:
            return json.loads(resp.read() or b"{}")

    def test_history_endpoint_and_clear(self):
        features.clear_history()
        features.append_history("user", "pehli baat", ref="t:user")
        body = self.req("GET", "/api/history")
        self.assertTrue(body["ok"])
        self.assertEqual(body["messages"][0]["text"], "pehli baat")
        self.assertTrue(self.req("DELETE", "/api/history")["ok"])
        self.assertEqual(self.req("GET", "/api/history")["messages"], [])

    def test_job_records_user_and_agent_answer(self):
        features.clear_history()
        job = bridge._new_job("hello.py banao", source="laptop")
        job["_stop_event"].set()  # shuru honay se pehle ruk gaya
        bridge._run_job(job)
        loaded = features.load_history()
        self.assertEqual([e["role"] for e in loaded], ["user", "agent"])
        self.assertEqual(loaded[0]["text"], "hello.py banao")
        self.assertIn("ruk gaya", loaded[1]["text"])

    def test_ui_wiring(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        live = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn('id="btnClearHistory"', html)
        self.assertIn("/api/history", js)
        self.assertIn("loadHistory", js)
        self.assertIn("confirm(", js, "history clear confirm ke saath")
        self.assertIn("data.context", live,
                      "desktop live call mein memory/skills context")
        # Phase A exact-reason: history load fail ho to khamoshi nahi,
        # historyStatus par wajah dikhti hai.
        self.assertIn("History load nahi hui yaar", js)


if __name__ == "__main__":
    unittest.main()
