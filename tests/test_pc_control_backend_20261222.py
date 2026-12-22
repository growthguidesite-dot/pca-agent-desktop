"""PC control backend fixes (2026-12-22 deep audit, hissa C).

Har test asal bartao check karta hai mocks/fakes par: jhoota done
na bane, phone Stop asal mein rokay, approval purani na lagay,
click foreground window mein ho, matched label par approval lage,
edit_file bina old ke chup chaap overwrite na kare, screenshot
desktop job par phone upload na ho, elevated/UAC par saaf fail.
Asal Windows bartao laptop par hi confirm hoga.
"""
import json
import os
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ.setdefault("APPDATA", tempfile.mkdtemp(prefix="pca-test-c-"))
os.environ.setdefault("PC_AGENT_BRIDGE_TOKEN", "test-bridge-token")

import bridge  # noqa: E402
import control_overlay  # noqa: E402
import features  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402
import vision  # noqa: E402


def run_job_with_plan(plan, do_step=None, command="Chrome kholo",
                      source="laptop", queue_id=None):
    """_run_job mocked Worker plan ke saath chalao, job wapas do."""
    old = (pc_agent._req, pc_agent.do_step, bridge._awareness_state,
           bridge.vision.ask_vision)
    bridge._awareness_state = lambda: {}
    bridge.vision.ask_vision = lambda mode, question="", target="": {
        "ok": True, "done": True, "description": "theek hai"}
    pc_agent.do_step = do_step or (
        lambda step, approval_callback=None, stop_event=None:
        {"ok": True, "screen": {"items": []}})

    def fake_req(method, path, body=None, timeout=60):
        if path == "/command":
            return {"ok": True, "task_id": "t1", "plan": plan}
        return {"ok": True}
    pc_agent._req = fake_req
    try:
        job = bridge._new_job(command, source=source, queue_id=queue_id)
        bridge._run_job(job)
        return job
    finally:
        (pc_agent._req, pc_agent.do_step, bridge._awareness_state,
         bridge.vision.ask_vision) = old


class PlanHonestyTests(unittest.TestCase):
    def test_invalid_flag_plan_done_nahi(self):
        job = run_job_with_plan({
            "steps": [], "reply": "Ho gaya yaar, file bana di hai",
            "invalid": True, "error": "brain JSON parse fail"})
        self.assertEqual(job["status"], "failed")
        self.assertNotIn("file bana di hai", job["answer"])

    def test_error_flag_plan_done_nahi(self):
        job = run_job_with_plan({
            "steps": [], "reply": "Chrome khol diya hai",
            "error": "plan invalid tha"})
        self.assertEqual(job["status"], "failed")

    def test_unknown_action_step_fail_no_execution(self):
        ran = []
        job = run_job_with_plan(
            {"steps": [{"action": "teleport", "detail": "x"}],
             "reply": "Ho gaya"},
            do_step=lambda step, approval_callback=None, stop_event=None:
                ran.append(step) or {"ok": True})
        self.assertEqual(job["status"], "failed")
        self.assertEqual(ran, [])
        self.assertNotIn("Ho gaya", job["answer"])

    def test_empty_steps_dawa_reply_done_nahi(self):
        for reply in ("Chrome khol diya hai yaar",
                      "Ho gaya, file bana di",
                      "Done, message bhej diya hai",
                      "I have opened Chrome for you"):
            job = run_job_with_plan({"steps": [], "reply": reply})
            self.assertEqual(job["status"], "failed", reply)
            self.assertNotIn(reply, job["answer"])

    def test_empty_steps_casual_chat_done(self):
        for reply in ("Main theek hoon yaar, tum sunao?",
                      "Aaj mausam bohat acha hai.",
                      "Mera naam PC Agent hai, main tumhara dost hoon."):
            job = run_job_with_plan({"steps": [], "reply": reply},
                                    command="kaisa hai yaar")
            self.assertEqual(job["status"], "done", reply)
            self.assertEqual(job["answer"], reply)

    def test_empty_steps_empty_reply_fail(self):
        job = run_job_with_plan({"steps": [], "reply": ""})
        self.assertEqual(job["status"], "failed")
        self.assertTrue(job["answer"].strip())

    def test_plan_not_dict_fail_saaf(self):
        job = run_job_with_plan("kharab plan")
        self.assertEqual(job["status"], "failed")
        self.assertNotIn("[object Object]", job["answer"])

    def test_reply_object_fail_saaf(self):
        job = run_job_with_plan({"steps": [], "reply": {"x": 1}})
        self.assertEqual(job["status"], "failed")
        self.assertNotIn("[object Object]", job["answer"])

    def test_worker_ok_false_plan_fail(self):
        old = (pc_agent._req, bridge._awareness_state)
        bridge._awareness_state = lambda: {}
        pc_agent._req = lambda m, p, b=None, timeout=60: (
            {"ok": False, "error": "brain band hai",
             "plan": {"steps": [{"action": "open_app",
                                  "detail": "Chrome"}],
                      "reply": "khol raha hoon"}}
            if p == "/command" else {"ok": True})
        try:
            job = bridge._new_job("Chrome kholo")
            bridge._run_job(job)
        finally:
            pc_agent._req, bridge._awareness_state = old
        self.assertEqual(job["status"], "failed")
        self.assertIn("brain band hai", job["answer"])

    def test_step_not_dict_fail(self):
        job = run_job_with_plan({"steps": ["click karo"],
                                 "reply": "Ho gaya"})
        self.assertEqual(job["status"], "failed")


