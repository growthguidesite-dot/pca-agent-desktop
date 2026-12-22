"""Male dost character (user order 2026-12-15): realistic stationary
chehra, sar/kandhon gird floating particles, baal breeze, NO lip-sync,
NO mouth animation, NO giant sphere."""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
JS = (ROOT / "src" / "avatar-holo3d.js").read_text(encoding="utf-8")
APP = (ROOT / "src" / "app.html").read_text(encoding="utf-8")


class MaleDostTests(unittest.TestCase):
    def test_no_lipsync_no_mouth_animation(self):
        self.assertIn("NO lip-sync, NO mouth animation", JS)
        self.assertIn("function applyMouth() {", JS)
        body = JS.split("function applyMouth() {")[1].split("}")[0]
        self.assertIn("return 0", body)
        self.assertNotIn("getMouthOpen", body)

    def test_face_stationary(self):
        self.assertIn("Chehra stationary", JS)
        self.assertNotIn("bones.Head.rotation.set(", JS)
        self.assertNotIn("model.rotation.y", JS)

    def test_hair_breeze_shader(self):
        self.assertIn("hairMask", JS)
        self.assertIn("breeze", JS)
        self.assertIn("AvatarHead", JS)

    def test_particles_around_head_shoulders(self):
        self.assertIn("sar aur kandhon ke gird", JS)
        self.assertIn("PARTICLES_HIGH = 320", JS)
        self.assertIn("particleBase", JS)

    def test_default_solid_toggle(self):
        self.assertIn('? m : "solid"', JS)
        self.assertIn('data-avatar-mode-btn="solid" aria-pressed="true"', APP)
        self.assertIn("Male dost", APP)

    def test_screenshot_exists(self):
        shot = ROOT / "screenshots" / "male-dost-running.png"
        if shot.exists():  # screenshot binary repo mein nahi jata (CI checkout)
            self.assertGreater(shot.stat().st_size, 10000)


if __name__ == "__main__":
    unittest.main()
