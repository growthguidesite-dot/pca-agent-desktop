"""Nayi interface + live-call lipsync wiring ke asal behavior tests.

String-marker par bharosa nahi: avatar-lipsync.js, avatar-state.js aur
live-call.js ko node par DOM/Web Audio stubs ke saath chala kar asal
rawaiya verify hota hai (analyser chain, volume se munh, interrupted
par foran band, mic se lipsync bilkul nahi, module na ho to call
pehle jaisi).

app.html aur ui_bundle UI_FILES walay tests asal requirement hain
aur parent integration par munhasir hain: jab tak parent app.html,
app files aur UI_FILES entry mukammal na kar de, woh fail ho sakte
hain; integration mukammal honay par pass honge.
"""
import os
import re
import shutil
import subprocess
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
SRC = os.path.join(ROOT, "src")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import ui_bundle  # noqa: E402


def run_node(script, *args):
    node = shutil.which("node")
    if not node:
        raise unittest.SkipTest("node maujood nahi")
    return subprocess.run([node, "-e", script, *args],
                          capture_output=True, text=True, timeout=60)


LIPSYNC_SCRIPT = r"""
const fs = require("fs");
const assert = require("assert");
const stateStub = { mouth: -1, level: -1,
  setMouthOpen(v) { this.mouth = v; },
  setSpeakingLevel(v) { this.level = v; } };
global.PCAgentAvatarState = stateStub;
/* Browser wala tareeqa: script tag jaisa eval (package type=module
   hai, require se exports nahi milte). */
eval(fs.readFileSync(process.argv[1], "utf8"));
const L = global.PCAgentAvatarLipsync;
assert.ok(L, "PCAgentAvatarLipsync register hua");

const silence = new Uint8Array(1024).fill(128);
const loud = new Uint8Array(1024);
const moderate = new Uint8Array(1024);
for (let i = 0; i < 1024; i++) {
  loud[i] = i % 2 ? 255 : 0;
  moderate[i] = i % 2 ? 144 : 112;
}
assert.strictEqual(L.volumeFromSamples(silence), 0, "khamoshi = 0 volume");
assert.strictEqual(L.volumeFromSamples(null), 0);
assert.strictEqual(L.volumeFromSamples(new Uint8Array(0)), 0);
assert.ok(L.volumeFromSamples(loud) > 0.9, "tez awaaz volume qareeb 1");
const mod = L.volumeFromSamples(moderate);
assert.ok(mod > 0.2 && mod < L.volumeFromSamples(loud),
  "darmiyani awaaz darmiyana volume: " + mod);

/* Speaking shuru honay se pehle tick munh nahi kholta. */
L.tick(1, 0.05);
assert.strictEqual(L.getMouthOpen(), 0);

L.startSpeaking();
assert.ok(L.isSpeaking());
for (let i = 0; i < 5; i++) L.tick(L.volumeFromSamples(loud), 0.05);
assert.ok(L.getMouthOpen() > 0.5, "volume se munh khula: " + L.getMouthOpen());
assert.ok(stateStub.mouth > 0.5 && stateStub.level > 0.9,
  "avatar state tak mouth/level gaya");
const w = L.weights();
assert.ok(Math.abs(w.jawOpen - L.getMouthOpen() * 0.55) < 1e-9);
assert.ok(w.aa > 0);
assert.ok(L.weights("EE").E > 0);

/* Khamoshi par munh naram band hota hai, jhatkay se nahi. */
const before = L.getMouthOpen();
L.tick(0, 0.016);
assert.ok(L.getMouthOpen() < before && L.getMouthOpen() > 0);
for (let i = 0; i < 100; i++) L.tick(0, 0.016);
assert.strictEqual(L.getMouthOpen(), 0);

/* Interrupted: stopSpeaking par munh foran, usi lamhay band. */
L.tick(1, 0.05); L.tick(1, 0.05);
assert.ok(L.getMouthOpen() > 0.3);
L.stopSpeaking();
assert.strictEqual(L.getMouthOpen(), 0, "interrupted par munh foran band");
assert.ok(!L.isSpeaking());
assert.strictEqual(stateStub.mouth, 0);
assert.strictEqual(stateStub.level, 0);
console.log("lipsync behavior OK");
"""

