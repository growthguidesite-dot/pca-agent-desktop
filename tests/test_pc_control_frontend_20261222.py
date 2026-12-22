"""PC control deep audit 2026-12-22, hissa A: frontend JS fixes.

Raasta 2 (desktop call): TASK_RE aam baatein pakray, sirf noun walay
sawal par nudge na jaye, NO_ACCESS_RE dead code na rahe, flag
poisoning / exact-string yaad khatam, tool cancellation par chal raha
job bhi cancel ho.
Raasta 1 (desktop chat UI state): reload par chal raha job/approval
wapas, backend restart ke baad poll 404 par saaf finish, har fetch par
timeout, submit atakay to input na khoye aur Stop chale.

Behavior tests asal src/live-call.js aur src/bridge.js ko node vm mein
bina DOM chala kar pure guard/tracker/core functions test karte hain
(test_phase1_desktop wala andaaz). Wiring jo headless nahi chal sakti
us ke liye chand string-marker hain. Windows/WebView2 asal behavior
phir bhi laptop par hi confirm hoga.
"""
import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_node(script, *args):
    node = shutil.which("node")
    if not node:
        raise unittest.SkipTest("node maujood nahi")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "frontend-test.cjs"
        path.write_text(script, encoding="utf-8")
        return subprocess.run([node, str(path), *args],
                              capture_output=True, text=True, timeout=60)


