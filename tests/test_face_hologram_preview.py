import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class FaceHologramPreviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "preview/face-hologram.html").read_text(encoding="utf-8")

    def test_only_head_mesh_particles(self):
        self.assertIn("AvatarHead", self.html)
        self.assertIn("cy<1.555", self.html)
        for body in ("AvatarBody", "outfit_top", "outfit_bottom", "outfit_shoes"):
            self.assertNotIn(body, self.html)

    def test_particle_profiles_and_fallback(self):
        self.assertIn("high:18000", self.html)
        self.assertIn("balanced:9000", self.html)
        self.assertIn("low:0", self.html)
        self.assertIn("fallback orb", self.html)

    def test_states_and_mouth_morphs(self):
        for state in ("idle", "listening", "thinking", "speaking"):
            self.assertIn(state, self.html)
        self.assertIn('morph("aa")', self.html)
        self.assertIn('morph("jawOpen")', self.html)
        self.assertIn('morph("eyeBlinkLeft")', self.html)

    def test_preview_not_app_default(self):
        app = (ROOT / "src/app.html").read_text(encoding="utf-8")
        self.assertNotIn("face-hologram", app)

    def test_screenshot_and_licence_exist(self):
        shot = ROOT / "screenshots/face-hologram-preview.png"
        if shot.exists():  # screenshot binary repo mein nahi jata (CI checkout)
            self.assertGreater(shot.stat().st_size, 50_000)
        licence = (ROOT / "preview/models/LICENSE-vtubeme.md").read_text(encoding="utf-8")
        self.assertIn("CC BY 4.0", licence)


if __name__ == "__main__":
    unittest.main()
