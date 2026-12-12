"""Mouse/keyboard asal istemal (user shikayat 2026-12-13): click se
pehle cursor narmi se wahan jaye (teleport nahi), typing nazar aye,
GUI step fail ho to doosra tareeqa try ho, hassas/type par retry nahi.
"""
import os
import sys
import types
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

import bridge  # noqa: E402
import hands  # noqa: E402


class FakePyAutoGui(types.ModuleType):
    def __init__(self):
        super().__init__("pyautogui")
        self.calls = []
        self.easeInOutQuad = object()

    def position(self):
        return (0, 0)

    def moveTo(self, x, y, duration=0, tween=None):
        self.calls.append(("moveTo", x, y, duration, tween))

    def click(self, *args):
        self.calls.append(("click",) + args)

    def rightClick(self, *args):
        self.calls.append(("rightClick",) + args)

    def doubleClick(self, *args):
        self.calls.append(("doubleClick",) + args)

    def scroll(self, amount):
        self.calls.append(("scroll", amount))

    def typewrite(self, text, interval=0):
        self.calls.append(("typewrite", text, interval))


class GlideTests(unittest.TestCase):
    def setUp(self):
        self.fake = FakePyAutoGui()
        self._old_mod = sys.modules.get("pyautogui")
        self._old_win = hands.IS_WINDOWS
        sys.modules["pyautogui"] = self.fake
        hands.IS_WINDOWS = True

    def tearDown(self):
        hands.IS_WINDOWS = self._old_win
        if self._old_mod is None:
            sys.modules.pop("pyautogui", None)
        else:
            sys.modules["pyautogui"] = self._old_mod

    def test_click_glides_first_no_teleport(self):
        hands.click(900, 500)
        move, click = self.fake.calls
        self.assertEqual(move[0], "moveTo")
        self.assertEqual(move[1:3], (900, 500))
        self.assertGreaterEqual(move[3], 0.08,
                                "teleport nahi, harkat nazar aye")
        self.assertLessEqual(move[3], 0.25,
                             "asal bande jaisi tez, sust nahi")
        self.assertIsNotNone(move[4], "naram tween")
        self.assertEqual(click, ("click",),
                         "click maujooda jagah par, teleport nahi")

    def test_right_double_scroll_move_all_glide(self):
        hands.right_click(100, 100)
        hands.double_click(200, 200)
        hands.scroll(-3, 300, 300)
        hands.move_mouse(400, 400)
        moves = [c for c in self.fake.calls if c[0] == "moveTo"]
        self.assertEqual(len(moves), 4)
        self.assertTrue(all(0.08 <= m[3] <= 0.25 for m in moves))
        self.assertIn(("rightClick",), self.fake.calls)
        self.assertIn(("doubleClick",), self.fake.calls)
        self.assertIn(("scroll", -3), self.fake.calls)

    def test_typing_visible_rate_and_chunks(self):
        result = hands.type_text("x" * 250)
        self.assertTrue(result["ok"])
        writes = [c for c in self.fake.calls if c[0] == "typewrite"]
        self.assertEqual([len(w[1]) for w in writes], [100, 100, 50])
        self.assertTrue(all(0.012 <= w[2] <= 0.018 for w in writes),
                        "asal bande jaisi tez typing, sust nahi")


class GuiRecoveryTests(unittest.TestCase):
    def test_not_found_click_text_retryable(self):
        step = {"action": "click_text", "detail": "Save"}
        result = {"ok": False,
                  "error": "Screen par 'Save' naam ka item nahi mila"}
        self.assertTrue(bridge._gui_retryable(step, result))

    def test_sensitive_and_type_never_retry(self):
        self.assertFalse(bridge._gui_retryable(
            {"action": "click_text", "detail": "Send"},
            {"ok": False, "error": "nahi mila"}))
        self.assertFalse(bridge._gui_retryable(
            {"action": "type", "detail": "hello"},
            {"ok": False, "error": "nahi mila"}))
        self.assertFalse(bridge._gui_retryable(
            {"action": "use_existing_app",
             "detail": '{"app":"Chrome","op":"type","text":"hi"}'},
            {"ok": False, "error": "samne nahi rahi"}))

    def test_recovery_rereads_screen_then_retries(self):
        seen = []

        def do_step(step, approval_callback=None, stop_event=None):
            seen.append(step["action"])
            if step["action"] == "screen_understand":
                return {"ok": True, "count": 3}
            return {"ok": True, "clicked": {"name": "Save"}}

        result, tried = bridge._gui_recovery(
            {"action": "click_text", "detail": "Save"},
            ask=None, stop_event=None, do_step=do_step)
        self.assertTrue(tried)
        self.assertTrue(result["ok"])
        self.assertEqual(seen, ["screen_understand", "click_text"])

    def test_recovery_failure_is_honest(self):
        def do_step(step, approval_callback=None, stop_event=None):
            if step["action"] == "screen_understand":
                return {"ok": True}
            return {"ok": False, "error": "item nahi mila"}

        result, tried = bridge._gui_recovery(
            {"action": "click_text", "detail": "Save"},
            ask=None, stop_event=None, do_step=do_step)
        self.assertTrue(tried)
        self.assertFalse(result["ok"])


if __name__ == "__main__":
    unittest.main()
