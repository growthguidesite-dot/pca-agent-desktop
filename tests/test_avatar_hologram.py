"""Female hologram preview prototype: state profiles, lipsync logic,
bundle coverage, model blendshapes. App default mein ON nahi hai —
preview approve honay ke baad hi lagega."""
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

NODE_SCRIPT = r"""
const fs = require("fs");
const stage = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
  querySelector() { return null; } };
global.window = global;
global.document = { readyState: "complete",
  body: { getAttribute() { return "balanced"; },
    classList: { contains() { return false; } } },
  querySelector(sel) { return sel === "#avatarStage" ? stage : null; },
  addEventListener() {} };
global.MutationObserver = class { observe() {} };
eval(fs.readFileSync(process.argv[1], "utf8"));
const A = window.PCAgentAvatarState;
const tokens = ["#00D9FF", "#1677FF", "#873CFF", "#00E6A0", "#FFB703",
  "#5F719E"];
for (const s of A.STATES) {
  const p = A.hologramFor(s);
  if (!tokens.includes(p.color)) throw new Error(s + " rang token nahi");
  if (!(p.glow > 0 && p.glow <= 1.2)) throw new Error(s + " glow hadd");
  if (!(p.ring >= 0 && p.ring <= 1.2)) throw new Error(s + " ring hadd");
}
if (A.hologramFor("thinking").color !== "#873CFF")
  throw new Error("thinking purple ho");
if (A.hologramFor("approval").color !== "#FFB703")
  throw new Error("approval amber ho");
if (A.hologramFor("offline").glow >= A.hologramFor("idle").glow)
  throw new Error("offline dim ho");
const copy = A.hologramFor("idle"); copy.glow = 9;
if (A.hologramFor("idle").glow === 9) throw new Error("copy de");
A.setMouthOpen(2); if (A.getMouthOpen() !== 1) throw new Error("clamp upar");
A.setMouthOpen(-1); if (A.getMouthOpen() !== 0) throw new Error("clamp neeche");
A.setMouthOpen("x"); if (A.getMouthOpen() !== 0) throw new Error("NaN zero");

require(process.argv[2]);
const L = window.PCAgentAvatarLipsync;
const silent = new Uint8Array(256).fill(128);
if (L.volumeFromSamples(silent) !== 0) throw new Error("khamoshi zero");
const loud = new Uint8Array(256);
for (let i = 0; i < 256; i++) loud[i] = i % 2 ? 255 : 0;
if (!(L.volumeFromSamples(loud) > 0.5)) throw new Error("tez awaaz volume");
L.startSpeaking();
let m = 0;
for (let i = 0; i < 30; i++) m = L.tick(0.8, 0.016);
if (!(m > 0.5)) throw new Error("bolte hue munh khule");
if (A.getMouthOpen() !== m) throw new Error("state tak parameter jaye");
const w = L.weights("OH");
if (!(w.oh > 0 && w.jawOpen > 0)) throw new Error("viseme weights");
L.stopSpeaking();
if (L.getMouthOpen() !== 0 || A.getMouthOpen() !== 0)
  throw new Error("interrupted par foran band");
for (const v of ["AA", "EE", "OH", "OU", "FV", "MBP"])
  if (!L.VISEMES[v]) throw new Error("viseme " + v + " ghayab");
console.log("hologram behavior OK");
"""


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class AvatarHologramTests(unittest.TestCase):
    def test_state_and_lipsync_behavior(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node maujood nahi")
        out = subprocess.run(
            [node, "-e", NODE_SCRIPT,
             os.path.join(ROOT, "src", "avatar-state.js"),
             os.path.join(ROOT, "src", "avatar-lipsync.js")],
            capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("behavior OK", out.stdout)

    def test_module_syntax(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node maujood nahi")
        with tempfile.TemporaryDirectory() as tmp:
            for name in ("avatar-hologram.js",):
                probe = os.path.join(tmp, name.replace(".js", ".mjs"))
                shutil.copy(os.path.join(ROOT, "src", name), probe)
                out = subprocess.run([node, "--check", probe],
                                     capture_output=True, text=True,
                                     timeout=30)
                self.assertEqual(out.returncode, 0,
                                 name + out.stdout + out.stderr)
        out = subprocess.run(
            [node, "--check", os.path.join(ROOT, "src",
                                           "avatar-lipsync.js")],
            capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_bundle_has_hologram_modules_not_model(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = ui_bundle.build_bundle(1, "0.2.7", 1, tmp)
        files = manifest["files"]
        self.assertIn("avatar-hologram.js", files)
        self.assertIn("avatar-lipsync.js", files)
        for name in files:
            self.assertFalse(name.endswith(".glb"), name)
            self.assertFalse(name.endswith(".vrm"), name)

    def test_not_default_in_app(self):
        # Preview approve honay tak app ki asal screen par hologram
        # default nahi lagna chahiye.
        html = read("src", "index.html")
        self.assertNotIn("avatar-hologram.js", html)
        self.assertNotIn("avatar-lipsync.js", html)
        self.assertIn('id="btnCallToggle"', html)
        self.assertIn('id="callLog"', html)

    def test_shipped_model_blendshapes_and_licence(self):
        # Asal shipped model Nova hai (CI mein decode_assets.py restore
        # karta hai). Purana preview rocketbox model user ne reject kar
        # diya tha, woh repo/installer mein nahi jata, is liye test
        # usi model ko check karta hai jo asal mein ship hota hai.
        model = os.path.join(ROOT, "src", "assets", "avatar",
                             "nova.glb")
        self.assertTrue(os.path.exists(model), "shipped model ghayab")
        with open(model, "rb") as f:
            data = f.read()
        self.assertEqual(data[:4], b"glTF")
        self.assertLess(len(data), 6 * 1024 * 1024,
                        "model installer ke liye bohat bara hai")
        json_len = struct.unpack("<I", data[12:16])[0]
        gltf = json.loads(data[20:20 + json_len])
        names = []
        triangles = 0
        for mesh in gltf.get("meshes", []):
            names += mesh.get("extras", {}).get("targetNames", [])
            for prim in mesh.get("primitives", []):
                if "indices" in prim:
                    triangles += (gltf["accessors"][prim["indices"]]
                                  ["count"] // 3)
        for need in ("aa", "E", "oh", "ou",
                     "FF", "PP", "jawOpen",
                     "eyeBlinkLeft", "eyeBlinkRight"):
            self.assertIn(need, names)
        self.assertLess(triangles, 20000,
                        "Dell Latitude 5300 ke liye bhari hai")
        licence = read("src", "assets", "avatar",
                       "LICENSE-vtubeme-nova.md")
        self.assertIn("CC BY 4.0", licence)
        self.assertIn("VTubeMe", licence)


if __name__ == "__main__":
    unittest.main()
