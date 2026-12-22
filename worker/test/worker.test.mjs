// Worker tests with an in-memory fake D1. Run: node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import worker, { RemoteHub, cleanReply } from "../src/index.js";
import { createHash } from "node:crypto";

function fakeDb() {
  const tables = { sessions: [], queue: [], tasks: [], files: [], facts: [], episodes: [], conversation: [], pushSubs: [], pushSent: new Set(), diary: [], goals: [], knowledge: [], uiBundles: [], rate: new Map(), quota: new Map(), settings: new Map() };
  let nextId = 1;
  function prepare(sql) {
    let args = [];
    const stmt = {
      bind(...a) { args = a; return stmt; },
      async first() {
        if (sql.includes("FROM ui_bundles")) {
          if (sql.includes("WHERE ui_version")) return tables.uiBundles.find(r => r.ui_version === args[0]) || null;
          return [...tables.uiBundles].sort((a, b) => b.ui_version - a.ui_version)[0] || null;
        }
        if (sql.includes("FROM remote_sessions")) return tables.sessions.find(r => r.code === args[0]) || null;
        if (sql.includes("FROM rate_limits")) return tables.rate.get(args[0]) || null;
        if (sql.includes("FROM queue WHERE id")) return tables.queue.find(r => r.id === args[0]) || null;
        if (sql.includes("FROM quota_daily")) return tables.quota.get(args[0]) || null;
        if (sql.includes("FROM settings")) { const k = sql.includes("key=?") ? args[0] : sql.includes("agent_mood") ? "agent_mood" : "voice_persona"; return tables.settings.has(k) ? { value: tables.settings.get(k) } : null; }
        if (sql.includes("FROM agent_diary")) return tables.diary.find(r => r.day === args[0]) || null;
        if (sql.includes("FROM agent_goals")) return tables.goals.find(r => r.key === args[0]) || null;
        if (sql.includes("FROM agent_knowledge")) return tables.knowledge.find(r => r.key === args[0]) || null;
        if (sql.includes("FROM conversation")) {
          if (sql.includes("text = ?")) return [...tables.conversation].reverse().find(r => r.role === args[0] && r.source === args[1] && r.kind === args[2] && r.text === args[3]) || null;
          return tables.conversation.find(r => r.ref === args[0]) || null;
        }
        if (sql.includes("FROM tasks")) {
          if (sql.includes("WHERE idempotency_key = ?")) return tables.tasks.find(r => r.idempotency_key === args[0]) || null;
          if (sql.includes("WHERE id = ?")) return tables.tasks.find(r => r.id === args[0]) || null;
          if (sql.includes("WHERE command = ?")) return [...tables.tasks].reverse().find(r => r.command === args[0]) || null;
          const fin = tables.tasks.filter(r => ["done","failed","stopped"].includes(r.status)); return fin[fin.length - 1] || null;
        }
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
          if (sql.includes("kind = 'wishlist'")) rows = rows.filter(r => r.kind === "wishlist");
          else if (sql.includes("kind = 'lesson'")) rows = rows.filter(r => r.kind === "lesson");
          else if (sql.includes("kind = 'skill'") || sql.includes("kind='skill'")) rows = rows.filter(r => r.kind === "skill");
          else if (sql.includes("kind IN")) rows = rows.filter(r => ["preference", "personality", "habit", "mood", "wishlist", "lesson"].includes(r.kind));
          else if (sql.includes("LIKE")) {
            rows = rows.filter(r => r.kind !== "skill");
            const terms = [...new Set(args.map(a => String(a).replace(/%/g, "").toLowerCase()))];
            rows = rows.filter(r => terms.some(t => (r.key + " " + r.value).toLowerCase().includes(t)));
          }
          return { results: rows.slice().reverse() };
        }
        if (sql.includes("FROM agent_diary")) return { results: [...tables.diary].sort((a,b)=>b.day.localeCompare(a.day)).slice(0, args[0] || 7) };
        if (sql.includes("FROM agent_goals")) return { results: [...tables.goals].reverse() };
        if (sql.includes("FROM agent_knowledge")) return { results: [...tables.knowledge].reverse() };
        if (sql.includes("FROM queue")) {
          let rows = [...tables.queue];
          const inList = sql.match(/status IN \(([^)]+)\)/);
          if (inList) {
            const wanted = [...inList[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
            const orStopped = /OR \(status IN \('stopped','expired'\)/.test(sql);
            rows = rows.filter(r => wanted.includes(r.status) ||
              (orStopped && ["stopped", "expired"].includes(r.status) &&
               String(r.created_at || "") >= String(args[0] || "")));
          }
          rows.sort((a, b) => /ORDER BY id ASC/.test(sql) ? a.id - b.id : b.id - a.id);
          return { results: rows };
        }
        if (sql.includes("FROM tasks")) return { results: [...tables.tasks].reverse() };
        if (sql.includes("FROM push_subscriptions")) return { results: tables.pushSubs.filter(r => r.enabled === 1) };
        if (sql.includes("FROM episodes")) return { results: tables.episodes.slice().reverse() };
        if (sql.includes("FROM conversation")) {
          let rows = [...tables.conversation].sort((a, b) => a.id - b.id);
          if (sql.includes("text LIKE")) {
            const terms = args.slice(0, -1).map(a => String(a).replace(/%/g, "").toLowerCase());
            return { results: rows.filter(r => terms.some(t => r.text.toLowerCase().includes(t))).reverse().slice(0, args.at(-1)) };
          }
          if (sql.includes("id > ?")) return { results: rows.filter(r => r.id > args[0]).slice(0, args[1]) };
          return { results: rows.reverse().slice(0, args[0]) };
        }
        return { results: [] };
      },
      async run() {
        if (sql.startsWith("CREATE") || sql.startsWith("ALTER")) return { meta: { changes: 0 } };
        if (sql.includes("INSERT INTO remote_sessions")) {
          tables.sessions.push({ id: nextId++, code: args[0], created_at: args[1], expires_at: args[2], revoked: 0 });
          return { meta: { changes: 1, last_row_id: nextId - 1 } };
        }
        if (sql.includes("UPDATE remote_sessions SET revoked")) {
          if (sql.includes("WHERE revoked = 0")) {
            let n = 0; for (const r of tables.sessions) if (!r.revoked) { r.revoked = 1; n++; }
            return { meta: { changes: n } };
          }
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
          const row = { id: nextId++, command: args[0], source: "remote-phone", status: "queued", created_at: args[1], session_id: args[2], task_id: null, approval: null, approval_question: null, approval_id: null };
          tables.queue.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE queue SET approval")) {
          const r = tables.queue.find(x => x.id === args[1] && x.status === "awaiting_approval" && x.approval === null);
          if (!r) return { meta: { changes: 0 } };
          r.approval = args[0];
          if (sql.includes("status='running'")) r.status = "running";
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE queue SET task_id")) {
          const r = tables.queue.find(x => x.id === args[1] && (x.task_id == null || x.task_id === args[0]));
          if (!r) return { meta: { changes: 0 } };
          r.task_id = args[0]; return { meta: { changes: 1 } };
        }
        if (sql.includes("status='expired'") && sql.includes("created_at <")) {
          let n = 0;
          for (const r of tables.queue) {
            if (r.status === "queued" && String(r.created_at || "") < String(args[0])) {
              r.status = "expired"; r.approval = null; n++;
            }
          }
          return { meta: { changes: n } };
        }
        if (sql.includes("UPDATE queue SET status='running'")) {
          const qid = args[args.length - 1];
          const r = tables.queue.find(x => x.id === qid && x.status === "queued");
          if (!r) return { meta: { changes: 0 } };
          r.status = "running";
          if (sql.includes("task_id=?")) r.task_id = args[0];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("approval_question=?")) {
          const r = tables.queue.find(x => x.id === args[args.length - 1] &&
            (!sql.includes("status IN ('queued','running','awaiting_approval')") ||
             ["queued", "running", "awaiting_approval"].includes(x.status)));
          if (r) {
            r.status = args[0]; r.approval = null;
            if (sql.includes("approval_question=?")) {
              const off = sql.includes("task_id=?") ? 1 : 0;
              if (off) r.task_id = args[1];
              r.approval_question = args[1 + off]; r.approval_id = args[2 + off];
            }
          }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("UPDATE tasks SET approval")) {
          const r = tables.tasks.find(x => x.id === args[1]);
          if (r) r.approval = args[0];
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO tasks")) {
          const hasIdem = sql.includes("idempotency_key");
          if (hasIdem && tables.tasks.some(r => r.idempotency_key === args[5])) {
            throw new Error("UNIQUE constraint failed: tasks.idempotency_key");
          }
          tables.tasks.push({ id: args[0], command: args[1], source: args[2], status: args[3],
            created_at: args[4] || new Date().toISOString(),
            finished_at: hasIdem ? null : (args[5] || null),
            report: hasIdem ? null : (args[6] || null), approval: null,
            idempotency_key: hasIdem ? args[5] : null });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE tasks SET status")) {
          const r = tables.tasks.find(x => x.id === args[args.length - 1]);
          if (!r) return { meta: { changes: 0 } };
          r.status = args[0]; if (sql.includes("report=?")) r.report = args[2];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO settings")) {
          if (sql.includes("VALUES(?,?)")) { tables.settings.set(args[0], args[1]); return { meta: { changes: 1 } }; }
          const k = sql.includes("agent_mood") ? "agent_mood" : "voice_persona";
          tables.settings.set(k, args[0]); return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO agent_diary")) {
          const row = { id: nextId++, day: args[0], text: args[1], mood_id: args[2], mood_name: args[3], created_at: args[4], updated_at: args[5] };
          tables.diary.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE agent_diary")) {
          const r = tables.diary.find(x => x.day === args[4]);
          if (r) { r.text = args[0]; r.mood_id = args[1]; r.mood_name = args[2]; r.updated_at = args[3]; }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO agent_goals")) {
          const row = { id: nextId++, key: args[0], title: args[1], why: args[2], status: "proposed", source: args[3], created_at: args[4], updated_at: args[5] };
          tables.goals.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE agent_goals")) {
          const r = tables.goals.find(x => x.key === args[2]);
          if (r) { r.status = args[0]; r.updated_at = args[1]; }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO agent_knowledge")) {
          const row = { id: nextId++, key: args[0], topic: args[1], title: args[2], note: args[3], sources: args[4], created_at: args[5] };
          tables.knowledge.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("DELETE FROM conversation")) {
          const before = tables.conversation.length;
          tables.conversation = [];
          return { meta: { changes: before } };
        }
        if (sql.includes("INSERT INTO conversation")) {
          const row = { id: nextId++, role: args[0], source: args[1], kind: args[2], text: args[3], ref: args[4], created_at: args[5] };
          tables.conversation.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("INSERT INTO remote_files")) {
          const row = { id: nextId++, name: args[0], data: args[1], direction: args[2] };
          tables.files.push(row); return { meta: { changes: 1, last_row_id: row.id } };
        }
        if (sql.includes("UPDATE queue SET status")) {
          const r = tables.queue.find(x => x.id === args[args.length - 1]);
          if (!r) return { meta: { changes: 0 } };
          if (sql.includes("status IN ('queued','running','awaiting_approval')") &&
              !["queued", "running", "awaiting_approval"].includes(r.status))
            return { meta: { changes: 0 } };
          if (sql.includes("status NOT IN ('stopped','expired')") &&
              ["stopped", "expired"].includes(r.status))
            return { meta: { changes: 0 } };
          const lit = sql.match(/status='(\w+)'/);
          r.status = lit ? lit[1] : args[0];
          if (sql.includes("approval=NULL")) r.approval = null;
          if (sql.includes("task_id=?")) r.task_id = args[1];
          return { meta: { changes: 1 } };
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
        if (sql.includes("INSERT INTO push_sent")) {
          if (tables.pushSent.has(args[0])) return { meta: { changes: 0 } };
          tables.pushSent.add(args[0]); return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO push_subscriptions")) {
          const ex = tables.pushSubs.find(r => r.endpoint === args[0]);
          if (ex) { ex.p256dh = args[1]; ex.auth = args[2]; ex.enabled = 1; }
          else tables.pushSubs.push({ endpoint: args[0], p256dh: args[1], auth: args[2], enabled: 1 });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO ui_bundles")) {
          const row = { ui_version: args[0], manifest: args[1], signature: args[2], bundle_base64: args[3], disabled: args[4], published_at: args[5] };
          const i = tables.uiBundles.findIndex(r => r.ui_version === row.ui_version);
          if (i >= 0) tables.uiBundles[i] = row; else tables.uiBundles.push(row);
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM push_subscriptions")) {
          const before = tables.pushSubs.length;
          tables.pushSubs = tables.pushSubs.filter(r => r.endpoint !== args[0]);
          return { meta: { changes: before - tables.pushSubs.length } };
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
  let approvalId = null;
  const approve = () => worker.fetch(req("/remote/approve", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, queue_id: cmd.queue_id, approval_id: approvalId, approved: true }),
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
  const awaiting = await (await worker.fetch(req("/queue/update", {
    method: "POST", headers: owner, body: JSON.stringify({ queue_id: cmd.queue_id, status: "awaiting_approval",
      approval_question: "delete_file: C:\\Users\\owner\\x.txt delete karun?" }),
  }), e)).json();
  approvalId = awaiting.approval_id;
  assert.ok(approvalId, "har approval round ki apni id");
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
    assert.equal(r.status, 502, "unknown action wala plan invalid, done nahi");
    const body = await r.json();
    // Fake abilities never reach the desktop; plan invalid hai, koi
    // step nahi chalta aur approval bhi nahi mangi jati.
    assert.equal(body.plan.valid, false);
    assert.deepEqual(body.plan.steps, []);
    assert.match(body.plan.invalid_reason, /send/);
    assert.equal(body.needs_approval, false);
    assert.ok(!("remember" in body.plan), "remember stays server-side");
    // Prompt: dost, Roman Urdu, no English-only, no wishes taqreer.
    const system = calls[0].body.messages[0].content;
    assert.match(system, /dost jaisa/);
    assert.match(system, /Roman Urdu/);
    assert.ok(!system.includes("Work in English only"));
    assert.ok(!system.includes("WISHES RULE"));
    assert.ok(!system.includes("SELF-REPORT"));
    assert.match(system, /EXISTING APP CONTROL/);
    assert.match(system, /use_existing_app/);
    assert.match(system, /naya Chrome profile kabhi na kholo/);
    assert.match(system, /browse_open\/browser_task agent ka ALAG browser/);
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
      method: "POST", headers: owner, body: JSON.stringify({ prompt: "apni kami batao aur yaad bhi rakho" }),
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
  assert.ok(stopHandler.slice(0, 700).includes("/remote/stop"), "call Stop hits /remote/stop");
  assert.ok(stopHandler.slice(0, 700).includes("cancelPendingVoice"), "call Stop cancels pending");
  // Phase A exact-reason: Stop fail ho to jhoota "Rok diya" nahi,
  // server ki asal wajah dikhti hai (call + chat dono handlers).
  assert.ok(stopHandler.slice(0, 900).includes("stopped=!!d.ok"), "stop success sirf server ok par");
  assert.ok(script.includes("PC ka kaam rokna confirm nahi hua"), "stop fail par exact wajah");
  assert.ok(!script.includes('catch{}}$("status").textContent="Rok diya'), "purana khamosh stop dawa gayab");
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
    body = await brain("Notepad kholo");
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
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const page = await worker.fetch(req("/remote/live-test", { headers: { "X-Remote-Code": pair.code } }), e);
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
  // Live-test page bhi asal call hai: pc_command tool + access hidayat,
  // warna model wahan bhi "system access nahi hai" keh deta tha.
  assert.ok(html.includes("PC_ACCESS_TEST"), "live-test: PC access hidayat");
  assert.ok(html.includes("tumhare paas user ke asal PC ka access HAI"), "live-test: access hai");
  assert.ok(html.includes('name:"pc_command"'), "live-test: pc_command tool declare");
  assert.ok(html.includes("pcToolCommandTest"), "live-test: toolCall handler");
  assert.ok(html.includes("/remote/command"), "live-test: kaam wohi queue se PC");
  assert.ok(html.includes("/remote/approve"), "live-test: approval screen par hi");
  assert.ok(html.includes("toolResponse"), "live-test: result bol kar bataya jata hai");
  assert.ok(html.includes("hansane ki koshish karo"), "mood-lifting friend behaviour in instruction");
  assert.ok(html.includes("HALKA DOSTANA ROAST"), "Live instruction: halka dostana roast");
  assert.ok(html.includes("Mirchi wala hissa kabhi kabhi aur bohat halka"), "Live roast level: mirchi bohat kam");
  assert.ok(html.includes("kabhi zaleel, insult ya neecha dikhana nahi"), "Live roast hadd: zaleel nahi");
  assert.ok(html.includes("yaad ki baat invent kabhi na karo"), "Live roast sirf asal yaad se");
  assert.ok(html.includes("Gussa zyada ho to roast bilkul kam ya band"), "Live: gussa zyada to roast band");
  const preview = await worker.fetch(req("/remote/live-test/preview.mp3", { headers: { "X-Remote-Code": pair.code } }), e);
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
  // Call access defect: model "system access nahi hai" na kahe —
  // access hidayat context ke baad, offline/pairing par asal wajah.
  assert.ok(script.includes("PC_ACCESS_LIVE"), "mobile call: PC access hidayat");
  assert.ok(script.includes("tumhare paas user ke asal PC ka access HAI"), "mobile: access hai, denial jhoot");
  assert.ok(script.includes("ye kabhi mat kaho ke mere paas system access nahi hai"), "mobile: access denial mana");
  assert.ok(script.includes("+PC_ACCESS_LIVE"), "mobile: PC_ACCESS context (khwahishen) ke baad lagta hai");
  assert.ok(script.includes("pcOnline===false"), "mobile: PC offline maloom ho to queue mein nahi dalta");
  assert.ok(script.includes("PC abhi offline hai yaar"), "mobile offline: asal wajah dost lehje mein");
  assert.ok(script.includes("Pairing ka masla hai yaar"), "mobile pairing fail: dost wajah, raw English nahi");
  assert.ok(script.includes("liveToolChain"), "mobile: tool calls ek ke baad ek, queue race nahi");
  assert.ok(script.includes("toolResponse"), "tool result wapas Live ko, ho gaya result ke baghair nahi");
  assert.ok(script.includes("poll(true,myQueueId)"), "tool reply dobara TTS se nahi bolta, Live khud bolta hai, aur poll apnay job ka hai");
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

test("brain: VS folder dedicated action + khuli app reuse prompt", async () => {
  const e = env();
  const calls = [];
  const realFetch = globalThis.fetch;
  const plan = {
    steps: [{ action: "open_vscode_folder",
              detail: JSON.stringify({ name: "testing", where: "Documents" }) }],
    reply: "Theek hai yaar, testing folder bana kar VS Code mein khol raha hoon.",
    remember: [],
  };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  };
  try {
    const r = await worker.fetch(req("/brain", {
      method: "POST", headers: owner,
      body: JSON.stringify({ prompt: "VS open karke folder ka naam testing rakho" }),
    }), e);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.deepEqual(body.plan.steps.map(s => s.action), ["open_vscode_folder"],
      "dedicated action desktop tak pohanchay, screen click wala plan nahi");
    assert.equal(body.needs_approval, false);
    const system = calls[0].body.messages[0].content;
    assert.match(system, /open_vscode_folder/);
    assert.match(system, /New Folder' ya 'Open Folder' click_text se click karne ki koshish KABHI na karo/);
    assert.match(system, /KHULI APP PEHLE/);
    assert.match(system, /list_running_apps/);
    assert.match(system, /focus_app se usi window ko samne lao/);
    assert.match(system, /doosra VS nahi khulta/);
  } finally { globalThis.fetch = realFetch; }
});

test("brain: basic training usool har kaam se pehle samne hain", async () => {
  const e = env();
  const calls = [];
  const realFetch = globalThis.fetch;
  const plan = { steps: [], reply: "Theek hai yaar.", remember: [] };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  };
  try {
    const r = await worker.fetch(req("/brain", {
      method: "POST", headers: owner,
      body: JSON.stringify({ prompt: "kaisa hai yaar" }),
    }), e);
    assert.equal(r.status, 200);
    const system = calls[0].body.messages[0].content;
    // Purani asal ghaltiyan aur sahi tareeqa, misal ke saath.
    assert.match(system, /BASIC TRAINING/);
    assert.match(system, /KHULI APP DOBARA NA KHOLO/);
    assert.match(system, /doosra VS khol diya/);
    assert.match(system, /DEDICATED ACTION SE, SCREEN CLICK AAKHRI RASTA/);
    assert.match(system, /worker rokne ka naam\/ID mang liya/);
    assert.match(system, /VERIFY PEHLE, 'HO GAYA' BAAD MEIN/);
    assert.match(system, /screenshot le kar dekho ya doosra rasta/);
    assert.match(system, /Screen live kabhi na dekho/);
    assert.match(system, /demo\/system-check task kabhi na chalao/);
    assert.match(system, /Mic sirf call mein/);
    assert.match(system, /APPROVAL GHUMA KAR NA LO/);
    assert.match(system, /CONTROL OWNER KA HAI/);
    assert.match(system, /FILE STEP KA FORMAT AUR JHOOTA DAWA/);
    // Mouse/keyboard asal istemal: app ke andar ka kaam GUI steps se,
    // shortcut sirf file/system ke liye, fail par doosra tareeqa.
    assert.match(system, /APP KE ANDAR KA KAAM MOUSE\/KEYBOARD SE/);
    assert.match(system, /kabhi mouse\/keyboard use karta nazar nahi aaya/);
    assert.match(system, /focus_app\/use_existing_app focus, read_ui_list/);
    assert.match(system, /click_text\/click, type, hotkey/);
    assert.match(system, /Direct shortcut .* sirf tab jab kaam asal mein file\/system ka ho/);
    assert.match(system, /GUI step fail ho to doosra tareeqa try karo/);
    assert.match(system, /hello\.py likh diya/);
    assert.match(system, /Documents\/testing\/hello\.py/);
    assert.match(system, /dawa sirf tab jab step asal mein kamyab aur verify ho/);
    assert.match(system, /raw technical error kabhi nahi/);
    assert.match(system, /jawab HAMESHA Roman Urdu/);
    assert.match(system, /SECRET KABHI YAAD NA RAKHO/);
    assert.match(system, /APNI KAMI KHUD PEHCHANO/);
    // Prompt phoolna nahi chahiye, warna har jawab slow hoga.
    assert.ok(system.length < 15500, "training+casual dost usool ke baad bhi prompt bandha hua: " + system.length);
  } finally { globalThis.fetch = realFetch; }
});


test("moods: 5 dost styles, server par save, dono clients ko ek hi, ghalat mood reject", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  const list = await (await worker.fetch(req("/remote/mood", { headers: phone }), e)).json();
  assert.equal(list.mood.id, "normal");
  assert.deepEqual(list.moods.map(m => m.id), ["normal", "mazak", "shararat", "gussa", "serious"]);
  // Phone se badlo, PC (owner) ko wohi mile
  const set = await (await worker.fetch(req("/remote/mood", { method: "POST", headers: phone, body: JSON.stringify({ mood: "gussa" }) }), e)).json();
  assert.equal(set.mood.id, "gussa");
  assert.match(set.mood.instruction, /kabhi zaleel|zaleel karna/);
  const pc = await (await worker.fetch(req("/mood", { headers: owner }), e)).json();
  assert.equal(pc.mood.id, "gussa");
  // PC se badlo, phone ko wohi mile
  await worker.fetch(req("/mood", { method: "POST", headers: owner, body: JSON.stringify({ mood: "mazak" }) }), e);
  const phoneAgain = await (await worker.fetch(req("/remote/mood", { headers: phone }), e)).json();
  assert.equal(phoneAgain.mood.id, "mazak");
  assert.equal((await worker.fetch(req("/mood", { method: "POST", headers: owner, body: JSON.stringify({ mood: "pagal" }) }), e)).status, 400);
  assert.equal((await worker.fetch(req("/remote/mood"), e)).status, 401);
});

test("awareness + mood brain prompt mein: khuli app, pichla kaam, continue usool", async () => {
  const e = env();
  await worker.fetch(req("/mood", { method: "POST", headers: owner, body: JSON.stringify({ mood: "shararat" }) }), e);
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ steps: [], reply: "Theek hai yaar." }) } }] });
  };
  try {
    const r = await worker.fetch(req("/command", {
      method: "POST", headers: owner,
      body: JSON.stringify({
        command: "hello.py chala do", source: "laptop",
        state: {
          running_apps: [{ title: "testing - Visual Studio Code", process: "Code.exe" }],
          current_folder: "Documents/testing",
          checkpoint: { command: "VS mein testing folder banao", done_count: 1 },
          last_task: { command: "hello.py banao", outcome: "failed", answer: "File nahi bani thi" },
        },
      }),
    }), e);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.mood.id, "shararat");
    const system = calls[0].messages[0].content;
    assert.match(system, /MOOD: Shararat Wala/);
    assert.match(system, /yaar\/tum lehja lazmi/);
    assert.match(system, /MAUJOODA HAALAT/);
    assert.match(system, /testing - Visual Studio Code/);
    assert.match(system, /Documents\/testing/);
    assert.match(system, /Pichla kaam: hello\.py banao/);
    assert.match(system, /dobara mat kholo/);
    assert.match(system, /wahin se continue karo/);
  } finally { globalThis.fetch = realFetch; }
});

