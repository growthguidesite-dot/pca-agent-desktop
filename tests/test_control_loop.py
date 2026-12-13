"""PC control loop (2026-12-13, user hukum "to kar theek"):
har GUI action ke baad screen dobara parho (observe), aakhir mein
screenshot vision verify, verify na ho to jhoota "ho gaya" nahi,
click fail par UI re-read retry phir vision locate, Stop foran.
Behavior tests hain, string-marker nahi."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import bridge  # noqa: E402
import pc_agent  # noqa: E402


def fake_job(command="Chrome mein video chalao"):
    return bridge._new_job(command, source="pc")


class ObserveTests(unittest.TestCase):
    def setUp(self):
        self.job = fake_job()
        self._old = pc_agent.do_step

    def tearDown(self):
        pc_agent.do_step = self._old

    def test_observe_uses_screen_returned_by_step(self):
        pc_agent.do_step = lambda *a, **k: self.fail(
            "screen maujood thi, dobara parhna nahi chahiye tha")
        obs = bridge._observe_after_gui(
            self.job, {"action": "click_text", "detail": "Play"},
            {"ok": True, "screen": {"items": [
                {"name": "Pause"}, {"name": "Error: video failed"}]}})
        self.assertEqual(obs["count"], 2)
        self.assertIn("Pause", obs["names"])
        self.assertEqual(len(obs["errors"]), 1)
        self.assertEqual(self.job["_observations"][-1], obs)

    def test_observe_rereads_when_step_has_no_screen(self):
        calls = []

        def fake_step(step, approval_callback=None, stop_event=None):
            calls.append(step["action"])
            return {"ok": True, "items": [{"name": "Home"}]}
        pc_agent.do_step = fake_step
        obs = bridge._observe_after_gui(
            self.job, {"action": "use_existing_app", "detail": "{}"},
            {"ok": True})
        self.assertEqual(calls, ["read_ui_list"])
        self.assertEqual(obs["names"], ["Home"])

    def test_observe_unreadable_screen_recorded_honestly(self):
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": False, "error": "UI list band hai"}
        obs = bridge._observe_after_gui(
            self.job, {"action": "type", "detail": "salam"}, {"ok": True})
        self.assertIn("UI list band hai", obs["unreadable"])
        self.assertIn("parhi nahi", bridge._observations_text(self.job))


class ExecuteLoopTests(unittest.TestCase):
    def setUp(self):
        self.job = fake_job()
        self._old = (pc_agent.do_step, bridge.vision.ask_vision)

    def tearDown(self):
        pc_agent.do_step, bridge.vision.ask_vision = self._old

    def _run_steps(self, steps, ask=lambda q: True):
        return bridge._execute_steps(
            self.job, steps, ask, [], [], "t1")

    def test_click_fail_reread_retry_then_vision_locate(self):
        """Element na mile: pehle UI dobara parh kar retry, phir
        screenshot vision coordinates se click, phir observe."""
        seq = []

        def fake_step(step, approval_callback=None, stop_event=None):
            seq.append(step["action"] + ":" + str(step.get("detail")))
            if step["action"] == "click_text":
                return {"ok": False,
                        "error": "Screen par 'Play' naam ka item nahi mila"}
            if step["action"] == "screen_understand":
                return {"ok": True}
            if step["action"] == "click":
                return {"ok": True, "screen": {"items": [
                    {"name": "Pause"}]}}
            return {"ok": True, "items": []}
        pc_agent.do_step = fake_step
        bridge.vision.ask_vision = lambda mode, question="", target="": {
            "ok": True, "found": True, "x": 500, "y": 300,
            "label": "Play", "sensitive": False}
        failures = self._run_steps(
            [{"action": "click_text", "detail": "Play"}])
        self.assertEqual(failures, [])
        # retry (screen_understand + click_text dobara) vision se pehle
        self.assertIn("screen_understand:", seq)
        self.assertEqual(seq.count("click_text:Play"), 2)
        self.assertIn("click:500,300", seq)
        self.assertEqual(self.job["_observations"][-1]["names"], ["Pause"])

    def test_stop_mid_plan_no_further_steps(self):
        ran = []

        def fake_step(step, approval_callback=None, stop_event=None):
            ran.append(step["action"])
            self.job["_stop_event"].set()  # user ne control le liya
            return {"ok": True, "screen": {"items": []}}
        pc_agent.do_step = fake_step
        failures = self._run_steps([
            {"action": "click_text", "detail": "Play"},
            {"action": "type", "detail": "salam"}])
        self.assertEqual(ran, ["click_text"])  # doosra step chala hi nahi
        self.assertIn("stopped", failures[0]["reason"])


class VerifyHonestyTests(unittest.TestCase):
    def setUp(self):
        self._old = (pc_agent._req, pc_agent.do_step,
                     bridge.vision.ask_vision, bridge._awareness_state)
        bridge._awareness_state = lambda: {}

    def tearDown(self):
        (pc_agent._req, pc_agent.do_step,
         bridge.vision.ask_vision, bridge._awareness_state) = self._old

    def _run(self, vision_reply):
        bridge.vision.ask_vision = lambda mode, question="", target="": \
            vision_reply
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": True, "screen": {"items": [
                {"name": "Pause"}]}}

        def fake_req(method, path, body=None, timeout=60):
            if path == "/command":
                return {"ok": True, "task_id": "t1", "plan": {
                    "steps": [{"action": "click_text", "detail": "Play"}],
                    "reply": "Ho gaya yaar, video chal gayi"}}
            return {"ok": True}
        pc_agent._req = fake_req
        job = fake_job()
        bridge._run_job(job)
        return job

    def test_vision_unavailable_no_false_done_claim(self):
        job = self._run({"ok": False,
                         "error": "Yaar vision model dastiyab nahi "
                                  "(provider 404), tasdeeq nahi hui."})
        self.assertFalse(job["_verified"])
        self.assertNotIn("video chal gayi", job["answer"])
        self.assertIn("tasdeeq nahi ho saki", job["answer"])
        self.assertIn("404", job["answer"])

    def test_vision_done_verified_claim_allowed(self):
        job = self._run({"ok": True, "done": True,
                         "description": "video chal rahi hai"})
        self.assertTrue(job["_verified"])
        self.assertEqual(job["status"], "done")
        self.assertIn("video chal gayi", job["answer"])

    def test_replan_observation_includes_step_screens(self):
        seen = {}
        replies = [{"ok": True, "done": False,
                    "description": "video ruki hai"},
                   {"ok": True, "done": True, "description": "chal gayi"}]
        bridge.vision.ask_vision = lambda mode, question="", target="": \
            replies.pop(0)
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": True, "screen": {"items": [
                {"name": "Play"}, {"name": "Seek bar"}]}}

        def fake_req(method, path, body=None, timeout=60):
            if path == "/command":
                return {"ok": True, "task_id": "t1", "plan": {
                    "steps": [{"action": "click_text", "detail": "Play"}],
                    "reply": "Play daba raha hoon"}}
            if path == "/replan":
                seen["observation"] = body["observation"]
                return {"ok": True, "plan": {"steps": [
                    {"action": "click_text", "detail": "Play"}],
                    "reply": "dobara"}}
            return {"ok": True}
        pc_agent._req = fake_req
        job = fake_job()
        bridge._run_job(job)
        self.assertEqual(job["status"], "done")
        self.assertIn("video ruki hai", seen["observation"])
        self.assertIn("Seek bar", seen["observation"])


if __name__ == "__main__":
    unittest.main()