class StepResultAnswerTests(unittest.TestCase):
    def _job(self, action, result, reply="Parh raha hoon"):
        return run_job_with_plan(
            {"steps": [{"action": action, "detail": "x"}],
             "reply": reply},
            do_step=lambda step, approval_callback=None, stop_event=None:
                dict(result))

    def test_read_file_text_answer_mein(self):
        job = self._job("read_file",
                        {"ok": True, "path": "notes.txt",
                         "text": "Asal file content XYZ-123"})
        self.assertEqual(job["status"], "done")
        self.assertIn("XYZ-123", job["answer"])

    def test_find_file_answer_mein(self):
        job = self._job("find_file",
                        {"ok": True, "files": [
                            {"path": "C:/Users/x/report-final.pdf",
                             "name": "report-final.pdf", "size": 10}]})
        self.assertIn("report-final.pdf", job["answer"])

    def test_search_web_text_answer_mein(self):
        job = self._job("search_web",
                        {"ok": True, "query": "mausam",
                         "text": "1. Mausam — Lahore mein barish hai"})
        self.assertIn("barish", job["answer"])

    def test_browse_read_text_answer_mein(self):
        job = self._job("browse_read",
                        {"ok": True, "url": "https://example.com",
                         "text": "Page ka asal text QQQ"})
        self.assertIn("QQQ", job["answer"])

    def test_browser_task_text_answer_mein(self):
        job = self._job("browser_task",
                        {"ok": True, "title": "Example",
                         "text": "Browser task asal natija WWW"})
        self.assertIn("WWW", job["answer"])

    def test_result_summary_units(self):
        self.assertIn("hello", bridge._result_summary(
            "read_document", {"ok": True, "text": "hello doc"}))
        self.assertIn("Chrome", bridge._result_summary(
            "list_running_apps",
            {"ok": True, "apps": [{"title": "Chrome", "process": "c"}]}))


class QueueStopTests(unittest.TestCase):
    def setUp(self):
        self.old_req = pc_agent._req

    def tearDown(self):
        pc_agent._req = self.old_req

    def test_queue_stopped_stopped_ids_shape(self):
        pc_agent._req = lambda m, p, b=None, timeout=60: {
            "queue": [], "stopped_ids": [7, 9]}
        self.assertTrue(bridge._queue_stopped(7))
        self.assertTrue(bridge._queue_stopped("9"))
        self.assertFalse(bridge._queue_stopped(8))

    def test_queue_stopped_row_shape(self):
        pc_agent._req = lambda m, p, b=None, timeout=60: {
            "queue": [{"id": 7, "status": "stopped"}]}
        self.assertTrue(bridge._queue_stopped(7))

    def test_check_queue_once_stops_running_job(self):
        job = bridge._new_job("Chrome kholo", source="remote-phone",
                              queue_id=77)
        job["status"] = "running"

        def fake_req(method, path, body=None, timeout=60):
            if path == "/queue":
                return {"queue": [], "stopped_ids": [77]}
            return {"ok": True, "files": []}
        pc_agent._req = fake_req
        bridge._check_queue_once()
        self.assertTrue(job["_stop_event"].is_set())

    def test_approval_wait_phone_stop_se_rukay(self):
        job = bridge._new_job("message bhejo", source="remote-phone",
                              queue_id=78)
        pc_agent._req = lambda m, p, b=None, timeout=60: (
            {"queue": [], "stopped_ids": [78]} if p == "/queue"
            else {"ok": True})
        ask = bridge._make_approval_callback(job)
        result = {}
        t = threading.Thread(
            target=lambda: result.update(ok=ask("Send dabana hai?")),
            daemon=True)
        t.start()
        t.join(5)
        self.assertFalse(t.is_alive(), "approval wait stop par atka raha")
        self.assertFalse(result["ok"])
        self.assertTrue(job["_stop_event"].is_set())