test("conversation sync: chat + call dono clients par, source label, secret save nahi, dedupe", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Phone chat command -> user line save
  const q = await (await worker.fetch(req("/remote/command", { method: "POST", headers: phone, body: JSON.stringify({ command: "Chrome kholo" }) }), e)).json();
  assert.ok(q.queue_id);
  // PC report -> agent line save (asal natija)
  await worker.fetch(req("/report", { method: "POST", headers: owner, body: JSON.stringify({ task_id: "task-1", command: "Chrome kholo", source: "remote-phone", outcome: "done", reply: "Chrome khol diya yaar." }) }), e);
  // Dobara wohi report -> duplicate nahi
  await worker.fetch(req("/report", { method: "POST", headers: owner, body: JSON.stringify({ task_id: "task-1", command: "Chrome kholo", source: "remote-phone", outcome: "done", reply: "Chrome khol diya yaar." }) }), e);
  // Call transcript phone + PC
  await worker.fetch(req("/remote/conversation", { method: "POST", headers: phone, body: JSON.stringify({ role: "user", kind: "call", text: "kaisa hai yaar" }) }), e);
  await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "agent", kind: "call", text: "main theek hoon yaar" }) }), e);
  // Secret kabhi save nahi
  const sec = await (await worker.fetch(req("/remote/conversation", { method: "POST", headers: phone, body: JSON.stringify({ role: "user", kind: "call", text: "mera password hunter2 hai" }) }), e)).json();
  assert.equal(sec.saved, false);
  const pcView = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  const phoneView = await (await worker.fetch(req("/remote/conversation", { headers: phone }), e)).json();
  assert.deepEqual(phoneView.messages.map(m => m.text), pcView.messages.map(m => m.text));
  assert.deepEqual(pcView.messages.map(m => [m.role, m.source, m.kind]), [
    ["user", "phone", "chat"], ["agent", "phone", "chat"],
    ["user", "phone", "call"], ["agent", "pc", "call"],
  ]);
  assert.ok(!JSON.stringify(pcView).includes("hunter2"));
  // after= se sirf naye
  const tail = await (await worker.fetch(req("/conversation?after=" + pcView.messages[1].id, { headers: owner }), e)).json();
  assert.equal(tail.messages.length, 2);
  assert.equal((await worker.fetch(req("/remote/conversation"), e)).status, 401);
});

test("image upload: page compress karta hai, server size error Roman Urdu mein", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /prepareUpload/);
  assert.match(html, /1600\/Math\.max/);
  assert.match(html, /image\/jpeg",0\.82/);
  assert.match(html, /createImageBitmap/);
  assert.match(html, /tasveer khud chhoti ho jayegi/);
  assert.match(html, /limit 2 MB hai/);
  // purani kai-copies wali base64 tarkeeb gayab
  assert.ok(!html.includes("String.fromCharCode.apply(null,buf.subarray"), "arrayBuffer+binary string copies nahi");
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  const big = await worker.fetch(req("/remote/file", { method: "POST", headers: phone, body: JSON.stringify({ name: "bari.zip", data: "A".repeat(3000001) }) }), e);
  assert.equal(big.status, 413);
  assert.match((await big.json()).error, /bohat bari hai.*2 MB/);
  const okFile = await worker.fetch(req("/remote/file", { method: "POST", headers: phone, body: JSON.stringify({ name: "chhoti.jpg", data: "aGVsbG8=" }) }), e);
  assert.equal(okFile.status, 200);
});

test("remote page: mood select, conversation sync, call transcript wiring", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  for (const id of ["mood", "normal", "mazak", "shararat", "gussa", "serious"]) assert.ok(html.includes(id), id);
  assert.match(html, /syncConversation/);
  assert.match(html, /flushLiveTranscript/);
  assert.match(html, /mood\.instruction/);
  assert.match(html, /Phone.*PC|source==="phone"\?"Phone":"PC"/);
});

test("chat path: memory recall + enabled skills prompt mein jatay hain, disabled nahi", async () => {
  const e = env();
  e._mem.tables.facts.push(
    { id: 1, key: "pasandeeda_chai", value: "Adrak wali chai pasand hai", kind: "preference", source: "conversation", updated_at: "2026-12-12T00:00:00Z" },
    { id: 2, key: "subah-report", value: JSON.stringify({ instruction: "Subah report hamesha Roman Urdu mein chhoti si do", enabled: true }), kind: "skill", source: null, updated_at: "2026-12-12T00:00:00Z" },
    { id: 3, key: "band-skill", value: JSON.stringify({ instruction: "YE BAND SKILL KABHI NA JAYE", enabled: false }), kind: "skill", source: null, updated_at: "2026-12-12T00:00:00Z" },
  );
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ steps: [], reply: "Theek hai yaar." }) } }] });
  };
  try {
    const r = await worker.fetch(req("/brain", {
      method: "POST", headers: owner,
      body: JSON.stringify({ prompt: "subah report do, chai wali pasand yaad hai na" }),
    }), e);
    assert.equal(r.status, 200);
    const userMsg = calls[0].body.messages.at(-1).content;
    assert.match(userMsg, /Relevant memories:/);
    assert.match(userMsg, /Adrak wali chai pasand hai/, "memory recall chat prompt mein");
    assert.match(userMsg, /Enabled owner skills:/);
    assert.match(userMsg, /Subah report hamesha Roman Urdu/, "enabled skill chat prompt mein");
    assert.ok(!userMsg.includes("YE BAND SKILL"), "disabled skill prompt mein nahi");
  } finally { globalThis.fetch = realFetch; }
});

test("live call: live-token ke saath core memories + skills context jata hai", async () => {
  const e = env();
  e.GEMINI_API_KEY = "test-secret-not-real";
  e._mem.tables.facts.push(
    { id: 1, key: "pasandeeda_chai", value: "Adrak wali chai pasand hai", kind: "preference", source: "conversation", updated_at: "2026-12-12T00:00:00Z" },
    { id: 2, key: "kaam_ka_waqt", value: "Raat ko zyada kaam karta hai", kind: "habit", source: "conversation", updated_at: "2026-12-12T00:00:00Z" },
    { id: 3, key: "subah-report", value: JSON.stringify({ instruction: "Subah report Roman Urdu mein do", enabled: true }), kind: "skill", source: null, updated_at: "2026-12-12T00:00:00Z" },
    { id: 4, key: "band-skill", value: JSON.stringify({ instruction: "YE BAND SKILL KABHI NA JAYE", enabled: false }), kind: "skill", source: null, updated_at: "2026-12-12T00:00:00Z" },
  );
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ name: "auth_tokens/test-token" }), { status: 200 });
  try {
    const r = await worker.fetch(req("/remote/live-token", { method: "POST", headers: owner, body: "{}" }), e);
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.match(d.context, /Adrak wali chai/, "core memory live context mein");
    assert.match(d.context, /Raat ko zyada kaam/, "habit memory live context mein");
    assert.match(d.context, /Subah report Roman Urdu/, "enabled skill live context mein");
    assert.ok(!d.context.includes("YE BAND SKILL"), "disabled skill live context mein nahi");
    assert.ok(d.context.length <= 2500, "context size cap");
    assert.match(d.context, /invent kabhi na karo/);
  } finally { globalThis.fetch = realFetch; }
  // Mobile + live-test page instruction mein context lagta hai
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.ok(html.includes("data.context"), "mobile live instruction mein memory/skills context");
  const testHtml = await (await worker.fetch(req("/remote/live-test", { headers: owner }), e)).text();
  assert.ok(testHtml.includes("data.context"), "live-test instruction mein bhi context");
});