STATE_SCRIPT = r"""
const fs = require("fs");
const assert = require("assert");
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
    classList: { contains() { return false; } },
    getAttribute(k) { return this.attrs[k] || null; },
  },
  querySelector(sel) { return sel === "#avatarStage" ? stage : null; },
  addEventListener(name, fn) { listeners[name] = fn; },
};
global.MutationObserver = class { observe() {} };
eval(fs.readFileSync(process.argv[1], "utf8"));

const A = window.PCAgentAvatarState;
assert.ok(A, "PCAgentAvatarState register hua");
const seen = [];
A.on((s) => seen.push(s));

const flow = [
  ["idle", "Ready"], ["listening", "Listening"],
  ["thinking", "Thinking"], ["speaking", "Speaking"],
  ["working", "Working"], ["approval", "Waiting for approval"],
  ["done", "Done"], ["offline", "Offline"], ["listening", "Listening"],
];
for (const [state, text] of flow) {
  A.set(state);
  assert.strictEqual(A.get(), state);
  assert.strictEqual(stage.attrs["data-avatar-state"], state);
  assert.strictEqual(label.textContent, text);
}
assert.deepStrictEqual(seen, flow.map((f) => f[0]));

/* Bridge event wohi state lata hai; unknown state idle. */
listeners["pcagent:agent-state"]({ detail: { state: "speaking" } });
assert.strictEqual(A.get(), "speaking");
A.set("koi-ajeeb-state");
assert.strictEqual(A.get(), "idle");

/* Har state ki apni expression/hologram pehchan. */
assert.ok(A.expressionFor("approval").surprised > 0);
assert.ok(A.expressionFor("done").happy > A.expressionFor("speaking").happy);
assert.notStrictEqual(A.hologramFor("speaking").color,
  A.hologramFor("offline").color);
assert.ok(A.hologramFor("offline").glow < A.hologramFor("speaking").glow);

/* Mouth/level hamesha 0-1 mein bandhay hue. */
A.setMouthOpen(2); assert.strictEqual(A.getMouthOpen(), 1);
A.setMouthOpen(-1); assert.strictEqual(A.getMouthOpen(), 0);
A.setSpeakingLevel(0.4); assert.strictEqual(A.getSpeakingLevel(), 0.4);
A.setSpeakingLevel(NaN); assert.strictEqual(A.getSpeakingLevel(), 0);

/* Perf profile avatar quality ban jata hai. */
for (const q of ["low", "high", "balanced"]) {
  document.body.attrs["data-perf"] = q;
  A.set("idle");
  assert.strictEqual(stage.attrs["data-avatar-quality"], q);
}
console.log("avatar-state transitions OK");
"""

