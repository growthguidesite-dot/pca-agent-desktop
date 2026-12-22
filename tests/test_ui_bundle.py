"""Remote UI bundle: hash verify, mismatch reject, kill switch."""
import copy
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import ui_bundle  # noqa: E402


class UiBundleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.manifest = ui_bundle.build_bundle(1, "0.2.2", 1, self.tmp.name)
        with open(os.path.join(self.tmp.name, "bundle.zip"), "rb") as f:
            self.bundle = f.read()

    def tearDown(self):
        self.tmp.cleanup()

    def test_valid_bundle_verifies(self):
        self.assertEqual(ui_bundle.verify_bundle(self.manifest, self.bundle), [])

    def test_indicator_never_in_bundle(self):
        self.assertNotIn("indicator.html", self.manifest["files"])

    def test_avatar_phase1_files_in_bundle(self):
        # Phase 1 avatar stage remote design ke saath bhi jaye, warna
        # index.html avatar.css/state dhoondhegi aur nahi milega.
        self.assertIn("avatar-state.js", self.manifest["files"])
        self.assertIn("avatar.css", self.manifest["files"])

    def test_tampered_bundle_rejected(self):
        bad = self.bundle[:-10] + b"XXXXXXXXXX"
        self.assertTrue(ui_bundle.verify_bundle(self.manifest, bad))

    def test_tampered_manifest_hash_rejected(self):
        m = copy.deepcopy(self.manifest)
        m["files"]["index.html"]["sha256"] = "0" * 64
        self.assertTrue(ui_bundle.verify_bundle(m, self.bundle))

    def test_kill_switch_rejected(self):
        m = copy.deepcopy(self.manifest)
        m["disabled"] = True
        errors = ui_bundle.verify_bundle(m, self.bundle)
        self.assertTrue(any("disabled" in e for e in errors))

    def test_reproducible_hash(self):
        with tempfile.TemporaryDirectory() as other:
            again = ui_bundle.build_bundle(1, "0.2.2", 1, other)
        self.assertEqual(again["bundle"]["sha256"], self.manifest["bundle"]["sha256"])


if __name__ == "__main__":
    unittest.main()