test("call transcript se durable baat auto-memory, secret kabhi nahi, aam jumlay par LLM nahi", async () => {
  const e = env();
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), body: JSON.parse(opts.body) });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ remember: [
      { kind: "preference", key: "pasandeeda_chai", value: "Adrak wali chai pasand hai" },
      { kind: "fact", key: "bank_password", value: "hunter2-secret" },
    ] }) } }] });
  };
  try {
    const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
    const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
    // Phone call line, durable ishara ke saath
    const r = await (await worker.fetch(req("/remote/conversation", {
      method: "POST", headers: phone,
      body: JSON.stringify({ role: "user", kind: "call", text: "yaar mujhe adrak wali chai bohat pasand hai, ye yaad rakho" }),
    }), e)).json();
    assert.equal(r.saved, true);
    assert.equal(r.remembered, 1, "sirf durable baat save, secret refused");
    const chai = e._mem.tables.facts.find(f => f.key === "pasandeeda_chai");
    assert.equal(chai.kind, "preference");
    assert.equal(chai.source, "call");
    assert.ok(!JSON.stringify(e._mem.tables.facts).includes("hunter2"));
    assert.equal(calls.length, 1);
    // Aam jumla: extraction LLM bilkul nahi chalta
    await worker.fetch(req("/remote/conversation", {
      method: "POST", headers: phone,
      body: JSON.stringify({ role: "user", kind: "call", text: "kaisa hai yaar, sab theek hai na" }),
    }), e);
    assert.equal(calls.length, 1, "bina durable ishara LLM nahi");
    // Secret wali line: na conversation save, na memory, na LLM
    const sec = await (await worker.fetch(req("/conversation", {
      method: "POST", headers: owner,
      body: JSON.stringify({ role: "user", kind: "call", text: "mera password hunter2 hai, yaad rakho" }),
    }), e)).json();
    assert.equal(sec.saved, false);
    assert.equal(sec.remembered, 0);
    assert.equal(calls.length, 1, "secret line par LLM nahi");
    // Desktop call line bhi auto-memory (owner path)
    const pc = await (await worker.fetch(req("/conversation", {
      method: "POST", headers: owner,
      body: JSON.stringify({ role: "user", kind: "call", text: "main roz raat ko kaam karta hoon, meri aadat hai" }),
    }), e)).json();
    assert.equal(pc.remembered, 1);
    assert.equal(calls.length, 2);
    // Agent ki line se memory nahi banti
    await worker.fetch(req("/conversation", {
      method: "POST", headers: owner,
      body: JSON.stringify({ role: "agent", kind: "call", text: "mujhe chai pasand hai yaad rakho" }),
    }), e);
    assert.equal(calls.length, 2, "agent line par extraction nahi");
  } finally { globalThis.fetch = realFetch; }
});

test("read_history: agent database history parhta hai, step final plan se strip", async () => {
  const e = env();
  await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "user", kind: "chat", text: "VS mein testing folder banao", ref: "h1" }) }), e);
  await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "agent", kind: "chat", text: "Folder bana diya yaar", ref: "h2" }) }), e);
  // Topic search + aakhri entries endpoint se
  const topic = await (await worker.fetch(req("/history?q=testing", { headers: owner }), e)).json();
  assert.equal(topic.messages.length, 1);
  assert.match(topic.messages[0].text, /testing folder/);
  const recent = await (await worker.fetch(req("/history?limit=1", { headers: owner }), e)).json();
  assert.equal(recent.messages.length, 1);
  assert.match(recent.messages[0].text, /Folder bana diya/);
  assert.equal((await worker.fetch(req("/history?q=testing"), e)).status, 401);
  // Brain pehle read_history mange, phir asal history dekh kar jawab de
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    const content = calls.length === 1
      ? JSON.stringify({ steps: [{ action: "read_history", detail: "testing folder" }], reply: "Dekhta hoon yaar." })
      : JSON.stringify({ steps: [{ action: "read_history", detail: "dobara" }], reply: "Yaar testing folder pehle bana tha." });
    return Response.json({ choices: [{ message: { content } }] });
  };
  try {
    const r = await (await worker.fetch(req("/brain", { method: "POST", headers: owner, body: JSON.stringify({ prompt: "testing folder wala kaam pehle hua tha kya" }) }), e)).json();
    assert.equal(calls.length, 2, "history la kar dobara poochha");
    assert.match(calls[0].messages[0].content, /read_history/, "prompt mein history parhne ki salahiyat");
    assert.match(calls[1].messages.at(-1).content, /VS mein testing folder banao/, "asal history doosray prompt mein");
    assert.deepEqual(r.plan.steps, [], "read_history laptop tak nahi jata");
    assert.match(r.plan.reply, /testing folder pehle bana tha/);
    assert.equal(r.needs_approval, false, "history parhne par approval nahi");
  } finally { globalThis.fetch = realFetch; }
});

test("history se seekhna: threshold par khud, force par foran, lesson memory banti hai", async () => {
  const e = env();
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      remember: [{ kind: "preference", key: "pasandeeda_chai", value: "Adrak wali chai pasand hai" },
                 { kind: "fact", key: "password_note", value: "password hunter2" }],
      lessons: [{ key: "sabak_khuli_app", value: "Khuli app dobara nahi kholni, usi window mein kaam karna hai" }],
    }) } }] });
  };
  try {
    // Kam entries: seekhna nahi chalta (quota bacha)
    for (let i = 0; i < 3; i++) {
      await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "user", kind: "chat", text: "baat number " + i + " chai pasand hai", ref: "l" + i }) }), e);
    }
    assert.equal(calls.length, 0, "15 se kam nayi entries par LLM nahi");
    // Force: seekh jata hai, secret memory nahi banti
    const forced = await (await worker.fetch(req("/history/learn", { method: "POST", headers: owner, body: JSON.stringify({ force: true }) }), e)).json();
    assert.equal(forced.learned, 1);
    assert.equal(forced.lessons, 1);
    const lesson = e._mem.tables.facts.find(f => f.kind === "lesson");
    assert.ok(lesson && lesson.source === "history-learning");
    assert.match(lesson.value, /Khuli app dobara nahi/);
    assert.ok(!JSON.stringify(e._mem.tables.facts).includes("hunter2"), "secret seekha nahi gaya");
    assert.match(calls[0].messages.at(-1).content, /baat number 0/, "asal history se seekha");
    // Wohi history dobara nahi parhi jati
    const again = await (await worker.fetch(req("/history/learn", { method: "POST", headers: owner, body: JSON.stringify({ force: true }) }), e)).json();
    assert.equal(again.skipped, "no_new_history");
    assert.equal(calls.length, 1);
    // 15 nayi entries par khud seekhta hai (gap guzar chuka maan kar)
    e._db.tables.settings.set("history_learn_last_attempt", "0");
    for (let i = 0; i < 15; i++) {
      await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "user", kind: "chat", text: "nayi baat " + i, ref: "n" + i }) }), e);
    }
    assert.equal(calls.length, 2, "15 nayi entries par auto-learning chala");
  } finally { globalThis.fetch = realFetch; }
});

test("history database clear + offline batch dedupe, dono clients", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Desktop outbox batch: wohi ref dobara bhejo to duplicate nahi
  const batch = { items: [
    { role: "user", source: "pc", kind: "chat", text: "offline wali baat", ref: "job:9:user" },
    { role: "agent", source: "pc", kind: "chat", text: "offline jawab", ref: "job:9:agent" },
    { role: "user", source: "pc", kind: "chat", text: "mera password hunter2 hai", ref: "job:9:secret" },
  ] };
  const first = await (await worker.fetch(req("/conversation/batch", { method: "POST", headers: owner, body: JSON.stringify(batch) }), e)).json();
  assert.deepEqual(first.saved.map(x => x.saved), [true, true, false], "secret batch mein bhi save nahi");
  await worker.fetch(req("/conversation/batch", { method: "POST", headers: owner, body: JSON.stringify(batch) }), e);
  let view = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.equal(view.messages.length, 2, "batch dobara bhejne par duplicate nahi");
  // Phone se clear: database saaf, PC view bhi khaali
  const cleared = await (await worker.fetch(req("/remote/conversation", { method: "DELETE", headers: phone, body: JSON.stringify({ code: pair.code }) }), e)).json();
  assert.equal(cleared.db_cleared, true);
  assert.equal(cleared.deleted, 2);
  view = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.deepEqual(view.messages, []);
  // Baghair auth clear nahi hota
  assert.equal((await worker.fetch(req("/conversation", { method: "DELETE" }), e)).status, 401);
  assert.equal((await worker.fetch(req("/remote/conversation", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" }), e)).status, 401);
  // Mobile page clear database se karta hai, confirm ke saath
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /database se clear kar dun/);
  assert.match(html, /conversation_clear/);
});

test("khwahishen: fehrist dono clients, mana/poori, dobara zor nahi", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Brain wali purani plain wishlist bhi fehrist mein dikhti hai
  await worker.fetch(req("/memory", { method: "POST", headers: owner, body: JSON.stringify({ kind: "wishlist", key: "khwahish_live_screen", value: "Mujhe smooth live screen chahiye" }) }), e);
  let list = await (await worker.fetch(req("/wishes", { headers: owner }), e)).json();
  assert.equal(list.wishes.length, 1);
  assert.equal(list.wishes[0].status, "open");
  assert.match(list.wishes[0].text, /live screen/);
  list = await (await worker.fetch(req("/remote/wishes", { headers: phone }), e)).json();
  assert.equal(list.wishes.length, 1, "phone par bhi wohi fehrist");
  assert.equal((await worker.fetch(req("/wishes"), e)).status, 401);
  assert.equal((await worker.fetch(req("/remote/wishes"), e)).status, 401);
  // Phone se mana: band ho jati hai
  list = await (await worker.fetch(req("/remote/wishes", { method: "POST", headers: phone, body: JSON.stringify({ code: pair.code, action: "status", key: "khwahish_live_screen", status: "declined" }) }), e)).json();
  assert.equal(list.wishes[0].status, "declined");
  // Mobile page mein fehrist + mana wala button hai
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /Meri khwahishen/);
  assert.match(html, /Abhi nahi/);
  assert.match(html, /remote\/wishes/);
});

test("khud jaiza: fail history + web muqabla, nayi khwahish ek dafa batayi, throttle", async () => {
  const e = env();
  await worker.fetch(req("/conversation", { method: "POST", headers: owner, body: JSON.stringify({ role: "agent", kind: "chat", text: "Yaar icon wala button nahi mila, kaam ruk gaya, fail ho gaya", ref: "w1" }) }), e);
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes("bing.com")) return new Response("blocked", { status: 403 });
    if (String(url).includes("duckduckgo")) {
      return new Response('<a class="result__a" href="https://example.com/a">Vision agent</a><a class="result__snippet">Screen dekh kar verify karta hai</a>', { status: 200 });
    }
    calls.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ wishes: [
      { key: "khwahish_volume", text: "mujhe system volume control chahiye", blocked: "awaaz kam zyada nahi kar sakta", compare: "Us ke paas volume control hai, mere paas nahi." },
      { key: "khwahish_volume", text: "mujhe system volume control chahiye", blocked: "dobara", compare: "" },
      { key: "khwahish_screen_vision", text: "mujhe screen dekhne ki ability chahiye", blocked: "purani kami", compare: "" },
    ] }) } }] });
  };
  try {
    const r = await (await worker.fetch(req("/wishes", { method: "POST", headers: owner, body: JSON.stringify({ action: "review", force: true }) }), e)).json();
    assert.equal(r.new_wishes.length, 1, "duplicate aur implemented khwahish nahi bani");
    assert.equal(r.searched, true);
    assert.match(calls[0].messages.at(-1).content, /icon wala button nahi mila/, "fail history jaizay mein gayi");
    assert.match(calls[0].messages.at(-1).content, /Screen dekh kar verify/, "web muqabla jaizay mein gaya");
    // Ek dafa dost lehje mein guftagu mein batayi gayi
    const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    const told = conv.messages.filter(m => m.ref === "wish:khwahish_volume");
    assert.equal(told.length, 1);
    assert.match(told[0].text, /meri ek khwahish hai: mujhe system volume control chahiye/);
    assert.ok(told[0].text.length < 320, "announcement chhoti hai");
    assert.equal(conv.messages.filter(m => String(m.ref || "").startsWith("wish:")).length, 1,
      "ek waqt mein sirf ek khwahish chat mein");
    // Rozana hadd: baghair force dobara jaiza nahi chalta
    const again = await (await worker.fetch(req("/wishes", { method: "POST", headers: owner, body: JSON.stringify({ action: "review" }) }), e)).json();
    assert.equal(again.skipped, "too_soon");
    assert.equal(calls.length, 1, "throttle par LLM nahi chala");
    // Mana karne ke baad force jaiza bhi wohi khwahish zinda nahi karta
    await worker.fetch(req("/wishes", { method: "POST", headers: owner, body: JSON.stringify({ action: "status", key: "khwahish_volume", status: "declined" }) }), e);
    const afterDecline = await (await worker.fetch(req("/wishes", { method: "POST", headers: owner, body: JSON.stringify({ action: "review", force: true }) }), e)).json();
    assert.equal(afterDecline.new_wishes.length, 0, "mana wali khwahish dobara nahi");
    const conv2 = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    assert.equal(conv2.messages.filter(m => m.ref === "wish:khwahish_volume").length, 1, "batana bhi ek hi dafa");
  } finally { globalThis.fetch = realFetch; }
});

test("screen vision: owner auth, structured jawab, screenshot save nahi, quota saaf", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const img = Buffer.from("fake-jpeg").toString("base64");
  assert.equal((await worker.fetch(req("/vision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "locate", target: "play", image: img }) }), e)).status, 401);
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    seen.push({ url: String(url), key: opts.headers["x-goog-api-key"], body: JSON.parse(opts.body) });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, x: 500, y: 250, label: "", sensitive: false, done: null, description: "play button beech mein hai", confidence: 0.9 }) }] } }] });
  };
  try {
    const r = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "locate", target: "play button", image: img }) }), e);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.found, true);
    assert.equal(body.x, 500); assert.equal(body.y, 250);
    assert.match(seen[0].url, /generativelanguage\.googleapis\.com/);
    assert.equal(seen[0].key, "gemini-secret");
    assert.equal(seen[0].body.contents[0].parts[1].inlineData.data, img);
    // Screenshot kahin save nahi hua: conversation/history khaali hai
    const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    assert.equal(conv.messages.length, 0);
    // Ghalat image reject
    const bad = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "locate", image: "!!!" }) }), e);
    assert.equal(bad.status, 400);
  } finally { globalThis.fetch = realFetch; }
  // Key na ho to saaf wajah, jhoota dawa nahi
  const e2 = env();
  const noKey = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "verify", question: "ho gaya?", image: img }) }), e2);
  assert.equal(noKey.status, 503);
  assert.match((await noKey.json()).error, /tasdeeq nahi hui/);
  // Gemini 429 = quota ki saaf wajah
  const e3 = env(); e3.GEMINI_API_KEY = "gemini-secret";
  globalThis.fetch = async () => new Response("{}", { status: 429 });
  try {
    const q = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "verify", question: "ho gaya?", image: img }) }), e3);
    assert.equal(q.status, 429);
    assert.match((await q.json()).error, /quota/);
  } finally { globalThis.fetch = realFetch; }
});

test("vision model 404 par agla model, purana 2.5 default nahi", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const img = Buffer.from("fake-jpeg").toString("base64");
  const urls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (urls.length === 1) return new Response("{}", { status: 404 });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: false, x: null, y: null, label: "", sensitive: false, done: true, description: "ho gaya", confidence: 0.9 }) }] } }] });
  };
  try {
    const r = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "verify", question: "ho gaya?", image: img }) }), e);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).done, true);
    assert.equal(urls.length, 2); // 404 ke baad doosra model chala
    assert.doesNotMatch(urls[0], /gemini-2\.5-flash/); // purana default gaya
  } finally { globalThis.fetch = realFetch; }
  // Sab model 404: asal wajah ke saath fail, jhoota dawa nahi
  globalThis.fetch = async () => new Response("{}", { status: 404 });
  try {
    const r = await worker.fetch(req("/vision", { method: "POST", headers: owner, body: JSON.stringify({ mode: "verify", question: "ho gaya?", image: img }) }), e);
    assert.equal(r.status, 502);
    assert.match((await r.json()).error, /404/);
  } finally { globalThis.fetch = realFetch; }
});

test("replan: vision observation se naya plan, ho chuka kaam dobara nahi", async () => {
  const e = env();
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    seen.push(JSON.parse(opts.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ steps: [{ action: "click_text", detail: "Play" }], reply: "Dobara play daba raha hoon" }) } }] });
  };
  try {
    const r = await (await worker.fetch(req("/replan", { method: "POST", headers: owner, body: JSON.stringify({ command: "video chalao", observation: "video ruki hui hai", done_steps: [{ action: "open_app", detail: "Chrome" }] }) }), e)).json();
    assert.equal(r.ok, true);
    assert.equal(r.plan.steps[0].action, "click_text");
    const prompt = seen[0].messages.at(-1).content;
    assert.match(prompt, /video ruki hui hai/);
    assert.match(prompt, /Ho chuka kaam dobara na karo/);
  } finally { globalThis.fetch = realFetch; }
});