LIVE_CALL_TEST = textwrap.dedent(r"""
    const fs = require("fs");
    const vm = require("vm");
    const src = fs.readFileSync(process.argv[2], "utf8");
    const sandbox = { window: {}, console };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    const G = sandbox.PCAgentCallGuard;
    if (!G) { console.error("PCAgentCallGuard missing"); process.exit(1); }
    let failures = 0;
    function eq(name, got, want) {
      const g = JSON.stringify(got), w = JSON.stringify(want);
      if (g !== w) { console.error(name + ": got " + g + " want " + w); failures++; }
    }

    /* --- isPcTask: aam baatein pakray --- */
    const tasks = [
      "screen dikhao", "screen dikha do", "Gmail check karo",
      "email check kr do", "open Chrome", "Chrome kholo",
      "delete kar do", "ye file delete karo", "PC ki maloomat batao",
      "system maloomat batao", "kr do", "haan kar do", "kar do",
      "VS Code kholo", "YouTube chalao", "YouTube Chrome mein kholo",
      "folder banao", "ek file bana do", "code likho",
      "screenshot lo", "screenshot bhejo", "Chrome band karo",
      "band kr do", "volume badhao", "awaz kam karo",
      "download karo", "search karo", "notepad khol do",
      "mujhe Chrome kholna hai", "gaana lagao", "message bhej do",
      "type karo hello", "battery kitni hai", "RAM kitni hai batao",
      "please open Chrome", "can you open VS Code",
      "close Chrome", "delete that file", "check my email",
      "show me the screen", "send this file", "type hello",
      "click the button", "search for cats", "create a folder",
      /* Urdu script */
      "کروم کھولو", "اسکرین دکھاؤ", "جی میل چیک کرو",
      "فائل بناؤ", "ہاں کر دو", "بند کر دو", "ڈیلیٹ کر دو",
      "پی سی کی معلومات بتاؤ", "یوٹیوب چلاؤ", "اسکرین شاٹ لو",
      "فولڈر بنا دو", "پیغام بھیج دو",
    ];
    for (const t of tasks) eq("task: " + t, G.isPcTask(t), true);

    /* --- isPcTask: sirf noun / sawal / casual par NAHI --- */
    const casual = [
      "VS Code kya hai?", "YouTube kya hai", "Chrome kya hai?",
      "folder kya hota hai", "file kya hoti hai",
      "Chrome ke baare mein batao", "YouTube ke bare mein batao",
      "screenshot kya hota hai", "RAM kya hai",
      "what is Chrome", "what is VS Code?", "tell me about YouTube",
      "Chrome kaise kholte hain?", "how to open Chrome?",
      "kya haal hai yaar", "aaj mood kaisa hai tera",
      "tum kya kar rahe ho", "kya kr raha ha",
      "haan yaar bilkul", "theek hai", "shukriya yaar",
      "ek joke sunao", "kahani sunao", "baat karo na",
      "aram karo", "intezar karo", "how are you",
      "youtube", "vs code", "chrome", "folder",
      "کروم کیا ہے؟", "یوٹیوب کیا ہے", "کیا حال ہے یار",
      "ہاں یار بالکل", "ٹھیک ہے",
    ];
    for (const t of casual) eq("casual: " + t, G.isPcTask(t), false);

    /* --- isNoAccessClaim --- */
    eq("noaccess roman", G.isNoAccessClaim(
      "yaar mere paas system access nahi hai"), true);
    eq("noaccess pc", G.isNoAccessClaim(
      "main PC par kaam nahi kar sakta"), true);
    eq("noaccess english", G.isNoAccessClaim(
      "I don't have access to your PC"), true);
    eq("noaccess urdu", G.isNoAccessClaim(
      "میرے پاس پی سی کا ایکسس نہیں ہے"), true);
    eq("noaccess casual false", G.isNoAccessClaim(
      "kar raha hoon yaar, ek minute"), false);

    /* --- Guard state machine --- */
    // 1. Task, tool nahi -> nudge.
    let g = G.createGuard();
    eq("task no tool nudge", g.evaluateTurn("Chrome kholo", "theek hai").nudge, true);
    // Correction turn mein tool call -> agli nayi request par guard dobara armed.
    g.onToolCall();
    eq("correction tool turn", g.evaluateTurn("", "kar raha hoon yaar").nudge, false);
    eq("flag poisoning nahi", g.evaluateTurn("screen dikhao", "hmm").nudge, true);

    // 2. Task ke saath tool call -> nudge nahi; agli request armed.
    g = G.createGuard();
    g.onToolCall();
    eq("task with tool", g.evaluateTurn("Chrome kholo", "ho gaya").nudge, false);
    eq("agli request armed", g.evaluateTurn("Gmail check karo", "hmm").nudge, true);

    // 3. Wohi command legit dobara -> dobara nudge (exact-string yaad nahi).
    g = G.createGuard();
    eq("pehli dafa", g.evaluateTurn("Chrome kholo", "hmm").nudge, true);
    g.onToolCall();
    g.evaluateTurn("", "kar raha hoon");
    eq("wohi command dobara", g.evaluateTurn("Chrome kholo", "hmm").nudge, true);

    // 4. Nudge ke baad bhi tool na aaye -> loop nahi, lekin user dobara
    //    kahe to phir nudge.
    g = G.createGuard();
    eq("nudge pehla", g.evaluateTurn("Chrome kholo", "hmm").nudge, true);
    eq("correction fail loop nahi",
       g.evaluateTurn("", "mere paas access nahi hai").nudge, false);
    eq("user dobara kahe", g.evaluateTurn("Chrome kholo", "hmm").nudge, true);

    // 5. NO_ACCESS dead code: task jaisi baat + access nahi -> lazmi nudge.
    g = G.createGuard();
    eq("task + access nahi",
       g.evaluateTurn("screen dikhao", "mere paas access nahi hai").nudge, true);
    // Pichli user baat task thi, follow-up par access nahi -> nudge,
    // aur task text pichli asal request ho.
    g = G.createGuard();
    g.onToolCall();
    g.evaluateTurn("Chrome kholo", "khol raha hoon");
    const d5 = g.evaluateTurn("haan kar do", "mere paas access nahi hai");
    eq("followup + access nahi nudge", d5.nudge, true);
    eq("followup task pichli request", d5.task.indexOf("Chrome kholo") >= 0, true);
    // Pending task (nudge us waqt ja nahi saka) + agent-only access nahi.
    g = G.createGuard();
    eq("canNudge false par nudge mark nahi",
       g.evaluateTurn("Chrome kholo", "", { canNudge: false }).nudge, false);
    eq("pending + agent access nahi",
       g.evaluateTurn("", "mere paas access nahi hai").nudge, true);

    // 6. Casual / noun sawal par kabhi nudge nahi, access nahi par bhi
    //    jab koi pending task na ho.
    g = G.createGuard();
    eq("noun sawal", g.evaluateTurn("VS Code kya hai?", "editor hai").nudge, false);
    eq("casual + access nahi, pending nahi",
       g.evaluateTurn("tum PC access kar sakte ho?",
                      "mere paas access nahi hai").nudge, false);
    eq("casual baat", g.evaluateTurn("kya haal hai yaar", "theek").nudge, false);

    /* --- Tool job tracker: cancellation par chal raha job cancel --- */
    const t = G.createToolJobTracker();
    eq("register chal raha job", t.register("fc1", "job1"), null);
    eq("cancel par job id mile", t.cancel(["fc1"]), ["job1"]);
    eq("cancelled yaad rahe", t.isCancelled("fc1"), true);
    eq("dobara cancel par dobara stop nahi", t.cancel(["fc1"]), []);
    // Cancellation job id milne se pehle aa jaye to register foran
    // woh job id wapas de taake caller use stop kare.
    eq("pehle cancel, job baad mein", t.cancel(["fc2"]), []);
    eq("register cancelled job", t.register("fc2", "job2"), "job2");
    eq("unknown cancel", t.cancel(["fc-unknown"]), []);
    t.finish("fc1");
    eq("finish ke baad bhi cancelled marker", t.isCancelled("fc1"), true);
    eq("finish ke baad cancel dobara stop nahi", t.cancel(["fc1"]), []);

    if (failures) { console.error(failures + " failures"); process.exit(1); }
    console.log("live-call guard ok");
""")

