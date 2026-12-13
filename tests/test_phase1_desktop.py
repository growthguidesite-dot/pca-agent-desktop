"""Phase 1 desktop fixes ke behavior tests (2026-12-13 deep audit).

1. Overlay stuck: capture ke baad SW_SHOW resurrection, casual par
   patti, watchdog.
2. Chrome navigate focus race: sequence ke beech overlay focus na
   chheenay, deferred refocus.
3. Canonical idempotency duplicate: text se nahi, pehchan se;
   cross-source duplicate rukay, legit repeat na dabay.

Overlay tests fake Win32 (user32) par asal control_overlay code
chalatay hain. JS tests asal src/bridge.js ko node vm mein chala kar
PCAgentIdentity ke pure functions test karte hain. Windows asal
behavior phir bhi laptop par hi confirm hoga.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
import control_overlay  # noqa: E402

OVERLAY = 900
CHROME = 102
PC_APP = 101


class FakeUser32:
    """Win32 ka woh hissa jo control_overlay use karta hai."""

    def __init__(self):
        self.foreground = PC_APP
        self.visible = {OVERLAY: False}
        self.styles = {OVERLAY: 0}
        self.show_calls = []      # (hwnd, cmd)
        self.focus_calls = []     # hwnd

    def FindWindowW(self, _cls, title):
        return OVERLAY if title == control_overlay.OVERLAY_TITLE else 0

    def IsWindowVisible(self, hwnd):
        return bool(self.visible.get(hwnd, True))

    def ShowWindow(self, hwnd, cmd):
        self.show_calls.append((hwnd, cmd))
        self.visible[hwnd] = cmd != 0
        return True

    def GetForegroundWindow(self):
        return self.foreground

    def SetForegroundWindow(self, hwnd):
        self.focus_calls.append(hwnd)
        self.foreground = hwnd
        return True

    def BringWindowToTop(self, hwnd):
        return True

    def GetWindowLongW(self, hwnd, _index):
        return self.styles.get(hwnd, 0)

    def SetWindowLongW(self, hwnd, _index, style):
        self.styles[hwnd] = style
        return style

    def GetWindowThreadProcessId(self, _hwnd, _pid):
        return 1

    def AttachThreadInput(self, _a, _b, _attach):
        return True


class FakeTimer:
    instances = []

    def __init__(self, delay, fn, args=()):
        self.delay = delay
        self.fn = fn
        self.args = args
        self.daemon = False
        self.cancelled = False
        FakeTimer.instances.append(self)

    def start(self):
        pass

    def cancel(self):
        self.cancelled = True

    def fire(self):
        if not self.cancelled:
            return self.fn(*self.args)


class OverlayPhase1Tests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeUser32()
        self.orig_user32 = control_overlay._user32
        self.orig_timer = control_overlay._timer_factory
        control_overlay._user32 = lambda: self.fake
        control_overlay._timer_factory = FakeTimer
        FakeTimer.instances = []
        control_overlay._reset_state()

    def tearDown(self):
        control_overlay._reset_state()
        control_overlay._user32 = self.orig_user32
        control_overlay._timer_factory = self.orig_timer

    # --- 1. Overlay stuck -------------------------------------------
    def test_capture_when_overlay_hidden_never_resurrects(self):
        # Casual screenshot: overlay pehle se chhupa hai, koi GUI job
        # nahi. Pehle finally SW_SHOW kar deta tha aur patti atak
        # jati thi.
        with control_overlay.hidden_for_capture():
            pass
        self.assertFalse(self.fake.visible[OVERLAY])
        self.assertNotIn((OVERLAY, 5), self.fake.show_calls)

    def test_capture_during_gui_job_restores_visible_overlay(self):
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        with control_overlay.hidden_for_capture():
            self.assertFalse(self.fake.visible[OVERLAY])
        self.assertTrue(self.fake.visible[OVERLAY])

    def test_job_ends_during_capture_no_restore(self):
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        with control_overlay.hidden_for_capture():
            control_overlay.end_job()  # kaam capture ke beech khatam
        self.assertFalse(self.fake.visible[OVERLAY])

    def test_capture_clears_stuck_overlay_without_job(self):
        # Atki hui patti, koi job nahi: capture usay zinda nahi karega.
        self.fake.visible[OVERLAY] = True
        with control_overlay.hidden_for_capture():
            pass
        self.assertFalse(self.fake.visible[OVERLAY])

    def test_end_job_always_hides_overlay(self):
        # Kaam khatam/error/casual: end_job har haal mein hide kare.
        self.fake.visible[OVERLAY] = True
        control_overlay.end_job()
        self.assertFalse(self.fake.visible[OVERLAY])
        self.assertFalse(control_overlay._state["job_active"])
        self.assertEqual(control_overlay._state["depth"], 0)

    def test_watchdog_hides_overlay_without_job_after_grace(self):
        self.fake.visible[OVERLAY] = True
        now = 1000.0
        self.assertIsNone(control_overlay.watchdog_tick(now=now))
        self.assertTrue(self.fake.visible[OVERLAY])
        action = control_overlay.watchdog_tick(
            now=now + control_overlay.WATCHDOG_NO_JOB_GRACE_S + 0.1)
        self.assertEqual(action, "hidden-no-job")
        self.assertFalse(self.fake.visible[OVERLAY])

    def test_watchdog_keeps_overlay_during_active_gui_job(self):
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        now = control_overlay._state["last_activity"] + 5
        self.assertIsNone(control_overlay.watchdog_tick(now=now))
        self.assertTrue(self.fake.visible[OVERLAY])

    def test_watchdog_hides_idle_overlay_and_resets_passthrough(self):
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        stale = control_overlay._state["last_activity"] \
            + control_overlay.WATCHDOG_IDLE_S + 1
        action = control_overlay.watchdog_tick(now=stale)
        self.assertIn(action, ("hidden-idle", "reset-pass-through"))
        self.assertFalse(self.fake.visible[OVERLAY])
        self.assertEqual(control_overlay._state["depth"], 0)
        self.assertFalse(control_overlay._state["pass_through"])

    def test_watchdog_never_breaks_long_typing_passthrough(self):
        self.fake.foreground = CHROME
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        control_overlay.before_gui_step()  # lambi typing shuru
        try:
            during = control_overlay._state["last_activity"] \
                + control_overlay.WATCHDOG_IDLE_S + 60
            self.assertIsNone(control_overlay.watchdog_tick(now=during))
            self.assertTrue(self.fake.visible[OVERLAY])
            self.assertEqual(control_overlay._state["depth"], 1)
        finally:
            control_overlay.after_gui_step()

    # --- 2. Navigate focus race --------------------------------------
    def test_navigate_sequence_overlay_never_steals_focus(self):
        # Chrome samne hai, overlay full nazar aa raha hai.
        # Sequence: ctrl+l -> URL type -> enter, har primitive apna
        # agent_input. Beech mein focus Chrome par hi rehna chahiye.
        self.fake.foreground = CHROME
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        for _step in ("ctrl+l", "type-url", "enter"):
            with control_overlay.agent_input():
                self.assertEqual(self.fake.foreground, CHROME)
            # Primitive ke foran baad bhi focus nahi chhinna chahiye.
            self.assertEqual(self.fake.foreground, CHROME)
        self.assertNotIn(OVERLAY, self.fake.focus_calls)

    def test_deferred_refocus_only_when_idle(self):
        self.fake.foreground = CHROME
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        with control_overlay.agent_input():
            pass
        self.assertEqual(len(FakeTimer.instances), 1)
        timer = FakeTimer.instances[-1]
        # Agla GUI step aa jaye to purana refocus cancel ho jata hai.
        with control_overlay.agent_input():
            pass
        self.assertTrue(timer.cancelled)
        timer.fire()
        self.assertEqual(self.fake.foreground, CHROME)
        # Asal idle: sab se naya timer overlay ko focus de sakta hai.
        FakeTimer.instances[-1].fire()
        self.assertEqual(self.fake.foreground, OVERLAY)

    def test_before_gui_step_focuses_target_when_overlay_foreground(self):
        self.fake.foreground = CHROME
        control_overlay.remember_foreground()  # target = Chrome
        self.fake.visible[OVERLAY] = True
        self.fake.foreground = OVERLAY
        with control_overlay.agent_input():
            self.assertEqual(self.fake.foreground, CHROME)
        self.assertIn(CHROME, self.fake.focus_calls)

    def test_end_job_cancels_deferred_refocus(self):
        self.fake.foreground = CHROME
        control_overlay.remember_foreground()
        self.fake.visible[OVERLAY] = True
        with control_overlay.agent_input():
            pass
        timer = FakeTimer.instances[-1]
        control_overlay.end_job()
        self.assertTrue(timer.cancelled)
        timer.fire()
        self.assertNotEqual(self.fake.foreground, OVERLAY)
        self.assertFalse(self.fake.visible[OVERLAY])


NODE_IDENTITY_TEST = textwrap.dedent("""
    const fs = require("fs");
    const vm = require("vm");
    const src = fs.readFileSync(process.argv[2], "utf8");
    const sandbox = { window: {}, console, crypto: require("crypto").webcrypto };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    const id = sandbox.PCAgentIdentity;
    if (!id) { console.error("PCAgentIdentity missing"); process.exit(1); }
    let failures = 0;
    function eq(name, got, want) {
      const g = JSON.stringify(got), w = JSON.stringify(want);
      if (g !== w) { console.error(name + ": got " + g + " want " + w); failures++; }
    }
    const texts = (ms) => ms.map((m) => m.text);
    // Cross-source/kind duplicate: wohi ref, source/kind alag -> ek.
    eq("cross-source ref", texts(id.dedupeMessages([
      { id: 1, role: "user", source: "pc", kind: "chat", text: "Chrome kholo", ref: "pc-chat:abc:user" },
      { id: 2, role: "user", source: "phone", kind: "call", text: "Chrome kholo", ref: "pc-chat:abc:user" },
    ])), ["Chrome kholo"]);
    // Legit repeat: wohi text, alag pehchan -> dono.
    eq("legit repeat", texts(id.dedupeMessages([
      { id: 1, role: "user", source: "pc", kind: "chat", text: "Chrome kholo", ref: "pc-chat:abc:user", ts: 100 },
      { id: 2, role: "user", source: "pc", kind: "chat", text: "Chrome kholo", ref: "pc-chat:xyz:user", ts: 130 },
    ])), ["Chrome kholo", "Chrome kholo"]);
    // Server copy vs local synced copy: ref alag, server_id wohi -> ek.
    eq("server_id bridge", id.dedupeMessages([
      { id: 1, role: "agent", text: "Ho gaya", ref: "job:9:agent", server_id: 5 },
      { id: 2, role: "agent", text: "Ho gaya", ref: "server:5" },
    ]).length, 1);
    // canonical_id / idempotency_key alias bhi pehchan hain.
    eq("canonical alias", id.dedupeMessages([
      { id: 1, text: "salaam", canonical_id: "m-1" },
      { id: 2, text: "salaam", idempotency_key: "m-2" },
      { id: 3, text: "salaam", canonical_id: "m-1" },
    ]).length, 2);
    // Bina pehchan walay messages text se kabhi duplicate nahi.
    eq("no identity", id.dedupeMessages([
      { text: "theek hai", ts: 100 }, { text: "theek hai", ts: 110 },
    ]).length, 2);
    // Keys unique hain.
    const k1 = id.newIdempotencyKey("pc-chat"), k2 = id.newIdempotencyKey("pc-chat");
    eq("unique keys", k1 !== k2 && k1.startsWith("pc-chat:"), true);
    // Tool gate: wohi fc.id ek dafa, naya id wohi command dobara.
    const gate = id.createIdempotencyGate(50);
    let runs = 0;
    const fn = () => { runs++; return "natija-" + runs; };
    eq("gate same id", [gate.run("fc-1", fn), gate.run("fc-1", fn), runs],
       ["natija-1", "natija-1", 1]);
    eq("gate new id legit repeat", [gate.run("fc-2", fn), runs],
       ["natija-2", 2]);
    eq("gate no id always runs", [gate.run(null, fn), gate.run(null, fn), runs],
       ["natija-3", "natija-4", 4]);
    if (failures) process.exit(1);
    console.log("identity ok");
""")


class CanonicalIdentityJsTests(unittest.TestCase):
    def test_bridge_identity_behavior_in_node(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node nahi hai")
        with tempfile.TemporaryDirectory() as tmp:
            script = Path(tmp) / "identity-test.cjs"
            script.write_text(NODE_IDENTITY_TEST, encoding="utf-8")
            proc = subprocess.run(
                [node, str(script), str(ROOT / "src" / "bridge.js")],
                capture_output=True, text=True, timeout=30)
        self.assertEqual(proc.returncode, 0,
                         proc.stdout + proc.stderr)
        self.assertIn("identity ok", proc.stdout)

    def test_desktop_sends_idempotency_keys(self):
        bridge = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        live = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn("idempotency_key: idempotencyKey", bridge)
        self.assertIn('idempotency_key: fc.id ? "call-tool:" + fc.id',
                      live)
        # Transcript line ka ref jata hai aur retry wohi ref bhejta hai.
        self.assertIn("ref: ref, idempotency_key: ref", live)
        # Text+waqt dedupe aur text repeat suppression gayab hain.
        self.assertNotIn("seenMsg", bridge)
        self.assertNotIn("lastPcCmd", live)


if __name__ == "__main__":
    unittest.main()
