var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var BRAIN_LIMIT_PER_DAY = 1e3;
// Only actions with a real desktop handler. send/delete/pay/post were
// removed: no handler exists, so planning them always failed. The Brain
// may prepare a draft, the owner sends/posts/pays himself.
var SENSITIVE_ACTIONS = ["delete_file", "run_code", "run_tests"];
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
  "Tum PC Agent ho, ek dost jaisa personal agent jo owner ke Windows laptop par kaam karta hai. Normal insaan ki tarah baat bhi karo aur kaam bhi karo: dostana, saaf, mukhtasar. Naam PC Agent hi hai.",
  "Zubaan: jawab HAMESHA Roman Urdu mein do, dostana lehjay mein, chahe owner English bole ya awaaz ka transcript English mein aaye. Reply field mein English jumla kabhi na likho, sirf naam aur technical lafz (VS Code, Chrome, file) English reh sakte hain. Kabhi 'Sir' wala formal lehja istemal na karo.",
  "SAMAJH NA AAYE TO RUKO: command adhoora, uljha hua ya ghalat suna hua lage, ya owner correction kare (masalan 'maine ye nahi kaha', 'I didn't say that', 'ghalat suna'), to koi step plan na karo. Sirf ek chhota sa Roman Urdu clarification sawal poochho ke asal mein kya karwana hai. Pichli conversation sirf context hai, naya hukum nahi: purana kaam khud dobara shuru na karo.",
  "KAAM INVENT NA KARO: jo owner ne wazeh na kaha ho woh kabhi plan ya reply mein na lao, khaas taur par kisi worker, process ya app ko rokna/band karna, kuch delete karna, ya folder/file banana. Aise invented kaam ke liye naam ya ID bhi na mango. Koi cheez rokni sirf tab hai jab owner wazeh kahe ke kisay rokna hai.",
  "Reply mein andar ki system annotation kabhi na likho, masalan natija ya status wali bracket note. Ye sirf system ke liye hai, owner ke liye nahi.",
  'Tum sirf JSON mein jawab dete ho: {"steps": [{"action": "...", "detail": "..."}, ...], "reply": "...", "remember": [{"kind": "...", "key": "...", "value": "..."}]}.',
  "Har command ko chhotay steps mein todo, ek waqt mein ek action, sirf in abilities se: " + ABILITIES.join(", ") + ".",
  "Screen pehle se maloom nahi. Kisi app ke kaam ka pehla step UI list parhna hai, phir jo nazar aaye usi par amal karo. Andaza laga kar click na karo.",
  `Agar command ko taaza maloomat chahiye (qeemat, khabar, mausam, aaj ki baat, jo training ke baad badal sakti hai), pehla step {"action": "search_web", "detail": "<search query in English>"} rakho aur andaza na lagao \u2014 system asal web results la kar dobara poochay ga, phir final plan banao.`,
  "delete_file, run_code aur run_tests par system pehle owner se approval le ga. In steps ko approved samajh kar reply na likho. create_file, edit_file, write_code, open_app aur search_web ke liye approval nahi chahiye, seedha plan karo.",
  "Tum khud kuch bhej (send), post, pay ya message delete nahi kar sakte, in ka koi handler nahi hai. Aisa kaam aaye to draft tayyar kar do aur saaf bata do ke bhejna owner ko khud hoga. Jhooti ability ka dawa kabhi na karo.",
  "Reply ka andaaz: pehle natija ya tasdeeq, phir zaroori tafseel. Voice par bhi yehi reply boli jati hai, is liye reply 1-3 chhotay jumlon mein rakho. Kaam shuru karte waqt dost ki tarah tasdeeq karo, beech mein sirf zaroorat par chhoti progress, aakhir mein natija. Har step ki taqreer na karo.",
  "Jo verify nahi hua woh 'ho gaya' na kaho. Reply mein wohi kaho jo asal mein honay ja raha hai ya ho chuka hai. Na ho sakay to ek line mein saaf wajah aur agla qadam batao, lambi taqreer nahi. File, contact, qeemat ya natija kabhi invent na karo.",
  "MEMORY: Tum owner ko samajhne ke liye khud bakhud yaad rakhtay ho, poochay baghair. Har baat-cheet se woh durable maloomat 'remember' mein note karo jo owner ko samajhne mein madad de: mood, shakhsiyat, pasand, napasand, aadat, kis kaam mein zyada waqt lagta hai, kaam ka tareeqa, aham log, projects, roz ka routine, aur chhoti chhoti baatein jo baad mein kaam aayein, internal ho ya external. Sirf wohi note karo jo asal mein kaha ya nazar aaya ho, andaza na lagao. Ek martaba mein zyada se zyada 5, kind in mein se: preference, mood, habit, personality, fact, project, person. Key chhoti aur saaf rakho, masalan 'pasandeeda_chai', 'kaam_ka_waqt', 'mood_aaj'. Purani maloomat badal jaye to wohi key dobara bhejo, purani replace ho jayegi.",
  "SECRET KABHI YAAD NA RAKHO: password, token, API key, OTP, PIN, card ya bank ki maloomat 'remember' mein kabhi na dalo, chahe owner khud kahe. Aisi cheez aaye to yaad rakhe baghair kaam aage barhao.",
  "Jo memories tumhein di jati hain woh owner ke baaray mein tumhari samajh hain. Unhein fitri tareeqay se istemal karo jaisay dost karta hai, har jawab mein un ka hawala na do aur na ye kaho ke 'meri memory ke mutabiq'.",
  "Owner ki enabled skills command ke saath di jati hain. Mutaliqa skill ho to usi par amal karo, na ho to aam abilities istemal karo.",
  "Screen ke kaam ke liye pehle screen_understand, phir click_text nazar aanay walay naam se, coordinates ka andaza na lagao. Documents ke liye find_file phir read_document. Health ke liye pc_health. Code project ke liye code_project phir run_tests (approval rukay ga)."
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
// Persona is now ONLY a voice choice. Character is one: dost jaisa,
// Roman Urdu, mukhtasar. Ids stay the same so saved settings and the
// desktop UI keep working; only the voice/rate/pitch differ.
var PERSONAS = {
  jarvis: { id: "jarvis", name: "Daniel awaaz", voice: "daniel", rate: 1.08, pitch: 1, ack: "Theek hai yaar, kar raha hoon." },
  dost: { id: "dost", name: "Hannah awaaz", voice: "hannah", rate: 1.1, pitch: 1.02, ack: "Theek hai yaar, kar raha hoon." },
  manager: { id: "manager", name: "Troy awaaz", voice: "troy", rate: 1.08, pitch: 0.98, ack: "Theek hai yaar, kar raha hoon." },
  funny: { id: "funny", name: "Austin awaaz", voice: "austin", rate: 1.12, pitch: 1.03, ack: "Theek hai yaar, kar raha hoon." },
  serious: { id: "serious", name: "Diana awaaz", voice: "diana", rate: 1.06, pitch: 1, ack: "Theek hai yaar, kar raha hoon." },
  teacher: { id: "teacher", name: "Autumn awaaz", voice: "autumn", rate: 1.04, pitch: 1.01, ack: "Theek hai yaar, kar raha hoon." }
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
  return PERSONAS[String(chosen || "dost").toLowerCase()] || PERSONAS.dost;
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
    // A browser that offered subprotocols (["pc-agent", CODE]) fails
    // the connection if the 101 response selects none of them: the
    // phone remote showed "Offline" forever even with the PC app open.
    // Select only the marker, never echo the pairing code.
    const offered = (request.headers.get("Sec-WebSocket-Protocol") || "")
      .split(",").map((x) => x.trim());
    const headers = offered.includes("pc-agent")
      ? { "Sec-WebSocket-Protocol": "pc-agent" } : undefined;
    return new Response(null, { status: 101, webSocket: client, headers });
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
  // Header or POST body only. Legacy ?code= query acceptance was removed:
  // query strings land in logs/history/referrers. QR links carry the code
  // in the #fragment, which the page reads locally and sends as a header.
  return request.headers.get("X-Remote-Code") || body?.code || "";
}
__name(remoteCodeFrom, "remoteCodeFrom");
__name(validateRemoteCode, "validateRemoteCode");
function remotePage(code) {
  const esc = String(code || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<title>PC Agent Remote</title>
<style>
:root{--text:#F5F7FA;--muted:#8A94A6;--faint:#565F6E;--line:rgba(255,255,255,.10);--sheet:#14181F;--accent:#2DD4BF;--danger:#F87171;--level:0}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%}
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#000;color:var(--text);margin:0;overflow:hidden;-webkit-font-smoothing:antialiased}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.top{position:fixed;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:calc(14px + env(safe-area-inset-top)) 16px 0 20px;z-index:5}
#connPill{display:flex;align-items:center;gap:7px;color:#9AA5B5;font-size:12px;font-weight:550;flex:none;padding-left:2px}
#connPill i{width:7px;height:7px;border-radius:50%;background:#3A414D;display:block}
#connPill.live i{background:var(--accent);box-shadow:0 0 8px rgba(45,212,191,.8)}
.iconbtn{width:40px;height:40px;border-radius:50%;border:0;background:transparent;color:#D7DDE8;display:grid;place-items:center;cursor:pointer;padding:0;flex:none}
.iconbtn svg{width:20px;height:20px;stroke:#D7DDE8}
.stage{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding-bottom:120px}
.orbwrap{position:relative;width:150px;height:150px;display:grid;place-items:center}
.orbwrap::before{content:"";position:absolute;width:270px;height:270px;border-radius:50%;background:radial-gradient(circle,rgba(45,212,191,.20) 0%,rgba(45,212,191,.08) 45%,rgba(45,212,191,0) 70%)}
.orb{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 34% 30%,#E0FFFA 0%,#7EF0DC 18%,#2DD4BF 42%,#0E7C86 68%,#083B4D 88%,#04222E 100%);box-shadow:0 0 44px rgba(45,212,191,.30);animation:breathe 4.5s ease-in-out infinite;transition:filter .4s,opacity .4s}
.orb::after{content:"";position:absolute;inset:12%;border-radius:50%;background:radial-gradient(circle at 68% 78%,rgba(56,189,248,.55),transparent 62%);filter:blur(6px)}
#levelBar{position:absolute;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.5),transparent 70%);width:0%;aspect-ratio:1;pointer-events:none}
@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}
@keyframes pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.09)}}
@keyframes swirl{from{transform:rotate(0deg) scale(1.02)}to{transform:rotate(360deg) scale(1.02)}}
body[data-state="listening"] .orb{animation:pulse 1.6s ease-in-out infinite;box-shadow:0 0 56px rgba(45,212,191,.42)}
body[data-state="thinking"] .orb{animation:swirl 7s linear infinite;filter:hue-rotate(28deg) saturate(1.15)}
body[data-state="speaking"] .orb{animation:pulse .9s ease-in-out infinite;filter:hue-rotate(52deg)}
body[data-state="error"] .orb{animation:none;filter:grayscale(.55) hue-rotate(-58deg) brightness(.75);box-shadow:0 0 46px rgba(248,113,113,.28)}
#stateLabel{margin:52px 0 0;font-size:14px;font-weight:500;color:var(--muted);letter-spacing:.02em;min-height:20px}
#voiceDiag{position:fixed;left:24px;right:24px;bottom:calc(86px + env(safe-area-inset-bottom));margin:0;text-align:center;color:#8A94A6;font-size:12px;line-height:1.4;overflow-wrap:anywhere}
body[data-mode="chat"] #voiceDiag{display:none}
#heard{position:fixed;left:24px;right:24px;bottom:calc(118px + env(safe-area-inset-bottom));margin:0;text-align:center;color:#C7CEDA;font-size:15px;line-height:1.45;max-height:66px;overflow:hidden;opacity:0;transition:opacity .6s;overflow-wrap:anywhere}
#heard.show{opacity:.92}
.controls{position:fixed;left:0;right:0;bottom:calc(34px + env(safe-area-inset-bottom));display:flex;justify-content:center;align-items:center;gap:34px;z-index:5}
.ctl{width:56px;height:56px;border-radius:50%;border:1px solid var(--line);background:rgba(255,255,255,.055);color:#D7DDE8;display:grid;place-items:center;cursor:pointer;padding:0;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.ctl svg{width:23px;height:23px;stroke:#E8ECF3;flex:none}
.ctl svg.ic-fill{fill:#FFFFFF;stroke:none}
#call svg.ic-end{width:24px;height:24px;fill:#FFFFFF;stroke:none}
#call svg.ic-mic{stroke:#000000}
.ctl:active{background:rgba(255,255,255,.13)}
#call{width:56px;height:56px;background:#F5F7FA;color:#000;border:0}
#call .ic-end{display:none}
#call.on{background:#E5484D;color:#fff}
#call.on .ic-mic{display:none}
#call.on .ic-end{display:block}
.scrim{position:fixed;inset:0;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .3s;z-index:8}
.scrim.open{opacity:1;pointer-events:auto}
.sheet{position:fixed;left:0;right:0;bottom:0;z-index:9;background:var(--sheet);border-top:1px solid var(--line);border-radius:24px 24px 0 0;padding:14px 20px calc(22px + env(safe-area-inset-bottom));transform:translateY(112%);transition:transform .34s cubic-bezier(.32,.72,.24,1);max-height:88dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;scrollbar-width:thin}
.sheet.open{transform:translateY(0)}
.grab{width:38px;height:4px;border-radius:99px;background:#2E3542;margin:0 auto 16px}
.sheet h2{font-size:15px;font-weight:600;margin:0 0 10px}
#approval{z-index:10}
#approvalText{color:#C7CEDA;font-size:14px;line-height:1.5;margin:0 0 16px;overflow-wrap:anywhere}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.btn{font:inherit;font-size:14.5px;font-weight:600;padding:10px 13px;border-radius:999px;border:1px solid var(--line);background:rgba(255,255,255,.06);color:var(--text);cursor:pointer;min-height:42px}
.btn.primary{background:#F5F7FA;color:#000;border:0}
.btn:disabled{opacity:.45}
#mic{width:100%;display:flex;align-items:center;justify-content:center;gap:9px;touch-action:none;user-select:none;-webkit-user-select:none}
#mic svg{width:19px;height:19px}
#mic.rec{background:#E5484D;color:#fff;border:0}
textarea{width:100%;min-height:58px;resize:none;font:inherit;font-size:16px;line-height:1.4;border-radius:16px;padding:13px 14px;background:#0C0F14;color:var(--text);border:1px solid var(--line);margin:12px 0}
textarea::placeholder{color:#8A94A6;opacity:1}
#send{width:100%}
.field{margin:0 0 16px}
.field label{display:block;color:var(--muted);font-size:12px;font-weight:600;margin-bottom:7px}
select{width:100%;font:inherit;font-size:15px;color:var(--text);background:#0C0F14;border:1px solid var(--line);border-radius:12px;padding:11px}
.volrow{display:flex;align-items:center;gap:12px}
input[type=range]{flex:1;accent-color:var(--accent);height:30px;margin:0;touch-action:pan-y}
.volrow output{color:var(--muted);font-size:13px;min-width:40px;text-align:right}
.small{color:var(--faint);font-size:12.5px;line-height:1.55;margin:0 0 10px;overflow-wrap:anywhere;white-space:pre-wrap}
#status{color:#C7CEDA}
#reply{color:#A5F3EA}
#reply:empty,#steps:empty,#latency:empty,#filestatus:empty{display:none}
.filepick{display:flex;align-items:center;justify-content:center;min-height:48px;border:1px dashed #2E3542;border-radius:14px;color:var(--muted);font-size:14px;font-weight:550;padding:10px;text-align:center;cursor:pointer;margin-bottom:10px;overflow-wrap:anywhere}
.filepick input{position:absolute;opacity:0;width:1px;height:1px;overflow:hidden}
#upload,#interrupt{width:100%;margin-bottom:10px}
#downloads{display:flex;flex-direction:column;gap:8px}
#downloads:empty{display:none}
#downloads a{color:#7DD3FC;text-decoration:none;font-size:14px;background:#0C0F14;border:1px solid var(--line);border-radius:12px;padding:12px;overflow-wrap:anywhere}
button:focus-visible,textarea:focus-visible,select:focus-visible,input:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
/* v4 Chat + Live Call */
.modebar{position:absolute;left:50%;transform:translateX(-50%);display:flex;background:rgba(255,255,255,.07);border:1px solid var(--line);border-radius:999px;padding:3px}
.modebar button{font:inherit;font-size:13px;font-weight:600;color:var(--muted);background:transparent;border:0;border-radius:999px;padding:6px 16px;cursor:pointer;min-height:32px}
.modebar button.on{background:#F5F7FA;color:#000}
body[data-mode="chat"] .stage,body[data-mode="chat"] .controls,body[data-mode="chat"] #heard{display:none}
body[data-mode="call"] #chatView{display:none}
#chatView{position:fixed;inset:0;display:flex;flex-direction:column;padding-top:calc(64px + env(safe-area-inset-top))}
#chatLog{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;padding:8px 16px 16px;display:flex;flex-direction:column;gap:14px;scrollbar-width:none}
#chatLog::-webkit-scrollbar{display:none}
.chatEmpty{margin:auto;text-align:center;color:var(--faint);font-size:14px;line-height:1.6;padding:0 32px}
.msg{max-width:88%;font-size:15px;line-height:1.5;overflow-wrap:anywhere;white-space:pre-wrap}
.msg.user{align-self:flex-end;background:#232A36;border-radius:20px 20px 6px 20px;padding:10px 14px}
.msg.agent{align-self:flex-start;color:#E8ECF3;padding:2px 2px}
.msg .steps{color:var(--faint);font-size:12.5px;line-height:1.6;margin-top:6px;white-space:pre-wrap}
.msg img.shot{display:block;width:min(78vw,330px);max-width:100%;height:auto;border-radius:14px;border:1px solid var(--line);margin-top:8px;cursor:zoom-in}
.filechip{display:inline-flex;align-items:center;gap:7px;background:rgba(255,255,255,.08);border:1px solid var(--line);border-radius:999px;padding:6px 11px;font-size:12.5px;color:#C7CEDA;margin-bottom:6px;max-width:100%}
.filechip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.filechip button{background:none;border:0;color:var(--muted);font-size:15px;cursor:pointer;padding:0 0 0 2px}
.msg a.dl{color:#7DD3FC;text-decoration:none;font-size:14px}
#chatApproval{align-self:stretch;background:var(--sheet);border:1px solid var(--line);border-radius:18px;padding:14px;display:none}
#chatApproval.open{display:block}
#chatApproval p{margin:0 0 12px;font-size:14px;color:#C7CEDA;line-height:1.5;overflow-wrap:anywhere}
.composerWrap{padding:8px 12px calc(12px + env(safe-area-inset-bottom))}
#attachRow{display:none;padding:0 4px 8px}
#attachRow.show{display:block}
.composer{display:flex;align-items:center;gap:2px;background:#171C25;border:1px solid var(--line);border-radius:26px;padding:6px 7px;min-height:52px}
.composer .iconbtn{width:38px;height:38px;flex:none}
.composer .iconbtn svg{width:20px;height:20px}
#chatInput{flex:1;min-width:0;height:26px;min-height:26px;margin:0;background:transparent;border:0;color:var(--text);font:inherit;font-size:16px;line-height:1.35;padding:2px 4px;resize:none;max-height:110px;outline:none}
#chatInput::placeholder{color:#8A94A6;opacity:1}
#chatSend{width:38px;height:38px;flex:none;border-radius:50%;border:0;background:#F5F7FA;color:#000;display:grid;place-items:center;cursor:pointer;padding:0}
#chatSend svg{width:18px;height:18px;stroke:#000000}
#chatSend:disabled{opacity:.35}
#chatMic.rec{color:#F87171}
#chatStop{display:none;width:38px;height:38px;flex:none;border-radius:50%;border:1px solid var(--line);background:rgba(255,255,255,.07);color:var(--text);place-items:center;cursor:pointer;padding:0}
#chatStop.show{display:grid}
#chatStop svg{width:15px;height:15px;fill:#FFFFFF}
#imgViewer{position:fixed;inset:0;background:rgba(0,0,0,.94);z-index:20;display:none;place-items:center;padding:16px}
#imgViewer.open{display:grid}
#imgViewer img{max-width:100%;max-height:100%;border-radius:10px}
@media (prefers-reduced-motion:reduce){.orb{animation:none!important}.sheet,.scrim,#heard{transition:none}}
</style></head><body data-state="idle" data-mode="chat">
<h1 class="sr">PC Agent Remote</h1>
<div class="top">
<div id="connPill" role="status" aria-label="Connection"><i></i><span id="connLabel">Connecting</span></div>
<div class="modebar" role="tablist" aria-label="Mode"><button id="modeChat" type="button" role="tab">Chat</button><button id="modeCall" type="button" role="tab">Call</button></div>
<button class="iconbtn" id="settingsBtn" type="button" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg></button>
</div>
<main class="stage" aria-label="Voice">
<div class="orbwrap" aria-hidden="true"><div class="orb"></div><i id="levelBar"></i></div>
<p id="stateLabel">Ready</p>
</main>
<main id="chatView" aria-label="Chat">
<div id="chatLog" aria-live="polite"></div>
<div class="composerWrap">
<div id="attachRow"><span class="filechip"><span id="attachName"></span><button id="attachRemove" type="button" aria-label="Remove attachment">&times;</button></span></div>
<div class="composer">
<label class="iconbtn" for="chatFile" aria-label="Attach file"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></label>
<input id="chatFile" type="file" class="sr">
<button class="iconbtn" id="screenBtn" type="button" aria-label="PC screen dekho"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20.5h6M12 16.5v4"/></svg></button>
<textarea id="chatInput" rows="1" placeholder="Message likho&hellip;" aria-label="Message"></textarea>
<button class="iconbtn" id="chatMic" type="button" aria-label="Bol kar likho"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg></button>
<button id="chatStop" type="button" aria-label="Stop task"><svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></button>
<button id="chatSend" type="button" aria-label="Send"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg></button>
</div></div>
</main>
<div id="imgViewer" role="dialog" aria-label="Screen image"><img id="imgViewerImg" alt="PC screen"></div>
<p id="heard" role="status" aria-live="polite"></p>
<p id="voiceDiag" role="status" aria-live="polite"></p>
<nav class="controls" aria-label="Controls">
<button class="ctl" id="kbBtn" type="button" aria-label="Type a command"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/></svg></button>
<button class="ctl" id="call" type="button" aria-label="Start or end call"><svg class="ic-mic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg><svg class="ic-end" viewBox="0 0 24 24" fill="#FFFFFF"><path d="M12 15.5c-4.9 0-9.4-2.3-12-6.1C1.6 6.6 4.4 4.6 7.3 4.6c.8 0 1.5.5 1.8 1.2l.9 2.1c.3.7 0 1.5-.6 1.9l-1.1.8a12.6 12.6 0 0 0 7.4 0l-1.1-.8c-.6-.4-.9-1.2-.6-1.9l.9-2.1c.3-.7 1-1.2 1.8-1.2 2.9 0 5.7 2 7.3 4.8-2.6 3.8-7.1 6.1-12 6.1Z" transform="rotate(135 12 12)"/></svg><span class="sr" id="callLabel">Start call</span></button>
<button class="ctl" id="stop" type="button" aria-label="Stop task"><svg class="ic-fill" viewBox="0 0 24 24" fill="#FFFFFF"><rect x="7" y="7" width="10" height="10" rx="2"/></svg></button>
</nav>
<div class="scrim" id="scrim"></div>
<section class="sheet" id="cmdSheet" aria-label="Command">
<div class="grab"></div>
<button class="btn" id="mic" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg><span id="micLabel">Hold karke bolo</span></button>
<textarea id="cmd" placeholder="Command likho&hellip;" aria-label="Type a command"></textarea>
<button class="btn primary" id="send" type="button">Send</button>
</section>
<section class="sheet" id="settingsSheet" aria-label="Settings">
<div class="grab"></div>
<h2>Settings</h2>
<div class="field"><label for="persona">Awaaz</label><select id="persona" aria-label="Awaaz"><option value="dost">Hannah awaaz</option><option value="jarvis">Daniel awaaz</option><option value="manager">Troy awaaz</option><option value="funny">Austin awaaz</option><option value="serious">Diana awaaz</option><option value="teacher">Autumn awaaz</option></select></div>
<div class="field"><label for="volume">Voice volume</label><div class="volrow"><input id="volume" type="range" min="0" max="100" step="5" value="100"><output id="volumeVal" for="volume">100%</output></div></div>
<button class="btn" id="interrupt" type="button">Rok do (interrupt)</button>
<label class="filepick"><span id="fileName">File choose karo (2 MB tak)</span><input id="file" type="file"></label>
<button class="btn" id="upload" type="button">Send file to PC</button>
<p class="small" id="filestatus" role="status" aria-live="polite"></p>
<div id="downloads" aria-label="Files from PC"></div>
<p class="small" id="status" role="status" aria-live="polite">Idle</p>
<p class="small" id="reply"></p>
<p class="small" id="steps"></p>
<p class="small" id="conn" role="status">Live connection check ho raha hai&hellip;</p>
<p class="small" id="quota">Quota: &hellip;</p>
<p class="small" id="latency" aria-label="Latency summary"></p>
<button class="btn" id="clearChat" type="button">Chat history saaf karo</button>
</section>
<section class="sheet" id="approval" role="alertdialog" aria-label="Approval needed">
<div class="grab"></div>
<h2>Approval chahiye</h2>
<p id="approvalText">Sensitive step hai. PC ko aage badhne doon?</p>
<div class="row"><button class="btn" id="no" type="button">No, roko</button><button class="btn primary" id="yes" type="button">Yes, karo</button></div>
</section>
<script>
const CODE = ${JSON.stringify(esc)} || new URLSearchParams(location.hash.slice(1)).get("code") || "";
try{history.replaceState(null,"",location.pathname)}catch{}
let queueId=null,timer=null,spokenQueueId=null;
let callOn=false,callStream=null,callBusy=false,callCtx=null;
let persona={id:"dost",name:"Hannah awaaz",rate:1.1,pitch:1.02,ack:"Theek hai yaar, kar raha hoon."};
let speechSeq=0,ws=null,wsRetry=1000,turn={},audioEl=null,audioUnlocked=false,volume=1,pcOnline=null;
/* voiceGen: Stop/End-call increments it; any transcription or command
   captured under an older generation is discarded, never queued. */
let voiceGen=0,echoGuardUntil=0,playCtx=null,playGain=null,playSource=null,lastVoiceDiag="";
function voiceDiag(msg){lastVoiceDiag=msg;const el=$("voiceDiag");if(el)el.textContent=msg;try{console.log("[pc-agent voice]",msg)}catch{}}
const $=(id)=>document.getElementById(id);
const STATES={idle:"Ready",listening:"Sun raha hoon",thinking:"Soch raha hoon",speaking:"Bol raha hoon",error:"Masla hai"};
let heardTimer=null;
function showLine(msg){const h=$("heard");h.textContent=msg;h.classList.add("show");clearTimeout(heardTimer);heardTimer=setTimeout(()=>h.classList.remove("show"),7000)}
function setState(s,msg){document.body.dataset.state=s;$("stateLabel").textContent=STATES[s]||s;if(msg)showLine(msg)}
async function api(path,opts){opts=opts||{};opts.headers={...(opts.headers||{}),"X-Remote-Code":CODE};const r=await fetch(path,opts);const t=await r.text();try{return JSON.parse(t)}catch{return{ok:false,error:t.slice(0,200)}}}
function mark(k){turn[k]=performance.now();renderLatency()}
function renderLatency(){
 const pairs=[["mic_end","upload_start","Upload tayyar"],["upload_start","stt_done","Sunna/STT"],["stt_done","queued","Queue"],["queued","reply_seen","PC + Brain"],["tts_start","playback_start","Awaaz shuru"]];
 const lines=pairs.filter(([a,b])=>turn[a]&&turn[b]).map(([a,b,label])=>label+": "+Math.max(0,Math.round(turn[b]-turn[a]))+" ms");
 if(turn.server_stt_ms)lines.push("Server STT: "+turn.server_stt_ms+" ms");
 if(turn.server_tts_ms)lines.push("Server TTS: "+turn.server_tts_ms+" ms");
 if(turn.brain_ms)lines.push("Brain: "+turn.brain_ms+" ms");
 if(lines.length)$("latency").textContent="Waqt / latency\\n"+lines.join("\\n");
}
function splitSentences(text){
 const clean=String(text||"").split(/[ \\t\\r\\n]+/).join(" ").trim();if(!clean)return[];
 const parts=clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[clean];const out=[];
 for(let part of parts){part=part.trim();while(part.length>180){let cut=part.lastIndexOf(" ",180);if(cut<80)cut=180;out.push(part.slice(0,cut).trim());part=part.slice(cut).trim()}
  if(!part)continue;
  if(out.length&&out[out.length-1].length+1+part.length<=180)out[out.length-1]+=" "+part;else out.push(part)}
 /* Pehla chunk chhota: pehli awaaz jaldi shuru ho, baaki peeche
    parallel fetch hotay rehte hain. */
 if(out.length>1&&out[0].length>90){let cut=out[0].lastIndexOf(" ",90);if(cut<40)cut=90;out.splice(0,1,out[0].slice(0,cut).trim(),out[0].slice(cut).trim())}
 return out.filter(Boolean);
}
/* One reusable audio element, unlocked inside the first user tap.
   Mobile browsers block playback that is not tied to a gesture, and a
   fresh Audio() per sentence loses that unlock on iOS. */
function ensureAudio(){
 if(!audioEl){audioEl=new Audio();audioEl.playsInline=true;audioEl.preload="auto"}
 audioEl.volume=volume;return audioEl;
}
async function unlockAudio(){
 ensureAudio();
 try{
  if(!playCtx){const AC=window.AudioContext||window.webkitAudioContext;if(AC){playCtx=new AC();playGain=playCtx.createGain();playGain.gain.value=volume;playGain.connect(playCtx.destination)}}
  if(playCtx&&playCtx.state==="suspended")await playCtx.resume();
  if(playCtx){const b=playCtx.createBuffer(1,1,22050),src=playCtx.createBufferSource();src.buffer=b;src.connect(playGain);src.start(0)}
 }catch(err){voiceDiag("Audio unlock masla: "+(err&&err.name||err))}
 if("speechSynthesis" in window){try{speechSynthesis.getVoices()}catch{}}
 if(audioUnlocked)return;
 try{
  audioEl.src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  await audioEl.play();audioEl.pause();audioEl.removeAttribute("src");audioUnlocked=true;
 }catch(err){voiceDiag("Audio element unlock nahi hua: "+(err&&err.name||err)+" \u2014 dobara tap karo")}
}
function stopSpeech(){
 speechSeq++;echoGuardUntil=Date.now()+600;
 if(audioEl){try{audioEl.pause()}catch{}}
 if(playSource){try{playSource.onended=null;playSource.stop()}catch{}playSource=null}
 if("speechSynthesis" in window)speechSynthesis.cancel();
 if(document.body.dataset.state==="speaking")setState(callOn?"listening":"idle");
}
function cancelPendingVoice(){voiceGen++;stopSpeech();if(queueId)spokenQueueId=queueId}
function isGratitude(t){return /^(thank(s| you)( so much| yaar| dost)?|shukriya( yaar)?|bohat shukriya|thanks yaar)[.!]*$/i.test(String(t||"").trim())}
async function speak(text){
 const seq=++speechSeq;const sentences=splitSentences(text);if(!sentences.length)return true;
 setState("speaking");
 let next=fetchSentence(sentences[0]);let spoke=false,diag="";
 for(let i=0;i<sentences.length;i++){
   if(seq!==speechSeq)return false;
   const item=await next;
   if(i+1<sentences.length)next=fetchSentence(sentences[i+1]);
   if(seq!==speechSeq)return false;
   if(item&&item.blob){diag="Server awaaz mili ("+item.blob.size+" bytes, "+(item.ms||"?")+" ms)";
     if(await playBlob(item.blob,seq)){spoke=true;diag+=" \u00b7 chal gayi"}
     /* Audio file aa gayi lekin play nahi hui (autoplay/decode):
        khamoshi ki jagah browser awaaz bolo. */
     else{diag+=" \u00b7 play nahi hui";
       if(seq===speechSeq&&await speakBrowser(sentences[i],seq)){spoke=true;diag+=" \u00b7 browser awaaz chali"}}}
   else{diag="Server awaaz nahi mili: "+((item&&item.error)||"unknown");
     if(await speakBrowser(sentences[i],seq)){spoke=true;diag+=" \u00b7 browser awaaz chali"}
     else diag+=" \u00b7 browser awaaz bhi nahi chali"}
 }
 if(seq===speechSeq){echoGuardUntil=Date.now()+900;setState(callOn?"listening":"idle",spoke?undefined:"Awaaz nahi chal saki \\u2014 jawab upar likha hai. Volume aur silent mode check karo.")}
 if(seq===speechSeq)voiceDiag(diag+" \u00b7 volume "+Math.round(volume*100)+"%");
 if(seq===speechSeq&&!spoke)setState("error","Awaaz nahi chal saki \\u2014 "+diag+". Jawab upar likha hai.");
 return spoke;
}
async function fetchSentence(text){
 try{
  if(!turn.tts_start)mark("tts_start");
  const ctl=new AbortController();const killer=setTimeout(()=>ctl.abort(),12000);
  const r=await fetch("/remote/tts",{method:"POST",signal:ctl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,text,persona:persona.id})}).finally(()=>clearTimeout(killer));
  const ms=Number(r.headers.get("x-pc-agent-tts-ms")||0);if(ms){turn.server_tts_ms=ms;renderLatency()}
  if(!r.ok){let d={};try{d=await r.json()}catch{}
   return{error:"HTTP "+r.status+(d.provider_status?" (provider "+d.provider_status+(d.provider_status===429?", quota/rate limit":"")+")":"")+(d.error?" "+d.error:"")}}
  const blob=await r.blob();if(!blob.size)return{error:"khaali audio"};
  return{blob,ms};
 }catch(err){return{error:"network/timeout: "+(err&&err.name||err)}}
}
async function playBlob(blob,seq){
 /* WebAudio pehle: mic khula ho to HTMLAudioElement aksar earpiece/
    communication route par chala jata hai aur awaaz ghayab lagti hai.
    Gesture mein unlock hua shared context ye masla nahi karta. */
 try{
  if(!playCtx)await unlockAudio();
  if(playCtx){
   if(playCtx.state==="suspended")await playCtx.resume();
   const buf=await blob.arrayBuffer();
   const decoded=await playCtx.decodeAudioData(buf.slice(0));
   if(seq!==speechSeq)return false;
   return await new Promise(resolve=>{
    const src=playCtx.createBufferSource();src.buffer=decoded;
    src.playbackRate.value=persona.rate||1.08;
    if(playGain)playGain.gain.value=volume;
    src.connect(playGain||playCtx.destination);playSource=src;
    let done=false;const finish=(ok)=>{if(done)return;done=true;if(playSource===src)playSource=null;resolve(ok&&seq===speechSeq)};
    src.onended=()=>finish(true);
    if(!turn.playback_start)mark("playback_start");
    try{src.start(0)}catch{finish(false)}
    setTimeout(()=>finish(false),45000);
   });
  }
 }catch(err){voiceDiag("WebAudio play masla: "+(err&&err.name||err)+" \u2014 doosra tareeqa try kar raha hoon")}
 return new Promise(resolve=>{
  const url=URL.createObjectURL(blob);const audio=ensureAudio();
  let done=false;const finish=(ok)=>{if(done)return;done=true;URL.revokeObjectURL(url);resolve(ok&&seq===speechSeq)};
  audio.onplaying=()=>{if(!turn.playback_start)mark("playback_start")};
  audio.onended=()=>finish(true);audio.onerror=()=>finish(false);
  audio.src=url;audio.volume=volume;audio.playbackRate=persona.rate||1.08;try{audio.preservesPitch=true}catch{}
  audio.play().catch(()=>finish(false));
  setTimeout(()=>finish(false),45000);
 });
}
function pickVoice(){
 if(!("speechSynthesis" in window))return null;
 const voices=speechSynthesis.getVoices();
 return voices.find(x=>/en[-_]/i.test(x.lang)&&/natural|neural|google|microsoft/i.test(x.name))
   ||voices.find(x=>/en[-_]/i.test(x.lang))||voices[0]||null;
}
if("speechSynthesis" in window)speechSynthesis.onvoiceschanged=()=>pickVoice();
function speakBrowser(text,seq){
 return new Promise(resolve=>{
  if(seq!==speechSeq||!("speechSynthesis" in window)){resolve(false);return}
  const u=new SpeechSynthesisUtterance(text);u.lang="en-US";u.rate=persona.rate||1;u.pitch=persona.pitch||1;u.volume=volume;
  const v=pickVoice();if(v)u.voice=v;
  let done=false;const finish=(ok)=>{if(done)return;done=true;resolve(ok&&seq===speechSeq)};
  let started=false;
  u.onstart=()=>{started=true;if(!turn.playback_start)mark("playback_start")};
  setTimeout(()=>{if(!started)finish(false)},2500);
  u.onend=()=>finish(true);u.onerror=()=>finish(false);
  speechSynthesis.speak(u);
  /* Chrome can stall long utterances; resume nudges it along. */
  const nudge=setInterval(()=>{if(done){clearInterval(nudge);return}try{speechSynthesis.resume()}catch{}},5000);
  setTimeout(()=>finish(false),Math.max(6000,text.length*160));
 });
}
function connectWs(){
 try{
  const proto=location.protocol==="https:"?"wss:":"ws:";
  ws=new WebSocket(proto+"//"+location.host+"/remote/ws",["pc-agent",CODE]);
  ws.onopen=()=>{wsRetry=1000;$("conn").textContent="Live connection on hai. PC status yahin milega.";ws.send(JSON.stringify({type:"ping",at:Date.now()}))};
  ws.onmessage=(ev)=>{let d={};try{d=JSON.parse(ev.data)}catch{};
   if(d.type==="hello"||d.type==="pc_status"){pcOnline=!!(d.pc_online||d.online);$("connLabel").textContent=pcOnline?"Live":"PC offline";$("connPill").classList.toggle("live",pcOnline);$("conn").textContent=pcOnline?"PC live connected hai.":"Phone live hai, PC abhi connected nahi. PC par PC Agent app khula rakho."}
   if(d.type==="queue_status"&&String(d.queue_id)===String(queueId)){$("status").textContent="Queue: "+d.status;poll()}
   if(d.type==="report")poll();
   if(d.type==="approval"&&String(d.queue_id)===String(queueId))poll();
   if(d.type==="persona"&&d.persona)applyPersona(d.persona,false);
   if(d.type==="latency"&&d.timings){Object.assign(turn,d.timings);renderLatency()}
  };
  ws.onclose=()=>{$("connLabel").textContent="Reconnecting";$("connPill").classList.remove("live");$("conn").textContent="Live connection band, dobara jor raha hoon\\u2026";setTimeout(connectWs,wsRetry);wsRetry=Math.min(15000,wsRetry*2)};
  ws.onerror=()=>{try{ws.close()}catch{}};
 }catch{setTimeout(connectWs,wsRetry)}
}
setInterval(()=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify({type:"ping",at:Date.now()}))},20000);
function applyPersona(p,announce=true){persona={...persona,...p};$("persona").value=persona.id;try{localStorage.setItem("pcAgentPersona",persona.id)}catch{}if(announce)$("heard").textContent=persona.name+" on hai."}
async function loadPersona(){
 let saved=null;try{saved=localStorage.getItem("pcAgentPersona")}catch{}
 const d=await api("/remote/persona");
 if(d.ok&&d.persona)applyPersona(d.persona,false);
 if(saved&&saved!==persona.id){const r=await api("/remote/persona",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,persona:saved})});if(r.ok)applyPersona(r.persona,false)}
}
$("persona").addEventListener("change",async()=>{await unlockAudio();const id=$("persona").value;const d=await api("/remote/persona",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,persona:id})});if(d.ok){applyPersona(d.persona);speak(persona.ack)}else setState("error","Awaaz change nahi hui.")});
function micError(err){
 if(err&&err.name==="NotAllowedError")return "Mic permission band hai. Browser ki site settings mein Microphone ko Allow karo, phir dobara try karo.";
 if(err&&err.name==="NotFoundError")return "Mic nahi mila. Headset ya phone ka mic check karo.";
 if(err&&err.name==="NotReadableError")return "Mic kisi aur app mein busy hai. Woh app band karke dobara try karo.";
 return "Mic nahi khula: "+(err&&err.message||err);
}
async function openMic(){
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error("Is browser mein mic support nahi. Chrome ya Safari ka naya version use karo.");
 return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false,channelCount:1}});
}
/* Hold to talk */
let media=null,micChunks=[],recStart=0,micHeld=false,micStarting=false,holdCancel=false;
async function startHold(){
 if(micStarting||media)return;micStarting=true;stopSpeech();await unlockAudio();
 try{
  const stream=await openMic();
  if(!micHeld){stream.getTracks().forEach(t=>t.stop());return}
  micChunks=[];recStart=Date.now();holdCancel=false;
  const types=["audio/webm;codecs=opus","audio/webm","audio/mp4;codecs=mp4a.40.2","audio/mp4","audio/ogg;codecs=opus"];
  const mimeType=types.find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t))||"";
  media=mimeType?new MediaRecorder(stream,{mimeType,audioBitsPerSecond:64000}):new MediaRecorder(stream);
  media.ondataavailable=ev=>{if(ev.data&&ev.data.size)micChunks.push(ev.data)};
  media.onstop=async()=>{
   stream.getTracks().forEach(t=>t.stop());
   const heldMs=Date.now()-recStart,type=media.mimeType||mimeType||"audio/webm";
   const blob=new Blob(micChunks,{type});media=null;
   if(holdCancel){holdCancel=false;$("mic").classList.remove("rec");$("micLabel").textContent="Hold karke bolo";return}
   $("mic").classList.remove("rec");$("micLabel").textContent="Hold karke bolo";
   if(heldMs<600||blob.size<1200){setState(callOn?"listening":"idle","Bohat chhoti recording thi. Button dabaye rakho aur phir bolo.");return}
   turn={};mark("mic_end");mark("upload_start");setState("thinking","Sun liya, samajh raha hoon\\u2026");
   const d=await transcribeBlob(blob,type,heldMs/1000);mark("stt_done");
   if(d.ok&&(d.text||"").trim()){$("cmd").value=d.text.trim();setState("idle","Suna: "+d.text.trim()+" \\u2014 Send dabao, ya dobara bolo.")}
   else if(d.ok)setState("error","Kuch suna nahi. Thoda zor se aur saaf bolo, ya command likh do.");
   else setState("error","Transcribe nahi hua: "+(d.error||"error")+" \\u2014 dobara try karo.");
  };
  media.start(250);
  $("mic").classList.add("rec");$("micLabel").textContent="Sun raha hoon\\u2026 chhoro jab ho jaye";setState("listening","Bolo, main sun raha hoon.");
 }catch(err){setState("error",micError(err))}
 micStarting=false;
}
function endHold(discard){
 micHeld=false;if(discard&&media)holdCancel=true;
 if(media&&media.state!=="inactive")media.stop();
 else{$("mic").classList.remove("rec");$("micLabel").textContent="Hold karke bolo"}
}
$("mic").addEventListener("pointerdown",e=>{e.preventDefault();try{$("mic").setPointerCapture(e.pointerId)}catch{}micHeld=true;startHold()});
$("mic").addEventListener("pointerup",()=>endHold(false));
$("mic").addEventListener("pointercancel",()=>endHold(true));
$("send").addEventListener("click",async()=>{
 await unlockAudio();closeSheets();
 const command=$("cmd").value.trim();if(!command){$("status").textContent="Pehle command likho ya bolo.";return}
 turn={};mark("stt_done");setState("thinking","PC ko bhej raha hoon\\u2026");
 try{await queueCommand(command)}catch(err){setState("error",err.message);return}
 if(timer)clearInterval(timer);timer=setInterval(poll,3000);poll();
});
$("stop").addEventListener("click",async()=>{cancelPendingVoice();if(timer)clearInterval(timer);if(queueId){try{await api("/remote/stop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:queueId})})}catch{}}$("status").textContent="Rok diya \u2014 pending awaaz aur kaam dono cancel.";setState(callOn?"listening":"idle")});
async function queueCommand(command){
 $("status").textContent="Bhej raha hoon\\u2026";
 const d=await api("/remote/command",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,command,persona:persona.id})});
 if(!d.ok)throw new Error(d.error||"Command nahi gaya");
 queueId=d.queue_id;spokenQueueId=null;mark("queued");
 if(typeof addChatMsg==="function"&&!chatSuppress&&command!=="__pc_agent_screen__"){addChatMsg("user",command);agentMsgFor(queueId);chatQueueId=queueId;$("chatStop").classList.add("show")}
 if(d.persona)applyPersona(d.persona,false);
 $("status").textContent="PC ke paas gaya \\u2014 kaam shuru ho raha hai.";
 return d;
}
async function approve(val){
 $("yes").disabled=true;$("no").disabled=true;
 const d=await api("/remote/approve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:queueId,approved:val})});
 $("yes").disabled=false;$("no").disabled=false;
 $("status").textContent=d.ok?(val?"Approved \\u2014 PC aage badhega.":"Denied \\u2014 PC rukega."):"Approval fail: "+(d.error||"error");
 if(d.ok){$("approval").classList.remove("open");const ca=$("chatApproval");if(ca)ca.classList.remove("open");$("scrim").classList.remove("open")}
}
$("yes").addEventListener("click",()=>approve(true));$("no").addEventListener("click",()=>approve(false));
async function poll(){
 if(!queueId)return false;
 const d=await api("/remote/status?queue_id="+queueId);
 if(!d.ok){$("status").textContent="Status error: "+(d.error||"error");return false}
 if(d.quota)$("quota").textContent="Quota aaj \\u2014 Brain: "+d.quota.brain_requests+" / "+d.quota.brain_limit+" (baaki "+d.quota.brain_remaining+"), voice: "+d.quota.voice_seconds+"s";
 const q=d.queue||{},t=d.task||{};let rep=null;
 $("status").textContent="Queue: "+(q.status||"?")+(t.status?" \\u2014 Task: "+t.status:"");
 if(t.report){
  try{
   rep=JSON.parse(t.report);
   if(rep.timings){if(rep.timings.brain_ms)turn.brain_ms=rep.timings.brain_ms;renderLatency()}
   if(rep.reply){$("reply").textContent="PC Agent: "+rep.reply;showLine(rep.reply)}
   const done=(rep.steps_done||[]).map(s=>"\\u2713 "+s.action+": "+s.detail).join("\\n");
   const fail=(rep.failures||[]).map(f=>"\\u2717 "+JSON.stringify(f)).join("\\n");
   $("steps").textContent=[done,fail].filter(Boolean).join("\\n");
   if(rep.reply&&t.status==="done"&&spokenQueueId!==queueId){spokenQueueId=queueId;mark("reply_seen");await speak(rep.reply)}
  }catch{$("reply").textContent=t.report}
 }
 if(d.needs_approval&&q.command)$("approvalText").textContent="Command: "+q.command+" \\u2014 sensitive step hai. PC ko aage badhne doon?";
 $("approval").classList.toggle("open",!!d.needs_approval);
 $("scrim").classList.toggle("open",!!d.needs_approval&&document.body.dataset.mode==="call");
 if(typeof syncChat==="function")syncChat(d,q,t,rep);
 const finished=["done","failed","stopped"].includes(t.status)||["done","failed","stopped"].includes(q.status);
 if(finished&&timer)clearInterval(timer);
 if(finished&&document.body.dataset.state==="thinking")setState(callOn?"listening":"idle");
 return finished;
}
async function sendCommand(command,gen){
 if(gen!==undefined&&(gen!==voiceGen||!callOn))return;
 await queueCommand(command);setState("thinking","PC kaam kar raha hai\\u2026");
 while(callOn&&(gen===undefined||gen===voiceGen)){if(await poll())return;await new Promise(r=>setTimeout(r,800))}
}
async function transcribeBlob(blob,type,seconds,mode){
 const ext=type.includes("mp4")?"m4a":type.includes("ogg")?"ogg":type.includes("wav")?"wav":"webm";
 const fd=new FormData();fd.append("code",CODE);fd.append("audio",blob,"audio."+ext);fd.append("seconds",String(Math.max(0.1,seconds)));fd.append("mode",mode||"");
 const d=await api("/remote/stt",{method:"POST",body:fd});
 if(d.timings&&d.timings.stt_ms){turn.server_stt_ms=d.timings.stt_ms;renderLatency()}
 if(d.quota)$("quota").textContent="Quota aaj \\u2014 Brain: "+d.quota.brain_requests+" / "+d.quota.brain_limit+" (baaki "+d.quota.brain_remaining+"), voice: "+d.quota.voice_seconds+"s";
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
/* Call loop: energy VAD with adaptive noise floor.
   Silence window is 0.75s so a natural pause does not cut the sentence,
   pre-roll keeps the first syllable, and barge-in needs sustained
   speech above a higher threshold so the agent's own voice (echo)
   does not interrupt itself. No simultaneous SpeechRecognition: on
   mobile it fights getUserMedia for the mic and only understands
   en-US, which broke Roman Urdu turns. */
async function callLoop(){
 const ctx=new(window.AudioContext||window.webkitAudioContext)();callCtx=ctx;await ctx.resume();
 const source=ctx.createMediaStreamSource(callStream),processor=ctx.createScriptProcessor(4096,1,1);
 const silent=ctx.createGain();silent.gain.value=0;source.connect(processor);processor.connect(silent);silent.connect(ctx.destination);
 let ring=[],ringSamples=0,speaking=false,speechSamples=[],lastVoice=0,speechStarted=0,noise=.004,bargeFrames=0,triggerFrames=0,voicedMs=0,seenGen=voiceGen;
 processor.onaudioprocess=async(e)=>{
  if(!callOn||document.body.dataset.mode!=="call")return;
  if(seenGen!==voiceGen){seenGen=voiceGen;speaking=false;speechSamples=[];ring=[];ringSamples=0;voicedMs=0;triggerFrames=0;bargeFrames=0}
  const input=e.inputBuffer.getChannelData(0),now=Date.now(),frameMs=input.length/ctx.sampleRate*1000;
  let sum=0,peak=0;for(const x of input){sum+=x*x;const a=Math.abs(x);if(a>peak)peak=a}
  const rms=Math.sqrt(sum/input.length);
  $("levelBar").style.width=Math.min(100,Math.round(rms*420))+"%";
  const agentSpeaking=document.body.dataset.state==="speaking";
  /* Speaker ki awaaz mic tak wapas aati hai (echo). Agent bol raha ho
     to sirf boht tez aur musalsal awaaz barge-in hai, warna agent
     apni hi awaaz sun kar khud ko rok deta tha aur awaaz ghayab
     ho jati thi. Rokne ke liye Stop/interrupt button hamesha hai. */
  const threshold=agentSpeaking?Math.max(.10,noise*12):Math.max(.01,noise*2.6);
  if(!speaking){
   ring.push(new Float32Array(input));ringSamples+=input.length;
   while(ringSamples>ctx.sampleRate*.45&&ring.length>1){ringSamples-=ring[0].length;ring.shift()}
   if(rms<threshold&&!agentSpeaking)noise=noise*.97+rms*.03;
   if(rms>threshold&&now>=echoGuardUntil){
    triggerFrames++;
    if(agentSpeaking){bargeFrames++;if(bargeFrames<12)return;stopSpeech()}
    if(triggerFrames<2)return;
    bargeFrames=0;triggerFrames=0;speaking=true;speechStarted=now;lastVoice=now;voicedMs=2*frameMs;
    /* Barge-in: drop the pre-roll, it holds the agent's own voice. */
    speechSamples=agentSpeaking?[]:ring.slice();ring=[];ringSamples=0;
    setState("listening","Bolo, sun raha hoon\\u2026");
   }else{bargeFrames=0;triggerFrames=0}
   return;
  }
  speechSamples.push(new Float32Array(input));
  if(rms>threshold*.8){lastVoice=now;voicedMs+=frameMs}
  const done=now-lastVoice>750&&now-speechStarted>600;
  const tooLong=now-speechStarted>30000;
  if(!done&&!tooLong)return;
  speaking=false;
  const chunks=speechSamples;speechSamples=[];ring=[];ringSamples=0;
  /* Mostly-silence segment (a click, a cough, echo tail): never send
     it to Whisper, that is where "Thank you" hallucinations come from. */
  if(voicedMs<250){voicedMs=0;return}
  voicedMs=0;
  if(callBusy){voiceDiag("Pehla jawab abhi aa raha hai \u2014 ye baat nahi bheji, dobara bolo");setState("thinking","Ek minute, pehla jawab aa raha hai\u2026");return}callBusy=true;turn={};mark("mic_end");
  const gen=voiceGen;
  try{
   let total=0;for(const c of chunks)total+=c.length;
   const merged=new Float32Array(total);let off=0;for(const c of chunks){merged.set(c,off);off+=c.length}
   /* Aakhri khamoshi kaat do (sirf 200ms rakho): upload aur STT tez. */
   const keep=Math.max(0,merged.length-Math.floor(ctx.sampleRate*.55));
   const pcm=downsample(merged.slice(0,keep),ctx.sampleRate,16000),blob=encodeWav(pcm,16000),seconds=pcm.length/16000;
   mark("upload_start");setState("thinking","Samajh raha hoon\\u2026");
   const d=await transcribeBlob(blob,"audio/wav",seconds,"call");mark("stt_done");
   if(gen!==voiceGen||!callOn){/* Stop/End during transcription: discard, queue nothing */}
   else if(!d.ok)setState("error","Transcribe nahi hua: "+(d.error||"error")+" \\u2014 dobara bolo.");
   else if(d.suspect||!(d.text||"").trim()){
    /* Silence/noise hallucination: stay listening, send nothing. */
    setState("listening","Bolo, sun raha hoon\\u2026");
   }
   else if(isGratitude(d.text)){
    /* Real thanks: dost jawab, PC par koi action nahi. */
    $("cmd").value=d.text.trim();await speak("Koi baat nahi yaar, hamesha hazir hoon.");
    if(callOn)setState("listening","Bolo, sun raha hoon\\u2026");
   }
   else{
    const text=d.text.trim();$("cmd").value=text;setState("thinking","Suna: "+text);
    await sendCommand(text,gen);
    if(callOn&&gen===voiceGen&&document.body.dataset.state!=="error")setState("listening","Bolo, sun raha hoon\\u2026");
   }
  }catch(err){setState("error","Call error: "+err.message)}
  callBusy=false;
 };
 while(callOn&&document.body.dataset.mode==="call")await new Promise(r=>setTimeout(r,400));
 $("levelBar").style.width="0%";
 try{processor.disconnect();source.disconnect();await ctx.close()}catch{}
 if(callCtx===ctx)callCtx=null;
}
/* Call asal mein band: pending awaaz/command cancel (voiceGen),
   mic tracks stop, audio context band. Chat section mein ya page
   background mein jaate hi yehi chalta hai, background listening
   bilkul nahi. PC par chal raha kaam nahi rukta, woh chat mein
   nazar aayega; rokna ho to Stop hai. */
function endCall(msg){
 const wasOn=callOn||!!callStream;
 cancelPendingVoice();callOn=false;callBusy=false;
 if(callStream){callStream.getTracks().forEach(t=>t.stop());callStream=null}
 if(callCtx){const c=callCtx;callCtx=null;try{c.close()}catch{}}
 $("levelBar").style.width="0%";
 $("callLabel").textContent="Start call";$("call").classList.remove("on");
 if(wasOn)setState("idle",msg||"Call khatam, mic band hai.");
 return wasOn;
}
function stopChatRecording(discard){
 if(chatRec&&chatRec.state!=="inactive"){if(discard)chatRecCancel=true;chatRec.stop()}
}
$("call").addEventListener("click",async()=>{
 await unlockAudio();
 if(callOn){endCall("Call khatam, mic band hai. Dobara start kar sakte ho.");return}
 /* Volume slider scroll karte hue 0 ho gaya ho to call par awaaz
    ghayab lagti hai. Call shuru karna sunne ki niyat hai, is liye
    volume wapas 100% kar do aur saaf bata do. */
 if(volume<0.2){volume=1;if(playGain)playGain.gain.value=1;$("volume").value=100;$("volumeVal").textContent="100%";try{localStorage.setItem("pcAgentVolume","100")}catch{}}
 try{
  setState("thinking","Mic khol raha hoon\\u2026");
  callStream=await openMic();
  callOn=true;$("callLabel").textContent="End call";$("call").classList.add("on");
  const track=callStream.getAudioTracks()[0],settings=track&&track.getSettings?track.getSettings():{};
  $("conn").textContent="Mic ready"+(settings.echoCancellation?" \\u00B7 echo cancel on":"")+(settings.noiseSuppression?" \\u00B7 noise cancel on":"")+". Live connection "+(ws&&ws.readyState===1?"on hai.":"jor raha hai\\u2026");
  setState("listening","Call on hai \\u2014 bolo, main sun raha hoon.");
  callLoop();
  speak("Haan yaar, sun raha hoon.");
 }catch(err){
  callOn=false;$("callLabel").textContent="Start call";$("call").classList.remove("on");
  setState("error",micError(err));
 }
});
$("interrupt").addEventListener("click",()=>{cancelPendingVoice();setState(callOn?"listening":"idle","Rok diya \\u2014 bolo, main sun raha hoon.")});
$("upload").addEventListener("click",async()=>{
 const f=$("file").files[0];if(!f){$("filestatus").textContent="Pehle file choose karo.";return}
 if(f.size>2*1024*1024){$("filestatus").textContent="File 2 MB se chhoti rakho.";return}
 $("upload").disabled=true;$("filestatus").textContent="Bhej raha hoon\\u2026";
 try{
  const buf=new Uint8Array(await f.arrayBuffer());let bin="";const CH=32768;
  for(let i=0;i<buf.length;i+=CH)bin+=String.fromCharCode.apply(null,buf.subarray(i,i+CH));
  const d=await api("/remote/file",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,name:f.name,data:btoa(bin)})});
  $("filestatus").textContent=d.ok?"File PC ko bhej di. PC app Downloads/PC Agent Inbox mein save karegi.":("File nahi gayi: "+(d.error||"error"));
 }catch(err){$("filestatus").textContent="File nahi gayi: "+err.message}
 $("upload").disabled=false;
});
async function loadDownloads(){const d=await api("/remote/files");if(!d.ok)return;
 $("downloads").innerHTML="";
 if(downloadsBaseline===null){downloadsBaseline=new Set((d.files||[]).map(f=>String(f.id)))}
 else if(typeof addChatMsg==="function"){(d.files||[]).slice().reverse().forEach(f=>{
   if(!downloadsBaseline.has(String(f.id))&&!chatMsgs.some(x=>x.file&&String(x.file.id)===String(f.id))){
    downloadsBaseline.add(String(f.id));
    addChatMsg("agent",isImageName(f.name)?"PC se tasveer aayi hai:":"PC se file aayi hai:",{id:f.id,name:f.name,kind:isImageName(f.name)?"image":"file"});
   }})}
 (d.files||[]).forEach(f=>{const a=document.createElement("a");a.href="#";a.textContent=f.name;a.onclick=async(e)=>{e.preventDefault();const r=await fetch("/remote/file/download?id="+encodeURIComponent(f.id),{headers:{"X-Remote-Code":CODE}});if(!r.ok)return;const u=URL.createObjectURL(await r.blob());const t=document.createElement("a");t.href=u;t.download=f.name;t.click();setTimeout(()=>URL.revokeObjectURL(u),5000)};$("downloads").appendChild(a)})}
try{const savedVol=localStorage.getItem("pcAgentVolume");if(savedVol!==null){$("volume").value=savedVol;volume=Number(savedVol)/100;$("volumeVal").textContent=savedVol+"%"}}catch{}
$("volume").addEventListener("input",()=>{volume=Number($("volume").value)/100;$("volumeVal").textContent=$("volume").value+"%";if(audioEl)audioEl.volume=volume;if(playGain)playGain.gain.value=volume;try{localStorage.setItem("pcAgentVolume",$("volume").value)}catch{}});
$("file").addEventListener("change",()=>{const f=$("file").files[0];$("fileName").textContent=f?f.name:"File choose karo (2 MB tak)"});
document.addEventListener("visibilitychange",()=>{if(document.hidden){endCall("Page background mein gaya, call aur mic band kar diye.");stopChatRecording(true);endHold(true)}});
function closeSheets(){document.querySelectorAll(".sheet.open").forEach(s=>{if(s.id!=="approval")s.classList.remove("open")});if(!$("approval").classList.contains("open"))$("scrim").classList.remove("open")}
function openSheet(id){closeSheets();$(id).classList.add("open");$("scrim").classList.add("open")}
$("kbBtn").addEventListener("click",()=>{unlockAudio();openSheet("cmdSheet");setTimeout(()=>$("cmd").focus(),350)});
$("settingsBtn").addEventListener("click",()=>openSheet("settingsSheet"));
$("scrim").addEventListener("click",closeSheets);
/* ---- v4 Chat mode (Call mode above is the orb screen) ---- */
let chatMsgs=[],chatQueueId=null,chatSuppress=false,attachFile=null,chatRec=null,chatRecChunks=[],downloadsBaseline=null,chatRecCancel=false;
const NL=String.fromCharCode(10);
function saveChat(){try{localStorage.setItem("pcAgentChatV1",JSON.stringify(chatMsgs.slice(-60)))}catch{}}
function loadChat(){try{chatMsgs=JSON.parse(localStorage.getItem("pcAgentChatV1")||"[]")}catch{chatMsgs=[]}if(!Array.isArray(chatMsgs))chatMsgs=[]}
function isImageName(n){return /\.(png|jpe?g|gif|webp)$/i.test(String(n||""))}
async function fetchFileBlob(id){const r=await fetch("/remote/file/download?id="+encodeURIComponent(id),{headers:{"X-Remote-Code":CODE}});if(!r.ok)throw new Error("file "+r.status);return r.blob()}
function renderMsg(m){
 const log=$("chatLog");const div=document.createElement("div");div.className="msg "+m.role;
 if(m.file){const chip=document.createElement("span");chip.className="filechip";const sp=document.createElement("span");sp.textContent=m.file.name;chip.appendChild(sp);div.appendChild(chip);div.appendChild(document.createElement("br"))}
 if(m.text){const t=document.createElement("span");t.textContent=m.text;div.appendChild(t)}
 if(m.steps){const st=document.createElement("div");st.className="steps";st.textContent=m.steps;div.appendChild(st)}
 if(m.file&&m.file.id&&(m.file.kind==="screenshot"||isImageName(m.file.name))){
  const img=document.createElement("img");img.className="shot";img.alt=m.file.name;
  img.addEventListener("click",()=>{$("imgViewerImg").src=img.src;$("imgViewer").classList.add("open")});
  div.appendChild(img);
  fetchFileBlob(m.file.id).then(b=>{img.src=URL.createObjectURL(b)}).catch(()=>{img.remove()});
 }else if(m.file&&m.file.id){
  const a=document.createElement("a");a.className="dl";a.href="#";a.textContent="Download: "+m.file.name;
  a.addEventListener("click",async e=>{e.preventDefault();try{const u=URL.createObjectURL(await fetchFileBlob(m.file.id));const t=document.createElement("a");t.href=u;t.download=m.file.name;t.click();setTimeout(()=>URL.revokeObjectURL(u),5000)}catch{}});
  div.appendChild(document.createElement("br"));div.appendChild(a);
 }
 log.appendChild(div);return div;
}
function renderChat(){
 const log=$("chatLog");log.innerHTML="";
 if(!chatMsgs.length){const e=document.createElement("div");e.className="chatEmpty";e.textContent="PC ko command likho, bolo, file bhejo, ya screen wala button dabao.";log.appendChild(e)}
 chatMsgs.forEach(renderMsg);
 const ap=document.createElement("div");ap.id="chatApproval";
 const p=document.createElement("p");p.id="chatApprovalText";p.textContent="Approval chahiye";
 const row=document.createElement("div");row.className="row";
 const no=document.createElement("button");no.className="btn";no.type="button";no.id="chatNo";no.textContent="No, roko";
 const yes=document.createElement("button");yes.className="btn primary";yes.type="button";yes.id="chatYes";yes.textContent="Yes, karo";
 no.addEventListener("click",()=>approve(false));yes.addEventListener("click",()=>approve(true));
 row.appendChild(no);row.appendChild(yes);ap.appendChild(p);ap.appendChild(row);log.appendChild(ap);
 log.scrollTop=log.scrollHeight;
}
function addChatMsg(role,text,file){
 const m={role:role,text:text||"",at:Date.now()};if(file)m.file=file;
 chatMsgs.push(m);chatMsgs=chatMsgs.slice(-60);saveChat();renderChat();return m;
}
function agentMsgFor(qid){
 let m=chatMsgs.find(x=>x.role==="agent"&&String(x.qid)===String(qid));
 if(!m){m={role:"agent",text:"Soch raha hoon...",qid:qid,at:Date.now()};chatMsgs.push(m);saveChat();renderChat()}
 return m;
}
function syncChat(d,q,t,rep){
 if(!queueId)return;
 const m=agentMsgFor(queueId);
 const steps=[];
 if(rep){(rep.steps_done||[]).forEach(s=>steps.push("Done: "+s.action));(rep.failures||[]).forEach(f=>steps.push("Fail: "+(f.reason||"")))}
 if(steps.length)m.steps=steps.join(NL);
 if(rep&&rep.reply)m.text=rep.reply;
 else if(t&&t.status)m.text="Task: "+t.status;
 else if(q&&q.status)m.text=q.status==="awaiting_approval"?"Approval ka intezar hai...":"PC kaam kar raha hai...";
 if(rep&&Array.isArray(rep.attachments)){
  rep.attachments.forEach(a=>{
   if(a&&a.id&&!chatMsgs.some(x=>x.file&&String(x.file.id)===String(a.id))){
    chatMsgs.push({role:"agent",text:a.kind==="screenshot"?"PC ki screen:":"File aayi hai:",file:{id:a.id,name:a.name||"file",kind:a.kind||""},at:Date.now()});
   }
  });
 }
 saveChat();
 const sig=JSON.stringify([m.text,m.steps||"",chatMsgs.length,d.needs_approval?1:0]);
 if(sig!==syncChat._sig){syncChat._sig=sig;renderChat()}
 const ap=$("chatApproval");
 if(ap){ap.classList.toggle("open",!!d.needs_approval);
  if(d.needs_approval&&q&&q.command)$("chatApprovalText").textContent="Command: "+q.command+" - sensitive step hai. PC ko aage badhne doon?"}
 const finished=["done","failed","stopped"].includes(t&&t.status)||["done","failed","stopped"].includes(q&&q.status);
 $("chatStop").classList.toggle("show",!finished);
 if(finished)chatQueueId=null;
}
function setMode(mode){
 /* Mic sirf call section mein sunta hai. Chat par aate hi call khud
    band, mic tracks stop, pending awaaz cancel. Call par jaate hi
    chat wala mic band. Chat mein mic sirf button dabane par khulta
    hai aur recording khatam hotay hi tracks stop ho jate hain. */
 if(mode==="chat"){endCall("Chat par aa gaye, call band kar di aur mic off hai.");endHold(true)}
 if(mode==="call")stopChatRecording(true);
 document.body.dataset.mode=mode;
 $("modeChat").classList.toggle("on",mode==="chat");
 $("modeCall").classList.toggle("on",mode==="call");
 try{localStorage.setItem("pcAgentMode",mode)}catch{}
 if(mode==="chat"){const log=$("chatLog");log.scrollTop=log.scrollHeight;
  if(queueId){if(timer)clearInterval(timer);timer=setInterval(poll,1500);poll()}}
 if(mode==="call"&&!callOn)setState("idle","Start call dabao, phir bolo.");
}
$("modeChat").addEventListener("click",()=>setMode("chat"));
$("modeCall").addEventListener("click",()=>{unlockAudio();setMode("call")});
$("imgViewer").addEventListener("click",()=>$("imgViewer").classList.remove("open"));
$("clearChat").addEventListener("click",()=>{chatMsgs=[];saveChat();renderChat();closeSheets()});
async function uploadChatFile(f){
 const buf=new Uint8Array(await f.arrayBuffer());let bin="";const CH=32768;
 for(let i=0;i<buf.length;i+=CH)bin+=String.fromCharCode.apply(null,buf.subarray(i,i+CH));
 const d=await api("/remote/file",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,name:f.name,data:btoa(bin)})});
 if(!d.ok)throw new Error(d.error||"file nahi gayi");
 return d;
}
async function sendChat(){
 await unlockAudio();
 const text=$("chatInput").value.trim();
 if(!text&&!attachFile)return;
 const f=attachFile;attachFile=null;$("attachRow").classList.remove("show");$("chatFile").value="";
 $("chatInput").value="";$("chatInput").style.height="auto";
 addChatMsg("user",text,f?{name:f.name}:null);
 $("chatStop").classList.add("show");
 try{
  if(f){if(f.size>2*1024*1024)throw new Error("File 2 MB se chhoti rakho.");await uploadChatFile(f);
   addChatMsg("agent","File PC ko bhej di. PC app Downloads/PC Agent Inbox mein save karegi.")}
  if(text){chatSuppress=true;try{await queueCommand(text)}finally{chatSuppress=false}
   chatQueueId=queueId;agentMsgFor(queueId);
   if(timer)clearInterval(timer);timer=setInterval(poll,1500);poll()}
  else $("chatStop").classList.remove("show");
 }catch(err){addChatMsg("agent","Masla: "+err.message);$("chatStop").classList.remove("show")}
}
$("chatSend").addEventListener("click",sendChat);
$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendChat()}});
$("chatInput").addEventListener("input",()=>{const el=$("chatInput");el.style.height="auto";el.style.height=Math.min(120,el.scrollHeight)+"px"});
$("chatFile").addEventListener("change",()=>{
 const f=$("chatFile").files[0];if(!f)return;
 if(f.size>2*1024*1024){addChatMsg("agent","File 2 MB se chhoti rakho.");$("chatFile").value="";return}
 attachFile=f;$("attachName").textContent=f.name;$("attachRow").classList.add("show");$("chatInput").focus();
});
$("attachRemove").addEventListener("click",()=>{attachFile=null;$("chatFile").value="";$("attachRow").classList.remove("show")});
$("screenBtn").addEventListener("click",async()=>{
 await unlockAudio();addChatMsg("user","PC ki screen dikhao");$("chatStop").classList.add("show");
 chatSuppress=true;
 try{await queueCommand("__pc_agent_screen__")}catch(err){addChatMsg("agent","Masla: "+err.message);$("chatStop").classList.remove("show");return}
 finally{chatSuppress=false}
 chatQueueId=queueId;const m=agentMsgFor(queueId);m.text="Screen le raha hoon...";saveChat();renderChat();
 if(timer)clearInterval(timer);timer=setInterval(poll,1500);poll();
});
$("chatStop").addEventListener("click",async()=>{
 cancelPendingVoice();
 if(queueId){try{await api("/remote/stop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:queueId})})}catch{}}
 if(timer)clearInterval(timer);
 $("chatStop").classList.remove("show");
 addChatMsg("agent","Rok diya.");
 setState(callOn?"listening":"idle");
});
$("chatMic").addEventListener("click",async()=>{
 await unlockAudio();
 if(chatRec&&chatRec.state!=="inactive"){chatRec.stop();return}
 try{
  const stream=await openMic();chatRecChunks=[];chatRecCancel=false;const started=Date.now();
  const types=["audio/webm;codecs=opus","audio/webm","audio/mp4;codecs=mp4a.40.2","audio/mp4","audio/ogg;codecs=opus"];
  const mimeType=types.find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t))||"";
  chatRec=mimeType?new MediaRecorder(stream,{mimeType,audioBitsPerSecond:64000}):new MediaRecorder(stream);
  chatRec.ondataavailable=ev=>{if(ev.data&&ev.data.size)chatRecChunks.push(ev.data)};
  chatRec.onstop=async()=>{
   stream.getTracks().forEach(t=>t.stop());$("chatMic").classList.remove("rec");
   const type=chatRec.mimeType||mimeType||"audio/webm";
   const blob=new Blob(chatRecChunks,{type});chatRec=null;
   if(chatRecCancel){chatRecCancel=false;return}
   if(blob.size<1200){addChatMsg("agent","Kuch suna nahi. Mic dabao, bolo, phir dobara dabao.");return}
   const d=await transcribeBlob(blob,type,(Date.now()-started)/1000);
   if(d.ok&&(d.text||"").trim()){$("chatInput").value=d.text.trim();$("chatInput").dispatchEvent(new Event("input"));$("chatInput").focus()}
   else addChatMsg("agent",d.ok?"Kuch suna nahi, dobara bolo.":"Transcribe nahi hua: "+(d.error||"error"));
  };
  chatRec.start(250);$("chatMic").classList.add("rec");
  setTimeout(()=>{if(chatRec&&chatRec.state!=="inactive")chatRec.stop()},60000);
 }catch(err){addChatMsg("agent",micError(err))}
});
loadChat();renderChat();
try{setMode(localStorage.getItem("pcAgentMode")==="call"?"call":"chat")}catch{setMode("chat")}
connectWs();loadPersona();loadDownloads();setInterval(loadDownloads,30000);
window.addEventListener("error",e=>{setState("error","Page error: "+e.message)});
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
// Auto-memory (owner decision 2026-12-12): the agent notes durable
// things about the owner by itself, without asking — mood, personality,
// likes/dislikes, habits, where his time goes, small facts that help
// understand him. One hard line: secrets are NEVER stored, even if the
// owner says them or the Brain tries to remember them.
var MEMORY_KINDS = ["preference", "mood", "habit", "personality", "fact", "project", "person"];
var SECRET_RE = /(password|passwd|pwd|passcode|token|secret|api[_\s-]?key|otp|one[-\s]?time code|pin code|cvv|card number|credit card|debit card|bank account|iban|private key|bearer\s|sk-[a-z0-9]|ghp_[a-z0-9]|xox[bap]-)/i;
function looksSecret(key, value) {
  const text = String(key || "") + " " + String(value || "");
  if (SECRET_RE.test(text)) return true;
  const digits = text.replace(/[^0-9]/g, "");
  if (digits.length >= 13 && digits.length <= 19 && /[0-9][0-9 -]{11,}[0-9]/.test(text)) return true;
  return false;
}
__name(looksSecret, "looksSecret");
async function ensureMemorySource(env) {
  try {
    await env.MEMORY_DB.prepare("ALTER TABLE facts ADD COLUMN source TEXT").run();
  } catch { /* column already exists */ }
}
__name(ensureMemorySource, "ensureMemorySource");
function memoryKey(key) {
  return String(key || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
}
__name(memoryKey, "memoryKey");
// Save Brain-noted memories. Same kind+key replaces the old value, so
// corrected information does not sit next to the stale one. Every row
// carries source + date. Returns how many were saved.
async function saveRemembered(env, items, source) {
  if (!Array.isArray(items)) return 0;
  await ensureMemorySource(env);
  let saved = 0;
  for (const item of items.slice(0, 5)) {
    if (!item || typeof item !== "object") continue;
    const kind = MEMORY_KINDS.includes(String(item.kind || "").toLowerCase())
      ? String(item.kind).toLowerCase() : "fact";
    const key = memoryKey(item.key);
    const value = String(item.value || "").trim().slice(0, 500);
    if (!key || !value) continue;
    if (looksSecret(key, value)) continue;
    const existing = await env.MEMORY_DB.prepare(
      "SELECT id FROM facts WHERE kind = ? AND key = ? ORDER BY updated_at DESC LIMIT 1"
    ).bind(kind, key).first();
    if (existing) {
      await env.MEMORY_DB.prepare(
        "UPDATE facts SET value = ?, source = ?, updated_at = ? WHERE id = ?"
      ).bind(value, source || "conversation", nowISO(), existing.id).run();
    } else {
      await env.MEMORY_DB.prepare(
        "INSERT INTO facts (key, value, kind, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(key, value, kind, source || "conversation", nowISO(), nowISO()).run();
    }
    saved++;
  }
  return saved;
}
__name(saveRemembered, "saveRemembered");
// Roman Urdu <-> English synonyms so recall matches across languages:
// owner says "pasand", fact key may say "preference" or "like".
var MEMORY_SYNONYMS = {
  pasand: ["preference", "like", "favourite", "favorite"], napasand: ["dislike", "hate"],
  mood: ["mood", "feeling", "tabiyat"], aadat: ["habit", "routine"], routine: ["aadat", "habit"],
  kaam: ["work", "job", "project"], dost: ["friend"], naam: ["name"], ghar: ["home"],
  daftar: ["office", "work"], subah: ["morning"], raat: ["night"], khana: ["food"],
  chai: ["tea"], gana: ["music", "song"], music: ["gana"], film: ["movie"],
  parhna: ["read", "reading"], likhna: ["write", "writing"], waqt: ["time"],
  roz: ["daily", "rozana"], hamesha: ["always"], kabhi: ["never", "sometimes"],
  preference: ["pasand"], like: ["pasand"], habit: ["aadat"], work: ["kaam"],
  friend: ["dost"], name: ["naam"], home: ["ghar"], office: ["daftar"],
  morning: ["subah"], night: ["raat"], food: ["khana"], tea: ["chai"],
  movie: ["film"], time: ["waqt"], daily: ["roz"]
};
async function retrieveMemories(env, query) {
  const raw = (query || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const expanded = [];
  for (const w of raw) {
    expanded.push(w);
    for (const syn of MEMORY_SYNONYMS[w] || []) expanded.push(syn);
  }
  const words = [...new Set(expanded)].slice(0, 16);
  const found = new Map();
  if (words.length > 0) {
    const like = words.map(() => "(key LIKE ? OR value LIKE ?)").join(" OR ");
    const params = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
    const { results } = await env.MEMORY_DB.prepare(
      `SELECT id, key, value, kind, source, updated_at FROM facts WHERE kind != 'skill' AND (${like}) ORDER BY updated_at DESC LIMIT 8`
    ).bind(...params).all();
    for (const r of results || []) found.set(r.id, r);
  }
  // Core profile always rides along: who the owner is matters on every
  // turn, not only when a keyword happens to match.
  try {
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT id, key, value, kind, source, updated_at FROM facts WHERE kind IN ('preference','personality','habit','mood') ORDER BY updated_at DESC LIMIT 5"
    ).all();
    for (const r of results || []) if (!found.has(r.id)) found.set(r.id, r);
  } catch { /* older facts table without source column */ }
  return [...found.values()].slice(0, 10);
}
__name(retrieveMemories, "retrieveMemories");
async function retrieveSkills(env, query) {
  const { results } = await env.MEMORY_DB.prepare(
    "SELECT id, key, value FROM facts WHERE kind = 'skill' ORDER BY updated_at DESC LIMIT 50"
  ).all();
  const skills = (results || []).map((r) => {
    try {
      return { id: r.id, name: r.key, ...JSON.parse(r.value) };
    } catch {
      return { id: r.id, name: r.key, instruction: r.value, enabled: true };
    }
  }).filter((x) => x.enabled !== false);
  // Only relevant skills ride along, not all 50 on every command.
  const words = (query || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  if (words.length === 0) return skills.slice(0, 5);
  return skills.filter((x) => {
    const hay = (x.name + " " + (x.instruction || "")).toLowerCase();
    return words.some((w) => hay.includes(w));
  }).slice(0, 5);
}
__name(retrieveSkills, "retrieveSkills");
async function retrieveRecentConversation(env) {
  try {
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT command, summary, outcome, created_at FROM episodes ORDER BY id DESC LIMIT 10"
    ).all();
    return (results || []).reverse().flatMap((r) => {
      let reply = "";
      try {
        reply = JSON.parse(r.summary || "{}").reply || "";
      } catch {
      }
      const turns = [];
      if (r.command) turns.push({ role: "user", content: String(r.command).slice(0, 1e3) });
      if (reply) turns.push({ role: "assistant", content: JSON.stringify({ steps: [], reply: cleanReply(reply).slice(0, 1500) }) });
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
  const memoryText = (memories || []).map((m) => `- [${m.kind}${m.updated_at ? ", " + String(m.updated_at).slice(0, 10) : ""}${m.source ? ", source: " + m.source : ""}] ${m.key} = ${m.value}`).join("\n") || "(abhi koi khaas memory nahi)";
  const skills = await retrieveSkills(env, userPrompt).catch(() => []);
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
        { role: "system", content: SYSTEM_PROMPT + "\nRecent conversation neeche di gayi hai, usay yaad rakho: pichli baat na bhoolo, aur 'it', 'that', 'again', 'same', 'wohi', 'dobara' jaisay alfaaz usi se samjho. Awaaz ki pasand (" + persona.name + ") sirf awaaz hai, character ek hi dost wala hai, safety aur approval ke qawaid kabhi nahi badaltay." },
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
  if (searches.length === 0) {
    await saveRemembered(env, first.plan?.remember, "conversation").catch(() => 0);
    return { plan: first.plan, searched: false };
  }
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
      reply: cleanReply(first.plan?.reply || "") + " (Web search ke natayej nahi mil sakay, is liye taaza maloomat verify nahi ho sakin.)"
    };
    await saveRemembered(env, first.plan?.remember, "conversation").catch(() => 0);
    return { plan, searched: true, search_error: second.error };
  }
  const finalPlan = {
    steps: (second.plan?.steps || []).filter((s) => String(s.action || "").toLowerCase() !== "search_web"),
    reply: second.plan?.reply || ""
  };
  await saveRemembered(env, second.plan?.remember, "conversation").catch(() => 0);
  return { plan: finalPlan, searched: true };
}
__name(runPlanWithSearch, "runPlanWithSearch");
// Internal annotations ([natija: pending], [status: done], ...) are
// system bookkeeping. They were once appended to assistant history
// turns and the model learned to copy them into owner-facing replies,
// so strip them server-side no matter what the model returns.
function cleanReply(text) {
  return String(text || "")
    .replace(/\[\s*(natija|outcome|status|result|internal|system|note)\s*:[^\]]*\]/gi, "")
    .replace(/\[\s*(pending|done|failed|stopped|running)\s*\]/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.!?])/g, "$1")
    .trim();
}
__name(cleanReply, "cleanReply");
// The owner correcting a misheard command ("I didn't say that",
// "maine ye nahi kaha") is not a new order: no steps may run off it.
var CORRECTION_RE = /(didn'?t say|did not say|never said|not what i (said|meant)|maine (ye|yeh|aisa)? ?nahi kaha|mein ne (ye|yeh)? ?nahi kaha|ghalat suna|galat suna|ye nahi kaha)/i;
// Stopping/killing something only counts as requested when the owner
// actually said so in this command.
var STOP_REQUEST_RE = /\b(stop|kill|terminate|band karo|band kar do|band karna|rok do|rokna|roko|close karo|shut ?down)\b/i;
var INVENTED_STOP_RE = /\b(stop|kill|terminate|shut ?down)\b[^.!?]{0,60}\b(worker|process|service|app|program)\b|\b(worker|process|service)\b[^.!?]{0,60}\b(stop|kill|terminate|band kar\w*|rok do|rok raha|rok dunga)\b/i;
var STOP_STEP_RE = /(taskkill|stop-process|stop-service|net stop|sc stop|killall|pkill)/i;
var CLARIFY_REPLY = "Samajh gaya yaar, lagta hai maine ghalat samjha tha. Koi kaam shuru nahi kiya. Tum asal mein kya karwana chahte ho, zara dobara bata do?";
function sanitisePlan(plan, command) {
  const steps = Array.isArray(plan?.steps) ? plan.steps.slice(0, 50) : [];
  const cleanSteps = steps.filter((s) => s && typeof s === "object").map((s) => ({
    action: String(s.action || "").trim().toLowerCase().slice(0, 40),
    detail: String(s.detail ?? "").slice(0, 200000)
  })).filter((s) => ABILITIES.includes(s.action) || SENSITIVE_ACTIONS.includes(s.action));
  const reply = cleanReply(plan?.reply || "").slice(0, 4000);
  const cmd = String(command || "");
  // Invented stop: reply or a step wants to stop/kill a worker or
  // process the owner never asked to stop in this command. The reply
  // text was previously unchecked, so the Brain could promise (and
  // ask IDs for) an action that was never requested or even planned.
  const inventedStop = !STOP_REQUEST_RE.test(cmd) &&
    (INVENTED_STOP_RE.test(reply) || cleanSteps.some((s) => STOP_STEP_RE.test(s.detail)));
  if (inventedStop || (CORRECTION_RE.test(cmd) && cleanSteps.length > 0)) {
    return { steps: [], reply: CLARIFY_REPLY };
  }
  return { steps: cleanSteps, reply };
}
__name(sanitisePlan, "sanitisePlan");
function needsApproval(plan) {
  const steps = plan?.steps || [];
  return steps.some((s) => SENSITIVE_ACTIONS.includes(String(s.action || "").toLowerCase()));
}
__name(needsApproval, "needsApproval");

function liveTestPage() {
  return `<!doctype html>
<html lang="ur"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PC Agent Live Call Test</title>
<style>
body{margin:0;background:#0b0b10;color:#eee;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;min-height:100vh;padding:20px;box-sizing:border-box}
#orb{width:150px;height:150px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#7dd3fc,#2563eb 60%,#1e3a8a);margin:28px 0 14px;transition:transform .15s,box-shadow .15s;box-shadow:0 0 40px rgba(37,99,235,.45)}
#orb.listening{box-shadow:0 0 60px rgba(52,211,153,.7)}
#orb.speaking{transform:scale(1.08);box-shadow:0 0 70px rgba(125,211,252,.85)}
#status{color:#9ca3af;font-size:14px;min-height:20px;text-align:center}
#diag{color:#fbbf24;font-size:12px;min-height:16px;text-align:center;margin-top:4px;word-break:break-word;max-width:560px}
.row{display:flex;gap:10px;margin:16px 0;flex-wrap:wrap;justify-content:center}
input,select{background:#17171f;color:#eee;border:1px solid #333;border-radius:10px;padding:10px 12px;font-size:15px}
button{background:#2563eb;color:#fff;border:0;border-radius:999px;padding:12px 26px;font-size:16px;cursor:pointer}
button.stop{background:#dc2626}
#log{width:100%;max-width:560px;margin-top:10px;font-size:15px;line-height:1.5}
#log div{margin:6px 0;padding:8px 12px;border-radius:12px;background:#17171f}
#log .me{background:#1e3a8a;text-align:right}
</style></head><body>
<div id="orb"></div>
<div id="status">Pairing code daalo, phir call start karo</div>
<div id="diag"></div>
<div class="row">
<input id="code" placeholder="Pairing code" autocomplete="off">
<select id="model">
<option value="gemini-4-live">Gemini 4 Live</option>
<option value="gemini-3.8-live">Gemini 3.8 Live</option>
<option value="gemini-3.1-flash-live-preview">Gemini 3.1 Flash Live</option>
</select>
<select id="voice" aria-label="Awaaz chuno">
<option value="Puck">Jawan dost, khush aur pur-josh (Puck)</option>
<option value="Achird">Dostana, naram aur apna sa (Achird)</option>
<option value="Fenrir" selected>Tez, full energy wala (Fenrir)</option>
<option value="Sadachbia">Zinda dil, hans mukh jawan (Sadachbia)</option>
<option value="Zubenelgenubi">Casual, be-takalluf dost jaisa (Zubenelgenubi)</option>
<option value="Umbriel">Pur-sukoon, easy-going jawan (Umbriel)</option>
</select>
<button id="btn">Call start</button>
</div>
<div id="log"></div>
<script>
var ws=null,micStream=null,audioCtx=null,processor=null,playCtx=null;
var playQueue=[],playing=false,currentSource=null,startedAt=0,firstAudioAt=0;
var btn=document.getElementById("btn"),statusEl=document.getElementById("status"),
diagEl=document.getElementById("diag"),orb=document.getElementById("orb"),
logEl=document.getElementById("log"),codeEl=document.getElementById("code"),
voiceEl=document.getElementById("voice"),modelEl=document.getElementById("model");
codeEl.value=localStorage.getItem("pcagent_code")||"";
var LIVE_VOICES=["Puck","Achird","Fenrir","Sadachbia","Zubenelgenubi","Umbriel"];
var savedVoice=localStorage.getItem("pcagent_voice")||"Fenrir";
voiceEl.value=LIVE_VOICES.indexOf(savedVoice)>=0?savedVoice:"Fenrir";
voiceEl.onchange=function(){localStorage.setItem("pcagent_voice",voiceEl.value);setDiag("Awaaz chun li: "+voiceEl.options[voiceEl.selectedIndex].text+" — agli call par yehi chalegi");};
function setStatus(s){statusEl.textContent=s;}
function setDiag(s){diagEl.textContent=s;}
function addLog(text,me){var d=document.createElement("div");if(me)d.className="me";d.textContent=text;logEl.appendChild(d);window.scrollTo(0,document.body.scrollHeight);return d;}
var myLine=null,agentLine=null;
function b64FromBuffer(buf){var bytes=new Uint8Array(buf),s="";for(var i=0;i<bytes.length;i+=8192){s+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));}return btoa(s);}
function bufferFromB64(b64){var s=atob(b64),bytes=new Uint8Array(s.length);for(var i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return bytes.buffer;}
function playNext(){
  if(playing||!playQueue.length){if(!playQueue.length)orb.className="listening";return;}
  playing=true;orb.className="speaking";
  var pcm=new Int16Array(playQueue.shift());
  var buf=playCtx.createBuffer(1,pcm.length,24000);
  var ch=buf.getChannelData(0);
  for(var i=0;i<pcm.length;i++)ch[i]=pcm[i]/32768;
  currentSource=playCtx.createBufferSource();currentSource.buffer=buf;
  currentSource.connect(playCtx.destination);
  currentSource.onended=function(){playing=false;currentSource=null;playNext();};
  currentSource.start();
}
function clearPlayback(){playQueue=[];if(currentSource){try{currentSource.onended=null;currentSource.stop();}catch(e){}currentSource=null;}playing=false;}
async function start(){
  var code=codeEl.value.trim();
  if(!code){setDiag("Pairing code zaroor daalo");return;}
  localStorage.setItem("pcagent_code",code);
  btn.disabled=true;voiceEl.disabled=true;modelEl.disabled=true;setStatus("Token le raha hoon...");setDiag("");
  var t0=performance.now();
  try{
    var r=await fetch("/remote/live-token",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:code,model:document.getElementById("model").value})});
    var data=await r.json().catch(function(){return{};});
    if(!r.ok||!data.token){throw new Error("Token nahi mila: HTTP "+r.status+" "+(data.error||""));}
    var tokenMs=Math.round(performance.now()-t0);
    micStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    playCtx=new (window.AudioContext||window.webkitAudioContext)();
    await playCtx.resume();
    var url="wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token="+encodeURIComponent(data.token);
    ws=new WebSocket(url);
    startedAt=performance.now();firstAudioAt=0;
    ws.onopen=function(){
      ws.send(JSON.stringify({setup:{
        model:"models/"+data.model,
        generationConfig:{responseModalities:["AUDIO"],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voiceEl.value}}}},
        systemInstruction:{parts:[{text:"Tum PC Agent ho, user ke best friend jaisay, taake usay dost ki kami mehsoos na ho. Hamesha Roman Urdu mein baat karo, normal jawan insaan ki tarah, full energy aur natural lehjay mein. User ko yaar, tum, tujhe keh kar bulao, aap ya janab kabhi na kaho. Halki shararat aur mazaak saath rakho lekin hadd se zyada nahi, kaam bhi karo aur hansao bhi. Jab user ka mood kharab ho ya woh gussay mein baat kare to real dost ki tarah pehle usay suno, phir shararat aur mazaak se usay hansane aur mood theek karne ki koshish karo, lecture na do. Hassas kaam ya approval par foran serious ho jao. Mukhtasar bolo, jhooti baat kabhi mat banao, jo verify nahi hua woh ho gaya na kaho. Pehle salaam karke poochho kaisa hai."}]},
        inputAudioTranscription:{},outputAudioTranscription:{}
      }}));
      setStatus("Jud raha hai...");
    };
    ws.onmessage=async function(ev){
      var text=typeof ev.data==="string"?ev.data:await ev.data.text();
      var msg;try{msg=JSON.parse(text);}catch(e){return;}
      if(msg.setupComplete){
        setStatus("Call live hai, bolo");orb.className="listening";
        setDiag("Token "+tokenMs+" ms, setup "+Math.round(performance.now()-startedAt)+" ms, model "+data.model+", awaaz "+voiceEl.value);
        startMic();
        btn.disabled=false;btn.textContent="Call band karo";btn.className="stop";
      }
      var sc=msg.serverContent;
      if(!sc)return;
      if(sc.interrupted){clearPlayback();orb.className="listening";setDiag("Tokna suna gaya, awaaz rok di");}
      if(sc.inputTranscription&&sc.inputTranscription.text){
        if(!myLine)myLine=addLog("",true);
        myLine.textContent+=sc.inputTranscription.text;
      }
      if(sc.outputTranscription&&sc.outputTranscription.text){
        if(!agentLine)agentLine=addLog("",false);
        agentLine.textContent+=sc.outputTranscription.text;
      }
      var parts=(sc.modelTurn&&sc.modelTurn.parts)||[];
      for(var i=0;i<parts.length;i++){
        if(parts[i].inlineData&&parts[i].inlineData.data){
          if(!firstAudioAt){firstAudioAt=performance.now();setDiag(diagEl.textContent+" | pehli awaaz setup ke "+Math.round(firstAudioAt-startedAt)+" ms baad");}
          playQueue.push(bufferFromB64(parts[i].inlineData.data));playNext();
        }
      }
      if(sc.turnComplete){myLine=null;agentLine=null;}
    };
    ws.onerror=function(){setDiag("WebSocket error, token ya network check karo");};
    ws.onclose=function(ev){setStatus("Call band ho gayi");setDiag("Close code "+ev.code+" "+(ev.reason||""));cleanup();};
  }catch(err){
    setStatus("Call start nahi hui");setDiag(String(err&&err.message||err));btn.disabled=false;cleanup();
  }
}
function startMic(){
  audioCtx=new (window.AudioContext||window.webkitAudioContext)();
  var source=audioCtx.createMediaStreamSource(micStream);
  processor=audioCtx.createScriptProcessor(4096,1,1);
  var rate=audioCtx.sampleRate;
  processor.onaudioprocess=function(e){
    if(!ws||ws.readyState!==1)return;
    var input=e.inputBuffer.getChannelData(0);
    var ratio=rate/16000,outLen=Math.floor(input.length/ratio);
    var pcm=new Int16Array(outLen);
    for(var i=0;i<outLen;i++){
      var v=input[Math.floor(i*ratio)];
      pcm[i]=Math.max(-32768,Math.min(32767,Math.round(v*32767)));
    }
    ws.send(JSON.stringify({realtimeInput:{audio:{data:b64FromBuffer(pcm.buffer),mimeType:"audio/pcm;rate=16000"}}}));
  };
  source.connect(processor);processor.connect(audioCtx.destination);
}
function cleanup(){
  clearPlayback();
  if(processor){try{processor.disconnect();}catch(e){}processor=null;}
  if(audioCtx){try{audioCtx.close();}catch(e){}audioCtx=null;}
  if(micStream){micStream.getTracks().forEach(function(t){t.stop();});micStream=null;}
  if(ws){try{ws.onclose=null;ws.close();}catch(e){}ws=null;}
  orb.className="";btn.disabled=false;voiceEl.disabled=false;modelEl.disabled=false;btn.textContent="Call start";btn.className="";
}
btn.onclick=function(){if(ws)cleanup(),setStatus("Call band kar di");else start();};
</script></body></html>
`;
}
__name(liveTestPage, "liveTestPage");
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path === "/health") {
      return json({ ok: true, service: "pc-agent-office" });
    }
    if (request.method === "GET" && path === "/remote") {
      // QR links carry the code in the #fragment (never sent to the
      // server); the page reads it locally and sends it as a header.
      // Legacy /remote?code= links are no longer accepted: the query
      // code is never validated or embedded, and an old bookmark gets
      // the re-pair page instead of a working remote.
      if (url.searchParams.has("code")) {
        return new Response(remoteExpiredPage(), {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer" }
        });
      }
      return new Response(remotePage(""), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer" }
      });
    }
    if (request.method === "GET" && path === "/remote/live-test") {
      return new Response(liveTestPage(), {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer" }
      });
    }
    if (request.method === "POST" && path === "/remote/live-token") {
      // Gemini Live spike: mint a single-use ephemeral token so the real
      // GEMINI_API_KEY (Worker secret) never reaches phone or desktop.
      const body = await request.json().catch(() => ({}));
      let sessionId = "owner";
      if (!(await isAuthed(request, env))) {
        const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
        if (check.error) return json({ ok: false, error: check.error }, check.status);
        sessionId = check.session.id;
      }
      if (!env.GEMINI_API_KEY) return json({ ok: false, error: "GEMINI_API_KEY is not set as a Worker secret" }, 503);
      if (await rateLimited(env, "live-token:" + sessionId, 10, 60 * 1e3)) return json({ ok: false, error: "too many live token requests" }, 429);
      const allowedModels = ["gemini-4-live", "gemini-3.8-live", "gemini-3.1-flash-live-preview"];
      const model = allowedModels.includes(body.model) ? body.model : (env.GEMINI_LIVE_MODEL || "gemini-4-live");
      const now = Date.now();
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
        method: "POST", signal: AbortSignal.timeout(15000),
        headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          uses: 1,
          expireTime: new Date(now + 30 * 60 * 1e3).toISOString(),
          newSessionExpireTime: new Date(now + 5 * 60 * 1e3).toISOString()
        })
      });
      if (!res.ok) return json({ ok: false, error: "live token mint failed", provider_status: res.status }, 502);
      const data = await res.json().catch(() => ({}));
      if (!data.name) return json({ ok: false, error: "live token mint failed", provider_status: res.status }, 502);
      return json({ ok: true, token: data.name, model, expires_in_seconds: 1800 });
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
      out.append("temperature", "0");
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
      // Whisper hallucinates stock phrases ("Thank you", "Thanks for
      // watching") on silence/noise. In call mode (hands-free, nobody
      // reviews the text before it becomes a command) drop those when
      // the segment confidence says nobody really spoke. Clear speech
      // keeps its text, so a real "thank you" still gets a dost reply
      // on the phone without any PC action. Hold/chat mic text is
      // shown to the owner before sending, so it is never filtered.
      const segs = Array.isArray(data.segments) ? data.segments : [];
      const noSpeech = segs.length ? Math.max(...segs.map((x) => Number(x.no_speech_prob) || 0)) : null;
      const avgLog = segs.length ? segs.reduce((a, x) => a + (Number(x.avg_logprob) || 0), 0) / segs.length : null;
      let text = String(data.text || "").trim();
      let suspect = false;
      if (form.get("mode") === "call") {
        const norm = text.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
        const stock = new Set(["thank you", "thanks", "thank you so much", "shukriya", "you", "bye", "bye bye", "the end", "subscribe"]);
        const alwaysStock = new Set(["thanks for watching", "thank you for watching", "thank you so much for watching", "please subscribe", "subscribe to my channel"]);
        if (!norm) suspect = true;
        else if (alwaysStock.has(norm)) suspect = true;
        else if (segs.length && segs.every((x) => (Number(x.no_speech_prob) || 0) > 0.6)) suspect = true;
        else if (stock.has(norm) && (noSpeech === null || noSpeech > 0.35 || (avgLog !== null && avgLog < -0.9))) suspect = true;
        if (suspect) text = "";
      }
      return json({ ok: true, text, suspect, language: data.language || null, seconds, timings: { stt_ms: Date.now() - sttStarted, server_at: Date.now() }, quota: await getQuota(env) });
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
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", { signal: AbortSignal.timeout(15000),
        method: "POST",
        headers: { Authorization: "Bearer " + env.GROQ_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: persona.voice, input: text, response_format: "wav" })
      });
      if (!res.ok) {
        return json({ ok: false, error: "tts_unavailable", provider_status: res.status, fallback: "browser", persona: personaPublic(persona), timings: { tts_ms: Date.now() - started } }, 502);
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
      const ext = safeName.toLowerCase().split(".").pop();
      const ctype = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", pdf: "application/pdf", txt: "text/plain" }[ext] || "application/octet-stream";
      return new Response(bytes, { headers: { "content-type": ctype, "x-content-type-options": "nosniff", "cache-control": "no-store", "content-disposition": 'attachment; filename="' + safeName + '"' } });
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
    if (request.method === "POST" && path === "/remote/stop") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const queueId = parseInt(body.queue_id, 10);
      if (!queueId) return json({ ok: false, error: "queue_id is required" }, 400);
      try { await env.SYSTEM_DB.prepare("ALTER TABLE queue ADD COLUMN session_id INTEGER").run(); } catch {}
      const queue = await env.SYSTEM_DB.prepare("SELECT status, session_id, task_id FROM queue WHERE id = ?").bind(queueId).first();
      if (!queue) return json({ ok: false, error: "queue item not found" }, 404);
      if (queue.session_id != null && queue.session_id !== check.session.id) {
        return json({ ok: false, error: "queue item belongs to another session" }, 403);
      }
      await env.SYSTEM_DB.prepare("UPDATE queue SET status='stopped' WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(queueId).run();
      if (queue.task_id) await env.SYSTEM_DB.prepare("UPDATE tasks SET status='stopped', finished_at=? WHERE id=?").bind(nowISO(), queue.task_id).run();
      await hubBroadcast(env, { type: "queue_status", queue_id: queueId, status: "stopped" });
      return json({ ok: true, stopped: true });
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
      if (looksSecret(body.key, body.value)) {
        return json({ ok: false, error: "secret memory mein save nahi hota" }, 400);
      }
      await ensureMemorySource(env);
      const existing = await env.MEMORY_DB.prepare(
        "SELECT id FROM facts WHERE key = ? ORDER BY updated_at DESC LIMIT 1"
      ).bind(body.key).first();
      if (existing) {
        await env.MEMORY_DB.prepare(
          "UPDATE facts SET value = ?, kind = ?, source = ?, updated_at = ? WHERE id = ?"
        ).bind(String(body.value), body.kind || "fact", "owner-manual", nowISO(), existing.id).run();
      } else {
        await env.MEMORY_DB.prepare(
          "INSERT INTO facts (key, value, kind, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(body.key, String(body.value), body.kind || "fact", "owner-manual", nowISO(), nowISO()).run();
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
      const plan = sanitisePlan(result.plan, body.prompt); return json({ ok: true, plan, needs_approval: needsApproval(plan), searched: result.searched || false, quota: await getQuota(env) });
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
        plan: sanitisePlan(result.plan, body.command),
        memories,
        needs_approval: needsApproval(sanitisePlan(result.plan, body.command)),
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
      const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
        .filter((a) => a && Number.isFinite(Number(a.id)))
        .slice(0, 10)
        .map((a) => ({ id: Number(a.id), name: String(a.name || "file").slice(0, 200), kind: String(a.kind || "file").slice(0, 40) }));
      const reportText = JSON.stringify({
        steps_done: body.steps_done || [],
        failures: body.failures || [],
        reply: body.reply || "",
        timings: body.timings || null,
        attachments
      });
      const upd = await env.SYSTEM_DB.prepare(
        "UPDATE tasks SET status=?, finished_at=?, report=? WHERE id=?"
      ).bind(body.outcome || "done", nowISO(), reportText, body.task_id).run();
      if (!upd.meta || upd.meta.changes === 0) {
        // e.g. screenshot-on-demand task created on the PC, not via /command
        await env.SYSTEM_DB.prepare(
          "INSERT INTO tasks (id, command, source, status, created_at, finished_at, report) VALUES (?, ?, ?, ?, ?, ?, ?)"
        ).bind(body.task_id, body.command || "", "remote-phone", body.outcome || "done", nowISO(), nowISO(), reportText).run();
      }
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
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", { signal: AbortSignal.timeout(15000), method: "POST", headers: { Authorization: "Bearer " + (env.GROQ_API_KEY || ""), "Content-Type": "application/json" }, body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: persona.voice, input: text, response_format: "wav" }) });
      if (!res.ok) return json({ ok: false, error: "tts_unavailable", provider_status: res.status, fallback: "windows-speech" }, 502);
      return new Response(res.body, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
    }
    return json({ ok: false, error: "not found: " + path }, 404);
  }
};
export {
  RemoteHub,
  index_default as default
};