BRIDGE_TEST = textwrap.dedent(r"""
    const fs = require("fs");
    const vm = require("vm");
    const src = fs.readFileSync(process.argv[2], "utf8");
    const sandbox = { window: {}, console, setTimeout, clearTimeout,
      AbortController, crypto: require("crypto").webcrypto };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    const C = sandbox.PCAgentBridgeCore;
    if (!C) { console.error("PCAgentBridgeCore missing"); process.exit(1); }
    if (!sandbox.PCAgentIdentity) {
      console.error("PCAgentIdentity ghayab ho gaya"); process.exit(1); }
    let failures = 0;
    function eq(name, got, want) {
      const g = JSON.stringify(got), w = JSON.stringify(want);
      if (g !== w) { console.error(name + ": got " + g + " want " + w); failures++; }
    }

    /* --- 404 unknown job pehchan --- */
    eq("404 unknown", C.isUnknownJobResponse(
      { ok: false, _httpStatus: 404, error: "unknown job" }), true);
    eq("403 unknown nahi", C.isUnknownJobResponse(
      { ok: false, _httpStatus: 403, error: "forbidden" }), false);
    eq("ok unknown nahi", C.isUnknownJobResponse({ ok: true }), false);
    eq("null unknown nahi", C.isUnknownJobResponse(null), false);

    /* --- Reload/discover adopt chunao --- */
    const jobs = [
      { id: "a", source: "laptop", status: "done", command: "purana" },
      { id: "b", source: "call", status: "running", command: "call wala" },
      { id: "c", source: "laptop", status: "awaiting_approval",
        command: "approval wala" },
    ];
    eq("active laptop adopt, call wala nahi",
       (C.pickAdoptableJob(jobs, {}) || {}).id, "c");
    eq("done laptop adopt nahi",
       C.pickAdoptableJob([jobs[0]], {}), null);
    eq("active remote adopt",
       (C.pickAdoptableJob(
         [{ id: "r1", source: "remote-phone", status: "running" }], {}) || {}).id,
       "r1");
    eq("done remote unseen adopt (purana rawaiya)",
       (C.pickAdoptableJob(
         [{ id: "r2", source: "remote-phone", status: "done" }], {}) || {}).id,
       "r2");
    eq("done remote seen adopt nahi",
       C.pickAdoptableJob(
         [{ id: "r2", source: "remote-phone", status: "done" }],
         { r2: true }), null);
    eq("khaali list", C.pickAdoptableJob([], {}), null);
    eq("active status", ["queued", "running", "awaiting_approval"]
       .map((s) => C.isActiveJobStatus(s)), [true, true, true]);
    eq("terminal status", ["done", "failed", "stopped"]
       .map((s) => C.isActiveJobStatus(s)), [false, false, false]);

    /* --- Stored job id (reload adopt) --- */
    eq("stored roundtrip",
       C.parseStoredJob(C.serializeStoredJob("job-9", 1234)),
       { id: "job-9", savedAt: 1234 });
    eq("stored garbage", C.parseStoredJob("not json"), null);
    eq("stored khaali", C.parseStoredJob(null), null);
    eq("stored bina id", C.parseStoredJob('{"savedAt":1}'), null);

    /* --- Fetch timeout --- */
    (async () => {
      const fast = await C.fetchWithTimeout(
        async () => ({ ok: true }), "http://x", {}, 1000);
      eq("fast fetch", fast.ok, true);

      let aborted = false;
      const hanging = (url, opts) => new Promise((resolve, reject) => {
        const fail = () => {
          aborted = true;
          const e = new Error("aborted"); e.name = "AbortError";
          reject(e);
        };
        /* Asal fetch already-aborted signal par foran reject karta hai. */
        if (opts.signal.aborted) { fail(); return; }
        opts.signal.addEventListener("abort", fail);
      });
      let timeoutErr = null;
      try { await C.fetchWithTimeout(hanging, "http://x", {}, 30); }
      catch (e) { timeoutErr = e; }
      eq("timeout par reject", !!timeoutErr, true);
      eq("timeout ki pehchan", timeoutErr && timeoutErr.name, "TimeoutError");
      eq("timeout par signal abort", aborted, true);

      const caller = new AbortController();
      const pending = C.fetchWithTimeout(hanging, "http://x",
        { signal: caller.signal }, 5000);
      caller.abort();
      let callerErr = null;
      try { await pending; } catch (e) { callerErr = e; }
      eq("caller abort reject", !!callerErr, true);
      eq("caller abort timeout nahi",
         callerErr && callerErr.name !== "TimeoutError", true);

      if (failures) { console.error(failures + " failures"); process.exit(1); }
      console.log("bridge core ok");
    })().catch((e) => { console.error(e); process.exit(1); });
""")

