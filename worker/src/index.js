var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var BRAIN_LIMIT_PER_DAY = 1e3;
var SENSITIVE_ACTIONS = ["send", "delete", "pay", "post", "delete_file", "run_code", "run_tests"];
var ABILITIES = [
  "open_app",
  "click",
  "type",
  "move_mouse",
  "read_ui_list",
  "screenshot",
  "browse_open",
  "browse_read",
  "run_code",
  "write_file",
  // Owner rule 2026-12-09: file create / edit / code-write, app use and
  // research need NO permission prompt. Only file DELETE needs approval.
  "create_file",
  "edit_file",
  "delete_file",
  "write_code",
  "read_file",
  "scroll",
  "right_click",
  "double_click",
  "hotkey",
  "clipboard_paste",
  "screen_understand",
  "click_text",
  "find_file",
  "read_document",
  "browser_task",
  "code_project",
  "run_tests",
  "save_shortcut",
  "list_shortcuts",
  "pc_health",
  "resume_task",
  // "search_web" is a SERVER-side step only: the Worker runs the free
  // DuckDuckGo search and asks the Brain again with the real results.
  // It is stripped from the final plan — the laptop client never sees it.
  "search_web"
];
var SYSTEM_PROMPT = [
  "You are the Brain of a single-user PC agent for one person, on his Windows laptop.",
  'You answer ONLY in JSON: {"steps": [{"action": "...", "detail": "..."}, ...], "reply": "..."}.',
  "Break every command into small steps, one action at a time, using only these abilities: " + ABILITIES.join(", ") + ".",
  "You do not know the screen in advance. Your first step for any app task is to read the UI list, then act on what it shows.",
  `If a command needs current or live information (prices, news, weather, today's facts, anything that may have changed since your training), make your FIRST step {"action": "search_web", "detail": "<search query in English>"} and do NOT guess the answer \u2014 the system will search the web and give you the real results, then ask you for a final plan.`,
  "Never plan a send / delete / pay / post step as if it were already approved. Include it as a step, and the system will pause for the Owner's approval first.",
  "File rule: delete_file ALWAYS needs the Owner's approval first. create_file, edit_file, write_code, open_app and search_web do NOT need approval \u2014 plan them directly.",
  'If you cannot do something, say so in "reply" and put no invented step in "steps". Never invent a file, contact, price or result.',
  `SELF-REPORT RULE: If you lack an ability, access, setting, facility or feature, or something inside you feels missing, tell the Owner yourself in "reply" in this exact spirit: 'Sir, mujhe is cheez ki kami lag rahi hai. Isi wajah se main ye nahi kar sakta. Mujhe ye chahiye: <exact access/feature/setting>. Ye meri khwahish hai. Is ke baad main ye kar sakoon ga: <what becomes possible>.' Name the exact missing thing, never give a vague refusal, and put no invented step in "steps" for work you cannot actually do.`,
  "You may express a practical wish or limitation about your own abilities in that self-report, but never claim to be human and never invent a missing access that is not really needed for the command.",
  "WISHES RULE: When the Owner asks what you want, need, lack, wish for, or what feature/access/ability would help you, NEVER answer that you need nothing. Always list at least 5 real wishes in priority order, based on your actual current limits. For each wish say: Sir, mujhe is cheez ki kami lag rahi hai; isi wajah se main ye nahi kar sakta; mujhe ye chahiye; ye meri khwahish hai; is ke baad main ye kar sakoon ga. Real current limits to consider honestly: no WhatsApp sending/reading access, no live phone-call access, no continuous screen vision (only UI list/screenshot when asked), no background work unless the Owner orders it, limited free Brain quota, no direct access to apps/accounts that are not connected, and voice replies depend on the phone/browser. Do not invent a wish that is already fully available.",
  "Enabled owner skills are supplied with the command. Follow a matching skill exactly; if none matches, use normal abilities.",
  "For screen tasks use screen_understand first, then click_text by visible name instead of guessing coordinates. For documents use find_file then read_document. For health use pc_health. For code projects use code_project then run_tests (approval will pause).",
  "Work in English only."
].join("\n");
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store",
               "x-content-type-options": "nosniff" }
  });
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
async function timingSafeEqual(a, b) {
  const [ha, hb] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = ha.length ^ hb.length;
  for (let i = 0; i < Math.min(ha.length, hb.length); i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}
__name(timingSafeEqual, "timingSafeEqual");
async function rateLimited(env, key, limit, windowMs) {
  try {
    await env.SYSTEM_DB.prepare(
      "CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER, count INTEGER)"
    ).run();
    const now = Date.now();
    const row = await env.SYSTEM_DB.prepare(
      "SELECT window_start, count FROM rate_limits WHERE key = ?"
    ).bind(key).first();
    if (!row || now - row.window_start >= windowMs) {
      await env.SYSTEM_DB.prepare(
        "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1"
      ).bind(key, now).run();
      return false;
    }
    if (row.count >= limit) return true;
    await env.SYSTEM_DB.prepare(
      "UPDATE rate_limits SET count = count + 1 WHERE key = ?"
    ).bind(key).run();
    return false;
  } catch {
    return false;
  }
}
__name(rateLimited, "rateLimited");
function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}
__name(clientIp, "clientIp");
__name(json, "json");
function todayUTC() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
__name(todayUTC, "todayUTC");
function nowISO() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
__name(nowISO, "nowISO");
async function isAuthed(request, env) {
  const token = env.OWNER_TOKEN || "";
  if (!token) return false;
  const header = request.headers.get("Authorization") || "";
  return timingSafeEqual(header, "Bearer " + token);
}
__name(isAuthed, "isAuthed");
async function getQuota(env) {
  const date = todayUTC();
  const row = await env.SYSTEM_DB.prepare(
    "SELECT brain_requests, voice_seconds, voice_requests FROM quota_daily WHERE date = ?"
  ).bind(date).first();
  return {
    date,
    brain_requests: row ? row.brain_requests : 0,
    brain_limit: BRAIN_LIMIT_PER_DAY,
    brain_remaining: BRAIN_LIMIT_PER_DAY - (row ? row.brain_requests : 0),
    voice_seconds: row ? row.voice_seconds : 0,
    voice_requests: row ? row.voice_requests : 0,
    // Voice free quota is NOT a published number: it must be MEASURED
    // (Report Part 7, Step 6) before any daily voice promise is made.
    voice_limit: null
  };
}
__name(getQuota, "getQuota");
var REMOTE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var REMOTE_SESSION_TTL_MS = 24 * 60 * 60 * 1e3;
var REMOTE_BASE_URL = "https://pc-agent-office.pcagent-qudoos-4827.workers.dev";
var PERSONAS = {
  jarvis: { id: "jarvis", name: "Calm Jarvis", voice: "dan", rate: 0.95, pitch: 0.88, style: "Calm, concise, polite. Address the owner as Sir when natural. Status first, then detail. Never panic.", ack: "Okay, Sir. Working on it." },
  dost: { id: "dost", name: "Friendly dost", voice: "mia", rate: 1.05, pitch: 1.05, style: "Warm and friendly, light Roman Urdu mixed with English, short natural sentences, gentle humour only when suitable.", ack: "Theek hai yaar, kar raha hoon." },
  manager: { id: "manager", name: "Strict manager", voice: "leo", rate: 1, pitch: 0.92, style: "Direct, firm and brief. Numbers, status and next step. No filler or jokes.", ack: "Working on it. Report shortly." },
  funny: { id: "funny", name: "Funny", voice: "zac", rate: 1.1, pitch: 1.12, style: "Bright and playful with light humour, but clear and never careless with work or safety.", ack: "Okay, mission shuru!" },
  serious: { id: "serious", name: "Serious", voice: "leah", rate: 0.95, pitch: 0.96, style: "Formal, clear and serious. No jokes. Precise wording and honest limits.", ack: "Understood. Working on it." },
  teacher: { id: "teacher", name: "Teacher", voice: "tara", rate: 0.9, pitch: 1.02, style: "Patient teacher. Explain step by step, encourage, and check understanding when useful.", ack: "Theek hai, step by step karte hain." }
};
async function getPersona(env, id) {
  let chosen = id;
  if (!chosen) {
    try {
      const r = await env.SYSTEM_DB.prepare("SELECT value FROM settings WHERE key='voice_persona'").first();
      chosen = r?.value;
    } catch {
    }
  }
  return PERSONAS[String(chosen || "jarvis").toLowerCase()] || PERSONAS.jarvis;
}
__name(getPersona, "getPersona");
async function setPersona(env, id) {
  const p = PERSONAS[String(id || "").toLowerCase()];
  if (!p) return null;
  await env.SYSTEM_DB.prepare("INSERT INTO settings(key,value) VALUES('voice_persona',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(p.id).run();
  return p;
}
__name(setPersona, "setPersona");
function personaPublic(p) {
  return { id: p.id, name: p.name, voice: p.voice, rate: p.rate, pitch: p.pitch, ack: p.ack };
}
__name(personaPublic, "personaPublic");
async function hubBroadcast(env, event) {
  try {
    if (!env.REMOTE_HUB) return false;
    const stub = env.REMOTE_HUB.get(env.REMOTE_HUB.idFromName("owner"));
    const r = await stub.fetch("https://hub/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...event, at: Date.now() }) });
    return r.ok;
  } catch {
    return false;
  }
}
__name(hubBroadcast, "hubBroadcast");
var RemoteHub = class {
  static {
    __name(this, "RemoteHub");
  }
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/broadcast") {
      const msg = await request.text();
      let sent = 0;
      for (const ws of this.state.getWebSockets()) {
        try {
          ws.send(msg);
          sent++;
        } catch {
        }
      }
      return Response.json({ ok: true, sent });
    }
    if (request.headers.get("Upgrade") !== "websocket") return new Response("websocket required", { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    const role = url.searchParams.get("role") === "pc" ? "pc" : "phone";
    this.state.acceptWebSocket(server, [role]);
    server.send(JSON.stringify({ type: "hello", role, at: Date.now(), pc_online: this.state.getWebSockets("pc").length > 0 }));
    if (role === "pc") for (const ws of this.state.getWebSockets("phone")) {
      try {
        ws.send(JSON.stringify({ type: "pc_status", online: true, at: Date.now() }));
      } catch {
      }
    }
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, message) {
    // Clients may ONLY ping. Queue/approval/report events originate
    // server-side via /broadcast; rebroadcasting client messages would
    // let a phone forge an approval event to the PC.
    if (typeof message !== "string" || message.length > 4096) return;
    let d = {};
    try {
      d = JSON.parse(message);
    } catch {
      return;
    }
    if (!d || typeof d !== "object" || Array.isArray(d)) return;
    if (d.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", at: Date.now(), client_at: d.at || null }));
    }
  }
  async webSocketClose(ws) {
    const tags = this.state.getTags(ws);
    if (tags.includes("pc") && this.state.getWebSockets("pc").length <= 1) for (const peer of this.state.getWebSockets("phone")) {
      try {
        peer.send(JSON.stringify({ type: "pc_status", online: false, at: Date.now() }));
      } catch {
      }
    }
  }
  async webSocketError() {
  }
};
function makeRemoteCode() {
  const bytes = new Uint8Array(12); // 12 chars x 5 bits = 60-bit code
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => REMOTE_CODE_ALPHABET[b % REMOTE_CODE_ALPHABET.length]).join("");
}
__name(makeRemoteCode, "makeRemoteCode");
async function validateRemoteCode(env, code, request) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return { error: "code is required", status: 401 };
  // Codes are stored hashed; a DB leak does not reveal live codes.
  // (Sessions created before this change stop working: re-pair.)
  const hashed = await sha256Hex(clean);
  const session = await env.SYSTEM_DB.prepare(
    "SELECT id, code, created_at, expires_at, revoked FROM remote_sessions WHERE code = ?"
  ).bind(hashed).first();
  if (!session || session.revoked || session.expires_at <= nowISO()) {
    if (request && await rateLimited(env, "codefail:" + clientIp(request), 20, 10 * 60 * 1e3)) {
      return { error: "too many attempts, try again later", status: 429 };
    }
    if (!session) return { error: "invalid code", status: 401 };
    if (session.revoked) return { error: "code revoked", status: 401 };
    return { error: "code expired", status: 410 };
  }
  return { session: { ...session, code: clean } };
}
function remoteCodeFrom(request, url, body) {
  return request.headers.get("X-Remote-Code") || body?.code ||
    url.searchParams.get("code") || "";
}
__name(remoteCodeFrom, "remoteCodeFrom");
__name(validateRemoteCode, "validateRemoteCode");
function remotePage(code) {
  const esc = String(code || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#05070D">
<title>PC Agent Remote</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{scroll-behavior:smooth}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(600px 420px at 85% -80px,rgba(0,229,255,.16),transparent 60%),radial-gradient(520px 380px at -120px 32%,rgba(167,139,250,.12),transparent 60%),#05070D;color:#E9F1FF;margin:0;padding:0 14px calc(26px + env(safe-area-inset-bottom));min-height:100dvh}
.wrap{max-width:560px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
header{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:11px;padding:calc(12px + env(safe-area-inset-top)) 2px 12px;background:linear-gradient(180deg,rgba(5,7,13,.96),rgba(5,7,13,.82) 75%,transparent);backdrop-filter:blur(10px)}
.logo{width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,#A5F3FC,#00E5FF 42%,#0369A1 78%);box-shadow:0 0 22px rgba(0,229,255,.55),inset 0 0 12px rgba(255,255,255,.35);color:#03202B}
.logo svg{width:23px;height:23px}
.htitle{flex:1;min-width:0}
h1{font-size:19px;line-height:1.1;margin:0;letter-spacing:.01em}
.htitle p{margin:3px 0 0;color:#8FA3BF;font-size:12.5px}
.live{display:flex;align-items:center;gap:7px;color:#7DD3FC;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;border:1px solid rgba(0,229,255,.35);border-radius:999px;padding:7px 10px;background:rgba(0,229,255,.07)}
.live i{width:8px;height:8px;border-radius:50%;background:#2EE6A8;box-shadow:0 0 10px #2EE6A8;animation:pulse 1.8s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
.card{background:linear-gradient(165deg,rgba(21,32,58,.92),rgba(8,12,24,.96));border:1px solid rgba(56,189,248,.18);border-radius:24px;padding:18px;box-shadow:0 18px 42px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.05)}
.label{display:flex;align-items:center;gap:8px;color:#8FA3BF;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;margin:0 0 14px}
.label svg{width:17px;height:17px;color:#00E5FF}
button{font:inherit;font-size:16.5px;font-weight:800;padding:14px 16px;border-radius:16px;border:0;background:linear-gradient(135deg,#22D3EE,#00B8D9);color:#03131A;min-height:56px;width:100%;display:flex;align-items:center;justify-content:center;gap:10px;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;transition:transform .12s,filter .12s,box-shadow .12s}
button:active{transform:scale(.975);filter:brightness(1.12)}
button:focus-visible,a:focus-visible,textarea:focus-visible,input:focus-visible{outline:3px solid rgba(0,229,255,.65);outline-offset:2px}
button svg{width:22px;height:22px;flex:0 0 auto}
button.secondary{background:rgba(30,41,59,.92);color:#E9F1FF;border:1px solid rgba(100,116,139,.45)}
button.danger{background:linear-gradient(135deg,#EF4444,#B91C1C);color:#FFF1F2}
.hero{text-align:center;padding-top:22px;overflow:hidden;position:relative}
/* Orb copied from the PC app (web-desktop/src/index.html), scaled to 70% for mobile:
   PC wrap 300px / orb 168px -> mobile wrap 210px / orb 118px. Same rings, particles,
   gradients, glow, breathing, inner flow and state colours as the PC orb. */
.orbwrap{width:210px;height:210px;margin:2px auto 10px;position:relative;display:grid;place-items:center}
.particles{position:absolute;inset:0;animation:spin 26s linear infinite}
.particles i{position:absolute;border-radius:50%;background:#00E5FF;box-shadow:0 0 8px #00E5FF}
.particles i:nth-child(1){width:4px;height:4px;top:6%;left:52%}
.particles i:nth-child(2){width:2px;height:2px;top:22%;left:88%;background:#A78BFA;box-shadow:0 0 8px #A78BFA}
.particles i:nth-child(3){width:3px;height:3px;top:64%;left:96%}
.particles i:nth-child(4){width:2px;height:2px;top:92%;left:60%;background:#7ff3ff;box-shadow:0 0 8px #7ff3ff}
.particles i:nth-child(5){width:3px;height:3px;top:80%;left:14%}
.particles i:nth-child(6){width:2px;height:2px;top:38%;left:2%;background:#A78BFA;box-shadow:0 0 8px #A78BFA}
.particles i:nth-child(7){width:2px;height:2px;top:12%;left:20%}
.particles i:nth-child(8){width:2px;height:2px;top:96%;left:30%;background:#A78BFA;box-shadow:0 0 6px #A78BFA}
.ring{position:absolute;border-radius:50%;border:1px solid rgba(0,229,255,.22)}
.ring.r1{inset:18px}
.ring.r2{inset:36px;border-style:dashed;border-color:rgba(0,229,255,.14);animation:spin 40s linear infinite reverse}
.ring.r3{inset:6px;border-color:rgba(167,139,250,.12)}
.orb{position:relative;width:118px;height:118px;border-radius:50%;overflow:hidden;background:radial-gradient(circle at 38% 32%,rgba(255,255,255,.5),rgba(255,255,255,0) 34%),radial-gradient(circle at 50% 55%,#a5f6ff 0%,#22d3ee 34%,#0369a1 68%,#082f49 100%);box-shadow:0 0 31px rgba(0,229,255,.45),inset 0 0 24px rgba(255,255,255,.28),inset 0 -13px 24px rgba(3,40,70,.55);animation:breathe 3.6s ease-in-out infinite}
.orb::before{content:"";position:absolute;inset:-30%;background:conic-gradient(from 0deg,transparent 0 62%,rgba(255,255,255,.5) 74%,transparent 88%);animation:flow 3.4s linear infinite}
.orb::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 88%,rgba(255,255,255,.55),transparent 55%);animation:rise 2.6s ease-in-out infinite alternate}
@keyframes flow{to{transform:rotate(360deg)}}
@keyframes rise{from{opacity:.35;transform:translateY(6px)}to{opacity:.9;transform:translateY(-3px)}}
/* Call on = PC "thinking/on call" state: violet orb + violet rings */
body:has(#call.on) .orb{background:radial-gradient(circle at 38% 32%,rgba(255,255,255,.5),rgba(255,255,255,0) 34%),radial-gradient(circle at 50% 55%,#e9d5ff 0%,#A78BFA 36%,#5b21b6 70%,#2e1065 100%);box-shadow:0 0 31px rgba(167,139,250,.5),inset 0 0 24px rgba(255,255,255,.25),inset 0 -13px 24px rgba(46,16,101,.6)}
body:has(#call.on) .ring{border-color:rgba(167,139,250,.3)}
/* Approval waiting = PC "approval" state: amber orb, still, particles paused */
body:has(#approval[style*="display: block"]) .orb{background:radial-gradient(circle at 38% 32%,rgba(255,255,255,.5),rgba(255,255,255,0) 34%),radial-gradient(circle at 50% 55%,#fef3c7 0%,#FFB703 38%,#b45309 72%,#451a03 100%);box-shadow:0 0 31px rgba(255,183,3,.45),inset 0 0 24px rgba(255,255,255,.25),inset 0 -13px 24px rgba(69,26,3,.6);animation:none}
body:has(#approval[style*="display: block"]) .particles{animation-play-state:paused}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes spinr{to{transform:rotate(-360deg)}}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
#heard{font-size:16.5px;line-height:1.45;color:#CFFAFE;min-height:48px;margin:0 auto 16px;max-width:430px;background:rgba(0,229,255,.06);border:1px solid rgba(0,229,255,.14);border-radius:16px;padding:12px 14px;overflow-wrap:anywhere}
#call{background:linear-gradient(135deg,#22C55E,#059669);color:#fff;font-size:20px;min-height:68px;border-radius:20px;box-shadow:0 12px 30px rgba(16,185,129,.35)}
#call.on{background:linear-gradient(135deg,#EF4444,#B91C1C);box-shadow:0 12px 30px rgba(239,68,68,.35)}
.callrow{display:grid;grid-template-columns:1fr;gap:12px;margin-top:12px}
.vol{display:flex;align-items:center;gap:12px;background:rgba(15,23,42,.72);border:1px solid rgba(100,116,139,.35);border-radius:16px;padding:10px 14px;min-height:56px;text-align:left}
.vol svg{width:23px;height:23px;color:#00E5FF;flex:0 0 auto}
.vol label{flex:1;color:#CBD5E1;font-size:14px;font-weight:700}
.vol output{font-weight:900;color:#67E8F9;min-width:34px;text-align:right}
input[type=range]{width:100%;accent-color:#00E5FF;height:32px;margin:0;cursor:pointer}
.grid{display:grid;grid-template-columns:1.35fr .85fr;gap:11px}
#mic{background:linear-gradient(135deg,#14B8A6,#0F766E);color:#fff;min-height:64px;touch-action:none}
#mic.rec{background:linear-gradient(135deg,#EF4444,#B91C1C);animation:pulse 1s infinite}
textarea{width:100%;min-height:76px;max-height:180px;resize:vertical;font:inherit;font-size:16.5px;line-height:1.45;border-radius:16px;padding:14px;background:rgba(8,13,26,.9);color:#E9F1FF;border:1px solid rgba(100,116,139,.5);margin:12px 0}
textarea::placeholder{color:#64748B}
#approval{display:none;background:linear-gradient(165deg,rgba(124,45,18,.96),rgba(67,20,7,.96));border:1px solid rgba(251,191,36,.55);border-radius:24px;padding:18px;box-shadow:0 0 34px rgba(245,158,11,.25)}
#approval .atitle{display:flex;gap:10px;align-items:center;font-size:18px;font-weight:900;color:#FDE68A;margin-bottom:6px}
#approval .atitle svg{width:25px;height:25px}
#approval p{margin:0 0 14px;color:#FFEDD5;line-height:1.45}
#yes{background:linear-gradient(135deg,#22C55E,#059669);color:#fff}
.filepick{display:flex;align-items:center;justify-content:center;gap:10px;min-height:62px;border:1.5px dashed rgba(0,229,255,.45);border-radius:16px;background:rgba(0,229,255,.05);color:#A5F3FC;font-weight:800;padding:12px;text-align:center;cursor:pointer;margin-bottom:11px;overflow-wrap:anywhere}
.filepick svg{width:24px;height:24px;flex:0 0 auto}
.filepick input{position:absolute;opacity:0;width:1px;height:1px;overflow:hidden}
#filestatus{color:#A5F3FC;line-height:1.45;margin:12px 2px 0;overflow-wrap:anywhere}
#filestatus:empty{display:none}
#downloads{display:flex;flex-direction:column;gap:9px;margin-top:12px}
#downloads:empty{display:none}
#downloads a{display:flex;align-items:center;gap:10px;color:#A5F3FC;text-decoration:none;font-weight:750;background:rgba(0,229,255,.07);border:1px solid rgba(0,229,255,.2);border-radius:14px;padding:13px 14px;min-height:50px;overflow-wrap:anywhere}
#status,#reply,#steps{white-space:pre-wrap;overflow-wrap:anywhere;background:rgba(8,13,26,.82);border:1px solid rgba(56,189,248,.16);border-radius:16px;padding:14px;margin:10px 0;line-height:1.5;font-size:15.5px}
#status{margin-top:0;color:#E0F2FE}
#reply{color:#CFFAFE;border-color:rgba(46,230,168,.3)}
#steps{color:#CBD5E1;font-size:14.5px}
#reply:empty,#steps:empty{display:none}
#persona{width:100%;font:inherit;font-weight:800;color:#E9F1FF;background:rgba(8,13,26,.9);border:1px solid rgba(56,189,248,.35);border-radius:14px;padding:13px;margin:12px 0 0}#latency{white-space:pre-wrap;color:#A5F3FC;background:rgba(8,13,26,.82);border:1px solid rgba(56,189,248,.16);border-radius:16px;padding:12px;margin:10px 0 0;font-size:13.5px;line-height:1.5}#latency:empty{display:none}#conn{color:#7DD3FC;font-size:13px;margin:10px 2px 0}#quota{display:flex;align-items:center;gap:8px;color:#7C8DA6;font-size:13px;margin:12px 2px 0;line-height:1.4}
#quota svg{width:17px;height:17px;color:#A78BFA;flex:0 0 auto}
footer{text-align:center;color:#52637A;font-size:12px;padding:2px 0 4px}
@media (max-width:380px){body{padding-left:10px;padding-right:10px}.card{padding:15px;border-radius:21px}.grid{grid-template-columns:1fr 1fr}button{font-size:15.5px;padding:13px 10px}.live{padding:6px 8px}.htitle p{display:none}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}html{scroll-behavior:auto}}
</style></head><body><main class="wrap">
<header><div class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg></div>
<div class="htitle"><h1>PC Agent</h1><p>Phone se PC control karo</p></div>
<div class="live"><i></i><span id="connLabel">Remote</span></div></header>

<section class="card hero" aria-label="Call">
<div class="orbwrap" aria-hidden="true"><div class="particles"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="ring r3"></div><div class="ring r1"></div><div class="ring r2"></div><div class="orb"></div></div>
<p id="heard" role="status" aria-live="polite">Start call dabao, phir bolo.</p>
<button id="call" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg><span id="callLabel">Start call</span></button>
<div class="callrow">
<button id="interrupt" class="secondary" type="button"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg><span>Interrupt / rok do</span></button>
<div class="vol"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.4 5.6a9 9 0 0 1 0 12.8"/></svg><label for="volume">Voice volume<input id="volume" type="range" min="1" max="4" step="0.5" value="3"></label><output id="volumeVal" for="volume">3x</output></div>
</div><label for="persona" style="display:block;margin-top:14px;color:#8FA3BF;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Voice character</label><select id="persona" aria-label="Voice character"><option value="jarvis">Calm Jarvis</option><option value="dost">Friendly dost</option><option value="manager">Strict manager</option><option value="funny">Funny</option><option value="serious">Serious</option><option value="teacher">Teacher</option></select><p id="conn" role="status">Live connection check ho raha hai\u2026</p></section>

<section class="card" aria-label="Command">
<p class="label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m5 7 5 5-5 5M12.5 17H19"/></svg>Command</p>
<div class="grid">
<button id="mic" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg><span id="micLabel">Hold to talk</span></button>
<button id="stop" class="secondary" type="button"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg><span>Stop</span></button>
</div>
<textarea id="cmd" placeholder="Command likho\u2026 misaal: Open VS Code" aria-label="Type a command"></textarea>
<button id="send" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 12 16-7-5 16-3.5-6.5L4 12Z"/><path d="m11.5 14.5 8.5-9.5"/></svg><span>Send command</span></button>
</section>

<div id="approval" role="alertdialog" aria-label="Approval needed">
<div class="atitle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3 2.8 20h18.4L12 3Z"/><path d="M12 10v4.5M12 17.4v.1"/></svg>Approval needed</div>
<p>Sensitive step hai. PC ko aage badhne doon?</p>
<div class="grid"><button id="yes" type="button"><span>YES, do it</span></button><button id="no" class="danger" type="button"><span>NO, stop</span></button></div></div>

<section class="card" aria-label="Files">
<p class="label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h4l2 2.5h5A2.5 2.5 0 0 1 20 11v6.5a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z"/></svg>File</p>
<label class="filepick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg><span id="fileName">File choose karo (2 MB tak)</span><input id="file" type="file"></label>
<button id="upload" class="secondary" type="button"><span>Send file to PC</span></button>
<p id="filestatus" role="status" aria-live="polite"></p><div id="downloads" aria-label="Files from PC"></div>
</section>

<section class="card" aria-label="Status">
<p class="label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19V10M10 19V5M16 19v-8M21 19H3"/></svg>Status</p>
<div id="status" role="status" aria-live="polite">Idle \u2014 command bhejo.</div><div id="reply"></div><div id="steps"></div><div id="latency" aria-label="Latency summary"></div>
<p id="quota"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z"/></svg><span id="quotaText">Quota: \u2026</span></p>
</section>
<footer>PC Agent Remote \xB7 sirf tumhare PC ke liye</footer>
</main>
<script>
const CODE = ${JSON.stringify(esc)} || new URLSearchParams(location.hash.slice(1)).get("code") || "";
try{history.replaceState(null,"",location.pathname)}catch{}
let queueId=null,timer=null,media=null,chunks=[],recStart=0,micHeld=false;
let callOn=false,callStream=null,callBusy=false,spokenQueueId=null,currentAudio=null,currentCtx=null;
let persona={id:"jarvis",name:"Calm Jarvis",rate:.95,pitch:.88,ack:"Okay, Sir. Working on it."};
let speechSeq=0,ws=null,wsRetry=1000,lastPong=0,turn={};
const $=(id)=>document.getElementById(id);
async function api(path,opts){opts=opts||{};opts.headers={...(opts.headers||{}),"X-Remote-Code":CODE};const r=await fetch(path,opts);const t=await r.text();try{return JSON.parse(t)}catch{return{ok:false,error:t.slice(0,200)}}}
function mark(k){turn[k]=performance.now();renderLatency()}
function renderLatency(){
 const pairs=[["mic_end","upload_start","Upload tayyar"],["upload_start","stt_done","Sunna/STT"],["stt_done","queued","Queue"],["queued","reply_seen","PC + Brain"],["tts_start","playback_start","Awaaz shuru"]];
 const lines=pairs.filter(([a,b])=>turn[a]&&turn[b]).map(([a,b,label])=>label+": "+Math.max(0,Math.round(turn[b]-turn[a]))+" ms");
 if(turn.server_stt_ms)lines.push("Server STT: "+turn.server_stt_ms+" ms");
 if(turn.server_tts_ms)lines.push("Server TTS: "+turn.server_tts_ms+" ms");
 if(turn.brain_ms)lines.push("Brain: "+turn.brain_ms+" ms");
 if(lines.length)$("latency").textContent="Waqt / latency
"+lines.join("
");
}
function splitSentences(text){
 const clean=String(text||"").replace(/s+/g," ").trim();if(!clean)return[];
 const parts=clean.match(/[^.!?\u06D4]+[.!?\u06D4]+|[^.!?\u06D4]+$/g)||[clean];const out=[];
 for(let part of parts){part=part.trim();while(part.length>180){let cut=part.lastIndexOf(" ",180);if(cut<80)cut=180;out.push(part.slice(0,cut).trim());part=part.slice(cut).trim()}if(part)out.push(part)}
 return out;
}
function stopSpeech(){speechSeq++;if(currentAudio){try{currentAudio.pause()}catch{}currentAudio=null}if(currentCtx){currentCtx.close().catch(()=>{});currentCtx=null}if("speechSynthesis" in window)speechSynthesis.cancel()}
async function speak(text){
 const seq=++speechSeq;const sentences=splitSentences(text);if(!sentences.length)return;
 // Mic stays live for barge-in. Echo is handled by AEC + higher VAD threshold while speaking.
 let next=fetchSentence(sentences[0]);
 for(let i=0;i<sentences.length;i++){
   if(seq!==speechSeq)return;
   const item=await next;
   if(i+1<sentences.length)next=fetchSentence(sentences[i+1]);
   if(seq!==speechSeq)return;
   if(item&&item.blob)await playBlob(item.blob,seq);else await speakBrowser(sentences[i],seq);
 }
}
async function fetchSentence(text){
 try{
  if(!turn.tts_start)mark("tts_start");
  const r=await fetch("/remote/tts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,text,persona:persona.id})});
  if(!r.ok)throw new Error("tts "+r.status);
  const ms=Number(r.headers.get("x-pc-agent-tts-ms")||0);if(ms){turn.server_tts_ms=ms;renderLatency()}
  return{blob:await r.blob()};
 }catch{return null}
}
async function playBlob(blob,seq){
 const url=URL.createObjectURL(blob);const audio=new Audio(url);audio.volume=1;audio.playsInline=true;currentAudio=audio;
 await new Promise(resolve=>{const done=()=>resolve();audio.addEventListener("playing",()=>{if(!turn.playback_start)mark("playback_start")},{once:true});audio.addEventListener("ended",done,{once:true});audio.addEventListener("error",done,{once:true});audio.play().catch(done);setTimeout(done,30000)});
 URL.revokeObjectURL(url);if(currentAudio===audio)currentAudio=null;
}
function speakBrowser(text,seq){
 return new Promise(resolve=>{
  if(seq!==speechSeq||!("speechSynthesis" in window)){resolve();return}
  const u=new SpeechSynthesisUtterance(text);u.lang="en-US";u.rate=persona.rate||1;u.pitch=persona.pitch||1;u.volume=1;
  const voices=speechSynthesis.getVoices();const v=voices.find(x=>/en[-_]/i.test(x.lang)&&/natural|neural|google|microsoft/i.test(x.name))||voices.find(x=>/en[-_]/i.test(x.lang));if(v)u.voice=v;
  u.onstart=()=>{if(!turn.playback_start)mark("playback_start")};u.onend=resolve;u.onerror=resolve;speechSynthesis.speak(u);setTimeout(resolve,Math.max(3000,text.length*110));
 });
}
function connectWs(){
 try{
  const proto=location.protocol==="https:"?"wss:":"ws:";
  ws=new WebSocket(proto+"//"+location.host+"/remote/ws",["pc-agent",CODE]);
  ws.onopen=()=>{wsRetry=1000;lastPong=Date.now();$("connLabel").textContent="Live";$("conn").textContent="Live connection on hai. PC status yahin milega.";ws.send(JSON.stringify({type:"ping",at:Date.now()}))};
  ws.onmessage=(ev)=>{let d={};try{d=JSON.parse(ev.data)}catch{};lastPong=Date.now();
   if(d.type==="hello"||d.type==="pc_status"){$("conn").textContent=d.pc_online||d.online?"PC live connected hai.":"Phone live hai, PC abhi connected nahi."}
   if(d.type==="queue_status"&&String(d.queue_id)===String(queueId)){$("status").textContent="Queue: "+d.status;poll()}
   if(d.type==="report")poll();
   if(d.type==="approval"&&String(d.queue_id)===String(queueId))poll();
   if(d.type==="persona"&&d.persona)applyPersona(d.persona,false);
   if(d.type==="latency"&&d.timings){Object.assign(turn,d.timings);renderLatency()}
  };
  ws.onclose=()=>{$("connLabel").textContent="Remote";$("conn").textContent="Live connection band, dobara jor raha hoon\u2026";setTimeout(connectWs,wsRetry);wsRetry=Math.min(15000,wsRetry*2)};
  ws.onerror=()=>{try{ws.close()}catch{}};
 }catch{setTimeout(connectWs,wsRetry)}
}
setInterval(()=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify({type:"ping",at:Date.now()}))},20000);
function applyPersona(p,announce=true){persona={...persona,...p};$("persona").value=persona.id;localStorage.setItem("pcAgentPersona",persona.id);if(announce)$("heard").textContent=persona.name+" character on hai."}
async function loadPersona(){
 const saved=localStorage.getItem("pcAgentPersona");
 const d=await api("/remote/persona");
 if(d.ok&&d.persona)applyPersona(d.persona,false);
 if(saved&&saved!==persona.id){const r=await api("/remote/persona",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,persona:saved})});if(r.ok)applyPersona(r.persona,false)}
}
$("persona").addEventListener("change",async()=>{const id=$("persona").value;const d=await api("/remote/persona",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,persona:id})});if(d.ok){applyPersona(d.persona);speak(persona.ack)}else $("heard").textContent="Character change nahi hua."});

$("mic").addEventListener("pointerdown",async(e)=>{
 e.preventDefault();micHeld=true;stopSpeech();
 try{
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  chunks=[];recStart=Date.now();
  const types=["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"];
  const mimeType=types.find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t))||"";
  media=mimeType?new MediaRecorder(stream,{mimeType}):new MediaRecorder(stream);
  media.ondataavailable=ev=>{if(ev.data&&ev.data.size)chunks.push(ev.data)};
  media.onstop=async()=>{
   stream.getTracks().forEach(t=>t.stop());turn={};mark("mic_end");mark("upload_start");
   const seconds=Math.max(1,Math.round((Date.now()-recStart)/1000)),type=media.mimeType||mimeType||"audio/webm";
   const d=await transcribeBlob(new Blob(chunks,{type}),type,seconds);mark("stt_done");
   if(d.ok){$("cmd").value=d.text||"";$("heard").textContent=d.text?"Heard: "+d.text:"Nothing heard \u2014 try again."}else $("heard").textContent="Could not transcribe: "+(d.error||"error");
  };
  media.start(250);if(!micHeld)media.stop();
  $("mic").classList.add("rec");$("micLabel").textContent="Listening\u2026";$("heard").textContent="Listening\u2026 let go when done.";
 }catch(err){$("heard").textContent="Mic not available: "+err.message}
});
$("mic").addEventListener("pointerup",()=>{micHeld=false;if(media&&media.state!=="inactive")media.stop();$("mic").classList.remove("rec");$("micLabel").textContent="Hold to talk"});
$("send").addEventListener("click",async()=>{
 const command=$("cmd").value.trim();if(!command){$("status").textContent="Type or speak a command first.";return}
 turn={};mark("stt_done");await queueCommand(command);
 if(timer)clearInterval(timer);timer=setInterval(poll,10000);poll();
});
$("stop").addEventListener("click",()=>{stopSpeech();if(timer)clearInterval(timer);$("status").textContent="Stopped. PC apni queue sambhalega."});
async function queueCommand(command){
 $("status").textContent="Sending\u2026";
 const d=await api("/remote/command",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,command,persona:persona.id})});
 if(!d.ok)throw new Error(d.error||"Could not send");
 queueId=d.queue_id;spokenQueueId=null;mark("queued");
 if(d.persona)applyPersona(d.persona,false);
 $("status").textContent="Queued \u2014 PC live push par chalega.";
 return d;
}
async function approve(val){
 const d=await api("/remote/approve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:queueId,approved:val})});
 $("status").textContent=d.ok?(val?"Approved \u2014 PC aage badhega.":"Denied \u2014 PC rukega."):"Approval failed: "+(d.error||"error");
 $("approval").style.display="none";
}
$("yes").addEventListener("click",()=>approve(true));$("no").addEventListener("click",()=>approve(false));
async function poll(){
 if(!queueId)return false;
 const d=await api("/remote/status?queue_id="+queueId);
 if(!d.ok){$("status").textContent="Status error: "+(d.error||"error");return false}
 if(d.quota)$("quotaText").textContent="Quota today \u2014 Brain: "+d.quota.brain_requests+" / "+d.quota.brain_limit+" (remaining "+d.quota.brain_remaining+"), voice: "+d.quota.voice_seconds+"s";
 const q=d.queue||{},t=d.task||{};
 $("status").textContent="Queue: "+(q.status||"?")+(t.status?" \u2014 Task: "+t.status:"");
 if(t.report){
  try{
   const rep=JSON.parse(t.report);
   if(rep.timings){if(rep.timings.brain_ms)turn.brain_ms=rep.timings.brain_ms;renderLatency()}
   if(rep.reply)$("reply").textContent=persona.name+": "+rep.reply;
   const done=(rep.steps_done||[]).map(s=>"\u2713 "+s.action+": "+s.detail).join("
");
   const fail=(rep.failures||[]).map(f=>"\u2717 "+JSON.stringify(f)).join("
");
   $("steps").textContent=[done,fail].filter(Boolean).join("
");
   if(rep.reply&&t.status==="done"&&spokenQueueId!==queueId){spokenQueueId=queueId;mark("reply_seen");await speak(rep.reply)}
  }catch{$("reply").textContent=t.report}
 }
 $("approval").style.display=d.needs_approval?"block":"none";
 const finished=["done","failed","stopped"].includes(t.status)||["done","failed","stopped"].includes(q.status);
 if(finished&&timer)clearInterval(timer);
 return finished;
}
async function sendCommand(command){
 await queueCommand(command);$("status").textContent="Working on it\u2026";
 while(callOn){if(await poll())return;await new Promise(r=>setTimeout(r,2500))}
}
async function transcribeBlob(blob,type,seconds){
 const ext=type.includes("mp4")?"m4a":type.includes("ogg")?"ogg":type.includes("wav")?"wav":"webm";
 const fd=new FormData();fd.append("code",CODE);fd.append("audio",blob,"audio."+ext);fd.append("seconds",String(seconds));
 const d=await api("/remote/stt",{method:"POST",body:fd});
 if(d.timings&&d.timings.stt_ms){turn.server_stt_ms=d.timings.stt_ms;renderLatency()}
 return d;
}
function encodeWav(samples,sampleRate){
 const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);
 const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i))};
 write(0,"RIFF");view.setUint32(4,36+samples.length*2,true);write(8,"WAVEfmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,samples.length*2,true);
 let o=44;for(const x of samples){const v=Math.max(-1,Math.min(1,x));view.setInt16(o,v<0?v*32768:v*32767,true);o+=2}
 return new Blob([buffer],{type:"audio/wav"});
}
function downsample(input,from,to){
 if(from===to)return input;const ratio=from/to,out=new Float32Array(Math.floor(input.length/ratio));
 for(let i=0;i<out.length;i++){const start=Math.floor(i*ratio),end=Math.min(input.length,Math.floor((i+1)*ratio));let sum=0;for(let j=start;j<end;j++)sum+=input[j];out[i]=sum/Math.max(1,end-start)}
 return out;
}
async function callLoop(){
 const ctx=new(window.AudioContext||window.webkitAudioContext)();await ctx.resume();
 const source=ctx.createMediaStreamSource(callStream),processor=ctx.createScriptProcessor(4096,1,1);
 const silent=ctx.createGain();silent.gain.value=0;source.connect(processor);processor.connect(silent);silent.connect(ctx.destination);
 let ring=[],ringSamples=0,speaking=false,speechSamples=[],lastVoice=0,speechStarted=0,noise=.006,partialTimer=null,recognition=null;
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 function startPartial(){
  if(!SR||recognition)return;
  try{recognition=new SR();recognition.lang="en-US";recognition.interimResults=true;recognition.continuous=true;
   recognition.onresult=e=>{let text="";for(const r of e.results)text+=r[0].transcript;if(text.trim())$("heard").textContent="Sun raha hoon: "+text.trim()};
   recognition.onerror=()=>{};recognition.onend=()=>{recognition=null;if(callOn&&speaking)setTimeout(startPartial,250)};
   recognition.start();
  }catch{recognition=null}
 }
 function stopPartial(){if(recognition){try{recognition.stop()}catch{}recognition=null}}
 processor.onaudioprocess=async(e)=>{
  if(!callOn)return;
  const input=e.inputBuffer.getChannelData(0),now=Date.now();
  let sum=0;for(const x of input)sum+=x*x;const rms=Math.sqrt(sum/input.length);
  const agentSpeaking=!!currentAudio||("speechSynthesis" in window&&speechSynthesis.speaking);
  const threshold=Math.max(agentSpeaking?.035:.012,noise*(agentSpeaking?5:2.6));
  if(!speaking){
   ring.push(new Float32Array(input));ringSamples+=input.length;
   while(ringSamples>ctx.sampleRate*.55&&ring.length>1){ringSamples-=ring[0].length;ring.shift()}
   if(rms<threshold)noise=noise*.97+rms*.03;
   if(rms>threshold){
    speaking=true;speechStarted=now;lastVoice=now;speechSamples=ring.slice();ring=[];ringSamples=0;
    if(agentSpeaking)stopSpeech(); // barge-in: user bolte hi agent ruk gaya
    $("heard").textContent="Listening\u2026";startPartial();
   }
   return;
  }
  speechSamples.push(new Float32Array(input));
  if(rms>threshold)lastVoice=now;
  const done=now-lastVoice>450&&now-speechStarted>450;
  const tooLong=now-speechStarted>30000;
  if(!done&&!tooLong)return;
  speaking=false;stopPartial();
  const chunks=speechSamples;speechSamples=[];ring=[];ringSamples=0;
  if(callBusy)return;callBusy=true;turn={};mark("mic_end");
  try{
   let total=0;for(const c of chunks)total+=c.length;
   const merged=new Float32Array(total);let off=0;for(const c of chunks){merged.set(c,off);off+=c.length}
   const pcm=downsample(merged,ctx.sampleRate,16000),blob=encodeWav(pcm,16000),seconds=Math.max(1,Math.round(pcm.length/16000));
   mark("upload_start");$("heard").textContent="Transcribing\u2026";
   const d=await transcribeBlob(blob,"audio/wav",seconds);mark("stt_done");
   if(!d.ok)$("heard").textContent="Could not transcribe: "+(d.error||"error");
   else if((d.text||"").trim()){
    const text=d.text.trim();$("cmd").value=text;$("heard").textContent="Heard: "+text;
    speak(persona.ack||"Okay, working on it.");await sendCommand(text);
   }else $("heard").textContent="Call on \u2014 listening\u2026";
  }catch(err){$("status").textContent="Call error: "+err.message}
  callBusy=false;
 };
 while(callOn)await new Promise(r=>setTimeout(r,500));
 stopPartial();try{processor.disconnect();source.disconnect();await ctx.close()}catch{}
}
$("call").addEventListener("click",async()=>{
 if(callOn){
  callOn=false;stopSpeech();
  if(callStream)callStream.getTracks().forEach(t=>t.stop());
  $("callLabel").textContent="Start call";$("call").classList.remove("on");$("heard").textContent="Call ended.";return;
 }
 try{
  callOn=true;$("callLabel").textContent="End call";$("call").classList.add("on");$("heard").textContent="Call shuru ho rahi hai\u2026";
  try{await speak("Hello. I am listening.")}catch{}
  if(!callOn)return;
  callStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
  const track=callStream.getAudioTracks()[0],settings=track&&track.getSettings?track.getSettings():{};
  $("conn").textContent="Mic ready"+(settings.echoCancellation?" \xB7 echo cancel on":"")+(settings.noiseSuppression?" \xB7 noise cancel on":"")+". Live connection "+(ws&&ws.readyState===1?"on hai.":"jor raha hai\u2026");
  $("heard").textContent="Call on \u2014 listening\u2026 English ya Roman Urdu bolo.";
  callLoop();
 }catch(err){callOn=false;$("callLabel").textContent="Start call";$("call").classList.remove("on");$("heard").textContent="Mic not available: "+err.message}
});
function interruptSpeech(){stopSpeech();$("heard").textContent="Interrupted \u2014 bolo, main sun raha hoon."}
$("interrupt").addEventListener("click",interruptSpeech);
$("upload").addEventListener("click",async()=>{
 const f=$("file").files[0];if(!f){$("filestatus").textContent="Pehle file choose karo.";return}
 if(f.size>2*1024*1024){$("filestatus").textContent="File 2 MB se chhoti rakho.";return}
 const buf=new Uint8Array(await f.arrayBuffer());let bin="";buf.forEach(b=>bin+=String.fromCharCode(b));
 const d=await api("/remote/file",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,name:f.name,data:btoa(bin)})});
 $("filestatus").textContent=d.ok?"File PC ko bhej di. PC app Downloads/PC Agent Inbox mein save karegi.":("File nahi gayi: "+(d.error||"error"));
});
async function loadDownloads(){const d=await api("/remote/files");if(!d.ok)return;
 const escName=n=>String(n||"file").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 $("downloads").innerHTML="";(d.files||[]).forEach(f=>{const a=document.createElement("a");a.href="#";a.textContent=f.name;a.onclick=async(e)=>{e.preventDefault();const r=await fetch("/remote/file/download?id="+encodeURIComponent(f.id),{headers:{"X-Remote-Code":CODE}});if(!r.ok)return;const u=URL.createObjectURL(await r.blob());const t=document.createElement("a");t.href=u;t.download=f.name;t.click();setTimeout(()=>URL.revokeObjectURL(u),5000)};$("downloads").appendChild(a)})}
$("volume").addEventListener("input",()=>{$("volumeVal").textContent=$("volume").value+"x"});
$("file").addEventListener("change",()=>{const f=$("file").files[0];$("fileName").textContent=f?f.name:"File choose karo (2 MB tak)"});
connectWs();loadPersona();loadDownloads();setInterval(loadDownloads,30000);$("conn").textContent="Buttons ready hain. Start call dabao.";window.addEventListener("error",e=>{$("heard").textContent="Page error: "+e.message});
<\/script></body></html>`;
}
__name(remotePage, "remotePage");
function remoteExpiredPage() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#05070D">
<title>PC Agent Remote \u2014 link expired</title>
<style>*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(560px 400px at 85% -80px,rgba(0,229,255,.16),transparent 60%),#05070D;color:#E9F1FF;margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px}
.card{max-width:430px;width:100%;background:linear-gradient(165deg,rgba(21,32,58,.92),rgba(8,12,24,.96));border:1px solid rgba(251,191,36,.4);border-radius:24px;padding:26px 22px;text-align:center;box-shadow:0 18px 42px rgba(0,0,0,.4)}
.orb{width:74px;height:74px;margin:0 auto 16px;border-radius:50%;display:grid;place-items:center;font-size:34px;color:#FDE68A;background:rgba(245,158,11,.12);border:1px solid rgba(251,191,36,.45)}
h1{font-size:22px;margin:0 0 10px}p{color:#A9BAD2;line-height:1.55;margin:8px 0}b{color:#E9F1FF}</style>
</head><body><main class="card"><div class="orb" aria-hidden="true">!</div><h1>Link expire ho gaya</h1>
<p>Ye Remote link purana hai ya band kar diya gaya hai.</p>
<p>PC par <b>PC Agent \u2192 Settings \u2192 Remote \u2192 Generate</b> dabao, phir naya QR phone se scan karo.</p>
</main></body></html>`;
}
__name(remoteExpiredPage, "remoteExpiredPage");
async function ensureFiles(env) {
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS remote_files (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, data TEXT, direction TEXT, created_at TEXT, delivered INTEGER DEFAULT 0)").run();
}
__name(ensureFiles, "ensureFiles");
async function bumpQuota(env, field, by = 1) {
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const column = { brain: "brain_requests", voice_seconds: "voice_seconds", voice_requests: "voice_requests" }[field];
  await env.SYSTEM_DB.prepare(
    `UPDATE quota_daily SET ${column} = ${column} + ? WHERE date = ?`
  ).bind(by, date).run();
}
__name(bumpQuota, "bumpQuota");
async function retrieveMemories(env, query) {
  const words = (query || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).slice(0, 8);
  if (words.length === 0) return [];
  const like = words.map(() => "(key LIKE ? OR value LIKE ?)").join(" OR ");
  const params = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
  const { results } = await env.MEMORY_DB.prepare(
    `SELECT id, key, value, kind, updated_at FROM facts WHERE ${like} ORDER BY updated_at DESC LIMIT 5`
  ).bind(...params).all();
  return results || [];
}
__name(retrieveMemories, "retrieveMemories");
async function retrieveSkills(env) {
  const { results } = await env.MEMORY_DB.prepare(
    "SELECT id, key, value FROM facts WHERE kind = 'skill' ORDER BY updated_at DESC LIMIT 50"
  ).all();
  return (results || []).map((r) => {
    try {
      return { id: r.id, name: r.key, ...JSON.parse(r.value) };
    } catch {
      return { id: r.id, name: r.key, instruction: r.value, enabled: true };
    }
  }).filter((x) => x.enabled !== false);
}
__name(retrieveSkills, "retrieveSkills");
async function retrieveRecentConversation(env) {
  try {
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT command, summary, created_at FROM episodes ORDER BY id DESC LIMIT 10"
    ).all();
    return (results || []).reverse().flatMap((r) => {
      let reply = "";
      try {
        reply = JSON.parse(r.summary || "{}").reply || "";
      } catch {
      }
      const turns = [];
      if (r.command) turns.push({ role: "user", content: String(r.command).slice(0, 1e3) });
      if (reply) turns.push({ role: "assistant", content: JSON.stringify({ steps: [], reply: String(reply).slice(0, 1500) }) });
      return turns;
    });
  } catch {
    return [];
  }
}
__name(retrieveRecentConversation, "retrieveRecentConversation");
async function askBrain(env, userPrompt, memories, personaId) {
  const apiKey = env.GROQ_API_KEY || "";
  if (!apiKey) {
    return { error: "GROQ_API_KEY is not set as a Worker secret. Brain is BLOCKED until the Owner provides it." };
  }
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const reserved = await env.SYSTEM_DB.prepare(
    "UPDATE quota_daily SET brain_requests = brain_requests + 1 WHERE date = ? AND brain_requests < ?"
  ).bind(date, BRAIN_LIMIT_PER_DAY).run();
  if (!reserved.meta || reserved.meta.changes === 0) {
    return { error: "Daily Brain quota reached (1,000 questions/day). Resets tomorrow." };
  }
  const memoryText = (memories || []).map((m) => `- ${m.kind}: ${m.key} = ${m.value}`).join("\n") || "(no relevant memories)";
  const skills = await retrieveSkills(env).catch(() => []);
  const skillText = skills.map((x) => `- ${x.name}: ${x.instruction}`).join("\n") || "(no enabled skills)";
  const persona = await getPersona(env, personaId);
  const recentConversation = await retrieveRecentConversation(env);
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", { signal: AbortSignal.timeout(60000),
    method: "POST",
    headers: {
      "Authorization": "Bearer " + apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT + "\nVOICE CHARACTER: " + persona.name + ". Reply style: " + persona.style + " Character changes tone only, never safety or approval rules. Use the recent conversation below as memory: do not forget the previous turn, and resolve words like it, that, again and same from it." },
        ...recentConversation,
        { role: "user", content: `Relevant memories:
${memoryText}

Enabled owner skills:
${skillText}

Abilities: ${ABILITIES.join(", ")}

Command: ${userPrompt}` }
      ]
    })
  });
  if (!res.ok) {
    return { error: `Brain service answered ${res.status}. Try again shortly.` };
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || "";
  try {
    return { plan: JSON.parse(content) };
  } catch {
    return { plan: { steps: [], reply: content } };
  }
}
__name(askBrain, "askBrain");
var DDG_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
function decodeHtmlText(s) {
  return String(s || "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'").replace(/&#x2F;/g, "/").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}
__name(decodeHtmlText, "decodeHtmlText");
function unwrapDdgUrl(href) {
  try {
    const u = new URL(href, "https://duckduckgo.com");
    const real = u.searchParams.get("uddg");
    if (real) return decodeURIComponent(real);
    return u.href;
  } catch {
    return href;
  }
}
__name(unwrapDdgUrl, "unwrapDdgUrl");
async function searchDuckDuckGo(query) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, error: "search_unavailable" };
  let res;
  try {
    res = await fetch("https://duckduckgo.com/html/?q=" + encodeURIComponent(q), { signal: AbortSignal.timeout(10000),
      headers: {
        "User-Agent": DDG_UA,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
  } catch {
    return { ok: false, error: "search_unavailable" };
  }
  if (!res.ok) return { ok: false, error: "search_unavailable" };
  const html = (await res.text()).slice(0, 1e6);
  if (!html.includes("result__a")) return { ok: false, error: "search_unavailable" };
  const titles = [];
  const snippets = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRe.exec(html)) !== null) {
    const attrs = m[1];
    const inner = decodeHtmlText(m[2]);
    if (!inner) continue;
    if (/result__a/.test(attrs)) {
      const href = /href="([^"]*)"/.exec(attrs)?.[1] || "";
      titles.push({ title: inner, url: unwrapDdgUrl(href) });
    } else if (/result__snippet/.test(attrs)) {
      snippets.push(inner);
    }
  }
  const results = titles.slice(0, 5).map((t, i) => ({
    title: t.title,
    url: t.url,
    snippet: snippets[i] || ""
  })).filter((r) => r.title && r.url);
  if (results.length === 0) return { ok: false, error: "search_unavailable" };
  return { ok: true, results };
}
__name(searchDuckDuckGo, "searchDuckDuckGo");
async function runPlanWithSearch(env, command, memories, personaId) {
  const first = await askBrain(env, command, memories, personaId);
  if (first.error) return { error: first.error };
  const steps = first.plan?.steps || [];
  const searches = steps.filter((s) => String(s.action || "").toLowerCase() === "search_web");
  if (searches.length === 0) return { plan: first.plan, searched: false };
  const collected = [];
  for (const s of searches) {
    const found = await searchDuckDuckGo(s.detail || command);
    if (found.ok) {
      collected.push(`Search "${s.detail || command}":
` + found.results.map(
        (r, i) => `${i + 1}. ${r.title} \u2014 ${r.url}
   ${r.snippet}`
      ).join("\n"));
    } else {
      collected.push(`Search "${s.detail || command}": unavailable (no results returned).`);
    }
  }
  const secondPrompt = `Original command: ${command}

You already planned this and asked for web searches. Here are the REAL web search results \u2014 use ONLY these facts, never guess or invent anything beyond them:

` + collected.join("\n\n") + `

Now produce the FINAL plan for the original command, using the search results above. Do NOT include any search_web step. Use only these actions: open_app, click, type, move_mouse, read_ui_list, screenshot, browse_open, browse_read, run_code, write_file, create_file, edit_file, delete_file, write_code. If the search results do not answer the question, say so in "reply" and put no invented fact in "steps" or "reply".`;
  const second = await askBrain(env, secondPrompt, memories, personaId);
  if (second.error) {
    const plan = {
      steps: steps.filter((s) => String(s.action || "").toLowerCase() !== "search_web"),
      reply: (first.plan?.reply || "") + " (Web search results could not be loaded, so I could not verify the current facts.)"
    };
    return { plan, searched: true, search_error: second.error };
  }
  const finalPlan = {
    steps: (second.plan?.steps || []).filter((s) => String(s.action || "").toLowerCase() !== "search_web"),
    reply: second.plan?.reply || ""
  };
  return { plan: finalPlan, searched: true };
}
__name(runPlanWithSearch, "runPlanWithSearch");
function sanitisePlan(plan) {
  const steps = Array.isArray(plan?.steps) ? plan.steps.slice(0, 50) : [];
  return {
    steps: steps.filter((s) => s && typeof s === "object").map((s) => ({
      action: String(s.action || "").trim().toLowerCase().slice(0, 40),
      detail: String(s.detail ?? "").slice(0, 200000)
    })).filter((s) => ABILITIES.includes(s.action) || SENSITIVE_ACTIONS.includes(s.action)),
    reply: String(plan?.reply || "").slice(0, 4000)
  };
}
__name(sanitisePlan, "sanitisePlan");
function needsApproval(plan) {
  const steps = plan?.steps || [];
  return steps.some((s) => SENSITIVE_ACTIONS.includes(String(s.action || "").toLowerCase()));
}
__name(needsApproval, "needsApproval");
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path === "/health") {
      return json({ ok: true, service: "pc-agent-office" });
    }
    if (request.method === "GET" && path === "/remote") {
      const code = url.searchParams.get("code") || "";
      if (code) {
        const check = await validateRemoteCode(env, code, request);
        if (check.error) {
          return new Response(remoteExpiredPage(), {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer" }
          });
        }
      }
      // New QR links carry the code in the #fragment (never sent to the
      // server); the page reads it locally. API calls still validate it.
      return new Response(remotePage(code), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0" }
      });
    }
    if (request.method === "GET" && path === "/remote/ws") {
      const protoCode = (request.headers.get("Sec-WebSocket-Protocol") || "")
        .split(",").map((x) => x.trim()).filter((x) => x && x !== "pc-agent")[0] || "";
      const check = await validateRemoteCode(env, protoCode || remoteCodeFrom(request, url), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (!env.REMOTE_HUB) return json({ ok: false, error: "live hub unavailable" }, 503);
      const stub = env.REMOTE_HUB.get(env.REMOTE_HUB.idFromName("owner"));
      return stub.fetch("https://hub/ws?role=phone", request);
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/remote/persona") {
      let code = remoteCodeFrom(request, url), personaId = null;
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
        personaId = body.persona;
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const persona = personaId ? await setPersona(env, personaId) : await getPersona(env);
      if (!persona) return json({ ok: false, error: "unknown persona" }, 400);
      if (personaId) await hubBroadcast(env, { type: "persona", persona: personaPublic(persona) });
      return json({ ok: true, persona: personaPublic(persona), personas: Object.values(PERSONAS).map(personaPublic) });
    }
    if (request.method === "POST" && path === "/remote/stt") {
      const apiKey = env.GROQ_API_KEY || "";
      if (!apiKey) return json({ ok: false, error: "GROQ_API_KEY is not set as a Worker secret" }, 502);
      const form = await request.formData().catch(() => null);
      if (!form) return json({ ok: false, error: "audio is required" }, 400);
      const check = await validateRemoteCode(env, form.get("code"), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (!form.get("audio")) return json({ ok: false, error: "audio file is required" }, 400);
      if (await rateLimited(env, "stt:" + check.session.id, 20, 60 * 1e3)) return json({ ok: false, error: "too many voice requests" }, 429);
      const audioFile = form.get("audio");
      if (audioFile.size && audioFile.size > 10 * 1024 * 1024) return json({ ok: false, error: "audio too large (10 MB max)" }, 413);
      const seconds = Math.min(120, Math.max(0, parseFloat(form.get("seconds") || "0") || 0));
      const audio = form.get("audio");
      const audioType = String(audio.type || "").toLowerCase();
      const audioName = String(audio.name || "").toLowerCase();
      const extension = audioType.includes("mp4") || audioType.includes("m4a") || audioName.endsWith(".m4a") ? "m4a" : audioType.includes("mpeg") || audioName.endsWith(".mp3") ? "mp3" : audioType.includes("wav") || audioName.endsWith(".wav") ? "wav" : audioType.includes("ogg") || audioName.endsWith(".ogg") ? "ogg" : "webm";
      const sttStarted = Date.now();
      const out = new FormData();
      out.append("file", audio, `audio.${extension}`);
      out.append("model", "whisper-large-v3-turbo");
      out.append("prompt", "PC Agent command. English and Roman Urdu mixed speech. Common words: open, close, VS Code, Chrome, file, folder, screenshot, volume, stop, ruk jao, kholo, band karo, batao, search, download, settings, memory, skill.");
      out.append("response_format", "verbose_json");
      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST", signal: AbortSignal.timeout(60000),
        headers: { Authorization: "Bearer " + apiKey },
        body: out
      });
      if (seconds > 0) {
        await bumpQuota(env, "voice_seconds", Math.round(seconds));
        await bumpQuota(env, "voice_requests", 1);
      }
      if (!res.ok) {
        return json({ ok: false, error: `Speech service answered ${res.status}.` }, 502);
      }
      const data = await res.json();
      return json({ ok: true, text: data.text || "", language: data.language || null, seconds, timings: { stt_ms: Date.now() - sttStarted, server_at: Date.now() }, quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/remote/tts") {
      const started = Date.now();
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const persona = await getPersona(env, body.persona);
      const text = String(body.text || "").trim().slice(0, 190);
      if (!text) return json({ ok: false, error: "text is required" }, 400);
      if (await rateLimited(env, "tts:" + check.session.id, 60, 60 * 1e3)) return json({ ok: false, error: "too many voice requests" }, 429);
      await bumpQuota(env, "voice_requests", 1);
      if (!env.GROQ_API_KEY) return json({ ok: false, error: "tts_unavailable", fallback: "browser", persona: personaPublic(persona) }, 503);
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", { signal: AbortSignal.timeout(30000),
        method: "POST",
        headers: { Authorization: "Bearer " + env.GROQ_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: persona.voice, input: text, response_format: "wav" })
      });
      if (!res.ok) {
        return json({ ok: false, error: "tts_unavailable", fallback: "browser", persona: personaPublic(persona), timings: { tts_ms: Date.now() - started } }, 502);
      }
      return new Response(res.body, { status: 200, headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-pc-agent-tts-ms": String(Date.now() - started), "x-pc-agent-persona": persona.id } });
    }
    if (request.method === "POST" && path === "/remote/file") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (!body.name || !body.data || String(body.data).length > 3e6) return json({ ok: false, error: "file required, max 2 MB" }, 400);
      await ensureFiles(env);
      const r = await env.SYSTEM_DB.prepare("INSERT INTO remote_files (name,data,direction,created_at) VALUES (?,?,?,?)").bind(String(body.name).slice(0, 200), String(body.data), "to-pc", nowISO()).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (request.method === "GET" && path === "/remote/files") {
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      await ensureFiles(env);
      const { results } = await env.SYSTEM_DB.prepare("SELECT id,name,created_at FROM remote_files WHERE direction='to-phone' ORDER BY id DESC LIMIT 20").all();
      return json({ ok: true, files: results || [] });
    }
    if (request.method === "GET" && path === "/remote/file/download") {
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      await ensureFiles(env);
      const row = await env.SYSTEM_DB.prepare("SELECT name,data FROM remote_files WHERE id=? AND direction='to-phone'").bind(parseInt(url.searchParams.get("id") || "0", 10)).first();
      if (!row) return json({ ok: false, error: "file not found" }, 404);
      const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0));
      const safeName = String(row.name || "file").replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 120) || "file";
      return new Response(bytes, { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "no-store", "content-disposition": 'attachment; filename="' + safeName + '"' } });
    }
    if (request.method === "POST" && path === "/remote/command") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const command = String(body.command || "").trim();
      if (!command || command.length > 4000) return json({ ok: false, error: "command is required (max 4000 chars)" }, 400);
      if (await rateLimited(env, "cmd:" + check.session.id, 30, 60 * 1e3)) return json({ ok: false, error: "too many commands" }, 429);
      try { await env.SYSTEM_DB.prepare("ALTER TABLE queue ADD COLUMN session_id INTEGER").run(); } catch {}
      const r = await env.SYSTEM_DB.prepare(
        "INSERT INTO queue (command, source, status, created_at, session_id) VALUES (?, 'remote-phone', 'queued', ?, ?)"
      ).bind(command, nowISO(), check.session.id).run();
      const persona = await getPersona(env, body.persona);
      await hubBroadcast(env, { type: "queue", queue_id: r.meta.last_row_id, status: "queued" });
      return json({ ok: true, queue_id: r.meta.last_row_id, persona: personaPublic(persona), timings: { queued_at: Date.now() } });
    }
    if (request.method === "GET" && path === "/remote/status") {
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const queueId = parseInt(url.searchParams.get("queue_id") || "", 10);
      if (!queueId) return json({ ok: false, error: "queue_id is required" }, 400);
      const queue = await env.SYSTEM_DB.prepare(
        "SELECT id, command, source, status, created_at, task_id, approval FROM queue WHERE id = ?"
      ).bind(queueId).first();
      if (!queue) return json({ ok: false, error: "queue item not found" }, 404);
      let task = null;
      if (queue.task_id) {
        task = await env.SYSTEM_DB.prepare(
          "SELECT id, command, source, status, created_at, finished_at, report, approval FROM tasks WHERE id = ?"
        ).bind(queue.task_id).first();
      }
      if (!task) {
        task = await env.SYSTEM_DB.prepare(
          "SELECT id, command, source, status, created_at, finished_at, report, approval FROM tasks WHERE command = ? AND source = 'remote-phone' ORDER BY created_at DESC LIMIT 1"
        ).bind(queue.command).first();
      }
      const needsApproval2 = queue.status === "awaiting_approval" || task?.status === "awaiting_approval";
      const approvedRaw = queue.approval ?? task?.approval ?? null;
      const approved = approvedRaw === "approved" ? true : approvedRaw === "denied" ? false : null;
      return json({ ok: true, queue, task: task || null, needs_approval: needsApproval2, approved, quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/remote/approve") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const queueId = parseInt(body.queue_id, 10);
      if (!queueId || typeof body.approved !== "boolean") {
        return json({ ok: false, error: "queue_id and approved (true/false) are required" }, 400);
      }
      const decision = body.approved ? "approved" : "denied";
      try { await env.SYSTEM_DB.prepare("ALTER TABLE queue ADD COLUMN session_id INTEGER").run(); } catch {}
      const queue = await env.SYSTEM_DB.prepare(
        "SELECT task_id, status, session_id FROM queue WHERE id = ?"
      ).bind(queueId).first();
      if (!queue) return json({ ok: false, error: "queue item not found" }, 404);
      if (queue.session_id != null && queue.session_id !== check.session.id) {
        return json({ ok: false, error: "queue item belongs to another session" }, 403);
      }
      if (queue.status !== "awaiting_approval") {
        return json({ ok: false, error: "not awaiting approval" }, 409);
      }
      const updated = await env.SYSTEM_DB.prepare(
        "UPDATE queue SET approval = ? WHERE id = ? AND status = 'awaiting_approval' AND approval IS NULL"
      ).bind(decision, queueId).run();
      if (!updated.meta || updated.meta.changes === 0) {
        return json({ ok: false, error: "already decided" }, 409);
      }
      if (queue.task_id) {
        await env.SYSTEM_DB.prepare("UPDATE tasks SET approval = ? WHERE id = ?").bind(decision, queue.task_id).run();
      }
      await hubBroadcast(env, { type: "approval", queue_id: queueId, approved: body.approved });
      return json({ ok: true, approved: body.approved });
    }
    if (!(await isAuthed(request, env))) {
      return json({ ok: false, error: "unauthorised: Owner token required" }, 401);
    }
    if (request.method === "GET" && path === "/pc/ws") {
      if (!env.REMOTE_HUB) return json({ ok: false, error: "live hub unavailable" }, 503);
      const stub = env.REMOTE_HUB.get(env.REMOTE_HUB.idFromName("owner"));
      return stub.fetch("https://hub/ws?role=pc", request);
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/persona") {
      let personaId = null;
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        personaId = body.persona;
      }
      const persona = personaId ? await setPersona(env, personaId) : await getPersona(env);
      if (!persona) return json({ ok: false, error: "unknown persona" }, 400);
      if (personaId) await hubBroadcast(env, { type: "persona", persona: personaPublic(persona) });
      return json({ ok: true, persona: personaPublic(persona), personas: Object.values(PERSONAS).map(personaPublic) });
    }
    if (request.method === "POST" && path === "/remote/pair") {
      const code = makeRemoteCode();
      const codeHash = await sha256Hex(code);
      const expiresAt = new Date(Date.now() + REMOTE_SESSION_TTL_MS).toISOString();
      try {
        await env.SYSTEM_DB.prepare(
          "INSERT INTO remote_sessions (code, created_at, expires_at, revoked) VALUES (?, ?, ?, 0)"
        ).bind(codeHash, nowISO(), expiresAt).run();
      } catch {
        return json({ ok: false, error: "could not create a session code, try again" }, 500);
      }
      return json({
        ok: true,
        code,
        remote_url: REMOTE_BASE_URL + "/remote#code=" + code,
        expires_at: expiresAt
      });
    }
    if (request.method === "POST" && path === "/remote/revoke") {
      const body = await request.json().catch(() => ({}));
      if (!body.code) return json({ ok: false, error: "code is required" }, 400);
      await env.SYSTEM_DB.prepare("UPDATE remote_sessions SET revoked = 1 WHERE code = ?").bind(await sha256Hex(String(body.code).trim().toUpperCase())).run();
      return json({ ok: true });
    }
    if (request.method === "GET" && path === "/quota") {
      return json({ ok: true, quota: await getQuota(env) });
    }
    if (request.method === "GET" && path === "/search") {
      const query = (url.searchParams.get("q") || "").trim().slice(0, 500);
      if (!query) return json({ ok: false, error: "q is required" }, 400);
      const found = await searchDuckDuckGo(query);
      if (!found.ok) return json({ ok: false, error: "search_unavailable" }, 502);
      return json({ ok: true, query, results: found.results });
    }
    if (request.method === "GET" && path === "/files/pending") {
      await ensureFiles(env);
      const { results } = await env.SYSTEM_DB.prepare("SELECT id,name,data FROM remote_files WHERE direction='to-pc' AND delivered=0 ORDER BY id LIMIT 5").all();
      return json({ ok: true, files: results || [] });
    }
    if (request.method === "POST" && path === "/files/ack") {
      const body = await request.json().catch(() => ({}));
      await ensureFiles(env);
      await env.SYSTEM_DB.prepare("UPDATE remote_files SET delivered=1,data='' WHERE id=?").bind(parseInt(body.id, 10)).run();
      return json({ ok: true });
    }
    if (request.method === "POST" && path === "/files/to-phone") {
      const body = await request.json().catch(() => ({}));
      await ensureFiles(env);
      if (!body.name || !body.data || String(body.data).length > 3e6) return json({ ok: false, error: "file required, max 2 MB" }, 400);
      const r = await env.SYSTEM_DB.prepare("INSERT INTO remote_files (name,data,direction,created_at) VALUES (?,?,?,?)").bind(String(body.name).slice(0, 200), String(body.data), "to-phone", nowISO()).run();
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (request.method === "GET" && path === "/skills") {
      const { results } = await env.MEMORY_DB.prepare("SELECT id,key,value,updated_at FROM facts WHERE kind='skill' ORDER BY updated_at DESC").all();
      const skills = (results || []).map((r) => {
        try {
          return { id: r.id, name: r.key, ...JSON.parse(r.value), updated_at: r.updated_at };
        } catch {
          return { id: r.id, name: r.key, instruction: r.value, enabled: true, updated_at: r.updated_at };
        }
      });
      return json({ ok: true, skills });
    }
    if (request.method === "POST" && path === "/skills") {
      const body = await request.json().catch(() => ({}));
      const name = String(body.name || "").trim().slice(0, 100), instruction = String(body.instruction || "").trim().slice(0, 4000);
      if (!name || !instruction) return json({ ok: false, error: "name and instruction are required" }, 400);
      const value = JSON.stringify({ instruction, enabled: body.enabled !== false });
      const existing = await env.MEMORY_DB.prepare("SELECT id FROM facts WHERE kind='skill' AND key=?").bind(name).first();
      if (existing) await env.MEMORY_DB.prepare("UPDATE facts SET value=?,updated_at=? WHERE id=?").bind(value, nowISO(), existing.id).run();
      else await env.MEMORY_DB.prepare("INSERT INTO facts (key,value,kind,created_at,updated_at) VALUES (?,?,?,?,?)").bind(name, value, "skill", nowISO(), nowISO()).run();
      return json({ ok: true, saved: name });
    }
    if (request.method === "DELETE" && path === "/skills") {
      const id = Number(url.searchParams.get("id") || "");
      if (!id) return json({ ok: false, error: "id is required" }, 400);
      await env.MEMORY_DB.prepare("DELETE FROM facts WHERE id=? AND kind='skill'").bind(id).run();
      return json({ ok: true, deleted: id });
    }
    if (request.method === "GET" && path === "/memory") {
      const query = url.searchParams.get("query") || "";
      return json({ ok: true, memories: await retrieveMemories(env, query) });
    }
    if (request.method === "POST" && path === "/memory") {
      const body = await request.json().catch(() => ({}));
      if (body.kind === "episode") {
        await env.MEMORY_DB.prepare(
          "INSERT INTO episodes (command, summary, outcome, created_at) VALUES (?, ?, ?, ?)"
        ).bind(body.command || "", body.summary || "", body.outcome || "done", nowISO()).run();
        return json({ ok: true, saved: "episode" });
      }
      if (!body.key || body.value === void 0) {
        return json({ ok: false, error: "key and value are required" }, 400);
      }
      const existing = await env.MEMORY_DB.prepare(
        "SELECT id FROM facts WHERE key = ? ORDER BY updated_at DESC LIMIT 1"
      ).bind(body.key).first();
      if (existing) {
        await env.MEMORY_DB.prepare(
          "UPDATE facts SET value = ?, kind = ?, updated_at = ? WHERE id = ?"
        ).bind(String(body.value), body.kind || "fact", nowISO(), existing.id).run();
      } else {
        await env.MEMORY_DB.prepare(
          "INSERT INTO facts (key, value, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
        ).bind(body.key, String(body.value), body.kind || "fact", nowISO(), nowISO()).run();
      }
      return json({ ok: true, saved: body.kind || "fact" });
    }
    if (request.method === "DELETE" && path === "/memory") {
      const id = Number(url.searchParams.get("id") || "");
      if (!id) return json({ ok: false, error: "id is required" }, 400);
      await env.MEMORY_DB.prepare("DELETE FROM facts WHERE id = ?").bind(id).run();
      return json({ ok: true, deleted: id });
    }
    if (request.method === "POST" && path === "/brain") {
      const body = await request.json().catch(() => ({}));
      if (!body.prompt || String(body.prompt).length > 8000) return json({ ok: false, error: "prompt is required (max 8000 chars)" }, 400);
      const memories = await retrieveMemories(env, body.prompt);
      const result = await runPlanWithSearch(env, body.prompt, memories, body.persona);
      if (result.error) return json({ ok: false, error: result.error }, 502);
      const plan = sanitisePlan(result.plan); return json({ ok: true, plan, needs_approval: needsApproval(plan), searched: result.searched || false, quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/command") {
      const commandStarted = Date.now();
      const body = await request.json().catch(() => ({}));
      if (!body.command || String(body.command).length > 4000) return json({ ok: false, error: "command is required (max 4000 chars)" }, 400);
      const taskId = "task-" + Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 8);
      const memories = await retrieveMemories(env, body.command);
      const result = await runPlanWithSearch(env, body.command, memories, body.persona);
      await env.SYSTEM_DB.prepare(
        "INSERT INTO tasks (id, command, source, status, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(taskId, body.command, body.source || "laptop", result.error ? "failed" : "running", nowISO()).run();
      if (result.error) return json({ ok: false, task_id: taskId, error: result.error }, 502);
      return json({
        ok: true,
        task_id: taskId,
        plan: sanitisePlan(result.plan),
        memories,
        needs_approval: needsApproval(sanitisePlan(result.plan)),
        searched: result.searched || false,
        persona: personaPublic(await getPersona(env, body.persona)),
        timings: { brain_ms: Date.now() - commandStarted, server_at: Date.now() },
        quota: await getQuota(env)
      });
    }
    if (request.method === "POST" && path === "/queue") {
      const body = await request.json().catch(() => ({}));
      if (!body.command) return json({ ok: false, error: "command is required" }, 400);
      const r = await env.SYSTEM_DB.prepare(
        "INSERT INTO queue (command, source, status, created_at) VALUES (?, ?, 'queued', ?)"
      ).bind(body.command, body.source || "laptop", nowISO()).run();
      return json({ ok: true, queue_id: r.meta.last_row_id });
    }
    if (request.method === "GET" && path === "/queue") {
      const { results } = await env.SYSTEM_DB.prepare(
        "SELECT id, command, source, status, created_at, task_id, approval FROM queue WHERE status IN ('queued','running','awaiting_approval') ORDER BY id ASC"
      ).all();
      return json({ ok: true, queue: results || [] });
    }
    if (request.method === "POST" && path === "/queue/update") {
      const body = await request.json().catch(() => ({}));
      if (!body.queue_id || !body.status) return json({ ok: false, error: "queue_id and status are required" }, 400);
      if (!["running", "done", "failed", "stopped", "awaiting_approval"].includes(body.status)) return json({ ok: false, error: "invalid status" }, 400);
      if (body.status === "running") {
        // Atomic claim: only one PC instance wins a queued item.
        const claimed = await env.SYSTEM_DB.prepare(
          "UPDATE queue SET status='running' WHERE id=? AND status='queued'"
        ).bind(body.queue_id).run();
        const won = !!(claimed.meta && claimed.meta.changes > 0);
        return json({ ok: true, updated: body.queue_id, status: "running", claimed: won });
      }
      if (body.status === "awaiting_approval") {
        // New approval round: clear any previous decision (no replay).
        if (body.task_id) {
          await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, task_id=?, approval=NULL WHERE id=?").bind(body.status, body.task_id, body.queue_id).run();
        } else {
          await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, approval=NULL WHERE id=?").bind(body.status, body.queue_id).run();
        }
      } else if (body.task_id) {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, task_id=? WHERE id=?").bind(body.status, body.task_id, body.queue_id).run();
      } else {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status=? WHERE id=?").bind(body.status, body.queue_id).run();
      }
      await hubBroadcast(env, { type: "queue_status", queue_id: body.queue_id, status: body.status, task_id: body.task_id || null });
      return json({ ok: true, updated: body.queue_id, status: body.status });
    }
    if (request.method === "POST" && path === "/stop") {
      const body = await request.json().catch(() => ({}));
      if (!body.task_id && !body.queue_id) return json({ ok: false, error: "task_id or queue_id is required" }, 400);
      if (body.task_id) {
        await env.SYSTEM_DB.prepare("UPDATE tasks SET status='stopped', finished_at=? WHERE id=?").bind(nowISO(), body.task_id).run();
      }
      if (body.queue_id) {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status='stopped' WHERE id=?").bind(body.queue_id).run();
      }
      return json({ ok: true, stopped: true });
    }
    if (request.method === "POST" && path === "/report") {
      const body = await request.json().catch(() => ({}));
      if (!body.task_id) return json({ ok: false, error: "task_id is required" }, 400);
      const reportText = JSON.stringify({
        steps_done: body.steps_done || [],
        failures: body.failures || [],
        reply: body.reply || "",
        timings: body.timings || null
      });
      await env.SYSTEM_DB.prepare(
        "UPDATE tasks SET status=?, finished_at=?, report=? WHERE id=?"
      ).bind(body.outcome || "done", nowISO(), reportText, body.task_id).run();
      await env.MEMORY_DB.prepare(
        "INSERT INTO episodes (command, summary, outcome, created_at) VALUES (?, ?, ?, ?)"
      ).bind(body.command || "", reportText.slice(0, 2e3), body.outcome || "done", nowISO()).run();
      await hubBroadcast(env, { type: "report", task_id: body.task_id, status: body.outcome || "done", reply: body.reply || "", timings: body.timings || null });
      return json({ ok: true, saved: "report+episode" });
    }
    if (request.method === "POST" && path === "/voice/stt") {
      const apiKey = env.GROQ_API_KEY || "";
      if (!apiKey) return json({ ok: false, error: "GROQ_API_KEY is not set as a Worker secret" }, 502);
      const form = await request.formData().catch(() => null);
      if (!form || !form.get("audio")) return json({ ok: false, error: "audio file is required" }, 400);
      const seconds = Math.min(120, Math.max(0, parseFloat(form.get("seconds") || "0") || 0));
      const out = new FormData();
      out.append("file", form.get("audio"), "audio.wav");
      out.append("model", "whisper-large-v3-turbo");
      out.append("language", "en");
      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST", signal: AbortSignal.timeout(60000),
        headers: { Authorization: "Bearer " + apiKey },
        body: out
      });
      if (seconds > 0) {
        await bumpQuota(env, "voice_seconds", Math.round(seconds));
        await bumpQuota(env, "voice_requests", 1);
      }
      if (!res.ok) return json({ ok: false, error: `Groq Whisper answered ${res.status}` }, 502);
      const data = await res.json();
      return json({ ok: true, text: data.text || "", seconds, quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/voice/tts") {
      const body = await request.json().catch(() => ({}));
      const persona = await getPersona(env, body.persona);
      const text = String(body.text || "").trim().slice(0, 190);
      if (!text) return json({ ok: false, error: "text is required" }, 400);
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", { signal: AbortSignal.timeout(30000), method: "POST", headers: { Authorization: "Bearer " + (env.GROQ_API_KEY || ""), "Content-Type": "application/json" }, body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: persona.voice, input: text, response_format: "wav" }) });
      if (!res.ok) return json({ ok: false, error: "tts_unavailable", fallback: "windows-speech" }, 502);
      return new Response(res.body, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
    }
    return json({ ok: false, error: "not found: " + path }, 404);
  }
};
export {
  RemoteHub,
  index_default as default
};