class ApprovalConsumptionTests(unittest.TestCase):
    def setUp(self):
        self.old_req = pc_agent._req
        self.updates = []
        self.row = {"id": 88, "status": "awaiting_approval",
                    "approval": None, "approval_round": None}
        self.update_fails = False

        def fake_req(method, path, body=None, timeout=60):
            if path == "/queue/update":
                self.updates.append(dict(body or {}))
                if self.update_fails:
                    raise RuntimeError("queue update fail")
                # Worker naya round shuru kar ke purani approval saaf
                # karta hai (contract); round echo bhi deta hai.
                self.row["approval"] = None
                self.row["approval_round"] = (body or {}).get(
                    "approval_round")
                return {"ok": True}
            if path == "/queue":
                return {"queue": [dict(self.row)]}
            return {"ok": True}
        pc_agent._req = fake_req

    def tearDown(self):
        pc_agent._req = self.old_req

    def _ask_in_thread(self, job, question):
        ask = bridge._make_approval_callback(job)
        result = {}
        t = threading.Thread(
            target=lambda: result.update(ok=ask(question)), daemon=True)
        t.start()
        return t, result

    def test_phone_approval_round_match_par_chale(self):
        job = bridge._new_job("message bhejo", source="remote-phone",
                              queue_id=88)
        t, result = self._ask_in_thread(job, "Send dabana hai?")
        deadline = time.time() + 5
        while not self.updates and time.time() < deadline:
            time.sleep(0.05)
        self.assertTrue(self.updates, "queue update gaya hi nahi")
        self.assertTrue(self.updates[0].get("approval_round"),
                        "approval round identity bhejni chahiye")
        self.row["approval"] = "approved"
        t.join(5)
        self.assertFalse(t.is_alive())
        self.assertTrue(result["ok"])

    def test_purani_approval_aglay_step_par_na_lagay(self):
        job = bridge._new_job("message bhejo", source="remote-phone",
                              queue_id=88)
        # Pehli approval mil gayi aur consume ho gayi.
        t, result = self._ask_in_thread(job, "Send dabana hai?")
        deadline = time.time() + 5
        while not self.updates and time.time() < deadline:
            time.sleep(0.05)
        self.row["approval"] = "approved"
        t.join(5)
        self.assertTrue(result["ok"])
        # Doosra sensitive step: queue update fail, row par purani
        # approved pari hai. Ye dobara istemal nahi honi chahiye.
        self.update_fails = True
        t2, result2 = self._ask_in_thread(job, "Pay dabana hai?")
        t2.join(1.6)
        self.assertTrue(t2.is_alive(),
                        "purani approval doosray step par lag gayi")
        job["_stop_event"].set()
        t2.join(5)
        self.assertFalse(result2["ok"])

    def test_ghalat_round_approval_na_lagay(self):
        job = bridge._new_job("message bhejo", source="remote-phone",
                              queue_id=88)
        t, result = self._ask_in_thread(job, "Send dabana hai?")
        deadline = time.time() + 5
        while not self.updates and time.time() < deadline:
            time.sleep(0.05)
        self.row["approval"] = "approved"
        self.row["approval_round"] = "purana-round"
        t.join(1.6)
        self.assertTrue(t.is_alive(), "ghalat round ki approval lag gayi")
        job["_stop_event"].set()
        t.join(5)
        self.assertFalse(result["ok"])


