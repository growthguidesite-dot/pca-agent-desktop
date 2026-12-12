// Worker tests with an in-memory fake D1. Run: node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import worker, { RemoteHub } from "../src/index.js";

function fakeDb() {
  const tables = { sessions: [], queue: [], tasks: [], files: [], rate: new Map(), quota: new Map(), settings: new Map() };
  let nextId = 1;
  function prepare(sql) {
    let args = [];
    const stmt = {
      bind(...a) { args = a; return stmt; },
      async first() {
        if (sql.includes("FROM remote_sessions")) return tables.sessions.find(r => r.code === args[0]) || null;
        if (sql.includes("FROM rate_limits")) return tables.rate.get(args[0]) || null;
        if (sql.includes("FROM queue WHERE id")) return tables.queue.find(r => r.id === args[0]) || null;
        if (sql.includes("FROM quota_daily")) return tables.quota.get(args[0]) || null;
        if (sql.includes("FROM settings")) return tables.settings.has("voice_persona") ? { value: tables.settings.get("voice_persona") } : null;
        return null;
      },
      async all() { return { results: [] }; },
      async run() {
        if (sql.startsWith("CREATE") || sql.startsWith("ALTER")) return { meta: { changes: 0 } };
        if (sql.includes("INSERT INTO remote_sessions")) {
          tables.sessions.push({ id: nextId++, code: args[0], created_at: args[1], expires_at: args[2], revoked: 0 });
          return { meta: { changes: 1, last_row_id: nextId - 1 } };
        }
        if (sql.includes("UPDATE remote_sessions SET revoked")) {
          const r = tables.sessions.find(x => x.code === args[0]); if (r) r.revoked = 1;
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO rate_limits")) {
          tables.rate.set(args[0], { window_start: args[1], count: 1 }); return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE rate_limits")) {
          const r = tables.rate.get(args[0]); if (r) r.count++; return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO queue")) {
          const row = { id: nextId++, command: args[0], source: "remote-phone", status: "queued", created_at: args[1], session_id: args[2], task_id: null, approval: null };
          tables.queue.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE queue SET approval")) {
          const r = tables.queue.find(x => x.id === args[1] && x.status === "awaiting_approval" && x.approval === null);
          if (!r) return { meta: { changes: 0 } };
          r.approval = args[0]; return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE queue SET status='running'")) {
          const r = tables.queue.find(x => x.id === args[0] && x.status === "queued");
          if (!r) return { meta: { changes: 0 } };
          r.status = "running"; return { meta: { changes: 1 } };
        }
        if (sql.includes("approval=NULL")) {
          const r = tables.queue.find(x => x.id === args[args.length - 1]);
          if (r) { r.status = args[0]; r.approval = null; }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO tasks")) {
          tables.tasks.push({ id: args[0], command: args[1], status: args[3], report: args[6] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE tasks SET status")) {
          const r = tables.tasks.find(x => x.id === args[args.length - 1]);
          if (!r) return { meta: { changes: 0 } };
          r.status = args[0]; if (sql.includes("report=?")) r.report = args[2];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO remote_files")) {
          const row = { id: nextId++, name: args[0], data: args[1], direction: args[2] };
          tables.files.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE queue SET status")) {
          const r = tables.queue.find(x => x.id === args[args.length - 1]);
          const lit = sql.match(/status='(\w+)'/);
          if (r) r.status = lit ? lit[1] : args[0];
          return { meta: { changes: r ? 1 : 0 } };
        }
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  }
  return { prepare, tables };
}

function env() {
  const db = fakeDb();
  return { OWNER_TOKEN: "owner-secret", GROQ_API_KEY: "groq-secret", SYSTEM_DB: db, MEMORY_DB: fakeDb(), _db: db };
}
const req = (path, opts = {}) => new Request("https://worker.example" + path, opts);
const owner = { Authorization: "Bearer owner-secret", "Content-Type": "application/json" };

test("health is minimal, owner routes need token", async () => {
  const e = env();
  const h = await worker.fetch(req("/health"), e);
  assert.equal(h.status, 200);
  assert.deepEqual(Object.keys(await h.json()).sort(), ["ok", "service"]);
  assert.equal((await worker.fetch(req("/quota"), e)).status, 401);
  assert.equal((await worker.fetch(req("/quota", { headers: { Authorization: "Bearer wrong" } }), e)).status, 401);
});

test("pairing code is 12 chars, hashed at rest, fragment URL", async () => {
  const e = env();
  const r = await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e);
  const body = await r.json();
  assert.equal(body.code.length, 12);
  assert.ok(body.remote_url.includes("/remote#code=" + body.code));
  assert.ok(!body.remote_url.includes("?code="));
  assert.notEqual(e._db.tables.sessions[0].code, body.code); // stored hashed
  assert.match(e._db.tables.sessions[0].code, /^[0-9a-f]{64}$/);
  // header auth works, wrong code rejected
  const ok = await worker.fetch(req("/remote/persona", { headers: { "X-Remote-Code": body.code } }), e);
  assert.equal(ok.status, 200);
  const bad = await worker.fetch(req("/remote/persona", { headers: { "X-Remote-Code": "AAAAAAAAAAAA" } }), e);
  assert.equal(bad.status, 401);
});

test("legacy ?code= query is rejected; header/body/fragment flow works", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  // Query-string code no longer authenticates any API route.
  assert.equal((await worker.fetch(req("/remote/persona?code=" + pair.code), e)).status, 401);
  assert.equal((await worker.fetch(req("/remote/ws?code=" + pair.code), e)).status, 401);
  const cmdQuery = await worker.fetch(req("/remote/command?code=" + pair.code, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command: "hello" }),
  }), e);
  assert.equal(cmdQuery.status, 401);
  // Old /remote?code= bookmark: re-pair page, code never embedded.
  const old = await worker.fetch(req("/remote?code=" + pair.code), e);
  const oldHtml = await old.text();
  assert.equal(old.status, 200);
  assert.ok(!oldHtml.includes(pair.code));
  assert.match(oldHtml, /expire|Generate/i);
  // Fragment page itself is served without any server-side code; the
  // page script reads #code= locally (fragment never reaches server).
  const page = await worker.fetch(req("/remote"), e);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.ok(html.includes("location.hash"));
  assert.ok(!html.includes(pair.code));
  // Header and POST-body code still authenticate.
  assert.equal((await worker.fetch(req("/remote/persona", { headers: { "X-Remote-Code": pair.code } }), e)).status, 200);
  const cmd = await worker.fetch(req("/remote/command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, command: "hello" }),
  }), e);
  assert.equal(cmd.status, 200);
});

