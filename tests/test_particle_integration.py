"""Male particle human integration tests (2026-12-15, user approved).

Particle character center stage mein solid/particle toggle ke saath,
states asal agent events par, lipsync sirf assistant playback
amplitude se (phoneme dawa nahi), quality perf profiles se.
"""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


NODE_BEHAVIOR = r"""
import * as THREE from "three";
import { ParticleHuman, PARTICLE_QUALITY } from "PARTICLE_PATH";
import assert from "node:assert";

// Quality counts perf profiles se bandhay hue
assert.deepStrictEqual(PARTICLE_QUALITY,
  { low: 20000, balanced: 50000, high: 90000 });

// Chhota asal skinned mesh mock: sampling/skinning/morph asal code se
function mockRoot() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(
    new Float32Array([0,1.6,0, 0.2,1.6,0, 0.1,1.85,0]), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(
    new Float32Array([0,0,1, 0,0,1, 0,0,1]), 3));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(
    new Float32Array([0,0,0,0, 0,0,0,0, 0,0,0,0]), 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(
    new Float32Array([1,0,0,0, 1,0,0,0, 1,0,0,0]), 4));
  g.setIndex([0,1,2]);
  g.morphAttributes.position = [
    new THREE.BufferAttribute(new Float32Array(9), 3),
    new THREE.BufferAttribute(
      new Float32Array([0,-0.05,0, 0,-0.05,0, 0,-0.05,0]), 3)];
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  mesh.name = "AvatarHead";
  mesh.morphTargetDictionary = { eyeBlinkLeft: 0, jawOpen: 1 };
  mesh.morphTargetInfluences = [0, 0];
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const root = new THREE.Group();
  root.add(mesh);
  return root;
}

const human = new ParticleHuman(mockRoot(), { quality: "low" });
assert.strictEqual(human.count, 20000);
assert.strictEqual(
  human.geometry.attributes.position.count, 20000);
// Per-frame geometry reconstruction nahi: wohi geometry rehti hai
const geoBefore = human.geometry;

// States: energy har state par asal farq dikhaye
for (const [state, min] of [["speaking",0.5],["thinking",0.35],
    ["listening",0.25],["working",0.45],["approval",0.2],
    ["offline",0.0],["idle",0.05]]) {
  human.setState(state, "#00D9FF");
  for (let i = 0; i < 120; i++) human.update(i / 60, 0);
  assert.ok(human.energy >= min, state + " energy " + human.energy);
  if (state === "offline")
    assert.ok(human.energy < 0.15, "offline sust hona chahiye");
}
assert.strictEqual(human.geometry, geoBefore);

// Lipsync: speaking mein jaw amplitude se khulay, interrupted
// (state badla / jaw 0) par foran band ho
human.setState("speaking");
for (let i = 0; i < 30; i++) human.update(2 + i / 60, 0.9);
assert.ok(human.uniforms.uJaw.value > 0.5,
  "speaking jaw nahi khula: " + human.uniforms.uJaw.value);
human.setState("listening");
human.update(2.6, 0);
assert.ok(human.uniforms.uJaw.value < 0.2,
  "interrupted par munh foran band nahi: " +
  human.uniforms.uJaw.value);
// Speaking na ho to jaw parameter bhi munh nahi kholta (mic guard)
human.setState("idle");
for (let i = 0; i < 10; i++) human.update(3 + i / 60, 1);
assert.strictEqual(human.uniforms.uJaw.value, 0);

// Blink cycle maujood hai
human.setState("idle");
human.update(3.47, 0);
assert.ok(human.uniforms.uBlink.value > 0, "blink nahi hua");

human.dispose();
console.log("particle behavior ok");
"""


