"""Screen vision + verify loop (hybrid design 2026-12-12): pehle UI
elements, na mile/shak ho to EK screenshot vision, verify na ho to
replan (hadd 3), hassas click par approval lazmi, password screen par
vision band, screenshot save nahi hota.
"""
import os
import sys
import threading
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import bridge  # noqa: E402
import pc_agent  # noqa: E402
import vision  # noqa: E402


def fake_job(command="Chrome mein video chalao"):
    job = bridge._new_job(command, source="pc")
    return job


class VisionAskTests(unittest.TestCase):
    def test_locate_maps_normalized_coords_to_pixels(self):
        out = vision.ask_vision(
            "locate", target="play button",
            _capture=lambda: ("Zm9v", 1920, 1080),
            _req=lambda m, p, b=None, timeout=60: {
                "ok": True, "found": True, "x": 500, "y": 250,
                "label": "", "sensitive": False, "done": None,
                "description": "play button beech mein hai"},
            _ui_items=[{"name": "Play", "type": "Button"}])
        self.assertTrue(out["ok"])
        self.assertTrue(out["found"])
        self.assertEqual((out["x"], out["y"]), (960, 270))

    def test_password_screen_vision_band(self):
        called = []
        out = vision.ask_vision(
            "describe",
            _capture=lambda: called.append(1) or ("Zm9v", 800, 600),
            _req=lambda *a, **k: called.append(2) or {"ok": True},
            _ui_items=[{"name": "Password", "type": "Edit"}])
        self.assertFalse(out["ok"])
        self.assertTrue(out["sensitive_screen"])
        self.assertEqual(called, [])  # screenshot liya hi nahi gaya

    def test_worker_error_saaf_wajah(self):
        out = vision.ask_vision(
            "verify", question="ho gaya?",
            _capture=lambda: ("Zm9v", 800, 600),
            _req=lambda m, p, b=None, timeout=60: {
                "ok": False,
                "error": "Yaar Gemini vision ki quota khatam hai"},
            _ui_items=[])
        self.assertFalse(out["ok"])
        self.assertIn("quota", out["error"])


class VisionLocateClickTests(unittest.TestCase):
    def setUp(self):
        self.job = fake_job()
        self._old_ask = bridge.vision.ask_vision
        self._old_step = pc_agent.do_step
        self.clicks = []
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: self.clicks.append(step) or {"ok": True}

    def tearDown(self):
        bridge.vision.ask_vision = self._old_ask
        pc_agent.do_step = self._old_step

    def test_icon_only_button_vision_coordinates_click(self):
        bridge.vision.ask_vision = lambda mode, question="", target="": {
            "ok": True, "found": True, "x": 960, "y": 540,
            "label": "", "sensitive": False}
        out = bridge._vision_locate_click(
            self.job, {"action": "click_text", "detail": "play"},
            ask=lambda q: True)
        self.assertTrue(out["ok"])
        self.assertEqual(self.clicks[0]["detail"], "960,540")

    def test_sensitive_vision_click_approval_lazmi(self):
        bridge.vision.ask_vision = lambda mode, question="", target="": {
            "ok": True, "found": True, "x": 100, "y": 100,
            "label": "Send", "sensitive": True}
        out = bridge._vision_locate_click(
            self.job, {"action": "click_text", "detail": "send icon"},
            ask=lambda q: False)
        self.assertFalse(out["ok"])
        self.assertTrue(out["stopped_by_owner"])
        self.assertEqual(self.clicks, [])  # approval baghair click nahi


class VerifyLoopTests(unittest.TestCase):
    def setUp(self):
        self._old = (pc_agent._req, pc_agent.do_step,
                     bridge.vision.ask_vision, bridge._awareness_state)
        bridge._awareness_state = lambda: {}

    def tearDown(self):
        (pc_agent._req, pc_agent.do_step,
         bridge.vision.ask_vision, bridge._awareness_state) = self._old

    def _run(self, vision_replies, replan_steps):
        calls = {"vision": 0, "replan": 0}

        def fake_vision(mode, question="", target=""):
            calls["vision"] += 1
            return vision_replies[min(calls["vision"] - 1,
                                      len(vision_replies) - 1)]
        bridge.vision.ask_vision = fake_vision
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": True}

        def fake_req(method, path, body=None, timeout=60):
            if path == "/command":
                return {"ok": True, "task_id": "t1", "plan": {
                    "steps": [{"action": "click_text", "detail": "Play"}],
                    "reply": "Play daba raha hoon"}}
            if path == "/replan":
                calls["replan"] += 1
                return {"ok": True, "plan": {"steps": replan_steps,
                                              "reply": "dobara"}}
            return {"ok": True}
        pc_agent._req = fake_req
        job = fake_job()
        bridge._run_job(job)
        return job, calls

    def test_verify_done_to_done(self):
        job, calls = self._run(
            [{"ok": True, "done": True, "description": "video chal rahi"}],
            [])
        self.assertEqual(job["status"], "done")
        self.assertEqual(calls["replan"], 0)

    def test_verify_na_ho_to_replan_phir_done(self):
        job, calls = self._run(
            [{"ok": True, "done": False, "description": "video ruki hai"},
             {"ok": True, "done": True, "description": "ab chal rahi"}],
            [{"action": "click_text", "detail": "Play"}])
        self.assertEqual(job["status"], "done")
        self.assertEqual(calls["replan"], 1)

    def test_replan_hadd_3_phir_saaf_fail(self):
        job, calls = self._run(
            [{"ok": True, "done": False, "description": "nahi hua"}],
            [{"action": "click_text", "detail": "Play"}])
        self.assertEqual(job["status"], "failed")
        self.assertEqual(calls["replan"], 3)
        self.assertIn("tasdeeq", job["answer"])

    def test_vision_na_chale_to_jhoota_dawa_nahi_natija_barqarar(self):
        job, calls = self._run(
            [{"ok": False, "error": "Yaar vision quota khatam hai"}],
            [])
        # Vision fail = verify nahi hua. Purana fail-open (plan ka
        # dawa jawab) band: jawab mein tasdeeq na honay ki saaf baat.
        self.assertEqual(job["status"], "done")
        self.assertFalse(job["_verified"])
        self.assertIn("tasdeeq nahi ho saki", job["answer"])
        self.assertEqual(calls["replan"], 0)
        events = " ".join(str(e) for e in job.get("events", []))
        self.assertIn("quota", events)


class WiringTests(unittest.TestCase):
    def test_screen_vision_action_allowed(self):
        self.assertIn("screen_vision", pc_agent.ALLOWED_ACTIONS)
        out = pc_agent.do_step(
            {"action": "screen_vision",
             "detail": '{"mode":"locate","target":"play"}'},
            _ui_items=[])
        # Asal Windows/Gemini yahan nahi; fail ho to bhi saaf wajah,
        # action rejected nahi hona chahiye.
        self.assertNotIn("action not allowed", str(out.get("error", "")))


if __name__ == "__main__":
    unittest.main()