test("approval only while awaiting, single decision, claim is atomic", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const cmd = await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, command: "delete x" }),
  }), e)).json();
  const approve = () => worker.fetch(req("/remote/approve", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, queue_id: cmd.queue_id, approved: true }),
  }), e);
  assert.equal((await approve()).status, 409); // not awaiting yet: no pre-approval
  const claim1 = await (await worker.fetch(req("/queue/update", {
    method: "POST", headers: owner, body: JSON.stringify({ queue_id: cmd.queue_id, status: "running" }),
  }), e)).json();
  assert.equal(claim1.claimed, true);
  const claim2 = await (await worker.fetch(req("/queue/update", {
    method: "POST", headers: owner, body: JSON.stringify({ queue_id: cmd.queue_id, status: "running" }),
  }), e)).json();
  assert.equal(claim2.claimed, false); // second PC cannot re-claim
  await worker.fetch(req("/queue/update", {
    method: "POST", headers: owner, body: JSON.stringify({ queue_id: cmd.queue_id, status: "awaiting_approval" }),
  }), e);
  assert.equal((await approve()).status, 200);
  assert.equal((await approve()).status, 409); // already decided: no replay/flip
});

test("hub drops forged client events, answers ping only", async () => {
  const sent = [];
  const hub = new RemoteHub({ getWebSockets: () => [], getTags: () => ["phone"] }, {});
  const ws = { send: (m) => sent.push(m) };
  await hub.webSocketMessage(ws, JSON.stringify({ type: "approval", queue_id: 1, approved: true }));
  assert.equal(sent.length, 0);
  await hub.webSocketMessage(ws, JSON.stringify({ type: "ping", at: 5 }));
  assert.equal(JSON.parse(sent[0]).type, "pong");
  await hub.webSocketMessage(ws, "x".repeat(5000));
  assert.equal(sent.length, 1);
});