class ClickTextForegroundTests(unittest.TestCase):
    ITEMS = [
        {"name": "OK", "x": 10, "y": 10, "window_handle": 111,
         "left": 0, "top": 0, "right": 20, "bottom": 20},
        {"name": "OK", "x": 500, "y": 500, "window_handle": 222,
         "left": 490, "top": 490, "right": 510, "bottom": 510},
    ]

    def test_foreground_window_pehle(self):
        clicks = []
        r = features.click_text(
            "OK", _items=self.ITEMS,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True},
            _foreground_handle=222)
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(500, 500)])

    def test_hidden_rect_zero_skip(self):
        clicks = []
        items = [
            {"name": "Play", "x": 0, "y": 0, "window_handle": 222,
             "left": 0, "top": 0, "right": 0, "bottom": 0},
            {"name": "Play", "x": 300, "y": 300, "window_handle": 222,
             "left": 290, "top": 290, "right": 310, "bottom": 310},
        ]
        r = features.click_text(
            "Play", _items=items,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True},
            _foreground_handle=222)
        self.assertTrue(r["ok"], r)
        self.assertEqual(clicks, [(300, 300)])

    def test_offscreen_item_skip(self):
        clicks = []
        items = [
            {"name": "Play", "x": 10, "y": 10, "window_handle": 222,
             "left": 0, "top": 0, "right": 20, "bottom": 20,
             "offscreen": True},
            {"name": "Play", "x": 300, "y": 300, "window_handle": 222,
             "left": 290, "top": 290, "right": 310, "bottom": 310},
        ]
        r = features.click_text(
            "Play", _items=items,
            _click=lambda x, y: clicks.append((x, y)) or {"ok": True},
            _foreground_handle=222)
        self.assertEqual(clicks, [(300, 300)])


class ReadUiListTests(unittest.TestCase):
    def test_filter_foreground_first_and_cap(self):
        items = []
        for i in range(600):
            items.append({"name": "bg%d" % i, "x": 10, "y": 10,
                          "window_handle": 111, "left": 0, "top": 0,
                          "right": 20, "bottom": 20})
        for i in range(10):
            items.append({"name": "fg%d" % i, "x": 10, "y": 10,
                          "window_handle": 222, "left": 0, "top": 0,
                          "right": 20, "bottom": 20})
        items.append({"name": "hidden", "x": 0, "y": 0,
                      "window_handle": 222, "left": 0, "top": 0,
                      "right": 0, "bottom": 0})
        items.append({"name": "off", "x": 5, "y": 5,
                      "window_handle": 222, "left": 0, "top": 0,
                      "right": 9, "bottom": 9, "offscreen": True})
        out, truncated = hands._filter_ui_items(items, 222, cap=100)
        names = [i["name"] for i in out]
        self.assertEqual(names[:10], ["fg%d" % i for i in range(10)])
        self.assertNotIn("hidden", names)
        self.assertNotIn("off", names)
        self.assertLessEqual(len(out), 100)
        self.assertTrue(truncated)

    def test_read_ui_list_timeout_hung_app(self):
        class SlowWindow:
            handle = 222

            def window_text(self):
                return "Hung App"

            def process_id(self):
                return 5

            def descendants(self):
                time.sleep(3)
                return []

        class FakeDesktop:
            def windows(self):
                return [SlowWindow()]

        old_win = hands.IS_WINDOWS
        hands.IS_WINDOWS = True
        try:
            start = time.time()
            r = hands.read_ui_list(_desktop=FakeDesktop(), _timeout=0.3)
            elapsed = time.time() - start
        finally:
            hands.IS_WINDOWS = old_win
        self.assertLess(elapsed, 2.0)
        self.assertFalse(r["ok"])
        self.assertIn("waqt", r["error"].lower())


