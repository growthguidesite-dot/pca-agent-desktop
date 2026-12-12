"""Khwahishen / self-expression: desktop wiring + feature gaps doc.

Asal nizam Worker par hai (worker tests); yahan sirf ye sabit hota hai
ke desktop app fehrist dikhati hai, mana/poori aur khud jaiza Worker
tak jata hai, aur reh gayi features ki fehrist docs mein maujood hai.
"""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class WishesWiringTests(unittest.TestCase):
    def test_desktop_ui_and_proxy(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        bridge = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        self.assertIn("Meri khwahishen", html)
        self.assertIn('id="wishlist"', html)
        self.assertIn('id="btnWishReview"', html)
        self.assertIn("/api/wishes", js)
        self.assertIn("Abhi nahi", js)
        self.assertIn("Poori ho gayi", js)
        self.assertIn("dobara zor nahi", js)
        self.assertIn('"/api/wishes"', bridge)
        self.assertIn('"/wishes"', bridge)

    def test_feature_gaps_doc(self):
        doc = (ROOT / "docs" / "FEATURE_GAPS.md").read_text(encoding="utf-8")
        for gap in ("Screen vision", "Smooth live screen", "Wapzen",
                    "Urdu script", "Gehri web research", "code signing",
                    "Push notifications", "Per-device", "Mobile app",
                    "Clean Windows"):
            self.assertIn(gap, doc)
        self.assertIn("Ban gaya", doc)
        self.assertIn("Reh gaya", doc)


if __name__ == "__main__":
    unittest.main()
