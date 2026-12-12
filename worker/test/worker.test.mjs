// Worker tests with an in-memory fake D1. Run: node --test worker/test/
import test from "node:test";
import assert from "node:assert/strict";
import worker, { RemoteHub } from "../src/index.js";

function fakeDb() {
  const tables = { sessions: [], queue: [], rate: new Map(), quota: new Map(), settings: new Map() };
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
        if (sql.includes("UPDATE queue SET status")) {
          const r = tables.queue.find(x => x.id === args[args.length - 1]);
          if (r) r.status = args[0];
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