class ApprovalBypassTests(unittest.TestCase):
    def setUp(self):
        self.questions = []
        self.clicks = []
        patchers = [
            mock.patch.object(pc_agent, "read_ui_list",
                              lambda: {"ok": True, "items": []}),
            mock.patch.object(
                features, "click_text",
                lambda text, **k: self.clicks.append(text)
                or {"ok": True}),
            mock.patch.object(
                pc_agent, "click",
                lambda x, y: self.clicks.append((x, y)) or {"ok": True}),
            mock.patch.object(
                pc_agent, "hotkey",
                lambda k: self.clicks.append(("hotkey", k))
                or {"ok": True}),
        ]
        for p in patchers:
            p.start()
            self.addCleanup(p.stop)

    def ask_no(self, q):
        self.questions.append(q)
        return False

    def test_message_se_send_message_approval(self):
        items = [{"name": "Send message", "x": 5, "y": 5,
                  "window_handle": 222, "left": 0, "top": 0,
                  "right": 10, "bottom": 10}]
        r = pc_agent.do_step({"action": "click_text", "detail": "message"},
                             approval_callback=self.ask_no,
                             _ui_items=items,
                             _foreground_window={"handle": 222,
                                                 "title": "Chat",
                                                 "process": "chrome.exe"})
        self.assertFalse(r["ok"])
        self.assertEqual(len(self.questions), 1)
        self.assertIn("Send message", self.questions[0])
        self.assertEqual(self.clicks, [])

    def test_now_se_pay_now_approval(self):
        items = [{"name": "Pay now", "x": 5, "y": 5,
                  "window_handle": 222, "left": 0, "top": 0,
                  "right": 10, "bottom": 10}]
        r = pc_agent.do_step({"action": "click_text", "detail": "now"},
                             approval_callback=self.ask_no,
                             _ui_items=items,
                             _foreground_window={"handle": 222,
                                                 "title": "Shop",
                                                 "process": "chrome.exe"})
        self.assertFalse(r["ok"])
        self.assertEqual(len(self.questions), 1)
        self.assertEqual(self.clicks, [])

    def test_confirm_allow_install_approval(self):
        for label in ("Confirm", "Allow", "Install"):
            self.questions.clear()
            r = pc_agent.do_step(
                {"action": "click_text", "detail": label},
                approval_callback=self.ask_no, _ui_items=[])
            self.assertFalse(r["ok"], label)
            self.assertEqual(len(self.questions), 1, label)
        self.assertEqual(self.clicks, [])

    def test_icon_only_button_coordinate_click_approval(self):
        items = [{"name": "", "type": "Button", "x": 100, "y": 100,
                  "left": 80, "top": 80, "right": 120, "bottom": 120,
                  "window_handle": 222}]
        r = pc_agent.do_step({"action": "click", "detail": "100,100"},
                             approval_callback=self.ask_no,
                             _ui_items=items)
        self.assertFalse(r["ok"])
        self.assertEqual(len(self.questions), 1)
        self.assertEqual(self.clicks, [])

    def test_unnamed_edit_coordinate_click_no_approval(self):
        items = [{"name": "", "type": "Edit", "x": 100, "y": 100,
                  "left": 80, "top": 80, "right": 120, "bottom": 120,
                  "window_handle": 222}]
        r = pc_agent.do_step({"action": "click", "detail": "100,100"},
                             approval_callback=self.ask_no,
                             _ui_items=items)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.questions, [])

    def test_alt_f4_ctrl_w_approval(self):
        for keys in ("alt+f4", "ctrl+w"):
            self.questions.clear()
            r = pc_agent.do_step(
                {"action": "hotkey", "detail": keys},
                approval_callback=self.ask_no,
                _foreground_window={"handle": 222, "title": "Notepad",
                                    "process": "notepad.exe"})
            self.assertFalse(r["ok"], keys)
            self.assertEqual(len(self.questions), 1, keys)
        self.assertEqual(self.clicks, [])

    def test_existing_app_matched_label_approval(self):
        items = [{"name": "Send message", "x": 5, "y": 5,
                  "window_handle": 222, "left": 0, "top": 0,
                  "right": 10, "bottom": 10}]
        r = pc_agent.do_step(
            {"action": "use_existing_app",
             "detail": json.dumps({"app": "Chrome", "op": "click_text",
                                   "text": "message"})},
            approval_callback=self.ask_no, _ui_items=items)
        self.assertFalse(r["ok"])
        self.assertEqual(len(self.questions), 1)


