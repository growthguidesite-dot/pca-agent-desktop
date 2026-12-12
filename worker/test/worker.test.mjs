// Worker tests with an in-memory fake D1. Run: node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import worker, { RemoteHub } from "../src/index.js";

function fakeDb() {
  const tables = { sessions: [], queue: [], tasks: [], files: [], facts: [], episodes: [], rate: new Map(), quota: new Map(), settings: new Map() };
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
        if (sql.includes("FROM facts")) {
          if (sql.includes("kind = ? AND key = ?")) return tables.facts.find(r => r.kind === args[0] && r.key === args[1]) || null;
          if (sql.includes("kind='skill' AND key=?")) return tables.facts.find(r => r.kind === "skill" && r.key === args[0]) || null;
          if (sql.includes("WHERE key = ?")) return tables.facts.find(r => r.key === args[0]) || null;
          return null;
        }
        return null;
      },
      async all() {
        if (sql.includes("FROM facts")) {
          let rows = [...tables.facts];
          if (sql.includes("kind = 'skill'") || sql.includes("kind='skill'")) rows = rows.filter(r => r.kind === "skill");
          else if (sql.includes("kind IN")) rows = rows.filter(r => ["preference", "personality", "habit", "mood"].includes(r.kind));
          else if (sql.includes("LIKE")) {
            rows = rows.filter(r => r.kind !== "skill");
            const terms = [...new Set(args.map(a => String(a).replace(/%/g, "").toLowerCase()))];
            rows = rows.filter(r => terms.some(t => (r.key + " " + r.value).toLowerCase().includes(t)));
          }
          return { results: rows.slice().reverse() };
        }
        if (sql.includes("FROM episodes")) return { results: tables.episodes.slice().reverse() };
        return { results: [] };
      },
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
        if (sql.includes("INSERT INTO facts")) {
          const hasSource = sql.includes("source");
          const row = hasSource
            ? { id: nextId++, key: args[0], value: args[1], kind: args[2], source: args[3], created_at: args[4], updated_at: args[5] }
            : { id: nextId++, key: args[0], value: args[1], kind: args[2], source: null, created_at: args[3], updated_at: args[4] };
          tables.facts.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE facts SET")) {
          const r = tables.facts.find(x => x.id === args[args.length - 1]);
          if (r) {
            r.value = args[0];
            if (sql.includes("kind = ?")) r.kind = args[1];
            if (sql.includes("source = ?")) r.source = sql.includes("kind = ?") ? args[2] : args[1];
            r.updated_at = args[args.length - 2];
          }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("DELETE FROM facts")) {
          const before = tables.facts.length;
          tables.facts = tables.facts.filter(x => x.id !== args[0]);
          return { meta: { changes: before - tables.facts.length } };
        }
        if (sql.includes("INSERT INTO episodes")) {
          tables.episodes.push({ id: nextId++, command: args[0], summary: args[1], outcome: args[2], created_at: args[3] });
          return { meta: { changes: 1 } };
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
  const mem = fakeDb();
  return { OWNER_TOKEN: "owner-secret", GROQ_API_KEY: "groq-secret", SYSTEM_DB: db, MEMORY_DB: mem, _db: db, _mem: mem };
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

test("tts uses a valid Orpheus voice, wav only; page voice/scroll fixes", async () => {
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
    assert.equal(c.body.sample_rate, undefined, "sample_rate unconfirmed for Orpheus: must not send");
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

test("brain: dost Roman Urdu prompt, fake abilities dropped, auto-memory with secret guard", async () => {
  const e = env();
  const calls = [];
  const realFetch = globalThis.fetch;
  let plan = {
    steps: [
      { action: "send", detail: "WhatsApp par bhej do" },
      { action: "pay", detail: "bill pay karo" },
      { action: "open_app", detail: "Chrome" },
    ],
    reply: "Theek hai yaar, Chrome khol raha hoon.",
    remember: [
      { kind: "preference", key: "Pasandeeda Chai", value: "Adrak wali chai pasand hai" },
      { kind: "mood", key: "mood_aaj", value: "Aaj thaka hua aur sust mood hai" },
      { kind: "fact", key: "bank_password", value: "hunter2-secret" },
      { kind: "fact", key: "card", value: "4111 1111 1111 1111" },
      { kind: "fact", key: "api", value: "token sk-abcdefgh12345678" },
    ],
  };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  };
  try {
    const r = await worker.fetch(req("/brain", {
      method: "POST", headers: owner,
      body: JSON.stringify({ prompt: "Chrome kholo, aur haan mujhe adrak wali chai pasand hai" }),
    }), e);
    assert.equal(r.status, 200);
    const body = await r.json();
    // Fake abilities never reach the desktop; no approval for them.
    assert.deepEqual(body.plan.steps.map(s => s.action), ["open_app"]);
    assert.equal(body.needs_approval, false);
    assert.ok(!("remember" in body.plan), "remember stays server-side");
    // Prompt: dost, Roman Urdu, no English-only, no wishes taqreer.
    const system = calls[0].body.messages[0].content;
    assert.match(system, /dost jaisa/);
    assert.match(system, /Roman Urdu/);
    assert.ok(!system.includes("Work in English only"));
    assert.ok(!system.includes("WISHES RULE"));
    assert.ok(!system.includes("SELF-REPORT"));
    assert.match(system, /SECRET KABHI YAAD NA RAKHO/);
    assert.match(system, /APNI KAMI KHUD PEHCHANO AUR BATAO/);
    assert.match(system, /mangne ya bheek wala andaaz nahi/);
    assert.match(system, /doosray AI ye kaam kar rahe hain/);
    assert.match(system, /khud ko access dene ki koshish kabhi na karo/);
    assert.match(system, /kind 'wishlist'/);
    assert.ok(!system.includes("send, delete, pay, post"), "fake abilities not offered");
    // Auto-memory saved without asking, with source; secrets refused.
    const facts = e._mem.tables.facts;
    assert.equal(facts.length, 2);
    const chai = facts.find(f => f.key === "pasandeeda_chai");
    assert.equal(chai.kind, "preference");
    assert.equal(chai.source, "conversation");
    assert.ok(chai.updated_at);
    assert.ok(!JSON.stringify(facts).includes("hunter2"));
    assert.ok(!JSON.stringify(facts).includes("4111"));
    assert.ok(!JSON.stringify(facts).includes("sk-"));
    // Same kind+key replaces, does not duplicate.
    plan = { steps: [], reply: "Note kar liya yaar.",
      remember: [{ kind: "preference", key: "pasandeeda_chai", value: "Ab doodh patti pasand hai" }] };
    const r2 = await worker.fetch(req("/brain", {
      method: "POST", headers: owner, body: JSON.stringify({ prompt: "ab doodh patti pasand hai" }),
    }), e);
    assert.equal(r2.status, 200);
    const chaiRows = e._mem.tables.facts.filter(f => f.key === "pasandeeda_chai");
    assert.equal(chaiRows.length, 1);
    assert.match(chaiRows[0].value, /doodh patti/);
    // Agent ki apni khwahish wishlist kind mein save hoti hai.
    plan = { steps: [], reply: "Yaar mujhe live screen ki kami hai.",
      remember: [{ kind: "wishlist", key: "khwahish_live_screen", value: "Live screen chahiye taake kaam dekh kar verify kar sakoon" }] };
    const r3 = await worker.fetch(req("/brain", {
      method: "POST", headers: owner, body: JSON.stringify({ prompt: "teri khwahishen kya hain" }),
    }), e);
    assert.equal(r3.status, 200);
    const wish = e._mem.tables.facts.find(f => f.key === "khwahish_live_screen");
    assert.equal(wish.kind, "wishlist");
  } finally { globalThis.fetch = realFetch; }
});

test("memory recall crosses Roman Urdu/English; profile always rides along; manual secret refused", async () => {
  const e = env();
  e._mem.tables.facts.push(
    { id: 1, key: "favourite_drink", value: "Adrak chai", kind: "preference", source: "conversation", updated_at: "2026-12-12T00:00:00Z" },
    { id: 2, key: "work_style", value: "Raat ko zyada kaam karta hai", kind: "habit", source: "conversation", updated_at: "2026-12-12T00:00:00Z" },
    { id: 3, key: "random", value: "unrelated zzz", kind: "fact", source: null, updated_at: "2026-12-12T00:00:00Z" },
  );
  const r = await worker.fetch(req("/memory?query=" + encodeURIComponent("meri pasand kya hai"), { headers: owner }), e);
  assert.equal(r.status, 200);
  const keys = (await r.json()).memories.map(m => m.key);
  assert.ok(keys.includes("favourite_drink"), "pasand -> favourite/preference synonym recall");
  assert.ok(keys.includes("work_style"), "core profile (habit) included without keyword");
  assert.ok(!keys.includes("random"), "unrelated fact not dragged in");
  // Manual save: secret refused, normal fact saved with source.
  const bad = await worker.fetch(req("/memory", {
    method: "POST", headers: owner,
    body: JSON.stringify({ key: "wifi_password", value: "abc12345" }),
  }), e);
  assert.equal(bad.status, 400);
  assert.ok(!e._mem.tables.facts.some(f => f.key === "wifi_password"));
  const good = await worker.fetch(req("/memory", {
    method: "POST", headers: owner,
    body: JSON.stringify({ key: "dost_ka_naam", value: "Ali", kind: "person" }),
  }), e);
  assert.equal(good.status, 200);
  assert.equal(e._mem.tables.facts.find(f => f.key === "dost_ka_naam").source, "owner-manual");
});

test("persona is voice choice only; default dost voice, dost ack", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const d = await (await worker.fetch(req("/remote/persona", { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(d.persona.id, "dost");
  assert.equal(d.persona.ack, "Theek hai yaar, kar raha hoon.");
  assert.ok(!("style" in d.persona), "no per-persona character style");
  for (const p of d.personas) assert.match(p.name, /awaaz$/);
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.ok(html.includes("Hannah awaaz"));
  assert.ok(!html.includes("Calm Jarvis"));
  assert.ok(!html.includes("Voice character"));
});

test("call STT drops silence hallucinations, keeps clear speech and real thanks", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  let whisper = null;
  const sentForms = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    sentForms.push(opts.body);
    return Response.json(whisper);
  };
  const stt = async (mode) => {
    const fd = new FormData();
    fd.append("code", pair.code);
    fd.append("audio", new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" }), "audio.wav");
    fd.append("seconds", "2");
    fd.append("mode", mode);
    const r = await worker.fetch(req("/remote/stt", { method: "POST", body: fd }), e);
    assert.equal(r.status, 200);
    return r.json();
  };
  const seg = (noSpeech, avgLog) => [{ no_speech_prob: noSpeech, avg_logprob: avgLog }];
  try {
    // Silence/noise hallucination: stock phrase + nobody spoke.
    whisper = { text: "Thank you.", segments: seg(0.9, -1.2) };
    let d = await stt("call");
    assert.equal(d.suspect, true); assert.equal(d.text, "");
    // Real, clear "thank you": kept, phone answers as dost, no PC action.
    whisper = { text: "Thank you.", segments: seg(0.05, -0.2) };
    d = await stt("call");
    assert.equal(d.suspect, false); assert.equal(d.text, "Thank you.");
    // YouTube stock phrase is never a PC command in call mode.
    whisper = { text: "Thanks for watching!", segments: seg(0.05, -0.2) };
    d = await stt("call");
    assert.equal(d.suspect, true); assert.equal(d.text, "");
    // Any text where every segment says no speech: dropped.
    whisper = { text: "Chrome kholo", segments: seg(0.95, -1.5) };
    d = await stt("call");
    assert.equal(d.suspect, true); assert.equal(d.text, "");
    // Clear real command: kept.
    whisper = { text: "Chrome kholo", segments: seg(0.04, -0.3) };
    d = await stt("call");
    assert.equal(d.suspect, false); assert.equal(d.text, "Chrome kholo");
    // Hold/chat mic: owner reviews text before sending, never filtered.
    whisper = { text: "Thank you.", segments: seg(0.9, -1.2) };
    d = await stt("hold");
    assert.equal(d.suspect, false); assert.equal(d.text, "Thank you.");
    // Temperature 0 sent to Whisper to cut hallucinations.
    assert.equal(sentForms[0].get("temperature"), "0");
    assert.equal(sentForms[0].get("response_format"), "verbose_json");
  } finally { globalThis.fetch = realFetch; }
});

test("remote page: Stop/End cancel pending voice, VAD gates silence, gratitude stays local", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  // Generation guard: Stop/End during transcription queues nothing.
  assert.ok(script.includes("function cancelPendingVoice()"), "cancel helper");
  assert.ok(script.includes("gen!==voiceGen||!callOn"), "in-flight STT discarded after Stop/End");
  assert.ok(script.includes("seenGen!==voiceGen"), "in-progress segment discarded after Stop");
  assert.ok(script.includes('await sendCommand(text,gen)'), "command carries generation");
  // Call-mode Stop really stops the queued task, not just speech.
  const stopHandler = script.slice(script.indexOf('$("stop").addEventListener'));
  assert.ok(stopHandler.slice(0, 400).includes("/remote/stop"), "call Stop hits /remote/stop");
  assert.ok(stopHandler.slice(0, 400).includes("cancelPendingVoice"), "call Stop cancels pending");
  // Silence gate: mostly-silence segments never reach Whisper.
  assert.ok(script.includes("voicedMs<250"), "voiced-duration gate");
  assert.ok(script.includes("triggerFrames<2"), "sustained-speech trigger, not one frame");
  assert.ok(script.includes("echoGuardUntil"), "agent-voice echo guard after TTS");
  assert.ok(script.includes('transcribeBlob(blob,"audio/wav",seconds,"call")'), "call mode flagged for server filter");
  assert.ok(script.includes("d.suspect"), "suspect transcript sends nothing");
  // Real thanks: local dost reply, no queueCommand on that path.
  assert.ok(script.includes("isGratitude(d.text)"), "gratitude handled locally");
  assert.ok(script.includes("Koi baat nahi yaar"), "dost thanks reply");
});

test("remote page: chat mode ends call + mic off, no background listening, voice cannot self-interrupt", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  // Mode switch really ends the call, it does not just change the screen.
  const setMode = script.slice(script.indexOf("function setMode(mode)"));
  assert.ok(setMode.slice(0, 900).includes('if(mode==="chat"){endCall('), "chat switch ends call");
  assert.ok(setMode.slice(0, 900).includes('if(mode==="call")stopChatRecording(true)'), "call switch stops chat mic");
  // endCall: pending voice cancelled, mic tracks stopped, ctx closed.
  const endCall = script.slice(script.indexOf("function endCall(msg)"));
  assert.ok(endCall.slice(0, 700).includes("cancelPendingVoice()"), "endCall cancels pending voice");
  assert.ok(endCall.slice(0, 700).includes("callStream.getTracks().forEach(t=>t.stop())"), "mic tracks stopped");
  assert.ok(endCall.slice(0, 700).includes("callStream=null"), "stream released");
  assert.ok(endCall.slice(0, 700).includes("c.close()"), "audio context closed");
  // Defense in depth: VAD loop itself refuses to listen outside call mode.
  assert.ok(script.includes('if(!callOn||document.body.dataset.mode!=="call")return'), "VAD gated to call mode");
  // Page background -> mic off.
  assert.ok(script.includes("if(document.hidden){endCall("), "hidden page ends call");
  // Chat mic only on explicit tap, discard on switch, 60s auto-stop.
  assert.ok(script.includes("chatRecCancel"), "chat recording discard flag");
  assert.ok(script.includes("},60000)"), "chat mic auto-stop");
  // Agent cannot barge-in on its own echo: high sustained threshold.
  assert.ok(script.includes("Math.max(.10,noise*12)"), "echo-proof barge threshold");
  assert.ok(script.includes("bargeFrames<12"), "sustained barge-in only");
  // Playback failure falls back to browser voice instead of silence.
  assert.ok(script.includes("browser awaaz chali"), "play failure -> browser fallback");
  // Volume accidentally 0 (slider drag while scrolling) rescued on call start.
  assert.ok(script.includes("if(volume<0.6){volume=1;"), "volume rescue");
  // Faster turns: small first TTS chunk, 800ms call poll, TTS timeouts.
  assert.ok(script.includes("out[0].length>90"), "small first TTS chunk");
  assert.ok(script.includes("setTimeout(r,800)"), "800ms reply poll in call");
  assert.ok(script.includes("ctl.abort(),12000"), "client TTS timeout");
});

test("brain: invented worker-stop blocked, [natija] never leaks, Roman Urdu clarification", async () => {
  const e = env();
  // Contaminated history: stored reply already carries the internal
  // annotation and the episode outcome is pending. Neither may be
  // shown to the model inside the reply text again.
  e._mem.tables.episodes.push({
    id: 1,
    command: "VS kholo naye folder mein",
    summary: JSON.stringify({ reply: "Theek hai yaar. [natija: pending]" }),
    outcome: "pending",
    created_at: "2026-12-12T00:00:00Z",
  });
  const calls = [];
  const realFetch = globalThis.fetch;
  let plan = {
    steps: [{ action: "run_code", detail: "taskkill /IM worker.exe /F" }],
    reply: "I need the worker's name or ID to stop it, and the name you'd like for the new folder in VS. Once I have those, I'll stop the worker, open VS, and create the folder. [natija: pending]",
  };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  };
  const brain = async (prompt) => {
    const r = await worker.fetch(req("/brain", {
      method: "POST", headers: owner, body: JSON.stringify({ prompt }),
    }), e);
    assert.equal(r.status, 200);
    return r.json();
  };
  try {
    // The exact screenshot case: owner correcting a misheard command.
    let body = await brain("I didn't say that I just opened VS and opened it in new folder.");
    assert.deepEqual(body.plan.steps, [], "no invented stop step runs");
    assert.equal(body.needs_approval, false);
    assert.ok(!body.plan.reply.includes("[natija"), "annotation stripped");
    assert.ok(!/worker'?s name or ID/i.test(body.plan.reply), "no invented ID ask");
    assert.match(body.plan.reply, /ghalat samjha/, "Roman Urdu clarification");
    // Prompt guards + history hygiene.
    const system = calls[0].body.messages[0].content;
    assert.match(system, /jawab HAMESHA Roman Urdu/);
    assert.ok(!system.includes("Owner English bole to English"), "no English exception");
    assert.match(system, /SAMAJH NA AAYE TO RUKO/);
    assert.match(system, /KAAM INVENT NA KARO/);
    assert.match(system, /yaar, tum, tujhe keh kar bulao/, "brain: dost wala lehja PC aur mobile dono par");
    assert.match(system, /HALKA DOSTANA ROAST/, "brain: halka dostana roast");
    assert.match(system, /halka maza zyada, mirchi bohat hi kam/, "roast level: maza zyada, mirchi bohat kam");
    assert.match(system, /kabhi zaleel, insult ya neecha dikhana nahi/, "roast hadd: zaleel nahi");
    assert.match(system, /hassas topic.*roast kabhi nahi/, "roast hadd: hassas topic nahi");
    assert.match(system, /memory ki baat invent kabhi na karo/, "roast sirf asal yaad se");
    assert.match(system, /Gussa zyada ho to roast bilkul kam ya band/, "gussa zyada to roast band");
    assert.match(system, /approval par bilkul serious raho, wahan roast band/, "approval par roast band");
    const historyText = calls[0].body.messages.map(m => m.content).join("\n");
    assert.ok(!historyText.includes("[natija:"), "history carries no annotation");
    // Annotation in an otherwise fine reply is stripped, steps kept.
    plan = { steps: [{ action: "open_app", detail: "Chrome" }],
             reply: "Theek hai yaar, Chrome khol raha hoon. [natija: pending] [status: running]" };
    body = await brain("Chrome kholo");
    assert.deepEqual(body.plan.steps.map(s => s.action), ["open_app"]);
    assert.equal(body.plan.reply, "Theek hai yaar, Chrome khol raha hoon.");
    // Correction turn with planned steps: nothing runs, clarification.
    plan = { steps: [{ action: "open_app", detail: "VS Code" }],
             reply: "Theek hai yaar, VS khol raha hoon." };
    body = await brain("Maine ye nahi kaha tha");
    assert.deepEqual(body.plan.steps, []);
    assert.match(body.plan.reply, /ghalat samjha/);
    // A real, explicit stop request is NOT blocked by the guard.
    plan = { steps: [{ action: "run_code", detail: "Stop-Process -Name worker" }],
             reply: "Theek hai yaar, worker band kar raha hoon." };
    body = await brain("worker band karo");
    assert.deepEqual(body.plan.steps.map(s => s.action), ["run_code"]);
    assert.equal(body.needs_approval, true, "run_code still needs approval");
    assert.match(body.plan.reply, /worker band/);
  } finally { globalThis.fetch = realFetch; }
});

test("tts provider failure surfaces status; page shows voice diagnostic", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "rate limited" }), { status: 429 });
  try {
    const r = await worker.fetch(req("/remote/tts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pair.code, text: "Haan yaar.", persona: "dost" }),
    }), e);
    assert.equal(r.status, 502);
    const d = await r.json();
    assert.equal(d.provider_status, 429, "provider status must reach the phone diagnostic");
  } finally { globalThis.fetch = realFetch; }
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(html.includes('id="voiceDiag"'), "visible voice diagnostic line");
  assert.ok(script.includes("decodeAudioData"), "WebAudio playback path");
  assert.ok(script.includes("provider_status"), "client shows provider status");
  assert.ok(script.includes("now-lastVoice>750"), "0.75s silence window");
  assert.ok(!script.includes("catch{return null}"), "TTS errors never swallowed silently");
});