class ParticleIntegrationTests(unittest.TestCase):
    def test_particle_behavior_states_lipsync_quality(self):
        particle = os.path.join(ROOT, "src", "particle-human.js")
        three = os.path.join(ROOT, "src", "vendor",
                             "three.module.min.js")
        loader = (
            "export async function resolve(spec, ctx, next) {\n"
            f"  if (spec === 'three') return {{ url: '{Path(three).as_uri()}',"
            " shortCircuit: true };\n"
            "  return next(spec, ctx);\n}\n")
        with tempfile.TemporaryDirectory() as tmp:
            loader_path = os.path.join(tmp, "loader.mjs")
            test_path = os.path.join(tmp, "behavior.mjs")
            with open(loader_path, "w", encoding="utf-8") as f:
                f.write(loader)
            with open(test_path, "w", encoding="utf-8") as f:
                f.write(NODE_BEHAVIOR.replace(
                    "PARTICLE_PATH", Path(particle).as_uri()))
            out = subprocess.run(
                ["node", "--loader", Path(loader_path).as_uri(),
                 test_path],
                capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("particle behavior ok", out.stdout)

    def test_toggle_settings_persisted_default_solid(self):
        html = read("src", "app.html")
        self.assertIn('data-avatar-mode-btn="particle"', html)
        self.assertIn('data-avatar-mode-btn="solid"', html)
        js = read("src", "avatar-holo3d.js")
        self.assertIn('pcagent_avatar_mode', js)
        self.assertIn('localStorage.setItem(MODE_KEY, mode)', js)
        self.assertIn('return m === "solid" || m === "particle"'
                      ' ? m : "solid"', js)
        self.assertIn("setMode: setMode", js)
        # Dono renderers asal: solid model visibility + particle points
        self.assertIn('model.visible = avatarMode === "solid"', js)
        self.assertIn('particle.points.visible ='
                      ' avatarMode === "particle"', js)
        self.assertIn("disposeParticle()", js)

    def test_states_and_lipsync_wiring(self):
        js = read("src", "avatar-holo3d.js")
        # States asal agent-state profile se particle tak
        self.assertIn("particle.setState(state, prof.color)", js)
        self.assertIn("particle.update(tAnim, mouth)", js)
        # Munh sirf lipsync parameter (assistant playback analyser)
        self.assertIn("var mouth = applyMouth();", js)
        lip = read("src", "avatar-lipsync.js")
        self.assertIn("phoneme-perfect nahi", lip)
        call = read("src", "live-call.js")
        self.assertIn("playAnalyser.getByteTimeDomainData", call)
        particle = read("src", "particle-human.js")
        for state in ("speaking", "thinking", "listening", "working",
                      "approval", "offline", "idle"):
            self.assertIn(state, particle)
        self.assertIn("not phoneme timing", particle)

    def test_quality_perf_hidden_reduced_fallback(self):
        js = read("src", "avatar-holo3d.js")
        self.assertIn("new ParticleHuman(model, { quality: q })", js)
        self.assertIn("visibilitychange", js)
        self.assertIn("reducedMotion()", js)
        self.assertIn("fallback orb", js)
        particle = read("src", "particle-human.js")
        self.assertIn("{ low: 20000, balanced: 50000, high: 90000 }",
                      particle)
        # Per-frame geometry reconstruction nahi
        self.assertNotIn("sampleModel(root", particle.split(
            "update(t")[1])

    def test_bundle_and_whitelist_cover_particle(self):
        bundle = read("scripts", "ui_bundle.py")
        self.assertIn('"particle-human.js"', bundle)
        rust = read("src-tauri", "src", "lib.rs")
        self.assertIn('"particle-human.js"', rust)
        # Purani UI backup aur asal features maujood
        self.assertTrue(os.path.exists(
            os.path.join(ROOT, "src", "index.html")))
        html = read("src", "app.html")
        for need in ("data-circuit=\"memory\"",
                     "data-circuit=\"skills\"",
                     "data-circuit=\"character\"",
                     "data-circuit=\"settings\"",
                     'id="approval"', 'id="btnCall"'):
            self.assertIn(need, html)


if __name__ == "__main__":
    unittest.main()