test("gehri research: pages khol kar asal text, fail par doosra source, jawab source links ke saath", async () => {
  const e = env();
  const brainPrompts = [];
  let brainCalls = 0;
  const page = (title, body) => "<html><head><title>" + title + "</title><style>x{}</style></head><body><nav>menu</nav><main><h1>" + title + "</h1><p>" + body.repeat(8) + "</p></main><footer>foot</footer></body></html>";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("bing.com")) return new Response("blocked", { status: 403 });
    if (u.includes("duckduckgo")) {
      return new Response(
        '<a class="result__a" href="https://blocked.example.com/a">Blocked</a><a class="result__snippet">s1</a>' +
        '<a class="result__a" href="https://one.example.com/a">Pehla source</a><a class="result__snippet">s2</a>' +
        '<a class="result__a" href="http://127.0.0.1/admin">Local</a><a class="result__snippet">s3</a>' +
        '<a class="result__a" href="https://two.example.com/b">Doosra source</a><a class="result__snippet">s4</a>',
        { status: 200 });
    }
    if (u.includes("blocked.example.com")) return new Response("no", { status: 403 });
    if (u.includes("one.example.com")) return new Response(page("Pehla", "Alpha feature screen dekh sakta hai. "), { status: 200, headers: { "content-type": "text/html" } });
    if (u.includes("two.example.com")) return new Response(page("Doosra", "Beta feature sirf elements parhta hai. "), { status: 200, headers: { "content-type": "text/html" } });
    if (u.includes("127.0.0.1")) throw new Error("local page khulna hi nahi chahiye tha");
    // Brain (Groq)
    brainCalls++;
    const body = JSON.parse(opts.body);
    brainPrompts.push(body.messages.at(-1).content);
    const plan = brainCalls === 1
      ? { steps: [{ action: "research_web", detail: "alpha vs beta features" }], reply: "Research kar raha hoon" }
      : { steps: [], reply: "Alpha screen dekh sakta hai [Source 1] https://one.example.com/a, Beta sirf elements parhta hai [Source 2] https://two.example.com/b. Ek page block tha, us par dawa nahi." };
    return Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] });
  };
  try {
    const r = await (await worker.fetch(req("/brain", { method: "POST", headers: owner, body: JSON.stringify({ prompt: "Alpha aur Beta ka muqabla research karke batao" }) }), e)).json();
    assert.equal(r.ok, true);
    assert.match(r.plan.reply, /one\.example\.com/);
    assert.match(r.plan.reply, /two\.example\.com/);
    const second = brainPrompts[1];
    assert.match(second, /Alpha feature screen dekh sakta hai/, "asal page text brain tak gaya");
    assert.match(second, /Beta feature sirf elements parhta hai/);
    assert.match(second, /blocked\.example\.com\/a: page ne mana kiya \(HTTP 403\)/, "fail page saaf bataya gaya");
    assert.match(second, /127\.0\.0\.1\/admin: yeh address mehfooz nahi/, "local address block");
    assert.match(second, /source link lazmi/, "source link ki hidayat");
    assert.match(second, /invent kabhi na karo/);
    assert.ok(!second.includes("menu"), "nav text saaf hua");
  } finally { globalThis.fetch = realFetch; }
});

test("gehri research: koi page na khulay to saaf wajah, andaza nahi", async () => {
  const e = env();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("bing.com")) return new Response("blocked", { status: 403 });
    if (String(url).includes("duckduckgo")) {
      return new Response('<a class="result__a" href="https://down.example.com/a">Down</a><a class="result__snippet">s</a>', { status: 200 });
    }
    return new Response("err", { status: 500 });
  };
  try {
    const r = await worker.fetch(req("/search?q=test&deep=1", { headers: owner }), e);
    assert.equal(r.status, 502);
    const body = await r.json();
    assert.equal(body.failures.length, 1);
    assert.match(body.failures[0].error, /HTTP 500/);
  } finally { globalThis.fetch = realFetch; }
});

test("web push: subscribe, done/approval trigger, dedupe, band karna", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const codeH = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Keys na hon to configured:false, saaf haal
  let d = await (await worker.fetch(req("/remote/push", { headers: codeH }), e)).json();
  assert.equal(d.configured, false);
  assert.equal(d.public_key, null);
  // Service worker + manifest miltay hain
  const sw = await worker.fetch(req("/sw.js"), e);
  assert.equal(sw.status, 200);
  assert.match(await sw.text(), /showNotification/);
  const mf = await (await worker.fetch(req("/manifest.webmanifest"), e)).json();
  assert.equal(mf.start_url, "/remote");
  // Asal VAPID + phone (UA) keys bana kar lagao
  const b64 = (buf) => Buffer.from(buf).toString("base64url");
  const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const vapidPub = b64(await crypto.subtle.exportKey("raw", vapid.publicKey));
  const vapidJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
  e.VAPID_PUBLIC_KEY = vapidPub;
  e.VAPID_PRIVATE_KEY = vapidJwk.d;
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const subscription = {
    endpoint: "https://push.example.com/sub/abc",
    keys: { p256dh: b64(await crypto.subtle.exportKey("raw", ua.publicKey)),
            auth: b64(crypto.getRandomValues(new Uint8Array(16))) },
  };
  d = await (await worker.fetch(req("/remote/push", { method: "POST", headers: codeH,
    body: JSON.stringify({ code: pair.code, subscription }) }), e)).json();
  assert.equal(d.subscribed, true);
  // Push endpoint par jaanay wali request pakro
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith("https://push.example.com")) {
      sent.push({ url: String(url), opts });
      return new Response(null, { status: 201 });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const report = (taskId, outcome) => worker.fetch(req("/report", {
      method: "POST", headers: owner,
      body: JSON.stringify({ task_id: taskId, command: "secret command xyz",
        outcome, reply: "jawab mein hassas baat 12345" }),
    }), e);
    await report("task-1", "done");
    assert.equal(sent.length, 1, "kaam honay par ek push gaya");
    const first = sent[0];
    assert.match(first.opts.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    assert.equal(first.opts.headers["Content-Encoding"], "aes128gcm");
    const bodyBytes = new Uint8Array(first.opts.body);
    assert.equal(bodyBytes[20], 65, "aes128gcm header mein server public key");
    assert.ok(!Buffer.from(bodyBytes).toString("latin1").includes("hassas"),
      "payload encrypted hai, hassas text saaf nahi gaya");
    // Wohi report dobara: duplicate notification nahi
    await report("task-1", "done");
    assert.equal(sent.length, 1, "duplicate push nahi gaya");
    // Approval trigger
    const cmd = await (await worker.fetch(req("/remote/command", {
      method: "POST", headers: codeH,
      body: JSON.stringify({ code: pair.code, command: "delete x" }),
    }), e)).json();
    await worker.fetch(req("/queue/update", { method: "POST", headers: owner,
      body: JSON.stringify({ queue_id: cmd.queue_id, status: "awaiting_approval", task_id: "task-2" }) }), e);
    assert.equal(sent.length, 2, "approval par push gaya");
    // Band karne par nahi jata
    await worker.fetch(req("/remote/push", { method: "POST", headers: codeH,
      body: JSON.stringify({ code: pair.code, action: "disable" }) }), e);
    await report("task-3", "failed");
    assert.equal(sent.length, 2, "band honay par push nahi gaya");
    // Dobara on + unsubscribe
    await worker.fetch(req("/remote/push", { method: "POST", headers: codeH,
      body: JSON.stringify({ code: pair.code, action: "enable" }) }), e);
    await worker.fetch(req("/remote/push", { method: "POST", headers: codeH,
      body: JSON.stringify({ code: pair.code, action: "unsubscribe", endpoint: subscription.endpoint }) }), e);
    await report("task-4", "done");
    assert.equal(sent.length, 2, "unsubscribe ke baad push nahi gaya");
  } finally { globalThis.fetch = realFetch; }
});

test("web push: baghair code ke subscription nahi, remote page par button hai", async () => {
  const e = env();
  assert.equal((await worker.fetch(req("/remote/push"), e)).status, 401);
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /Notification on karo/);
  assert.match(html, /Add to Home Screen/);
  assert.match(html, /manifest\.webmanifest/);
});


test("meri duniya: diary asal record se, secret nahi, goal ijazat se", async () => {
  const e = env();
  assert.equal((await worker.fetch(req("/world"), e)).status, 401);
  assert.equal((await worker.fetch(req("/remote/world"), e)).status, 401);
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const codeH = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Asal record: ek kaam, ek rukawat, ek secret wali line, ek sabak.
  await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", source: "pc", kind: "chat", text: "VS kholo, mera password abc123 hai" }) }), e);
  await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "agent", source: "pc", kind: "chat", text: "Yaar kaam ruk gaya, folder nahi mila" }) }), e);
  await worker.fetch(req("/memory", { method: "POST", headers: owner,
    body: JSON.stringify({ key: "sabak_khuli_app", value: "Khuli app dobara nahi kholni", kind: "lesson" }) }), e);
  let d = await (await worker.fetch(req("/remote/world", { headers: codeH }), e)).json();
  assert.equal(d.ok, true);
  assert.equal(d.world.diary_enabled, true);
  assert.equal(d.world.diary.length, 1, "roz ek diary entry");
  assert.match(d.world.diary[0].text, /mood .* raha/);
  assert.match(d.world.diary[0].text, /ruk/);
  assert.ok(!/password|abc123/i.test(d.world.diary[0].text), "diary mein secret nahi");
  assert.match(d.world.personality.summary, /sirf hukam/);
  assert.ok(d.world.lessons.some(l => /Khuli app/.test(l.text)));
  const goal = d.world.goals.find(g => g.status === "proposed");
  assert.ok(goal, "agent ne apna goal tajweez kiya");
  // Dobara load par diary dohari nahi banti.
  d = await (await worker.fetch(req("/world", { headers: owner }), e)).json();
  assert.equal(d.world.diary.length, 1);
  // Goal owner ijazat se approved, phir done.
  d = await (await worker.fetch(req("/remote/world", { method: "POST", headers: codeH,
    body: JSON.stringify({ code: pair.code, action: "goal_status", key: goal.key, status: "approved" }) }), e)).json();
  assert.equal(d.goal.status, "approved");
  d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
    body: JSON.stringify({ action: "goal_status", key: goal.key, status: "done" }) }), e)).json();
  assert.equal(d.goal.status, "done");
  // Diary band: na dikhe, refresh par bhi nayi na bane.
  d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
    body: JSON.stringify({ action: "diary_toggle", enabled: false }) }), e)).json();
  assert.equal(d.world.diary_enabled, false);
  assert.equal(d.world.diary.length, 0, "band diary nahi dikhti");
  d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
    body: JSON.stringify({ action: "diary_refresh" }) }), e)).json();
  assert.equal(d.world.diary.length, 0);
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /Meri Duniya/);
  assert.match(html, /Diary band karo/);
});


test("background research: khud mauzu, knowledge duniya mein, skill sirf tajweez", async () => {
  const e = env();
  const realFetch = globalThis.fetch;
  const page = (title, body) => "<html><body><main><h1>" + title + "</h1><p>" + body.repeat(8) + "</p></main></body></html>";
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("bing.com")) return new Response("blocked", { status: 403 });
    if (u.includes("duckduckgo")) {
      return new Response(
        '<a class="result__a" href="https://one.example.com/a">Dost AI</a><a class="result__snippet">s1</a>' +
        '<a class="result__a" href="https://two.example.com/b">Competitor</a><a class="result__snippet">s2</a>',
        { status: 200 });
    }
    if (u.includes("one.example.com")) return new Response(page("Dost", "Dost AI screen dekh kar verify karta hai. "), { status: 200, headers: { "content-type": "text/html" } });
    if (u.includes("two.example.com")) return new Response(page("Competitor", "Competitor background mein seekhta hai. "), { status: 200, headers: { "content-type": "text/html" } });
    const body = JSON.parse(opts.body);
    assert.match(body.messages.at(-1).content, /screen dekh kar verify/, "asal page text research tak gaya");
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      title: "Dost AI se seekha",
      note: "Dost AI screen dekh kar verify karta hai, ye baat source mein hai.",
      skill_proposal: { title: "verify-loop-skill", instruction: "Har GUI kaam ke baad screen verify karo" },
      wish: { key: "khwahish_volume", text: "mujhe system volume control chahiye",
              blocked: "kaam adhoora reh jata hai", compare: "Us ke paas ye feature hai, mere paas nahi." }
    }) } }] });
  };
  try {
    let d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_now" }) }), e)).json();
    assert.equal(d.ok, true);
    assert.equal(d.research.researched, true);
    assert.equal(d.world.knowledge.length, 1, "knowledge duniya mein jama");
    assert.match(d.world.knowledge[0].note, /verify karta hai/);
    assert.ok(d.world.knowledge[0].sources[0].url.includes("one.example.com"), "source saath hai");
    assert.match(d.world.diary[0].text, /Background research/, "diary mein izafa");
    assert.ok(d.world.wishes.some(w => w.key === "khwahish_volume"), "khwahish tajweez bani");
    // Skill sirf tajweez: disabled, owner enable kare tabhi chalegi.
    const skills = await (await worker.fetch(req("/skills", { headers: owner }), e)).json();
    const proposed = (skills.skills || []).find(s => s.name === "verify_loop_skill" || s.name === "verify-loop-skill");
    assert.ok(proposed, "skill tajweez maujood");
    assert.equal(proposed.enabled, false, "skill khud enable nahi hui");
    // Tick hadd: foran dobara tick par research nahi chalti.
    d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_tick" }) }), e)).json();
    assert.equal(d.research.skipped, "too_soon");
    // Waqt ki hadd set + band karna.
    d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_interval", hours: 3 }) }), e)).json();
    assert.equal(d.world.research.interval_hours, 3);
    d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_interval", hours: 99 }) }), e)).json();
    assert.equal(d.ok, false, "hadd se bahar waqt mana");
    d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_toggle", enabled: false }) }), e)).json();
    assert.equal(d.world.research.enabled, false);
    d = await (await worker.fetch(req("/world", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "research_now" }) }), e)).json();
    assert.equal(d.research.skipped, "disabled", "band ho to research nahi");
    const html = await (await worker.fetch(req("/remote"), e)).text();
    assert.match(html, /Background research/);
    assert.match(html, /Abhi research karo/);
  } finally { globalThis.fetch = realFetch; }
});


test("visual duniya: sitaaray asal data se, live sargarmi, secret bahar", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const codeH = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  // Asal record: Chrome/VS ka kaam queue mein, call, sabak, skill.
  e._db.tables.queue.push({ id: 900, command: "Chrome kholo aur VS Code mein file banao, password abc123",
    source: "remote-phone", status: "running", created_at: new Date().toISOString(), task_id: null, approval: null });
  await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "agent", source: "phone", kind: "call", text: "Yaar call par baat ho gayi" }) }), e);
  await worker.fetch(req("/memory", { method: "POST", headers: owner,
    body: JSON.stringify({ key: "sabak_verify", value: "Kaam ke baad verify lazmi hai", kind: "lesson" }) }), e);
  await worker.fetch(req("/skills", { method: "POST", headers: owner,
    body: JSON.stringify({ name: "verify-skill", instruction: "Har kaam verify karo", enabled: true }) }), e);
  e._db.tables.knowledge.push({ id: 901, key: "knowledge_claude", topic: "Competitor aur dost AI",
    title: "Muse se seekha", note: "Muse screen dekh kar kaam verify karta hai.",
    sources: JSON.stringify([{ title: "Source", url: "https://example.com/claude" }]),
    created_at: new Date().toISOString() });
  const d = await (await worker.fetch(req("/remote/world", { headers: codeH }), e)).json();
  assert.equal(d.ok, true);
  const kinds = new Set(d.world.visual.nodes.map(n => n.kind));
  for (const k of ["knowledge", "sabak", "skill", "dost"]) assert.ok(kinds.has(k), k + " node hai");
  const kn = d.world.visual.nodes.find(n => n.kind === "knowledge");
  assert.ok(kn.sources[0].url.includes("example.com"), "knowledge node source ke saath");
  assert.equal(d.world.activity.now.state, "kaam", "live haalat: kaam chal raha hai");
  assert.ok(d.world.activity.today.some(t => t.kind === "call"), "aaj call sargarmi mein hai");
  assert.ok(d.world.activity.today.some(t => t.kind === "research"), "aaj research sargarmi mein hai");
  const places = d.world.activity.places.map(p => p.label);
  assert.ok(places.includes("Chrome") && places.includes("VS Code"), "kahan gaya: " + places.join(","));
  assert.ok(places.includes("example.com"), "research website bhi jagah hai");
  assert.ok(d.world.stats.knowledge >= 1 && d.world.stats.nodes >= 4, "stats asal ginti");
  assert.ok(!/password|abc123/i.test(JSON.stringify(d.world.visual) + JSON.stringify(d.world.activity)),
    "visual/activity mein secret nahi");
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.match(html, /renderWorldVisual/);
  assert.match(html, /wv-stage/);
  assert.match(html, /Aaj ki sargarmi/);
});