test("gemini live spike: test page, token endpoint auth, mint via secret", async () => {
  const e = env();
  const page = await worker.fetch(req("/remote/live-test"), e);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("BidiGenerateContentConstrained"), "ephemeral token websocket endpoint");
  assert.ok(html.includes("audio/pcm;rate=16000"), "mic PCM 16kHz");
  assert.ok(!html.includes("GEMINI_API_KEY"), "real key never in page");
  for (const v of ["Puck", "Achird", "Fenrir", "Sadachbia", "Zubenelgenubi", "Umbriel"]) {
    assert.ok(html.includes(`value="${v}"`), `young voice option ${v}`);
  }
  assert.ok(html.includes('value="Fenrir" selected'), "default Live preset is Fenrir, closest energy to chosen style");
  assert.ok(html.includes("voiceName:voiceEl.value"), "selected voice sent in Live setup");
  assert.ok(html.includes("pcagent_voice_v3cheeky"), "voice choice remembered under fresh key so old saved voice cannot override chosen style");
  assert.ok(html.includes("Teesri wali shararti dost awaaz"), "chosen #3 style labelled on page");
  assert.ok(html.includes('src="/remote/live-test/preview.mp3"'), "custom #3 TTS preview player on page");
  assert.ok(html.includes("custom awaaz abhi seedhi nahi lagti"), "page honestly says custom voice is not directly in Live");
  assert.ok(html.includes("paas baitha yaar"), "Live instruction: naram apna sa dost lehja, user feedback par");
  assert.ok(html.includes("announcer ya overacting wala bilkul nahi"), "no announcer/overacting lehja");
  assert.ok(html.includes("Preview abhi purana hai"), "page honestly says preview is old, naya lehja call mein");
  assert.ok(html.includes("Apni kami khud pehchan kar dost ki tarah"), "Live instruction: agent apni kami pehchan kar bata sakta hai");
  assert.ok(html.includes("khud ko access kabhi na do"), "Live instruction: access sirf approval se");
  assert.ok(html.includes("hansane ki koshish karo"), "mood-lifting friend behaviour in instruction");
  assert.ok(html.includes("HALKA DOSTANA ROAST"), "Live instruction: halka dostana roast");
  assert.ok(html.includes("Mirchi wala hissa kabhi kabhi aur bohat halka"), "Live roast level: mirchi bohat kam");
  assert.ok(html.includes("kabhi zaleel, insult ya neecha dikhana nahi"), "Live roast hadd: zaleel nahi");
  assert.ok(html.includes("yaad ki baat invent kabhi na karo"), "Live roast sirf asal yaad se");
  assert.ok(html.includes("Gussa zyada ho to roast bilkul kam ya band"), "Live: gussa zyada to roast band");
  const preview = await worker.fetch(req("/remote/live-test/preview.mp3"), e);
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get("content-type"), /audio\/mpeg/);
  const previewBytes = new Uint8Array(await preview.arrayBuffer());
  assert.ok(previewBytes.length > 50000, "preview mp3 has real audio bytes");
  assert.equal(String.fromCharCode(previewBytes[0], previewBytes[1], previewBytes[2]), "ID3", "preview is an mp3");
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  const unauth = await worker.fetch(req("/remote/live-token", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }), e);
  assert.equal(unauth.status, 401, "no code and no owner token means no live token");
  const noKey = await worker.fetch(req("/remote/live-token", {
    method: "POST", headers: owner, body: "{}",
  }), e);
  assert.equal(noKey.status, 503, "missing Worker secret is reported, not hidden");
  e.GEMINI_API_KEY = "test-secret-not-real";
  const realFetch = globalThis.fetch;
  let seenUrl = "", seenKey = "";
  globalThis.fetch = async (url, opts) => {
    seenUrl = String(url); seenKey = opts.headers["x-goog-api-key"];
    return new Response(JSON.stringify({ name: "auth_tokens/test-token" }), { status: 200 });
  };
  try {
    const ok = await worker.fetch(req("/remote/live-token", {
      method: "POST", headers: owner, body: JSON.stringify({ model: "gemini-3.8-live" }),
    }), e);
    assert.equal(ok.status, 200);
    const d = await ok.json();
    assert.equal(d.token, "auth_tokens/test-token");
    assert.equal(d.model, "gemini-3.8-live");
    assert.ok(seenUrl.endsWith("/v1beta/auth_tokens"));
    assert.equal(seenKey, "test-secret-not-real", "key goes only to Google mint endpoint");
  } finally { globalThis.fetch = realFetch; }
});

