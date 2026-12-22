"""2026-12-13 raat live fail: agent "access nahi hai" kehta tha.
Behavior tests: bridge exact wajah, call nudge maujoodgi dono raaston par."""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
import bridge  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), "..")

class DostFailureReason(unittest.TestCase):
    def test_auth_exact_wajah_access_nahi(self):
        out = bridge._dost_failure_reason(RuntimeError("Worker answered HTTP 401 Unauthorized"))
        self.assertIn("owner token", out)
        self.assertIn("access ki kami nahi", out)
    def test_network_exact_wajah(self):
        out = bridge._dost_failure_reason(RuntimeError("urlopen error timed out"))
        self.assertIn("internet", out.lower())
        self.assertIn("access ki kami nahi", out)
    def test_generic_mein_asal_error(self):
        out = bridge._dost_failure_reason(RuntimeError("plan had too many steps"))
        self.assertIn("too many steps", out)

class CallNudgeWiring(unittest.TestCase):
    def test_desktop_call_nudge(self):
        src = open(os.path.join(ROOT, "src", "live-call.js"), encoding="utf-8").read()
        self.assertIn("maybeNudgeToolCall", src)
        self.assertIn("toolCalledForTask = true", src)
        self.assertIn('name: "pc_command"', src)
    def test_mobile_call_nudge(self):
        src = open(os.path.join(ROOT, "worker", "src", "index.js"), encoding="utf-8").read()
        self.assertIn("maybeNudgeLiveToolCall", src)
        self.assertIn("liveToolCalledForTask=true", src)
        self.assertIn("stripNoAccessClaims", src)

if __name__ == "__main__":
    unittest.main()