test("casual dost routing: purana kaam, khwahish, mood, adhoori baat (2026-12-13 transcript)", async () => {
  const e = env();
  // Purana khatam shuda kaam history mein hai; casual sawal par ye
  // chal raha nahi kaha jayega aur brain ko bulaya hi nahi jayega.
  e._mem.tables.episodes.push({ id: 1, command: "VS Code kholo folder testing banao hello.py likho",
    summary: JSON.stringify({ reply: "Main VS Code khol raha hoon, folder testing bana raha hoon" }),
    outcome: "done", created_at: new Date().toISOString() });
  await worker.fetch(req("/memory", { method: "POST", headers: owner,
    body: JSON.stringify({ kind: "wishlist", key: "khwahish_live_screen",
      value: JSON.stringify({ text: "mujhe smooth live screen chahiye", blocked: "screen dheere dikhti hai", status: "open" }) }) }), e);
  await worker.fetch(req("/mood", { method: "POST", headers: owner,
    body: JSON.stringify({ mood: "shararat" }) }), e);
  const realFetch = globalThis.fetch;
  let brainCalls = 0;
  globalThis.fetch = async () => { brainCalls++;
    return new Response(JSON.stringify({ choices: [{ message: { content:
      JSON.stringify({ steps: [], reply: "Bhai, aap ka matlab kya hai? Main VS Code khol raha hoon" }) } }] }),
      { status: 200, headers: { "content-type": "application/json" } }); };
  try {
    const ask = async (command) => (await (await worker.fetch(req("/command", {
      method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json()).plan;
    let plan = await ask("kya kr raha ha");
    assert.deepEqual(plan.steps, []);
    assert.match(plan.reply, /free baitha hoon/);
    assert.doesNotMatch(plan.reply, /VS Code|testing|hello\.py|Bhai|aap/);
    plan = await ask("ab");
    assert.match(plan.reply, /yaar/);
    assert.doesNotMatch(plan.reply, /Bhai|aap|matlab kya hai|kaam chahte ho/);
    plan = await ask("kch new chahty ha kya tm");
    assert.match(plan.reply, /meri khwahish ye hai: mujhe smooth live screen chahiye/);
    assert.doesNotMatch(plan.reply, /naya kaam chahte ho|Bhai|aap/);
    plan = await ask("new folder name");
    assert.match(plan.reply, /Folder ka naam kya rakhna hai yaar/);
    assert.doesNotMatch(plan.reply, /trial/);
    plan = await ask("aaj kese moo dha tera");
    assert.match(plan.reply, /mood Shararat Wala wala hai/);
    assert.match(plan.reply, /Tumhara mood kaisa hai/);
    assert.doesNotMatch(plan.reply, /Bhai|aap|matlab kya hai/);
    assert.equal(brainCalls, 0, "casual sawal brain/LLM tak gaye hi nahi");
    // Formal lehja guard: brain phir bhi Bhai/aap bole to reply saaf.
    plan = await ask("koi aam sawal batao");
    assert.doesNotMatch(plan.reply, /Bhai|aap/);
    assert.match(plan.reply, /Yaar, tumhara matlab kya hai/);
  } finally { globalThis.fetch = realFetch; }
});

test("greeting, duplicate message, stale wish band (2026-12-13 04:16)", async () => {
  const e = env();
  const ask = async (command) => (await (await worker.fetch(req("/command", {
    method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json()).plan;
  for (const g of ["hy", "hi", "hello", "salam"]) {
    const plan = await ask(g);
    assert.deepEqual(plan.steps, []);
    assert.match(plan.reply, /Hy yaar/);
    assert.doesNotMatch(plan.reply, /Bhai|aap|matlab kya hai/);
  }
  // Duplicate sirf canonical pehchan se rukta hai: wohi ref dobara
  // save nahi hota, lekin nayi pehchan ke saath wohi baat legit
  // repeat hai aur text/waqt se nahi dabti.
  const post = (ref) => worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", source: "pc", kind: "chat", text: "duplicate-check-xyz", ref }) }), e);
  await post("pc-chat:dup-1:user"); await post("pc-chat:dup-1:user");
  let conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.equal(conv.messages.filter(m => m.text === "duplicate-check-xyz").length, 1, "wohi canonical ref duplicate ruka");
  await post("pc-chat:dup-2:user");
  conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.equal(conv.messages.filter(m => m.text === "duplicate-check-xyz").length, 2, "naya key legit repeat nahi daba");
  // Implemented wish (vision) manual raaste se banti hi nahi (ek darwaza),
  // live screen khuli rehti hai
  const visionSave = await worker.fetch(req("/memory", { method: "POST", headers: owner, body: JSON.stringify({
    kind: "wishlist", key: "khwahish_vision",
    value: JSON.stringify({ text: "mujhe screen ko tasveer ki tarah dekhna aur verify loop chahiye", status: "open" }) }) }), e);
  assert.equal(visionSave.status, 409, "implemented khwahish manual save mana");
  e._mem.tables.facts.push({ id: 900, key: "khwahish_vision", kind: "wishlist", source: "purana",
    value: JSON.stringify({ text: "mujhe screen ko tasveer ki tarah dekhna aur verify loop chahiye", status: "open" }),
    created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await worker.fetch(req("/memory", { method: "POST", headers: owner, body: JSON.stringify({
    kind: "wishlist", key: "khwahish_live_screen",
    value: JSON.stringify({ text: "mujhe smooth live screen chahiye", status: "open" }) }) }), e);
  const list = await (await worker.fetch(req("/wishes", { headers: owner }), e)).json();
  assert.equal(list.wishes.find(w => w.key === "khwahish_vision").status, "done", "stale vision wish band");
  assert.equal(list.wishes.find(w => w.key === "khwahish_live_screen").status, "open", "live screen abhi khuli");
  const plan = await ask("kch new chahty ha kya tm");
  assert.match(plan.reply, /smooth live screen/);
  assert.doesNotMatch(plan.reply, /tasveer|verify loop/);
});

test("gold rate research + kr continuation + lite search (2026-12-13 04:22)", async () => {
  const e = env();
  const realFetch = globalThis.fetch;
  const lite = `<a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fgold.pk%2F" class='result-link'>Gold Rates in Pakistan</a>
    <td class='result-snippet'>24K gold per tola rate Pakistan</td>`;
  let brainCalls = 0;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("bing.com")) return new Response("blocked", { status: 403 });
    if (u.includes("lite.duckduckgo.com")) return new Response(lite, { status: 200 });
    if (u.includes("duckduckgo.com/html")) return new Response("blocked", { status: 302 });
    if (u.includes("gold.pk")) return new Response(
      "<html><body><main><h1>Gold Rates Pakistan</h1><p>" +
      "24K gold rate per tola Pakistan today Rs 406,000. ".repeat(10) +
      "</p></main></body></html>", { status: 200, headers: { "content-type": "text/html" } });
    brainCalls++;
    const body = JSON.parse(opts.body);
    assert.match(body.messages.at(-1).content, /406,000/, "asal page rate brain tak gaya");
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "Yaar Pakistan mein 24K gold aaj per tola Rs 406,000 hai. [Source 1] https://gold.pk/" }) } }] });
  };
  try {
    const ask = async (command) => (await (await worker.fetch(req("/command", {
      method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json()).plan;
    let plan = await ask("Esa kr k muje gold ka rate bta Pakistan my");
    assert.match(plan.reply, /per tola Rs 406,000/);
    assert.match(plan.reply, /gold\.pk/);
    assert.doesNotMatch(plan.reply, /Bhai|Searching|thodi der mein|nahi mil sakin/);
    plan = await ask("kr");
    assert.match(plan.reply, /per tola Rs 406,000/, "kr = pichla gold rate wala kaam");
    assert.doesNotMatch(plan.reply, /Bhai|matlab kya/);
    plan = await ask("ab dekh");
    assert.match(plan.reply, /per tola/, "ab dekh bhi continuation hai");
    assert.ok(brainCalls >= 3);
  } finally { globalThis.fetch = realFetch; }
});

test("gemini grounding: gold rate asal source ke saath, DDG block ho tab bhi", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const realFetch = globalThis.fetch;
  const geminiReqs = [], brainPrompts = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("generativelanguage.googleapis.com")) {
      geminiReqs.push({ u, opts, body: JSON.parse(opts.body) });
      return Response.json({ candidates: [{
        content: { parts: [{ text: "Yaar 13 December 2026 ko Pakistan mein 24k gold per tola Rs 445,000 hai." }] },
        groundingMetadata: {
          webSearchQueries: ["gold rate Pakistan today per tola"],
          groundingChunks: [
            { web: { uri: "https://gold.pk/", title: "Gold Rates Pakistan" } },
            { web: { uri: "https://gold.pk/", title: "duplicate" } },
            { web: { uri: "https://example.com/gold", title: "Example Gold" } },
          ],
        },
      }] });
    }
    if (u.includes("duckduckgo")) return new Response("blocked", { status: 403 });
    brainPrompts.push(JSON.parse(opts.body).messages.at(-1).content);
    // Brain link bhool jaye to bhi source lazmi jurna chahiye.
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "Yaar 13 December 2026 ko Pakistan mein 24k gold per tola Rs 445,000 hai." }) } }] });
  };
  try {
    const r = await (await worker.fetch(req("/command", {
      method: "POST", headers: owner,
      body: JSON.stringify({ command: "Esa kr k muje gold ka rate bta Pakistan my" }) }), e)).json();
    assert.equal(r.ok, true);
    assert.equal(r.searched, true);
    assert.equal(r.search_provider, "gemini_grounding");
    assert.match(r.plan.reply, /per tola Rs 445,000/);
    assert.match(r.plan.reply, /Source: Gold Rates Pakistan — https:\/\/gold\.pk\//,
      "source link lazmi, brain bhoolay tab bhi");
    assert.doesNotMatch(r.plan.reply, /thodi dair baad/);
    assert.equal(geminiReqs.length, 1);
    assert.match(geminiReqs[0].u, /models\/gemini-3\.5-flash-lite:generateContent/,
      "purana gemini-2.5-flash naye users ke liye 404 hai, default naya model");
    assert.equal(geminiReqs[0].opts.headers["x-goog-api-key"], "gemini-secret");
    assert.deepEqual(geminiReqs[0].body.tools, [{ google_search: {} }]);
    const prompt = geminiReqs[0].body.contents[0].parts[0].text;
    assert.match(prompt, /gold rate Pakistan today per tola 24k price/);
    assert.match(prompt, /unit.*currency aur tareekh lazmi/);
    assert.match(brainPrompts[0], /Gemini Google Search grounding/);
    assert.match(brainPrompts[0], /445,000/);
    assert.match(brainPrompts[0], /\[Source 1\] Gold Rates Pakistan — https:\/\/gold\.pk\//);
    assert.match(brainPrompts[0], /unit, tareekh aur source lazmi/);
  } finally { globalThis.fetch = realFetch; }
});

test("search teeno fail (grounding 429 + Bing + DDG): imandaar wajah, jhoota wada aur invent number nahi", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const realFetch = globalThis.fetch;
  let brainCalls = 0;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("generativelanguage.googleapis.com"))
      return new Response("quota", { status: 429 });
    if (u.includes("bing.com")) return new Response("blocked", { status: 403 });
    if (u.includes("duckduckgo")) return new Response("blocked", { status: 403 });
    brainCalls++;
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "invented Rs 999,999" }) } }] });
  };
  try {
    const r = await (await worker.fetch(req("/command", {
      method: "POST", headers: owner,
      body: JSON.stringify({ command: "gold ka rate batao Pakistan mein" }) }), e)).json();
    assert.equal(r.ok, true);
    assert.equal(r.search_provider, null);
    assert.match(r.plan.reply, /quota is waqt khatam hai/);
    assert.match(r.plan.reply, /Bing RSS aur DuckDuckGo bhi nahi chalay/,
      "nakami sirf teeno raste fail honay par, wajah mein teeno ka zikr");
    assert.match(r.plan.reply, /verify nahi kar saka/);
    assert.match(r.plan.reply, /Andaza laga kar ghalat number/);
    assert.doesNotMatch(r.plan.reply, /thodi dair baad|999,999|Rs \d/);
    assert.equal(brainCalls, 0, "search fail par brain se rate invent nahi karwaya");
    // Source ke baghair grounding jawab bhi verified nahi mana jata.
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("generativelanguage.googleapis.com"))
        return Response.json({ candidates: [{
          content: { parts: [{ text: "Gold per tola Rs 111,111 hai." }] },
          groundingMetadata: { webSearchQueries: ["gold"], groundingChunks: [] },
        }] });
      return new Response("blocked", { status: 403 });
    };
    const s = await worker.fetch(req("/search?q=gold+rate+Pakistan", { headers: owner }), e);
    assert.equal(s.status, 502);
    assert.equal((await s.json()).gemini_error, "grounding_no_sources");
  } finally { globalThis.fetch = realFetch; }
});

test("bing rss: grounding 429 par gold rate news snippet + source + tareekh ke saath", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const realFetch = globalThis.fetch;
  // Asal Bing News RSS jaisi shakal: CDATA, entities, apiclick
  // redirect link, pubDate, aur duplicate item. Web RSS mein wohi
  // Dunya link direct bhi hai (dedupe hona chahiye).
  const newsRss = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>Bing News</title>
<item><title>Gold rate in Pakistan today &amp; per tola update</title>
<link>https://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3A%2F%2Fdunyanews.tv%2Fen%2FBusiness%2Fgold-rate-pakistan&amp;c=123</link>
<description><![CDATA[Pakistan mein 24k gold per tola Rs395,536 ho gaya, aaj ka rate ye hai.]]></description>
<pubDate>Sun, 13 Dec 2026 04:00:00 GMT</pubDate></item>
<item><title>Duplicate gold khabar</title>
<link>https://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3A%2F%2Fdunyanews.tv%2Fen%2FBusiness%2Fgold-rate-pakistan&amp;c=456</link>
<description>duplicate</description>
<pubDate>Sun, 13 Dec 2026 04:05:00 GMT</pubDate></item>
</channel></rss>`;
  const webRss = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>Bing</title>
<item><title>Gold Rates in Pakistan</title>
<link>https://gold.pk/</link>
<description>24K gold rate per tola Pakistan &#8212; taaza qeemat</description>
<pubDate>Sun, 13 Dec 2026 03:00:00 GMT</pubDate></item>
<item><title>Dunya gold rate</title>
<link>https://dunyanews.tv/en/Business/gold-rate-pakistan</link>
<description>web duplicate</description>
<pubDate>Sun, 13 Dec 2026 03:30:00 GMT</pubDate></item>
</channel></rss>`;
  const bingUrls = [], brainPrompts = [];
  let ddgCalls = 0, geminiCalls = 0;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("generativelanguage.googleapis.com")) {
      geminiCalls++;
      assert.match(u, /models\/gemini-3\.5-flash-lite:generateContent/);
      return new Response("RESOURCE_EXHAUSTED", { status: 429 });
    }
    if (u.includes("bing.com/news/search")) {
      bingUrls.push(u);
      assert.match(opts.headers["User-Agent"], /Mozilla/);
      return new Response(newsRss, { status: 200,
        headers: { "content-type": "application/rss+xml" } });
    }
    if (u.includes("bing.com/search")) {
      bingUrls.push(u);
      return new Response(webRss, { status: 200,
        headers: { "content-type": "application/rss+xml" } });
    }
    if (u.includes("duckduckgo")) {
      ddgCalls++;
      return new Response("bot-block", { status: 202 });
    }
    if (u.includes("dunyanews.tv")) return new Response(
      "<html><body><main><h1>Gold rate Pakistan</h1><p>" +
      "Pakistan mein 24k gold per tola Rs395,536 hai aaj. ".repeat(10) +
      "</p></main></body></html>",
      { status: 200, headers: { "content-type": "text/html" } });
    if (u.includes("gold.pk")) return new Response("blocked", { status: 403 });
    // Brain: link bhool jaye to bhi Bing source lazmi jurna chahiye.
    brainPrompts.push(JSON.parse(opts.body).messages.at(-1).content);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "Yaar 13 December 2026 ko Pakistan mein 24k gold per tola Rs395,536 hai." }) } }] });
  };
  try {
    // /search: RSS parse, news pehle (qeemat wala sawal), dedupe,
    // entity decode, apiclick unwrap, tareekh.
    const s = await (await worker.fetch(
      req("/search?q=gold+rate+Pakistan+tola", { headers: owner }), e)).json();
    assert.equal(s.ok, true);
    assert.equal(s.provider, "bing_rss", "429 aakhri nakami nahi, Bing fallback chala");
    assert.equal(s.results.length, 2, "duplicate items dedupe hue");
    assert.equal(s.results[0].url,
      "https://dunyanews.tv/en/Business/gold-rate-pakistan",
      "news feed pehle aur apiclick se asal source link");
    assert.match(s.results[0].title, /today & per tola/, "entity decode");
    assert.match(s.results[0].snippet, /Rs395,536/, "CDATA snippet mein rate");
    assert.match(s.results[0].date, /^2026-12-13/, "pubDate parse");
    assert.equal(s.results[1].url, "https://gold.pk/");
    assert.ok(bingUrls.some(x => x.includes("format=rss")),
      "RSS format manga gaya");
    // Aam (ghair-qeemat) sawal par web feed pehle aati hai.
    const s2 = await (await worker.fetch(
      req("/search?q=alpha+beta+features", { headers: owner }), e)).json();
    assert.equal(s2.provider, "bing_rss");
    assert.equal(s2.results[0].url, "https://gold.pk/",
      "aam sawal par web RSS pehle, news baad mein");
    // /command: research chain grounding 429 -> Bing RSS -> page.
    const r = await (await worker.fetch(req("/command", {
      method: "POST", headers: owner,
      body: JSON.stringify({ command: "gold ka rate batao Pakistan mein" }) }), e)).json();
    assert.equal(r.ok, true);
    assert.equal(r.searched, true);
    assert.equal(r.search_provider, "bing_rss");
    assert.match(r.plan.reply, /per tola Rs395,536/);
    assert.match(r.plan.reply,
      /Source: Gold rate in Pakistan today & per tola update — https:\/\/dunyanews\.tv\//,
      "Bing source lazmi, brain bhoolay tab bhi");
    assert.doesNotMatch(r.plan.reply, /thodi dair baad/);
    assert.equal(ddgCalls, 0, "Bing chal jaye to DDG ki zaroorat nahi");
    assert.ok(geminiCalls >= 2, "grounding pehle try hua");
    assert.match(brainPrompts[0], /bing_rss/);
    assert.match(brainPrompts[0], /Rs395,536/, "asal snippet/page rate brain tak gaya");
    assert.match(brainPrompts[0], /tareekh: 2026-12-13/, "source tareekh brain tak gayi");
    assert.match(brainPrompts[0],
      /\[Source 1\] Gold rate in Pakistan today & per tola update — https:\/\/dunyanews\.tv\//);
    assert.match(brainPrompts[0], /unit, tareekh aur source lazmi/);
  } finally { globalThis.fetch = realFetch; }
});

