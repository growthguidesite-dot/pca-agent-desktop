"""Phase 1 avatar state: asal JS behavior node par chala kar test.

String-marker nahi: avatar-state.js ko DOM stub ke saath load karke
state transitions, fallback mode aur perf quality verify hoti hai.
"""
import os
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")

NODE_SCRIPT = r"""
const fs = require("fs");
const listeners = {};
const note = { hidden: false };
const label = { textContent: "" };
const stage = {
  attrs: {},
  setAttribute(k, v) { this.attrs[k] = v; },
  querySelector(sel) {
    if (sel === ".avatar-fallback-note") return note;
    if (sel === ".avatar-state-label") return label;
    return null;
  },
};
global.window = global;
global.document = {
  readyState: "complete",
  body: {
    attrs: { "data-perf": "balanced" },
    getAttribute(k) { return this.attrs[k] || null; },
  },
  querySelector(sel) { return sel === "#avatarStage" ? stage : null; },
  addEventListener(name, fn) { listeners[name] = fn; },
};
global.MutationObserver = class { observe() {} };
eval(fs.readFileSync(process.argv[1], "utf8"));

const A = window.PCAgentAvatarState;
if (!A) throw new Error("PCAgentAvatarState register nahi hua");
if (stage.attrs["data-avatar-mode"] !== "fallback")
  throw new Error("model baghair fallback mode lazmi hai");
if (note.hidden) throw new Error("fallback note chhupa nahi hona chahiye");

A.set("listening");
if (A.get() !== "listening" || stage.attrs["data-avatar-state"] !== "listening")
  throw new Error("listening state stage par nahi gaya");
if (label.textContent !== "Listening") throw new Error("label ghalat");

listeners["pcagent:agent-state"]({ detail: { state: "approval" } });
if (A.get() !== "approval") throw new Error("bridge event state nahi laya");

A.set("koi-ajeeb-state");
if (A.get() !== "idle") throw new Error("unknown state idle hona chahiye");

document.body.attrs["data-perf"] = "low";
A.set("speaking");
if (stage.attrs["data-avatar-quality"] !== "low")
  throw new Error("low perf par avatar quality low lazmi hai");

window.PCAgentAvatar3D = { ready: true };
A.set("speaking");
if (stage.attrs["data-avatar-mode"] !== "3d" || !note.hidden)
  throw new Error("3D ready honay par fallback hatna chahiye");
console.log("avatar-state behavior OK");
"""


class AvatarPhase1Tests(unittest.TestCase):
    def test_avatar_state_behavior(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node maujood nahi")
        script = os.path.join(ROOT, "src", "avatar-state.js")
        out = subprocess.run([node, "-e", NODE_SCRIPT, script],
                             capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("behavior OK", out.stdout)

    def test_stage_preserves_call_controls(self):
        with open(os.path.join(ROOT, "src", "index.html"),
                  encoding="utf-8") as f:
            html = f.read()
        for marker in ('id="avatarStage"', 'id="callOrb"',
                       'id="btnCallToggle"', 'id="btnCallClose"',
                       'id="callVoice"', 'id="callLog"',
                       'href="avatar.css"', 'src="avatar-state.js"'):
            self.assertIn(marker, html)


if __name__ == "__main__":
    unittest.main()