LIVE_CALL_SCRIPT = r"""
const fs = require("fs");
const assert = require("assert");
const liveCallPath = process.argv[1];
const lipsyncPath = process.argv[2];
const withLipsync = process.argv[3] === "with";

class El {
  constructor() {
    this.className = ""; this.textContent = ""; this.value = "";
    this.disabled = false; this.children = []; this.style = {};
    this.scrollTop = 0; this.scrollHeight = 0; this._listeners = {};
    const s = new Set();
    this.classList = { add: (c) => s.add(c), remove: (c) => s.delete(c),
      contains: (c) => s.has(c) };
  }
  addEventListener(n, fn) { this._listeners[n] = fn; }
  appendChild(c) { this.children.push(c); return c; }
  querySelectorAll() { return []; }
  remove() {}
}
const els = {};
for (const id of ["callOverlay", "callOrb", "callWave", "callStatus",
  "callDiag", "callLog", "callVoice", "btnCallToggle", "btnCallClose",
  "btnCall", "btnCallLabel", "chatlog"]) els[id] = new El();

global.window = global;
global.document = {
  querySelector: (sel) => els[sel.slice(1)] || null,
  createElement: () => new El(),
};
global.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(global, "navigator", { value: {
  mediaDevices: { getUserMedia: async () =>
    ({ getTracks: () => [{ stop() {} }] }) },
} });

const ctxs = [], sources = [], analysers = [], processors = [];
class FakeAnalyser {
  constructor() { this.fftSize = 2048; this.connectedTo = null; }
  connect(d) { this.connectedTo = d; }
  getByteTimeDomainData(arr) {  /* tez playback awaaz */
    for (let i = 0; i < arr.length; i++) arr[i] = i % 2 ? 255 : 0;
  }
}
class FakeSource {
  constructor() { this.buffer = null; this.connectedTo = null;
    this.started = false; this.stopped = false; this.onended = null; }
  connect(d) { this.connectedTo = d; }
  start() { this.started = true; }
  stop() { this.stopped = true; }
}
class FakeAudioContext {
  constructor() { this.destination = { kind: "destination" };
    this.sampleRate = 48000; this.closed = false; ctxs.push(this); }
  async resume() {}
  close() { this.closed = true; }
  createAnalyser() { const a = new FakeAnalyser(); analysers.push(a); return a; }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { const s = new FakeSource(); sources.push(s); return s; }
  createMediaStreamSource() { return { connect() {} }; }
  createScriptProcessor() { const p = { connect() {}, onaudioprocess: null };
    processors.push(p); return p; }
}
window.AudioContext = FakeAudioContext;

let wsInstance = null;
window.WebSocket = class {
  constructor(url) { this.url = url; this.readyState = 1;
    this.sent = []; wsInstance = this; }
  send(m) { this.sent.push(m); }
  close() { this.readyState = 3; }
};

const raf = new Map(); let rafId = 0, ts = 0;
window.requestAnimationFrame = (cb) => { raf.set(++rafId, cb); return rafId; };
window.cancelAnimationFrame = (id) => raf.delete(id);
function pump(frames) {
  for (let i = 0; i < (frames || 1); i++) {
    const cbs = [...raf.values()]; raf.clear();
    ts += 16; cbs.forEach((cb) => cb(ts));
  }
}

const coreStates = [];
window.PCAgentBridge = {
  api: async (path) => path === "/api/live/token"
    ? { ok: true, token: "t", model: "test-model" } : { ok: true },
  setAgentState: (s) => coreStates.push(s),
  noteLocalCallRef() {},
};
const avatarStub = { mouth: 0, level: 0,
  setMouthOpen(v) { this.mouth = v; },
  setSpeakingLevel(v) { this.level = v; } };
window.PCAgentAvatarState = avatarStub;

let L = null, tickCount = 0;
if (withLipsync) {
  eval(fs.readFileSync(lipsyncPath, "utf8"));  /* script-tag jaisa load */
  L = window.PCAgentAvatarLipsync;
  assert.ok(L, "PCAgentAvatarLipsync register hua");
  const origTick = L.tick;
  L.tick = (v, dt) => { tickCount++; return origTick(v, dt); };
} else {
  assert.ok(!window.PCAgentAvatarLipsync, "module jaan boojh kar ghayab hai");
}

eval(fs.readFileSync(liveCallPath, "utf8"));

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
function audioMsg() {
  const pcm = new Int16Array(480);
  for (let i = 0; i < pcm.length; i++) pcm[i] = i % 2 ? 12000 : -12000;
  return { data: JSON.stringify({ serverContent: { modelTurn: { parts: [
    { inlineData: { data: Buffer.from(pcm.buffer).toString("base64") } },
  ] } } }) };
}
async function startCall() {
  els.btnCallToggle._listeners.click();
  await flush();
  assert.ok(wsInstance, "WebSocket bana");
  wsInstance.onopen();
  await wsInstance.onmessage(
    { data: JSON.stringify({ setupComplete: {} }) });
  await flush();
}

(async () => {
  await startCall();
  const playCtx = ctxs[0];
  assert.strictEqual(analysers.length, 1, "playCtx par analyser bana");
  assert.strictEqual(analysers[0].connectedTo, playCtx.destination,
    "analyser destination se juda");

  /* Pehla chunk: source -> analyser (seedha destination nahi). */
  await wsInstance.onmessage(audioMsg());
  assert.strictEqual(sources.length, 1);
  assert.ok(sources[0].started);
  assert.strictEqual(sources[0].connectedTo, analysers[0],
    "BufferSource analyser se gaya");
  if (withLipsync) {
    assert.ok(L.isSpeaking(), "playNext par startSpeaking");
    pump(5);
    assert.ok(tickCount >= 3, "rAF loop tick chala: " + tickCount);
    assert.ok(L.getMouthOpen() > 0.2,
      "playback volume se munh khula: " + L.getMouthOpen());
    assert.ok(avatarStub.mouth > 0.2);
  } else {
    pump(3);  /* module na ho to bhi kuch nahi rukta */
  }

  /* Doosra chunk queue mein; pehla khatam ho to wohi chal paray,
     speaking jaari rahe. */
  await wsInstance.onmessage(audioMsg());
  assert.strictEqual(sources.length, 1, "doosra chunk queue mein raha");
  sources[0].onended();
  assert.strictEqual(sources.length, 2);
  assert.ok(sources[1].started);
  assert.strictEqual(sources[1].connectedTo, analysers[0]);
  if (withLipsync) { assert.ok(L.isSpeaking()); pump(3);
    assert.ok(L.getMouthOpen() > 0.2); }

  /* Interrupted: awaaz bhi ruki, munh bhi foran band. */
  await wsInstance.onmessage({ data: JSON.stringify(
    { serverContent: { interrupted: true } }) });
  assert.ok(sources[1].stopped, "interrupted par source ruka");
  assert.strictEqual(raf.size, 0, "rAF loop band");
  if (withLipsync) {
    assert.strictEqual(L.getMouthOpen(), 0, "interrupted par munh band");
    assert.ok(!L.isSpeaking());
    assert.strictEqual(avatarStub.mouth, 0);
  }

  /* Mic input lipsync ke liye bilkul nahi: tez mic par bhi na
     tick, na munh. */
  const ticksBefore = tickCount;
  processors[0].onaudioprocess({ inputBuffer: {
    getChannelData: () => new Float32Array(4096).fill(0.9) } });
  pump(3);
  assert.strictEqual(tickCount, ticksBefore, "mic se tick nahi hua");
  if (withLipsync) assert.strictEqual(L.getMouthOpen(), 0);

  /* Queue khatam: stopSpeaking + listening. */
  await wsInstance.onmessage(audioMsg());
  assert.strictEqual(sources.length, 3);
  if (withLipsync) { pump(4); assert.ok(L.getMouthOpen() > 0.2); }
  sources[2].onended();
  assert.strictEqual(els.callOrb.className, "callorb listening");
  assert.strictEqual(coreStates[coreStates.length - 1], "listening");
  if (withLipsync) {
    assert.strictEqual(L.getMouthOpen(), 0, "queue khatam par munh band");
    assert.ok(!L.isSpeaking());
  }

  /* Cleanup bolte hue: toggle band karte hi munh band, ctx band. */
  await wsInstance.onmessage(audioMsg());
  if (withLipsync) { pump(4); assert.ok(L.getMouthOpen() > 0.2); }
  els.btnCallToggle._listeners.click();
  assert.ok(sources[3].stopped, "cleanup par source ruka");
  assert.ok(playCtx.closed, "cleanup par playCtx band");
  if (withLipsync) {
    assert.strictEqual(L.getMouthOpen(), 0, "cleanup par munh band");
    assert.ok(!L.isSpeaking());
  }
  console.log("live-call lipsync wiring OK (" +
    (withLipsync ? "with" : "without") + " module)");
})().catch((e) => { console.error(e); process.exit(1); });
"""