# Wiring behavior: asal live-call.js / bridge.js DOM stub ke saath
# chala kar ws flow aur UI state verify (sirf marker nahi).
LIVE_CALL_WIRING_TEST = r"""
const fs = require("fs");
const assert = require("assert");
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
for (const id of ["callOverlay","callOrb","callWave","callStatus","callDiag",
  "callLog","callVoice","btnCallToggle","btnCallClose","btnCall",
  "btnCallLabel","chatlog"]) els[id] = new El();
global.window = global;
global.document = { querySelector: (s) => els[s.slice(1)] || null,
  createElement: () => new El() };
global.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(global, "navigator", { value: {
  mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
} });
class FakeAudioContext {
  constructor() { this.destination = {}; this.sampleRate = 48000; }
  async resume() {} close() {}
  createAnalyser() { return { fftSize: 2048, connect() {},
    getByteTimeDomainData(a) { a.fill(128); } }; }
  createBuffer(c, len) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { return { connect() {}, start() {}, stop() {} }; }
  createMediaStreamSource() { return { connect() {} }; }
  createScriptProcessor() { return { connect() {}, onaudioprocess: null }; }
}
window.AudioContext = FakeAudioContext;
let wsInstance = null;
window.WebSocket = class {
  constructor(url) { this.readyState = 1; this.sent = []; wsInstance = this; }
  send(m) { this.sent.push(JSON.parse(m)); }
  close() { this.readyState = 3; }
};
window.requestAnimationFrame = () => 1;
window.cancelAnimationFrame = () => {};
const apiCalls = [];
window.PCAgentBridge = {
  api: async (path, opts) => {
    apiCalls.push(path);
    if (path === "/api/live/token") return { ok: true, token: "t", model: "m" };
    if (path === "/api/command") return { ok: true, job: { id: "job1" } };
    if (path === "/api/jobs/job1/stop") return { ok: true };
    if (path === "/api/jobs/job1")
      return { ok: true, job: { id: "job1", status: "running" } };
    return { ok: true };
  },
  setAgentState() {}, noteLocalCallRef() {},
  rememberCurrentJob(id, src) { apiCalls.push("remember:" + id + ":" + src); },
  forgetCurrentJob(id) { apiCalls.push("forget:" + id); },
};
eval(fs.readFileSync(process.argv[2], "utf8"));
const flush = async () => { for (let i = 0; i < 20; i++)
  await new Promise((r) => setImmediate(r)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function msg(obj) {
  await wsInstance.onmessage({ data: JSON.stringify(obj) });
  await flush();
}
function turn(user, agent) {
  return msg({ serverContent: {
    inputTranscription: { text: user },
    outputTranscription: { text: agent },
    turnComplete: true } });
}
function nudges() {
  return wsInstance.sent.filter((m) => m.clientContent);
}
(async () => {
  els.btnCallToggle._listeners.click();
  await flush();
  wsInstance.onopen();
  await msg({ setupComplete: {} });

  // Task + access nahi, tool nahi -> nudge lazmi (dead code fix).
  await turn("screen dikhao", "mere paas access nahi hai");
  assert.strictEqual(nudges().length, 1, "pehla nudge gaya");
  assert.ok(JSON.stringify(nudges()[0]).includes("screen dikhao"));

  // Correction par tool call, job chala; cancellation -> backend stop.
  await msg({ toolCall: { functionCalls: [
    { id: "fc1", name: "pc_command", args: { command: "screen dikhao" } }] } });
  await sleep(100);
  assert.ok(apiCalls.includes("/api/command"), "job start hua");
  assert.ok(apiCalls.includes("remember:job1:call"), "job yaad rakha");
  await msg({ toolCallCancellation: { ids: ["fc1"] } });
  await flush();
  assert.ok(apiCalls.includes("/api/jobs/job1/stop"),
    "cancellation par chal raha job stop hua: " + apiCalls.join(","));
  await sleep(1000); // poll loop cancel dekh kar niklay
  const toolResponses = wsInstance.sent.filter((m) => m.toolResponse);
  assert.strictEqual(toolResponses.length, 0,
    "cancelled call ka toolResponse nahi gaya");
  await turn("", "rok diya yaar");

  // Flag poisoning nahi: agli nayi request par dobara nudge.
  await turn("Gmail check karo", "hmm");
  assert.strictEqual(nudges().length, 2, "agli request par guard armed");

  // Correction turn tool ke baghair khatam -> loop nahi.
  await turn("", "mere paas access nahi hai");
  assert.strictEqual(nudges().length, 2, "nudge loop nahi");

  // Sirf noun sawal -> nudge nahi.
  await turn("VS Code kya hai?", "ek editor hai");
  assert.strictEqual(nudges().length, 2, "noun sawal par nudge nahi");

  console.log("live-call wiring ok");
})().catch((e) => { console.error(e); process.exit(1); });
"""