test("roman urdu price routing: sona/dollar/petrol/mausam/bitcoin research chalata hai", async () => {
  const e = env(); e.GEMINI_API_KEY = "gemini-secret";
  const realFetch = globalThis.fetch;
  const geminiPrompts = [];
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("generativelanguage.googleapis.com")) {
      geminiPrompts.push(JSON.parse(opts.body).contents[0].parts[0].text);
      return Response.json({ candidates: [{
        content: { parts: [{ text: "Yaar taaza maloomat source se mil gayi, tareekh aur unit ke saath." }] },
        groundingMetadata: { webSearchQueries: ["q"],
          groundingChunks: [{ web: { uri: "https://example.com/rate", title: "Rate Source" } }] },
      }] });
    }
    if (u.includes("duckduckgo")) return new Response("blocked", { status: 403 });
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "Yaar taaza maloomat mil gayi." }) } }] });
  };
  try {
    const cases = [
      ["sonay ka bhao batao", /gold rate Pakistan today per tola 24k/],
      ["dollar kitne ka hai aaj", /USD to PKR exchange rate today/],
      ["petrol ki qeemat batao", /petrol diesel price Pakistan today per litre/],
      ["bitcoin ki price kya hai", /Bitcoin price today USD/],
      ["aaj mausam kaisa hai Lahore mein", /mausam/],
      ["chaandi ka rate batao", /silver rate Pakistan today per tola/],
    ];
    for (const [command, queryRe] of cases) {
      const before = geminiPrompts.length;
      const r = await (await worker.fetch(req("/command", {
        method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json();
      assert.equal(r.search_provider, "gemini_grounding", command);
      assert.equal(geminiPrompts.length, before + 1, command + " par research chala");
      assert.match(geminiPrompts.at(-1), queryRe, command);
      assert.match(r.plan.reply, /example\.com\/rate/, command + " source saath");
    }
  } finally { globalThis.fetch = realFetch; }
});

// --- Remote UI bundle endpoints (docs/REMOTE_UI.md) ---
const UI_FILES = ["index.html", "bridge.js", "live-call.js", "perf.js", "fonts.css"];
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
// Asal stored (bina compression) zip, taake Worker ka central-directory
// parse asal bytes par test ho, koi nakli shortcut nahi.
function makeZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name), data = Buffer.from(text), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}
function uiPublishBody(version, opts = {}) {
  const entries = {};
  for (const name of UI_FILES) entries[name] = "<!-- " + name + " v" + version + " -->";
  if (opts.zipExtra) entries[opts.zipExtra] = "mana file";
  const bundle = makeZip(entries);
  const files = {};
  for (const name of UI_FILES) {
    const data = Buffer.from(entries[name]);
    files[name] = { sha256: sha256(data), size: data.length };
  }
  if (opts.manifestExtra) files[opts.manifestExtra] = { sha256: sha256("x"), size: 1 };
  const manifest = {
    schema: 1, ui_version: version, min_app_version: "0.2.3", min_backend_api: 1,
    disabled: !!opts.disabled,
    bundle: { file: "bundle.zip", sha256: sha256(bundle), size: bundle.length },
    files,
  };
  if (opts.tamperHash) manifest.bundle.sha256 = "0".repeat(64);
  const body = {
    manifest,
    manifest_text: JSON.stringify(manifest, null, 2),
    signature: "fake-minisign-signature-v" + version,
    bundle_base64: opts.noBundle ? "" : bundle.toString("base64"),
  };
  return { body, bundle, manifest };
}
const publishUi = (e, body, headers = owner) =>
  worker.fetch(req("/ui/publish", { method: "POST", headers, body: JSON.stringify(body) }), e);

test("ui bundle: kuch publish na ho to manifest/sig/bundle 404 JSON", async () => {
  const e = env();
  for (const path of ["/ui/manifest.json", "/ui/manifest.json.sig", "/ui/1/bundle.zip"]) {
    const r = await worker.fetch(req(path), e);
    assert.equal(r.status, 404, path);
    assert.match(r.headers.get("content-type"), /application\/json/);
    assert.equal((await r.json()).ok, false);
  }
});

test("ui bundle: publish owner token ke baghair nahi hota", async () => {
  const e = env();
  const { body } = uiPublishBody(1);
  assert.equal((await publishUi(e, body, { "Content-Type": "application/json" })).status, 401);
  assert.equal((await publishUi(e, body,
    { Authorization: "Bearer wrong-token", "Content-Type": "application/json" })).status, 401);
  assert.equal((await worker.fetch(req("/ui/manifest.json"), e)).status, 404);
});

test("ui bundle: publish aur serve roundtrip, headers aur purana version", async () => {
  const e = env();
  const v1 = uiPublishBody(1);
  const pub = await publishUi(e, v1.body);
  assert.equal(pub.status, 200);
  assert.equal((await pub.json()).ui_version, 1);
  // Wohi publish dobara idempotent hai.
  assert.equal((await (await publishUi(e, v1.body)).json()).idempotent, true);

  const man = await worker.fetch(req("/ui/manifest.json"), e);
  assert.equal(man.status, 200);
  assert.match(man.headers.get("content-type"), /application\/json/);
  assert.equal(man.headers.get("cache-control"), "no-cache");
  assert.equal(await man.text(), v1.body.manifest_text); // sign shuda exact bytes

  const sig = await worker.fetch(req("/ui/manifest.json.sig"), e);
  assert.equal(sig.status, 200);
  assert.match(sig.headers.get("content-type"), /text\/plain/);
  assert.equal(sig.headers.get("cache-control"), "no-cache");
  assert.equal(await sig.text(), v1.body.signature);

  const zip = await worker.fetch(req("/ui/1/bundle.zip"), e);
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get("content-type"), "application/zip");
  assert.match(zip.headers.get("cache-control"), /immutable/);
  assert.deepEqual(Buffer.from(await zip.arrayBuffer()), v1.bundle);

  // Naya version manifest mein aata hai, purana bundle apni URL par rehta hai.
  const v2 = uiPublishBody(2);
  assert.equal((await publishUi(e, v2.body)).status, 200);
  assert.equal((await (await worker.fetch(req("/ui/manifest.json"), e)).json()).ui_version, 2);
  assert.equal((await worker.fetch(req("/ui/1/bundle.zip"), e)).status, 200);
  // Wohi version badlay content ke saath aur peeche wala version dono 409.
  assert.equal((await publishUi(e, uiPublishBody(2, { disabled: true }).body)).status, 409);
  const e2 = env();
  await publishUi(e2, uiPublishBody(5).body);
  assert.equal((await publishUi(e2, uiPublishBody(3).body)).status, 409);
});

test("ui bundle: hash mismatch aur indicator mana hai", async () => {
  const e = env();
  const bad = await publishUi(e, uiPublishBody(1, { tamperHash: true }).body);
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /hash/);
  // Manifest mein indicator.
  const inManifest = await publishUi(e, uiPublishBody(1, { manifestExtra: "indicator.html" }).body);
  assert.equal(inManifest.status, 400);
  assert.match((await inManifest.json()).error, /indicator/);
  // Manifest saaf lekin zip ke andar indicator chhupa ho.
  const inZip = await publishUi(e, uiPublishBody(1, { zipExtra: "indicator.html" }).body);
  assert.equal(inZip.status, 400);
  assert.match((await inZip.json()).error, /indicator/);
  // Kuch bhi store nahi hua.
  assert.equal((await worker.fetch(req("/ui/manifest.json"), e)).status, 404);
});

test("ui bundle: kill switch manifest serve hota hai, bundle nahi", async () => {
  const e = env();
  assert.equal((await publishUi(e, uiPublishBody(1).body)).status, 200);
  assert.equal((await publishUi(e, uiPublishBody(2, { disabled: true }).body)).status, 200);
  const man = await (await worker.fetch(req("/ui/manifest.json"), e)).json();
  assert.equal(man.ui_version, 2);
  assert.equal(man.disabled, true);
  assert.equal((await worker.fetch(req("/ui/2/bundle.zip"), e)).status, 404);
  assert.equal((await worker.fetch(req("/ui/1/bundle.zip"), e)).status, 200);
  // Kill switch baghair bundle ke bhi publish ho sakta hai.
  assert.equal((await publishUi(e, uiPublishBody(3, { disabled: true, noBundle: true }).body)).status, 200);
  const man3 = await (await worker.fetch(req("/ui/manifest.json"), e)).json();
  assert.equal(man3.ui_version, 3);
  assert.equal(man3.disabled, true);
});

test("call commands: transcript shell seedha action, brain nahi, inline unified chat", async () => {
  const e = env(); let llm = 0; const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { llm++; return Response.json({ choices: [{ message: { content: '{"steps":[],"reply":"x"}' } }] }); };
  const brain = async (prompt) => (await (await worker.fetch(req("/brain", {
    method: "POST", headers: owner, body: JSON.stringify({ prompt }) }), e)).json());
  try {
    for (const [cmd, action, detail] of [
      ["start https://www.youtube.com", "open_app", /youtube/],
      ["start chrome https://www.youtube.com", "open_app", /Chrome.*youtube/],
      ["YouTube Chrome mein kholo", "open_app", /Chrome.*youtube/],
      ["code", "open_app", /VS Code/],
      ["VS Code kholo", "open_app", /VS Code/],
      ["systeminfo", "pc_health", /^$/],
      ["PC ki system maloomat batao", "pc_health", /^$/],
    ]) {
      const b = await brain(cmd);
      assert.equal(b.plan.steps.length, 1, cmd);
      assert.equal(b.plan.steps[0].action, action, cmd);
      assert.match(b.plan.steps[0].detail, detail, cmd);
      assert.equal(b.needs_approval, false, cmd + ": approval nahi");
      assert.ok(!/ho gaya|details aa/.test(b.plan.reply), cmd + ": result se pehle daawa nahi");
    }
    assert.equal(llm, 0, "deterministic: LLM call nahi");
  } finally { globalThis.fetch = realFetch; }
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.ok(html.includes('id="inlineCall"'), "mobile call chat ke andar");
  assert.ok(!html.includes('body[data-mode="call"] #chatView{display:none}'), "chat call mein chhupta nahi");
  assert.ok(html.includes("wohi PC Agent ho jo isi chat"), "ek hi agent shakhsiyat");
  assert.ok(html.includes("normalizePcCommand"), "shell natural task mein badla");
  assert.ok(html.includes("dobara nahi bheja"), "fail command dobara nahi");
  assert.ok(html.includes("RAW SHELL") || html.includes("raw shell"), "shell mana hidayat");
});

// ---- Phase 0+1 audit fixes (2026-12-13) behavior regression tests ----

test("secret filter: asal key shaklein history/memory mein nahi, Roman Urdu mehfooz", async () => {
  const e = env();
  const secrets = [
    "meri key gsk_abc123XYZ456def789ghi hai",
    "AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123",
    "sk-proj-abc123XYZ456def789ghi012jkl",
    "ghp_abc123XYZ456def789ghi012jkl345",
    "xoxb-1234567890-abcdefghijkl",
    "token Xk9mQ2vLp7Rt4Zw8Ys3Nd6Hf1Jc5Bg hai",
  ];
  for (const [i, text] of secrets.entries()) {
    const r = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
      body: JSON.stringify({ role: "user", kind: "chat", text, ref: "sec:" + i }) }), e)).json();
    assert.equal(r.saved, false, "secret save nahi: " + text.slice(0, 24));
  }
  const normal = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", kind: "chat",
      text: "yaar kal subah chai peeni hai aur VS Code mein testing folder banana hai, file ka naam hello.py rakhna",
      ref: "sec:normal" }) }), e)).json();
  assert.equal(normal.saved, true, "aam Roman Urdu rukti nahi");
  const mem = await worker.fetch(req("/memory", { method: "POST", headers: owner,
    body: JSON.stringify({ kind: "fact", key: "meri_key", value: "gsk_abc123XYZ456def789ghi" }) }), e);
  assert.equal(mem.status, 400, "memory mein asal key mana");
  const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.ok(!JSON.stringify(conv.messages).includes("gsk_"), "history mein key nahi");
});

test("phone approval: asal step dikhta hai, blind approve band, per-queue identity", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "Content-Type": "application/json" };
  const mk = async (command) => (await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: phone, body: JSON.stringify({ code: pair.code, command }) }), e)).json()).queue_id;
  const decide = (queue_id, approval_id, approved) => worker.fetch(req("/remote/approve", {
    method: "POST", headers: phone,
    body: JSON.stringify({ code: pair.code, queue_id, approval_id, approved }) }), e);
  // Tafseel ke baghair: Approve 409, Reject chal sakta hai
  const q1 = await mk("purani file delete karo");
  await worker.fetch(req("/queue/update", { method: "POST", headers: owner,
    body: JSON.stringify({ queue_id: q1, status: "awaiting_approval" }) }), e);
  let st = await (await worker.fetch(req("/remote/status?queue_id=" + q1,
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(st.needs_approval, true);
  assert.equal(st.approval_detail.detail_missing, true, "tafseel ghayab saaf dikhta hai");
  assert.equal((await decide(q1, st.approval_detail.approval_id, true)).status, 409,
    "blind approve server se mana");
  assert.equal((await decide(q1, st.approval_detail.approval_id, false)).status, 200,
    "reject hamesha chal sakta hai");
  // Tafseel ke saath: asal step status mein, ghalat id mana, sahi id chalti hai
  const q2 = await mk("report bhejo");
  const upd = await (await worker.fetch(req("/queue/update", { method: "POST", headers: owner,
    body: JSON.stringify({ queue_id: q2, status: "awaiting_approval",
      approval_question: "click_text: 'Send' button dabaa kar message bhejun?" }) }), e)).json();
  st = await (await worker.fetch(req("/remote/status?queue_id=" + q2,
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.match(st.approval_detail.question, /Send.*message bhejun/, "asal sensitive step phone tak");
  assert.equal(st.approval_detail.queue_id, q2);
  assert.equal((await decide(q2, "purani-ghalat-id", true)).status, 409, "purani identity mana");
  assert.equal((await decide(q2, upd.approval_id, true)).status, 200, "sahi identity chalti hai");
  // Phone page: approval snapshot per-queue hai, global queueId par nahi
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.ok(html.includes("approvalFor"), "per-queue approval snapshot");
  assert.ok(html.includes("Asal sensitive step"), "phone par asal step ka label");
  assert.ok(html.includes("approval_id:target.approval_id"), "faisla usi round ki id ke saath");
});

test("live-test page auth: baghair code gate, code se cookie + page + preview", async () => {
  const e = env();
  const gate = await worker.fetch(req("/remote/live-test"), e);
  assert.equal(gate.status, 401, "baghair auth live-test nahi khulta");
  const gateHtml = await gate.text();
  assert.ok(!gateHtml.includes("pc_command"), "gate par tool ka code nahi");
  assert.ok(!gateHtml.includes("preview.mp3"), "gate par preview nahi");
  assert.equal((await worker.fetch(req("/remote/live-test/preview.mp3"), e)).status, 401);
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const bad = await worker.fetch(req("/remote/live-test/auth", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "AAAAAAAAAAAA" }) }), e);
  assert.equal(bad.status, 401, "ghalat code mana");
  const auth = await worker.fetch(req("/remote/live-test/auth", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pair.code }) }), e);
  assert.equal(auth.status, 200);
  const cookie = auth.headers.get("set-cookie");
  assert.match(cookie, /pcagent_live=/);
  assert.match(cookie, /HttpOnly/);
  const page = await worker.fetch(req("/remote/live-test", { headers: { Cookie: cookie.split(";")[0] } }), e);
  assert.equal(page.status, 200, "cookie se page khulta hai");
  assert.ok((await page.text()).includes("pc_command"));
  const preview = await worker.fetch(req("/remote/live-test/preview.mp3",
    { headers: { Cookie: cookie.split(";")[0] } }), e);
  assert.equal(preview.status, 200, "cookie se preview bhi");
});

