"""Approved male digital human integration tests (2026-12-15).

User ne Nova complete humanoid hologram Preview B approve kiya.
Ye tests wohi sharaait bandhtay hain: asal model app assets mein,
licence credit About mein, koi sphere/stripes/rings nahi, chaar
circuits asal panels, Agent Town asal jobs, World Monitor asal
world data, lipsync sirf assistant playback se.
"""
import json
import os
import struct
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class MaleCompanionTests(unittest.TestCase):
    def test_approved_model_in_app_assets_with_licence(self):
        model = os.path.join(ROOT, "src", "assets", "avatar", "nova.glb")
        self.assertTrue(os.path.exists(model), "Nova model app assets mein nahi")
        with open(model, "rb") as f:
            data = f.read()
        self.assertEqual(data[:4], b"glTF")
        self.assertLess(len(data), 6 * 1024 * 1024)
        json_len = struct.unpack("<I", data[12:16])[0]
        gltf = json.loads(data[20:20 + json_len])
        names, triangles, materials = [], 0, []
        for mesh in gltf.get("meshes", []):
            names += mesh.get("extras", {}).get("targetNames", [])
            for prim in mesh.get("primitives", []):
                if "indices" in prim:
                    triangles += gltf["accessors"][prim["indices"]]["count"] // 3
                if "material" in prim:
                    materials.append(gltf["materials"][prim["material"]].get("name", ""))
        for need in ("aa", "E", "ih", "oh", "ou", "PP", "FF", "TH",
                     "jawOpen", "eyeBlinkLeft", "eyeBlinkRight",
                     "mouthSmileLeft", "browInnerUp"):
            self.assertIn(need, names)
        self.assertLess(triangles, 25000, "Dell Latitude 5300 ke liye bhari")
        # Complete anatomy: body + outfit meshes asal mein hain
        self.assertTrue(any("AvatarBody" in m or "outfit" in m
                            for m in materials), materials)
        licence = read("src", "assets", "avatar", "LICENSE-vtubeme-nova.md")
        self.assertIn("CC BY 4.0", licence)
        self.assertIn("VTubeMe", licence)
        html = read("src", "app.html")
        self.assertIn("Avatar model by VTubeMe", html,
                      "About mein CC BY credit nahi")

    def test_renderer_approved_design_no_sphere_stripes_rings(self):
        js = read("src", "avatar-holo3d.js")
        self.assertIn('assets/avatar/nova.glb', js)
        self.assertNotIn("rocketbox", js.lower())
        self.assertNotIn("TorusGeometry", js, "chest rings wapas aa gaye")
        self.assertNotIn("SphereGeometry", js, "sphere torso wapas aa gaya")
        self.assertNotIn("sin(vWp.y*260", js, "scanline stripes wapas")
        self.assertNotIn("glowSprite", js)
        self.assertNotIn("eyeSprites", js)
        # Pose + states + perf/fallback/dispose
        for need in ("LeftArm", "RightForeArm", "eyeBlinkLeft",
                     "Spine2", "eyeLookOutLeft", "dispose",
                     "visibilitychange", "reducedMotion",
                     "Low performance profile"):
            self.assertIn(need, js)

    def test_lipsync_assistant_playback_only(self):
        lip = read("src", "avatar-lipsync.js")
        self.assertIn('AA: "aa"', lip)
        self.assertIn("phoneme-perfect nahi", lip)
        call = read("src", "live-call.js")
        self.assertIn("playAnalyser.getByteTimeDomainData", call)
        self.assertIn("clearPlayback", call)
        self.assertIn("lipsyncStop", call)

    def test_circuits_town_world_real_panels(self):
        html = read("src", "app.html")
        for circuit in ("memory", "skills", "character", "settings"):
            self.assertIn('data-circuit="%s"' % circuit, html)
            self.assertIn('id="view-%s"' % circuit, html)
        self.assertIn('id="view-town"', html)
        self.assertIn('id="townlist"', html)
        self.assertIn('id="worldmonitor"', html)
        self.assertIn("World Monitor", html)
        # Character panel mein asal persona/mood controls (ek hi dafa)
        self.assertEqual(html.count('id="personaSelect"'), 1)
        self.assertEqual(html.count('id="moodSelect"'), 1)
        app = read("src", "app.js")
        self.assertIn('bridgeApi("/api/jobs")', app,
                      "Agent Town asal jobs se nahi")
        self.assertIn('bridgeApi("/api/world")', app,
                      "World Monitor asal world se nahi")
        self.assertIn("data-circuit", app)

    def test_old_ui_backup_and_tauri_entry(self):
        self.assertTrue(os.path.exists(os.path.join(ROOT, "src", "index.html")),
                        "purani UI backup ghayab")
        conf = read("src-tauri", "tauri.conf.json")
        self.assertIn('"url": "app.html"', conf)


if __name__ == "__main__":
    unittest.main()