class ScreenshotUploadTests(unittest.TestCase):
    def test_desktop_screenshot_step_phone_upload_nahi(self):
        uploads = []
        old = bridge._upload_screenshot_to_phone
        bridge._upload_screenshot_to_phone = (
            lambda p: uploads.append(p) or {"id": 1, "kind": "screenshot"})
        try:
            job = run_job_with_plan(
                {"steps": [{"action": "screenshot",
                            "detail": "shot.png"}],
                 "reply": "Screenshot le liya"},
                do_step=lambda step, approval_callback=None,
                stop_event=None: {"ok": True, "path": "shot.png"})
        finally:
            bridge._upload_screenshot_to_phone = old
        self.assertEqual(job["status"], "done")
        self.assertEqual(uploads, [])

    def test_phone_screen_command_upload_hota_hai(self):
        uploads = []
        old = (bridge._upload_screenshot_to_phone, pc_agent._req,
               pc_agent.do_step)
        bridge._upload_screenshot_to_phone = (
            lambda p: uploads.append(p)
            or {"id": 9, "name": "pc-screen.jpg", "kind": "screenshot"})
        pc_agent._req = lambda m, p, b=None, timeout=60: {"ok": True}
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: {"ok": True, "path": "shot.png"}
        try:
            job = bridge._new_job(bridge.SCREEN_COMMAND,
                                  source="remote-phone", queue_id=3)
            bridge._run_job(job)
        finally:
            (bridge._upload_screenshot_to_phone, pc_agent._req,
             pc_agent.do_step) = old
        self.assertEqual(job["status"], "done")
        self.assertEqual(len(uploads), 1)


class EditFileApprovalTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "notes.txt")
        with open(self.path, "w", encoding="utf-8") as fh:
            fh.write("purana asal content")
        self.old_ui = pc_agent.read_ui_list
        pc_agent.read_ui_list = lambda: {"ok": True, "items": []}
        self.addCleanup(setattr, pc_agent, "read_ui_list", self.old_ui)
        self.questions = []

    def test_edit_bina_old_overwrite_approval_lazmi(self):
        detail = json.dumps({"path": self.path, "content": "naya"})
        r = pc_agent.do_step(
            {"action": "edit_file", "detail": detail},
            approval_callback=lambda q: self.questions.append(q) or False)
        self.assertFalse(r["ok"])
        self.assertEqual(len(self.questions), 1)
        with open(self.path, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), "purana asal content")

    def test_edit_bina_old_approval_par_overwrite(self):
        detail = json.dumps({"path": self.path, "content": "naya"})
        r = pc_agent.do_step(
            {"action": "edit_file", "detail": detail},
            approval_callback=lambda q: True)
        self.assertTrue(r["ok"], r)
        with open(self.path, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), "naya")

    def test_edit_old_ke_saath_approval_nahi(self):
        detail = json.dumps({"path": self.path, "old": "purana",
                             "new": "naya"})
        r = pc_agent.do_step(
            {"action": "edit_file", "detail": detail},
            approval_callback=lambda q: self.questions.append(q) or False)
        self.assertTrue(r["ok"], r)
        self.assertEqual(self.questions, [])


class FakeUser32:
    OVERLAY = 900
    MAIN = 901
    CHROME = 102

    def __init__(self):
        self.foreground = self.CHROME
        self.visible = {self.OVERLAY: False}
        self.styles = {self.OVERLAY: 0}
        self.focus_calls = []

    def FindWindowW(self, _cls, title):
        if title == control_overlay.OVERLAY_TITLE:
            return self.OVERLAY
        if title == "PC Agent":
            return self.MAIN
        return 0

    def IsWindowVisible(self, hwnd):
        return bool(self.visible.get(hwnd, True))

    def ShowWindow(self, hwnd, cmd):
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


class FocusAfterApprovalTests(unittest.TestCase):
    def setUp(self):
        self.fake = FakeUser32()
        self.old = control_overlay._user32
        control_overlay._user32 = lambda: self.fake
        control_overlay._reset_state()

    def tearDown(self):
        control_overlay._reset_state()
        control_overlay._user32 = self.old

    def test_approval_ke_baad_typing_asal_window_mein(self):
        self.fake.foreground = FakeUser32.CHROME
        control_overlay.pin_approval_target()
        # User ne Approve PC Agent window mein dabaya.
        self.fake.foreground = FakeUser32.MAIN
        with control_overlay.agent_input(kind="keyboard"):
            self.assertEqual(self.fake.foreground, FakeUser32.CHROME)

    def test_keyboard_input_overlay_par_blocked(self):
        self.fake.foreground = FakeUser32.OVERLAY
        with self.assertRaises(control_overlay.InputBlockedError):
            with control_overlay.agent_input(kind="keyboard"):
                pass

    def test_remember_foreground_own_window_nahi(self):
        self.fake.foreground = FakeUser32.MAIN
        control_overlay.remember_foreground()
        self.assertIsNone(control_overlay._state["target_hwnd"])