BRIDGE_WIRING_TEST = r"""
const fs = require("fs");
const assert = require("assert");
class El {
  constructor() {
    this.className = ""; this.textContent = ""; this.value = "";
    this.disabled = false; this.children = []; this.style = {};
    this.scrollTop = 0; this.scrollHeight = 0; this._listeners = {};
    this.hidden = false; this.type = ""; this.title = "";
    this._attrs = {}; this._html = "";
    const s = new Set();
    this.classList = { add: (c) => s.add(c), remove: (c) => s.delete(c),
      contains: (c) => s.has(c),
      toggle: (c, force) => { if (force) s.add(c); else s.delete(c); } };
  }
  addEventListener(n, fn) { (this._listeners[n] = this._listeners[n] || []).push(fn); }
  appendChild(c) { this.children.push(c); return c; }
  querySelector() { return new El(); }
  querySelectorAll() { return []; }
  closest() { return null; }
  setAttribute(k, v) { this._attrs[k] = v; }
  getAttribute(k) { return this._attrs[k] || null; }
  focus() {}
  remove() {}
  set innerHTML(v) { this._html = v; }
  get innerHTML() { return this._html; }
}
const els = {};
function elFor(sel) { return els[sel] || (els[sel] = new El()); }
global.window = global;
global.document = {
  querySelector: (s) => elFor(s),
  querySelectorAll: () => [],
  createElement: () => new El(),
  body: new El(),
  visibilityState: "visible",
  hasFocus: () => true,
  addEventListener() {},
  dispatchEvent() { return true; },
};
global.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } };
global.Event = class { constructor(n) { this.type = n; } };
const store = new Map();
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
// Reload wala stored job: approval par atka hua.
store.set("pcAgentCurrentJobV1",
  JSON.stringify({ id: "job-stored", savedAt: 1, source: "laptop" }));

let jobStoredStatus = "awaiting_approval";
let commandMode = "hang"; // hang | ok
const fetchCalls = [];
global.fetch = (url, opts) => {
  const path = String(url).replace(/^http:\/\/127\.0\.0\.1:\d+/, "");
  fetchCalls.push(path);
  const reply = (status, body) => Promise.resolve({
    status, json: async () => body });
  if (path === "/api/system")
    return reply(200, { ok: true, cpu: 1, ram: 2, disk: 3, uptime_seconds: 60 });
  if (path === "/api/jobs/job-stored") {
    if (jobStoredStatus === "gone")
      return reply(404, { ok: false, error: "unknown job" });
    return reply(200, { ok: true, job: { id: "job-stored",
      command: "Chrome kholo", source: "laptop",
      status: jobStoredStatus, events: [],
      approval: jobStoredStatus === "awaiting_approval"
        ? { question: "Chrome kholoon?" } : null } });
  }
  if (path === "/api/command") {
    if (commandMode === "hang") {
      return new Promise((resolve, reject) => {
        const fail = () => { const e = new Error("aborted");
          e.name = "AbortError"; reject(e); };
        if (opts.signal && opts.signal.aborted) { fail(); return; }
        if (opts.signal) opts.signal.addEventListener("abort", fail);
      });
    }
    return reply(200, { ok: true, job: { id: "job-new", source: "laptop" } });
  }
  if (path === "/api/jobs/job-new")
    return reply(200, { ok: true, job: { id: "job-new",
      command: "naya kaam", source: "laptop", status: "done",
      events: [], answer: "ho gaya" } });
  if (path === "/api/jobs") return reply(200, { ok: true, jobs: [] });
  if (path === "/api/settings")
    return reply(200, { ok: true, settings: {} });
  if (path === "/api/memory") return reply(200, { ok: true, memories: [] });
  if (path === "/api/skills") return reply(200, { ok: true, skills: [] });
  if (path === "/api/wishes") return reply(200, { ok: true, wishes: [] });
  if (path === "/api/world") return reply(200, { ok: false });
  if (path.startsWith("/api/conversation") || path.startsWith("/api/history"))
    return reply(200, { ok: true, messages: [], history: [] });
  return reply(200, { ok: true });
};

eval(fs.readFileSync(process.argv[2], "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flush = async () => { for (let i = 0; i < 30; i++)
  await new Promise((r) => setImmediate(r)); };

(async () => {
  await flush(); await sleep(50); await flush();
  // 1. Reload adopt: stored job activity + approval wapas.
  assert.strictEqual(elFor("#userbubble").textContent, "Chrome kholo",
    "stored job adopt hua");
  assert.ok(elFor("#approval").classList.contains("show"),
    "approval card wapas nazar aya");
  assert.strictEqual(elFor("#approvalText").textContent, "Chrome kholoon?");

  // 2. Backend restart: poll 404 -> saaf finish, stored clear.
  jobStoredStatus = "gone";
  await sleep(700); await flush();
  assert.ok(elFor("#activity").classList.contains("finished"),
    "404 par activity finished");
  assert.ok(elFor("#reportBody").textContent.includes("restart"),
    "404 par saaf wajah: " + elFor("#reportBody").textContent);
  assert.strictEqual(store.has("pcAgentCurrentJobV1"), false,
    "stored job clear hua");

  // 3. Submit atakay: input mehfooz, Stop chale.
  const input = elFor("#cmdinput");
  input.value = "Gmail check karo";
  const submit = elFor("#cmdform")._listeners.submit[0];
  submit({ preventDefault() {} });
  await flush();
  assert.strictEqual(input.value, "Gmail check karo",
    "submit ke darmiyan input saaf nahi hua");
  const sendClick = elFor("#btnSend")._listeners.click[0];
  sendClick(); // Stop
  await flush(); await sleep(50); await flush();
  assert.strictEqual(input.value, "Gmail check karo",
    "Stop ke baad bhi input mehfooz");
  assert.ok(elFor("#reportBody").textContent.includes("rok diya"),
    "stop ka saaf jawab: " + elFor("#reportBody").textContent);

  // 4. Dobara submit chal sakta hai (atka nahi), job yaad + khatam
  //    honay par stored clear, input ab saaf.
  commandMode = "ok";
  submit({ preventDefault() {} });
  await flush(); await sleep(700); await flush();
  assert.strictEqual(input.value, "", "job start ke baad input saaf");
  assert.strictEqual(elFor("#reportBody").textContent, "ho gaya");
  assert.strictEqual(store.has("pcAgentCurrentJobV1"), false,
    "khatam job stored se clear");

  console.log("bridge wiring ok");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
"""