test("remote page: rendered script parses, mobile UI ids and states present", async () => {
  const e = env();
  const page = await worker.fetch(req("/remote"), e);
  const html = await page.text();
  assert.equal(page.status, 200);
  // The page is a template literal in the Worker: escapes must survive
  // rendering. A literal newline inside a JS string once killed the
  // whole remote script (dead buttons, no voice) with a SyntaxError.
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  for (const id of ["call", "callLabel", "mic", "micLabel", "cmd", "send", "stop",
    "interrupt", "approval", "yes", "no", "heard", "stateLabel", "levelBar",
    "persona", "volume", "file", "upload", "downloads", "status", "reply"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing #" + id);
  }
  for (const state of ["listening", "thinking", "speaking", "error"]) {
    assert.ok(html.includes('data-state="' + state + '"') || script.includes(state), state);
  }
  assert.ok(!html.includes("?code="), "page must never use query-string code");
  assert.ok(html.includes("location.hash"), "code comes from fragment");
  assert.ok(!/webkitSpeechRecognition|new SpeechRecognition/.test(script), "no mic-fighting recognition loop");
  assert.ok(script.includes("audio/mp4"), "iOS MediaRecorder mime fallback");
  assert.ok(script.includes("unlockAudio"), "audio unlock on user gesture");
  // v3 minimal voice-orb: empty dark screen, orb, 3 small controls,
  // everything else in sheets; no card wall / big text buttons.
  for (const id of ["kbBtn", "settingsBtn", "cmdSheet", "settingsSheet", "scrim"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing v3 #" + id);
  }
  assert.ok(html.includes('class="orb"'), "center orb present");
  assert.ok(html.includes('class="controls"'), "small bottom controls");
  assert.ok(!html.includes('class="card"'), "no card wall in v3");
  assert.ok(!html.includes("Start call</span>") || html.includes('class="sr" id="callLabel"'),
    "call label is screen-reader only, no big button text");
  assert.ok(script.includes("closeSheets") && script.includes("openSheet"), "sheet wiring");
  // v4 two modes: Chat (ChatGPT-like) + Live Call (orb)
  for (const id of ["modeChat", "modeCall", "chatView", "chatLog", "chatInput",
    "chatSend", "chatMic", "chatFile", "chatStop", "screenBtn", "attachRow",
    "attachName", "attachRemove", "clearChat", "imgViewer"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing v4 #" + id);
  }
  assert.ok(html.includes('data-mode="chat"'), "chat is default mode");
  assert.ok(script.includes("pcAgentChatV1"), "chat history persisted");
  assert.ok(!script.includes('localStorage.setItem("pcAgentChatV1",JSON.stringify(CODE'),
    "pairing code never stored");
  assert.ok(script.includes("__pc_agent_screen__"), "screen-on-demand command");
  assert.ok(script.includes("/remote/stop"), "chat stop endpoint");
  assert.ok(script.includes("chatApproval"), "inline chat approval card");
});

test("remote stop is session-bound; report carries screenshot attachments", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const cmd = await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, command: "__pc_agent_screen__" }),
  }), e)).json();
  const stopBad = await worker.fetch(req("/remote/stop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "AAAAAAAAAAAA", queue_id: cmd.queue_id }),
  }), e);
  assert.equal(stopBad.status, 401);
  const stop = await worker.fetch(req("/remote/stop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, queue_id: cmd.queue_id }),
  }), e);
  assert.equal(stop.status, 200);
  assert.equal(e._db.tables.queue[0].status, "stopped");
  // PC uploads screenshot to phone store, then reports with attachment
  const up = await (await worker.fetch(req("/files/to-phone", {
    method: "POST", headers: owner,
    body: JSON.stringify({ name: "pc-screen-1.jpg", data: Buffer.from("jpegbytes").toString("base64") }),
  }), e)).json();
  assert.equal(up.ok, true);
  const rep = await worker.fetch(req("/report", {
    method: "POST", headers: owner,
    body: JSON.stringify({ task_id: "screen-1", command: "__pc_agent_screen__", outcome: "done",
      reply: "Screen bhej di hai.", steps_done: [{ action: "screenshot", detail: "x" }],
      attachments: [{ id: up.id, name: "pc-screen-1.jpg", kind: "screenshot" }, { id: "bad", name: "x" }] }),
  }), e);
  assert.equal(rep.status, 200);
  const task = e._db.tables.tasks.find(t => t.id === "screen-1");
  assert.ok(task, "screen task row created by report upsert");
  const parsed = JSON.parse(task.report);
  assert.equal(parsed.attachments.length, 1);
  assert.equal(parsed.attachments[0].kind, "screenshot");
});