test("mobile call: Gemini Live primary, pc_command tool, purani pipeline fallback", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script), "remote page script parses with Live call code");
  assert.ok(script.includes("/remote/live-token"), "mobile call mints ephemeral token, real key kabhi phone par nahi");
  assert.ok(script.includes("BidiGenerateContentConstrained"), "Gemini Live websocket");
  assert.ok(script.includes("pc_command"), "PC kaam Live call se tool ke zariye");
  assert.ok(script.includes("toolResponse"), "tool result wapas Live ko, ho gaya result ke baghair nahi");
  assert.ok(script.includes("poll(true)"), "tool reply dobara TTS se nahi bolta, Live khud bolta hai");
  assert.ok(script.includes("HALKA DOSTANA ROAST"), "mobile Live mein wohi dost lehja + halka roast");
  assert.ok(script.includes("purani call chala raha hoon"), "Live na jude to fallback, wajah diag mein saaf");
  assert.ok(script.includes("stopLiveCall()"), "call band/chat par Live + mic band");
  assert.ok(script.includes("aaj ki free server awaaz ki limit khatam hai"), "quota wajah saaf Roman Urdu mein");
  assert.ok(script.includes("provider 400 terms"), "provider 400 (model terms) quota se alag, saaf wajah");
  assert.ok(script.includes("serverDown"), "quota par baaki jumlay server se nahi mangta");
  assert.ok(script.includes("VOICE_BOOST=2.8"), "Live awaaz halki/thaki thi, playback boost");
  assert.ok(script.includes("createDynamicsCompressor"), "boost ke saath limiter, awaaz phate nahi");
  assert.ok(script.includes("awaaz saaf aur buland rakho"), "buland awaaz ki hidayat, lehja wohi naram dost");
  assert.ok(script.includes("volume<0.6"), "call shuru par kam saved volume full par wapas");
  assert.ok(!html.includes("GEMINI_API_KEY"), "real key page mein nahi");
});