class WindowsStateTests(unittest.TestCase):
    def test_dpi_linux_noop(self):
        if hands.IS_WINDOWS:
            self.skipTest("Windows par asal DPI set hota hai")
        self.assertIsNone(hands.ensure_dpi_awareness())

    def test_dpi_context_fake(self):
        calls = []

        class FakeUser32Dpi:
            def SetProcessDpiAwarenessContext(self, ctx):
                calls.append(ctx)
                return True

        fake_ctypes = types.SimpleNamespace(
            windll=types.SimpleNamespace(user32=FakeUser32Dpi()))
        mode = hands.ensure_dpi_awareness(_ctypes=fake_ctypes,
                                          _is_windows=True)
        self.assertEqual(mode, "per-monitor-v2")
        self.assertEqual(calls, [-4])

    def test_dpi_shcore_fallback(self):
        class FakeUser32NoCtx:
            pass

        class FakeShcore:
            def SetProcessDpiAwareness(self, level):
                return 0  # S_OK

        fake_ctypes = types.SimpleNamespace(windll=types.SimpleNamespace(
            user32=FakeUser32NoCtx(), shcore=FakeShcore()))
        mode = hands.ensure_dpi_awareness(_ctypes=fake_ctypes,
                                          _is_windows=True)
        self.assertEqual(mode, "per-monitor")

    def test_input_block_reason_elevated_uac_lock(self):
        self.assertIn("admin", hands.input_block_reason(
            "notepad.exe", 0x3000, 0x2000).lower())
        self.assertIn("uac", hands.input_block_reason(
            "consent.exe", 0x4000, 0x2000).lower())
        self.assertIn("lock", hands.input_block_reason(
            "LogonUI.exe", 0x4000, 0x2000).lower())
        self.assertIsNone(hands.input_block_reason(
            "notepad.exe", 0x2000, 0x2000))

    def test_type_elevated_par_saaf_fail(self):
        fake = types.ModuleType("pyautogui")
        fake.calls = []
        fake.typewrite = lambda t, interval=0: fake.calls.append(t)
        old_mod = sys.modules.get("pyautogui")
        old_win = hands.IS_WINDOWS
        sys.modules["pyautogui"] = fake
        hands.IS_WINDOWS = True
        try:
            with mock.patch.object(
                    hands, "_foreground_block_reason",
                    lambda: "Yaar samne wali window admin (elevated) "
                            "hai, Windows mera input wahan nahi "
                            "janay dega."):
                with self.assertRaises(RuntimeError) as ctx:
                    hands.type_text("salam")
        finally:
            hands.IS_WINDOWS = old_win
            if old_mod is None:
                sys.modules.pop("pyautogui", None)
            else:
                sys.modules["pyautogui"] = old_mod
        self.assertIn("admin", str(ctx.exception).lower())
        self.assertEqual(fake.calls, [])

    def test_screenshot_all_screens(self):
        saved = []

        class FakeImg:
            size = (3840, 1080)

            def save(self, path):
                saved.append(path)
                with open(path, "wb") as fh:
                    fh.write(b"png")

        old_win = hands.IS_WINDOWS
        hands.IS_WINDOWS = True
        try:
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "shot.png")
                r = hands.screenshot(
                    path, _grab=lambda all_screens=False: FakeImg())
        finally:
            hands.IS_WINDOWS = old_win
        self.assertTrue(r["ok"])
        self.assertTrue(r["all_screens"])

    def test_screenshot_primary_only_note(self):
        class FakeImg:
            size = (1920, 1080)

            def save(self, path):
                with open(path, "wb") as fh:
                    fh.write(b"png")

        fake = types.ModuleType("pyautogui")
        fake.screenshot = lambda: FakeImg()
        old_mod = sys.modules.get("pyautogui")
        old_win = hands.IS_WINDOWS
        sys.modules["pyautogui"] = fake
        hands.IS_WINDOWS = True
        try:
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "shot.png")

                def boom(all_screens=False):
                    raise RuntimeError("all_screens nahi chala")
                r = hands.screenshot(path, _grab=boom)
        finally:
            hands.IS_WINDOWS = old_win
            if old_mod is None:
                sys.modules.pop("pyautogui", None)
            else:
                sys.modules["pyautogui"] = old_mod
        self.assertTrue(r["ok"])
        self.assertFalse(r["all_screens"])
        self.assertIn("primary", r["note"].lower())