test("hub selects pc-agent subprotocol, never echoes pairing code", async () => {
  // Browsers fail a WebSocket whose offered subprotocols get no
  // selection in the 101 response: phone remote showed Offline
  // forever while the PC app was open.
  const pair = [{}, { send() {} }];
  globalThis.WebSocketPair = class { constructor() { return pair; } };
  // Node's Response rejects status 101 (Workers allows it): stub it.
  const RealResponse = globalThis.Response;
  globalThis.Response = class {
    constructor(body, init = {}) {
      this.status = init.status || 200;
      this.headers = new Headers(init.headers || {});
      this.webSocket = init.webSocket;
    }
    static json(data, init = {}) { return new RealResponse(JSON.stringify(data), init); }
  };
  const accepted = [];
  const hub = new RemoteHub({
    acceptWebSocket: (ws, tags) => accepted.push(tags),
    getWebSockets: () => [],
    getTags: () => ["phone"],
  }, {});
  const res = await hub.fetch(new Request("https://hub/ws?role=phone", {
    headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "pc-agent, SECRETCODE12" },
  }));
  assert.equal(res.status, 101);
  assert.equal(res.headers.get("Sec-WebSocket-Protocol"), "pc-agent");
  assert.ok(![...res.headers.values()].join(" ").includes("SECRETCODE12"));
  assert.deepEqual(accepted, [["phone"]]);
  // PC raw socket offers no subprotocol: none selected, still 101.
  const pc = await hub.fetch(new Request("https://hub/ws?role=pc", {
    headers: { Upgrade: "websocket" },
  }));
  assert.equal(pc.status, 101);
  assert.equal(pc.headers.get("Sec-WebSocket-Protocol"), null);
  globalThis.Response = RealResponse;
});

test("tts uses a valid Orpheus voice at 24kHz; page voice/scroll fixes", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 });
  };
  try {
    for (const persona of ["jarvis", "dost", "manager", "funny", "serious", "teacher"]) {
      const r = await worker.fetch(req("/remote/tts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: pair.code, text: "Hello Sir.", persona }),
      }), e);
      assert.equal(r.status, 200, persona);
    }
  } finally { globalThis.fetch = realFetch; }
  const valid = ["autumn", "diana", "hannah", "austin", "daniel", "troy"];
  assert.equal(calls.length, 6);
  for (const c of calls) {
    assert.ok(valid.includes(c.body.voice), "invalid Orpheus voice: " + c.body.voice);
    assert.equal(c.body.sample_rate, 24000);
    assert.equal(c.body.response_format, "wav");
  }
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(script.includes("audio.playbackRate"), "server TTS playback speed set");
  assert.ok(script.includes("autoGainControl:false"), "AGC off: no noise pumping");
  assert.ok(script.includes("audioBitsPerSecond:64000"), "clearer mic bitrate");
  assert.ok(script.includes('"PC offline"') && script.includes('"Reconnecting"'),
    "pill distinguishes PC offline from phone reconnecting");
  assert.ok(html.includes("touch-action:pan-y"), "sheet touch scrolling");
  assert.ok(html.includes("-webkit-overflow-scrolling:touch"), "sheet momentum scroll");
  assert.ok(html.includes("overscroll-behavior:contain"), "sheet scroll chaining contained");
});