test("formal guard mukammal: lowercase bhai/aapka/bataiye har reply raaste par band", async () => {
  const e = env();
  await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "agent", kind: "chat",
      text: "bhai aapka kaam ho gaya, bataiye aur kya kijiye janab", ref: "formal:1" }) }), e);
  const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  const saved = conv.messages.find(m => m.ref === "formal:1").text;
  assert.doesNotMatch(saved, /\bbhai\b|\baapka\b|\bbataiye\b|\bkijiye\b|\bjanab\b/i);
  assert.match(saved, /yaar tumhara kaam ho gaya, batao aur kya karo yaar/);
  // Report reply bhi wohi guard
  await worker.fetch(req("/report", { method: "POST", headers: owner,
    body: JSON.stringify({ task_id: "task-formal", command: "x", outcome: "done",
      reply: "Bhai, aapki file tayyar hai, dekhiye" }) }), e);
  const conv2 = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  const rep = conv2.messages.find(m => m.ref === "task-formal:agent").text;
  assert.doesNotMatch(rep, /\bbhai\b|\baapki\b|\bdekhiye\b/i);
  assert.match(rep, /Yaar, tumhari file tayyar hai, dekho/);
});

test("casual fuzzy shaklein samjhi jati hain, task verb ho to casual kaam nahi rokta", async () => {
  const e = env();
  const realFetch = globalThis.fetch;
  let brainCalls = 0;
  globalThis.fetch = async () => { brainCalls++;
    return Response.json({ choices: [{ message: { content: JSON.stringify(
      { steps: [{ action: "open_app", detail: "Chrome" }], reply: "Yaar kar raha hoon." }) } }] }); };
  try {
    const ask = async (command) => (await (await worker.fetch(req("/command", {
      method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json()).plan;
    for (const c of ["salam yaar", "kya haal hai", "kia kr rhy ho", "tera mood kesa ha", "shukriya yaar"]) {
      const plan = await ask(c);
      assert.deepEqual(plan.steps, [], c + ": casual, steps khaali");
      assert.doesNotMatch(plan.reply, /\bbhai\b|\baap\b/i, c);
    }
    assert.equal(brainCalls, 0, "fuzzy casual brain tak nahi gaya");
    let plan = await ask("aaj mood wala gana chalao");
    assert.equal(brainCalls, 1, "task verb: mood casual ne kaam nahi roka");
    assert.equal(plan.steps.length, 1);
    plan = await ask("khwahish naam ka folder banao");
    assert.equal(brainCalls, 2, "task verb: khwahish casual ne kaam nahi roka");
  } finally { globalThis.fetch = realFetch; }
});

test("active-work age: purana kaam chal raha nahi kehlata, taaza chal raha hai", async () => {
  const e = env();
  const ask = async (command) => (await (await worker.fetch(req("/command", {
    method: "POST", headers: owner, body: JSON.stringify({ command }) }), e)).json()).plan;
  e._db.tables.queue.push({ id: 501, command: "purana VS wala kaam", status: "running",
    created_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    session_id: null, task_id: null, approval: null });
  let plan = await ask("kya kr raha ha");
  assert.doesNotMatch(plan.reply, /abhi ye kaam chal raha hai/, "stale kaam chal raha nahi");
  assert.match(plan.reply, /purana kaam para hai/);
  assert.match(plan.reply, /3 ghantay/);
  e._db.tables.queue[0].created_at = new Date().toISOString();
  plan = await ask("kya kr raha ha");
  assert.match(plan.reply, /abhi ye kaam chal raha hai: purana VS wala kaam/);
});

test("kr resume aur ab dekh status: failed wahin se, done dobara nahi, chal raha dobara nahi", async () => {
  // Failed kaam: kr usi ko resume kare
  let e = env();
  e._db.tables.tasks.push({ id: "t1", command: "VS Code kholo", status: "failed",
    created_at: new Date(Date.now() - 60000).toISOString(), report: null });
  let plan = (await (await worker.fetch(req("/command", { method: "POST", headers: owner,
    body: JSON.stringify({ command: "kr" }) }), e)).json()).plan;
  assert.equal(plan.steps[0].action, "open_app", "kr ne failed kaam resume kiya");
  assert.match(plan.steps[0].detail, /VS Code/);
  // Done kaam: ab dekh status bataye, dobara na chalaye
  e = env();
  e._db.tables.tasks.push({ id: "t2", command: "gold ka rate batao", status: "done",
    created_at: new Date(Date.now() - 60000).toISOString(),
    report: JSON.stringify({ reply: "Yaar gold per tola 406000 hai." }) });
  plan = (await (await worker.fetch(req("/command", { method: "POST", headers: owner,
    body: JSON.stringify({ command: "ab dekh" }) }), e)).json()).plan;
  assert.deepEqual(plan.steps, [], "ab dekh dobara nahi chalata");
  assert.match(plan.reply, /ho gaya tha/);
  assert.match(plan.reply, /406000/, "asal natija status mein");
  // Chal raha kaam: kr dobara shuru na kare
  e = env();
  e._db.tables.queue.push({ id: 601, command: "lambi research", status: "running",
    created_at: new Date().toISOString(), session_id: null, task_id: null, approval: null });
  plan = (await (await worker.fetch(req("/command", { method: "POST", headers: owner,
    body: JSON.stringify({ command: "kr" }) }), e)).json()).plan;
  assert.deepEqual(plan.steps, []);
  assert.match(plan.reply, /pehle se chal raha hai/);
});

test("wish ek darwaza: declined wapas zinda nahi, ek waqt ek wish, push guard ke andar", async () => {
  const e = env();
  await worker.fetch(req("/memory", { method: "POST", headers: owner, body: JSON.stringify({
    kind: "wishlist", key: "khwahish_volume",
    value: JSON.stringify({ text: "mujhe system volume control chahiye", status: "open" }) }) }), e);
  await worker.fetch(req("/wishes", { method: "POST", headers: owner,
    body: JSON.stringify({ action: "status", key: "khwahish_volume", status: "declined" }) }), e);
  // Manual raasta: wohi key dobara open nahi hoti
  const manual = await worker.fetch(req("/memory", { method: "POST", headers: owner, body: JSON.stringify({
    kind: "wishlist", key: "khwahish_volume",
    value: JSON.stringify({ text: "mujhe system volume control chahiye", status: "open" }) }) }), e);
  assert.equal(manual.status, 409, "declined manual se zinda nahi");
  // Brain remember raasta: doosri key, milti-julti baat bhi zinda nahi
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("bing.com") || u.includes("duckduckgo")) return new Response("blocked", { status: 403 });
    const body = JSON.parse(opts.body);
    if (JSON.stringify(body).includes("khud jaiza")) {
      return Response.json({ choices: [{ message: { content: JSON.stringify({ wishes: [
        { key: "khwahish_urdu", text: "mujhe Urdu script type karna chahiye", blocked: "x", compare: "" },
        { key: "khwahish_schedule", text: "mujhe schedule par khud kaam shuru karna chahiye", blocked: "y", compare: "" },
      ] }) } }] });
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      steps: [], reply: "Yaar theek hai.",
      remember: [{ kind: "wishlist", key: "volume_wali_khwahish",
        value: "mujhe system volume control ki ability chahiye" }] }) } }] });
  };
  try {
    await worker.fetch(req("/command", { method: "POST", headers: owner,
      body: JSON.stringify({ command: "koi aam baat karo" }) }), e);
    let list = await (await worker.fetch(req("/wishes", { headers: owner }), e)).json();
    assert.equal(list.wishes.filter(w => w.status === "open").length, 0,
      "brain remember se declined wish zinda nahi hui");
    assert.equal(list.wishes.length, 1, "doosri key par duplicate wish nahi bani");
    // Ek waqt ek nayi wish: jaizay mein 2 tajweez, sirf 1 banti/announce hoti hai
    const review = await (await worker.fetch(req("/wishes", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", force: true }) }), e)).json();
    assert.equal(review.new_wishes.length, 1, "ek jaizay mein ek nayi khwahish");
    assert.equal(review.new_wishes[0].announced, true);
    const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    assert.equal(conv.messages.filter(m => String(m.ref || "").startsWith("wish:")).length, 1,
      "chat mein ek hi announcement");
    // 24h guard ke andar doosra jaiza: wish banti hai lekin announce/push nahi
    const review2 = await (await worker.fetch(req("/wishes", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", force: true }) }), e)).json();
    if (review2.new_wishes.length) {
      assert.equal(review2.new_wishes[0].announced, false,
        "guard ke andar announce band, push bhi usi ke saath band");
    }
    const conv2 = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    assert.equal(conv2.messages.filter(m => String(m.ref || "").startsWith("wish:")).length, 1,
      "doosri announcement spam nahi");
  } finally { globalThis.fetch = realFetch; }
});

test("pairing persist + revoke-all: reload par code zinda, revoke se saare sessions band", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  assert.ok(html.includes('localStorage.getItem("pcAgentRemoteCode")'), "reload par saved code");
  assert.ok(html.includes('localStorage.setItem("pcAgentRemoteCode",CODE)'), "code save hota hai");
  const pair1 = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const pair2 = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  for (const code of [pair1.code, pair2.code]) {
    assert.equal((await worker.fetch(req("/remote/persona",
      { headers: { "X-Remote-Code": code } }), e)).status, 200);
  }
  const revoke = await (await worker.fetch(req("/remote/revoke", { method: "POST", headers: owner,
    body: JSON.stringify({ code: pair1.code }) }), e)).json();
  assert.equal(revoke.revoked_all, true);
  assert.equal(revoke.revoked, 2, "dono sessions band");
  for (const code of [pair1.code, pair2.code]) {
    assert.equal((await worker.fetch(req("/remote/persona",
      { headers: { "X-Remote-Code": code } }), e)).status, 401, "purana session bhi mara");
  }
});

test("canonical idempotency: key se refs, cross-source duplicate band, legit repeat zinda", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "X-Remote-Code": pair.code, "Content-Type": "application/json" };
  const key = "pc-chat:11111111-2222-3333-4444-555555555555";
  // Desktop user + agent rows: refs key se, canonical_id wohi ref.
  const user = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", source: "pc", kind: "chat", text: "Chrome kholo", idempotency_key: key }) }), e)).json();
  assert.equal(user.ref, key + ":user");
  assert.equal(user.canonical_id, key + ":user");
  const agent = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "agent", source: "pc", kind: "chat", text: "Chrome khol diya yaar", idempotency_key: key }) }), e)).json();
  assert.equal(agent.ref, key + ":agent");
  assert.notEqual(agent.id, user.id, "jawab user wali baat ka duplicate nahi");
  // Wohi message phone/call source se dobara: cross-source duplicate band.
  const dup = await (await worker.fetch(req("/remote/conversation", { method: "POST", headers: phone,
    body: JSON.stringify({ role: "user", kind: "call", text: "Chrome kholo", idempotency_key: key }) }), e)).json();
  assert.equal(dup.id, user.id, "wohi canonical pehchan, nayi row nahi");
  let conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.deepEqual(conv.messages.map(m => [m.ref, m.canonical_id]),
    [[key + ":user", key + ":user"], [key + ":agent", key + ":agent"]],
    "conversation rows mein ref/canonical_id ek hi");
  // Legit repeat: naya key, wohi baat, foran — text se nahi dabti.
  const again = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", source: "pc", kind: "chat", text: "Chrome kholo",
      idempotency_key: "pc-chat:doosra-key" }) }), e)).json();
  assert.notEqual(again.id, user.id);
  conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
  assert.equal(conv.messages.filter(m => m.text === "Chrome kholo").length, 2,
    "legit repeat save hua");
  // Call transcript wali key pehle se role wali hai: dohra suffix nahi.
  const callLine = await (await worker.fetch(req("/conversation", { method: "POST", headers: owner,
    body: JSON.stringify({ role: "user", kind: "call", text: "kaisa hai yaar",
      ref: "call:abc:user", idempotency_key: "call:abc:user" }) }), e)).json();
  assert.equal(callLine.ref, "call:abc:user");
});

test("canonical idempotency: /command duplicate key brain dobara nahi chalata, /report refs key se", async () => {
  const e = env();
  const realFetch = globalThis.fetch;
  let brainCalls = 0;
  globalThis.fetch = async () => { brainCalls++;
    return Response.json({ choices: [{ message: { content:
      JSON.stringify({ steps: [], reply: "Ho gaya yaar." }) } }] }); };
  try {
    const key = "call-tool:fc-xyz-1";
    const send = (k) => worker.fetch(req("/command", { method: "POST", headers: owner,
      body: JSON.stringify({ command: "meri presentation ke notes tayyar karo", source: "call", idempotency_key: k }) }), e);
    const first = await send(key);
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.history_ref, key + ":user");
    assert.equal(firstBody.agent_history_ref, key + ":agent");
    assert.equal(firstBody.canonical_id, key + ":user");
    // Wohi key dobara submit: 409 duplicate, brain/task dobara nahi.
    const dup = await send(key);
    assert.equal(dup.status, 409);
    const dupBody = await dup.json();
    assert.equal(dupBody.duplicate, true);
    assert.equal(dupBody.task_id, firstBody.task_id);
    assert.equal(brainCalls, 1, "duplicate par brain dobara nahi chala");
    assert.equal(e._db.tables.tasks.filter(t => t.idempotency_key === key).length, 1);
    // Naya key wohi command: legit repeat, brain phir chalta hai.
    const legit = await send("call-tool:fc-xyz-2");
    assert.equal(legit.status, 200);
    assert.equal(brainCalls, 2);
    // Report agent ref key se; duplicate report episode dobara nahi.
    const report = () => worker.fetch(req("/report", { method: "POST", headers: owner,
      body: JSON.stringify({ task_id: firstBody.task_id, command: "meri presentation ke notes tayyar karo",
        source: "call", outcome: "done", reply: "Notes tayyar kar diye yaar.",
        idempotency_key: key }) }), e);
    const r1 = await (await report()).json();
    assert.equal(r1.agent_history_ref, key + ":agent");
    assert.equal(r1.canonical_id, key + ":agent");
    const episodes = e._mem.tables.episodes.length;
    const r2 = await (await report()).json();
    assert.equal(r2.duplicate, true, "duplicate report pehchana gaya");
    assert.equal(e._mem.tables.episodes.length, episodes, "episode dobara nahi bana");
    const conv = await (await worker.fetch(req("/conversation", { headers: owner }), e)).json();
    const refs = conv.messages.map(m => m.ref);
    assert.ok(refs.includes(key + ":user") && refs.includes(key + ":agent"),
      "user/agent dono canonical refs conversation mein: " + refs.join(","));
    assert.equal(conv.messages.filter(m => m.ref === key + ":agent").length, 1);
    const agentRow = conv.messages.find(m => m.ref === key + ":agent");
    assert.equal(agentRow.kind, "call", "call-tool wali baat call kind ki hai");
    assert.equal(agentRow.canonical_id, key + ":agent");
  } finally { globalThis.fetch = realFetch; }
});

