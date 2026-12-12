"""Regression tests for the user-reported UI bugs (2026-12-12):

- The shipped UI must contain NO demo/auto task simulation: no fake
  tasks, no fake call loop, no fake approval cards. Nothing may run
  unless the user sends a command or a real remote item arrives.
- Approve/Reject/Stop are wired exactly once, in bridge.js, to the
  real backend endpoints.
- System readings fallbacks compute real values; unknown is None
  (UI shows an em dash), never a fake 0.
"""
import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import bridge  # noqa: E402


class NoDemoUiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        cls.js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")

    def test_no_demo_task_engine(self):
        for marker in ("demo task engine", "CALL_LINES", "approveResolve",
                       "runTask", "approveAt", "Check my system health",
                       "Tidy my downloads", "btnCall", "callbar"):
            self.assertNotIn(marker, self.html, marker)

    def test_no_fake_initial_values(self):
        self.assertNotIn('id="qused">742', self.html)
        self.assertNotIn('id="pairtimer">09:41', self.html)
        self.assertIn('data-num="cpu">—', self.html)
        self.assertIn('id="uptime">—', self.html)

    def test_approve_reject_stop_bound_once_in_bridge_only(self):
        for btn in ("btnApprove", "btnReject", "btnStop"):
            self.assertNotIn('$("#%s").addEventListener' % btn, self.html, btn)
            bound = self.js.count('$("#%s").addEventListener' % btn)
            if btn == "btnStop":
                bound += self.js.count("stopBtn.addEventListener")
            self.assertEqual(bound, 1, btn)
        self.assertIn("/approve", self.js)
        self.assertIn("/stop", self.js)
        self.assertNotIn("stopImmediatePropagation", self.js)

    def test_approval_card_only_for_awaiting_job(self):
        self.assertIn('job.status === "awaiting_approval"', self.js)

    def test_pairing_qr_svg_prolog_accepted(self):
        # qrcode SVG carries an XML declaration; UI must accept it and
        # backend must strip it, else QR falls back to showing only URL.
        self.assertIn(r"(<\?xml[^>]*\?>\s*)?<svg", self.js)
        src = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        self.assertIn('qr_svg.find("<svg")', src)

    def test_system_poll_real_and_honest(self):
        self.assertIn('api("/api/system")', self.js)
        self.assertIn("visibilityState", self.js)
        self.assertIn("clearSystem", self.js)


class SystemFallbackTest(unittest.TestCase):
    def test_cpu_pct_from_times(self):
        self.assertIsNone(bridge._cpu_pct_from_times(None, None, 200, 75))
        self.assertEqual(bridge._cpu_pct_from_times(100, 50, 200, 75), 75.0)
        self.assertIsNone(bridge._cpu_pct_from_times(200, 75, 200, 75))

    def test_ram_pct(self):
        self.assertEqual(bridge._ram_pct(1000, 250), 75.0)
        self.assertIsNone(bridge._ram_pct(0, 0))

    def test_system_readings_shape_and_real_uptime(self):
        bridge._cpu_percent()  # prime the delta baseline
        readings = bridge.system_readings()
        self.assertTrue(readings["ok"])
        for key in ("cpu", "ram", "disk"):
            self.assertTrue(readings[key] is None
                            or 0 <= readings[key] <= 100, key)
        # /proc/uptime (or psutil) on this machine: a real, positive value
        self.assertIsInstance(readings["uptime_seconds"], int)
        self.assertGreater(readings["uptime_seconds"], 0)

    def test_windows_fallbacks_exist(self):
        src = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        for marker in ("GetTickCount64", "GlobalMemoryStatusEx",
                       "GetSystemTimes", "shutil.disk_usage"):
            self.assertIn(marker, src, marker)


if __name__ == "__main__":
    unittest.main()
