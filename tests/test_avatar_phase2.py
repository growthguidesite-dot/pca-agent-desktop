"""Phase 2 VRoid avatar: vendor pin, CSP, bundle, state->expression.

Model file (src/assets/avatar/dost.vrm) abhi official login ki wajah se
nahi mili (us folder ka README dekho). Model maujood ho to ye test usay
inspect karke size/triangles/expressions bhi verify karta hai; na ho to
fallback ka saaf note lazmi hai, nakli 3D dawa nahi.
"""
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import ui_bundle  # noqa: E402

VENDOR_HASHES = {
    "vendor/three.module.min.js":
        "e2b5ee6bccd38fd6d8a2428546b83c5f2426d84b152ef82be8055556e3b40eb6",
    "vendor/three.core.min.js":
        "61ba0df005b05991361d040d8ff670e1aadfd0ce7aeebd1fdb0725957a8957de",
    "vendor/three-vrm.module.min.js":
        "461425635022d4aa198911fcfa2a3ef6d38b1b2c8e91caa37b8fc8f1a10d6512",
    "vendor/addons/loaders/GLTFLoader.js":
        "67ac5551fdafa6e349bd80c8f8e5e39c136d6b2fb1ad647db9abb21dc86f9e4a",
    "vendor/addons/utils/BufferGeometryUtils.js":
        "fda7e946b8e0b5ab39b779206589e7a1079a22eb24efb89d7223e03fdfb1f751",
    "vendor/addons/utils/SkeletonUtils.js":
        "0761b1e003917b215d25dd81439d854b36034b5a57ce84c2cfe3b02428d7b253",
}

NODE_SCRIPT = r"""
const fs = require("fs");
const stage = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
  querySelector() { return null; } };
global.window = global;
global.document = { readyState: "complete",
  body: { getAttribute() { return "balanced"; } },
  querySelector(sel) { return sel === "#avatarStage" ? stage : null; },
  addEventListener() {} };
global.MutationObserver = class { observe() {} };
eval(fs.readFileSync(process.argv[1], "utf8"));
const A = window.PCAgentAvatarState;
for (const s of A.STATES) {
  const e = A.expressionFor(s);
  for (const [k, v] of Object.entries(e)) {
    if (!["happy","angry","sad","relaxed","surprised"].includes(k))
      throw new Error(s + " mein ajeeb expression " + k);
    if (!(v > 0 && v <= 1)) throw new Error(s + " weight hadd se bahar");
  }
}
if (A.expressionFor("done").happy !== 0.7) throw new Error("done happy");
if (Object.keys(A.expressionFor("koi-state")).length !== 0)
  throw new Error("unknown state khaali expression de");
const copy = A.expressionFor("done"); copy.happy = 0;
if (A.expressionFor("done").happy !== 0.7)
  throw new Error("expressionFor copy de, asal map na badle");
console.log("avatar expression behavior OK");
"""


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class AvatarPhase2Tests(unittest.TestCase):
    def test_expression_behavior(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node maujood nahi")
        out = subprocess.run(
            [node, "-e", NODE_SCRIPT,
             os.path.join(ROOT, "src", "avatar-state.js")],
            capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("behavior OK", out.stdout)

    def test_avatar3d_syntax(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node maujood nahi")
        with tempfile.TemporaryDirectory() as tmp:
            probe = os.path.join(tmp, "avatar3d.mjs")
            shutil.copy(os.path.join(ROOT, "src", "avatar3d.js"), probe)
            out = subprocess.run([node, "--check", probe],
                                 capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_vendor_pinned_and_licensed(self):
        for rel, want in VENDOR_HASHES.items():
            path = os.path.join(ROOT, "src", rel)
            self.assertTrue(os.path.exists(path), rel)
            with open(path, "rb") as f:
                self.assertEqual(hashlib.sha256(f.read()).hexdigest(), want,
                                 rel + " pin se badal gaya")
        for lic in ("LICENSE.three.txt", "LICENSE.three-vrm.txt"):
            self.assertIn("MIT", read("src", "vendor", lic))
        readme = read("src", "vendor", "README.md")
        self.assertIn("0.180.0", readme)
        self.assertIn("3.6.1", readme)

    def test_no_cdn_anywhere_in_avatar_path(self):
        html = read("src", "index.html")
        self.assertIn('"three":"./vendor/three.module.min.js"', html)
        self.assertIn('"@pixiv/three-vrm":"./vendor/three-vrm.module.min.js"',
                      html)
        self.assertIn('type="module" src="avatar3d.js"', html)
        self.assertIn('id="avatarCanvas"', html)
        for marker in ('id="btnCallToggle"', 'id="callLog"',
                       'id="callVoice"'):
            self.assertIn(marker, html)
        js = read("src", "avatar3d.js")
        self.assertNotIn("http://", js)
        self.assertNotIn("https://", js)

    def test_csp_allows_only_local_model(self):
        conf = json.loads(read("src-tauri", "tauri.conf.json"))
        csp = conf["app"]["security"]["csp"]
        connect = [p for p in csp.split(";")
                   if p.strip().startswith("connect-src")][0]
        self.assertIn("'self'", connect)
        self.assertIn("pcui:", connect)
        self.assertNotIn("https://", connect.replace(
            "wss://generativelanguage.googleapis.com", ""))
        img = [p for p in csp.split(";")
               if p.strip().startswith("img-src")][0]
        self.assertIn("blob:", img)
        script = [p for p in csp.split(";")
                  if p.strip().startswith("script-src")][0]
        self.assertNotIn("http", script.replace("http://pcui.localhost", ""))

    def test_bundle_has_avatar_js_not_vendor_or_model(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = ui_bundle.build_bundle(1, "0.2.7", 1, tmp)
        files = manifest["files"]
        self.assertIn("avatar3d.js", files)
        self.assertIn("avatar-state.js", files)
        for name in files:
            self.assertFalse(name.startswith("vendor/"), name)
            self.assertFalse(name.endswith(".vrm"), name)
            self.assertNotEqual(name, "indicator.html")

    def test_model_slot_honest(self):
        model = os.path.join(ROOT, "src", "assets", "avatar", "dost.vrm")
        readme = read("src", "assets", "avatar", "README.md")
        self.assertIn("CC0", readme)
        self.assertIn("Sakurada Fumiriya", readme)
        if not os.path.exists(model):
            # Login ki wajah se file nahi: wajah likhi ho, fallback saaf ho.
            self.assertIn("401", readme)
            self.assertIn("fallback orb hai, asal 3D nahi",
                          read("src", "index.html"))
            return
        with open(model, "rb") as f:
            data = f.read()
        self.assertEqual(data[:4], b"glTF", "VRM glTF binary hona chahiye")
        json_len = struct.unpack("<I", data[12:16])[0]
        gltf = json.loads(data[20:20 + json_len])
        ext = gltf.get("extensions", {})
        self.assertTrue("VRM" in ext or "VRMC_vrm" in ext,
                        "VRM extension nahi mila")
        triangles = 0
        for mesh in gltf.get("meshes", []):
            for prim in mesh.get("primitives", []):
                idx = prim.get("indices")
                if idx is not None:
                    triangles += gltf["accessors"][idx]["count"] // 3
        self.assertGreater(triangles, 1000)
        self.assertLess(triangles, 60000,
                        "Dell Latitude 5300 ke liye model bohat bhari hai")
        print(f"dost.vrm {len(data)} bytes, {triangles} triangles")


if __name__ == "__main__":
    unittest.main()