class LiveCallGuardTests(unittest.TestCase):
    def test_guard_behavior_in_node(self):
        proc = run_node(LIVE_CALL_TEST, str(ROOT / "src" / "live-call.js"))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("live-call guard ok", proc.stdout)

    def test_live_call_wiring_in_node(self):
        proc = run_node(LIVE_CALL_WIRING_TEST,
                        str(ROOT / "src" / "live-call.js"))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("live-call wiring ok", proc.stdout)

    def test_cancellation_wiring(self):
        # Headless DOM ke baghair ws handler nahi chal sakta; wiring
        # marker: cancellation par backend stop endpoint call ho.
        src = (ROOT / "src" / "live-call.js").read_text(encoding="utf-8")
        self.assertIn("toolCallCancellation", src)
        self.assertIn('"/stop"', src)
        self.assertIn("createToolJobTracker", src)


class BridgeUiStateTests(unittest.TestCase):
    def test_bridge_core_behavior_in_node(self):
        proc = run_node(BRIDGE_TEST, str(ROOT / "src" / "bridge.js"))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("bridge core ok", proc.stdout)

    def test_bridge_wiring_in_node(self):
        proc = run_node(BRIDGE_WIRING_TEST, str(ROOT / "src" / "bridge.js"))
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("bridge wiring ok", proc.stdout)

    def test_ui_state_wiring(self):
        src = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        # Reload adopt: job id localStorage mein, load par adopt.
        self.assertIn("pcAgentCurrentJobV1", src)
        self.assertIn("adoptStoredJob", src)
        # Poll 404 par saaf finish.
        self.assertIn("isUnknownJobResponse", src)
        # Har fetch timeout AbortController se.
        self.assertIn("AbortController", src)
        self.assertIn("fetchWithTimeout", src)
        # Maujooda discover interval contract barqarar.
        self.assertIn("setInterval(discoverRemoteJobs, 2000)", src)


if __name__ == "__main__":
    unittest.main()