class LipsyncBehaviorTests(unittest.TestCase):
    def test_lipsync_volume_tick_interrupted_stop(self):
        out = run_node(LIPSYNC_SCRIPT,
                       os.path.join(SRC, "avatar-lipsync.js"))
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("lipsync behavior OK", out.stdout)

    def test_avatar_state_transitions(self):
        out = run_node(STATE_SCRIPT, os.path.join(SRC, "avatar-state.js"))
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("avatar-state transitions OK", out.stdout)

    def test_live_call_playback_drives_lipsync(self):
        out = run_node(LIVE_CALL_SCRIPT,
                       os.path.join(SRC, "live-call.js"),
                       os.path.join(SRC, "avatar-lipsync.js"), "with")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("wiring OK (with module)", out.stdout)

    def test_live_call_without_lipsync_module_still_plays(self):
        # Guard: module ghayab ho to call bilkul pehle jaisi chale.
        out = run_node(LIVE_CALL_SCRIPT,
                       os.path.join(SRC, "live-call.js"),
                       os.path.join(SRC, "avatar-lipsync.js"), "without")
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        self.assertIn("wiring OK (without module)", out.stdout)


class NewInterfaceIntegrationTests(unittest.TestCase):
    """Parent integration par munhasir: app.html + UI_FILES app files.

    Ye asal requirement hai, is liye test abhi (integration se pehle)
    fail hoga aur parent ke app.html/UI_FILES jodne ke baad pass.
    """

    # IDs maujooda bridge.js/live-call.js ka contract hain: nayi
    # interface inhi par chalegi, warna chat/call/approval tootega.
    REQUIRED_IDS = {
        "chat": ["chatlog", "cmdform", "cmdinput", "btnSend", "micbtn"],
        "call": ["btnCall", "btnCallLabel", "callOverlay", "callOrb",
                 "callWave", "callStatus", "callDiag", "callVoice",
                 "btnCallToggle", "btnCallClose", "callLog"],
        "approval": ["approval", "approvalText", "btnApprove",
                     "btnReject"],
        "avatar": ["avatarStage", "avatarCanvas"],
        "settings": ["view-settings", "setWorkerUrl", "setOwnerToken",
                     "btnSaveSettings"],
    }
    REQUIRED_SCRIPTS = ["bridge.js", "avatar-state.js",
                        "avatar-lipsync.js", "live-call.js"]

    def test_app_html_required_ids(self):
        path = os.path.join(SRC, "app.html")
        self.assertTrue(os.path.isfile(path),
                        "src/app.html maujood nahi — parent integration "
                        "baqi hai")
        with open(path, encoding="utf-8") as f:
            html = f.read()
        for group, ids in self.REQUIRED_IDS.items():
            for element_id in ids:
                self.assertRegex(
                    html, r'id="%s"' % re.escape(element_id),
                    "app.html mein %s ka #%s ghayab hai"
                    % (group, element_id))
        for script in self.REQUIRED_SCRIPTS:
            self.assertIn('src="%s"' % script, html,
                          "app.html %s load nahi karti" % script)

    def test_ui_bundle_keeps_lipsync_files(self):
        for name in ("live-call.js", "avatar-state.js",
                     "avatar-lipsync.js"):
            self.assertIn(name, ui_bundle.UI_FILES)

    def test_ui_bundle_includes_app_files(self):
        self.assertIn("app.html", ui_bundle.UI_FILES,
                      "UI_FILES mein app.html nahi — parent integration "
                      "baqi hai")
        for name in sorted(os.listdir(SRC)):
            if re.match(r"app\.(html|js|css)$", name):
                self.assertIn(name, ui_bundle.UI_FILES,
                              "%s src mein hai lekin UI_FILES mein nahi"
                              % name)
        # UI_FILES ki har file asal mein maujood ho, warna bundle
        # build usi file par tootega.
        for name in ui_bundle.UI_FILES:
            self.assertTrue(os.path.isfile(os.path.join(SRC, name)),
                            "UI_FILES mein %s hai lekin src mein maujood "
                            "nahi — parent integration baqi hai" % name)


if __name__ == "__main__":
    unittest.main()