class VisionHonestyTests(unittest.TestCase):
    def test_ui_list_fail_par_screenshot_nahi_jata(self):
        called = []
        with mock.patch.object(
                hands, "read_ui_list",
                side_effect=RuntimeError("UI list band hai")):
            out = vision.ask_vision(
                "describe",
                _capture=lambda: called.append(1) or ("Zm9v", 800, 600),
                _req=lambda *a, **k: called.append(2) or {"ok": True})
        self.assertFalse(out["ok"])
        self.assertEqual(called, [])

    def test_low_confidence_locate_found_nahi(self):
        out = vision.ask_vision(
            "locate", target="play",
            _capture=lambda: ("Zm9v", 1000, 1000),
            _req=lambda m, p, b=None, timeout=60: {
                "ok": True, "found": True, "x": 500, "y": 500,
                "label": "Play", "confidence": 0.2},
            _ui_items=[])
        self.assertTrue(out["ok"])
        self.assertFalse(out["found"])

    def test_x_1000_screen_se_bahar_nahi(self):
        out = vision.ask_vision(
            "locate", target="play",
            _capture=lambda: ("Zm9v", 1920, 1080),
            _req=lambda m, p, b=None, timeout=60: {
                "ok": True, "found": True, "x": 1000, "y": 1000,
                "label": "Play", "confidence": 0.9},
            _ui_items=[])
        self.assertLess(out["x"], 1920)
        self.assertLess(out["y"], 1080)

    def test_virtual_screen_origin_offset(self):
        out = vision.ask_vision(
            "locate", target="play",
            _capture=lambda: ("Zm9v", 3840, 1080, (-1920, 0)),
            _req=lambda m, p, b=None, timeout=60: {
                "ok": True, "found": True, "x": 250, "y": 500,
                "label": "Play", "confidence": 0.9},
            _ui_items=[])
        self.assertEqual(out["x"], -1920 + 960)
        self.assertEqual(out["y"], 540)


class VisionIconApprovalTests(unittest.TestCase):
    def test_bina_label_icon_vision_click_approval(self):
        job = bridge._new_job("play dabao")
        old = (bridge.vision.ask_vision, pc_agent.do_step)
        bridge.vision.ask_vision = lambda mode, question="", \
            target="": {"ok": True, "found": True, "x": 10, "y": 10,
                        "label": "", "sensitive": False}
        clicks = []
        pc_agent.do_step = lambda step, approval_callback=None, \
            stop_event=None: clicks.append(step) or {"ok": True}
        try:
            out = bridge._vision_locate_click(
                job, {"action": "click_text", "detail": "play"},
                ask=lambda q: False)
        finally:
            bridge.vision.ask_vision, pc_agent.do_step = old
        self.assertFalse(out["ok"])
        self.assertEqual(clicks, [])


class WorkerContractIntegrationTests(unittest.TestCase):
    """Hissa B (Worker) aur C (backend) ke contract ka jod."""

    def test_stopped_queue_ids_aur_expired_rows(self):
        reply = {"queue": [{"id": 7, "status": "expired"}],
                 "stopped_queue_ids": [5], "expired_queue_ids": [7]}
        self.assertEqual(bridge._stopped_ids_from_reply(reply),
                         {"5", "7"})

    def test_queue_update_approval_id_bhi_bhejta(self):
        sent = {}
        old = pc_agent._req
        pc_agent._req = lambda m, path, body=None, timeout=60: \
            sent.update(body or {}) or {"ok": True}
        try:
            bridge._queue_update(9, "awaiting_approval",
                                 approval_question="Send dabaoon?",
                                 approval_round="job:1:abcd")
        finally:
            pc_agent._req = old
        self.assertEqual(sent["approval_id"], "job:1:abcd")
        self.assertEqual(sent["approval_round"], "job:1:abcd")

    def test_snapshot_ghalat_approval_id_wali_approval_nahi_leti(self):
        old = pc_agent._req
        pc_agent._req = lambda m, path, body=None, timeout=60: {
            "queue": [{"id": 9, "status": "running",
                       "approval": "approved",
                       "approval_id": "purana-round"}]}
        try:
            stopped, approval = bridge._queue_snapshot(9, "naya-round")
        finally:
            pc_agent._req = old
        self.assertFalse(stopped)
        self.assertIsNone(approval)


if __name__ == "__main__":
    unittest.main()