test("no-access guard: model ka jhoota access-inkaar code se badalta hai", () => {
  const out = cleanReply("Yaar maine koshish ki lekin mere paas koi access nahi hai. VS Code nahi khul saka.");
  assert.ok(!/access nahi hai/.test(out), out);
  assert.ok(/access mere paas hai/.test(out), out);
  assert.ok(/VS Code nahi khul saka/.test(out), "asal natija mehfooz: " + out);
  const en = cleanReply("I don't have access to your PC.");
  assert.ok(!/don't have access/.test(en), en);
  // Extra feature ki asal kami mehfooz rehti hai.
  const extra = cleanReply("Yaar live screen streaming ka access abhi nahi hai, woh alag feature hai.");
  assert.ok(/live screen/.test(extra) && /nahi hai/.test(extra), extra);
  // Aam dost jawab nahi chhedta.
  assert.equal(cleanReply("Theek hai yaar, kar raha hoon."), "Theek hai yaar, kar raha hoon.");
});

// ---- 2026-12-22 audit hissa B regression tests ----
function mockBrain(content) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    choices: [{ message: { content: typeof content === "function" ? content() : content } }],
  });
  return () => { globalThis.fetch = realFetch; };
}
async function brainCommand(e, command, extra = {}) {
  const r = await worker.fetch(req("/command", {
    method: "POST", headers: owner,
    body: JSON.stringify({ command, source: "laptop", ...extra }),
  }), e);
  return { status: r.status, body: await r.json() };
}

test("audit B brain: fence/extra text se JSON nikalta hai, parse fail jhoota done nahi", async () => {
  const e = env();
  let restore = mockBrain("Ye raha plan yaar:\n```json\n" +
    JSON.stringify({ steps: [{ action: "open_app", detail: "Calculator" }],
      reply: "Yaar Calculator khol raha hoon." }) + "\n```\nBas yehi hai.");
  try {
    const ok = await brainCommand(e, "calculator kholo");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.plan.valid, true);
    assert.deepEqual(ok.body.plan.steps.map(s => s.action), ["open_app"]);
  } finally { restore(); }
  restore = mockBrain("Plan ye hai: " + JSON.stringify({
    steps: [{ action: "open_app", detail: "Notepad" }],
    reply: "Yaar Notepad khol raha hoon." }) + " umeed hai chalega");
  try {
    const ok = await brainCommand(e, "Notepad kholo");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.plan.steps[0].detail, "Notepad");
  } finally { restore(); }
  restore = mockBrain("Calculator khol diya yaar, ho gaya!");
  try {
    const bad = await brainCommand(e, "calculator kholo");
    assert.equal(bad.status, 502, "invalid plan HTTP error signal de, backend done na banaye");
    assert.equal(bad.body.ok, false);
    assert.equal(bad.body.error_code, "brain_plan_invalid");
    assert.equal(bad.body.plan.valid, false);
    assert.equal(bad.body.plan.invalid, true);
    assert.deepEqual(bad.body.plan.steps, []);
    assert.match(bad.body.plan.reply, /nahi ho saka|plan samajh nahi/);
    assert.ok(!/khol diya/.test(bad.body.plan.reply), "dawa reply mein nahi: " + bad.body.plan.reply);
    const task = e._db.tables.tasks.find(t => t.id === bad.body.task_id);
    assert.equal(task.status, "failed", "task row failed, running/done nahi");
    assert.ok(e._db.tables.conversation.some(m => m.role === "agent" &&
      /nahi ho saka/.test(m.text)), "wajah conversation mein bhi gayi, khamoshi nahi");
  } finally { restore(); }
});

test("audit B brain: unknown action aur khaali steps wala dawa invalid, casual jawab valid", async () => {
  const e = env();
  let restore = mockBrain(JSON.stringify({
    steps: [{ action: "send", detail: "message bhej do" },
            { action: "open_app", detail: "Calculator" }],
    reply: "Yaar Calculator khol raha hoon." }));
  try {
    const bad = await brainCommand(e, "calculator kholo aur message bhejo");
    assert.equal(bad.status, 502, JSON.stringify(bad.body));
    assert.equal(bad.body.plan.valid, false);
    assert.deepEqual(bad.body.plan.steps, [], "unknown action khamoshi se drop karke baqi nahi chalta");
    assert.match(bad.body.plan.invalid_reason + bad.body.plan.reply, /send/);
  } finally { restore(); }
  restore = mockBrain(JSON.stringify({ steps: [],
    reply: "Calculator khol diya yaar, ho gaya!" }));
  try {
    const bad = await brainCommand(e, "calculator kholo");
    assert.equal(bad.status, 502, "khaali steps + dawa done nahi ban sakta");
    assert.equal(bad.body.plan.valid, false);
  } finally { restore(); }
  restore = mockBrain(JSON.stringify({ steps: [],
    reply: "Screen dikha di hai yaar, ho gaya!" }));
  try {
    const bad = await brainCommand(e, "screen dikhao");
    assert.equal(bad.status, 502, "screen dikhao par khaali steps wala dawa invalid");
  } finally { restore(); }
  // Casual/sawal ka khaali steps wala asal jawab tootna nahi chahiye.
  restore = mockBrain(JSON.stringify({ steps: [],
    reply: "Yaar VS Code code likhne wala editor hai, folder aur file wahan khultay hain." }));
  try {
    const ok = await brainCommand(e, "VS Code kya hai?");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.plan.valid, true);
    assert.deepEqual(ok.body.plan.steps, []);
  } finally { restore(); }
  // Task par imandaar clarification bhi valid hai, dawa nahi hai.
  restore = mockBrain(JSON.stringify({ steps: [],
    reply: "Yaar konsi file delete karun, naam bata do? Naam ke baghair delete nahi karunga." }));
  try {
    const ok = await brainCommand(e, "file delete karo");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.plan.valid, true);
  } finally { restore(); }
});

test("audit B brain: structured detail object [object Object] nahi banta", async () => {
  const e = env();
  const restore = mockBrain(JSON.stringify({
    steps: [{ action: "open_app", detail: { name: "Calculator", url: "https://www.youtube.com" } },
            { action: "create_file", detail: { path: "Documents/testing/hello.py", content: "print(1)\n" } }],
    reply: "Yaar Calculator aur file dono ka plan bana liya hai." }));
  try {
    const ok = await brainCommand(e, "calculator kholo aur hello.py banao");
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(!JSON.stringify(ok.body.plan).includes("[object Object]"));
    assert.equal(JSON.parse(ok.body.plan.steps[0].detail).name, "Calculator");
    assert.equal(JSON.parse(ok.body.plan.steps[1].detail).path, "Documents/testing/hello.py");
  } finally { restore(); }
});

test("audit B queue: phone Stop GET /queue mein backend ko milta hai", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const cmd = await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, command: "Chrome kholo" }),
  }), e)).json();
  assert.ok(cmd.expires_at, "queue command ki expiry waqt ke saath milti hai");
  await worker.fetch(req("/queue/update", { method: "POST", headers: owner,
    body: JSON.stringify({ queue_id: cmd.queue_id, status: "running" }) }), e);
  e._db.tables.queue.push({ id: 9991, command: "purana done", source: "remote-phone",
    status: "done", created_at: new Date().toISOString(), task_id: "old", approval: "approved" });
  const stop = await worker.fetch(req("/remote/stop", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, queue_id: cmd.queue_id }),
  }), e);
  assert.equal(stop.status, 200);
  const q = await (await worker.fetch(req("/queue", { headers: owner }), e)).json();
  const row = q.queue.find(r => r.id === cmd.queue_id);
  assert.ok(row, "stopped row GET /queue mein hai, backend _queue_stopped dekh sakta hai");
  assert.equal(row.status, "stopped");
  assert.equal(row.approval, null, "stopped row purani approval dobara nahi deti");
  assert.ok(q.stopped_queue_ids.includes(cmd.queue_id), "stopped_queue_ids field bhi hai");
  assert.ok(!q.queue.some(r => r.id === 9991), "done purani row queue mein nahi aati");
});

test("audit B status: purana natija naye kaam par nahi, task_id shuru mein exact", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  e._db.tables.tasks.push({ id: "task-purana", command: "Chrome kholo", source: "remote-phone",
    status: "done", created_at: new Date(Date.now() - 3600e3).toISOString(),
    finished_at: new Date().toISOString(), approval: null,
    report: JSON.stringify({ reply: "Purana ho gaya tha", steps_done: [], failures: [] }) });
  const cmd = await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: pair.code, command: "Chrome kholo" }),
  }), e)).json();
  let st = await (await worker.fetch(req("/remote/status?queue_id=" + cmd.queue_id,
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(st.task, null, "command-text match se purana task nahi uthaya");
  assert.equal(st.task_id, null);
  const restore = mockBrain(JSON.stringify({
    steps: [{ action: "open_app", detail: "Chrome" }], reply: "Yaar Chrome khol raha hoon." }));
  try {
    const res = await brainCommand(e, "Chrome kholo",
      { source: "remote-phone", queue_id: cmd.queue_id });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const row = e._db.tables.queue.find(r => r.id === cmd.queue_id);
    assert.equal(row.task_id, res.body.task_id, "queue row par task_id shuru mein exact lag gaya");
    st = await (await worker.fetch(req("/remote/status?queue_id=" + cmd.queue_id,
      { headers: { "X-Remote-Code": pair.code } }), e)).json();
    assert.equal(st.task.id, res.body.task_id);
    assert.equal(st.task_id, res.body.task_id);
  } finally { restore(); }
});

test("audit B approval: approve par running, purani approval aglay step par nahi", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const phone = { "Content-Type": "application/json" };
  const cmd = await (await worker.fetch(req("/remote/command", {
    method: "POST", headers: phone,
    body: JSON.stringify({ code: pair.code, command: "do file delete karo" }),
  }), e)).json();
  const awaiting = (q) => worker.fetch(req("/queue/update", { method: "POST", headers: owner,
    body: JSON.stringify({ queue_id: cmd.queue_id, status: "awaiting_approval", approval_question: q }) }), e)
    .then(r => r.json());
  const decide = (approval_id, approved = true) => worker.fetch(req("/remote/approve", {
    method: "POST", headers: phone,
    body: JSON.stringify({ code: pair.code, queue_id: cmd.queue_id, approval_id, approved }) }), e);
  const round1 = await awaiting("delete_file: pehli.txt delete karun?");
  const ok1 = await decide(round1.approval_id);
  assert.equal(ok1.status, 200);
  assert.equal((await ok1.json()).status, "running", "approve jawab mein running");
  let row = e._db.tables.queue.find(r => r.id === cmd.queue_id);
  assert.equal(row.status, "running", "queue awaiting mein phansi nahi rehti");
  assert.equal(row.approval, "approved", "backend _phone_approval ko faisla milta hai");
  let st = await (await worker.fetch(req("/remote/status?queue_id=" + cmd.queue_id,
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(st.needs_approval, false, "sheet har poll par dobara nahi khulti");
  const round2 = await awaiting("delete_file: doosri.txt delete karun?");
  assert.notEqual(round2.approval_id, round1.approval_id);
  row = e._db.tables.queue.find(r => r.id === cmd.queue_id);
  assert.equal(row.approval, null, "naya round purana faisla saaf karta hai");
  assert.equal((await decide(round1.approval_id)).status, 409, "purani approval aglay step par nahi lagti");
  assert.equal((await decide(round2.approval_id)).status, 200);
  st = await (await worker.fetch(req("/remote/status?queue_id=" + cmd.queue_id,
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(st.needs_approval, false);
});

test("audit B queue expiry: ghanton purana offline hukam expire, wajah ke saath", async () => {
  const e = env();
  const pair = await (await worker.fetch(req("/remote/pair", { method: "POST", headers: owner, body: "{}" }), e)).json();
  const sessionId = e._db.tables.sessions[0].id;
  const oldAt = new Date(Date.now() - 3 * 3600e3).toISOString();
  e._db.tables.queue.push({ id: 9101, command: "purana hukam chalao", source: "remote-phone",
    status: "queued", created_at: oldAt, session_id: sessionId, task_id: null,
    approval: null, approval_question: null, approval_id: null });
  e._db.tables.queue.push({ id: 9102, command: "taaza hukam", source: "remote-phone",
    status: "queued", created_at: new Date().toISOString(), session_id: sessionId,
    task_id: null, approval: null, approval_question: null, approval_id: null });
  const q = await (await worker.fetch(req("/queue", { headers: owner }), e)).json();
  const old = q.queue.find(r => r.id === 9101);
  assert.ok(old, "expired row backend ko dikhti hai taake woh na chalaye");
  assert.equal(old.status, "expired");
  assert.match(old.expiry_reason || "", /expire|purana/);
  assert.ok(q.expired_queue_ids.includes(9101));
  assert.equal(q.queue.find(r => r.id === 9102).status, "queued", "taaza hukam zinda hai");
  assert.equal(e._db.tables.queue.find(r => r.id === 9101).status, "expired");
  const claim = await (await worker.fetch(req("/queue/update", { method: "POST", headers: owner,
    body: JSON.stringify({ queue_id: 9101, status: "running" }) }), e)).json();
  assert.equal(claim.claimed, false, "expired hukam claim nahi hota");
  assert.equal(claim.status, "expired");
  const st = await (await worker.fetch(req("/remote/status?queue_id=9101",
    { headers: { "X-Remote-Code": pair.code } }), e)).json();
  assert.equal(st.queue.status, "expired");
  assert.equal(st.expired, true);
  assert.match(st.expiry_reason || "", /expire|purana/);
});

test("audit B mobile nudge: aam task shaklein, noun sawal par nahi, access baat par haan", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const start = script.indexOf("/*NUDGE_START*/");
  const end = script.indexOf("/*NUDGE_END*/");
  assert.ok(start >= 0 && end > start, "nudge pure hissa test ke liye alag hai");
  const pure = new Function(script.slice(start, end) +
    ";return {liveTaskLike, liveShouldNudge, makeToolIdGate};")();
  for (const t of ["screen dikhao", "Gmail check karo", "open Chrome", "delete kar do",
                   "ye kr do", "haan kar do", "PC ki maloomat batao", "volume kam karo",
                   "screenshot lo", "اسکرین دکھاؤ", "کروم کھولو", "یہ حذف کر دو"]) {
    assert.equal(pure.liveTaskLike(t), true, "task pehchana: " + t);
  }
  for (const t of ["VS Code kya hai?", "YouTube kya hai?", "folder kya hota hai?",
                   "salam kya haal hai", "aaj mood kaisa hai", "وی ایس کوڈ کیا ہے؟",
                   "open kya hota hai?", "delete kya hota hai?"]) {
    assert.equal(pure.liveTaskLike(t), false, "noun sawal par nudge nahi: " + t);
  }
  assert.equal(pure.liveShouldNudge("Chrome please", "mere paas system access nahi hai", false), true,
    "agent access nahi bole aur user baat task thi to nudge");
  assert.equal(pure.liveShouldNudge("VS Code kya hai?", "mere paas access nahi hai", false), false);
  assert.equal(pure.liveShouldNudge("salam yaar", "mere paas access nahi hai", false), false);
  assert.equal(pure.liveShouldNudge("screen dikhao", "theek hai yaar", true), false,
    "tool call ho chuka ho to nudge nahi");
  assert.equal(pure.liveShouldNudge("screen dikhao", "theek hai yaar", false), true);
  assert.ok(script.includes("maybeNudgeLiveToolCall(_u,_a)"),
    "agent ki baat bhi nudge ko milti hai");
  // Duplicate fc.id gate: wohi id ek dafa, naya id legit repeat.
  const gate = pure.makeToolIdGate(50);
  let runs = 0;
  const first = gate.run("fc-1", async () => { runs++; return "natija"; });
  const dup = gate.run("fc-1", async () => { runs++; return "doosra"; });
  assert.equal(first.first, true);
  assert.equal(dup.first, false);
  assert.equal(await dup.promise, "natija", "duplicate par pehla natija");
  assert.equal(runs, 1, "duplicate fc.id dobara nahi chalta");
  const legit = gate.run("fc-2", async () => { runs++; return "phir"; });
  assert.equal(legit.first, true);
  assert.equal(await legit.promise, "phir");
});

test("audit B mobile race: call poll aur chat command apna apna job track karte hain", async () => {
  const e = env();
  const html = await (await worker.fetch(req("/remote"), e)).text();
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script), "remote script parse hota hai");
  assert.ok(script.includes("async function poll(silent,targetQueueId)"),
    "poll global queueId par nahi, diye gaye job par chalta hai");
  assert.ok(script.includes("poll(true,myQueueId)"), "call poll apna queue id rakhta hai");
  assert.ok(script.includes("chatQueueId=myQueueId"), "chat apna queue id rakhta hai");
  assert.ok(script.includes("callQueueId=myQueueId"), "call apna queue id rakhta hai");
  assert.ok(!script.includes("if(await poll(true))break"),
    "call loop global poll par nahi atka");
});
