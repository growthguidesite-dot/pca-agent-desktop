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
                       "Tidy my downloads", "callbar"):
            self.assertNotIn(marker, self.html, marker)

    def test_real_live_call_option_wired(self):
        # Desktop live call: real button + overlay, token via local
        # bridge only, Fenrir default, errors visible (callDiag).
        self.assertEqual(self.html.count('id="btnCall"'), 1)
        self.assertIn('id="callOverlay"', self.html)
        self.assertIn('id="callDiag"', self.html)
        self.assertIn('value="Fenrir" selected', self.html)
        self.assertIn('<script src="live-call.js"></script>', self.html)
        live = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn('bridge.api("/api/live/token"', live)
        self.assertIn("BidiGenerateContentConstrained", live)
        self.assertIn("sc.interrupted", live)  # barge-in clears playback
        self.assertNotIn("GEMINI_API_KEY", live)
        # Call access defect (2026-12-13): desktop call mein pc_command
        # tool declare hi nahi tha, is liye model kehta tha "mere paas
        # system access hi nahi hai". Ab wohi tool jo mobile call par
        # hai: hukam /api/command job, approval call screen par, asal
        # result toolResponse se wapas bol kar bataya jata hai.
        self.assertIn('name: "pc_command"', live)
        self.assertIn("functionDeclarations", live)
        self.assertIn("msg.toolCall", live)
        self.assertIn("toolResponse", live)
        self.assertIn('bridge.api("/api/command"', live)
        self.assertIn('"/approve"', live)
        self.assertIn("tumhare paas user ke asal PC ka access HAI", live)
        self.assertIn(
            "ye kabhi mat kaho ke mere paas system access nahi hai", live)
        # PC_ACCESS context (yaadein/khwahishen) ke BAAD lagta hai.
        self.assertIn("+ PC_ACCESS", live)
        self.assertLess(live.index("data.context"),
                        live.index("+ PC_ACCESS"))
        # Offline/backend fail par asal wajah, access denial nahi.
        self.assertIn("access ki kami nahi", live)
        conf = (ROOT / "src-tauri" / "tauri.conf.json").read_text(encoding="utf-8")
        self.assertIn("wss://generativelanguage.googleapis.com", conf)

    def test_no_fake_initial_values(self):
        self.assertNotIn('id="qused">742', self.html)
        self.assertNotIn('id="pairtimer">09:41', self.html)
        self.assertIn('data-num="cpu">—', self.html)
        self.assertIn('id="uptime">—', self.html)

    def test_approve_reject_stop_bound_once_in_bridge_only(self):
        for btn in ("btnApprove", "btnReject"):
            self.assertNotIn('$("#%s").addEventListener' % btn, self.html, btn)
            self.assertEqual(self.js.count('$("#%s").addEventListener' % btn),
                             1, btn)
        self.assertIn("/approve", self.js)
        self.assertIn("/stop", self.js)
        self.assertNotIn("stopImmediatePropagation", self.js)

    def test_one_small_send_stop_button(self):
        # ChatGPT style: ONE small round button, arrow = send, square =
        # stop while running. No separate big Stop button, no "Send" text.
        self.assertNotIn('id="btnStop"', self.html)
        self.assertEqual(self.html.count('id="btnSend"'), 1)
        self.assertIn("stop-ic", self.html)
        self.assertIn('b.classList.toggle("stopping"', self.js)
        self.assertIn('"/stop"', self.js)

    def test_one_volume_icon(self):
        # One button, ONE svg; waves/cross paths toggle inside it.
        self.assertEqual(self.html.count('id="btnMute"'), 1)
        self.assertNotIn('id="sndOn"', self.html)
        self.assertNotIn('id="sndOff"', self.html)
        self.assertIn('id="sndWaves"', self.html)
        self.assertIn('id="sndCross"', self.html)

    def test_composer_pinned_bottom_and_quiet_scrollbar(self):
        self.assertIn("margin:auto 14px 14px", self.html)
        self.assertIn("border-radius:26px", self.html)
        self.assertIn("scrollbar-color:transparent transparent", self.html)
        self.assertIn(".chatlog{flex:1 1 auto", self.html)

    def test_uptime_format_days_not_huge_hours(self):
        self.assertIn('return d + "d " + h + "h"', self.js)
        self.assertNotIn('d.uptime_seconds >= 86400', self.js)

    def test_approval_card_only_for_awaiting_job(self):
        self.assertIn('job.status === "awaiting_approval"', self.js)

    def test_pairing_qr_svg_prolog_accepted(self):
        # qrcode SVG carries an XML declaration; UI must accept it and
        # backend must strip it, else QR falls back to showing only URL.
        self.assertIn(r"(<\?xml[^>]*\?>\s*)?<svg", self.js)
        src = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        self.assertIn('qr_svg.find("<svg")', src)

    def test_stage5_premium_chat_markers(self):
        # Stage 5: pehchan, typing, waveform, day grouping, Esc stop.
        # Koi fake attachment nahi (desktop upload maujood nahi).
        for marker in ('id="typingRow"', 'id="typingLabel"',
                       'id="voiceWave"', 'id="callWave"',
                       "agentava", "daygroup", "src-phone", "src-pc",
                       "Shift+Enter", "showTyping", "stopJob"):
            self.assertIn(marker, self.html + self.js, marker)
        self.assertIn('e.key !== "Escape"', self.js)
        self.assertNotIn('id="btnAttach"', self.html)
        self.assertNotIn('type="file"', self.html)

    def test_stage6_adaptive_performance_markers(self):
        # Stage 6: chaar mode, Auto jaanch, asal toggles, hidden pause.
        # Koi fake switch nahi, preference localStorage mein.
        perf = (ROOT / "src" / "perf.js").read_text(encoding="utf-8")
        for marker in ('id="sec-appearance"', 'id="perfStatus"',
                       'data-perf-mode-btn="auto"',
                       'data-perf-mode-btn="high"',
                       'data-perf-mode-btn="balanced"',
                       'data-perf-mode-btn="low"',
                       'id="perfAnimSwitch"', 'id="perfParticlesSwitch"',
                       'id="perfGlowSwitch"', 'id="perfMotionSwitch"',
                       '<script src="perf.js"></script>',
                       "body.perf-hidden", "body.ui-no-anim",
                       "body.ui-no-particles", "body.ui-no-glow",
                       "body.ui-reduced-motion"):
            self.assertIn(marker, self.html, marker)
        for marker in ("chooseProfile", "hardwareConcurrency",
                       "deviceMemory", "prefers-reduced-motion",
                       "pcagent_ui_perf_mode", "visibilitychange",
                       "badSamples", "mehfooz Balanced"):
            self.assertIn(marker, perf, marker)
        # Auto kabhi GPU/CPU model invent nahi karta.
        self.assertNotIn("gpu", perf.lower().replace(
            "cpu/ram load sirf halka ishara hai, salahiyat ka saboot nahi",
            ""))

    def test_stage7_responsive_markers(self):
        # Stage 7: har size/DPI par tawazun, hidden polling gate,
        # Settings wali duniya lazy render. Phone task discovery
        # hidden mein bhi chalti rehti hai (approval miss na ho).
        for marker in ("STAGE 7", "@media (min-width:1600px)",
                       "@media (max-width:1320px)",
                       "@media (max-width:1024px)",
                       "@media (max-height:760px)",
                       "--mod-clamp", "content-visibility:auto"):
            self.assertIn(marker, self.html, marker)
        for marker in ("everyVisible", "worldBoxDirty",
                       "var(--mod-clamp,64px)"):
            self.assertIn(marker, self.js, marker)
        self.assertIn("setInterval(discoverRemoteJobs, 2000)", self.js)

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


class AutoUpdateTest(unittest.TestCase):
    """Auto-update bug (2026-12-13): notice show nahi ho raha tha.

    Wajahen jo code se sabit huin: (1) check sirf launch par hota tha,
    app khuli rahe to naya update kabhi nazar nahi aata; (2) nayi build
    ka version publish shuda version ke barabar reh gaya tha, to updater
    ke liye woh update tha hi nahi. Ye tests dono ko dobara honay se
    rokte hain: version teeno jagah ek, endpoint sahi, aur periodic
    recheck mojood.
    """

    def test_versions_in_sync(self):
        import json
        conf = json.loads((ROOT / "src-tauri" / "tauri.conf.json")
                          .read_text(encoding="utf-8"))
        pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        cargo = (ROOT / "src-tauri" / "Cargo.toml").read_text(encoding="utf-8")
        cargo_version = re.search(r'^version = "([^"]+)"', cargo, re.M).group(1)
        self.assertEqual(conf["version"], pkg["version"])
        self.assertEqual(conf["version"], cargo_version)
        # Publish shuda aakhri version 0.2.1 hai; agli build us se bari
        # honi chahiye warna updater notice kabhi nahi dikhayega.
        def parts(v):
            return tuple(int(x) for x in v.split("."))
        self.assertGreater(parts(conf["version"]), parts("0.2.1"))

    def test_updater_endpoint_and_artifacts(self):
        import json
        conf = json.loads((ROOT / "src-tauri" / "tauri.conf.json")
                          .read_text(encoding="utf-8"))
        self.assertTrue(conf["bundle"]["createUpdaterArtifacts"])
        endpoints = conf["plugins"]["updater"]["endpoints"]
        self.assertEqual(endpoints, [
            "https://github.com/growthguidesite-dot/pca-agent-releases"
            "/releases/latest/download/latest.json"])
        self.assertTrue(conf["plugins"]["updater"]["pubkey"])
        self.assertTrue(conf["app"]["withGlobalTauri"])

    def test_periodic_recheck_and_visible_error(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        self.assertIn("setInterval(function(){ check(false); }", html)
        self.assertIn("Update check nahi ho saka: ", html)


if __name__ == "__main__":
    unittest.main()
