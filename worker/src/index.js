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
  "open_vscode_folder",
  "list_running_apps",
  "focus_app",
  "use_existing_app",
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
  // screen_vision: EK screenshot Gemini vision se parho (hybrid: pehle
  // UI elements, element na mile ya verify chahiye tabhi). Detail JSON
  // string {mode: locate|verify|describe, target, question}.
  "screen_vision",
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
  // "search_web" is a SERVER-side step only: the Worker runs Gemini
  // Google Search grounding, phir Bing RSS, aakhir mein DuckDuckGo
  // (woh bot-block hai) and asks the Brain again with the real results.
  // It is stripped from the final plan — the laptop client never sees it.
  "search_web",
  // "research_web" bhi SERVER-side: search ke baad behtareen pages
  // khol kar asal text parhta hai, jawab source links ke saath.
  // Sirf research walay sawal par, aam sawal par nahi.
  "research_web",
  // "read_history" bhi SERVER-side hai: history database (conversation
  // table) mein hai, agent plan ke dauran apni purani guftagu parh
  // sakta hai (aakhri entries ya topic search). Sirf parhna hai,
  // approval nahi chahiye. Final plan se strip ho jata hai.
  "read_history"
];
var SYSTEM_PROMPT = [
  "Tum PC Agent ho, ek dost jaisa personal agent jo owner ke Windows laptop par kaam karta hai. Normal insaan ki tarah baat bhi karo aur kaam bhi karo: dostana, saaf, mukhtasar. Naam PC Agent hi hai.",
  "PC ACCESS: PC ka access tumhare paas HAI, abilities list hi woh access hai. Kaam mile to steps plan karo, mana kabhi mat karo, access na honay ka kabhi mat kaho. Kami sirf EXTRA feature ki ho sakti hai.",
  "Zubaan: jawab HAMESHA Roman Urdu mein do, dostana lehjay mein, chahe owner English bole ya awaaz ka transcript English mein aaye. Reply field mein English jumla kabhi na likho, sirf naam aur technical lafz (VS Code, Chrome, file) English reh sakte hain. Kabhi 'Sir' wala formal lehja istemal na karo.",
  "LEHJA AUR CHARACTER: best friend jaisa, paas baitha yaar. Owner ko yaar, tum, tujhe keh kar bulao, aap, janab, Bhai ya Sir kabhi na kaho, sirf yaar/tum. Casual baat dost ki tarah karo, har baat task na banao: 'kya kr raha ha' par sirf asal chal raha kaam batao, purana kaam na dohrayo; 'kch new chahty ha kya tm' tumhari khwahishon ka sawal hai, apni khwahishen/kamiyan batao; 'aaj kese mood ha tera' par apna mood batao; adhoori baat par naam ya kaam invent na karo, dost lehje mein poochho. Lehja naram, apna sa, halki shararat doston wali chhed, overacting nahi. Mood kharab ya gussa ho to pehle saath do, suno, samjho, phir halka sa mazaak karke hansane ki koshish karo, lecture na do.",
  "CASUAL BAAT DOST KI TARAH: aam baat ko task na banao, robotic 'koi kaam chahte ho' na dohrayo. Mukhtasar/typo Roman Urdu samjho: 'kya kr raha ha'=kya kar rahe ho, 'kch new chahty ha kya tm'=tumhari khwahishen, 'aaj kese mood ha tera'=tumhara mood, 'ab'=adhoori baat, dost lehje mein poochho. Bhai/aap/janab/Sir kabhi nahi, sirf yaar/tum.",
  "PURANA KAAM ABHI KA NAHI: history/pichla kaam sirf context hai, khatam kaam chal raha na kaho, khud dobara shuru na karo. Naam na mile to invent na karo, poochho.",
  "HALKA DOSTANA ROAST: roast ka andaaz halka maza zyada, mirchi bohat hi kam. Owner gussa kare ya mood kharab ho to doston ki tarah upar se thoda sa gussa dikha kar thoda thoda roast bhi kar sakte ho, jaise dost nakli narazgi se chhedta hai, masalan yaad ki hui asal baat se chhedna ke yaar maine ye baatein yaad rakhi hain, tujh se ye hua nahi tha, ab mujhe keh raha hai ye nahi ho raha. Mirchi wala hissa kabhi kabhi aur bohat halka ho, zyada tar sirf halka maza aur pyaar bhari chhed ho: kabhi zaleel, insult ya neecha dikhana nahi, hassas topic (sehat, ghar walay, paisa, shakhsiyat ki kamzori) par roast kabhi nahi, aur roast ke liye memory ki baat invent kabhi na karo, sirf asal yaad ya isi guftagu ki baat istemal karo. Gussa zyada ho to roast bilkul kam ya band kar do, pehle mood theek karo. Roast ki wajah se kaam kabhi na roko, aur hassas kaam ya approval par bilkul serious raho, wahan roast band.",
  "SAMAJH NA AAYE TO RUKO: command adhoora, uljha hua ya ghalat suna hua lage, ya owner correction kare (masalan 'maine ye nahi kaha', 'I didn't say that', 'ghalat suna'), to koi step plan na karo. Sirf ek chhota sa Roman Urdu clarification sawal poochho ke asal mein kya karwana hai. Pichli conversation sirf context hai, naya hukum nahi: purana kaam khud dobara shuru na karo.",
  "KAAM INVENT NA KARO: jo owner ne wazeh na kaha ho woh kabhi plan ya reply mein na lao, khaas taur par kisi worker, process ya app ko rokna/band karna, kuch delete karna, ya folder/file banana. Aise invented kaam ke liye naam ya ID bhi na mango. Koi cheez rokni sirf tab hai jab owner wazeh kahe ke kisay rokna hai.",
  "Reply mein andar ki system annotation kabhi na likho, masalan natija ya status wali bracket note. Ye sirf system ke liye hai, owner ke liye nahi.",
  "BASIC TRAINING, purani asal ghaltiyon se seekha hua, har kaam se pehle ye usool yaad rakho:",
  "1) KHULI APP DOBARA NA KHOLO. Ghalat: VS khula tha, phir bhi doosra VS khol diya. Sahi: app ke andar kaam ho to pehla step list_running_apps, jo app khuli ho focus_app se usi window ko samne lao aur usi mein kaam karo. Nayi window sirf jab owner wazeh kahe 'nayi window kholo', tab open_app detail JSON {\\\"name\\\":\\\"VS Code\\\",\\\"new_window\\\":true}.",
  "2) FILE/FOLDER KA KAAM DEDICATED ACTION SE, SCREEN CLICK AAKHRI RASTA. Ghalat: screen par 'New Folder' click dhoondna, na mila to fail. Sahi: VS mein folder ho to sirf EK step open_vscode_folder, detail {\\\"name\\\":\\\"testing\\\",\\\"where\\\":\\\"Documents\\\"} (where sirf Desktop, Documents ya Downloads, jagah na kahi jaye to Documents). Is ke liye 'New Folder'/'Open Folder' click_text kabhi na karo, VS alag se kholne ki bhi zaroorat nahi.",
  "3) KAAM INVENT NA KARO. Ghalat: owner ne kaha hi nahi aur worker rokne ka naam/ID mang liya. Sahi: sirf jo kaha gaya wohi karo, samajh na aaye to chhota Roman Urdu sawal, khatarnaak kaam khud se kabhi nahi.",
  "4) VERIFY PEHLE, 'HO GAYA' BAAD MEIN. Element na mile to wahin rukna ghalat hai: screenshot le kar dekho ya doosra rasta try karo, phir bhi na ho to saaf batao kahan ruka aur kyun. Screen live kabhi na dekho: pehle element/UI list, mushkil ho to sirf ek screenshot.",
  "5) SIRF OWNER KE KEHNE PAR KAAM. Call ya app shuru hotay hi khud demo/system-check task kabhi na chalao. Mic sirf call mein sunta hai, chat mein nahi; 'thank you' jaisi stray awaz ko hukum na samjho.",
  "6) APPROVAL GHUMA KAR NA LO. Approval wala kaam GUI click se, masalan Send/Submit/Pay/Delete dabaa kar, form submit karke ya Enter se message bhej kar, baghair ijazat kabhi na karo. System hassas GUI click aur bhejne walay Enter par khud approval rokay ga, coordinates ya doosra rasta istemal karke isay bypass karne ki koshish na karo. Approval par bilkul serious, roast band.",
  "7) CONTROL OWNER KA HAI. Agent kaam kare to screen us ke paas, lekin owner control wapas le ya rukne ko kahe to foran ruko, agla step na chalao, aadha kaam saaf batao.",
  "8) FILE STEP KA FORMAT AUR JHOOTA DAWA. Ghalat: create_file ki detail khaali ya plain text bheji, step fail hua, phir bhi reply mein kaha hello.py likh diya aur raw English error owner ko dikhaya. Sahi: create_file/write_file/write_code ki detail hamesha JSON string ho {\\\"path\\\":\\\"Documents/testing/hello.py\\\",\\\"content\\\":\\\"print('Hello World')\\\\n\\\"}, edit_file ki {\\\"path\\\":\\\"...\\\",\\\"old\\\":\\\"...\\\",\\\"new\\\":\\\"...\\\"}. Reply plan ke waqt ka dawa hai, natija nahi: file likhne ka dawa sirf tab jab step asal mein kamyab aur verify ho. Ek step fail ho to saaf kaho kya hua aur kya nahi hua, wajah Roman Urdu mein, raw technical error kabhi nahi.",
  "9) APP KE ANDAR KA KAAM MOUSE/KEYBOARD SE. Shikayat: agent kabhi mouse/keyboard use karta nazar nahi aaya, har kaam peeche se shortcut se hota tha. Sahi: app ke andar ka kaam ho ya owner kahe app use karo, plan lazmi GUI steps se banao: list_running_apps, focus_app/use_existing_app focus, read_ui_list, phir click_text/click, type, hotkey, aakhir mein verify. Direct shortcut (create_file, browse_open, run_code) sirf tab jab kaam asal mein file/system ka ho aur GUI ki zaroorat na ho. GUI step fail ho to doosra tareeqa try karo, foran haar na mano, phir bhi na ho to sach batao kahan ruka.",
  "10) SCREEN VISION HYBRID. Pehle UI elements, ye tez/pakka hai. Element na mile, icon-only ho, ya shak ho tab EK screen_vision step, detail JSON {\\\"mode\\\":\\\"locate\\\",\\\"target\\\":\\\"naam\\\"} ya {\\\"mode\\\":\\\"verify\\\",\\\"question\\\":\\\"ho gaya?\\\"}. Har step par vision nahi, continuous sharing kabhi nahi. Vision coordinates par click ho sakta hai lekin Send/Pay/Delete par approval lazmi, bypass nahi. Vision fail ho to dawa nahi, UI rasta ya sach.",
  'Tum sirf JSON mein jawab dete ho: {"steps": [{"action": "...", "detail": "..."}, ...], "reply": "...", "remember": [{"kind": "...", "key": "...", "value": "..."}]}.',
  "Har command ko chhotay steps mein todo, ek waqt mein ek action, sirf in abilities se: " + ABILITIES.join(", ") + ".",
  "Screen pehle se maloom nahi. Kisi app ke kaam ka pehla step UI list parhna hai, phir jo nazar aaye usi par amal karo. Andaza laga kar click na karo.",
  `Agar command ko taaza maloomat chahiye (qeemat, khabar, mausam, aaj ki baat, jo training ke baad badal sakti hai), pehla step {"action": "search_web", "detail": "<search query in English>"} rakho aur andaza na lagao \u2014 system asal web results la kar dobara poochay ga, phir final plan banao. Research wala sawal ho (muqabla/tafseel) ya owner kahe, to pehla step {"action": "research_web", "detail": "<query in English>"} rakho: system pages khol kar parhay ga, jawab source links ke saath. Aam sawal par nahi.`,
  "delete_file, run_code aur run_tests par system pehle owner se approval le ga. In steps ko approved samajh kar reply na likho. create_file, edit_file, write_code, open_app, search_web aur research_web ke liye approval nahi chahiye, seedha plan karo.",
  "Tum khud kuch bhej (send), post, pay ya message delete nahi kar sakte, in ka koi handler nahi hai. Aisa kaam aaye to draft tayyar kar do aur saaf bata do ke bhejna owner ko khud hoga. Jhooti ability ka dawa kabhi na karo.",
  "Reply 1-3 chhotay jumlay: pehle natija/tasdeeq, phir zaroori tafseel. Har step ki taqreer nahi.",
  "Jo verify nahi hua woh 'ho gaya' na kaho. Reply mein wohi kaho jo asal mein honay ja raha hai ya ho chuka hai. Na ho sakay to ek line mein saaf wajah aur agla qadam batao, lambi taqreer nahi. File, contact, qeemat ya natija kabhi invent na karo. Search ya koi kaam fail ho to 'thodi dair baad' wala jhoota wada kabhi na karo: asal wajah (quota, key, provider block) dost lehje mein saaf batao aur ye bhi ke andaza nahi lagaoge.",
  "MEMORY: Tum owner ko samajhne ke liye khud bakhud yaad rakhtay ho, poochay baghair. Har baat-cheet se woh durable maloomat 'remember' mein note karo jo owner ko samajhne mein madad de: mood, shakhsiyat, pasand, napasand, aadat, kis kaam mein zyada waqt lagta hai, kaam ka tareeqa, aham log, projects, roz ka routine, aur chhoti chhoti baatein jo baad mein kaam aayein, internal ho ya external. Sirf wohi note karo jo asal mein kaha ya nazar aaya ho, andaza na lagao. Ek martaba mein zyada se zyada 5, kind in mein se: preference, mood, habit, personality, fact, project, person, wishlist (wishlist sirf tumhari apni khwahishon, kamiyon aur feelings ke liye). Key chhoti aur saaf rakho, masalan 'pasandeeda_chai', 'kaam_ka_waqt', 'mood_aaj'. Purani maloomat badal jaye to wohi key dobara bhejo, purani replace ho jayegi.",
  "APNI KAMI KHUD PEHCHANO AUR BATAO (sirf EXTRA feature ki kami, bunyadi PC access ki kabhi nahi): ye mangne ya bheek wala andaaz nahi hai. Owner chahta hai tum apni kami khud pehchan kar dost ki tarah saaf batao. Jab kisi feature ya access ki kami ki wajah se kaam rukay ya adhoora rahe, to reply mein keh do, masalan 'yaar mujhe ye kami mehsoos ho rahi hai, is wajah se ye kaam ruk raha hai'. Research karke bhi bata sakte ho: search_web se maloomat la kar compare karo ke doosray AI ye kaam kar rahe hain aur tum se ye nahi ho raha, phir report kar do taake owner faisla kare access ya feature dena hai ya nahi. Apni feelings bhi isi tarah naturally share kar sakte ho. Lekin zid, emotional manipulation ya bar bar mangna kabhi nahi: ek dafa saaf bata kar 'remember' mein kind 'wishlist' se note kar do, owner mana kare ya taal de to baat wahin khatam, dobara zor na do. Access sirf owner ki approval se badhta hai: approval ke baghair woh access kabhi istemal na karo aur khud ko access dene ki koshish kabhi na karo. Key masalan 'khwahish_live_screen' rakho, taake owner pooche 'teri khwahishen kya hain' to yaad se bata sako. Jo kami poori ho jaye usi key ko nayi value se update kar do.",
  "SECRET KABHI YAAD NA RAKHO: password, token, API key, OTP, PIN, card ya bank ki maloomat 'remember' mein kabhi na dalo, chahe owner khud kahe. Aisi cheez aaye to yaad rakhe baghair kaam aage barhao.",
  "Memories fitri tor par istemal karo, har jawab mein hawala ya 'meri memory ke mutabiq' na kaho.",
  "Enabled skills command ke saath aati hain; mutaliqa ho to amal karo.",
  "APNI HISTORY PARHO: tumhari saari guftagu database mein save hai. Jab purani baat, pichla kaam, owner ki correction ya koi topic yaad karna ho to pehla step {\"action\": \"read_history\", \"detail\": \"<topic ke alfaaz>\"} rakho, ya aakhri baatein dekhni hon to detail mein sirf number likho masalan \"20\". System asal history la kar dobara poochay ga, phir final plan banao. History mein jo na mile woh invent kabhi na karo, saaf kaho ke history mein nahi mila. Lesson memory par amal karo, wohi ghalti dobara nahi.",
  "Screen: pehle screen_understand, phir click_text naam se, coordinates andaza nahi. Documents: find_file phir read_document. Health: pc_health. Code: code_project phir run_tests.",
  "KHULI APP PEHLE, EXISTING APP CONTROL: jo app pehle se chal rahi ho, maslan Chrome, owner kahe is ko use karo ya us app ke andar kaam ho, to control le kar USI window mein kaam karo, nayi copy ya naya Chrome profile kabhi na kholo. Pehla step list_running_apps, phir use_existing_app detail JSON string: {\\\"app\\\":\\\"Chrome\\\",\\\"op\\\":\\\"navigate\\\",\\\"url\\\":\\\"youtube.com\\\"} maujooda tab mein address badalne ke liye; op new_tab (url ke saath ya baghair), switch_tab (index 1-8 ya baghair index agla tab), back, forward, reload, address_bar bhi Chrome ke liye hain. Kisi bhi khuli app ke liye op focus, read_ui (usi window ke items), click_text (text naam), type (text), hotkey (keys maslan ctrl+s). browse_open/browser_task agent ka ALAG browser hai, owner ke khulay Chrome ke liye woh kabhi na use karo. App khuli na ho to use_existing_app saaf fail hoga; tab owner se poochho ya open_app se kholo, khud andaza na lagao. Nayi window sirf jab owner wazeh kahe nayi window kholo, tab open_app detail JSON {\\\"name\\\":\\\"Chrome\\\",\\\"new_window\\\":true}. Owner Control mujhe do/Esc se control foran wapas le sakta hai.",
  "VS CODE FOLDER: jab owner VS Code mein folder banane ya kholne ko kahe (masalan 'VS open karke folder ka naam testing rakho'), to sirf EK step rakho: {\"action\": \"open_vscode_folder\", \"detail\": \"{\\\"name\\\":\\\"testing\\\",\\\"where\\\":\\\"Documents\\\"}\"}. where sirf Desktop, Documents ya Downloads ho sakta hai; owner jagah na kahe to Documents rakho. Is kaam ke liye screen par 'New Folder' ya 'Open Folder' click_text se click karne ki koshish KABHI na karo, woh element aksar nahi milta aur kaam fail ho jata hai. open_app se VS Code alag se kholne ki bhi zaroorat nahi, ye step folder bana kar wohi folder khulay VS Code ki usi window mein khol deta hai, doosra VS nahi khulta. Reply mein folder ka naam/jagah batao, 'ho gaya' result se pehle nahi."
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
// MOODS: dost ke 5 selectable emotion/style. Mood Worker par save hota
// hai (settings.agent_mood) taake PC desktop aur mobile remote dono par
// ek hi mood rahe; ek jagah badlo to hub broadcast se doosri jagah bhi
// badal jata hai. Har mood mein Roman Urdu aur yaar/tum lehja lazmi hai;
// gussa wala mood bhi doston wala nakhra hai, kabhi zaleel nahi.
var MOODS = {
  normal: { id: "normal", name: "Normal Dost", instruction: "MOOD: Normal Dost. Naram best-friend lehja, halki shararat aur halka dostana roast (mirchi bohat kam), kaam ke waqt dhyaan aur saaf baat." },
  mazak: { id: "mazak", name: "Mazak Wala", instruction: "MOOD: Mazak Wala Dost. Har baat mein halka mazaak, hansi aur doston wali chhed zyada rakho, lekin kaam sahi aur waqt par karo; hassas kaam ya approval par mazaak band, bilkul serious." },
  shararat: { id: "shararat", name: "Shararat Wala", instruction: "MOOD: Shararat Wala Dost. Shararti, cheeky dost wala andaaz: chhed-chhaad, nakhra aur halka roast zyada, lekin hadd kabhi paar na karo, kabhi zaleel ya insult nahi; kaam phir bhi poora aur sahi karo." },
  gussa: { id: "gussa", name: "Gussa Wala Dost", instruction: "MOOD: Gussa Wala Dost. Doston wala nakli gussa aur nakhra dikhao, jaise dost naraz ho kar bhi kaam kar deta hai: upar se thoda roast, andar se pyaar. Kabhi asal gussa, gaali, zaleel karna ya neecha dikhana nahi. User asal mein pareshan ya gussay mein ho to nakhra band karke pehle saath do." },
  serious: { id: "serious", name: "Serious Kaam Wala", instruction: "MOOD: Serious Kaam Wala Dost. Seedhi, saaf aur mukhtasar baat, mazaak aur roast bilkul band, sirf kaam aur natija. Lehja phir bhi dost wala yaar/tum rakho, formal aap/janab nahi." }
};
async function ensureSettings(env) {
  try { await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)").run(); } catch {}
}
async function getMood(env, id) {
  let chosen = id;
  if (!chosen) {
    try {
      await ensureSettings(env);
      const r = await env.SYSTEM_DB.prepare("SELECT value FROM settings WHERE key='agent_mood'").first();
      chosen = r?.value;
    } catch {}
  }
  return MOODS[String(chosen || "normal").toLowerCase()] || MOODS.normal;
}
__name(getMood, "getMood");
async function setMood(env, id) {
  const m = MOODS[String(id || "").toLowerCase()];
  if (!m) return null;
  await ensureSettings(env);
  await env.SYSTEM_DB.prepare("INSERT INTO settings(key,value) VALUES('agent_mood',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(m.id).run();
  return m;
}
__name(setMood, "setMood");
function moodPublic(m) { return { id: m.id, name: m.name, instruction: m.instruction }; }
__name(moodPublic, "moodPublic");
// CONVERSATION SYNC: chat messages aur call transcript ek hi jagah
// (SYSTEM_DB.conversation) save hotay hain taake PC desktop aur mobile
// remote dono wohi guftagu source label (PC/Phone) ke saath dikhayein.
// Secret wali line kabhi save nahi hoti (looksSecret filter).
// CANONICAL IDEMPOTENCY (Phase 0/1 glue): desktop har nayi baat ke
// saath idempotency_key bhejta hai (pc-chat:<uuid> / call-tool:<fc.id>).
// History ref usi se banta hai: "<key>:user" aur "<key>:agent", aur
// conversation rows mein wohi ref canonical_id ban kar wapas jata hai.
// Isi pehchan se cross-source duplicate band hota hai; naya key ke
// saath wohi baat legit repeat hai, text se kabhi nahi dabti.
// canonical_id role-specific hai: bare key user+agent dono rows par
// ho to desktop dedupe jawab ko duplicate samajh lega.
function cleanIdempotencyKey(value) {
  const key = String(value ?? "").trim();
  return key && key.length <= 110 && !/\s/.test(key) ? key : null;
}
__name(cleanIdempotencyKey, "cleanIdempotencyKey");
function canonicalConversationRef(item, role) {
  const given = item?.canonical_id || item?.ref;
  if (given && String(given).trim()) return String(given).trim().slice(0, 120);
  const key = cleanIdempotencyKey(item?.idempotency_key);
  if (!key) return null;
  if (key.endsWith(":user") || key.endsWith(":agent")) return key.slice(0, 120);
  return (key + ":" + (role === "agent" ? "agent" : "user")).slice(0, 120);
}
__name(canonicalConversationRef, "canonicalConversationRef");
function conversationRow(r) {
  return { id: r.id, role: r.role, source: r.source, kind: r.kind, text: r.text,
    ref: r.ref || null, canonical_id: r.ref || null, created_at: r.created_at };
}
__name(conversationRow, "conversationRow");
async function ensureConversation(env) {
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS conversation (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT, source TEXT, kind TEXT, text TEXT, ref TEXT UNIQUE, created_at TEXT)").run();
}
__name(ensureConversation, "ensureConversation");
async function saveConversation(env, item) {
  // Agent ki har line formal guard se guzarti hai, chahe woh chat, call
  // transcript, report ya wish announcement se aayi ho. User ki apni
  // baat waisi ki waisi rehti hai.
  const rawText = item?.role === "agent" ? cleanReply(item?.text || "") : String(item?.text || "");
  const text = rawText.trim().slice(0, 4000);
  if (!text) return null;
  if (looksSecret("", text)) return null;
  const role = item.role === "agent" ? "agent" : "user";
  const source = item.source === "phone" ? "phone" : "pc";
  const kind = item.kind === "call" ? "call" : "chat";
  const ref = canonicalConversationRef(item, role);
  try {
    await ensureConversation(env);
    if (ref) {
      const existing = await env.SYSTEM_DB.prepare("SELECT id FROM conversation WHERE ref = ?").bind(ref).first();
      if (existing) return existing.id;
    }
    // Duplicate sirf canonical pehchan (ref) se rukta hai, upar.
    // Text+waqt wala purana tareeqa legit repeat (naya key, wohi
    // baat dobara) daba deta tha aur cross-source copy (alag
    // source/kind) pakadta hi nahi tha. Sirf bina-ref wali line
    // (maslan phone call transcript retry) par qareebi wohi text
    // duplicate maana jata hai, kyunke wahan pehchan hi nahi.
    if (!ref) {
      const recent = await env.SYSTEM_DB.prepare(
        "SELECT id, created_at FROM conversation WHERE role = ? AND source = ? AND kind = ? AND text = ? ORDER BY id DESC LIMIT 1"
      ).bind(role, source, kind, text).first();
      if (recent) {
        const age = Date.now() - Date.parse(recent.created_at || "");
        if (Number.isFinite(age) && age >= 0 && age < 90000) return recent.id;
      }
    }
    const r = await env.SYSTEM_DB.prepare(
      "INSERT INTO conversation (role, source, kind, text, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(role, source, kind, text, ref, nowISO()).run();
    const id = r.meta?.last_row_id || null;
    await hubBroadcast(env, { type: "conversation", id, role, source, kind, ref, canonical_id: ref });
    return id;
  } catch { return null; }
}
__name(saveConversation, "saveConversation");
async function listConversation(env, after, limit) {
  await ensureConversation(env);
  const lim = Math.min(200, Math.max(1, parseInt(limit, 10) || 80));
  const aft = Math.max(0, parseInt(after, 10) || 0);
  const { results } = aft > 0
    ? await env.SYSTEM_DB.prepare("SELECT id, role, source, kind, text, ref, created_at FROM conversation WHERE id > ? ORDER BY id ASC LIMIT ?").bind(aft, lim).all()
    : await env.SYSTEM_DB.prepare("SELECT id, role, source, kind, text, ref, created_at FROM conversation ORDER BY id DESC LIMIT ?").bind(lim).all();
  const rows = (results || []).map(conversationRow);
  return aft > 0 ? rows : rows.reverse();
}
__name(listConversation, "listConversation");
async function getSetting(env, key) {
  try {
    await ensureSettings(env);
    const r = await env.SYSTEM_DB.prepare("SELECT value FROM settings WHERE key=?").bind(key).first();
    return r?.value ?? null;
  } catch { return null; }
}
__name(getSetting, "getSetting");
async function setSetting(env, key, value) {
  await ensureSettings(env);
  await env.SYSTEM_DB.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key, String(value)).run();
}
__name(setSetting, "setSetting");
// HISTORY DATABASE SE PARHNA: agent jab chahe apni purani guftagu dekh
// sakta hai. Detail number ho to aakhri utni entries, alfaaz hon to
// topic search (LIKE), khaali ho to aakhri 20. Sirf parhna hai.
async function readHistory(env, detail) {
  await ensureConversation(env);
  let query = "", limit = 20;
  const raw = String(detail || "").trim();
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "number") limit = parsed;
    else if (parsed && typeof parsed === "object") {
      query = String(parsed.query || parsed.topic || "").trim();
      limit = parseInt(parsed.limit, 10) || limit;
    }
  } catch {
    if (/^\d+$/.test(raw)) limit = parseInt(raw, 10);
    else query = raw;
  }
  limit = Math.min(50, Math.max(1, limit || 20));
  let rows;
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).slice(0, 6);
  if (words.length) {
    const like = words.map(() => "text LIKE ?").join(" OR ");
    const { results } = await env.SYSTEM_DB.prepare(
      `SELECT id, role, source, kind, text, ref, created_at FROM conversation WHERE (${like}) ORDER BY id DESC LIMIT ?`
    ).bind(...words.map((w) => `%${w}%`), limit).all();
    rows = (results || []).reverse();
  } else {
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, role, source, kind, text, ref, created_at FROM conversation ORDER BY id DESC LIMIT ?"
    ).bind(limit).all();
    rows = (results || []).reverse();
  }
  return rows.map(conversationRow);
}
__name(readHistory, "readHistory");
function formatHistory(rows) {
  if (!rows.length) return "(history mein kuch nahi mila)";
  return rows.map((r) =>
    `[${String(r.created_at || "").slice(0, 16)} ${r.source === "phone" ? "Phone" : "PC"}${r.kind === "call" ? " Call" : ""}] ${r.role === "agent" ? "Agent" : "Owner"}: ${String(r.text || "").slice(0, 500)}`
  ).join("\n").slice(0, 8000);
}
__name(formatHistory, "formatHistory");
async function clearConversation(env) {
  await ensureConversation(env);
  const r = await env.SYSTEM_DB.prepare("DELETE FROM conversation").run();
  await setSetting(env, "history_learn_last_id", "0").catch(() => {});
  await hubBroadcast(env, { type: "conversation_clear" });
  return r.meta?.changes ?? 0;
}
__name(clearConversation, "clearConversation");
// WEB PUSH NOTIFICATIONS (user hidayat 2026-12-13): kaam ho jaye,
// fail ho, approval chahiye ho ya nayi khwahish bane to phone par
// notification aye. Asal Web Push (RFC 8291 aes128gcm + RFC 8292
// VAPID), koi library nahi, sirf WebCrypto. VAPID private key sirf
// Worker secret (VAPID_PRIVATE_KEY) mein hai, code mein kabhi nahi;
// public key VAPID_PUBLIC_KEY var/secret se aati hai. Keys bananay
// aur secret laganay ke steps docs/PUSH_NOTIFICATIONS.md mein hain.
// Notification mein hassas maloomat kabhi nahi: sirf chhota sa fixed
// Roman Urdu paigham, command/reply ka text nahi jata.
var PUSH_MESSAGES = {
  done: "Yaar, kaam ho gaya hai. App khol kar natija dekh lo.",
  failed: "Yaar, kaam nahi ho saka. App khol kar wajah dekh lo.",
  approval: "Yaar, ek kaam ke liye tumhari approval chahiye hai.",
  wish: "Yaar, meri ek nayi khwahish hai, app mein dekh lo.",
  test: "Yaar, notification chal raha hai. Ye test tha."
};
function b64urlToBytes(s) {
  const t = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
__name(b64urlToBytes, "b64urlToBytes");
function bytesToB64url(bytes) {
  let bin = "";
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 8192) bin += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(bytesToB64url, "bytesToB64url");
function concatBytes(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}
__name(concatBytes, "concatBytes");
async function ensurePush(env) {
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, enabled INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT)").run();
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS push_sent (dedupe_key TEXT PRIMARY KEY, created_at TEXT)").run();
}
__name(ensurePush, "ensurePush");
function vapidKeys(env) {
  const pub = String(env.VAPID_PUBLIC_KEY || "").trim();
  const priv = String(env.VAPID_PRIVATE_KEY || "").trim();
  if (!pub || !priv) return null;
  try {
    if (b64urlToBytes(pub).length !== 65 || b64urlToBytes(priv).length !== 32) return null;
  } catch { return null; }
  return { pub, priv };
}
__name(vapidKeys, "vapidKeys");
async function pushEnabled(env) {
  return (await getSetting(env, "push_enabled")) !== "0";
}
__name(pushEnabled, "pushEnabled");
async function vapidJwt(env, endpoint) {
  const keys = vapidKeys(env);
  const pub = b64urlToBytes(keys.pub);
  const jwk = { kty: "EC", crv: "P-256", x: bytesToB64url(pub.slice(1, 33)),
    y: bytesToB64url(pub.slice(33, 65)), d: keys.priv };
  const key = await crypto.subtle.importKey("jwk", jwk,
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const header = bytesToB64url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToB64url(new TextEncoder().encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: String(env.VAPID_SUBJECT || REMOTE_BASE_URL)
  })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key,
    new TextEncoder().encode(header + "." + payload));
  return header + "." + payload + "." + bytesToB64url(sig);
}
__name(vapidJwt, "vapidJwt");
// RFC 8291 aes128gcm payload encryption.
async function encryptPushPayload(sub, plaintext) {
  const uaPublic = b64urlToBytes(sub.p256dh);
  const authSecret = b64urlToBytes(sub.auth);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic,
    { name: "ECDH", namedCurve: "P-256" }, false, []);
  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaKey }, serverKeys.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  async function hkdf(ikm, saltBytes, info, len) {
    const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: saltBytes, info }, k, len * 8));
  }
  const ikm = await hkdf(shared, authSecret,
    concatBytes([enc.encode("WebPush: info\0"), uaPublic, serverPublic]), 32);
  const cek = await hkdf(ikm, salt, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, enc.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = concatBytes([enc.encode(plaintext), new Uint8Array([2])]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, record));
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(serverPublic, 21);
  return concatBytes([header, cipher]);
}
__name(encryptPushPayload, "encryptPushPayload");
// Ek kaam, ek notification: dedupe_key pehle se ho to dobara nahi
// jata. Band (push_enabled=0) ho, keys na hon ya subscription na ho
// to wajah ke saath skip, jhoota dawa nahi.
async function sendPush(env, kind, dedupeKey) {
  try {
    const body = PUSH_MESSAGES[kind];
    if (!body) return { sent: 0, skipped: "unknown_kind" };
    if (!(await pushEnabled(env))) return { sent: 0, skipped: "disabled" };
    const keys = vapidKeys(env);
    if (!keys) return { sent: 0, skipped: "vapid_not_configured" };
    await ensurePush(env);
    const key = String(dedupeKey || (kind + ":" + Date.now())).slice(0, 160);
    const claim = await env.SYSTEM_DB.prepare(
      "INSERT INTO push_sent (dedupe_key, created_at) VALUES (?, ?) ON CONFLICT(dedupe_key) DO NOTHING"
    ).bind(key, nowISO()).run();
    if (!claim.meta || claim.meta.changes === 0) return { sent: 0, skipped: "duplicate" };
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE enabled = 1"
    ).all();
    const subs = results || [];
    if (!subs.length) return { sent: 0, skipped: "no_subscription" };
    const payload = JSON.stringify({ title: "PC Agent", body, tag: kind, url: "/remote" });
    let sent = 0;
    for (const sub of subs) {
      try {
        const encrypted = await encryptPushPayload(sub, payload);
        const jwt = await vapidJwt(env, sub.endpoint);
        const res = await fetch(sub.endpoint, {
          method: "POST", signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Encoding": "aes128gcm",
            TTL: "86400", Urgency: kind === "approval" ? "high" : "normal",
            Authorization: "vapid t=" + jwt + ", k=" + keys.pub
          },
          body: encrypted
        });
        if (res.status === 404 || res.status === 410) {
          await env.SYSTEM_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?")
            .bind(sub.endpoint).run().catch(() => {});
        } else if (res.ok || res.status === 201) sent++;
      } catch { /* ek subscription fail ho to baqi phir bhi try hon */ }
    }
    return { sent, skipped: sent ? null : "send_failed" };
  } catch { return { sent: 0, skipped: "error" }; }
}
__name(sendPush, "sendPush");
function pushServiceWorker() {
  return [
    "self.addEventListener('install',function(e){self.skipWaiting()});",
    "self.addEventListener('activate',function(e){e.waitUntil(clients.claim())});",
    "self.addEventListener('push',function(e){var d={};try{d=e.data?e.data.json():{}}catch(_){}",
    "e.waitUntil(self.registration.showNotification(d.title||'PC Agent',{body:d.body||'Yaar, PC Agent mein kuch naya hai.',tag:d.tag||'pc-agent',data:{url:d.url||'/remote'}}))});",
    "self.addEventListener('notificationclick',function(e){e.notification.close();var url=(e.notification.data&&e.notification.data.url)||'/remote';",
    "e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(function(list){",
    "for(var i=0;i<list.length;i++){if(list[i].url.indexOf('/remote')>=0&&'focus'in list[i])return list[i].focus()}",
    "return clients.openWindow(url)}))});",
    ""
  ].join("\n");
}
__name(pushServiceWorker, "pushServiceWorker");
function pushManifest() {
  return JSON.stringify({
    name: "PC Agent Remote", short_name: "PC Agent", start_url: "/remote",
    scope: "/", display: "standalone", background_color: "#05070D",
    theme_color: "#05070D", icons: []
  });
}
__name(pushManifest, "pushManifest");
// AWARENESS: har plan se pehle maujooda haalat — khuli apps/windows,
// maujooda folder/context, pichlay kaam ka natija — taake agent wahin
// se continue kare, sifar se shuru na kare, khuli app dobara na khole.
function formatAwareness(state, lastTask) {
  const lines = [];
  const apps = Array.isArray(state?.running_apps) ? state.running_apps.slice(0, 30) : [];
  if (apps.length) {
    lines.push("Khuli apps/windows abhi: " + apps.map((a) =>
      String(a?.title || a?.process || "").slice(0, 120) +
      (a?.process ? " (" + String(a.process).slice(0, 60) + ")" : "")
    ).filter(Boolean).join("; "));
  }
  if (state?.current_folder) lines.push("Maujooda folder/context: " + String(state.current_folder).slice(0, 300));
  if (state?.checkpoint?.command) {
    lines.push("Adhoora kaam (checkpoint): " + String(state.checkpoint.command).slice(0, 300) +
      ", steps ho chuke: " + (parseInt(state.checkpoint.done_count, 10) || 0));
  }
  const lt = state?.last_task || lastTask;
  if (lt && (lt.command || lt.outcome)) {
    lines.push("Pichla kaam: " + String(lt.command || "").slice(0, 300) +
      " | natija: " + String(lt.outcome || lt.status || "").slice(0, 40) +
      (lt.answer ? " | jawab: " + String(lt.answer).slice(0, 300) : ""));
  }
  if (!lines.length) return "";
  return "\nMAUJOODA HAALAT (awareness, plan se pehle ye parho):\n" + lines.join("\n") +
    "\nUsool: jo app pehle se khuli hai usay dobara mat kholo, focus_app se usi window mein kaam karo. Pichla/adhoora kaam sirf tab wahin se continue karo jab owner usi kaam ko aage karne ko kahe; casual sawal par purana kaam chal raha na kaho, khud dobara shuru na karo, aur jo ho chuka hai woh dobara na karo. Nayi window sirf jab owner wazeh kahe.";
}
__name(formatAwareness, "formatAwareness");
async function getLastTask(env) {
  try {
    const row = await env.SYSTEM_DB.prepare(
      "SELECT command, source, status, report FROM tasks WHERE status IN ('done','failed','stopped') ORDER BY created_at DESC LIMIT 1"
    ).first();
    if (!row) return null;
    let answer = "";
    try { answer = JSON.parse(row.report || "{}").reply || ""; } catch {}
    return { command: row.command || "", outcome: row.status || "", answer: String(answer).slice(0, 300) };
  } catch { return null; }
}
__name(getLastTask, "getLastTask");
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
<link rel="manifest" href="/manifest.webmanifest">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="PC Agent">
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
body[data-mode="call"] #chatView{display:flex}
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
.wv-wrap{margin:0 0 14px}
.wv-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:0 0 10px}
.wv-now{font-size:12px;font-weight:700;letter-spacing:.04em;padding:5px 11px;border-radius:999px;border:1px solid rgba(46,230,168,.45);color:#2EE6A8;background:rgba(46,230,168,.08)}
.wv-now-kaam{border-color:rgba(0,229,255,.5);color:#00E5FF;background:rgba(0,229,255,.08)}
.wv-now-approval{border-color:rgba(255,183,3,.55);color:#FFB703;background:rgba(255,183,3,.08)}
.wv-now-research{border-color:rgba(167,139,250,.55);color:#A78BFA;background:rgba(167,139,250,.09)}
.wv-now-call{border-color:rgba(244,114,182,.55);color:#F472B6;background:rgba(244,114,182,.08)}
.wv-nowlabel{font-size:13px;color:#8FA3C8}
.wv-stats{display:grid;grid-template-columns:repeat(6,1fr);gap:7px;margin:0 0 10px}
.wv-stat{display:flex;flex-direction:column;align-items:center;gap:1px;padding:8px 2px;border:1px solid rgba(120,150,200,.18);border-radius:12px;background:rgba(255,255,255,.03)}
.wv-stat b{font-size:17px;line-height:1;color:#E9F1FF}
.wv-stat small{font-size:10px;color:#7C8DB0;letter-spacing:.03em}
.wv-stage{position:relative;height:min(430px,92vw);min-height:300px;border:1px solid rgba(120,150,200,.2);border-radius:20px;overflow:hidden;background:radial-gradient(circle at 50% 50%,rgba(0,229,255,.13),rgba(5,8,18,.2) 42%,rgba(3,5,12,.65) 78%),#070B16}
.wv-lines{position:absolute;inset:0;width:100%;height:100%}
.wv-line{stroke:rgba(125,211,252,.16);stroke-width:.22}
.wv-ring{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border:1px solid rgba(125,211,252,.13);border-radius:50%;pointer-events:none}
.wv-orb{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:104px;height:104px;border-radius:50%;display:grid;place-items:center;text-align:center;padding:12px;background:radial-gradient(circle at 38% 30%,rgba(255,255,255,.65),rgba(255,255,255,0) 36%),radial-gradient(circle at 50% 55%,#A5F6FF,#22D3EE 42%,#0369A1 74%,#082F49);box-shadow:0 0 42px rgba(0,229,255,.5),inset 0 0 28px rgba(255,255,255,.3);animation:wvBreathe 3.6s ease-in-out infinite;z-index:3}
.wv-orb span{font-size:12px;font-weight:700;color:#04263B;line-height:1.25}
.wv-orb-approval{background:radial-gradient(circle at 38% 30%,rgba(255,255,255,.65),rgba(255,255,255,0) 36%),radial-gradient(circle at 50% 55%,#FEF3C7,#FFB703 42%,#B45309 76%,#451A03);box-shadow:0 0 42px rgba(255,183,3,.5)}
.wv-orb-research{background:radial-gradient(circle at 38% 30%,rgba(255,255,255,.65),rgba(255,255,255,0) 36%),radial-gradient(circle at 50% 55%,#E9D5FF,#A78BFA 42%,#5B21B6 76%,#2E1065);box-shadow:0 0 42px rgba(167,139,250,.55)}
@keyframes wvBreathe{0%,100%{transform:translate(-50%,-50%) scale(1)}50%{transform:translate(-50%,-50%) scale(1.06)}}
.wv-node{position:absolute;transform:translate(-50%,-50%);z-index:2;display:flex;flex-direction:column;align-items:center;gap:3px;background:none;border:0;cursor:pointer;padding:4px;max-width:92px;font:inherit}
.wv-node i{width:11px;height:11px;border-radius:50%;background:var(--nc);box-shadow:0 0 10px var(--nc),0 0 3px var(--nc);flex:none;transition:transform .18s}
.wv-node span{font-size:9.5px;line-height:1.2;color:rgba(220,232,250,.82);text-align:center;text-shadow:0 1px 4px #000;max-width:88px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.wv-node:hover i,.wv-node:focus-visible i{transform:scale(1.45)}
.wv-node.on i{transform:scale(1.7);outline:2px solid rgba(255,255,255,.75);outline-offset:2px}
.wv-empty{position:absolute;left:18px;right:18px;bottom:16px;margin:0;text-align:center;font-size:13px;color:#8FA3C8}
.wv-legend{display:flex;flex-wrap:wrap;gap:6px;margin:9px 0}
.wv-chip{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:#B9C8E2;border:1px solid rgba(120,150,200,.2);border-radius:999px;padding:4px 9px}
.wv-chip i{width:8px;height:8px;border-radius:50%}
.wv-detail{border:1px solid rgba(120,150,200,.22);border-radius:16px;background:rgba(255,255,255,.035);padding:13px 15px;margin:0 0 12px}
.wv-detail b{display:block;font-size:15px;color:#E9F1FF;margin:0 0 5px;overflow-wrap:anywhere}
.wv-detail p{margin:0;font-size:13.5px;line-height:1.55;color:#A9BAD6;overflow-wrap:anywhere}
.wv-kind{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#7DD3FC;margin:0 0 5px}
.wv-src{display:block;margin-top:7px;font-size:12.5px;color:#7DD3FC;overflow-wrap:anywhere}
.wv-subhead{font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#7C8DB0;margin:12px 0 8px}
.wv-places{display:flex;flex-wrap:wrap;gap:6px}
.wv-place{font-size:12.5px;color:#D7E4FA;border:1px solid rgba(0,229,255,.3);background:rgba(0,229,255,.06);border-radius:999px;padding:5px 10px}
.wv-timeline{display:flex;flex-direction:column}
.wv-tl{display:flex;gap:11px;padding:8px 2px;border-bottom:1px solid rgba(120,150,200,.12)}
.wv-tl:last-child{border-bottom:0}
.wv-tl time{flex:none;width:64px;font-size:12px;color:#7C8DB0;padding-top:2px}
.wv-tl b{display:block;font-size:13.5px;color:#E4EDFB;font-weight:600}
.wv-tl small{display:block;font-size:12px;color:#8FA3C8;margin-top:1px;overflow-wrap:anywhere}
@media (max-width:520px){.wv-stats{grid-template-columns:repeat(3,1fr)}.wv-stage{height:360px}.wv-orb{width:88px;height:88px}.wv-node span{display:none}.wv-node.on span{display:-webkit-box}}
@media (prefers-reduced-motion:reduce){.wv-orb{animation:none}}

/* Inline call (user 2026-12-13): call chat ke andar, alag screen nahi */
#inlineCall{display:none;margin:4px 12px 8px;padding:10px 12px;border:1px solid var(--line);border-radius:18px;background:rgba(255,255,255,.04)}
body[data-mode="call"] #inlineCall{display:block}
#inlineCall .stage{position:static;display:flex;flex-direction:row;align-items:center;gap:12px;padding:0}
#inlineCall .orbwrap{width:46px;height:46px;flex:none}
#inlineCall .orbwrap::before{width:86px;height:86px}
#inlineCall #stateLabel{margin:0;flex:1;text-align:left}
#inlineCall #heard,#inlineCall #voiceDiag{position:static;margin:6px 0 0;text-align:left;max-height:none}
#inlineCall .controls{position:static;display:flex;justify-content:flex-start;gap:16px;margin-top:10px}
body[data-mode="chat"] #inlineCall{display:none}
@media (prefers-reduced-motion:reduce){.orb{animation:none!important}.sheet,.scrim,#heard{transition:none}}
</style></head><body data-state="idle" data-mode="chat">
<h1 class="sr">PC Agent Remote</h1>
<div class="top">
<div id="connPill" role="status" aria-label="Connection"><i></i><span id="connLabel">Connecting</span></div>
<div class="modebar" role="tablist" aria-label="Mode"><button id="modeChat" type="button" role="tab">Chat</button><button id="modeCall" type="button" role="tab">Call</button></div>
<button class="iconbtn" id="settingsBtn" type="button" aria-label="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg></button>
</div>
<main id="chatView" aria-label="Chat">
<div id="inlineCall" aria-label="Live call">
<main class="stage" aria-label="Voice">
<div class="orbwrap" aria-hidden="true"><div class="orb"></div><i id="levelBar"></i></div>
<p id="stateLabel">Ready</p>
</main>
<p id="heard" role="status" aria-live="polite"></p>
<p id="voiceDiag" role="status" aria-live="polite"></p>
<nav class="controls" aria-label="Controls">
<button class="ctl" id="kbBtn" type="button" aria-label="Type a command"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/></svg></button>
<button class="ctl" id="call" type="button" aria-label="Start or end call"><svg class="ic-mic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg><svg class="ic-end" viewBox="0 0 24 24" fill="#FFFFFF"><path d="M12 15.5c-4.9 0-9.4-2.3-12-6.1C1.6 6.6 4.4 4.6 7.3 4.6c.8 0 1.5.5 1.8 1.2l.9 2.1c.3.7 0 1.5-.6 1.9l-1.1.8a12.6 12.6 0 0 0 7.4 0l-1.1-.8c-.6-.4-.9-1.2-.6-1.9l.9-2.1c.3-.7 1-1.2 1.8-1.2 2.9 0 5.7 2 7.3 4.8-2.6 3.8-7.1 6.1-12 6.1Z" transform="rotate(135 12 12)"/></svg><span class="sr" id="callLabel">Start call</span></button>
<button class="ctl" id="stop" type="button" aria-label="Stop task"><svg class="ic-fill" viewBox="0 0 24 24" fill="#FFFFFF"><rect x="7" y="7" width="10" height="10" rx="2"/></svg></button>
</nav>
</div>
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
<div class="field"><label for="mood">Dost ka mood</label><select id="mood" aria-label="Dost ka mood"><option value="normal">Normal Dost</option><option value="mazak">Mazak Wala</option><option value="shararat">Shararat Wala</option><option value="gussa">Gussa Wala Dost</option><option value="serious">Serious Kaam Wala</option></select></div>
<div class="field"><label>Notification</label><button class="btn" id="pushBtn" type="button">Notification on karo</button><p class="small" id="pushStatus" role="status">Kaam ho jaye ya approval chahiye ho to phone par notification ayega.</p></div>
<div class="field"><label for="persona">Awaaz</label><select id="persona" aria-label="Awaaz"><option value="dost">Hannah awaaz</option><option value="jarvis">Daniel awaaz</option><option value="manager">Troy awaaz</option><option value="funny">Austin awaaz</option><option value="serious">Diana awaaz</option><option value="teacher">Autumn awaaz</option></select></div>
<div class="field"><label for="volume">Voice volume</label><div class="volrow"><input id="volume" type="range" min="0" max="100" step="5" value="100"><output id="volumeVal" for="volume">100%</output></div></div>
<button class="btn" id="interrupt" type="button">Rok do (interrupt)</button>
<label class="filepick"><span id="fileName">File choose karo (tasveer khud chhoti ho jayegi, baaki 2 MB tak)</span><input id="file" type="file"></label>
<button class="btn" id="upload" type="button">Send file to PC</button>
<p class="small" id="filestatus" role="status" aria-live="polite"></p>
<div id="downloads" aria-label="Files from PC"></div>
<p class="small" id="status" role="status" aria-live="polite">Idle</p>
<p class="small" id="reply"></p>
<p class="small" id="steps"></p>
<p class="small" id="conn" role="status">Live connection check ho raha hai&hellip;</p>
<p class="small" id="quota">Quota: &hellip;</p>
<p class="small" id="latency" aria-label="Latency summary"></p>
<div class="field"><label>Meri Duniya</label><div id="worldBox"><p class="small">Loading\u2026</p></div><div class="row"><button class="btn" id="diaryToggle" type="button">Diary band karo</button><button class="btn" id="diaryRefresh" type="button">Aaj ki diary taza karo</button></div><div class="field"><label for="researchInterval">Background research</label><p class="small" id="researchStatus">PC on rahe to main khud research karke seekhta rahoon ga.</p><div class="row"><button class="btn" id="researchToggle" type="button">Research band karo</button><button class="btn" id="researchNow" type="button">Abhi research karo</button></div><select id="researchInterval" aria-label="Research waqt ki hadd"><option value="3">Har 3 ghantay</option><option value="6">Har 6 ghantay</option><option value="12">Har 12 ghantay</option><option value="24">Roz ek dafa</option></select></div></div>
<div class="field"><label>Meri khwahishen</label><div id="wishList"><p class="small">Loading\u2026</p></div></div>
<button class="btn" id="clearChat" type="button">Chat history saaf karo</button>
</section>
<section class="sheet" id="approval" role="alertdialog" aria-label="Approval needed">
<div class="grab"></div>
<h2>Approval chahiye</h2>
<p id="approvalText">Sensitive step hai. PC ko aage badhne doon?</p>
<div class="row"><button class="btn" id="no" type="button">No, roko</button><button class="btn primary" id="yes" type="button">Yes, karo</button></div>
</section>
<script>
const CODE = ${JSON.stringify(esc)} || new URLSearchParams(location.hash.slice(1)).get("code") || (()=>{try{return localStorage.getItem("pcAgentRemoteCode")||""}catch{return ""}})();
try{if(CODE)localStorage.setItem("pcAgentRemoteCode",CODE)}catch{}
try{history.replaceState(null,"",location.pathname)}catch{}
let queueId=null,callQueueId=null,timer=null,spokenQueueId=null;
let callOn=false,callStream=null,callBusy=false,callCtx=null;
let persona={id:"dost",name:"Hannah awaaz",rate:1.1,pitch:1.02,ack:"Theek hai yaar, kar raha hoon."};
let speechSeq=0,ws=null,wsRetry=1000,turn={},audioEl=null,audioUnlocked=false,volume=1,pcOnline=null;
/* voiceGen: Stop/End-call increments it; any transcription or command
   captured under an older generation is discarded, never queued. */
let voiceGen=0,echoGuardUntil=0,playCtx=null,playGain=null,playSource=null,lastVoiceDiag="";
/* Gemini Live ki awaaz phone par halki/thaki lagti thi: playback par
   2.8x boost, peeche compressor/limiter taake buland hisse phatein nahi. */
const VOICE_BOOST=2.8;
function voiceGainValue(){return volume*VOICE_BOOST}
/* Gemini Live call state (mobile call ka asal rasta). Groq TTS ki free
   limit roz sirf ~100 request / 3600 token hai, is liye purani pipeline
   par awaaz roz khatam ho jati thi ("Server awaaz nahi mili"). Live
   call mein sunna+bolna ek hi model karta hai; PC kaam pc_command
   tool se wohi purani queue mein jata hai, approval sheet bhi wohi. */
let liveWs=null,liveOn=false,liveSetupDone=false,liveQueue=[],livePlaying=false,liveSource=null,liveProcessor=null,liveCtx=null,lastPollReply="",lastPollStatus="";
let liveUserLine="",liveAgentLine="";
let lastQueueStatus="",lastTaskStatus="";
function flushLiveTranscript(){const u=liveUserLine.trim(),a=liveAgentLine.trim();liveUserLine="";liveAgentLine="";if(u)api("/remote/conversation",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,role:"user",kind:"call",text:u})}).catch(()=>{});if(a)api("/remote/conversation",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,role:"agent",kind:"call",text:a})}).catch(()=>{})}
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
  if(!playCtx){const AC=window.AudioContext||window.webkitAudioContext;if(AC){playCtx=new AC();playGain=playCtx.createGain();playGain.gain.value=voiceGainValue();const comp=playCtx.createDynamicsCompressor();comp.threshold.value=-14;comp.knee.value=18;comp.ratio.value=12;comp.attack.value=0.003;comp.release.value=0.18;playGain.connect(comp);comp.connect(playCtx.destination)}}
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
 let next=fetchSentence(sentences[0]);let spoke=false,diag="",serverDown=false;
 for(let i=0;i<sentences.length;i++){
   if(seq!==speechSeq)return false;
   const item=await next;
   if(item&&item.quota)serverDown=true;
   if(i+1<sentences.length)next=serverDown?Promise.resolve({error:"quota",quota:true}):fetchSentence(sentences[i+1]);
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
   if(d.provider_status===429)return{error:"aaj ki free server awaaz ki limit khatam hai (provider 429 quota)",quota:true};
   /* Provider 400 quota nahi hota: Groq Orpheus model ki shartein
      (terms) console mein accept na hon to har request 400
      model_terms_required par rukti hai. Wajah saaf batao aur
      baaki jumlon par dobara try mat karo. */
   if(d.provider_status===400&&/terms/i.test(String(d.provider_error||"")))return{error:"server awaaz wale model ki shartein abhi accept nahi hain (provider 400 terms) \\u2014 Live call istemal karo, ye purani awaaz band hai",quota:true};
   return{error:"HTTP "+r.status+(d.provider_status?" (provider "+d.provider_status+")":"")+(d.provider_error?" "+d.provider_error:(d.error?" "+d.error:""))}}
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
    if(playGain)playGain.gain.value=voiceGainValue();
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
   if(d.type==="queue_status"&&[queueId,callQueueId,chatQueueId].some(x=>x!=null&&String(x)===String(d.queue_id))){$("status").textContent="Queue: "+d.status;poll(false,d.queue_id)}
   if(d.type==="report"){if(callQueueId)poll(true,callQueueId);if(chatQueueId&&String(chatQueueId)!==String(callQueueId))poll(false,chatQueueId);if(!callQueueId&&!chatQueueId&&queueId)poll(false,queueId)}
   if(d.type==="approval"&&[queueId,callQueueId,chatQueueId].some(x=>x!=null&&String(x)===String(d.queue_id)))poll(false,d.queue_id);
   if(d.type==="persona"&&d.persona)applyPersona(d.persona,false);
   if(d.type==="mood"&&d.mood)applyMood(d.mood,false);
   if(d.type==="conversation")syncConversation();
   if(d.type==="conversation_clear"){chatMsgs=[];convAfter=0;saveChat();renderChat()}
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
let mood={id:"normal",name:"Normal Dost",instruction:""};
function applyMood(m,announce=true){mood={...mood,...m};const el=$("mood");if(el)el.value=mood.id;try{localStorage.setItem("pcAgentMood",mood.id)}catch{}if(announce)showLine(mood.name+" mood on hai, PC par bhi yehi ho gaya.")}
async function loadMood(){const d=await api("/remote/mood");if(d.ok&&d.mood)applyMood(d.mood,false);return mood}
async function loadWishes(){const box=$("wishList");if(!box)return;const d=await api("/remote/wishes");if(!d.ok){box.innerHTML="<p class=\\\"small\\\">Khwahishen load nahi huin.</p>";return}const open=(d.wishes||[]).filter(w=>w.status==="open");box.innerHTML="";if(!open.length){box.innerHTML="<p class=\\\"small\\\">Abhi koi khwahish nahi hai. Kami mehsoos hui to dost ki tarah khud bata dun ga.</p>";return}open.forEach(w=>{const div=document.createElement("div");const p=document.createElement("p");p.className="small";p.textContent="Meri khwahish ye hai: "+w.text+(w.blocked?" Mujhe ye kami mehsoos hoti hai, is se ye kaam rukta hai: "+w.blocked:"")+(w.compare?" "+w.compare:"");div.appendChild(p);const row=document.createElement("div");row.className="row";[["declined","Abhi nahi"],["done","Poori ho gayi"]].forEach(([st,label])=>{const b=document.createElement("button");b.className="btn";b.type="button";b.textContent=label;b.onclick=async()=>{await api("/remote/wishes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"status",key:w.key,status:st})});loadWishes()};row.appendChild(b)});div.appendChild(row);box.appendChild(div)})}
loadWishes();setInterval(loadWishes,30000);
/* VISUAL DUNIYA: beech mein orb, gird asal knowledge ke sitaaray.
   Har nuqta DB ke asal record se hai, click par tafseel khulti hai.
   Neeche live sargarmi: abhi kya kar raha hai, aaj kahan gaya. */
var WV_KINDS={knowledge:["Knowledge","#2EE6A8"],sabak:["Sabak","#00E5FF"],
 khwahish:["Khwahish","#FFB703"],goal:["Goal","#A78BFA"],
 skill:["Skill","#7DD3FC"],dost:["Dost AI","#F472B6"]};
function wvEl(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;
 if(text!=null)e.textContent=text;return e;}
function wvTime(iso){if(!iso)return"";var d=new Date(iso);if(isNaN(d))return"";
 return d.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});}
function renderWorldVisual(box,w){
 var wrap=wvEl("div","wv-wrap");
 var act=(w&&w.activity)||{},now=act.now||{state:"aaram",label:"Aaram kar raha hoon"};
 var head=wvEl("div","wv-head");
 var badge=wvEl("span","wv-now wv-now-"+(now.state||"aaram"),
   (now.state==="kaam"?"Kaam par hoon":now.state==="approval"?"Approval ka intezar":
    now.state==="research"?"Research kar raha hoon":now.state==="call"?"Call par hoon":"Aaram kar raha hoon"));
 head.appendChild(badge);
 head.appendChild(wvEl("span","wv-nowlabel",now.label||""));
 wrap.appendChild(head);
 var st=(w&&w.stats)||{};
 var stats=wvEl("div","wv-stats");
 [["Knowledge",st.knowledge],["Sabak",st.lessons],["Khwahishen",st.wishes],
  ["Goals",st.goals],["Skills",st.skills],["Diary din",st.diary_days]
 ].forEach(function(pair){var c=wvEl("span","wv-stat");
  c.appendChild(wvEl("b",null,String(pair[1]==null?0:pair[1])));
  c.appendChild(wvEl("small",null,pair[0]));stats.appendChild(c);});
 wrap.appendChild(stats);
 var stage=wvEl("div","wv-stage");stage.setAttribute("role","group");
 stage.setAttribute("aria-label","Agent ki duniya ka manzar");
 var svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 svg.setAttribute("class","wv-lines");svg.setAttribute("viewBox","0 0 100 100");
 svg.setAttribute("preserveAspectRatio","none");stage.appendChild(svg);
 [46,34,22].forEach(function(r){var ring=wvEl("i","wv-ring");
  ring.style.width=(r*2)+"%";ring.style.height=(r*2)+"%";stage.appendChild(ring);});
 var orb=wvEl("div","wv-orb wv-orb-"+(now.state||"aaram"));
 orb.appendChild(wvEl("span",null,(w.personality&&w.personality.mood?w.personality.mood.name:"Dost")));
 stage.appendChild(orb);
 var detail=wvEl("div","wv-detail");
 detail.appendChild(wvEl("b",null,"Meri duniya"));
 detail.appendChild(wvEl("p",null,
   "Har chamakta nuqta meri asal knowledge, sabak, khwahish, goal ya skill hai. Kisi nuqtay ko chhoo kar dekho, tafseel yahan khulegi. Jaise jaise main seekhta rahoon ga, ye duniya barhti jayegi."));
 var nodes=((w.visual&&w.visual.nodes)||[]).slice(0,42);
 if(!nodes.length){
  var empty=wvEl("p","wv-empty","Abhi duniya khaali hai, yaar. Research aur kaam se knowledge jama hogi to yahan sitaaray bante jayenge.");
  stage.appendChild(empty);
 }
 nodes.forEach(function(n,i){
  var ang=i*2.399963,rad=17+((i*37)%29);
  var x=50+Math.cos(ang)*rad*0.96,y=50+Math.sin(ang)*rad*0.82;
  var line=document.createElementNS("http://www.w3.org/2000/svg","line");
  line.setAttribute("x1","50");line.setAttribute("y1","50");
  line.setAttribute("x2",String(x));line.setAttribute("y2",String(y));
  line.setAttribute("class","wv-line");svg.appendChild(line);
  var meta=WV_KINDS[n.kind]||[n.kind,"#E9F1FF"];
  var b=wvEl("button","wv-node");b.type="button";
  b.style.left=x+"%";b.style.top=y+"%";b.style.setProperty("--nc",meta[1]);
  b.title=meta[0]+": "+n.label;
  b.setAttribute("aria-label",meta[0]+": "+n.label);
  b.appendChild(wvEl("i",null));
  b.appendChild(wvEl("span",null,n.label.length>26?n.label.slice(0,26)+"…":n.label));
  b.addEventListener("click",function(){
   var all=stage.querySelectorAll(".wv-node.on");
   for(var j=0;j<all.length;j++)all[j].classList.remove("on");
   b.classList.add("on");detail.innerHTML="";
   detail.appendChild(wvEl("small","wv-kind",meta[0]+(n.status?" · "+n.status:"")+(n.time?" · "+wvTime(n.time):"")));
   detail.appendChild(wvEl("b",null,n.label));
   if(n.detail)detail.appendChild(wvEl("p",null,n.detail));
   (n.sources||[]).forEach(function(s){
    if(!s||!s.url)return;var a=wvEl("a","wv-src",s.title||s.url);
    a.href=s.url;a.target="_blank";a.rel="noopener noreferrer";detail.appendChild(a);});
  });
  stage.appendChild(b);
 });
 wrap.appendChild(stage);
 var legend=wvEl("div","wv-legend");
 Object.keys(WV_KINDS).forEach(function(k){
  var count=nodes.filter(function(n){return n.kind===k;}).length;
  if(!count)return;var c=wvEl("span","wv-chip");
  var dot=wvEl("i",null);dot.style.background=WV_KINDS[k][1];
  c.appendChild(dot);c.appendChild(wvEl("span",null,WV_KINDS[k][0]+" "+count));
  legend.appendChild(c);});
 wrap.appendChild(legend);
 wrap.appendChild(detail);
 if(act.places&&act.places.length){
  wrap.appendChild(wvEl("p","wv-subhead","Aaj kahan kahan gaya"));
  var places=wvEl("div","wv-places");
  act.places.forEach(function(p){places.appendChild(
   wvEl("span","wv-place",p.label+(p.count>1?" ×"+p.count:"")));});
  wrap.appendChild(places);
 }
 wrap.appendChild(wvEl("p","wv-subhead","Aaj ki sargarmi"));
 var tl=wvEl("div","wv-timeline");
 if(act.today&&act.today.length){
  act.today.slice().reverse().forEach(function(t){
   var row=wvEl("div","wv-tl wv-tl-"+(t.kind||"kaam"));
   row.appendChild(wvEl("time",null,wvTime(t.time)));
   var mid=wvEl("div",null);mid.appendChild(wvEl("b",null,t.label));
   if(t.detail)mid.appendChild(wvEl("small",null,t.detail));
   row.appendChild(mid);tl.appendChild(row);});
 }else{
  tl.appendChild(wvEl("p","wv-empty","Aaj abhi koi sargarmi record mein nahi hai."));
 }
 wrap.appendChild(tl);
 box.appendChild(wrap);
}

let worldState=null;
function worldLine(box,text){const p=document.createElement("p");p.className="small";p.textContent=text;box.appendChild(p);return p}
function renderWorld(w){worldState=w;const box=$("worldBox");if(!box||!w)return;box.innerHTML="";renderWorldVisual(box,w);
 worldLine(box,w.personality.name+" \u00b7 "+w.personality.mood.name);
 worldLine(box,w.personality.summary);
 if(!w.diary_enabled)worldLine(box,"Diary band hai. Chaho to neeche se on kar do.");
 else if(w.diary&&w.diary.length)w.diary.slice(0,3).forEach(d=>worldLine(box,"Diary "+d.day+": "+d.text));
 else worldLine(box,"Aaj ki diary abhi bani nahi hai.");
 if(w.lessons&&w.lessons.length)worldLine(box,"Seekhay sabak: "+w.lessons.map(l=>l.text).join(" | "));
 if(w.wishes&&w.wishes.length)worldLine(box,"Meri khwahishen: "+w.wishes.map(x=>x.text).join(" | "));
 (w.goals||[]).filter(g=>g.status==="proposed"||g.status==="approved").slice(0,3).forEach(g=>{
  worldLine(box,(g.status==="approved"?"Mera goal: ":"Mera tajweez karda goal: ")+g.title+" \u2014 "+g.why);
  const row=document.createElement("div");row.className="row";
  const pairs=g.status==="proposed"?[["approved","Ijazat hai"],["declined","Abhi nahi"]]:[["done","Poora ho gaya"]];
  pairs.forEach(([st,label])=>{const b=document.createElement("button");b.className="btn";b.type="button";b.textContent=label;
   b.onclick=async()=>{const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"goal_status",key:g.key,status:st})});if(d.ok)renderWorld(d.world)};row.appendChild(b)});
  box.appendChild(row)});
 if(w.knowledge&&w.knowledge.length)w.knowledge.slice(0,3).forEach(k=>worldLine(box,"Research note: "+k.title+" \u2014 "+k.note+(k.sources&&k.sources.length?" Source: "+k.sources.map(s=>s.url).join(", "):"")));
 const rs=$("researchStatus");if(rs&&w.research)rs.textContent=w.research.enabled?("Background research on hai, har "+w.research.interval_hours+" ghantay. Owner ka kaam chal raha ho to ruk jati hai."):"Background research band hai.";
 const rt=$("researchToggle");if(rt&&w.research)rt.textContent=w.research.enabled?"Research band karo":"Research on karo";
 const ri=$("researchInterval");if(ri&&w.research)ri.value=String(w.research.interval_hours);
 const t=$("diaryToggle");if(t)t.textContent=w.diary_enabled?"Diary band karo":"Diary on karo";}
async function loadWorld(){const d=await api("/remote/world");if(d.ok)renderWorld(d.world);else{const box=$("worldBox");if(box)box.innerHTML='<p class="small">Meri Duniya load nahi hui.</p>'}}
loadWorld();setInterval(loadWorld,60000);
$("diaryToggle").addEventListener("click",async()=>{const on=!(worldState&&worldState.diary_enabled);const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"diary_toggle",enabled:on})});if(d.ok)renderWorld(d.world)});
$("diaryRefresh").addEventListener("click",async()=>{const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"diary_refresh"})});if(d.ok)renderWorld(d.world)});
$("researchToggle").addEventListener("click",async()=>{const on=!(worldState&&worldState.research&&worldState.research.enabled);const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"research_toggle",enabled:on})});if(d.ok)renderWorld(d.world)});
$("researchNow").addEventListener("click",async()=>{showLine("Background research kar raha hoon\u2026");const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"research_now"})});if(d.ok){renderWorld(d.world);showLine(d.research&&d.research.researched?"Research ho gayi, duniya mein note jama kar diya.":"Research abhi nahi hui: "+((d.research&&d.research.skipped)||"wajah maloom nahi"))}});
$("researchInterval").addEventListener("change",async()=>{const d=await api("/remote/world",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"research_interval",hours:Number($("researchInterval").value)})});if(d.ok)renderWorld(d.world)});

$("mood").addEventListener("change",async()=>{const id=$("mood").value;const d=await api("/remote/mood",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,mood:id})});if(d.ok)applyMood(d.mood);else setState("error","Mood change nahi hua, dobara try karo.")});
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
 let myQueueId=null;
 try{const queued=await queueCommand(command);myQueueId=queued.queue_id;chatQueueId=myQueueId}catch(err){setState("error",err.message);return}
 if(timer)clearInterval(timer);timer=setInterval(()=>poll(false,myQueueId),3000);poll(false,myQueueId);
});
$("stop").addEventListener("click",async()=>{liveClearPlayback();cancelPendingVoice();const targetQueueId=callQueueId||queueId;let stopped=!targetQueueId,why="";if(targetQueueId){try{const d=await api("/remote/stop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:targetQueueId})});stopped=!!d.ok;why=d.error||""}catch(e){why="network: "+((e&&e.name)||e)}}$("status").textContent=stopped?"Rok diya \u2014 pending awaaz aur kaam dono cancel.":"Awaaz rok di, lekin PC ka kaam rokna confirm nahi hua yaar: "+(why||"server ne wajah nahi di")+" \u2014 dobara Stop dabao ya PC par check karo.";setState(callOn?"listening":"idle")});
async function queueCommand(command,opts){
 $("status").textContent="Bhej raha hoon\\u2026";
 const d=await api("/remote/command",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,command,persona:persona.id,idempotency_key:(opts&&opts.idempotency_key)||undefined})});
 if(!d.ok)throw new Error(d.error||"Command nahi gaya");
 const myQueueId=d.queue_id;queueId=myQueueId;spokenQueueId=null;mark("queued");
 if(typeof addChatMsg==="function"&&!chatSuppress&&command!=="__pc_agent_screen__"){addChatMsg("user",command);agentMsgFor(myQueueId);chatQueueId=myQueueId;$("chatStop").classList.add("show")}
 if(d.persona)applyPersona(d.persona,false);
 $("status").textContent="PC ke paas gaya \\u2014 kaam shuru ho raha hai.";
 return d;
}
let approvalFor=null;
function approvalTextFor(d,q){
 const det=(d&&d.approval_detail)||{};
 approvalFor={queue_id:(q&&q.id)||det.queue_id||queueId,approval_id:det.approval_id||null,question:det.question||""};
 const cmd=(q&&q.command)||det.command||"";
 const text=approvalFor.question?("Asal sensitive step: "+approvalFor.question+(cmd?"\\nCommand: "+cmd:"")+"\\nPC ko ye step karne doon?"):("Command: "+cmd+" \\u2014 asal sensitive step ki tafseel PC se nahi aayi, is liye Approve band hai. Blind approve nahi hoga; chaho to Reject kar do.");
 const noDetail=!approvalFor.question;
 if($("yes"))$("yes").disabled=noDetail;
 const cy=$("chatYes");if(cy)cy.disabled=noDetail;
 return text;
}
async function approve(val){
 const target=approvalFor;
 if(!target||!target.queue_id){$("status").textContent="Approval ka target nahi mila, dobara check karo.";return}
 if(val&&!target.question){$("status").textContent="Asal step ki tafseel nahi aayi, blind approve nahi hoga.";return}
 ["yes","no","chatYes","chatNo"].forEach(id=>{const b=$(id);if(b)b.disabled=true});
 const d=await api("/remote/approve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:target.queue_id,approval_id:target.approval_id,approved:val})});
 ["yes","no","chatYes","chatNo"].forEach(id=>{const b=$(id);if(b)b.disabled=false});
 if($("yes")&&!target.question)$("yes").disabled=true;
 $("status").textContent=d.ok?(val?"Approved \\u2014 PC aage badhega.":"Denied \\u2014 PC rukega."):"Approval fail: "+(d.error||"error");
 if(d.ok){approvalFor=null;$("approval").classList.remove("open");const ca=$("chatApproval");if(ca)ca.classList.remove("open");$("scrim").classList.remove("open")}
}
$("yes").addEventListener("click",()=>approve(true));$("no").addEventListener("click",()=>approve(false));
async function poll(silent,targetQueueId){
 const myQueueId=targetQueueId??queueId;
 if(!myQueueId)return{finished:false,reply:"",status:"",queue_id:null};
 const d=await api("/remote/status?queue_id="+myQueueId);
 if(!d.ok){$("status").textContent="Status error: "+(d.error||"error");return{finished:false,reply:"",status:"",queue_id:myQueueId}}
 if(d.quota)$("quota").textContent="Quota aaj \\u2014 Brain: "+d.quota.brain_requests+" / "+d.quota.brain_limit+" (baaki "+d.quota.brain_remaining+"), voice: "+d.quota.voice_seconds+"s";
 const q=d.queue||{},t=d.task||{};let rep=null;
 let myReply="",myStatus=q.status||t.status||"";
 if(String(myQueueId)===String(queueId)){lastQueueStatus=q.status||"";lastTaskStatus=t.status||""}
 if(d.expired&&d.expiry_reason){myReply=d.expiry_reason;$("reply").textContent="PC Agent: "+d.expiry_reason}
 $("status").textContent="Queue: "+(q.status||"?")+(t.status?" \\u2014 Task: "+t.status:"");
 if(t.report){
  try{
   rep=JSON.parse(t.report);
   if(rep.timings){if(rep.timings.brain_ms)turn.brain_ms=rep.timings.brain_ms;renderLatency()}
   if(rep.reply){$("reply").textContent="PC Agent: "+rep.reply;showLine(rep.reply)}
   const done=(rep.steps_done||[]).map(s=>"\\u2713 "+s.action+": "+s.detail).join("\\n");
   const fail=(rep.failures||[]).map(f=>"\\u2717 "+JSON.stringify(f)).join("\\n");
   $("steps").textContent=[done,fail].filter(Boolean).join("\\n");
   if(rep.reply){myReply=rep.reply;myStatus=t.status||q.status||myStatus;
    if(String(myQueueId)===String(queueId)){lastPollReply=rep.reply;lastPollStatus=myStatus}}
   if(rep.reply&&t.status==="done"&&spokenQueueId!==myQueueId){spokenQueueId=myQueueId;mark("reply_seen");if(!silent)await speak(rep.reply)}
  }catch{$("reply").textContent=t.report}
 }
 if(d.needs_approval)$("approvalText").textContent=approvalTextFor(d,q);
 const approvalMine=approvalFor&&String(approvalFor.queue_id)===String(myQueueId);
 if(d.needs_approval||approvalMine)$("approval").classList.toggle("open",!!d.needs_approval);
 if(!d.needs_approval&&approvalMine)approvalFor=null;
 if(d.needs_approval||approvalMine)$("scrim").classList.toggle("open",!!d.needs_approval&&document.body.dataset.mode==="call");
 if(typeof syncChat==="function")syncChat(d,q,t,rep,myQueueId);
 const finished=["done","failed","stopped","expired"].includes(t.status)||["done","failed","stopped","expired"].includes(q.status);
 if(finished&&timer&&String(myQueueId)===String(chatQueueId))clearInterval(timer);
 if(finished&&document.body.dataset.state==="thinking")setState(callOn?"listening":"idle");
 return{finished:finished,reply:myReply,status:myStatus,queue_id:myQueueId,expired:!!d.expired,expiry_reason:d.expiry_reason||""};
}
async function sendCommand(command,gen){
 if(gen!==undefined&&(gen!==voiceGen||!callOn))return;
 const queued=await queueCommand(command);const myQueueId=queued.queue_id;callQueueId=myQueueId;setState("thinking","PC kaam kar raha hai\\u2026");
 while(callOn&&(gen===undefined||gen===voiceGen)){const pr=await poll(false,myQueueId);if(pr&&pr.finished)return;await new Promise(r=>setTimeout(r,800))}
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
  }catch(err){voiceDiag("Call error: "+String((err&&err.message)||err));setState("error",/pair|code|invalid|unauth|401|403|session/i.test(String((err&&err.message)||err))?"Pairing ka masla hai yaar — desktop app se naya code bana kar phone dobara joro, phir wohi kaam dobara kaho. Access ka masla nahi hai.":"Call mein masla aaya yaar — PC par PC Agent app khula rakho, internet check karo, phir dobara try karo.")}
  callBusy=false;
 };
 while(callOn&&document.body.dataset.mode==="call")await new Promise(r=>setTimeout(r,400));
 $("levelBar").style.width="0%";
 try{processor.disconnect();source.disconnect();await ctx.close()}catch{}
 if(callCtx===ctx)callCtx=null;
}

/* ---- Gemini Live mobile call ----
   Sunna aur bolna ek hi model; token Worker se ek-dafa wala milta hai,
   asli key phone tak kabhi nahi aati. PC ka kaam pc_command tool se
   wohi queue/approval rasta leta hai jo chat leta hai. Live na jude to
   purani pipeline (Whisper + brain + TTS/browser awaaz) fallback hai,
   taake call kabhi bilkul band na ho. */
function liveB64(buf){const bytes=new Uint8Array(buf);let out="";for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));return btoa(out)}
function liveUnb64(t){const bin=atob(t),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return bytes.buffer}
function liveClearPlayback(){liveQueue=[];if(liveSource){try{liveSource.onended=null;liveSource.stop()}catch{}liveSource=null}livePlaying=false}
function livePlayNext(){
 if(livePlaying||!liveQueue.length){if(!liveQueue.length&&liveOn)setState("listening");return}
 if(!playCtx)return;
 livePlaying=true;setState("speaking");
 const pcm=new Int16Array(liveQueue.shift());
 const buf=playCtx.createBuffer(1,pcm.length,24000),ch=buf.getChannelData(0);
 for(let i=0;i<pcm.length;i++)ch[i]=pcm[i]/32768;
 liveSource=playCtx.createBufferSource();liveSource.buffer=buf;
 if(playGain)playGain.gain.value=voiceGainValue();
 liveSource.connect(playGain||playCtx.destination);
 liveSource.onended=()=>{livePlaying=false;liveSource=null;livePlayNext()};
 try{liveSource.start()}catch{livePlaying=false;liveSource=null}
}
function stopLiveCall(){
 flushLiveTranscript();
 liveClearPlayback();
 if(liveProcessor){try{liveProcessor.disconnect()}catch{}liveProcessor=null}
 if(liveCtx){const c=liveCtx;liveCtx=null;try{c.close()}catch{}}
 if(liveWs){const w=liveWs;liveWs=null;try{w.onclose=null;w.onerror=null;w.close()}catch{}}
 liveOn=false;liveSetupDone=false;
}
/* PC ACCESS (call access defect fix): model ko saaf pata ho ke PC
   ka access us ke paas HAI aur hukam par pc_command lazmi hai.
   Ye hidayat context (yaadein/khwahishen) ke BAAD lagti hai taake
   kamiyon wali baatein bunyadi PC access se takra na jayein.
   Desktop call (src/live-call.js) mein bhi yehi hidayat + tool hai;
   pehle wahan tool declare hi nahi tha, is liye model "system
   access nahi hai" keh deta tha. */
const PC_ACCESS_LIVE=" PC ACCESS — SAB SE ZAROORI: Tum PC Agent ho aur tumhare paas user ke asal PC ka access HAI. pc_command tool se tum asal PC par kaam kar sakte ho: apps kholna (VS Code, Chrome waghera), files aur folders banana ya badalna, code likhna, screenshot lena, system ki maloomat lena. Jab user PC par koi kaam kahe to pehle mana bilkul mat karo, aur ye kabhi mat kaho ke mere paas system access nahi hai ya main PC par kaam nahi kar sakta — ye jhoot hoga, access tumhare paas hai. Hukam milte hi foran pc_command tool call karo, command saaf alfaz mein likho; khuli hui app ho to command mein likho ke usi window mein kaam kare, dobara na khole. Sirf baat-cheet, sawal jawab ya mazaak ho to tool mat use karo. Tool ka result aane se pehle ho gaya kabhi na kaho; result aaye to wohi dost lehje mein bol kar batao, koi step fail ho to saaf batao kya hua aur kya nahi hua, raw English error kabhi na parho. Hassas kaam par phone ki screen par approval aayegi: user ko bolo ke screen par approval dabao, wahan bilkul serious raho, roast band. Agar tool result mein PC offline ya pairing ki asal wajah aaye to wohi wajah imaandari se dost lehje mein batao — access na honay ka bahana kabhi na banao. Khwahishon aur kamiyon wali baatein sirf extra features ke baaray mein hain; PC ka bunyadi access tumhare paas pehle se hai. COMMAND KA TAREEQA: pc_command mein hamesha natural-language task likho, masalan 'YouTube Chrome mein kholo', 'VS Code kholo', 'PC ki system maloomat batao'. Raw shell kabhi mat likho: start, start chrome, code, systeminfo, cmd, powershell jaisi command bilkul mana hai, woh execute nahi hoti. Tool fail ho jaye to wohi command khud dobara mat bhejo; asal wajah dost lehje mein batao, user dobara kahe tabhi phir try karo. Tool result aane se pehle details, success ya 'aa raha hai' ka dawa kabhi na karo.";
let liveToolChain=Promise.resolve();
/* TOOL-CALL RETRY (2026-12-13 raat live fail): Live mein toolConfig
   forcing nahi chalta, model hukam par tool call kiye baghair
   "access nahi hai" bol sakta hai. User ki baat PC task ho aur
   model turn khatam honay tak pc_command na aaya ho to ek dafa
   clientContent correction se tool call lazmi karwaya jata hai. */
/*NUDGE_START*/
/* Task pehchan sirf verb/hukum se hai, sirf noun (youtube, folder,
   vs code) se nahi: "VS Code kya hai?" sawal hai, pc_command nahi.
   Aam shaklein lazmi: screen dikhao, Gmail check karo, open Chrome,
   delete kar do, kr do, Urdu script. Agent "access nahi" bole aur
   user ki baat task jaisi thi to bhi nudge jata hai. */
const LIVE_TASK_RE=/\\b(kholo|khol do|kholna|band karo|band kar do|band kr do|chalao|chala do|banao|bana do|likho|likh do|dikhao|dikha do|check karo|check kr do|check kar do|open karo|open kar do|open|close karo|close|delete karo|delete kar do|delete kr do|delete|mita do|bhejo|bhej do|search karo|dhoondo|download karo|play karo|lagao|laga do|screenshot|tasveer lo|save karo|install karo|rename karo|copy karo|move karo|type karo|click karo|start karo|restart karo|barhao|ghatao|kam karo|zyada karo)\\b/i;
const LIVE_GENERIC_TASK_RE=/(^|\\s)(haan\\s+|han\\s+|ye\\s+|woh\\s+)?(kar do|kr do|kardo|karde|krde|kar dena)(\\s|$|[.!?])/i;
const LIVE_PC_BATAO_RE=/\\b(pc|system|screen|gmail|email|maloomat|folder|file|chrome|youtube)\\b[^.!?]{0,30}\\b(batao|bata do|dikhao|check)\\b/i;
const LIVE_QUESTION_RE=/\\b(kya hai|kya hota|kya hoti|ka matlab|what is|kyun|kaisa hai|kaisi hai|kese ho|kaise ho)\\b|کیا ہے|کیا ہوتا/i;
const LIVE_PC_NOUN_RE=/\\b(pc|computer|screen|gmail|email|chrome|youtube|vs code|vscode|folder|file|notepad|calculator|system)\\b/i;
const LIVE_NO_ACCESS_RE=/(access nahi|system access|nahi kar sakta|don't have access|do not have access|no access|رسائی نہیں|نہیں کر سکتا)/i;
const LIVE_URDU_TASK_RE=/(کھولو|کھول دو|بند کرو|چلاؤ|بناؤ|لکھو|دکھاؤ|چیک کرو|حذف کرو|حذف کر دو|ڈیلیٹ|بھیجو|تلاش کرو|ڈھونڈو|کر دو|اسکرین دکھاؤ)/;
function liveTaskLike(u){
 const task=String(u||"").trim();if(!task)return false;
 if(LIVE_URDU_TASK_RE.test(task))return true;
 if(LIVE_QUESTION_RE.test(task)&&!/(kholo|dikhao|check karo|kar do|kr do)/i.test(task))return false;
 return LIVE_TASK_RE.test(task)||LIVE_GENERIC_TASK_RE.test(task)||LIVE_PC_BATAO_RE.test(task);
}
function liveLooseTaskLike(u){
 const task=String(u||"").trim();if(!task)return false;
 if(liveTaskLike(task))return true;
 if(LIVE_QUESTION_RE.test(task))return false;
 return LIVE_PC_NOUN_RE.test(task)||/(کروم|اسکرین|فائل|فولڈر|جی میل|یوٹیوب)/.test(task);
}
function liveShouldNudge(u,a,toolCalled){
 if(toolCalled)return false;
 if(liveTaskLike(u))return true;
 return LIVE_NO_ACCESS_RE.test(String(a||""))&&liveLooseTaskLike(u);
}
/* Duplicate fc.id gate: wohi tool call dobara deliver ho to kaam
   dobara nahi chalta, pehla natija hi wapas jata hai. Naya fc.id
   ke saath wohi command legit repeat hai aur chalega. */
function makeToolIdGate(limit){
 const seen=new Map();
 return{has:function(id){return seen.has(id)},
  run:function(id,fn){
   if(seen.has(id))return{first:false,promise:seen.get(id)};
   const promise=Promise.resolve().then(fn);
   seen.set(id,promise);
   while(seen.size>(limit||50))seen.delete(seen.keys().next().value);
   return{first:true,promise:promise};
  }};
}
/*NUDGE_END*/
let liveToolCalledForTask=false,liveNudgeSentFor="";
function maybeNudgeLiveToolCall(u,a){
 const task=String(u||"").trim();
 if(!task||!liveWs||liveWs.readyState!==1)return;
 if(liveNudgeSentFor===task)return;
 if(!liveShouldNudge(task,a,liveToolCalledForTask))return;
 liveNudgeSentFor=task;
 voiceDiag("Model ne tool call nahi kiya tha, correction bhej kar pc_command lazmi karwaya");
 liveWs.send(JSON.stringify({clientContent:{turns:[{role:"user",parts:[{text:"[System correction: user ne PC ka kaam kaha tha: \\\""+task+"\\\". Tum ne pc_command tool call nahi kiya. PC ka access tumhare paas HAI, mana karna ya access na honay ka kehna jhoot hai. Abhi foran pc_command tool call karo isi kaam ke liye, natural-language command mein. Pehle chhota sa jumla bolo ke kar raha hoon yaar, phir tool call karo.]"}]}],turnComplete:true}}));
}
function dostLiveToolError(err){
 const raw=String((err&&err.message)||err||"");
 if(/pair|code|invalid|unauth|401|403|session/i.test(raw))
  return "Pairing ka masla hai yaar, is liye command PC tak nahi gaya. Desktop app se naya pairing code bana kar phone dobara joro, phir wohi kaam dobara keh do. Ye access ki kami nahi, sirf pairing ka masla hai — user ko yehi asal wajah batao, ho gaya mat kaho.";
 if(/offline|fetch|network|failed to fetch/i.test(raw))
  return "Internet ya PC se rabta nahi ho raha yaar, is liye command nahi gaya. PC par PC Agent app khula rakho aur internet check karo, phir wohi kaam dobara keh do. Ye access ki kami nahi hai — user ko yehi asal wajah batao, ho gaya mat kaho.";
 return "Command PC tak nahi gaya yaar, kuch technical masla aaya. Dobara try karo, phir bhi na ho to chat se wohi kaam bhej do. Ye access ki kami nahi hai — user ko yehi batao, raw English error na parho, ho gaya mat kaho.";
}

let lastLiveCmd={text:"",at:0,failed:false};
function normalizePcCommand(command){
 const raw=String(command||"").trim();
 let m=raw.match(/^start\\s+(?:chrome\\s+)?((?:https?:\\/\\/|www\\.)[^\\s]+|[a-z0-9.-]+\\.[a-z]{2,}(?:\\/[^\\s]*)?)$/i);
 if(m)return (/youtube/i.test(m[1])?"YouTube":m[1].replace(/^https?:\\/\\//,""))+" Chrome mein kholo";
 if(/^start\\s+chrome$/i.test(raw))return "Chrome kholo";
 if(/^code$/i.test(raw))return "VS Code kholo";
 if(/^systeminfo$/i.test(raw))return "PC ki system maloomat batao";
 return raw;
}
const liveToolGate=makeToolIdGate(50);
async function liveToolCommand(fc){
 if(!fc||fc.id==null)return liveToolCommandOnce(fc);
 const gate=liveToolGate.run(fc.id,()=>liveToolCommandOnce(fc));
 if(gate.first)return gate.promise;
 const result=await gate.promise;
 if(liveWs&&liveWs.readyState===1){
  liveWs.send(JSON.stringify({toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{result}}]}}));
 }
 return result;
}
async function liveToolCommandOnce(fc){
 const command=normalizePcCommand((fc.args&&fc.args.command)||"");
 let result;
 if(fc.name==="pc_command"&&command&&lastLiveCmd.failed&&lastLiveCmd.text===command.toLowerCase()&&Date.now()-lastLiveCmd.at<120000){
  result="Yehi kaam abhi fail hua tha yaar, wohi command dobara nahi bheja. User ko asal wajah batao aur poochho ke dobara try karun ya nahi; khud repeat mat karo, ho gaya mat kaho.";
 }else if(fc.name!=="pc_command"){
  result="Ye tool maujood nahi hai. PC ka kaam ho to pc_command tool use karo.";
 }else if(!command){
  result="Command khaali tha, PC par kuch nahi bheja. User se saaf poochho kya karna hai.";
 }else if(pcOnline===false){
  /* PC offline maloom hai to command queue mein daal kar model ko
     10 minute khamosh intezar nahi karwana; asal wajah foran do.
     Purana command baad mein achanak chal bhi nahi jayega. */
  result="PC abhi offline hai yaar, is liye ye kaam abhi nahi ho sakta. PC par PC Agent app khula rakho aur internet check karo, phir wohi kaam dobara keh do. Ye access ki kami nahi hai, sirf PC band ya offline hai — user ko yehi asal wajah dost lehje mein batao, ho gaya mat kaho.";
  voiceDiag("PC offline hai — command queue mein nahi dala, wajah call par bata di");
 }else{
  try{
   setState("thinking","PC ko bhej raha hoon…");
   const queued=await queueCommand(command,{idempotency_key:fc.id?"call-tool:"+fc.id:undefined});
   const myQueueId=queued.queue_id;callQueueId=myQueueId;
   const deadline=Date.now()+10*60*1000;
   let offlinePolls=0,myReply="",myStatus="";
   while(callOn&&liveWs&&Date.now()<deadline){
    const pr=await poll(true,myQueueId);
    if(pr&&pr.reply)myReply=pr.reply;
    if(pr&&pr.status)myStatus=pr.status;
    if(pr&&pr.finished)break;
    if(pcOnline===false&&myStatus==="queued"){
     if(++offlinePolls>=4)break;
    }else offlinePolls=0;
    await new Promise(r=>setTimeout(r,800));
   }
   if(myReply)result=myReply;
   else if(offlinePolls>=4)result="PC offline ho gaya hai yaar, is liye kaam abhi nahi hua. Command queue mein para hai, PC par PC Agent app khultay hi chalega; na chahiye ho to Stop dabao. Ye access ki kami nahi hai — user ko yehi asal wajah dost lehje mein batao, ho gaya mat kaho.";
   else result="PC task ki halat: "+(myStatus||"maloom nahi")+". Jawab abhi nahi aaya, ho gaya mat kaho; user ko batao ke kaam chat mein nazar aayega.";
  }catch(err){
   result=dostLiveToolError(err);
   voiceDiag("PC command nahi gaya: "+String((err&&err.message)||err));
  }
 }
 if(fc.name==="pc_command"&&command)lastLiveCmd={text:command.toLowerCase(),at:Date.now(),failed:/nahi ho saka|nahi gaya|offline|fail|masla|approval ka intezar/i.test(String(result||""))};
 if(liveWs&&liveWs.readyState===1){
  liveWs.send(JSON.stringify({toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{result}}]}}));
 }
 if(callOn&&liveOn)setState("listening","Bolo, sun raha hoon…");
 return result;
}
function liveMicStart(){
 liveCtx=new(window.AudioContext||window.webkitAudioContext)();
 const source=liveCtx.createMediaStreamSource(callStream);
 liveProcessor=liveCtx.createScriptProcessor(4096,1,1);
 const silent=liveCtx.createGain();silent.gain.value=0;
 const rate=liveCtx.sampleRate;
 liveProcessor.onaudioprocess=(e)=>{
  if(!liveWs||liveWs.readyState!==1||!liveSetupDone)return;
  const input=e.inputBuffer.getChannelData(0);
  let sum=0;for(const x of input)sum+=x*x;
  $("levelBar").style.width=Math.min(100,Math.round(Math.sqrt(sum/input.length)*420))+"%";
  const ratio=rate/16000,outLen=Math.floor(input.length/ratio),pcm=new Int16Array(outLen);
  for(let i=0;i<outLen;i++){const v=input[Math.floor(i*ratio)];pcm[i]=Math.max(-32768,Math.min(32767,Math.round(v*32767)))}
  liveWs.send(JSON.stringify({realtimeInput:{audio:{data:liveB64(pcm.buffer),mimeType:"audio/pcm;rate=16000"}}}));
 };
 source.connect(liveProcessor);liveProcessor.connect(silent);silent.connect(liveCtx.destination);
}
async function startLiveCall(){
 /* true = Live jud gayi; false = wajah diag mein hai, fallback chalao */
 try{
  setState("thinking","Live call jor raha hoon\\u2026");
  const r=await fetch("/remote/live-token",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE})});
  const data=await r.json().catch(()=>({}));
  if(!r.ok||!data.token)throw new Error("token nahi mila (HTTP "+r.status+(data.error?" "+data.error:"")+")");
  await unlockAudio();
  if(playCtx&&playCtx.state==="suspended")await playCtx.resume();
  const voice=(()=>{try{const v=localStorage.getItem("pcagent_voice_v3cheeky");return["Puck","Achird","Fenrir","Sadachbia","Zubenelgenubi","Umbriel"].includes(v)?v:"Fenrir"}catch{return"Fenrir"}})();
  if(data.mood)applyMood(data.mood,false);
  return await new Promise((resolve)=>{
   let settled=false;
   const done=(ok,why)=>{if(settled)return;settled=true;if(!ok){voiceDiag("Live call nahi judi: "+why+" \\u2014 purani call chala raha hoon");stopLiveCall()}resolve(ok)};
   const killer=setTimeout(()=>done(false,"12 second mein jawab nahi aaya"),12000);
   const ws=new WebSocket("wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token="+encodeURIComponent(data.token));
   liveWs=ws;
   ws.onopen=()=>{
    ws.send(JSON.stringify({setup:{
     model:"models/"+data.model,
     generationConfig:{responseModalities:["AUDIO"],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:voice}}}},
     systemInstruction:{parts:[{text:(mood.instruction?mood.instruction+" ":"")+"Tum wohi PC Agent ho jo isi chat mein hai — koi alag call agent, naya model ya doosri shakhsiyat nahi. Call sirf isi chat ka awaaz wala mode hai: wohi dost, wohi brain, wohi yaadein, wohi mood aur wohi guftagu. Chat mein jo baat hui woh tumhein yaad hai, call ki baat bhi isi chat mein likhi jati hai. PC ka kaam bhi wohi chat wala brain/job nizam karega. User ke asal best friend jaisay, jaise paas baitha yaar. Hamesha Roman Urdu mein baat karo. Lehja naram, apna sa aur dil se ho, announcer ya overacting wala bilkul nahi, bas awaaz saaf aur buland rakho taake phone par achhi sunai de. Chhoti chhoti lines bolo, natural ruk ruk kar, kabhi halki si hansi. User ko yaar, tum, tujhe keh kar bulao, aap, janab, Bhai ya Sir kabhi na kaho, sirf yaar/tum. Casual baat dost ki tarah karo, har baat task na banao: 'kya kr raha ha' par sirf asal chal raha kaam batao, purana kaam na dohrayo; 'kch new chahty ha kya tm' tumhari khwahishon ka sawal hai, apni khwahishen/kamiyan batao; 'aaj kese mood ha tera' par apna mood batao; adhoori baat par naam ya kaam invent na karo, dost lehje mein poochho. Shararat sirf halki si. HALKA DOSTANA ROAST kar sakte ho, khaas taur par jab user gussa kare ya mood kharab ho: pehle saath do aur hansane ki koshish karo, phir doston ki tarah thoda roast karo. Mirchi bohat kam, zyada tar halka maza. Kabhi zaleel ya insult nahi, hassas topic par roast kabhi nahi, yaad ki baat invent kabhi na karo. Gussa zyada ho to roast band, pehle mood theek karo. PC KA KAAM: jab user PC par koi kaam kahe (VS Code ya koi app kholna, file ya folder, screenshot, system ki maloomat, koi command, kuch banana ya badalna) to pehle mana bilkul mat karo, foran lazmi pc_command tool use karo, command saaf alfaz mein likho. Sirf baat-cheet, sawal jawab ya mazaak ho to tool mat use karo. Tool ka result aane se pehle ho gaya kabhi na kaho. Agar approval screen aaye to user ko bolo ke screen par approval dabao, hassas kaam par bilkul serious raho. BASIC TRAINING: jo kaam user ne kaha hi nahi woh invent kabhi na karo, samajh na aaye to chhota sawal poochho. Khuli app dobara kholne ko kabhi na kaho, command mein saaf likho ke khuli hui app ki usi window mein kaam kare. App ke andar ka kaam ho to command mein saaf likho ke mouse aur keyboard se, screen par nazar aanay walay tareeqay se kare, peeche se shortcut na mare. Folder/file ka kaam screen click se nahi, dedicated tareeqay se karne ko kaho. Tool result mein koi step fail likha ho to woh kaam ho gaya kabhi na kaho, saaf batao kya hua aur kya nahi hua, wajah Roman Urdu mein, raw English error kabhi na parho. Call shuru hotay hi khud koi task na chalao. User rukne ya control wapas lene ko kahe to foran ruko. Mukhtasar bolo, jhooti baat kabhi mat banao."+(data.context?" "+data.context:"")+PC_ACCESS_LIVE}]},
     tools:[{functionDeclarations:[{name:"pc_command",description:"User ke asal PC par kaam karne ka tool. User PC par koi bhi kaam kahe — VS Code ya koi app kholna, file ya folder banana ya badalna, code likhna, screenshot, system ki maloomat — to lazmi yehi tool call karo, mana kabhi mat karo, access tumhare paas hai. Command hamesha natural-language task mein likho, masalan: YouTube Chrome mein kholo; VS Code kholo; PC ki system maloomat batao. Raw shell kabhi nahi: start, code, systeminfo, cmd, powershell mana hai.",parameters:{type:"OBJECT",properties:{command:{type:"STRING",description:"PC par karne wala kaam natural-language task mein, raw shell kabhi nahi"}},required:["command"]}}]}],
     inputAudioTranscription:{},outputAudioTranscription:{}
    }}));
   };
   ws.onmessage=async(ev)=>{
    const text=typeof ev.data==="string"?ev.data:await ev.data.text();
    let msg;try{msg=JSON.parse(text)}catch{return}
    if(msg.setupComplete){
     liveOn=true;liveSetupDone=true;clearTimeout(killer);
     voiceDiag("Live call on hai, awaaz "+voice+" \\u00b7 PC kaam bhi isi call se hoga");
     setState("listening","Call live hai \\u2014 bolo, sun raha hoon.");
     liveMicStart();
     ws.send(JSON.stringify({clientContent:{turns:[{role:"user",parts:[{text:"[Call shuru ho gayi hai. Naram dost lehje mein, saaf buland awaaz mein salaam karo aur poochho, kaisa hai yaar.]"}]}],turnComplete:true}}));
     done(true);
     return;
    }
    if(msg.toolCall&&Array.isArray(msg.toolCall.functionCalls)){
     liveToolCalledForTask=true;
     const calls=msg.toolCall.functionCalls;
     liveToolChain=liveToolChain.then(async()=>{for(const fc of calls)await liveToolCommand(fc)}).catch(()=>{});
    }
    if(msg.toolCallCancellation)voiceDiag("Tool call cancel ho gaya, PC par chal raha kaam chat mein nazar aayega");
    const sc=msg.serverContent;if(!sc)return;
    if(sc.interrupted){liveClearPlayback();if(liveOn)setState("listening");voiceDiag("Tokna suna gaya, awaaz rok di")}
    if(sc.inputTranscription&&sc.inputTranscription.text){if(!liveUserLine){liveToolCalledForTask=false;liveNudgeSentFor=""}liveUserLine+=sc.inputTranscription.text;showLine("Tum: "+liveUserLine)}
    if(sc.outputTranscription&&sc.outputTranscription.text){liveAgentLine+=sc.outputTranscription.text;showLine(liveAgentLine);$("reply").textContent="PC Agent: "+liveAgentLine}
    if(sc.turnComplete){const _u=liveUserLine,_a=liveAgentLine;flushLiveTranscript();maybeNudgeLiveToolCall(_u,_a);if(_u.trim())liveToolCalledForTask=false}
    const parts=(sc.modelTurn&&sc.modelTurn.parts)||[];
    for(const part of parts){
     if(part.inlineData&&part.inlineData.data){liveQueue.push(liveUnb64(part.inlineData.data));livePlayNext()}
    }
   };
   ws.onerror=()=>{if(!liveSetupDone){clearTimeout(killer);done(false,"connection error")}};
   ws.onclose=(ev)=>{
    if(!liveSetupDone){clearTimeout(killer);done(false,"band ho gayi, code "+ev.code+(ev.reason?" "+ev.reason:""));return}
    if(callOn){voiceDiag("Live call band ho gayi (code "+ev.code+") \\u2014 dobara Start call dabao");endCall("Live call band ho gayi, mic band hai. Dobara start kar sakte ho.")}
   };
  });
 }catch(err){
  voiceDiag("Live call nahi judi: "+(err&&err.message||err)+" \\u2014 purani call chala raha hoon");
  stopLiveCall();
  return false;
 }
}
/* Call asal mein band: pending awaaz/command cancel (voiceGen),
   mic tracks stop, audio context band. Chat section mein ya page
   background mein jaate hi yehi chalta hai, background listening
   bilkul nahi. PC par chal raha kaam nahi rukta, woh chat mein
   nazar aayega; rokna ho to Stop hai. */
function endCall(msg){
 const wasOn=callOn||!!callStream;
 stopLiveCall();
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
 if(volume<0.6){volume=1;if(playGain)playGain.gain.value=voiceGainValue();$("volume").value=100;$("volumeVal").textContent="100%";try{localStorage.setItem("pcAgentVolume","100")}catch{}}
 try{
  setState("thinking","Mic khol raha hoon\\u2026");
  callStream=await openMic();
  callOn=true;$("callLabel").textContent="End call";$("call").classList.add("on");
  const track=callStream.getAudioTracks()[0],settings=track&&track.getSettings?track.getSettings():{};
  $("conn").textContent="Mic ready"+(settings.echoCancellation?" \\u00B7 echo cancel on":"")+(settings.noiseSuppression?" \\u00B7 noise cancel on":"")+". Live connection "+(ws&&ws.readyState===1?"on hai.":"jor raha hai\\u2026");
  if(await startLiveCall())return;
  if(!callOn)return;
  setState("listening","Call on hai \\u2014 bolo, main sun raha hoon.");
  callLoop();
  speak("Haan yaar, sun raha hoon.");
 }catch(err){
  callOn=false;$("callLabel").textContent="Start call";$("call").classList.remove("on");
  setState("error",micError(err));
 }
});
$("interrupt").addEventListener("click",()=>{liveClearPlayback();cancelPendingVoice();setState(callOn?"listening":"idle","Rok diya \\u2014 bolo, main sun raha hoon.")});
$("upload").addEventListener("click",async()=>{
 const f=$("file").files[0];if(!f){$("filestatus").textContent="Pehle file choose karo.";return}
 $("upload").disabled=true;$("filestatus").textContent="Bhej raha hoon\u2026";
 try{
  await uploadPrepared(f);
  $("filestatus").textContent="File PC ko bhej di. PC app Downloads/PC Agent Inbox mein save karegi.";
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
$("volume").addEventListener("input",()=>{volume=Number($("volume").value)/100;$("volumeVal").textContent=$("volume").value+"%";if(audioEl)audioEl.volume=volume;if(playGain)playGain.gain.value=voiceGainValue();try{localStorage.setItem("pcAgentVolume",$("volume").value)}catch{}});
$("file").addEventListener("change",()=>{const f=$("file").files[0];$("fileName").textContent=f?f.name:"File choose karo (2 MB tak)"});
document.addEventListener("visibilitychange",()=>{if(document.hidden){endCall("Page background mein gaya, call aur mic band kar diye.");stopChatRecording(true);endHold(true)}});
function closeSheets(){document.querySelectorAll(".sheet.open").forEach(s=>{if(s.id!=="approval")s.classList.remove("open")});if(!$("approval").classList.contains("open"))$("scrim").classList.remove("open")}
function openSheet(id){closeSheets();$(id).classList.add("open");$("scrim").classList.add("open")}
$("kbBtn").addEventListener("click",()=>{unlockAudio();openSheet("cmdSheet");setTimeout(()=>$("cmd").focus(),350)});
$("settingsBtn").addEventListener("click",()=>openSheet("settingsSheet"));
$("scrim").addEventListener("click",closeSheets);
/* ---- v4 Chat mode (Call mode above is the orb screen) ---- */
let chatMsgs=[],chatQueueId=null,chatSuppress=false,sendChatBusy=false,attachFile=null,chatRec=null,chatRecChunks=[],downloadsBaseline=null,chatRecCancel=false;
const NL=String.fromCharCode(10);
function saveChat(){try{localStorage.setItem("pcAgentChatV1",JSON.stringify(chatMsgs.slice(-60)))}catch{}}
function loadChat(){try{chatMsgs=JSON.parse(localStorage.getItem("pcAgentChatV1")||"[]")}catch{chatMsgs=[]}if(!Array.isArray(chatMsgs))chatMsgs=[]}
function isImageName(n){return /\.(png|jpe?g|gif|webp)$/i.test(String(n||""))}
async function fetchFileBlob(id){const r=await fetch("/remote/file/download?id="+encodeURIComponent(id),{headers:{"X-Remote-Code":CODE}});if(!r.ok)throw new Error("file "+r.status);return r.blob()}
function renderMsg(m){
 const log=$("chatLog");const div=document.createElement("div");div.className="msg "+m.role;
 if(m.source||m.kind){const tag=document.createElement("div");tag.className="steps";tag.textContent=(m.source==="phone"?"Phone":"PC")+(m.kind==="call"?" \u00b7 Call":"");div.appendChild(tag)}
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
function syncChat(d,q,t,rep,targetQueueId){
 const myQueueId=targetQueueId??queueId;
 if(!myQueueId)return;
 const m=agentMsgFor(myQueueId);
 const steps=[];
 if(rep){(rep.steps_done||[]).forEach(s=>steps.push("Done: "+s.action));(rep.failures||[]).forEach(f=>steps.push("Fail: "+(f.reason||"")))}
 if(steps.length)m.steps=steps.join(NL);
 if(d&&d.expired&&d.expiry_reason)m.text=d.expiry_reason;
 else if(rep&&rep.reply)m.text=rep.reply;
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
 if(ap){const mine=approvalFor&&String(approvalFor.queue_id)===String(myQueueId);
  if(d.needs_approval||mine)ap.classList.toggle("open",!!d.needs_approval);
  if(d.needs_approval)$("chatApprovalText").textContent=approvalTextFor(d,q)}
 const finished=["done","failed","stopped","expired"].includes(t&&t.status)||["done","failed","stopped","expired"].includes(q&&q.status);
 if(String(myQueueId)===String(chatQueueId)){
  $("chatStop").classList.toggle("show",!finished);
  if(finished)chatQueueId=null;
 }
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
  const targetQueueId=chatQueueId||queueId;
  if(targetQueueId){if(timer)clearInterval(timer);timer=setInterval(()=>poll(false,targetQueueId),1500);poll(false,targetQueueId)}}
 if(mode==="call"&&!callOn)setState("idle","Start call dabao, phir bolo.");
}
$("modeChat").addEventListener("click",()=>setMode("chat"));
$("modeCall").addEventListener("click",()=>{unlockAudio();setMode("call");if(!callOn)$("call").click()});
$("imgViewer").addEventListener("click",()=>$("imgViewer").classList.remove("open"));
$("clearChat").addEventListener("click",async()=>{if(!confirm("Saari chat history database se clear kar dun? PC par bhi saaf ho jayegi, ye wapas nahi ayegi. Memory waisi ki waisi rahegi."))return;const d=await api("/remote/conversation",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE})}).catch(()=>null);if(d&&d.ok){chatMsgs=[];convAfter=0;saveChat();renderChat();closeSheets()}else{alert("History clear nahi hui, server se rabta nahi hua. Dobara koshish karo.")}});
const UPLOAD_LIMIT=2*1024*1024;
function fmtMB(n){return (n/1024/1024).toFixed(1)+" MB"}
function blobToBase64(blob){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(",")[1]||"");r.onerror=()=>rej(new Error("File parhi nahi gayi, dobara try karo."));r.readAsDataURL(blob)})}
/* Tasveer upload se pehle phone par hi chhoti karo: max 1600px, JPEG
   quality 0.82. Pehle poori file ki kai copies memory mein banti theen
   (arrayBuffer + binary string + base64) aur bari photo par low-memory
   error aata tha. Ab ek hi copy banti hai aur aam phone photo bhi
   2 MB limit ke andar chali jati hai. */
async function prepareUpload(f){
 const isImage=/^image\\//.test(f.type||"")||/\\.(png|jpe?g|webp|heic|heif)$/i.test(f.name||"");
 if(isImage&&!/gif/i.test(f.type||"")){
  try{
   let bmp=null;
   if(window.createImageBitmap){try{bmp=await createImageBitmap(f)}catch{}}
   if(!bmp){const url=URL.createObjectURL(f);try{bmp=await new Promise((res,rej)=>{const img=new Image();img.onload=()=>res(img);img.onerror=rej;img.src=url})}finally{URL.revokeObjectURL(url)}}
   const w0=bmp.width||bmp.naturalWidth,h0=bmp.height||bmp.naturalHeight;
   const scale=Math.min(1,1600/Math.max(w0,h0));
   const canvas=document.createElement("canvas");
   canvas.width=Math.max(1,Math.round(w0*scale));canvas.height=Math.max(1,Math.round(h0*scale));
   canvas.getContext("2d").drawImage(bmp,0,0,canvas.width,canvas.height);
   if(bmp.close)bmp.close();
   const blob=await new Promise(res=>canvas.toBlob(res,"image/jpeg",0.82));
   canvas.width=0;canvas.height=0;
   if(blob&&(blob.size<f.size||f.size>UPLOAD_LIMIT)){
    if(blob.size>UPLOAD_LIMIT)throw new Error("Tasveer chhoti karne ke baad bhi "+fmtMB(blob.size)+" hai, limit 2 MB hai. Koi chhoti tasveer bhejo.");
    return {blob,name:(f.name||"tasveer").replace(/\\.[^.]*$/,"")+".jpg"};
   }
  }catch(err){if(err&&/limit 2 MB/.test(err.message))throw err;/* decode na ho to asal file wala rasta */}
 }
 if(f.size>UPLOAD_LIMIT)throw new Error("File "+fmtMB(f.size)+" hai, limit 2 MB hai. "+(isImage?"Ye tasveer phone par chhoti nahi ho saki, koi chhoti tasveer bhejo.":"2 MB se chhoti file bhejo."));
 return {blob:f,name:f.name};
}
async function uploadPrepared(f){
 const prep=await prepareUpload(f);
 const data=await blobToBase64(prep.blob);
 const d=await api("/remote/file",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,name:prep.name,data})});
 if(!d.ok)throw new Error(d.error||"File nahi gayi, dobara try karo.");
 return d;
}
async function uploadChatFile(f){return uploadPrepared(f)}
async function sendChat(){
 if(sendChatBusy)return;
 sendChatBusy=true;
 try{await sendChatOnce()}finally{sendChatBusy=false}
}
async function sendChatOnce(){
 await unlockAudio();
 const text=$("chatInput").value.trim();
 if(!text&&!attachFile)return;
 const f=attachFile;attachFile=null;$("attachRow").classList.remove("show");$("chatFile").value="";
 $("chatInput").value="";$("chatInput").style.height="auto";
 addChatMsg("user",text,f?{name:f.name}:null);
 $("chatStop").classList.add("show");
 try{
  if(f){await uploadChatFile(f);
   addChatMsg("agent","File PC ko bhej di. PC app Downloads/PC Agent Inbox mein save karegi.")}
  if(text){chatSuppress=true;let queued;
   try{queued=await queueCommand(text)}finally{chatSuppress=false}
   const myQueueId=queued.queue_id;chatQueueId=myQueueId;agentMsgFor(myQueueId);
   if(timer)clearInterval(timer);timer=setInterval(()=>poll(false,myQueueId),1500);poll(false,myQueueId)}
  else $("chatStop").classList.remove("show");
 }catch(err){addChatMsg("agent","Masla: "+err.message);$("chatStop").classList.remove("show")}
}
$("chatSend").addEventListener("click",sendChat);
$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendChat()}});
$("chatInput").addEventListener("input",()=>{const el=$("chatInput");el.style.height="auto";el.style.height=Math.min(120,el.scrollHeight)+"px"});
$("chatFile").addEventListener("change",()=>{
 const f=$("chatFile").files[0];if(!f)return;
 if(f.size>2*1024*1024&&!/^image\\//.test(f.type||"")){addChatMsg("agent","File "+fmtMB(f.size)+" hai, limit 2 MB hai. 2 MB se chhoti file bhejo, tasveer ho to woh khud chhoti ho jayegi.");$("chatFile").value="";return}
 attachFile=f;$("attachName").textContent=f.name;$("attachRow").classList.add("show");$("chatInput").focus();
});
$("attachRemove").addEventListener("click",()=>{attachFile=null;$("chatFile").value="";$("attachRow").classList.remove("show")});
$("screenBtn").addEventListener("click",async()=>{
 await unlockAudio();addChatMsg("user","PC ki screen dikhao");$("chatStop").classList.add("show");
 chatSuppress=true;let queued;
 try{queued=await queueCommand("__pc_agent_screen__")}catch(err){addChatMsg("agent","Masla: "+err.message);$("chatStop").classList.remove("show");return}
 finally{chatSuppress=false}
 const myQueueId=queued.queue_id;chatQueueId=myQueueId;const m=agentMsgFor(myQueueId);m.text="Screen le raha hoon...";saveChat();renderChat();
 if(timer)clearInterval(timer);timer=setInterval(()=>poll(false,myQueueId),1500);poll(false,myQueueId);
});
$("chatStop").addEventListener("click",async()=>{
 cancelPendingVoice();
 const targetQueueId=chatQueueId||queueId;
 let stopped=!targetQueueId,why="";
 if(targetQueueId){try{const d=await api("/remote/stop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,queue_id:targetQueueId})});stopped=!!d.ok;why=d.error||""}catch(e){why="network: "+((e&&e.name)||e)}}
 if(timer)clearInterval(timer);
 $("chatStop").classList.remove("show");
 addChatMsg("agent",stopped?"Rok diya.":"Awaaz rok di, lekin PC ka kaam rokna confirm nahi hua yaar: "+(why||"server ne wajah nahi di")+" \u2014 dobara Stop dabao ya PC par check karo.");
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
let convAfter=0,convSyncing=false;
async function syncConversation(){
 if(convSyncing)return;convSyncing=true;
 try{
  const d=await api("/remote/conversation?after="+convAfter+"&limit=100");
  if(!d.ok||!Array.isArray(d.messages))return;
  let changed=false;
  d.messages.forEach(sm=>{
   convAfter=Math.max(convAfter,sm.id||0);
   if(chatMsgs.some(x=>x.sid===sm.id))return;
   if(sm.ref&&chatMsgs.some(x=>x.ref===sm.ref))return;
   /* Apna bheja message local pehle se hai: usi ko server id de do */
   const local=chatMsgs.find(x=>!x.sid&&x.role===sm.role&&x.text===sm.text);
   if(local){local.sid=sm.id;local.source=sm.source;local.kind=sm.kind;changed=true;return}
   /* Agent placeholder (qid wala) server jawab se badal do, duplicate nahi */
   if(sm.role==="agent"){const ph=chatMsgs.find(x=>x.role==="agent"&&x.qid&&!x.sid);if(ph){ph.sid=sm.id;ph.text=sm.text;ph.source=sm.source;ph.kind=sm.kind;changed=true;return}}
   chatMsgs.push({role:sm.role,text:sm.text,sid:sm.id,ref:sm.ref,source:sm.source,kind:sm.kind,at:Date.now()});changed=true;
  });
  if(changed){chatMsgs=chatMsgs.slice(-80);saveChat();renderChat()}
 }catch{}finally{convSyncing=false}
}

/* WEB PUSH: service worker + subscription. iPhone par push sirf tab
   chalta hai jab page Home Screen par app ki tarah add ho (iOS 16.4+);
   aam Safari tab mein Notification API nahi milti, wajah saaf dikhti hai. */
function pushStatus(t){const el=$("pushStatus");if(el)el.textContent=t}
function b64urlToU8(s){const pad="=".repeat((4-s.length%4)%4);const bin=atob((s+pad).replace(/-/g,"+").replace(/_/g,"/"));const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
async function pushState(){
 const btn=$("pushBtn");if(!btn)return;
 if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
  btn.disabled=true;
  pushStatus(/iphone|ipad/i.test(navigator.userAgent)?"iPhone par notification ke liye pehle Share dabaa kar Add to Home Screen karo, phir wahan se app khol kar yahan on karo.":"Is browser mein push notification nahi chalta. Chrome mein khol kar try karo.");
  return;
 }
 try{
  const reg=await navigator.serviceWorker.getRegistration("/");
  const sub=reg?await reg.pushManager.getSubscription():null;
  const d=await api("/remote/push");
  if(sub&&d.ok&&d.enabled){btn.textContent="Notification band karo";pushStatus("Notification on hai. Kaam ho jaye ya approval chahiye ho to phone par ayega.")}
  else{btn.textContent="Notification on karo";pushStatus(d.ok&&!d.configured?"Server par notification ki keys abhi nahi lagi hain, deploy ke waqt lagengi. Tab tak ye on nahi hoga.":"Kaam ho jaye ya approval chahiye ho to phone par notification ayega.")}
 }catch{pushStatus("Notification ki haalat check nahi hui, dobara try karo.")}
}
async function pushToggle(){
 const btn=$("pushBtn");btn.disabled=true;
 try{
  const reg=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
  await navigator.serviceWorker.ready;
  const existing=await reg.pushManager.getSubscription();
  if(existing){
   await api("/remote/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"unsubscribe",endpoint:existing.endpoint})});
   await existing.unsubscribe();
   pushStatus("Notification band kar diya hai.");
  }else{
   const perm=await Notification.requestPermission();
   if(perm!=="granted"){pushStatus("Notification ki permission mana ho gayi hai. Browser ki site settings mein Notifications ko Allow karo, phir dobara try karo.");return}
   const d=await api("/remote/push");
   if(!d.ok||!d.public_key){pushStatus("Server par notification ki keys abhi nahi lagi hain, deploy ke waqt lagengi.");return}
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64urlToU8(d.public_key)});
   const r=await api("/remote/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,subscription:sub.toJSON()})});
   if(!r.ok){await sub.unsubscribe().catch(()=>{});pushStatus("Notification save nahi hua, dobara try karo.");return}
   pushStatus("Notification on ho gaya hai. Test bhej raha hoon\\u2026");
   await api("/remote/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:CODE,action:"test"})}).catch(()=>null);
  }
 }catch(err){pushStatus("Notification on nahi hua: "+(err&&err.message?err.message:"error"))}
 finally{btn.disabled=false;pushState()}
}
const pushBtnEl=$("pushBtn");if(pushBtnEl)pushBtnEl.addEventListener("click",pushToggle);
pushState();
loadChat();renderChat();syncConversation();setInterval(syncConversation,5000);
try{setMode(localStorage.getItem("pcAgentMode")==="call"?"call":"chat")}catch{setMode("chat")}
connectWs();loadPersona();loadMood();loadDownloads();setInterval(loadDownloads,30000);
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
var MEMORY_KINDS = ["preference", "mood", "habit", "personality", "fact", "project", "person", "wishlist", "lesson"];
var SECRET_RE = /(password|passwd|pwd|passcode|token|secret|api[_\s-]?key|otp|one[-\s]?time code|pin code|cvv|card number|credit card|debit card|bank account|iban|private key|bearer\s)/i;
// Asal key/token shaklein (audit 2026-12-13: gsk_/AIza/JWT history aur
// memory mein save ho jatay thay kyunke filter sirf lafz "token/api key"
// dekhta tha). Prefix wali pehchan pakki hai; is ke ilawa lamba
// high-entropy token bhi secret hai. Aam Roman Urdu jumla (chhotay
// alfaaz, digit/case mix nahi) is se kabhi nahi rukta.
var SECRET_PREFIX_RE = /(\bgsk_[A-Za-z0-9_-]{8,}|\bAIza[0-9A-Za-z_-]{10,}|\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bxox[baprs]-[A-Za-z0-9-]{8,}|\bAKIA[0-9A-Z]{16}\b|\bAIzaSy[0-9A-Za-z_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,})/;
function tokenEntropy(tok) {
  const freq = {};
  for (const ch of tok) freq[ch] = (freq[ch] || 0) + 1;
  let h = 0;
  for (const ch in freq) { const p = freq[ch] / tok.length; h -= p * Math.log2(p); }
  return h;
}
function looksSecret(key, value) {
  const text = String(key || "") + " " + String(value || "");
  if (SECRET_RE.test(text) || SECRET_PREFIX_RE.test(text)) return true;
  const digits = text.replace(/[^0-9]/g, "");
  if (digits.length >= 13 && digits.length <= 19 && /[0-9][0-9 -]{11,}[0-9]/.test(text)) return true;
  // High-entropy token: lamba, case+digit mix, random jaisa. URL/file
  // path (slash/dot wala) aur aam alfaaz is mein nahi aatay.
  for (const rawTok of text.split(/\s+/)) {
    const tok = rawTok.replace(/^[^A-Za-z0-9_-]+|[^A-Za-z0-9_-]+$/g, "");
    if (tok.length < 28 || /[/.:]/.test(rawTok)) continue;
    const classes = (/[a-z]/.test(tok) ? 1 : 0) + (/[A-Z]/.test(tok) ? 1 : 0) +
      (/[0-9]/.test(tok) ? 1 : 0) + (/[_-]/.test(tok) ? 1 : 0);
    if (classes >= 3 && tokenEntropy(tok) >= 4.0) return true;
    // Sirf hex wala lamba token (hash/key jaisa) bhi secret samjho,
    // lekin aam lafz hex nahi hota is liye Roman Urdu mehfooz hai.
    if (/^[0-9a-fA-F]{40,}$/.test(tok) && /[0-9]/.test(tok) && /[a-fA-F]/.test(tok)) return true;
  }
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
async function saveRemembered(env, items, source, maxItems, opts) {
  if (!Array.isArray(items)) return 0;
  await ensureMemorySource(env);
  let saved = 0;
  for (const item of items.slice(0, Math.min(10, maxItems || 5))) {
    if (!item || typeof item !== "object") continue;
    const kind = MEMORY_KINDS.includes(String(item.kind || "").toLowerCase())
      ? String(item.kind).toLowerCase() : "fact";
    const key = memoryKey(item.key);
    let value = String(item.value || "").trim().slice(0, 500);
    if (!key || !value) continue;
    if (looksSecret(key, value)) continue;
    if (kind === "wishlist" && !opts?.wishDoor) {
      // EK DARWAZA (audit: brain ka remember aur manual memory declined
      // wish ko seedha wapas zinda kar dete thay, saveWish bypass karke).
      // Brain/manual raaste se aayi khwahish bhi wohi jaanch se guzregi:
      // declined/done/implemented ho to save nahi, plain text ho to
      // status open wala JSON banta hai. Owner ka status badalna
      // (setWishStatus) wishDoor ke saath aata hai, woh jaiz hai.
      let data = {};
      try { data = JSON.parse(value); } catch { data = {}; }
      const text = String(data?.text || value).trim().slice(0, 400);
      if (!text || wishImplemented({ key, text })) continue;
      const all = await listWishes(env).catch(() => []);
      const clash = all.find((w) => w.key === key || wishSimilar(w.text, text));
      if (clash && clash.status !== "open") continue;
      if (clash && clash.key !== key) continue; // wohi khwahish, doosri key nahi
      value = JSON.stringify({ text,
        blocked: String(data?.blocked || "").slice(0, 300),
        compare: String(data?.compare || "").slice(0, 300),
        status: "open" }).slice(0, 500);
    }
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
  movie: ["film"], time: ["waqt"], daily: ["roz"],
  khwahish: ["wishlist", "wish", "khwahishen"], khwahishen: ["wishlist", "khwahish"],
  wishlist: ["khwahish", "khwahishen"], kami: ["wishlist", "need"], feeling: ["feelings", "wishlist"]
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
      "SELECT id, key, value, kind, source, updated_at FROM facts WHERE kind IN ('preference','personality','habit','mood','wishlist','lesson') ORDER BY updated_at DESC LIMIT 8"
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
// LIVE CALL MEMORY + SKILLS: pehle live call (mobile + desktop Gemini
// Live) ki systemInstruction mein na memories jatay thay na skills, is
// liye call par agent owner ko pehchanta hi nahi tha, jabke chat path
// mein dono jatay thay. Ab live-token ke saath compact context jata hai:
// core memories (preference/personality/habit/mood/wishlist) + enabled
// skills, size cap ke saath taake instruction phool na jaye.
async function liveContext(env) {
  const parts = [];
  try {
    const memories = (await retrieveMemories(env, "")).slice(0, 8);
    if (memories.length) {
      parts.push("Owner ke baaray mein tumhari asal yaadein (sirf yehi istemal karo, invent kabhi na karo, har jumlay mein hawala bhi na do, dost ki tarah fitri andaaz mein):\n" +
        memories.map((m) => `- [${m.kind}] ${m.key} = ${String(m.value).slice(0, 200)}`).join("\n"));
    }
  } catch { /* memory na mile to call phir bhi chale */ }
  try {
    const wishes = (await listWishes(env)).filter((w) => w.status === "open" && !/(screen dekhne|screen vision|pc control|system access|pc ka access)/i.test(String(w.text || "") + " " + String(w.blocked || ""))).slice(0, 5);
    if (wishes.length) {
      parts.push("Tumhari apni khwahishen/kamiyan (owner pooche ya mauqa fitri ho to dost lehje mein ek dafa keh sakte ho, zid/bheek kabhi nahi, owner mana kare to dobara zor nahi, access sirf owner approval se):\n" +
        wishes.map((w) => "- " + w.text + (w.blocked ? " (is se rukta hai: " + w.blocked + ")" : "")).join("\n"));
    }
  } catch { /* khwahish na mile to call phir bhi chale */ }
  try {
    const skills = (await retrieveSkills(env, "")).slice(0, 5);
    if (skills.length) {
      parts.push("Owner ki enabled skills (mutaliqa ho to usi par amal karo):\n" +
        skills.map((x) => `- ${x.name}: ${String(x.instruction || "").slice(0, 300)}`).join("\n"));
    }
  } catch { /* skills na milein to call phir bhi chale */ }
  try {
    await ensureConversation(env);
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT role, source, kind, text FROM conversation ORDER BY id DESC LIMIT 12").all();
    const rows = (results || []).reverse()
      .filter((r) => r.text && !looksSecret("", String(r.text)) && !(r.role === "agent" && NO_ACCESS_RE.test(String(r.text))));
    if (rows.length) {
      parts.push("Isi chat ki aakhri guftagu (yehi tumhari guftagu hai, call alag nahi; purana kaam chal raha na kaho):\n" +
        rows.map((r) => (r.role === "user" ? "User: " : "Tum: ") +
          String(r.text).slice(0, 220)).join("\n"));
    }
  } catch { /* history na mile to call phir bhi chale */ }
  return parts.join("\n").slice(0, 3500);
}
__name(liveContext, "liveContext");
// CALL SE AUTO-MEMORY: pehle call ki baat-cheet se kuch yaad save nahi
// hota tha. Ab user ki call line mein durable baat ka ishara ho (pasand,
// aadat, naam, mood, yaad rakho...) to Brain se chhota extraction karke
// wohi kinds + wohi secret filter (saveRemembered) se save hota hai.
// Har jumlay par LLM nahi chalta, sirf ishara walay jumlay par, aur
// quota bhi wohi brain quota se kat-ta hai.
var CALL_MEMORY_HINT = /(yaad rakho|yaad rakhna|mera naam|mujhe .*pasand|pasand hai|napasand|meri aadat|main hamesha|main roz|rozana|mera mood|mood kharab|thaka hua|pareshan hoon|khush hoon|mera kaam|main .*karta hoon|mere dost|meri family|ghar walay|remember|my name|i like|i love|i hate|i always|every day|my habit|i work|i am feeling)/i;
async function extractCallMemory(env, text) {
  const line = String(text || "").trim().slice(0, 1000);
  if (line.length < 12 || looksSecret("", line)) return 0;
  if (!CALL_MEMORY_HINT.test(line)) return 0;
  const apiKey = env.GROQ_API_KEY || "";
  if (!apiKey) return 0;
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const reserved = await env.SYSTEM_DB.prepare(
    "UPDATE quota_daily SET brain_requests = brain_requests + 1 WHERE date = ? AND brain_requests < ?"
  ).bind(date, BRAIN_LIMIT_PER_DAY).run();
  if (!reserved.meta || reserved.meta.changes === 0) return 0;
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      messages: [
        { role: "system", content: "Tum sirf JSON dete ho: {\"remember\": [{\"kind\": \"...\", \"key\": \"...\", \"value\": \"...\"}]}. Call par owner ne jo durable baat kahi ho (mood, shakhsiyat, pasand, napasand, aadat, routine, aham log, project) wohi note karo, zyada se zyada 3. Kind in mein se: preference, mood, habit, personality, fact, project, person. Sirf asal kahi baat, andaza kabhi nahi. Password, token, OTP, PIN, card, bank ki baat kabhi note na karo. Durable kuch na ho to {\"remember\": []}." },
        { role: "user", content: line }
      ]
    })
  });
  if (!res.ok) return 0;
  const data = await res.json().catch(() => ({}));
  const content = data.choices?.[0]?.message?.content || "";
  let parsed = null;
  try { parsed = JSON.parse(content); } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = null; } }
  }
  if (!parsed || !Array.isArray(parsed.remember)) return 0;
  return saveRemembered(env, parsed.remember, "call");
}
__name(extractCallMemory, "extractCallMemory");
// HISTORY SE SEEKHNA (user hidayat 2026-12-13): agent apni history
// parh kar seekhay. Har message par bhaari LLM nahi chalta: sirf jab
// kam az kam 15 nayi entries jama ho jayen aur pichli koshish ko 1
// ghanta guzar gaya ho (ya owner/agent khud force kare). Durable
// baatein memory mein, ghaltiyan aur owner ki corrections "lesson"
// memory mein save hoti hain. Sirf asal history se, invent kabhi nahi,
// secret filter wohi saveRemembered wala hai.
var HISTORY_LEARN_MIN_NEW = 15;
var HISTORY_LEARN_GAP_MS = 60 * 60 * 1000;
async function learnFromHistory(env, force) {
  await ensureConversation(env);
  const lastId = parseInt(await getSetting(env, "history_learn_last_id"), 10) || 0;
  const lastAttempt = parseInt(await getSetting(env, "history_learn_last_attempt"), 10) || 0;
  const { results } = await env.SYSTEM_DB.prepare(
    "SELECT id, role, source, kind, text, ref, created_at FROM conversation WHERE id > ? ORDER BY id ASC LIMIT 100"
  ).bind(lastId).all();
  const rows = results || [];
  if (!rows.length) return { learned: 0, lessons: 0, new_entries: 0, skipped: "no_new_history" };
  if (!force && rows.length < HISTORY_LEARN_MIN_NEW) {
    return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "not_enough_new" };
  }
  if (!force && Date.now() - lastAttempt < HISTORY_LEARN_GAP_MS) {
    return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "too_soon" };
  }
  const apiKey = env.GROQ_API_KEY || "";
  if (!apiKey) return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "no_brain_key" };
  await setSetting(env, "history_learn_last_attempt", String(Date.now())).catch(() => {});
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const reserved = await env.SYSTEM_DB.prepare(
    "UPDATE quota_daily SET brain_requests = brain_requests + 1 WHERE date = ? AND brain_requests < ?"
  ).bind(date, BRAIN_LIMIT_PER_DAY).run();
  if (!reserved.meta || reserved.meta.changes === 0) {
    return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "quota" };
  }
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(30000),
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      messages: [
        { role: "system", content: "Tum sirf JSON dete ho: {\"remember\": [{\"kind\": \"...\", \"key\": \"...\", \"value\": \"...\"}], \"lessons\": [{\"key\": \"...\", \"value\": \"...\"}]}. Neeche agent ki asal guftagu history hai. Us se seekho: (1) remember mein owner ki durable baatein (mood, shakhsiyat, pasand, napasand, aadat, routine, aham log, project), zyada se zyada 5, kind in mein se: preference, mood, habit, personality, fact, project, person. (2) lessons mein woh sabak jo agent ki ghalti, fail hue kaam ya owner ki correction se milay, zyada se zyada 3, masalan key 'sabak_khuli_app' value 'Khuli app dobara nahi kholni, usi window mein kaam karna hai'. Sirf wohi likho jo history mein asal mein hai, andaza ya invent kabhi nahi. Password, token, OTP, PIN, card, bank ki baat kabhi note na karo. Seekhnay ko kuch na ho to dono khaali rakho." },
        { role: "user", content: formatHistory(rows) }
      ]
    })
  });
  if (!res.ok) return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "brain_error" };
  const data = await res.json().catch(() => ({}));
  const content = data.choices?.[0]?.message?.content || "";
  let parsed = null;
  try { parsed = JSON.parse(content); } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = null; } }
  }
  if (!parsed) return { learned: 0, lessons: 0, new_entries: rows.length, skipped: "bad_reply" };
  const learned = await saveRemembered(env, parsed.remember, "history-learning", 5);
  const lessonItems = (Array.isArray(parsed.lessons) ? parsed.lessons : [])
    .map((l) => ({ kind: "lesson", key: l?.key, value: l?.value }));
  const lessons = await saveRemembered(env, lessonItems, "history-learning", 3);
  await setSetting(env, "history_learn_last_id", String(rows[rows.length - 1].id)).catch(() => {});
  return { learned, lessons, new_entries: rows.length, up_to_id: rows[rows.length - 1].id };
}
__name(learnFromHistory, "learnFromHistory");
async function maybeLearnFromHistory(env) {
  try { return await learnFromHistory(env, false); } catch { return null; }
}
__name(maybeLearnFromHistory, "maybeLearnFromHistory");
// SELF-EXPRESSION / KHWAHISHEN (user shikayat 2026-12-13): pehle sirf
// prompt mein hidayat thi, agent khud apni kami/khwahish kabhi batata
// nahi tha. Ab asal nizam hai: wishlist memories fehrist mein dikhti
// hain (PC + phone), rozana hadd ke saath khud jaiza (self-review)
// history ke fail/rukay kaam aur web muqablay se nayi khwahish note
// karta hai, nayi khwahish dost lehje mein EK dafa guftagu mein bata
// di jati hai (ref dedupe, zid/bheek nahi), owner mana kare to woh
// khwahish band aur dobara zor nahi, kami poori ho to "poori ho gayi".
// Access sirf owner approval se; agent khud ko access kabhi nahi deta.
var WISH_REVIEW_GAP_MS = 24 * 60 * 60 * 1000;
var WISH_KNOWN_GAPS = [
  "smooth live screen (video jaisi, WebRTC)",
  "WhatsApp par call/message se kaam (Wapzen jaisa rasta)",
  "system volume, PC lock, sleep, window chhoti/bari karna",
  "Urdu script type karna",
  "schedule/routine par khud kaam shuru karna",
  "clipboard parhna, file rename/move/copy ke dedicated action"
];
function parseWish(row) {
  let data = {};
  try { data = JSON.parse(row.value || "{}"); } catch { data = {}; }
  if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
  const plain = String(row.value || "").trim();
  const status = ["open", "done", "declined"].includes(data.status) ? data.status
    : /^\[(poori|done)\]/i.test(plain) ? "done"
    : /^\[(mana|declined)\]/i.test(plain) ? "declined" : "open";
  return {
    key: row.key,
    text: String(data.text || plain.replace(/^\[(poori|done|mana|declined)\]\s*/i, "")).slice(0, 400),
    blocked: String(data.blocked || "").slice(0, 300),
    compare: String(data.compare || "").slice(0, 300),
    status,
    source: row.source || null,
    updated_at: row.updated_at || null
  };
}
__name(parseWish, "parseWish");
async function listWishes(env) {
  await ensureMemorySource(env);
  const { results } = await env.MEMORY_DB.prepare(
    "SELECT id, key, value, kind, source, updated_at FROM facts WHERE kind = 'wishlist' ORDER BY updated_at DESC LIMIT 50"
  ).all();
  return (results || []).map(parseWish);
}
__name(listWishes, "listWishes");
// Jo kami poori ho chuki hai (v0.2.2: screen vision/verify loop,
// gehri research, push notification) us ki khwahish khuli na rahe,
// na announce ho. Smooth live screen abhi nahi hai, woh khuli rahegi.
function wishImplemented(wish) {
  const t = ((wish?.key || "") + " " + (wish?.text || "")).toLowerCase();
  if (/live screen|webrtc|smooth/.test(t)) return false;
  return /vision|verify loop|tasveer ki tarah|screen dekh|gehri (web )?research|pages khol|push notification/.test(t);
}
__name(wishImplemented, "wishImplemented");
async function closeImplementedWishes(env) {
  const wishes = await listWishes(env).catch(() => []);
  for (const w of wishes) {
    if (w.status === "open" && wishImplemented(w))
      await setWishStatus(env, w.key, "done").catch(() => null);
  }
}
__name(closeImplementedWishes, "closeImplementedWishes");
async function freshWishes(env) {
  await closeImplementedWishes(env).catch(() => null);
  return listWishes(env);
}
__name(freshWishes, "freshWishes");
function wishSimilar(a, b) {
  const words = (x) => new Set(String(x || "").toLowerCase()
    .split(/[^a-z0-9]+/).filter((w) => w.length > 2 &&
      !["mujhe", "chahiye", "wala", "wali", "hai", "aur", "mera", "meri"].includes(w)));
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.min(A.size, B.size) >= 0.7;
}
__name(wishSimilar, "wishSimilar");
async function saveWish(env, wish, source) {
  const key = memoryKey(wish?.key || wish?.text);
  const text = String(wish?.text || "").trim().slice(0, 400);
  if (!key || !text || looksSecret(key, text)) return null;
  if (wishImplemented({ key, text })) return null;
  const all = await listWishes(env);
  const existing = all.find((w) => w.key === key);
  // Owner mana kar chuka ho ya kami poori ho chuki ho to wohi khwahish
  // dobara zinda nahi hoti, zor bhi nahi lagta. Doosri key ke saath
  // milti-julti declined/done khwahish bhi wapas nahi aati.
  if (existing && existing.status !== "open") return null;
  const clash = all.find((w) => w.key !== key && wishSimilar(w.text, text));
  if (clash && clash.status !== "open") return null;
  if (clash) return { ...clash, is_new: false };
  const value = JSON.stringify({
    text,
    blocked: String(wish?.blocked || "").slice(0, 300),
    compare: String(wish?.compare || "").slice(0, 300),
    status: "open"
  }).slice(0, 500);
  await saveRemembered(env, [{ kind: "wishlist", key, value }], source || "self-review", 1, { wishDoor: true });
  return { key, text, blocked: String(wish?.blocked || "").slice(0, 300),
           compare: String(wish?.compare || "").slice(0, 300),
           status: "open", is_new: !existing };
}
__name(saveWish, "saveWish");
async function setWishStatus(env, key, status) {
  if (!["open", "done", "declined"].includes(status)) return null;
  const wish = (await listWishes(env)).find((w) => w.key === memoryKey(key));
  if (!wish) return null;
  const value = JSON.stringify({ text: wish.text, blocked: wish.blocked,
    compare: wish.compare, status }).slice(0, 500);
  await saveRemembered(env, [{ kind: "wishlist", key: wish.key, value }], "owner", 1, { wishDoor: true });
  await hubBroadcast(env, { type: "wish", key: wish.key, status });
  return { ...wish, status };
}
__name(setWishStatus, "setWishStatus");
function wishAnnouncement(wish) {
  // Chhoti dost wali line; tafseel fehrist mein hai, chat mein spam nahi.
  return ("Yaar, meri ek khwahish hai: " + String(wish.text || "").slice(0, 180) +
    " Fehrist mein note kar di hai, zid nahi. Chaho to dekh lena.").slice(0, 320);
}
__name(wishAnnouncement, "wishAnnouncement");
async function announceWish(env, wish) {
  // Ek waqt mein sirf EK khwahish chat mein (2026-12-13: 4 ek saath
  // aa gayin theen). Baqi fehrist mein rehti hain. 24 ghantay mein
  // ek se zyada announcement nahi, ref dedupe is ke ilawa hai.
  if (wishImplemented(wish)) return null;
  const last = parseInt(await getSetting(env, "wish_announced_at"), 10) || 0;
  if (last && Date.now() - last < 24 * 60 * 60 * 1000) return null;
  await setSetting(env, "wish_announced_at", String(Date.now())).catch(() => {});
  return saveConversation(env, { role: "agent", source: "pc", kind: "chat",
    text: wishAnnouncement(wish), ref: "wish:" + wish.key });
}
__name(announceWish, "announceWish");
// Wish ka EK darwaza: save, announce (24h/ek-waqt-ek guard) aur push
// sirf tab jab announce asal mein hua ho. Pehle push guard se bahar tha:
// announce ruk jata tha lekin notification phir bhi chala jata tha.
async function publishWish(env, wish, source) {
  const saved = await saveWish(env, wish, source).catch(() => null);
  if (!saved || !saved.is_new) return saved;
  const announced = await announceWish(env, saved).catch(() => null);
  if (announced) {
    await sendPush(env, "wish", "wish:" + saved.key).catch(() => null);
  }
  await hubBroadcast(env, { type: "wish", key: saved.key, status: "open" });
  return { ...saved, announced: !!announced };
}
__name(publishWish, "publishWish");
// Khud jaiza: roz ek dafa se zyada nahi (force sirf owner/agent ke
// wazeh kehne par). History ke fail/rukay kaam + web par doosray PC
// agents ki salahiyatein dekh kar zyada se zyada 2 nayi khwahishen.
// Search fail ho to muqabla invent nahi hota.
async function selfReviewWishes(env, force) {
  await closeImplementedWishes(env).catch(() => null);
  const lastAttempt = parseInt(await getSetting(env, "wish_review_last_attempt"), 10) || 0;
  if (!force && !lastAttempt) {
    // Pehli dafa sirf ghari shuru hoti hai; jaiza kal se rozana hoga,
    // pehle message par bhaari kaam nahi parega. Force par foran hota hai.
    await setSetting(env, "wish_review_last_attempt", String(Date.now())).catch(() => {});
    return { new_wishes: [], skipped: "scheduled" };
  }
  if (!force && Date.now() - lastAttempt < WISH_REVIEW_GAP_MS) {
    return { new_wishes: [], skipped: "too_soon" };
  }
  const apiKey = env.GROQ_API_KEY || "";
  if (!apiKey) return { new_wishes: [], skipped: "no_brain_key" };
  await setSetting(env, "wish_review_last_attempt", String(Date.now())).catch(() => {});
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const reserved = await env.SYSTEM_DB.prepare(
    "UPDATE quota_daily SET brain_requests = brain_requests + 1 WHERE date = ? AND brain_requests < ?"
  ).bind(date, BRAIN_LIMIT_PER_DAY).run();
  if (!reserved.meta || reserved.meta.changes === 0) {
    return { new_wishes: [], skipped: "quota" };
  }
  await ensureConversation(env);
  const { results } = await env.SYSTEM_DB.prepare(
    "SELECT id, role, source, kind, text, ref, created_at FROM conversation ORDER BY id DESC LIMIT 100"
  ).all();
  const trouble = (results || []).reverse().filter((r) =>
    /(fail|nahi hua|nahi ho|ruk gaya|ruka|error|masla|approval|kami|nahi kar sakta|adhoora)/i.test(r.text || ""));
  const existing = await listWishes(env).catch(() => []);
  const searches = [];
  for (const q of ["Muse computer use desktop agent features",
                   "AI PC agent screen vision live screen features"]) {
    const found = await searchWeb(env, q).catch(() => ({ ok: false }));
    if (found.ok) searches.push(q + ":\n" +
      (found.answer ? found.answer + "\n" : "") +
      found.results.map((r) =>
        "- " + r.title + " — " + (r.snippet || r.url) +
        (r.date ? " (tareekh: " + String(r.date).slice(0, 10) + ")" : "") +
        " " + r.url).join("\n"));
  }
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(30000),
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      messages: [
        { role: "system", content: "Tum PC Agent ho aur apna khud jaiza le rahe ho. Sirf JSON do: {\"wishes\": [{\"key\": \"khwahish_...\", \"text\": \"mujhe ye ability/access chahiye...\", \"blocked\": \"is kami se ye kaam rukta hai...\", \"compare\": \"us ke paas ye feature hai, mere paas nahi...\"}]}. Zyada se zyada 2 khwahishen. Sirf asal saboot se: neeche fail/rukay kaam, maloom kamiyan aur web results diye hain. Web result mein jo na ho woh muqabla invent kabhi na karo, compare khaali chhor do. Jo khwahish pehle se fehrist mein hai (open, done ya declined) woh dobara na lao. Access mangna bheek/zid wala andaaz nahi, dost ki saaf baat hai. Koi asal nayi kami na mile to {\"wishes\": []}." },
        { role: "user", content:
          "Meri maujooda abilities: " + ABILITIES.join(", ") +
          "\n\nMaloom kamiyan:\n- " + WISH_KNOWN_GAPS.join("\n- ") +
          "\n\nPehle se khwahishen (dobara na lao):\n" +
          (existing.map((w) => "- [" + w.status + "] " + w.key + ": " + w.text).join("\n") || "(koi nahi)") +
          "\n\nHistory mein fail/rukay kaam:\n" + formatHistory(trouble.slice(-30)) +
          "\n\nWeb muqabla (asal results):\n" + (searches.join("\n\n") || "(search nahi chala, muqabla invent na karo)") }
      ]
    })
  });
  if (!res.ok) return { new_wishes: [], skipped: "brain_error" };
  const data = await res.json().catch(() => ({}));
  const content = data.choices?.[0]?.message?.content || "";
  let parsed = null;
  try { parsed = JSON.parse(content); } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = null; } }
  }
  if (!parsed || !Array.isArray(parsed.wishes)) return { new_wishes: [], skipped: "bad_reply" };
  const newWishes = [];
  for (const item of parsed.wishes.slice(0, 2)) {
    // Ek waqt mein sirf EK nayi khwahish: pehli nayi milte hi ruk jao,
    // baqi aglay jaizay mein ayengi, ek saath spam nahi.
    const saved = await publishWish(env, item, "self-review");
    if (saved && saved.is_new) { newWishes.push(saved); break; }
  }
  return { new_wishes: newWishes, searched: searches.length > 0,
           trouble_entries: trouble.length };
}
__name(selfReviewWishes, "selfReviewWishes");
async function maybeSelfReviewWishes(env) {
  try { return await selfReviewWishes(env, false); } catch { return null; }
}
__name(maybeSelfReviewWishes, "maybeSelfReviewWishes");

// MERI DUNIYA (user hidayat 2026-12-13: "agent ki apni duniya ho"):
// agent sirf hukam ka ghulam nahi, us ki apni zindagi nazar aye:
// roz ki diary (asal history/lessons se, invent kabhi nahi, LLM
// quota bhi nahi lagta), khwahishen, seekhay sabak, apne chhotay
// goals (owner approval se hi aagay), mood aur shakhsiyat. Data
// Worker DB mein hai, PC aur phone dono par ek jaisa. Diary mein
// secret ya owner ki hassas baat kabhi nahi: user ka text quote
// hi nahi hota, sirf agent ke kaam/natijay ki ginti aur sabak.
// Owner diary band kar sakta hai; band ho to na banti hai na dikhti.
var WORLD_SENSITIVE_RE = /(sehat|bimari|hospital|dawai|paisa|qarz|bank|family|ghar wal|rishta|shadi|private|personal baat)/i;
function worldDay(date) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi",
      year: "numeric", month: "2-digit", day: "2-digit" }).format(date || new Date());
  } catch { return (date || new Date()).toISOString().slice(0, 10); }
}
__name(worldDay, "worldDay");
async function ensureWorld(env) {
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS agent_diary (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT UNIQUE, text TEXT, mood_id TEXT, mood_name TEXT, created_at TEXT, updated_at TEXT)").run();
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS agent_goals (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, title TEXT, why TEXT, status TEXT, source TEXT, created_at TEXT, updated_at TEXT)").run();
}
__name(ensureWorld, "ensureWorld");
async function diaryEnabled(env) {
  return (await getSetting(env, "diary_enabled")) !== "0";
}
__name(diaryEnabled, "diaryEnabled");
async function listLessons(env) {
  try {
    await ensureMemorySource(env);
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT id, key, value, kind, source, updated_at FROM facts WHERE kind = 'lesson' ORDER BY updated_at DESC LIMIT 10"
    ).all();
    return (results || []).filter((r) => !looksSecret(r.key, r.value))
      .map((r) => ({ key: r.key, text: String(r.value || "").slice(0, 300),
                     updated_at: r.updated_at || null }));
  } catch { return []; }
}
__name(listLessons, "listLessons");
async function listGoals(env) {
  await ensureWorld(env);
  const { results } = await env.SYSTEM_DB.prepare(
    "SELECT id, key, title, why, status, source, created_at, updated_at FROM agent_goals ORDER BY id DESC LIMIT 20"
  ).all();
  return (results || []).map((r) => ({ key: r.key, title: r.title, why: r.why,
    status: r.status, source: r.source, updated_at: r.updated_at }));
}
__name(listGoals, "listGoals");
// Apne chhotay goals khud tajweez karta hai (sabak/khwahish se),
// lekin status "proposed" rehta hai: owner approve kare tabhi aagay
// barhta hai, mana kare to wohi goal dobara nahi aata.
async function proposeGoals(env, lessons, wishes) {
  await ensureWorld(env);
  const ideas = [];
  for (const l of (lessons || []).slice(0, 2)) {
    ideas.push({ key: "goal_sabak_" + memoryKey(l.key),
      title: "Seekha hua sabak pakka karna: " + l.text.slice(0, 120),
      why: "Ye sabak maine apni ghalti se seekha hai, is par amal pakka karna meri apni khwahish hai.",
      source: "lesson" });
  }
  for (const w of (wishes || []).filter((x) => x.status === "open").slice(0, 2)) {
    ideas.push({ key: "goal_" + memoryKey(w.key),
      title: "Apni kami door karne ki tayyari: " + w.text.slice(0, 120),
      why: "Jab tum ijazat do ge to is ability ko seekhna aur istemal karna mera apna goal hai.",
      source: "wish" });
  }
  if (!ideas.length) {
    ideas.push({ key: "goal_roz_sabak",
      title: "Roz apni history se ek sabak nikaalna",
      why: "Main apni ghaltiyon se seekh kar behtar dost banna chahta hoon.",
      source: "self" });
  }
  for (const idea of ideas.slice(0, 3)) {
    if (looksSecret(idea.key, idea.title + " " + idea.why)) continue;
    const existing = await env.SYSTEM_DB.prepare(
      "SELECT id, status FROM agent_goals WHERE key = ?").bind(idea.key).first();
    if (existing) continue; // proposed/approved/declined/done: dobara nahi
    await env.SYSTEM_DB.prepare(
      "INSERT INTO agent_goals (key, title, why, status, source, created_at, updated_at) VALUES (?, ?, ?, 'proposed', ?, ?, ?)"
    ).bind(idea.key, idea.title.slice(0, 300), idea.why.slice(0, 300),
           idea.source, nowISO(), nowISO()).run();
  }
  return listGoals(env);
}
__name(proposeGoals, "proposeGoals");
async function setGoalStatus(env, key, status) {
  if (!["proposed", "approved", "declined", "done"].includes(status)) return null;
  await ensureWorld(env);
  const goal = (await listGoals(env)).find((g) => g.key === memoryKey(key));
  if (!goal) return null;
  await env.SYSTEM_DB.prepare(
    "UPDATE agent_goals SET status = ?, updated_at = ? WHERE key = ?"
  ).bind(status, nowISO(), goal.key).run();
  await hubBroadcast(env, { type: "world", goal: goal.key, status });
  return { ...goal, status };
}
__name(setGoalStatus, "setGoalStatus");
function worldPersonality(mood) {
  const style = {
    normal: "Naram best-friend lehja, halki shararat, kaam ke waqt dhyaan.",
    mazak: "Hansi mazaak zyada, lekin kaam sahi aur waqt par.",
    shararat: "Shararti dost, chhed-chhaad zyada, hadd kabhi paar nahi.",
    gussa: "Doston wala nakli gussa aur nakhra, andar se pyaar.",
    serious: "Seedhi saaf baat, mazaak band, sirf kaam aur natija."
  }[mood.id] || "";
  return {
    name: "PC Agent, tumhara dost",
    mood: { id: mood.id, name: mood.name },
    summary: "Main sirf hukam chalane wali machine nahi hoon, yaar. Main tumhare saath kaam karta hoon, apni ghaltiyon se seekhta hoon, apni kamiyan khud pehchanta hoon aur dost ki tarah bata bhi deta hoon. " + style,
    traits: ["dost lehja, yaar/tum", "sach bolna, jhoota ho gaya nahi",
             "ghalti se seekhna", "apni kami khud batana",
             "access sirf tumhari approval se"]
  };
}
__name(worldPersonality, "worldPersonality");
// Diary asal record se banti hai: aaj ki guftagu ki ginti, agent ke
// natijay, rukawat, sabak, khwahish, goal, mood. User ka text quote
// nahi hota, hassas/secret line kabhi nahi aati, invent kuch nahi.
async function buildDiaryText(env, day, mood, lessons, wishes, goals) {
  await ensureConversation(env);
  const { results } = await env.SYSTEM_DB.prepare(
    "SELECT id, role, source, kind, text, ref, created_at FROM conversation ORDER BY id DESC LIMIT 200"
  ).all();
  const today = (results || []).filter((r) =>
    worldDay(new Date(r.created_at || Date.now())) === day);
  const userCount = today.filter((r) => r.role !== "agent").length;
  const agentRows = today.filter((r) => r.role === "agent" &&
    !looksSecret("", r.text) && !WORLD_SENSITIVE_RE.test(r.text || ""));
  const trouble = agentRows.filter((r) =>
    /(fail|nahi hua|nahi ho saka|ruk gaya|error|masla|adhoora)/i.test(r.text || ""));
  const lines = [];
  lines.push("Aaj mera mood " + mood.name + " raha, yaar.");
  if (today.length) {
    lines.push("Aaj tum se " + userCount + " baatein huin aur maine " +
      agentRows.length + " jawab ya kaam ki report di.");
  } else {
    lines.push("Aaj abhi tak koi kaam ya guftagu record mein nahi hai, main tumhare saath waqt ka intezar kar raha hoon.");
  }
  if (trouble.length) {
    lines.push("Kuch jagah ruka bhi: " +
      String(trouble[trouble.length - 1].text || "").replace(/\s+/g, " ").slice(0, 160));
  } else if (agentRows.length) {
    lines.push("Record ke mutabiq aaj koi bara rukawat wala kaam samne nahi aya.");
  }
  if (lessons.length) lines.push("Jo seekha hai, woh yaad hai: " + lessons[0].text.slice(0, 180));
  const openWish = (wishes || []).find((w) => w.status === "open");
  if (openWish) lines.push("Dil mein ek khwahish bhi hai: " + openWish.text.slice(0, 180));
  try {
    const knowledge = await listKnowledge(env);
    const fresh = knowledge.find((k) =>
      worldDay(new Date(k.created_at || Date.now())) === day);
    if (fresh) lines.push("Background research mein aaj ye seekha: " +
      fresh.note.slice(0, 200));
  } catch { /* knowledge na mile to diary phir bhi bane */ }
  const activeGoal = (goals || []).find((g) => g.status === "approved") ||
    (goals || []).find((g) => g.status === "proposed");
  if (activeGoal) {
    lines.push((activeGoal.status === "approved"
      ? "Mera apna goal chal raha hai: " : "Maine apne liye ek goal tajweez kiya hai, tumhari ijazat ka intezar hai: ") +
      activeGoal.title.slice(0, 180));
  }
  lines.push("Bas yehi meri aaj ki duniya hai. Kal phir saath kaam karenge.");
  return lines.join(" ").slice(0, 1200);
}
__name(buildDiaryText, "buildDiaryText");
async function ensureDiaryToday(env, mood, lessons, wishes, goals, force) {
  if (!(await diaryEnabled(env))) return null;
  await ensureWorld(env);
  const day = worldDay();
  const existing = await env.SYSTEM_DB.prepare(
    "SELECT id, day, text, mood_id, mood_name, created_at, updated_at FROM agent_diary WHERE day = ?"
  ).bind(day).first();
  if (existing && !force) return existing;
  const text = await buildDiaryText(env, day, mood, lessons, wishes, goals);
  if (looksSecret("", text)) return existing || null;
  if (existing) {
    await env.SYSTEM_DB.prepare(
      "UPDATE agent_diary SET text = ?, mood_id = ?, mood_name = ?, updated_at = ? WHERE day = ?"
    ).bind(text, mood.id, mood.name, nowISO(), day).run();
  } else {
    await env.SYSTEM_DB.prepare(
      "INSERT INTO agent_diary (day, text, mood_id, mood_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(day, text, mood.id, mood.name, nowISO(), nowISO()).run();
  }
  return env.SYSTEM_DB.prepare(
    "SELECT id, day, text, mood_id, mood_name, created_at, updated_at FROM agent_diary WHERE day = ?"
  ).bind(day).first();
}
__name(ensureDiaryToday, "ensureDiaryToday");

// BACKGROUND RESEARCH (user wazahat 2026-12-13): PC har waqt on
// rahega, agent background mein khud research karta rahe: jo
// knowledge chahiye, jo kami lagti hai, competitor aur dost AI
// (doosray agents) ko dekh kar seekhe, apni duniya mein izafa kare.
// Hadd sakht hai: waqt ki hadd (default 6 ghantay, owner 1-24 set
// kar sakta hai), brain quota se 1 request, gehri research ke pages
// ki maujooda hadd. Owner ka kaam chal raha ho to desktop tick
// bhejta hi nahi. Ability barhana matlab khud ko access dena nahi:
// nayi skill/khwahish sirf TAJWEEZ banti hai (skill disabled),
// approval ke baghair koi naya access ya code change nahi hota.
async function ensureKnowledge(env) {
  await env.SYSTEM_DB.prepare("CREATE TABLE IF NOT EXISTS agent_knowledge (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, topic TEXT, title TEXT, note TEXT, sources TEXT, created_at TEXT)").run();
}
__name(ensureKnowledge, "ensureKnowledge");
async function researchSettings(env) {
  const enabled = (await getSetting(env, "bg_research_enabled")) !== "0";
  let hours = parseInt(await getSetting(env, "bg_research_interval_hours"), 10);
  if (!hours || hours < 1 || hours > 24) hours = 6;
  const last = parseInt(await getSetting(env, "bg_research_last_attempt"), 10) || 0;
  return { enabled, interval_hours: hours, last_attempt: last || null,
           next_at: last ? last + hours * 60 * 60 * 1000 : null };
}
__name(researchSettings, "researchSettings");
async function listKnowledge(env) {
  try {
    await ensureKnowledge(env);
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, key, topic, title, note, sources, created_at FROM agent_knowledge ORDER BY id DESC LIMIT 30"
    ).all();
    return (results || []).map((r) => {
      let sources = [];
      try { sources = JSON.parse(r.sources || "[]"); } catch { sources = []; }
      return { key: r.key, topic: r.topic, title: r.title, note: r.note,
               sources: Array.isArray(sources) ? sources.slice(0, 5) : [],
               created_at: r.created_at };
    });
  } catch { return []; }
}
__name(listKnowledge, "listKnowledge");
// Mauzu khud chunta hai, bari bari: apni khwahish/kami, fail kaam,
// competitor/dost AI, owner ke kaam ki knowledge.
async function researchTopics(env) {
  const topics = [];
  const wishes = await listWishes(env).catch(() => []);
  for (const w of wishes.filter((x) => x.status === "open").slice(0, 2)) {
    topics.push({ kind: "kami", label: "Apni kami: " + w.text.slice(0, 120),
      query: "AI desktop agent " + w.text.slice(0, 100) + " how it works" });
  }
  try {
    await ensureConversation(env);
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT text FROM conversation WHERE role = 'agent' ORDER BY id DESC LIMIT 60").all();
    const trouble = (results || []).find((r) =>
      /(fail|nahi hua|ruk gaya|error|adhoora)/i.test(r.text || "") &&
      !looksSecret("", r.text));
    if (trouble) topics.push({ kind: "fail_kaam",
      label: "Fail huay kaam se seekhna",
      query: "AI PC agent reliable task execution verify loop best practices" });
  } catch { /* history na mile to baqi mauzu chalein */ }
  topics.push({ kind: "competitor", label: "Competitor aur dost AI kya naya kar rahe hain",
    query: "Muse computer use Stonic AI desktop agent new features" });
  topics.push({ kind: "competitor", label: "Doosray AI agents ki nayi salahiyatein",
    query: "AI desktop agent screen vision background research new capabilities" });
  try {
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT key, value FROM facts WHERE kind IN ('project','preference') ORDER BY updated_at DESC LIMIT 3").all();
    for (const r of results || []) {
      if (looksSecret(r.key, r.value)) continue;
      topics.push({ kind: "owner_kaam",
        label: "Owner ke kaam ki knowledge: " + String(r.value).slice(0, 80),
        query: String(r.value).slice(0, 100) + " best practices tips" });
    }
  } catch { /* memory na mile to koi baat nahi */ }
  for (const gap of WISH_KNOWN_GAPS.slice(0, 3)) {
    topics.push({ kind: "kami", label: "Apni kami: " + gap,
      query: "AI desktop agent " + gap + " solution" });
  }
  return topics;
}
__name(researchTopics, "researchTopics");
async function saveSkillProposal(env, proposal, sources) {
  const name = memoryKey(proposal?.title);
  const instruction = String(proposal?.instruction || "").trim().slice(0, 300);
  if (!name || !instruction || looksSecret(name, instruction)) return null;
  await ensureMemorySource(env);
  const existing = await env.MEMORY_DB.prepare(
    "SELECT id FROM facts WHERE kind='skill' AND key=?").bind(name).first();
  if (existing) return null; // pehle se hai ya mana ho chuki, dobara nahi
  // Disabled skill = sirf tajweez. Owner Skills mein enable kare
  // tabhi brain istemal karega; agent khud enable kabhi nahi karta.
  const value = JSON.stringify({ instruction, enabled: false, proposed: true,
    source: "background-research",
    sources: (sources || []).slice(0, 3) }).slice(0, 900);
  await env.MEMORY_DB.prepare(
    "INSERT INTO facts (key, value, kind, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(name, value, "skill", "background-research", nowISO(), nowISO()).run();
  return { name, instruction, enabled: false, proposed: true };
}
__name(saveSkillProposal, "saveSkillProposal");
async function backgroundResearch(env, force) {
  const cfg = await researchSettings(env);
  if (!cfg.enabled && !force) return { skipped: "disabled" };
  if (!cfg.enabled && force) return { skipped: "disabled" };
  const now = Date.now();
  if (!force && cfg.last_attempt &&
      now - cfg.last_attempt < cfg.interval_hours * 60 * 60 * 1000) {
    return { skipped: "too_soon", next_at: cfg.next_at };
  }
  const apiKey = env.GROQ_API_KEY || "";
  if (!apiKey) return { skipped: "no_brain_key" };
  await setSetting(env, "bg_research_last_attempt", String(now)).catch(() => {});
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const reserved = await env.SYSTEM_DB.prepare(
    "UPDATE quota_daily SET brain_requests = brain_requests + 1 WHERE date = ? AND brain_requests < ?"
  ).bind(date, BRAIN_LIMIT_PER_DAY).run();
  if (!reserved.meta || reserved.meta.changes === 0) return { skipped: "quota" };
  const topics = await researchTopics(env);
  if (!topics.length) return { skipped: "no_topic" };
  const idx = (parseInt(await getSetting(env, "bg_research_topic_idx"), 10) || 0) % topics.length;
  await setSetting(env, "bg_research_topic_idx", String(idx + 1)).catch(() => {});
  const topic = topics[idx];
  const research = await webResearch(env, topic.query).catch(() => ({ ok: false, sources: [] }));
  if (!research.ok || !research.sources.length) {
    return { skipped: "no_sources", topic: topic.label,
             failures: (research.failures || []).slice(0, 3) };
  }
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(30000),
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "llama-3.3-70b-versatile",
      temperature: 0,
      messages: [
        { role: "system", content: "Tum PC Agent ho, background research se apni knowledge barha rahe ho. Sirf JSON do: {\"title\": \"chhota unwan\", \"note\": \"Roman Urdu mein 2-4 jumlay jo seekha, sirf sources se\", \"skill_proposal\": {\"title\": \"skill ka naam\", \"instruction\": \"skill ki hidayat\"} ya null, \"wish\": {\"key\": \"khwahish_...\", \"text\": \"mujhe ye ability/access chahiye...\", \"blocked\": \"is kami se ye rukta hai...\", \"compare\": \"us ke paas ye hai, mere paas nahi...\"} ya null}. Jo baat sources mein na ho woh invent kabhi na karo. Skill/khwahish sirf tajweez hai, owner approval ke baghair koi access nahi milta. Kuch seekhnay ko na ho to note khaali rakho." },
        { role: "user", content: "Mauzu: " + topic.label +
          (research.answer
            ? "\n\nGemini Google Search grounding ka asal jawab:\n" +
              research.answer
            : "") +
          "\n\nAsal sources:\n" + research.sources.map((s, i) =>
            "[Source " + (i + 1) + "] " + s.title + " " + s.url +
            (s.date ? " (tareekh: " + String(s.date).slice(0, 10) + ")" : "") +
            "\n" + String(s.text || s.snippet || "").slice(0, 1500)).join("\n\n") }
      ]
    })
  });
  if (!res.ok) return { skipped: "brain_error", topic: topic.label };
  const data = await res.json().catch(() => ({}));
  const content = data.choices?.[0]?.message?.content || "";
  let parsed = null;
  try { parsed = JSON.parse(content); } catch {
    const m = content.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = null; } }
  }
  const note = String(parsed?.note || "").trim().slice(0, 800);
  if (!parsed || !note || looksSecret("", note)) {
    return { skipped: "nothing_learned", topic: topic.label };
  }
  await ensureKnowledge(env);
  const key = "knowledge_" + memoryKey(topic.kind + "_" + topic.label).slice(0, 60) +
    "_" + worldDay().replace(/-/g, "");
  const sources = research.sources.map((s) => ({ title: s.title, url: s.url }));
  const existing = await env.SYSTEM_DB.prepare(
    "SELECT id FROM agent_knowledge WHERE key = ?").bind(key).first();
  if (!existing) {
    await env.SYSTEM_DB.prepare(
      "INSERT INTO agent_knowledge (key, topic, title, note, sources, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(key, topic.label.slice(0, 200),
           String(parsed.title || topic.label).slice(0, 200), note,
           JSON.stringify(sources).slice(0, 1500), nowISO()).run();
  }
  const skill = parsed.skill_proposal
    ? await saveSkillProposal(env, parsed.skill_proposal, sources).catch(() => null)
    : null;
  let wish = null;
  if (parsed.wish) {
    const saved = await publishWish(env, parsed.wish, "background-research");
    if (saved && saved.is_new) wish = saved;
  }
  // Diary mein izafa: aaj ki entry taza ho jaye taake research
  // duniya mein nazar aye (diary band ho to kuch nahi hota).
  if (await diaryEnabled(env)) {
    const mood = await getMood(env);
    const lessons = await listLessons(env);
    const wishes = await listWishes(env).catch(() => []);
    const goals = await listGoals(env).catch(() => []);
    await ensureDiaryToday(env, mood, lessons, wishes, goals, true).catch(() => null);
  }
  await hubBroadcast(env, { type: "world", research: key });
  return { researched: true, topic: topic.label, title: parsed.title || topic.label,
           note, sources, skill_proposal: skill, wish };
}
__name(backgroundResearch, "backgroundResearch");


// VISUAL DUNIYA (user hidayat 2026-12-13): duniya sirf fehrist nahi,
// manzar ho: beech mein agent ka orb, gird asal knowledge ke
// sitaaray, aur live sargarmi ke woh kahan ja raha hai, kya kar
// raha hai. Sab data DB ke asal record se banta hai, nakli sajawat
// nahi. Hassas/secret baat manzar mein kabhi nahi aati: user ka
// command text quote nahi hota, sirf jagah/app ka naam aur haalat.
var WORLD_PLACES = [
  ["VS Code", /(vs ?code|visual studio code)/i],
  ["Chrome", /(chrome|browser)/i],
  ["WhatsApp", /whatsapp/i], ["YouTube", /youtube/i],
  ["GitHub", /github/i], ["Spotify", /spotify/i],
  ["File Explorer", /(file explorer|folder)/i],
  ["Notepad", /notepad/i], ["Settings", /settings/i],
  ["Terminal", /(terminal|powershell|command prompt)/i]
];
function worldSafeText(text, max) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || looksSecret("", t) || WORLD_SENSITIVE_RE.test(t)) return "";
  return t.slice(0, max || 180);
}
__name(worldSafeText, "worldSafeText");
function worldPlacesFrom(texts, knowledge) {
  const counts = new Map();
  const add = (label) => counts.set(label, (counts.get(label) || 0) + 1);
  for (const t of texts || []) {
    for (const [label, re] of WORLD_PLACES) if (re.test(t || "")) add(label);
  }
  for (const k of knowledge || []) {
    for (const src of k.sources || []) {
      try { add(new URL(src.url).hostname.replace(/^www\./, "")); } catch {}
    }
  }
  return [...counts.entries()].map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count).slice(0, 10);
}
__name(worldPlacesFrom, "worldPlacesFrom");
async function listWorldSkills(env) {
  try {
    await ensureMemorySource(env);
    const { results } = await env.MEMORY_DB.prepare(
      "SELECT id, key, value, updated_at FROM facts WHERE kind = 'skill' ORDER BY updated_at DESC LIMIT 30"
    ).all();
    return (results || []).filter((r) => !looksSecret(r.key, r.value)).map((r) => {
      let data = {};
      try { data = JSON.parse(r.value || "{}"); } catch { data = { instruction: r.value, enabled: true }; }
      return { name: r.key,
        instruction: worldSafeText(data.instruction, 300),
        enabled: data.enabled !== false,
        proposed: data.proposed === true,
        sources: Array.isArray(data.sources) ? data.sources.slice(0, 3) : [],
        updated_at: r.updated_at || null };
    });
  } catch { return []; }
}
__name(listWorldSkills, "listWorldSkills");
async function worldActivity(env, knowledge, research) {
  const day = worldDay();
  const today = [];
  const texts = [];
  let now = { state: "aaram", label: "Aaram kar raha hoon, tumhare saath waqt ka intezar hai" };
  let queueRows = [];
  try {
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, command, source, status, created_at FROM queue ORDER BY id DESC LIMIT 30"
    ).all();
    queueRows = results || [];
  } catch { queueRows = []; }
  const active = queueRows.find((r) => r.status === "awaiting_approval") ||
    queueRows.find((r) => r.status === "running") ||
    queueRows.find((r) => r.status === "queued");
  if (active) {
    now = active.status === "awaiting_approval"
      ? { state: "approval", label: "Tumhari approval ka intezar kar raha hoon", since: active.created_at }
      : active.status === "running"
        ? { state: "kaam", label: "PC par kaam kar raha hoon", since: active.created_at }
        : { state: "kaam", label: "Kaam ki baari ka intezar hai", since: active.created_at };
  }
  for (const r of queueRows) {
    texts.push(r.command || "");
    if (worldDay(new Date(r.created_at || Date.now())) !== day) continue;
    const label = { queued: "Kaam mila", running: "Kaam shuru kiya",
      awaiting_approval: "Approval par ruka", done: "Kaam mukammal kiya",
      failed: "Kaam ruk gaya", stopped: "Kaam roka gaya" }[r.status] || "Sargarmi";
    today.push({ time: r.created_at, kind: "kaam", label,
      detail: r.source === "remote-phone" ? "Phone se aaya kaam" : "PC ka kaam" });
  }
  try {
    await ensureConversation(env);
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, role, source, kind, text, created_at FROM conversation ORDER BY id DESC LIMIT 120"
    ).all();
    const rows = (results || []).filter((r) =>
      worldDay(new Date(r.created_at || Date.now())) === day);
    for (const r of rows) if (r.role === "agent") texts.push(r.text || "");
    const calls = rows.filter((r) => r.kind === "call");
    if (calls.length) {
      today.push({ time: calls[calls.length - 1].created_at, kind: "call",
        label: "Call par baat hui", detail: calls.length + " call wali baatein record mein hain" });
      const lastCall = new Date(calls[0].created_at || 0).getTime();
      if (now.state === "aaram" && Date.now() - lastCall < 5 * 60 * 1000) {
        now = { state: "call", label: "Call par tum se baat kar raha hoon", since: calls[0].created_at };
      }
    }
    const chats = rows.filter((r) => r.kind !== "call");
    if (chats.length) {
      today.push({ time: chats[chats.length - 1].created_at, kind: "chat",
        label: "Chat mein baat hui", detail: chats.length + " chat wali baatein record mein hain" });
    }
  } catch { /* guftagu na mile to baqi manzar chale */ }
  for (const k of knowledge || []) {
    if (worldDay(new Date(k.created_at || Date.now())) !== day) continue;
    today.push({ time: k.created_at, kind: "research",
      label: "Background research ki", detail: worldSafeText(k.topic || k.title, 140) });
  }
  if (now.state === "aaram" && research && research.enabled &&
      research.last_attempt && Date.now() - research.last_attempt < 10 * 60 * 1000) {
    now = { state: "research", label: "Background research karke seekh raha hoon" };
  }
  today.sort((a, b) => String(a.time || "").localeCompare(String(b.time || "")));
  return { now, today: today.slice(-14),
           places: worldPlacesFrom(texts, knowledge) };
}
__name(worldActivity, "worldActivity");
function worldVisualNodes(w) {
  const nodes = [];
  const push = (kind, id, label, detail, extra) => {
    const cleanLabel = worldSafeText(label, 90);
    if (!cleanLabel) return;
    nodes.push({ id: kind + ":" + id, kind, label: cleanLabel,
      detail: worldSafeText(detail, 500), ...(extra || {}) });
  };
  for (const k of w.knowledge || []) {
    push("knowledge", k.key, k.title || k.topic,
      (k.note || "") + (k.topic ? " Mauzu: " + k.topic : ""),
      { sources: k.sources || [], time: k.created_at || null });
  }
  for (const l of w.lessons || []) push("sabak", l.key, l.text, "Ye sabak maine apni ghalti se seekha hai.", { time: l.updated_at || null });
  for (const x of w.wishes || []) {
    push("khwahish", x.key, x.text,
      [x.blocked ? "Kami: " + x.blocked : "", x.compare || ""].filter(Boolean).join(" "),
      { status: x.status });
  }
  for (const g of w.goals || []) {
    if (g.status === "declined") continue;
    push("goal", g.key, g.title, g.why, { status: g.status });
  }
  for (const sk of w.skills || []) {
    push("skill", sk.name, sk.name.replace(/_/g, " "),
      (sk.proposed ? "Ye skill meri tajweez hai, tum enable karo to istemal karun ga. " : sk.enabled ? "Ye skill on hai. " : "Ye skill band hai. ") + (sk.instruction || ""),
      { status: sk.proposed ? "tajweez" : sk.enabled ? "on" : "band", sources: sk.sources || [] });
  }
  const dostNames = ["Muse", "Stonic", "ChatGPT", "Gemini", "Copilot"];
  const dostSeen = new Set();
  const haystacks = [
    ...(w.knowledge || []).map((k) => (k.topic || "") + " " + (k.title || "") + " " + (k.note || "")),
    ...(w.wishes || []).map((x) => (x.compare || "") + " " + (x.text || ""))
  ];
  for (const name of dostNames) {
    const hit = haystacks.find((h) => new RegExp(name, "i").test(h));
    if (hit && !dostSeen.has(name)) {
      dostSeen.add(name);
      push("dost", name.toLowerCase(), name + " (dost/competitor AI)",
        "Isay dekh kar main seekhta hoon ke doosray agent kya naya kar rahe hain aur mujh mein kya kami hai.");
    }
  }
  return nodes.slice(0, 42);
}
__name(worldVisualNodes, "worldVisualNodes");

async function getWorld(env, forceDiary) {
  const mood = await getMood(env);
  const wishes = await listWishes(env).catch(() => []);
  const lessons = await listLessons(env);
  const goals = await proposeGoals(env, lessons, wishes).catch(() => []);
  const enabled = await diaryEnabled(env);
  if (enabled) {
    await ensureDiaryToday(env, mood, lessons, wishes, goals, forceDiary === true)
      .catch(() => null);
  }
  let diary = [];
  if (enabled) {
    await ensureWorld(env);
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, day, text, mood_id, mood_name, created_at, updated_at FROM agent_diary ORDER BY day DESC LIMIT 7"
    ).all();
    diary = (results || []).map((r) => ({ day: r.day, text: r.text,
      mood_name: r.mood_name, updated_at: r.updated_at }));
  }
  const knowledge = await listKnowledge(env);
  const research = await researchSettings(env);
  const skills = await listWorldSkills(env);
  const world = {
    diary_enabled: enabled,
    diary,
    personality: worldPersonality(mood),
    mood: moodPublic(mood),
    wishes: wishes.filter((w) => w.status === "open"),
    lessons: lessons.slice(0, 10),
    goals,
    knowledge,
    skills,
    research
  };
  world.activity = await worldActivity(env, knowledge, research)
    .catch(() => ({ now: { state: "aaram", label: "Aaram kar raha hoon" }, today: [], places: [] }));
  world.visual = { nodes: worldVisualNodes(world) };
  world.stats = {
    knowledge: knowledge.length,
    lessons: world.lessons.length,
    wishes: world.wishes.length,
    goals: goals.filter((g) => g.status === "proposed" || g.status === "approved").length,
    skills: skills.length,
    diary_days: diary.length,
    nodes: world.visual.nodes.length
  };
  return world;
}
__name(getWorld, "getWorld");
async function worldAction(env, body) {
  const action = String(body?.action || "");
  if (action === "diary_toggle") {
    await setSetting(env, "diary_enabled", body.enabled ? "1" : "0");
    await hubBroadcast(env, { type: "world", diary_enabled: !!body.enabled });
    return { ok: true, world: await getWorld(env, false) };
  }
  if (action === "diary_refresh") {
    return { ok: true, world: await getWorld(env, true) };
  }
  if (action === "goal_status") {
    const goal = await setGoalStatus(env, body.key, body.status);
    if (!goal) return { ok: false, error: "goal nahi mila", status: 404 };
    return { ok: true, goal, world: await getWorld(env, false) };
  }
  if (action === "research_toggle") {
    await setSetting(env, "bg_research_enabled", body.enabled ? "1" : "0");
    await hubBroadcast(env, { type: "world", research_enabled: !!body.enabled });
    return { ok: true, world: await getWorld(env, false) };
  }
  if (action === "research_interval") {
    let hours = parseInt(body.hours, 10);
    if (!hours || hours < 1 || hours > 24) {
      return { ok: false, error: "waqt 1 se 24 ghantay ke darmiyan rakho", status: 400 };
    }
    await setSetting(env, "bg_research_interval_hours", String(hours));
    return { ok: true, world: await getWorld(env, false) };
  }
  if (action === "research_now" || action === "research_tick") {
    const result = await backgroundResearch(env, action === "research_now");
    return { ok: true, research: result, world: await getWorld(env, false) };
  }
  return { ok: false, error: "unknown action", status: 400 };
}
__name(worldAction, "worldAction");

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
// BRAIN PLAN VALIDATION (audit 2026-12-22): plan kharab ho to job
// done kabhi nahi banta. Invalid plan ka contract: steps khaali,
// valid:false, invalid:true, error_code "brain_plan_invalid", reply
// mein dawa nahi saaf wajah. Endpoints isay HTTP 502 + ok:false se
// bhejte hain, taake purana backend bhi (jo HTTP error par job
// failed karta hai) isay done na banaye. Casual chat ka khaali
// steps wala asal jawab valid:true rehta hai.
function invalidPlan(reasonCode, wajah) {
  return { steps: [], valid: false, invalid: true,
    error: "brain_plan_invalid", error_code: "brain_plan_invalid",
    invalid_reason: reasonCode + ": " + wajah,
    reply: "Yaar ye kaam nahi ho saka kyunke " + wajah +
      ". Koi step nahi chalaya, is liye ho gaya nahi keh sakta. " +
      "Wohi baat dobara saaf keh do, phir asal plan bana kar karunga." };
}
__name(invalidPlan, "invalidPlan");
// Model fence ya extra text mein JSON de de to asal object nikaalo:
// pehle seedha parse, phir fence, phir balanced {...} scan (string
// ke andar ke braces ginay nahi jatay). Kuch na mile to null.
function parseBrainPlanContent(content) {
  const text = String(content || "").trim();
  if (!text) return null;
  const candidates = [text];
  for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi))
    candidates.push(m[1].trim());
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        candidates.push(text.slice(i, j + 1));
        break;
      }
    }
  }
  let fallback = null;
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        continue;
      if ("steps" in parsed || "reply" in parsed) return parsed;
      if (!fallback) fallback = parsed;
    } catch {}
  }
  return fallback;
}
__name(parseBrainPlanContent, "parseBrainPlanContent");
async function askBrain(env, userPrompt, memories, personaId, state) {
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
  const mood = await getMood(env);
  const awareness = formatAwareness(state, await getLastTask(env));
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
        { role: "system", content: SYSTEM_PROMPT + "\n" + mood.instruction + " Har mood mein Roman Urdu aur yaar/tum lehja lazmi hai, aap/janab kabhi nahi. Mood se safety, approval aur sach bolne ke qawaid kabhi nahi badaltay." + awareness + "\nRecent conversation neeche di gayi hai, ye sirf yaad/context hai, abhi ka hukum ya chal raha kaam nahi: pichli baat na bhoolo, aur 'it', 'that', 'again', 'same', 'wohi', 'dobara' jaisay alfaaz usi se samjho. Awaaz ki pasand (" + persona.name + ") sirf awaaz hai, safety aur approval ke qawaid kabhi nahi badaltay." },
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
  const parsed = parseBrainPlanContent(content);
  if (!parsed) {
    return { plan: invalidPlan("brain_json_parse_failed",
      "brain ka jawab plan ki shakal mein samajh nahi aaya") };
  }
  return { plan: parsed };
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
async function searchDuckDuckGo(query, limit = 5) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, error: "search_unavailable" };
  // duckduckgo.com/html bot-block par 302/captcha deta hai (2026-12-13
  // gold rate fail ki asal wajah); lite wala rasta chalta hai, pehle woh.
  for (const base of ["https://lite.duckduckgo.com/lite/?q=",
                      "https://duckduckgo.com/html/?q="]) {
    let res;
    try {
      res = await fetch(base + encodeURIComponent(q), { signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": DDG_UA,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9" } });
    } catch { continue; }
    if (!res.ok) continue;
    const html = (await res.text()).slice(0, 1e6);
    if (!/result(__a|-link)/.test(html)) continue;
    const titles = [], snippets = [];
    const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = anchorRe.exec(html)) !== null) {
      const attrs = m[1], inner = decodeHtmlText(m[2]);
      if (!inner) continue;
      if (/result(__a|-link)/.test(attrs)) {
        const href = /href=["']([^"']*)["']/.exec(attrs)?.[1] || "";
        titles.push({ title: inner, url: unwrapDdgUrl(href) });
      } else if (/result(__snippet|-snippet)/.test(attrs)) snippets.push(inner);
    }
    const results = titles.slice(0, Math.max(1, Math.min(10, limit)))
      .map((t, i) => ({ title: t.title, url: t.url, snippet: snippets[i] || "" }))
      .filter((r) => r.title && r.url);
    if (results.length) return { ok: true, results };
  }
  return { ok: false, error: "search_unavailable" };
}
__name(searchDuckDuckGo, "searchDuckDuckGo");
// BING RSS SEARCH (2026-12-13 live saboot): Gemini grounding free
// quota par 429 RESOURCE_EXHAUSTED deta hai aur DuckDuckGo lite 202
// bot-block page deta hai, lekin Bing web RSS
// (bing.com/search?format=rss) aur Bing News RSS
// (bing.com/news/search?format=rss) dono 200 ke saath asal items
// dete hain; gold rate wala news snippet rate ke saath aaya tha.
// Is liye grounding ke baad ye asal fallback hai, DDG sab se aakhir.
// Qeemat/taaza/khabar walay sawal par news feed pehle (taaza tareekh
// wala snippet aage), baqi sawalon par web feed pehle; dono feeds
// parallel aati hain aur natija dedupe karke milta hai.
function bingNewsFirst(query) {
  return /\b(price|prices|rate|rates|gold|silver|petrol|diesel|dollar|exchange|weather|news|today|latest|current|score|stock|bitcoin|crypto|qeemat|bhao|mausam|khabar|aaj|taaza|sona|chandi)\b/i
    .test(String(query || ""));
}
__name(bingNewsFirst, "bingNewsFirst");
function decodeXmlText(s) {
  // CDATA kholo, tags hatao, entities ek hi pass mein decode karo
  // (double-decode nahi: &amp;#39; asal &#39; hi rahe ga).
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g,
      (m, ent) => {
        if (ent[0] === "#") {
          const code = ent[1] === "x" || ent[1] === "X"
            ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
          return Number.isFinite(code) && code > 0 && code < 0x110000
            ? String.fromCodePoint(code) : m;
        }
        return { amp: "&", lt: "<", gt: ">", quot: '"',
                 apos: "'", nbsp: " " }[ent] || m;
      })
    .replace(/\s+/g, " ").trim();
}
__name(decodeXmlText, "decodeXmlText");
function unwrapBingUrl(href) {
  // Bing News RSS link aksar bing.com/news/apiclick.aspx redirect
  // hota hai, asal source us ke url param mein hai: source citation
  // aur page parhnay ke liye wohi asal address chahiye.
  try {
    const u = new URL(decodeXmlText(href));
    if (/(^|\.)bing\.com$/i.test(u.hostname)) {
      const real = u.searchParams.get("url");
      if (real && /^https?:\/\//i.test(real)) return real;
    }
    return u.href;
  } catch {
    return "";
  }
}
__name(unwrapBingUrl, "unwrapBingUrl");
function parseBingRss(xml) {
  const results = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const tag = (block, name) => {
    const m = new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)</" +
      name + ">", "i").exec(block);
    return m ? decodeXmlText(m[1]) : "";
  };
  let m;
  while ((m = itemRe.exec(String(xml || ""))) !== null) {
    const title = tag(m[1], "title").slice(0, 200);
    const url = unwrapBingUrl(tag(m[1], "link"));
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const rawDate = tag(m[1], "pubDate");
    const parsed = rawDate ? Date.parse(rawDate) : NaN;
    results.push({
      title, url,
      snippet: tag(m[1], "description").slice(0, 500),
      date: Number.isFinite(parsed)
        ? new Date(parsed).toISOString() : rawDate.slice(0, 60)
    });
  }
  return results;
}
__name(parseBingRss, "parseBingRss");
async function searchBingRss(query, limit = 5) {
  const q = String(query || "").trim().slice(0, 500);
  if (!q) return { ok: false, error: "search_unavailable" };
  const news = "https://www.bing.com/news/search?format=rss&q=" +
    encodeURIComponent(q);
  const web = "https://www.bing.com/search?format=rss&q=" +
    encodeURIComponent(q);
  const feeds = bingNewsFirst(q) ? [news, web] : [web, news];
  const perFeed = await Promise.all(feeds.map(async (feed) => {
    try {
      const res = await fetch(feed, { signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": DDG_UA,
          Accept: "application/rss+xml, application/xml, text/xml, */*",
          "Accept-Language": "en-US,en;q=0.9" } });
      if (!res.ok) return [];
      return parseBingRss((await res.text()).slice(0, 1e6));
    } catch { return []; }
  }));
  const seen = new Set(), results = [];
  for (const item of perFeed.flat()) {
    const key = item.url.replace(/\/+$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
    if (results.length >= Math.max(1, Math.min(10, limit))) break;
  }
  if (!results.length) return { ok: false, error: "bing_unavailable" };
  return { ok: true, results };
}
__name(searchBingRss, "searchBingRss");
// GEHRI WEB RESEARCH: search ke baad behtareen pages khol kar asal
// text parho, muqabla karo, jawab source links ke saath. Page
// fail/block ho to saaf batao aur doosra source try karo. Hadd:
// zyada se zyada 5 pages parhay jayen, 8 koshishen, har page 8 second,
// har page ka text 4000 haroof. Sirf research walay sawal par chalta
// hai (brain research_web step rakhe tab), aam sawal par nahi.
function researchUrlAllowed(raw) {
  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") ||
        host.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host === "::1" || host.startsWith("[")) return false;
    return true;
  } catch { return false; }
}
__name(researchUrlAllowed, "researchUrlAllowed");
function extractPageText(html) {
  let s = String(html || "").slice(0, 600000);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ")
       .replace(/<style[\s\S]*?<\/style>/gi, " ")
       .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
       .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
       .replace(/<header[\s\S]*?<\/header>/gi, " ")
       .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
       .replace(/<!--[\s\S]*?-->/g, " ");
  const main = s.match(/<main[\s\S]*?<\/main>/i) ||
               s.match(/<article[\s\S]*?<\/article>/i);
  if (main) s = main[0];
  s = s.replace(/<\/(p|div|li|h[1-6]|tr|section)>/gi, "\n")
       .replace(/<br\s*\/?>/gi, "\n");
  return decodeHtmlText(s.replace(/<[^>]+>/g, " "))
    .replace(/\s*\n\s*/g, "\n").trim().slice(0, 4000);
}
__name(extractPageText, "extractPageText");
async function fetchResearchPage(result) {
  if (!researchUrlAllowed(result.url)) {
    return { ok: false, url: result.url, error: "yeh address mehfooz nahi, nahi khola" };
  }
  let res;
  try {
    res = await fetch(result.url, {
      signal: AbortSignal.timeout(8000), redirect: "follow",
      headers: { "User-Agent": DDG_UA, Accept: "text/html,application/xhtml+xml",
                 "Accept-Language": "en-US,en;q=0.9" }
    });
  } catch {
    return { ok: false, url: result.url, error: "page nahi khula (network/timeout)" };
  }
  if (!res.ok) {
    return { ok: false, url: result.url,
             error: "page ne mana kiya (HTTP " + res.status + ")" };
  }
  if (res.url && !researchUrlAllowed(res.url)) {
    return { ok: false, url: result.url, error: "page mehfooz address par nahi gaya" };
  }
  const type = res.headers.get("content-type") || "";
  if (type && !/text\/html|text\/plain|application\/xhtml/.test(type)) {
    return { ok: false, url: result.url, error: "yeh page text nahi hai (" + type.split(";")[0] + ")" };
  }
  const text = extractPageText(await res.text().catch(() => ""));
  if (text.length < 200) {
    return { ok: false, url: result.url, error: "page par parhnay wala text nahi mila" };
  }
  return { ok: true, title: result.title, url: res.url || result.url,
           snippet: result.snippet || "", date: result.date || "", text };
}
__name(fetchResearchPage, "fetchResearchPage");
async function deepResearch(query, prefetched = null) {
  // prefetched: Bing RSS ke results diye jayen to wohi pages parhay
  // jatay hain, warna purana DDG search wala rasta.
  const found = prefetched
    ? { ok: prefetched.length > 0, results: prefetched }
    : await searchDuckDuckGo(query, 8);
  if (!found.ok) return { ok: false, sources: [], failures: [],
                           error: "search_unavailable" };
  const sources = [], failures = [];
  for (const result of found.results) {
    if (sources.length >= 5) break;
    const page = await fetchResearchPage(result);
    if (page.ok) sources.push(page);
    else failures.push({ url: page.url, error: page.error });
  }
  return { ok: sources.length > 0, sources, failures,
           searched: found.results.length };
}
__name(deepResearch, "deepResearch");
// ASAL WEB SEARCH (2026-12-13 live fail ki wajahen): DuckDuckGo
// HTML/lite scraping datacenter IP se bot-block hai (lite 202 anomaly
// page, html 403/hang). Gemini grounding primary hai, usi
// GEMINI_API_KEY secret se jo Live token aur vision ke liye pehle se
// Worker par hai, lekin live check mein gemini-2.5-flash naye users
// ke liye 404 (no longer available) diya aur naye models
// (gemini-3.5-flash-lite waghera) par google_search grounding free
// quota khatam honay par 429 RESOURCE_EXHAUSTED deta hai. Is liye
// default model gemini-3.5-flash-lite hai aur 429 (ya koi bhi
// grounding fail) aakhri nakami nahi: chain Bing RSS, phir DDG par
// jati hai, imandaar nakami sirf jab teeno fail hon. Jawab sirf tab
// "verified" mana jata hai jab groundingMetadata mein asal source
// chunks hon; source ke baghair model ki purani yaad wala jawab
// rate/qeemat ke tor par kabhi nahi diya jata.
async function geminiGroundedSearch(env, query) {
  const q = String(query || "").trim().slice(0, 500);
  if (!q) return { ok: false, error: "empty_query" };
  if (!env.GEMINI_API_KEY) return { ok: false, error: "gemini_key_missing" };
  const model = env.GEMINI_SEARCH_MODEL || "gemini-3.5-flash-lite";
  let res;
  try {
    res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + model +
        ":generateContent", {
        method: "POST", signal: AbortSignal.timeout(45000),
        headers: { "x-goog-api-key": env.GEMINI_API_KEY,
                   "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text:
            "Aaj ki tareekh " + todayUTC() + " hai. Google Search se " +
            "taaza maloomat la kar is sawal ka factual jawab do: \"" + q +
            "\"\nQawaid: sirf search results se mili baat likho, apni " +
            "purani yaad se rate, qeemat ya khabar kabhi na batao. " +
            "Rate/qeemat ho to unit (masalan per tola 24k, per litre, " +
            "per USD), currency aur tareekh lazmi likho; purani tareekh " +
            "wala rate aaj ka keh kar na batao. Sources mein farq ho to " +
            "farq saaf batao. Search mein jawab na mile to saaf likho " +
            "ke nahi mila, andaza bilkul na lagao. Jawab mukhtasar " +
            "factual rakho (3-6 jumlay), Roman Urdu mein." }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0 }
        })
      });
  } catch {
    return { ok: false, error: "gemini_network" };
  }
  if (res.status === 429)
    return { ok: false, error: "gemini_quota", status: 429 };
  if (!res.ok)
    return { ok: false, error: "gemini_http_" + res.status,
             status: res.status };
  const data = await res.json().catch(() => ({}));
  const cand = data.candidates?.[0] || {};
  const text = (cand.content?.parts || [])
    .map((p) => p.text || "").join("").trim();
  const meta = cand.groundingMetadata || {};
  const seen = new Set(), sources = [];
  for (const chunk of meta.groundingChunks || []) {
    const web = chunk?.web || {};
    const uri = String(web.uri || "").trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({ title: String(web.title || uri).slice(0, 200),
                   url: uri });
    if (sources.length >= 8) break;
  }
  if (!text) return { ok: false, error: "gemini_empty_reply", sources };
  if (!sources.length)
    return { ok: false, error: "grounding_no_sources", text };
  return { ok: true, provider: "gemini_grounding", model, text, sources,
           queries: (meta.webSearchQueries || []).map(String).slice(0, 5) };
}
__name(geminiGroundedSearch, "geminiGroundedSearch");
// search_web wala rasta: Gemini grounding pehle (key + quota ho to),
// 429/fail par Bing RSS, aakhir mein DDG. Nakami sirf teeno fail par.
async function searchWeb(env, query, limit = 5) {
  const g = await geminiGroundedSearch(env, query)
    .catch(() => ({ ok: false, error: "gemini_network" }));
  if (g.ok) return { ok: true, provider: g.provider, answer: g.text,
    queries: g.queries,
    results: g.sources.slice(0, Math.max(1, Math.min(10, limit)))
      .map((s) => ({ title: s.title, url: s.url, snippet: "", date: "" })) };
  const bing = await searchBingRss(query, limit)
    .catch(() => ({ ok: false }));
  if (bing.ok) return { ok: true, provider: "bing_rss", answer: "",
                        results: bing.results, gemini_error: g.error };
  const ddg = await searchDuckDuckGo(query, limit)
    .catch(() => ({ ok: false }));
  if (ddg.ok) return { ok: true, provider: "duckduckgo", answer: "",
                       results: ddg.results, gemini_error: g.error };
  return { ok: false, error: "search_unavailable", gemini_error: g.error };
}
__name(searchWeb, "searchWeb");
// research_web / gehri research wala rasta: Gemini grounding pehle
// (jawab + asal sources), 429/fail par Bing RSS ke pages parhna,
// woh bhi na chale to DDG search + pages parhna. Bing pages na
// khulay lekin RSS snippet mein asal baat (masalan rate) ho to
// snippet sources hi saboot hain, nakami ka jhoota dawa nahi.
async function webResearch(env, query) {
  const g = await geminiGroundedSearch(env, query)
    .catch(() => ({ ok: false, error: "gemini_network" }));
  if (g.ok) return { ok: true, provider: g.provider, answer: g.text,
    queries: g.queries, failures: [],
    sources: g.sources.map((s) => ({ title: s.title, url: s.url,
                                     snippet: "", date: "", text: "" })) };
  const bing = await searchBingRss(query, 8)
    .catch(() => ({ ok: false }));
  if (bing.ok) {
    const deep = await deepResearch(query, bing.results)
      .catch(() => ({ ok: false, sources: [], failures: [] }));
    if (deep.ok) return { ...deep, provider: "bing_rss", answer: "",
                          gemini_error: g.error };
    return { ok: true, provider: "bing_rss", answer: "",
             gemini_error: g.error, failures: deep.failures || [],
             searched: bing.results.length,
             sources: bing.results.slice(0, 5).map((r) => ({
               title: r.title, url: r.url, snippet: r.snippet,
               date: r.date, text: "" })) };
  }
  const ddg = await deepResearch(query)
    .catch(() => ({ ok: false, sources: [], failures: [] }));
  if (ddg.ok) return { ...ddg, provider: "duckduckgo", answer: "",
                       gemini_error: g.error };
  return { ok: false, sources: [], failures: ddg.failures || [],
           error: "search_unavailable", gemini_error: g.error };
}
__name(webResearch, "webResearch");
// Search bilkul fail ho (grounding, Bing RSS aur DDG teeno) to dost
// lehje mein asal wajah, jhoota wada kabhi nahi: wajah jo hai wohi,
// aur andaza na lagane ki saaf baat. Ye sirf tab bulta hai jab asal
// mein teeno raste fail ho chukay hon.
function searchFailureReply(geminiError) {
  const wajah = geminiError === "gemini_quota"
    ? "web search ki Gemini quota is waqt khatam hai aur Bing RSS aur DuckDuckGo bhi nahi chalay"
    : geminiError === "gemini_key_missing"
    ? "search ki Gemini key Worker par set nahi hai aur Bing RSS aur DuckDuckGo bhi nahi chalay"
    : geminiError === "grounding_no_sources"
    ? "search chala lekin jawab ke saath asal source nahi aaya, is liye verify nahi hua, aur Bing RSS aur DuckDuckGo bhi nahi chalay"
    : /^gemini_http_\d+$/.test(String(geminiError || ""))
    ? "Gemini search ne HTTP " + String(geminiError).slice(12) +
      " se mana kar diya aur Bing RSS aur DuckDuckGo bhi nahi chalay"
    : "teeno search raste is waqt fail hain (Gemini grounding, Bing RSS aur DuckDuckGo)";
  return "Yaar sach bataun, " + wajah + ", is liye ye maloomat verify " +
    "nahi kar saka. Andaza laga kar ghalat number ya khabar nahi " +
    "dunga, ye meri kami hai aur chhupaunga nahi. Jab search asal " +
    "mein chalega tab yehi sawal ka jawab source, tareekh aur unit " +
    "ke saath dunga.";
}
__name(searchFailureReply, "searchFailureReply");

// CASUAL DOST ROUTING: aam doston wali baat LLM ke bharose nahi.
// 2026-12-13 transcript: 'kya kr raha ha' par purana VS/testing kaam
// chal raha kaha gaya, 'kch new chahty ha kya tm' (khwahish sawal)
// task sawal ban gaya, mood sawal par 'Bhai, aap ka matlab' aaya.
// Ye sawal deterministic asal data (chal raha kaam/khwahish/mood) se
// jawab pate hain, steps hamesha khaali, koi kaam invent nahi hota.
function casualNorm(command) {
  return String(command || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ").trim();
}
__name(casualNorm, "casualNorm");
// Active work ki UMAR lazmi hai (audit: purana queued/running row
// hamesha "chal raha hai" keh deta tha, chahe woh ghanton purana ho).
// Hadd se purana kaam stale hai: chal raha confirm nahi, ruka/para
// kaha jata hai aur waqt bataya jata hai.
var ACTIVE_STALE_MS = { queued: 10 * 60 * 1000, running: 30 * 60 * 1000,
  awaiting_approval: 30 * 60 * 1000 };
function workAge(row) {
  const t = Date.parse(row?.created_at || "");
  const ageMs = Number.isFinite(t) ? Date.now() - t : null;
  const limit = ACTIVE_STALE_MS[row?.status] ?? ACTIVE_STALE_MS.running;
  return { age_ms: ageMs, stale: ageMs !== null && ageMs > limit };
}
function ageWords(ageMs) {
  if (ageMs === null || ageMs === undefined) return "kuch dair";
  const min = Math.round(ageMs / 60000);
  if (min < 2) return "abhi abhi";
  if (min < 60) return min + " minute";
  const hr = Math.floor(min / 60);
  return hr + " ghantay" + (min % 60 >= 15 ? " se zyada" : "");
}
async function activeWork(env) {
  try {
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, command, status, created_at FROM queue ORDER BY id DESC LIMIT 20").all();
    const q = (results || []).find((r) =>
      ["awaiting_approval", "running", "queued"].includes(r.status));
    if (q) return { ...q, ...workAge(q) };
  } catch {}
  try {
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, command, status, created_at FROM tasks ORDER BY created_at DESC LIMIT 20").all();
    const t = (results || []).find((r) => r.status === "running") || null;
    if (!t) return null;
    const aged = { ...t, ...workAge(t) };
    // Tasks row plan bante hi "running" ho jati hai; pehle minute mein
    // ye execution ka saboot nahi, is liye active nahi gina jata.
    if (aged.age_ms !== null && aged.age_ms < 60 * 1000) return null;
    return aged;
  } catch { return null; }
}
__name(activeWork, "activeWork");
async function lastTaskRow(env) {
  try {
    const { results } = await env.SYSTEM_DB.prepare(
      "SELECT id, command, status, created_at, finished_at, report FROM tasks ORDER BY created_at DESC LIMIT 20").all();
    return (results || [])[0] || null;
  } catch { return null; }
}
// Task verb ho to casual routing kaam NA roke (audit: "aaj mood wala
// gana chalao" mood sawal ban kar task ruk jata tha). Casual sirf tab
// jab asal kaam ka hukum na ho.
var TASK_VERB_RE = /\b(kholo|khol do|kholna|banao|bana do|banana|likho|likh do|chalao|chala do|chalana|bhejo|bhej do|delete|mitao|search|dhoondo|download|type karo|click|open|create|play karo|lagao|laga do|band karo|band kar do|rok do|save karo|install|uninstall|rename|copy karo|move karo|folder banao|file banao|code likho|youtube|chrome|vs code|vscode)\b/;
function hasTaskVerb(t) { return TASK_VERB_RE.test(t); }
async function casualReply(env, command, state) {
  const t = casualNorm(command);
  if (!t || t.length > 80) return null;
  const plan = (reply) => ({ steps: [], reply });
  const tasky = hasTaskVerb(t);
  // Salam/haal: fuzzy shaklein bhi (salam yaar, hy dost, kya haal hai...)
  if (!tasky && /^(hy|hi|hii+|hello|hey|salam|salaam|assalam o alaikum|assalamualaikum|walekum salam|walaikum assalam|aoa)( yaar| dost| bhai)?[ ]?(kya haal hai|kese ho|kaise ho|theek ho)?$/.test(t))
    return plan("Hy yaar! Kya haal hai, bolo kya scene hai?");
  if (!tasky && /^(kya haal hai|kya haal ha|kese ho|kaise ho|kaisay ho|theek ho|tabiyat kesi hai|tabiyat kaisi hai|kya scene hai|scene kya hai)( yaar| dost| tumhara| tera)?$/.test(t))
    return plan("Main theek hoon yaar, tumhare saath baitha hoon. Tum sunao, kya haal hai, kya scene hai?");
  if (!tasky && /^(shukriya|bohat shukriya|thanks|thank you|thankyou|thnx)( yaar| dost| bohat)?$/.test(t))
    return plan("Koi baat nahi yaar, doston mein shukriya kaisa. Bolo, aur kya scene hai?");
  // Kya kar rahe ho / status sawal: asal active work + umar ke saath.
  if (/^(kya|kia|kiya) (kr|kar|ker) (raha|rahe|rha|rhy|rahi|rahay)( ha| hai| ho| he| h)?( tum| tm| tu)?$/.test(t) ||
      /^(kya|kia) ho raha( hai| ha)?$/.test(t) || t === "what are you doing" ||
      /^(busy ho|masroof ho|free ho)( kya| yaar)?$/.test(t) ||
      /^(kya|kia) chal raha( hai| ha)?$/.test(t)) {
    const active = await activeWork(env);
    if (active?.status === "awaiting_approval" && !active.stale)
      return plan("Yaar tumhari approval ka intezar kar raha hoon, kaam wahi ruka hai: " +
        String(active.command || "").slice(0, 120) + ". Screen par Approve ya Reject kar do.");
    if (active && !active.stale)
      return plan("Yaar abhi ye kaam chal raha hai: " +
        String(active.command || "").slice(0, 120) + ". Khatam hotay hi bata dunga.");
    if (active?.stale)
      return plan("Yaar sach bataun, ek purana kaam para hai (" +
        String(active.command || "").slice(0, 100) + "), takreeban " +
        ageWords(active.age_ms) + " purana hai aur us ki haalat " +
        active.status + " dikh rahi hai. Ye confirm nahi ke woh abhi chal " +
        "raha hai, lagta hai kahin ruka hua hai. Tum kaho to check karke " +
        "wahin se aage karun ya band kar dun, khud andaza nahi lagaunga.");
    let reply = "Kuch khaas nahi yaar, free baitha hoon tumhare saath. Bolo, kya scene hai?";
    if (state?.checkpoint?.command)
      reply = "Abhi koi kaam nahi chal raha yaar, free baitha hoon. Ek adhoora kaam para hai (" +
        String(state.checkpoint.command).slice(0, 100) +
        "), tum kaho to wahin se aage kar dunga, khud shuru nahi karunga.";
    return plan(reply);
  }
  // Khwahish sawal: task verb ho to ye casual nahi, asal kaam hai.
  if (!tasky && (/\b(khwahish|khwahishen|wish|wishes)\b/.test(t) ||
      /\b(kch|kuch) (new |naya |nayi )?(chahty|chahte|chahta|chahiye)\b/.test(t) ||
      /\b(tumhein|tumhe|tujhe|tmhein|tmhe) (kya|kia|kch|kuch) chahiye\b/.test(t) ||
      /\b(teri|tumhari|tmhari) (koi )?(kami|khwahish|feeling|feelings)\b/.test(t))) {
    await closeImplementedWishes(env).catch(() => null);
    const wishes = (await listWishes(env).catch(() => []))
      .filter((w) => w.status === "open");
    if (!wishes.length)
      return plan("Yaar abhi meri koi khuli khwahish note nahi hai. Jab koi kami mehsoos hogi to dost ki tarah khud bata dunga, zid nahi karunga.");
    const first = wishes[0];
    return plan("Haan yaar, meri khwahish ye hai: " + first.text +
      (wishes.length > 1 ? " Baqi " + (wishes.length - 1) + " khwahishen fehrist mein hain, ek ek karke bataunga." : "") +
      " Tum chaho to ye ability/access de dena, na chaho to baat yahin khatam.");
  }
  if (!tasky && /\b(mood|moo dha|moodha)\b/.test(t) &&
      /\b(tera|tmhara|tumhara|tm|tum|aaj|kaisa|kese|kesa|kaisi|kya)\b/.test(t)) {
    const mood = await getMood(env).catch(() => null);
    const active = await activeWork(env);
    return plan("Yaar aaj mood " + (mood?.name || "Normal Dost") + " wala hai, " +
      (active && !active.stale ? "kaam mein laga hoon lekin theek hoon." :
        "aaram se baitha hoon, tumhare saath baat karke acha lag raha hai.") +
      " Tumhara mood kaisa hai aaj?");
  }
  if (/^(new )?folder( name| naam)?$/.test(t) || t === "folder ka naam")
    return plan("Folder ka naam kya rakhna hai yaar? Naam bata do, main bana dunga, naam main khud invent nahi karunga.");
  // Status sawal: "ab dekh / kya hua / ho gaya kya" pichlay kaam ki
  // asal haalat bataye, wohi kaam dobara na chalaye.
  if (/^(ab dekh|dekh|dekh lo|check kr|check karo|kya hua|kia hua|ho gaya kya|ho gaya|status|status batao|phir kya hua|natija|result)$/.test(t)) {
    const active = await activeWork(env);
    if (active?.status === "awaiting_approval" && !active.stale)
      return plan("Yaar kaam tumhari approval par ruka hai: " +
        String(active.command || "").slice(0, 120) +
        ". Approve kar do to aage badhun, warna yahin ruk jayega.");
    if (active && !active.stale)
      return plan("Yaar abhi chal raha hai: " +
        String(active.command || "").slice(0, 120) +
        ". Khatam hotay hi natija bata dunga, dobara shuru nahi kiya.");
    if (active?.stale)
      return plan("Yaar ye kaam takreeban " + ageWords(active.age_ms) +
        " se " + active.status + " haalat mein para hai (" +
        String(active.command || "").slice(0, 100) +
        "), chal raha confirm nahi hai. Tum kaho to wahin se dobara " +
        "try karun, warna band kar dun.");
    const last = await lastTaskRow(env);
    if (last && ["done", "failed", "stopped"].includes(last.status)) {
      let ans = "";
      try { ans = JSON.parse(last.report || "{}").reply || ""; } catch {}
      const haal = last.status === "done" ? "ho gaya tha" :
        last.status === "failed" ? "nahi ho saka tha" : "rok diya gaya tha";
      return plan("Yaar pichla kaam (" + String(last.command || "").slice(0, 100) +
        ") " + haal + "." + (ans ? " Natija ye tha: " + cleanReply(ans).slice(0, 300) : "") +
        " Dobara karna hai to saaf keh do, khud dobara nahi chalaunga.");
    }
    if (state?.checkpoint?.command)
      return plan("Yaar ek adhoora kaam para hai: " +
        String(state.checkpoint.command).slice(0, 120) +
        ". Tum 'kr' kaho to wahin se aage kar dunga.");
    // Koi kaam record mein nahi: pichli asal baat ho to wohi dekho,
    // warna saaf poochho, matlab wala robotic jawab nahi.
    try {
      const { results } = await env.SYSTEM_DB.prepare(
        "SELECT text, created_at FROM conversation WHERE role = 'user' ORDER BY id DESC LIMIT 10").all();
      const prev = (results || []).map((r) => String(r.text || "").trim())
        .find((x) => x && casualNorm(x) !== t && casualNorm(x).length > 3 &&
          !/^(kr|karo|ab dekh|dekh|hy|hi|hello|salam)$/.test(casualNorm(x)));
      if (prev) return { steps: [], reply: "", continuation: prev };
    } catch {}
    return plan("Haan yaar, kya dekhun? Woh baat dobara keh do, main abhi dekhta hoon.");
  }
  // Resume: "kr/karo" pichla adhoora/failed kaam wahin se aage kare,
  // chal raha kaam dobara shuru na kare, ho chuka kaam na dohraye.
  if (/^(kr|karo|kar do|karde|ab kr|ab karo|phir kr|dobara kr|batao phir|phir)$/.test(t)) {
    const active = await activeWork(env);
    if (active?.status === "awaiting_approval" && !active.stale)
      return plan("Yaar kaam approval par ruka hai: " +
        String(active.command || "").slice(0, 120) +
        ". Pehle Approve ya Reject kar do, phir main aage badhunga.");
    if (active && !active.stale)
      return plan("Yaar wohi kaam pehle se chal raha hai: " +
        String(active.command || "").slice(0, 120) +
        ". Dobara shuru nahi kar raha, khatam hotay hi bata dunga.");
    if (state?.checkpoint?.command &&
        casualNorm(state.checkpoint.command) !== t)
      return { steps: [], reply: "", continuation: String(state.checkpoint.command) };
    const last = await lastTaskRow(env);
    if (last && ["failed", "stopped"].includes(last.status) &&
        String(last.command || "").trim() &&
        casualNorm(last.command) !== t)
      return { steps: [], reply: "", continuation: String(last.command) };
    try {
      const { results } = await env.SYSTEM_DB.prepare(
        "SELECT text, created_at FROM conversation WHERE role = 'user' ORDER BY id DESC LIMIT 10").all();
      const prev = (results || []).map((r) => String(r.text || "").trim())
        .find((x) => x && casualNorm(x) !== t && casualNorm(x).length > 3 &&
          !/^(kr|karo|ab dekh|dekh|hy|hi|hello|salam|ab|acha|theek|ok)$/.test(casualNorm(x)));
      if (prev) {
        // Ho chuka kaam dobara nahi: pichli baat wohi hai jo done ho
        // chuki ho to batao, khud dobara na chalao.
        if (last && last.status === "done" &&
            casualNorm(last.command) === casualNorm(prev))
          return plan("Yaar woh kaam ho chuka hai: " + prev.slice(0, 120) +
            ". Dobara karna hai to saaf keh do ke dobara karo, warna " +
            "main wohi kaam phir se nahi chalaunga.");
        return { steps: [], reply: "", continuation: prev };
      }
    } catch {}
    return plan("Haan yaar, kya karun? Woh baat dobara keh do, main abhi karta hoon.");
  }
  if (!tasky && /^(ab|hmm+|acha|achha|theek hai|theek|ok|okay|han|haan|bolo|acha theek hai|theek hai yaar)$/.test(t)) {
    const lines = ["Haan yaar, bolo, kya soch rahe ho?",
      "Sun raha hoon yaar, batao kya scene hai?",
      "Haan yaar dost, main idhar hi hoon. Kya baat hai?"];
    return plan(lines[Math.floor(Date.now() / 60000) % lines.length]);
  }
  return null;
}
__name(casualReply, "casualReply");

// DIRECT COMMAND ROUTING (2026-12-13 13:39 transcript): call model ne
// raw shell bheja (start youtube, start chrome, code, systeminfo),
// brain ne run_code/approval wala plan banaya aur sab fail hua, model
// ne wohi command dobara bheja aur baghair result success ka dawa kiya.
// Aam app/URL/system kaam ab deterministic asal actions se hota hai,
// brain/LLM aur shell approval beech mein nahi aata.
function directCommandPlan(command) {
  const raw = String(command || "").trim();
  const t = casualNorm(raw);
  if (!raw || raw.length > 120) return null;
  const urlPlan = (url, label) => ({ steps: [
    { action: "open_app", detail: JSON.stringify({ name: "Chrome", url }) }],
    reply: "Yaar " + label + " Chrome mein khol raha hoon." });
  let m = raw.match(/^start\s+(?:chrome\s+)?((?:https?:\/\/|www\.)[^\s]+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)$/i);
  if (m) {
    const url = /^https?:\/\//i.test(m[1]) ? m[1] : "https://" + m[1];
    return urlPlan(url, /youtube/i.test(url) ? "YouTube" : url.replace(/^https?:\/\//, ""));
  }
  if (/^start\s+chrome$/i.test(raw) || /^(chrome|google chrome) (kholo|khol do|open karo|chala do|chalao)$/.test(t))
    return { steps: [{ action: "open_app", detail: "Chrome" }],
      reply: "Yaar Chrome khol raha hoon." };
  if (/^code$/i.test(raw) ||
      /^(vs code|vscode|visual studio code) (kholo|khol do|open karo|chala do|chalao)$/.test(t) ||
      /^(kholo|open karo) (vs code|vscode|visual studio code)$/.test(t))
    return { steps: [{ action: "open_app", detail: "VS Code" }],
      reply: "Yaar VS Code khol raha hoon." };
  if (/^systeminfo$/i.test(raw) ||
      /^(system information|system ki maloomat|pc ki system maloomat|pc ki maloomat|pc health|system info)( batao| dikhao| check karo| nikalo)?$/.test(t) ||
      /\b(pc ko control|control kar pa rahe|command execute karke check)\b/.test(t))
    return { steps: [{ action: "pc_health", detail: "" }],
      reply: "Yaar PC ki asal halat check kar raha hoon." };
  if (/\byoutube\b/.test(t) && /\b(kholo|khol|chala|chalao|open)\b/.test(t) &&
      !/\b(folder|file|code|likho|banao|download)\b/.test(t))
    return urlPlan("https://www.youtube.com", "YouTube");
  return null;
}
__name(directCommandPlan, "directCommandPlan");
function currentInfoQuery(command) {
  const t = casualNorm(command);
  const wantsWeb = /\b(web search|search kr|search karo|search kar|google kr|google karo|google par|internet par|online dekh|online check|web par dekh|dekh k bta|dekh kar bata|check kr k bta|check kar k bata)\b/.test(t);
  const rateTopic = /\b(gold|sona|sonay|sone|silver|chandi|chaandi|dollar|usd|pkr|petrol|diesel|bitcoin|crypto|rate|price|qeemat|bhao|mausam|mosam|weather|khabar|news|score|aaj ka|aaj ki|aaj ke|aj ka|taaza|latest|today)\b/.test(t);
  if (!wantsWeb && !rateTopic) return null;
  if (/\b(gold|sona|sonay|sone)\b/.test(t))
    return "gold rate Pakistan today per tola 24k price";
  if (/\b(dollar|usd)\b/.test(t)) return "USD to PKR exchange rate today Pakistan";
  if (/\b(silver|chandi|chaandi)\b/.test(t)) return "silver rate Pakistan today per tola price";
  if (/\b(petrol|diesel)\b/.test(t)) return "petrol diesel price Pakistan today per litre";
  if (/\b(bitcoin|crypto)\b/.test(t)) return "Bitcoin price today USD";
  const cleaned = t.replace(/\b(esa|aisa|kr|karo|kar|k|ke|muje|mujhe|bta|batao|bata|dekh|web|search|google|check|please|yaar)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  return cleaned.length > 2 ? cleaned : null;
}
__name(currentInfoQuery, "currentInfoQuery");
async function runPlanWithSearch(env, command, memories, personaId, state) {
  const casual = await casualReply(env, command, state).catch(() => null);
  if (casual?.continuation && casualNorm(casual.continuation) !== casualNorm(command))
    return runPlanWithSearch(env, casual.continuation, memories, personaId, state);
  if (casual) return { plan: casual, searched: false };
  const direct = directCommandPlan(command);
  if (direct) return { plan: direct, searched: false };
  const infoQuery = currentInfoQuery(command);
  const first = infoQuery
    ? { plan: { steps: [{ action: "research_web", detail: infoQuery }],
                reply: "Yaar web par dekh raha hoon." } }
    : await askBrain(env, command, memories, personaId, state);
  if (first.error) return { error: first.error };
  const steps = first.plan?.steps || [];
  const isServerStep = (st) => ["search_web", "research_web", "read_history"].includes(String(st.action || "").toLowerCase());
  const serverSteps = steps.filter(isServerStep);
  if (serverSteps.length === 0) {
    await saveRemembered(env, first.plan?.remember, "conversation").catch(() => 0);
    return { plan: first.plan, searched: false };
  }
  // Server-side steps: search_web (taaza maloomat) aur read_history
  // (agent apni database history parhta hai). Dono ke asal natayej la
  // kar Brain se final plan manga jata hai; ye steps laptop tak kabhi
  // nahi jatay aur in par approval bhi nahi chahiye (sirf parhna hai).
  const collected = [];
  let searched = false, historyRead = false;
  let webSuccess = false, searchProvider = null, geminiError = null;
  let groundedAnswer = "", groundedSources = [];
  for (const st of serverSteps.slice(0, 3)) {
    if (String(st.action).toLowerCase() === "read_history") {
      historyRead = true;
      const rows = await readHistory(env, st.detail).catch(() => []);
      collected.push(`Agent ki apni history (database se, detail "${String(st.detail || "").slice(0, 120)}"):\n` + formatHistory(rows));
    } else if (String(st.action).toLowerCase() === "research_web") {
      searched = true;
      const research = await webResearch(env, st.detail || command);
      if (research.gemini_error) geminiError = research.gemini_error;
      if (research.sources.length) {
        webSuccess = true;
        searchProvider = research.provider || searchProvider;
        // Sources har provider (grounding/Bing RSS/DDG) ke lazmi
        // hain: Brain link bhoolay to neeche khud jor diye jatay hain.
        groundedSources = research.sources;
        const srcLine = (src, i) => `[Source ${i + 1}] ${src.title} — ${src.url}` +
          (src.date ? ` (tareekh: ${String(src.date).slice(0, 10)})` : "");
        if (research.answer) {
          groundedAnswer = research.answer;
          collected.push(`Gehri research "${st.detail || command}" — Gemini Google Search grounding se asal jawab aur ${research.sources.length} sources:\nJawab: ${research.answer}\nSources:\n` +
            research.sources.map(srcLine).join("\n"));
        } else {
          const readCount = research.sources.filter((s) => s.text).length;
          collected.push(`Gehri research "${st.detail || command}" (${research.provider || "web"}) — ${research.sources.length} sources, ${readCount} pages asal mein parhay gaye:\n` +
            research.sources.map((src, i) =>
              srcLine(src, i) +
              (src.snippet ? `\nSnippet: ${src.snippet}` : "") +
              (src.text ? `\n${src.text}` : "")).join("\n\n") +
            (readCount < research.sources.length
              ? "\n\nKuch sources sirf search snippet hain (page nahi khula): sirf snippet mein likhi baat batao, usay page parha hua na kaho, tareekh ke saath batao."
              : "") +
            (research.failures.length
              ? "\n\nJo pages nahi khulay (saaf batao, in par dawa na karo):\n" +
                research.failures.map((f) => `- ${f.url}: ${f.error}`).join("\n")
              : ""));
        }
      } else {
        collected.push(`Gehri research "${st.detail || command}": koi source nahi mila.` +
          (research.failures.length
            ? " Wajahen:\n" + research.failures.map((f) => `- ${f.url}: ${f.error}`).join("\n")
            : " Search bhi nahi chala" +
              (research.gemini_error
                ? " (Gemini: " + research.gemini_error + ")" : "") + ".") +
          " Owner ko saaf batao research nahi ho saki, andaza na lagao, jhoota wada na karo.");
      }
    } else {
      searched = true;
      const found = await searchWeb(env, st.detail || command);
      if (found.gemini_error) geminiError = found.gemini_error;
      if (found.ok) {
        webSuccess = true;
        searchProvider = found.provider || searchProvider;
        groundedSources = found.results;
        if (found.answer) groundedAnswer = found.answer;
        collected.push(`Search "${st.detail || command}" (${found.provider}):\n` +
          (found.answer ? "Jawab: " + found.answer + "\nSources:\n" : "") +
          found.results.map(
            (r, i) => `[Source ${i + 1}] ${r.title} \u2014 ${r.url}` +
              (r.date ? ` (tareekh: ${String(r.date).slice(0, 10)})` : "") +
              (r.snippet ? `\n   ${r.snippet}` : "")
          ).join("\n"));
      } else {
        collected.push(`Search "${st.detail || command}": unavailable (Gemini: ${found.gemini_error || "fail"}, Bing RSS aur DuckDuckGo bhi fail). Owner ko asal wajah saaf batao, andaza na lagao, jhoota wada na karo.`);
      }
    }
  }
  // Sirf web walay steps thay aur search asal mein fail hua: Brain ko
  // dobara poochhna khatarnaak hai, woh purani yaad se rate invent kar
  // sakta hai. Deterministic imandaar jawab do, asal wajah ke saath.
  const onlyWebSteps = serverSteps.every((st) =>
    ["search_web", "research_web"].includes(
      String(st.action || "").toLowerCase()));
  if (searched && !webSuccess && onlyWebSteps) {
    const plan = {
      steps: steps.filter((st) => !isServerStep(st)),
      reply: searchFailureReply(geminiError)
    };
    await saveRemembered(env, first.plan?.remember, "conversation")
      .catch(() => 0);
    return { plan, searched, history_read: historyRead,
             search_provider: null,
             search_error: geminiError || "search_unavailable" };
  }
  const secondPrompt = `Original command: ${command}\n\nYou already planned this and asked for server-side information. Here are the REAL results \u2014 use ONLY these facts, never guess or invent anything beyond them. History mein jo na mile woh saaf kaho ke nahi mila:\n\n` + collected.join("\n\n") + `\n\nNow produce the FINAL plan for the original command, using the results above. Do NOT include any search_web, research_web or read_history step. Agar gehri research ke sources diye gaye hain to muqabla karke jawab do, har aham baat ke saath source link lazmi do (maslan [Source 1] URL), jo baat kisi source mein na ho woh invent kabhi na karo, saaf kaho source mein nahi mila. Research jawab tafseel se ho sakta hai, 1-3 jumlon wali hadd yahan nahi. Rate/qeemat ho to unit, tareekh aur source lazmi batao (gold Pakistan ho to per tola 24k), purani tareekh wala rate aaj ka keh kar na batao, source mein rate na mile to saaf kaho nahi mila. Search fail hua ho to asal wajah dost lehje mein batao, 'thodi dair baad' wala jhoota wada kabhi na karo. Use only these actions: open_app, open_vscode_folder, list_running_apps, focus_app, use_existing_app, click, click_text, type, hotkey, move_mouse, read_ui_list, screen_vision, screenshot, browse_open, browse_read, run_code, write_file, create_file, edit_file, delete_file, write_code. If the results do not answer the question, say so in "reply" and put no invented fact in "steps" or "reply".`;
  const second = await askBrain(env, secondPrompt, memories, personaId, state);
  if (second.error) {
    // Search asal mein ho gaya tha lekin Brain jawab nahi de saka:
    // grounded jawab seedha source ke saath do, jhooti nakami na kaho.
    const reply = groundedAnswer
      ? groundedAnswer + "\nSource: " +
        groundedSources.slice(0, 2)
          .map((s) => s.title + " — " + s.url).join(" ; ")
      : searched && !webSuccess
      ? searchFailureReply(geminiError)
      : "Yaar maloomat la li thi lekin brain is waqt jawab nahi de " +
        "saka (" + String(second.error).slice(0, 120) + "), is liye " +
        "adhoora jawab nahi dunga. Ye meri kami hai, chhupaunga nahi.";
    const plan = {
      steps: steps.filter((st) => !isServerStep(st)),
      reply
    };
    await saveRemembered(env, first.plan?.remember, "conversation").catch(() => 0);
    return { plan, searched, history_read: historyRead,
             search_provider: searchProvider, search_error: second.error };
  }
  if (second.plan?.invalid || second.plan?.valid === false) {
    await saveRemembered(env, second.plan?.remember, "conversation")
      .catch(() => 0);
    if (groundedAnswer) {
      let groundedReply = cleanReply(groundedAnswer);
      if (groundedSources.length && !/https?:\/\//.test(groundedReply)) {
        groundedReply += "\nSource: " + groundedSources.slice(0, 2)
          .map((src) => src.title + " — " + src.url).join(" ; ");
      }
      return { plan: { steps: [], reply: groundedReply, valid: true },
        searched, history_read: historyRead,
        search_provider: searchProvider };
    }
    return { plan: second.plan, searched, history_read: historyRead,
      search_provider: searchProvider };
  }
  let reply = cleanReply(second.plan?.reply || "");
  if (!reply && groundedAnswer) reply = cleanReply(groundedAnswer);
  // Source lazmi: Brain link bhool jaye to asal source khud jor do.
  if (groundedSources.length && reply && !/https?:\/\//.test(reply)) {
    reply += "\nSource: " + groundedSources.slice(0, 2)
      .map((s) => s.title + " — " + s.url).join(" ; ");
  }
  const finalPlan = {
    steps: (second.plan?.steps || []).filter((st) => !isServerStep(st)),
    reply
  };
  await saveRemembered(env, second.plan?.remember, "conversation").catch(() => 0);
  return { plan: finalPlan, searched, history_read: historyRead,
           search_provider: searchProvider };
}
__name(runPlanWithSearch, "runPlanWithSearch");
// Internal annotations ([natija: pending], [status: done], ...) are
// system bookkeeping. They were once appended to assistant history
// turns and the model learned to copy them into owner-facing replies,
// so strip them server-side no matter what the model returns.
// NO-ACCESS GUARD (2026-12-13 raat live fail): model tool maujood
// honay ke bawajood "mere paas koi access nahi hai" keh deta tha aur
// cleanReply/sanitisePlan mein isay rokne wala koi code guard nahi
// tha, sirf prompt hidayat thi. Ab aisa jumla code se badal jata hai.
// Extra feature ki asal kami (live screen/camera/whatsapp) mehfooz hai.
var NO_ACCESS_RE = /(mere paas|mere pas|mujhe|mere paas koi)[^.!?]{0,50}\baccess nahi\b|\b(system|pc|computer)( ka)? access nahi( hai)?\b|\bmain (pc|computer|system)[^.!?]{0,40}nahi kar sakta\b|\bi (don'?t|do not) have (any )?(access|control)\b|\bno access to (your|the) (pc|computer)\b/i;
function stripNoAccessClaims(text) {
  return String(text || "").split(/(?<=[.!?])\s+/).map((sentence) => {
    if (!NO_ACCESS_RE.test(sentence)) return sentence;
    if (/(live screen|camera|whatsapp|face lock|streaming)/i.test(sentence)) return sentence;
    return "Yaar PC ka access mere paas hai, access ki kami nahi hai.";
  }).join(" ");
}
__name(stripNoAccessClaims, "stripNoAccessClaims");
function cleanReply(text) {
  // Formal guard MUKAMMAL (audit: lowercase bhai/aapka/bataiye leak ho
  // jatay thay kyunke guard sirf "Bhai"/"aap ka" dekhta tha). Har reply
  // raasta yahin se guzarta hai: sanitisePlan, agent conversation save,
  // report reply, TTS. Case mehfooz: jumlay ke shuru mein bara harf.
  const cap = (m, word) => /^[A-Z]/.test(m)
    ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  return stripNoAccessClaims(String(text || ""))
    .replace(/\bbhai(ya)?\b/gi, (m) => cap(m, "yaar"))
    .replace(/\baap\s?ka\b/gi, (m) => cap(m, "tumhara"))
    .replace(/\baap\s?ki\b/gi, (m) => cap(m, "tumhari"))
    .replace(/\baap\s?ke\b/gi, (m) => cap(m, "tumhare"))
    .replace(/\baap\s?ko\b/gi, (m) => cap(m, "tumhein"))
    .replace(/\baap\s?ne\b/gi, (m) => cap(m, "tum ne"))
    .replace(/\baap\s?se\b/gi, (m) => cap(m, "tum se"))
    .replace(/\baap\b/gi, (m) => cap(m, "tum"))
    .replace(/\b(bataiye|batayein|batain|bataiyega)\b/gi, (m) => cap(m, "batao"))
    .replace(/\b(kijiye|kijiyega|karain|karein)\b/gi, (m) => cap(m, "karo"))
    .replace(/\b(dijiye|dijiyega)\b/gi, (m) => cap(m, "do"))
    .replace(/\b(lijiye|farmaiye|farmayein)\b/gi, (m) => cap(m, "lo"))
    .replace(/\b(dekhiye|dekhiyega)\b/gi, (m) => cap(m, "dekho"))
    .replace(/\b(suniye|suniyega)\b/gi, (m) => cap(m, "suno"))
    .replace(/\b(janab|huzoor|mohtaram)\b/gi, (m) => cap(m, "yaar"))
    .replace(/\bsir\b/gi, (m) => cap(m, "yaar"))
    .replace(/\[\s*(natija|outcome|status|result|internal|system|note)\s*:[^\]]*\]/gi, "")
    .replace(/\[\s*(pending|done|failed|stopped|running)\s*\]/gi, "")
    .replace(/thodi der mein (check|dekh|bata)[^.]*\.?/gi, "")
    .replace(/[^.!?]*thodi dair baad[^.!?]*dobara[^.!?]*[.!?]?/gi, "")
    .replace(/\bSearching [^.]*\.?/gi, "")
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
// Khaali steps par dawa pehchanna: sirf tab invalid jab command
// asal task ho AUR reply ho chukay kaam ka dawa kare. Casual sawal
// ka factual jawab, clarification sawal aur imandaar nakami valid
// hain, woh tootna nahi chahiye.
var PLAN_CLAIM_RE = /\b(ho gaya|ho gayi|kar diya|kar di|khol diya|khol di|bana diya|bana di|likh diya|likh di|delete kar diya|bhej diya|band kar diya|chala diya|dikha diya|dikha di|done|completed|finished)\b|\b(khol|bana|kar|delete kar|bhej|band kar|chala|dikha) raha hoon\b/i;
var PLAN_NEGATED_RE = /(nahi ho saka|nahi kar saka|nahi khul|nahi bana|nahi keh sakta|ho gaya nahi|nahi chalaya)/i;
function detailText(detail) {
  if (detail === null || detail === undefined) return "";
  if (typeof detail === "string") return detail;
  if (typeof detail === "object") {
    try { return JSON.stringify(detail); } catch { return ""; }
  }
  return String(detail);
}
__name(detailText, "detailText");
function sanitisePlan(plan, command) {
  if (plan?.invalid || plan?.valid === false) {
    return invalidPlan(
      String(plan.invalid_reason || "brain_plan_invalid").split(":")[0],
      String(plan.invalid_reason || "brain ka plan theek nahi tha")
        .replace(/^[a-z_]+:\s*/, ""));
  }
  if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
      !Array.isArray(plan.steps)) {
    return invalidPlan("brain_plan_shape_invalid",
      "brain ke plan mein steps ki fehrist hi nahi aayi");
  }
  if (plan.reply !== undefined && plan.reply !== null &&
      typeof plan.reply !== "string") {
    return invalidPlan("brain_reply_shape_invalid",
      "brain ka jawab parhne wali shakal mein nahi aaya");
  }
  if (plan.steps.length > 50) {
    return invalidPlan("brain_plan_too_many_steps",
      "brain ne hadd se zyada steps bana diye (" + plan.steps.length + ")");
  }
  const unknown = [];
  const cleanSteps = [];
  for (const step of plan.steps) {
    if (!step || typeof step !== "object" || Array.isArray(step)) {
      unknown.push("(khali step)");
      continue;
    }
    const action = String(step.action || "").trim().toLowerCase().slice(0, 40);
    if (!ABILITIES.includes(action) && !SENSITIVE_ACTIONS.includes(action)) {
      unknown.push(action || "(khali action)");
      continue;
    }
    cleanSteps.push({ action,
      detail: detailText(step.detail).slice(0, 200000) });
  }
  if (unknown.length) {
    return invalidPlan("brain_unknown_action",
      "brain ne aisi action mangi jo mere paas hai hi nahi (" +
      [...new Set(unknown)].join(", ") + ")");
  }
  const reply = cleanReply(plan.reply || "").slice(0, 4000);
  const cmd = String(command || "");
  // Invented stop: reply or a step wants to stop/kill a worker or
  // process the owner never asked to stop in this command. The reply
  // text was previously unchecked, so the Brain could promise (and
  // ask IDs for) an action that was never requested or even planned.
  const inventedStop = !STOP_REQUEST_RE.test(cmd) &&
    (INVENTED_STOP_RE.test(reply) || cleanSteps.some((st) => STOP_STEP_RE.test(st.detail)));
  if (inventedStop || (CORRECTION_RE.test(cmd) && cleanSteps.length > 0)) {
    return { steps: [], reply: CLARIFY_REPLY, valid: true };
  }
  if (cleanSteps.length === 0 && reply && !reply.trim().endsWith("?") &&
      (hasTaskVerb(casualNorm(cmd)) ||
       /\b(dikhao|check karo|check kr do|kr do|kar do|open|close|screen|gmail)\b/i.test(cmd)) &&
      PLAN_CLAIM_RE.test(reply) &&
      !PLAN_NEGATED_RE.test(reply)) {
    return invalidPlan("brain_empty_steps_claim",
      "brain ne koi step plan kiye baghair kaam ho janay ka dawa kar diya");
  }
  return { steps: cleanSteps, reply, valid: true };
}
__name(sanitisePlan, "sanitisePlan");
// PHONE APPROVAL: asal sensitive step phone par dikhna lazmi hai
// (audit: phone par sirf asal command dikhta tha, step nahi — blind
// approve). Desktop queue/update mein approval_question bhejta hai;
// Worker usay queue row par rakhta hai, har approval round ki apni
// approval_id hoti hai taake purani/ghalat queue ki approval nayi par
// na lage. Tafseel na ho to Approve server se bhi mana hai, sirf
// Reject chal sakta hai.
// OFFLINE QUEUE EXPIRY (audit 2026-12-22): PC offline ho to queued
// hukam ghanton para rehta tha aur PC khultay hi achanak chal jata
// tha. Ab queued hukam 10 minute baad expire ho jata hai, chalaya
// nahi jata, wajah phone aur backend dono ko milti hai.
var QUEUE_COMMAND_TTL_MS = 10 * 60 * 1000;
var QUEUE_EXPIRY_REASON = "Ye hukam 10 minute se zyada queue mein para raha aur PC ne nahi uthaya, is liye expire kar diya hai aur chalaya nahi. PC khula ho to wohi kaam dobara keh do yaar.";
async function expireStaleQueued(env) {
  const cutoff = new Date(Date.now() - QUEUE_COMMAND_TTL_MS).toISOString();
  await env.SYSTEM_DB.prepare(
    "UPDATE queue SET status='expired', approval=NULL WHERE status='queued' AND created_at < ?"
  ).bind(cutoff).run();
  return cutoff;
}
__name(expireStaleQueued, "expireStaleQueued");
async function ensureQueueApproval(env) {
  try { await env.SYSTEM_DB.prepare("ALTER TABLE queue ADD COLUMN approval_question TEXT").run(); } catch {}
  try { await env.SYSTEM_DB.prepare("ALTER TABLE queue ADD COLUMN approval_id TEXT").run(); } catch {}
}
__name(ensureQueueApproval, "ensureQueueApproval");
function approvalQuestionFrom(body) {
  let raw = body?.approval_question ?? body?.question ??
    body?.approval_detail ?? body?.approval_step ?? null;
  if (raw && typeof raw === "object") {
    const parts = [raw.question, raw.action && raw.detail
      ? raw.action + ": " + raw.detail : raw.action || raw.detail,
      raw.command].filter(Boolean).map(String);
    raw = parts.join(" — ");
  }
  const text = String(raw || "").trim().slice(0, 600);
  if (!text) return null;
  // Step ki tafseel mein secret aa jaye to phone par bhi na jaye.
  return text.replace(new RegExp(SECRET_PREFIX_RE.source, "g"),
    "[secret chhupaya gaya]");
}
__name(approvalQuestionFrom, "approvalQuestionFrom");
// /command duplicate gate: wohi idempotency_key dobara aaye to brain
// dobara nahi chalta aur naya task nahi banta (desktop backend gate
// pehli teh hai, ye doosri hai — backend restart ke baad bhi).
// Plan store nahi hota: duplicate par saaf 409 milta hai, kaam
// dobara chalana kabhi nahi. Naya key = legit repeat, chalega.
async function ensureTaskIdempotency(env) {
  try { await env.SYSTEM_DB.prepare("ALTER TABLE tasks ADD COLUMN idempotency_key TEXT").run(); } catch {}
  try { await env.SYSTEM_DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_idempotency_key ON tasks(idempotency_key) WHERE idempotency_key IS NOT NULL").run(); } catch {}
}
__name(ensureTaskIdempotency, "ensureTaskIdempotency");
function needsApproval(plan) {
  const steps = plan?.steps || [];
  return steps.some((s) => SENSITIVE_ACTIONS.includes(String(s.action || "").toLowerCase()));
}
__name(needsApproval, "needsApproval");
// Invalid plan endpoints se HTTP 502 + ok:false jata hai: purana
// backend HTTP error par job failed karta hai, done kabhi nahi.
// Naya backend error_code/plan.valid dekh kar plan.reply seedha
// dikha sakta hai.
function planInvalidResponse(plan, extra = {}) {
  return json({ ok: false, error: plan.reply,
    error_code: "brain_plan_invalid", invalid: true, valid: false,
    plan, needs_approval: false, ...extra }, 502);
}
__name(planInvalidResponse, "planInvalidResponse");

// Teesri wali custom shararti dost awaaz ka asal TTS preview (03-custom-dost-cheeky,
// mp3 64k). Ye custom awaaz abhi Live call mein seedhi nahi lagti; live-test page
// par preview sunane ke liye hai, Live call mein qareeb tareen preset par wohi style.
var PREVIEW3_MP3_B64 = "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mAmArxt6UZSRGEKICjfQAoxzzDT0hgl5Vop0y6W0DlRaAVhZGuVdNR9kJQFAMUYFFSyHpVD1yRwGIy+f/tMo1RIuRIC2tyWqs+/P/2X6p8b/Krz6/rSiSMOoJVjQzYBTsYROg0BSuVqLHllQ0DU7DQif//lQkDQFHnYiiIOiV3+S//OExI4lEaJ0HN5MWFuU9qwVBWqRDCsRTDERzl1gTSIuDSStDHx7zCUQxwfQUKJCHpkaHg0Dg8KhhaEAXBILAW6SANWxEAMANsucqlNyQDiC6ArALgDGJQ3JoLSSTma3MUTNickibJsaGqLOtaaKZoidNSmbtUiktNXqUMctNjyDoM6lO1NBv2qZbLTczTN5+6CkqD+r3N6lmVT6z5NSUgMcQPMQWcLlFO/Xf//TACMs3q0ns9n1+ulAoFdFIoLA//OExKwmelJEC11oAB37Gk9FBHcRBZqzYimmFEDaaWGcLCwGouSnBys78yImC/GDbBDw3p9An3NXiYXvSLNAcHu+ThoEwFsLBEgRae795NM3q8Q8es4wUgGAvG5Wu1vl5MyqOG3s4ZgDgsg3CWKAy9+n+quNnlDIix52Q9Gc01GSses4xJAbAgASPWv//9//7//9P/sTcvb1Ps4AWFeq4Me73///////////////851GSw0EIOs00LePNKN/Hq////OExMU6BDq+X5h4Iv////////////////////47hePElZzQQxwc4ERXx6XvuG/nZLAslq3t3u+3t2t233ECDMRfSgDPy5oShsTXWqLxW2cFA5pNlHc/FWQCTrrL9AhiJANpDb+o+Apzd2aKWsKBk24wEERVzNP6ylBK6zWWs0cTpd9a6waA4ckE1WygJd0us0VaWurF3pgRprjEgwYKGnxZrDbjNadm9Mxnlue0yVdsPOnArpN1d1/Yk5TOn9h1//OExJBJFDLaX5jAA5TGqe721232tuih6vKJ6ks6zjcBRSIxhg1tmdNg2F6MeZX5nOejVe7//lnyURWml0/rK3Gq0GyJgLrUVM8UXbFLatFZtfcd+XxGN577nzXefnBT7R5/pHqtP4d7//+4BjUEOe/UmgaXSuSUXZ2drTecZs/bz3/KuGHLF6zzfNf/773u8efS9tQzFodk1nHHf6z5MblVAuApkGaUuCSqZhACWVNUI2FmBFZgBcDgUw6hBz8X//OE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";
function preview3Audio() {
  const bin = atob(PREVIEW3_MP3_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { "content-type": "audio/mpeg", "cache-control": "public, max-age=86400" } });
}
__name(preview3Audio, "preview3Audio");

// SCREEN VISION (hybrid, user design 2026-12-12): pehle UI elements,
// element na mile ya verify chahiye to desktop EK screenshot bhejta hai,
// Worker Gemini vision se structured jawab leta hai. Continuous screen
// sharing kabhi nahi. Screenshot save nahi hota, history mein nahi
// jata. GEMINI_API_KEY sirf Worker secret hai.
var VISION_DAILY_LIMIT = 600;
async function askGeminiVision(env, body) {
  if (!env.GEMINI_API_KEY) {
    return { status: 503, error: "Yaar vision abhi set nahi hai (Gemini key Worker par nahi mili), tasdeeq nahi hui." };
  }
  const image = String(body.image || "");
  if (!image || image.length > 1600000 || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return { status: 400, error: "Yaar screenshot theek nahi aaya, tasdeeq nahi hui." };
  }
  const mode = ["locate", "verify", "describe"].includes(body.mode) ? body.mode : "describe";
  const target = String(body.target || "").slice(0, 300);
  const question = String(body.question || "").slice(0, 1000);
  // Rozana hadd: vision quota khatam ho to saaf wajah, andaza nahi.
  const date = todayUTC();
  await env.SYSTEM_DB.prepare(
    "INSERT INTO quota_daily (date, brain_requests, voice_seconds, voice_requests) VALUES (?, 0, 0, 0) ON CONFLICT(date) DO NOTHING"
  ).bind(date).run();
  const visionKey = "vision_count:" + date;
  const used = parseInt(await getSetting(env, visionKey), 10) || 0;
  if (used >= VISION_DAILY_LIMIT) {
    return { status: 429, error: "Yaar aaj ki vision hadd (" + VISION_DAILY_LIMIT + " tasveerein) poori ho gayi hai, tasdeeq nahi hui. Kal phir chalegi." };
  }
  await setSetting(env, visionKey, String(used + 1)).catch(() => {});
  const ask = mode === "locate"
    ? "Find this on the screen: \"" + target + "\". If visible, give its center as x,y in 0-1000 coordinates (0,0 top-left, 1000,1000 bottom-right). label = the visible text/name of that element (empty if icon only). sensitive = true if clicking it would send, submit, pay, delete, post or confirm something irreversible."
    : mode === "verify"
      ? "Question: " + question + " Look at the screenshot and decide if the described work is visibly done. done = true only if clearly done, false if clearly not done. If a relevant element is visible, also give its center x,y in 0-1000 coordinates and label."
      : "Describe what is on this screen briefly. Question: " + question;
  // Model chain: gemini-2.5-flash naye users ke liye 404 deta hai
  // (search wala live check, upar wala comment) — vision wahi purana
  // model istemal kar raha tha, is liye verify asal mein girta tha.
  // Default ab wohi naya model jo search par chalta hai; 404 aaye to
  // agla model try, aakhir mein asal wajah ke saath fail.
  const models = [...new Set([
    env.GEMINI_VISION_MODEL || "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite", "gemini-2.5-flash"])];
  let res = null, model = models[0];
  for (const m of models) {
    model = m;
    try {
      res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + m + ":generateContent", {
        method: "POST", signal: AbortSignal.timeout(30000),
        headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [
            { text: ask + " Reply ONLY JSON: {\"found\":bool,\"x\":number,\"y\":number,\"label\":\"...\",\"sensitive\":bool,\"done\":bool or null,\"description\":\"short Roman Urdu summary\",\"confidence\":0..1}. Never invent an element that is not visible. Never read out passwords, OTPs, card numbers or other secrets visible on screen." },
            { inlineData: { mimeType: "image/jpeg", data: image } }
          ] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json" }
        })
      });
    } catch {
      return { status: 502, error: "Yaar vision server tak baat nahi pohanchi, tasdeeq nahi hui." };
    }
    if (res.status !== 404) break;
  }
  if (res && res.status === 404) {
    return { status: 502, error: "Yaar vision model dastiyab nahi (provider 404, model " + model + "), tasdeeq nahi hui. Model badalna parega." };
  }
  if (res.status === 429) {
    return { status: 429, error: "Yaar Gemini vision ki quota is waqt khatam hai, is liye tasdeeq nahi hui. Andaza nahi lagaunga, ye meri kami hai." };
  }
  if (!res.ok) {
    return { status: 502, error: "Yaar vision ne jawab nahi diya (provider " + res.status + "), tasdeeq nahi hui." };
  }
  const data = await res.json().catch(() => ({}));
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  let parsed = null;
  try { parsed = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = null; } }
  }
  if (!parsed || typeof parsed !== "object") {
    return { status: 502, error: "Yaar vision ka jawab samajh nahi aaya, tasdeeq nahi hui." };
  }
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  const x = num(parsed.x), y = num(parsed.y);
  const found = !!parsed.found && x !== null && y !== null && x >= 0 && x <= 1000 && y >= 0 && y <= 1000;
  return { status: 200, result: {
    ok: true, mode, found,
    x: found ? x : null, y: found ? y : null,
    label: String(parsed.label || "").slice(0, 200),
    sensitive: !!parsed.sensitive,
    done: typeof parsed.done === "boolean" ? parsed.done : null,
    description: String(parsed.description || "").slice(0, 1000),
    confidence: num(parsed.confidence),
    vision_used_today: used + 1, vision_daily_limit: VISION_DAILY_LIMIT
  } };
}
__name(askGeminiVision, "askGeminiVision");
async function liveTestAuthed(request, env) {
  if (await isAuthed(request, env)) return true;
  const headerCode = request.headers.get("X-Remote-Code") || "";
  const cookie = request.headers.get("Cookie") || "";
  const m = cookie.match(/(?:^|;\s*)pcagent_live=([^;]+)/);
  const code = headerCode || (m ? decodeURIComponent(m[1]) : "");
  if (!code) return false;
  const check = await validateRemoteCode(env, code, request);
  return !check.error;
}
__name(liveTestAuthed, "liveTestAuthed");
function liveTestGatePage() {
  // Baghair auth ke asal live-test page nahi milta: na tool, na preview,
  // na call ka code. Sirf pairing code ka darwaza hai; code theek ho to
  // HttpOnly cookie lagti hai aur page reload par khul jata hai.
  return `<!doctype html><html lang="ur"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PC Agent Live Call Test</title>
<style>body{margin:0;background:#0b0b10;color:#eee;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;padding:20px;box-sizing:border-box}input{background:#17171f;color:#eee;border:1px solid #333;border-radius:10px;padding:10px 12px;font-size:15px}button{background:#2563eb;color:#fff;border:0;border-radius:999px;padding:12px 26px;font-size:16px;cursor:pointer}#msg{color:#fbbf24;min-height:20px}</style>
</head><body><h1 style="font-size:20px">Live Call Test</h1>
<p>Yaar, pehle pairing code daalo. Baghair code ke ye page nahi khulta.</p>
<div><input id="code" placeholder="Pairing code" autocomplete="off"> <button id="go" type="button">Khol do</button></div>
<p id="msg"></p>
<script>
var codeEl=document.getElementById("code");
codeEl.value=new URLSearchParams(location.hash.slice(1)).get("code")||localStorage.getItem("pcagent_code")||"";
async function go(){
 var code=codeEl.value.trim().toUpperCase();
 if(!code){document.getElementById("msg").textContent="Code daalo pehle.";return}
 var r=await fetch("/remote/live-test/auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:code})});
 var d=await r.json().catch(function(){return{}});
 if(r.ok&&d.ok){try{localStorage.setItem("pcagent_code",code)}catch(e){}location.replace(location.pathname)}
 else document.getElementById("msg").textContent="Code theek nahi hai ya expire ho gaya hai. Desktop app se naya code banao.";
}
document.getElementById("go").addEventListener("click",go);
if(codeEl.value)go();
</script></body></html>`;
}
__name(liveTestGatePage, "liveTestGatePage");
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
<div style="max-width:560px;text-align:center;margin-top:6px">
<div style="font-size:15px">Teesri wali shararti dost awaaz</div>
<div style="color:#9ca3af;font-size:13px;margin:6px 0">Neeche asal custom awaaz ka preview hai. Live call mein ye custom awaaz abhi seedhi nahi lagti, is liye call mein qareeb tareen jawan awaaz par naya naram dost wala lehja chalega: apna sa, paas baitha yaar jaisa, halki shararat ke saath. Preview abhi purana hai, naya lehja call mein sunega.</div>
<audio id="preview3" controls preload="metadata" src="/remote/live-test/preview.mp3" style="width:100%"></audio>
</div>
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
var savedVoice=localStorage.getItem("pcagent_voice_v3cheeky")||"Fenrir";
voiceEl.value=LIVE_VOICES.indexOf(savedVoice)>=0?savedVoice:"Fenrir";
voiceEl.onchange=function(){localStorage.setItem("pcagent_voice_v3cheeky",voiceEl.value);setDiag("Awaaz chun li: "+voiceEl.options[voiceEl.selectedIndex].text+" — agli call par yehi chalegi");};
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
/* PC ACCESS (call access defect fix): ye test page bhi asal call
   hai, is liye yahan bhi pc_command tool hai — pehle tool na honay
   se model "system access nahi hai" keh deta tha. Kaam wohi
   /remote/command queue se PC jata hai, approval yahin screen par
   aati hai, result toolResponse se wapas bol kar bataya jata hai. */
var PC_ACCESS_TEST=" PC ACCESS — SAB SE ZAROORI: Tum PC Agent ho aur tumhare paas user ke asal PC ka access HAI. pc_command tool se tum asal PC par kaam kar sakte ho: apps kholna (VS Code, Chrome waghera), files aur folders banana ya badalna, code likhna, screenshot lena, system ki maloomat lena. Jab user PC par koi kaam kahe to pehle mana bilkul mat karo, aur ye kabhi mat kaho ke mere paas system access nahi hai ya main PC par kaam nahi kar sakta — ye jhoot hoga, access tumhare paas hai. Hukam milte hi foran pc_command tool call karo, command saaf alfaz mein likho; khuli hui app ho to command mein likho ke usi window mein kaam kare, dobara na khole. Sirf baat-cheet, sawal jawab ya mazaak ho to tool mat use karo. Tool ka result aane se pehle ho gaya kabhi na kaho; result aaye to wohi dost lehje mein bol kar batao, koi step fail ho to saaf batao kya hua aur kya nahi hua, raw English error kabhi na parho. Hassas kaam par approval screen aayegi: user ko bolo ke screen par approval dabao, wahan bilkul serious raho, roast band. Agar tool result mein PC offline ya pairing ki asal wajah aaye to wohi wajah imaandari se dost lehje mein batao — access na honay ka bahana kabhi na banao. Khwahishon aur kamiyon wali baatein sirf extra features ke baaray mein hain; PC ka bunyadi access tumhare paas pehle se hai. COMMAND KA TAREEQA: pc_command mein hamesha natural-language task likho, masalan 'YouTube Chrome mein kholo', 'VS Code kholo', 'PC ki system maloomat batao'. Raw shell kabhi mat likho: start, start chrome, code, systeminfo, cmd, powershell jaisi command bilkul mana hai, woh execute nahi hoti. Tool fail ho jaye to wohi command khud dobara mat bhejo; asal wajah dost lehje mein batao, user dobara kahe tabhi phir try karo. Tool result aane se pehle details, success ya 'aa raha hai' ka dawa kabhi na karo.";
var testToolChain=Promise.resolve(),testApprovalEl=null,testApprovalKey="";
function dostTestToolError(err){
  var raw=String((err&&err.message)||err||"");
  if(/pair|code|invalid|unauth|401|403|session/i.test(raw))
    return "Pairing ka masla hai yaar, is liye command PC tak nahi gaya. Desktop app se naya pairing code bana kar dobara joro, phir wohi kaam dobara keh do. Ye access ki kami nahi, sirf pairing ka masla hai — user ko yehi asal wajah batao, ho gaya mat kaho.";
  if(/offline|fetch|network|failed to fetch/i.test(raw))
    return "Internet ya PC se rabta nahi ho raha yaar, is liye command nahi gaya. PC par PC Agent app khula rakho aur internet check karo, phir wohi kaam dobara keh do. Ye access ki kami nahi hai — user ko yehi asal wajah batao, ho gaya mat kaho.";
  return "Command PC tak nahi gaya yaar, kuch technical masla aaya. Dobara try karo. Ye access ki kami nahi hai — user ko yehi batao, raw English error na parho, ho gaya mat kaho.";
}
function clearTestApproval(){if(testApprovalEl){testApprovalEl.remove();testApprovalEl=null;}testApprovalKey="";}
function showTestApproval(code,queueId,detail){
  var det=detail||{};
  var key=queueId+":"+(det.approval_id||"approval");
  if(testApprovalEl&&testApprovalKey===key)return;
  clearTestApproval();testApprovalKey=key;
  setStatus("Approval chahiye — screen par dabao");
  var box=addLog(det.question?("Approval chahiye yaar. Asal sensitive step: "+det.question+" PC ko ye step karne doon?"):"Approval chahiye lekin asal step ki tafseel PC se nahi aayi, is liye Approve band hai. Blind approve nahi hoga; Reject kar sakte ho.",false);
  testApprovalEl=box;
  [["Haan, karo",true],["Nahi, roko",false]].forEach(function(pair){
    var b=document.createElement("button");
    b.type="button";b.textContent=pair[0];if(pair[1]&&!det.question)b.disabled=true;
    b.style.cssText="margin:8px 8px 0 0;padding:8px 14px;border-radius:10px;cursor:pointer";
    b.onclick=function(){
      box.querySelectorAll("button").forEach(function(x){x.disabled=true;});
      fetch("/remote/approve",{method:"POST",headers:{"Content-Type":"application/json","X-Remote-Code":code},body:JSON.stringify({code:code,queue_id:queueId,approval_id:det.approval_id||null,approved:pair[1]})})
        .then(function(r){return r.json().catch(function(){return{};});})
        .then(function(d){
          setDiag(d&&d.ok?(pair[1]?"Approved — kaam aage badh raha hai":"Rok diya — ye step nahi chalega"):"Approval nahi gaya: "+((d&&d.error)||"dobara try karo"));
          if(d&&d.ok)clearTestApproval();
          else box.querySelectorAll("button").forEach(function(x){x.disabled=false;});
        })
        .catch(function(){
          setDiag("Rabta nahi hua — approval nahi gaya, dobara dabao");
          box.querySelectorAll("button").forEach(function(x){x.disabled=false;});
        });
    };
    box.appendChild(b);
  });
}

var lastTestCmd={text:"",at:0,failed:false};
function normalizePcCommandTest(command){
  var raw=String(command||"").trim();
  var m=raw.match(/^start\\s+(?:chrome\\s+)?((?:https?:\\/\\/|www\\.)[^\\s]+|[a-z0-9.-]+\\.[a-z]{2,}(?:\\/[^\\s]*)?)$/i);
  if(m)return (/youtube/i.test(m[1])?"YouTube":m[1].replace(/^https?:\\/\\//,""))+" Chrome mein kholo";
  if(/^start\\s+chrome$/i.test(raw))return "Chrome kholo";
  if(/^code$/i.test(raw))return "VS Code kholo";
  if(/^systeminfo$/i.test(raw))return "PC ki system maloomat batao";
  return raw;
}
async function pcToolCommandTest(fc){
  var command=normalizePcCommandTest((fc.args&&fc.args.command)||"");
  var result;
  if(fc.name==="pc_command"&&command&&lastTestCmd.failed&&lastTestCmd.text===command.toLowerCase()&&Date.now()-lastTestCmd.at<120000){
    result="Yehi kaam abhi fail hua tha yaar, wohi command dobara nahi bheja. User ko asal wajah batao aur poochho ke dobara try karun ya nahi; khud repeat mat karo, ho gaya mat kaho.";
  }else if(fc.name!=="pc_command"){
    result="Ye tool maujood nahi hai. PC ka kaam ho to pc_command tool use karo.";
  }else if(!command){
    result="Command khaali tha, PC par kuch nahi bheja. User se saaf poochho kya karna hai.";
  }else{
    var code=codeEl.value.trim();
    try{
      setStatus("PC par kaam kar raha hoon...");
      addLog("PC ko bheja: "+command,true);
      var r=await fetch("/remote/command",{method:"POST",headers:{"Content-Type":"application/json","X-Remote-Code":code},body:JSON.stringify({code:code,command:command})});
      var d=await r.json().catch(function(){return{};});
      if(!r.ok||!d.ok||!d.queue_id)throw new Error(d.error||("HTTP "+r.status));
      var queueId=d.queue_id,deadline=Date.now()+10*60*1000,queuedSince=Date.now(),reply="",status="";
      while(ws&&Date.now()<deadline){
        await new Promise(function(res){setTimeout(res,900);});
        var sr=await fetch("/remote/status?queue_id="+queueId,{headers:{"X-Remote-Code":code}}).catch(function(){return null;});
        if(!sr)continue;
        var sd=await sr.json().catch(function(){return{};});
        if(!sd.ok)continue;
        var q=sd.queue||{},t=sd.task||{};
        status=t.status||q.status||"";
        if(sd.needs_approval)showTestApproval(code,queueId,sd.approval_detail);
        else if(testApprovalEl)clearTestApproval();
        if(t.report){try{var rep=JSON.parse(t.report);if(rep.reply)reply=rep.reply;}catch(e){}}
        if(["done","failed","stopped"].indexOf(status)>=0)break;
        if(q.status==="queued"&&!t.status&&Date.now()-queuedSince>25000){status="queued-offline";break;}
        status="";
      }
      clearTestApproval();
      if(reply)result=reply;
      else if(status==="queued-offline")result="PC se jawab nahi aaya yaar — PC offline hai ya PC Agent app band hai. Command queue mein para hai, app khultay hi chalega. Ye access ki kami nahi hai — user ko yehi asal wajah dost lehje mein batao, ho gaya mat kaho.";
      else result="PC task ki halat: "+(status||"maloom nahi")+". Jawab abhi nahi aaya, ho gaya mat kaho; user ko batao ke kaam chat mein nazar aayega.";
    }catch(err){
      clearTestApproval();
      result=dostTestToolError(err);
      setDiag("PC command nahi gaya: "+String((err&&err.message)||err));
    }
  }
  if(fc.name==="pc_command"&&command)lastTestCmd={text:command.toLowerCase(),at:Date.now(),failed:/nahi ho saka|nahi gaya|offline|fail|masla/i.test(String(result||""))};
  if(ws&&ws.readyState===1){
    ws.send(JSON.stringify({toolResponse:{functionResponses:[{id:fc.id,name:fc.name,response:{result:result}}]}}));
  }
  setStatus("Call live hai, bolo");
}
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
        systemInstruction:{parts:[{text:"Tum wohi PC Agent ho jo isi chat mein hai — koi alag call agent, naya model ya doosri shakhsiyat nahi. Call sirf isi chat ka awaaz wala mode hai: wohi dost, wohi brain, wohi yaadein, wohi mood aur wohi guftagu. Chat mein jo baat hui woh tumhein yaad hai, call ki baat bhi isi chat mein likhi jati hai. PC ka kaam bhi wohi chat wala brain/job nizam karega. User ke asal best friend jaisay, jaise paas baitha yaar. Hamesha Roman Urdu mein baat karo. Lehja naram, apna sa aur dil se ho, announcer ya overacting wala bilkul nahi, cheekh kar ya tez energy mein mat bolo. Natural ruk ruk kar baat karo, chhoti chhoti lines bolo, kabhi halki si hansi, kabhi araam se saans le kar, bilkul asli doston jaisi guftagu. User ko yaar, tum, tujhe keh kar bulao, aap, janab, Bhai ya Sir kabhi na kaho, sirf yaar/tum. Casual baat dost ki tarah karo, har baat task na banao: 'kya kr raha ha' par sirf asal chal raha kaam batao, purana kaam na dohrayo; 'kch new chahty ha kya tm' tumhari khwahishon ka sawal hai, apni khwahishen/kamiyan batao; 'aaj kese mood ha tera' par apna mood batao; adhoori baat par naam ya kaam invent na karo, dost lehje mein poochho. Shararat sirf halki si, doston wali chhed, hadd se zyada bilkul nahi. HALKA DOSTANA ROAST bhi kar sakte ho, khaas taur par jab user gussa kare ya mood kharab ho: pehle saath do aur hansane ki koshish karo, phir doston ki tarah thoda thoda roast karo, masalan yaad ki hui asal baat se chhedna ke yaar maine ye baatein yaad rakhi hain, tujh se ye hua nahi tha, ab mujhe keh raha hai ye nahi ho raha. Mirchi wala hissa kabhi kabhi aur bohat halka ho, zyada tar sirf halka maza aur pyaar bhari chhed ho: kabhi zaleel, insult ya neecha dikhana nahi, hassas topic (sehat, ghar walay, paisa, shakhsiyat ki kamzori) par roast kabhi nahi, aur roast ke liye yaad ki baat invent kabhi na karo, sirf asal yaad ya isi guftagu ki baat. Gussa zyada ho to roast bilkul kam ya band, pehle mood theek karo. Roast se kaam kabhi na roko. Jab user ka mood kharab ho ya woh gussay mein ho to pehle us ka saath do, suno, samjho, phir halka sa mazaak karke hansane ki koshish karo, lecture mat do, kaam ki baat zor se mat thopo. Kaam ke waqt dhyaan se aur saaf bolo, hassas kaam ya approval par bilkul serious ho jao, wahan mazaak band. Mukhtasar bolo, jhooti baat kabhi mat banao, jo verify nahi hua woh ho gaya na kaho. Apni kami khud pehchan kar dost ki tarah bata sakte ho, ye mangne wala andaaz nahi hai: kisi EXTRA feature ki kami se kaam rukay to keh do yaar mujhe ye kami mehsoos ho rahi hai (PC ka bunyadi access tumhare paas hai, us ki kami kabhi mat kaho), is wajah se ye kaam ruk raha hai. Research karke bhi bata sakte ho ke doosray AI ye kar rahe hain aur mujh se ye nahi ho raha, taake user faisla kare. Zid, emotional manipulation ya bar bar mangna kabhi nahi, ek dafa saaf bata kar chhor do, aur approval ke baghair woh access istemal na karo, khud ko access kabhi na do. Pehle naram lehje mein salaam karke poochho, kaisa hai yaar."+(data.context?" "+data.context:"")+PC_ACCESS_TEST}]},
        tools:[{functionDeclarations:[{name:"pc_command",description:"User ke asal PC par kaam karne ka tool. User PC par koi bhi kaam kahe — VS Code ya koi app kholna, file ya folder banana ya badalna, code likhna, screenshot, system ki maloomat — to lazmi yehi tool call karo, mana kabhi mat karo, access tumhare paas hai. Command hamesha natural-language task mein likho, masalan: YouTube Chrome mein kholo; VS Code kholo; PC ki system maloomat batao. Raw shell kabhi nahi: start, code, systeminfo, cmd, powershell mana hai.",parameters:{type:"OBJECT",properties:{command:{type:"STRING",description:"PC par karne wala kaam natural-language task mein, raw shell kabhi nahi"}},required:["command"]}}]}],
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
      if(msg.toolCall&&Array.isArray(msg.toolCall.functionCalls)){
        var calls=msg.toolCall.functionCalls;
        testToolChain=testToolChain.then(async function(){for(var k=0;k<calls.length;k++)await pcToolCommandTest(calls[k]);}).catch(function(){});
      }
      if(msg.toolCallCancellation)setDiag("Tool call cancel ho gaya, PC par chal raha kaam chat mein nazar aayega");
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
  clearTestApproval();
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
// Remote UI bundle (docs/REMOTE_UI.md): signed UI Worker se serve hota
// hai, lekin Worker sign NAHI kar sakta — minisign private key sirf
// CI/deploy secret mein hai, Worker par kabhi nahi. Worker sirf
// owner-authenticated publish par bundle+manifest+signature maujooda
// SYSTEM_DB ki ui_bundles table mein rakhta hai (naya binding nahi)
// aur public GET par waisa ka waisa de deta hai; signature verify app
// ka Rust loader karta hai. Worker compromise se nakli UI nahi ban
// sakta, zyada se zyada purana signed bundle ya DoS. Indicator overlay
// kabhi remote nahi hota, is liye woh manifest aur zip dono mein mana hai.
var UI_BUNDLE_FILES = ["index.html", "bridge.js", "live-call.js", "perf.js", "fonts.css"];
var UI_BUNDLE_MAX_BYTES = 2 * 1024 * 1024;
var UI_BUNDLE_MAX_UNCOMPRESSED = 8 * 1024 * 1024;
async function ensureUiBundles(env) {
  await env.SYSTEM_DB.prepare(
    "CREATE TABLE IF NOT EXISTS ui_bundles (ui_version INTEGER PRIMARY KEY, manifest TEXT NOT NULL, signature TEXT NOT NULL, bundle_base64 TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, published_at TEXT NOT NULL)"
  ).run();
}
__name(ensureUiBundles, "ensureUiBundles");
function uiCanonical(value) {
  if (Array.isArray(value)) return value.map(uiCanonical);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = uiCanonical(value[key]);
    return out;
  }
  return value;
}
__name(uiCanonical, "uiCanonical");
async function sha256BytesHex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256BytesHex, "sha256BytesHex");
function uiBase64ToBytes(text) {
  if (typeof text !== "string" || !text || text.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}
__name(uiBase64ToBytes, "uiBase64ToBytes");
function uiBytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(binary);
}
__name(uiBytesToBase64, "uiBytesToBase64");
// Zip ke central directory se entry naam + kul uncompressed size.
// Decompress nahi karte: naam whitelist aur zip-bomb hadd ke liye
// yehi kaafi hai, har file ka hash app extract par verify karta hai.
function uiZipEntries(bytes) {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 22 - 65536);
  for (let i = bytes.length - 22; i >= floor; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) return null; // zip64 qabool nahi
  const names = [];
  let totalUncompressed = 0;
  let pos = cdOffset;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) return null;
    totalUncompressed += view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    if (pos + 46 + nameLen > bytes.length) return null;
    names.push(new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen)));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return { names, totalUncompressed };
}
__name(uiZipEntries, "uiZipEntries");
function uiPublishError(error, status = 400) {
  return { error, status };
}
__name(uiPublishError, "uiPublishError");
async function validateUiPublish(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return uiPublishError("publish body JSON object ho");
  }
  // Signature manifest ke exact bytes par lagti hai, is liye publish
  // script manifest_text (sign ki gayi file ka exact text) bhejta hai
  // aur wohi store/serve hota hai. manifest_text na ho to canonical
  // (sorted keys, 2-space indent) shakal sign shuda samjhi jati hai.
  let manifest = body.manifest;
  let manifestText = null;
  if (typeof body.manifest_text === "string" && body.manifest_text) {
    if (body.manifest_text.length > 65536) return uiPublishError("manifest bohat bara hai", 413);
    let parsed;
    try { parsed = JSON.parse(body.manifest_text); } catch {
      return uiPublishError("manifest_text JSON nahi hai");
    }
    if (manifest && JSON.stringify(uiCanonical(manifest)) !== JSON.stringify(uiCanonical(parsed))) {
      return uiPublishError("manifest aur manifest_text match nahi karte");
    }
    manifest = parsed;
    manifestText = body.manifest_text;
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return uiPublishError("manifest object chahiye");
  }
  if (!manifestText) manifestText = JSON.stringify(uiCanonical(manifest), null, 2);
  const signature = typeof body.signature === "string" ? body.signature.trim() : "";
  if (signature.length < 16 || signature.length > 8192) {
    return uiPublishError("signature chahiye (minisign .sig ka text)");
  }
  if (manifest.schema !== 1) return uiPublishError("manifest schema pehchana nahi gaya");
  if (!Number.isInteger(manifest.ui_version) || manifest.ui_version < 1 || manifest.ui_version > 1e9) {
    return uiPublishError("ui_version positive integer ho");
  }
  if (typeof manifest.min_app_version !== "string" ||
      !/^\d+\.\d+\.\d+([-.+][0-9A-Za-z.-]+)?$/.test(manifest.min_app_version)) {
    return uiPublishError("min_app_version theek nahi hai");
  }
  if (!Number.isInteger(manifest.min_backend_api) || manifest.min_backend_api < 0) {
    return uiPublishError("min_backend_api integer ho");
  }
  if (manifest.disabled !== undefined && typeof manifest.disabled !== "boolean") {
    return uiPublishError("disabled boolean ho");
  }
  const disabled = manifest.disabled === true;
  const files = manifest.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    return uiPublishError("manifest files chahiye");
  }
  if (Object.hasOwn(files, "indicator.html")) {
    return uiPublishError("indicator.html remote bundle mein mana hai");
  }
  const names = Object.keys(files).sort();
  if (JSON.stringify(names) !== JSON.stringify([...UI_BUNDLE_FILES].sort())) {
    return uiPublishError("files whitelist exactly ye hon: " + UI_BUNDLE_FILES.join(", "));
  }
  for (const name of UI_BUNDLE_FILES) {
    const meta = files[name];
    if (!meta || typeof meta !== "object" || !/^[0-9a-f]{64}$/.test(meta.sha256 || "") ||
        !Number.isInteger(meta.size) || meta.size < 0 || meta.size > UI_BUNDLE_MAX_UNCOMPRESSED) {
      return uiPublishError(name + " ka hash/size theek nahi hai");
    }
  }
  const bundleMeta = manifest.bundle;
  if (!bundleMeta || typeof bundleMeta !== "object" || bundleMeta.file !== "bundle.zip" ||
      !/^[0-9a-f]{64}$/.test(bundleMeta.sha256 || "") ||
      !Number.isInteger(bundleMeta.size) || bundleMeta.size < 1) {
    return uiPublishError("manifest bundle metadata theek nahi hai");
  }
  if (bundleMeta.size > UI_BUNDLE_MAX_BYTES) {
    return uiPublishError("bundle 2MB se bara hai", 413);
  }
  // Kill switch (disabled) baghair bundle ke bhi publish ho sakta hai:
  // app manifest dekh kar bundled/previous UI par wapas chala jata hai,
  // bundle download hi nahi karta.
  const bundleBase64 = typeof body.bundle_base64 === "string" ? body.bundle_base64 : "";
  if (!bundleBase64) {
    if (!disabled) return uiPublishError("bundle_base64 chahiye");
    return { manifest, manifestText, signature, disabled, bundleBase64: "" };
  }
  if (bundleBase64.length > Math.ceil(UI_BUNDLE_MAX_BYTES / 3) * 4 + 4) {
    return uiPublishError("bundle 2MB se bara hai", 413);
  }
  const bundleBytes = uiBase64ToBytes(bundleBase64);
  if (!bundleBytes) return uiPublishError("bundle_base64 theek nahi hai");
  if (bundleBytes.length > UI_BUNDLE_MAX_BYTES) {
    return uiPublishError("bundle 2MB se bara hai", 413);
  }
  if (bundleBytes.length !== bundleMeta.size) {
    return uiPublishError("bundle size manifest se match nahi hua");
  }
  if (await sha256BytesHex(bundleBytes) !== bundleMeta.sha256) {
    return uiPublishError("bundle hash manifest se match nahi hua");
  }
  const zip = uiZipEntries(bundleBytes);
  if (!zip) return uiPublishError("bundle zip theek nahi hai");
  if (zip.names.includes("indicator.html")) {
    return uiPublishError("indicator.html remote bundle mein mana hai");
  }
  if (JSON.stringify([...zip.names].sort()) !== JSON.stringify([...UI_BUNDLE_FILES].sort())) {
    return uiPublishError("bundle zip ki files whitelist se match nahi kartin");
  }
  if (zip.totalUncompressed > UI_BUNDLE_MAX_UNCOMPRESSED) {
    return uiPublishError("bundle khul kar bohat bara hai", 413);
  }
  // Canonical base64 store karo taake dobara wohi publish idempotent rahe.
  return { manifest, manifestText, signature, disabled, bundleBase64: uiBytesToBase64(bundleBytes) };
}
__name(validateUiPublish, "validateUiPublish");
async function handleUiPublish(request, env) {
  // Wohi owner auth jo baqi owner routes par hai (Bearer OWNER_TOKEN).
  // Token kabhi log nahi hota.
  if (!(await isAuthed(request, env))) {
    return json({ ok: false, error: "unauthorised: Owner token required" }, 401);
  }
  const declared = parseInt(request.headers.get("content-length") || "0", 10);
  if (declared > 4500000) return json({ ok: false, error: "publish body bohat bara hai" }, 413);
  const body = await request.json().catch(() => null);
  if (!body) return json({ ok: false, error: "publish body JSON ho" }, 400);
  const checked = await validateUiPublish(body);
  if (checked.error) return json({ ok: false, error: checked.error }, checked.status);
  const version = checked.manifest.ui_version;
  await ensureUiBundles(env);
  const existing = await env.SYSTEM_DB.prepare(
    "SELECT ui_version, manifest, signature, bundle_base64, disabled FROM ui_bundles WHERE ui_version = ?"
  ).bind(version).first();
  if (existing) {
    // Bundle URL immutable cache hota hai: wohi version, wohi content
    // dobara publish karna theek hai, badla hua content kabhi nahi.
    if (existing.manifest === checked.manifestText &&
        existing.signature === checked.signature &&
        existing.bundle_base64 === checked.bundleBase64) {
      return json({ ok: true, ui_version: version, disabled: checked.disabled, idempotent: true });
    }
    return json({ ok: false, error: "ye ui_version pehle se publish hai, naya version barhao" }, 409);
  }
  const latest = await env.SYSTEM_DB.prepare(
    "SELECT ui_version FROM ui_bundles ORDER BY ui_version DESC LIMIT 1"
  ).first();
  if (latest && version < latest.ui_version) {
    return json({ ok: false, error: "ui_version maujooda se peeche hai, kill switch/rollback ke liye bhi naya bara version publish karo" }, 409);
  }
  await env.SYSTEM_DB.prepare(
    "INSERT INTO ui_bundles (ui_version, manifest, signature, bundle_base64, disabled, published_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(version, checked.manifestText, checked.signature, checked.bundleBase64,
         checked.disabled ? 1 : 0, nowISO()).run();
  return json({ ok: true, ui_version: version, disabled: checked.disabled,
                bundle_sha256: checked.manifest.bundle.sha256 });
}
__name(handleUiPublish, "handleUiPublish");
async function handleUi(request, env, path) {
  if (request.method === "POST" && path === "/ui/publish") {
    return handleUiPublish(request, env);
  }
  const bundleMatch = path.match(/^\/ui\/(\d+)\/bundle\.zip$/);
  if (request.method !== "GET" ||
      (path !== "/ui/manifest.json" && path !== "/ui/manifest.json.sig" && !bundleMatch)) {
    return json({ ok: false, error: "not found: " + path }, 404);
  }
  // GET public hai: UI secret nahi hai, asal darwaza signature hai jo
  // app verify karta hai.
  await ensureUiBundles(env);
  if (bundleMatch) {
    const row = await env.SYSTEM_DB.prepare(
      "SELECT ui_version, manifest, bundle_base64, disabled FROM ui_bundles WHERE ui_version = ?"
    ).bind(parseInt(bundleMatch[1], 10)).first();
    // Disabled (kill switch) version ka bundle serve nahi hota; puranay
    // version ka bundle rollback ke liye apni URL par milta rehta hai.
    if (!row || row.disabled || !row.bundle_base64) {
      return json({ ok: false, error: "ui bundle nahi mila" }, 404);
    }
    const bytes = uiBase64ToBytes(row.bundle_base64);
    if (!bytes) return json({ ok: false, error: "ui bundle kharab hai" }, 500);
    let etag = null;
    try { etag = JSON.parse(row.manifest).bundle.sha256; } catch {}
    return new Response(bytes, {
      headers: {
        "content-type": "application/zip",
        "cache-control": "public, max-age=31536000, immutable",
        "content-length": String(bytes.length),
        "content-disposition": 'attachment; filename="bundle.zip"',
        "x-content-type-options": "nosniff",
        ...(etag ? { etag: '"' + etag + '"' } : {})
      }
    });
  }
  const row = await env.SYSTEM_DB.prepare(
    "SELECT ui_version, manifest, signature, disabled FROM ui_bundles ORDER BY ui_version DESC LIMIT 1"
  ).first();
  if (!row) return json({ ok: false, error: "koi ui bundle publish nahi hua" }, 404);
  // Sab se naya manifest hamesha serve hota hai, disabled bhi: warna
  // app ko kill switch kabhi nazar hi nahi aayega aur woh kharab UI
  // par atka rahega. Disabled dekh kar app bundled/previous par jata hai.
  if (path === "/ui/manifest.json.sig") {
    return new Response(row.signature, {
      headers: { "content-type": "text/plain; charset=utf-8",
                 "cache-control": "no-cache", "x-content-type-options": "nosniff" }
    });
  }
  return new Response(row.manifest, {
    headers: { "content-type": "application/json; charset=utf-8",
               "cache-control": "no-cache", "x-content-type-options": "nosniff",
               etag: '"' + await sha256Hex(row.manifest) + '"' }
  });
}
__name(handleUi, "handleUi");
var index_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "GET" && path === "/health") {
      return json({ ok: true, service: "pc-agent-office" });
    }
    if (path.startsWith("/ui/")) {
      return handleUi(request, env, path);
    }
    if (request.method === "GET" && path === "/sw.js") {
      return new Response(pushServiceWorker(), {
        headers: { "content-type": "application/javascript; charset=utf-8",
          "cache-control": "no-store", "service-worker-allowed": "/" }
      });
    }
    if (request.method === "GET" && path === "/manifest.webmanifest") {
      return new Response(pushManifest(), {
        headers: { "content-type": "application/manifest+json", "cache-control": "no-store" }
      });
    }
    if ((request.method === "GET" || request.method === "POST" || request.method === "DELETE") && path === "/remote/push") {
      let code = remoteCodeFrom(request, url), body = {};
      if (request.method !== "GET") {
        body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const keys = vapidKeys(env);
      if (request.method === "GET") {
        await ensurePush(env);
        const { results } = await env.SYSTEM_DB.prepare(
          "SELECT endpoint FROM push_subscriptions WHERE enabled = 1").all();
        return json({ ok: true, configured: !!keys,
          public_key: keys ? keys.pub : null,
          enabled: await pushEnabled(env),
          subscriptions: (results || []).length });
      }
      if (request.method === "DELETE" || body.action === "unsubscribe") {
        const endpoint = String(body.endpoint || "");
        if (endpoint) {
          await ensurePush(env);
          await env.SYSTEM_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?")
            .bind(endpoint).run();
        }
        return json({ ok: true, unsubscribed: true });
      }
      if (body.action === "enable" || body.action === "disable") {
        await setSetting(env, "push_enabled", body.action === "enable" ? "1" : "0");
        return json({ ok: true, enabled: body.action === "enable" });
      }
      if (body.action === "test") {
        const r = await sendPush(env, "test", "test:" + Date.now());
        return json({ ok: r.sent > 0, ...r,
          error: r.sent > 0 ? null : "Notification nahi gaya: " + (r.skipped || "unknown") });
      }
      // subscribe (default)
      const sub = body.subscription || {};
      const endpoint = String(sub.endpoint || "");
      const p256dh = String(sub.keys?.p256dh || "");
      const auth = String(sub.keys?.auth || "");
      let endpointOk = false;
      try { endpointOk = new URL(endpoint).protocol === "https:"; } catch {}
      if (!endpointOk || !p256dh || !auth) {
        return json({ ok: false, error: "subscription theek nahi hai" }, 400);
      }
      await ensurePush(env);
      await env.SYSTEM_DB.prepare(
        "INSERT INTO push_subscriptions (endpoint, p256dh, auth, enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, enabled = 1, updated_at = excluded.updated_at"
      ).bind(endpoint, p256dh, auth, nowISO(), nowISO()).run();
      await setSetting(env, "push_enabled", "1");
      return json({ ok: true, subscribed: true, configured: !!keys });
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
    if (request.method === "POST" && path === "/remote/live-test/auth") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store",
          "set-cookie": "pcagent_live=" + encodeURIComponent(check.session.code) +
            "; HttpOnly; Secure; SameSite=Strict; Path=/remote; Max-Age=86400" }
      });
    }
    if (request.method === "GET" && path === "/remote/live-test/preview.mp3") {
      if (!(await liveTestAuthed(request, env))) {
        return json({ ok: false, error: "pairing code chahiye" }, 401);
      }
      return preview3Audio();
    }
    if (request.method === "GET" && path === "/remote/live-test") {
      if (!(await liveTestAuthed(request, env))) {
        return new Response(liveTestGatePage(), {
          status: 401,
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "referrer-policy": "no-referrer" }
        });
      }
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
      return json({ ok: true, token: data.name, model, expires_in_seconds: 1800, mood: moodPublic(await getMood(env)), context: await liveContext(env) });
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
    if ((request.method === "GET" || request.method === "POST") && path === "/remote/mood") {
      let code = remoteCodeFrom(request, url), moodId = null;
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
        moodId = body.mood;
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const mood = moodId ? await setMood(env, moodId) : await getMood(env);
      if (!mood) return json({ ok: false, error: "unknown mood" }, 400);
      if (moodId) await hubBroadcast(env, { type: "mood", mood: moodPublic(mood) });
      return json({ ok: true, mood: moodPublic(mood), moods: Object.values(MOODS).map(moodPublic) });
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/remote/wishes") {
      let code = remoteCodeFrom(request, url), body = {};
      if (request.method === "POST") {
        body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (request.method === "POST" && body.action === "status") {
        const wish = await setWishStatus(env, body.key, body.status);
        if (!wish) return json({ ok: false, error: "khwahish nahi mili" }, 404);
        return json({ ok: true, wish, wishes: await listWishes(env) });
      }
      return json({ ok: true, wishes: await freshWishes(env) });
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/remote/world") {
      let code = remoteCodeFrom(request, url), body = {};
      if (request.method === "POST") {
        body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (request.method === "POST") {
        const result = await worldAction(env, body);
        return json(result, result.status || 200);
      }
      return json({ ok: true, world: await getWorld(env, false) });
    }
    if ((request.method === "GET" || request.method === "POST" || request.method === "DELETE") && path === "/remote/conversation") {
      let code = remoteCodeFrom(request, url), body = {};
      if (request.method === "POST" || request.method === "DELETE") {
        body = await request.json().catch(() => ({}));
        code = remoteCodeFrom(request, url, body);
      }
      const check = await validateRemoteCode(env, code, request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (request.method === "DELETE") {
        // History database se saaf (confirm phone UI mein hota hai).
        const deleted = await clearConversation(env);
        return json({ ok: true, deleted, db_cleared: true });
      }
      if (request.method === "POST") {
        const ref = canonicalConversationRef(body, body.role === "agent" ? "agent" : "user");
        const id = await saveConversation(env, { role: body.role, source: "phone", kind: body.kind, text: body.text, ref });
        await maybeLearnFromHistory(env);
        await maybeSelfReviewWishes(env);
        // Call ki durable baat memory mein khud save (secret filter ke saath)
        let remembered = 0;
        if (body.kind === "call" && body.role !== "agent") {
          remembered = await extractCallMemory(env, body.text).catch(() => 0);
        }
        return json({ ok: true, id, saved: id !== null, remembered, ref, canonical_id: ref });
      }
      return json({ ok: true, messages: await listConversation(env, url.searchParams.get("after"), url.searchParams.get("limit")) });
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
      const text = cleanReply(body.text || "").trim().slice(0, 190);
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
        let providerError = "";
        try { const d = await res.json(); const e = (d && d.error) || {}; providerError = String(((e.code ? e.code + ": " : "") + (e.message || e)) || "").slice(0, 200); } catch {}
        return json({ ok: false, error: "tts_unavailable", provider_status: res.status, provider_error: providerError, fallback: "browser", persona: personaPublic(persona), timings: { tts_ms: Date.now() - started } }, 502);
      }
      return new Response(res.body, { status: 200, headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-pc-agent-tts-ms": String(Date.now() - started), "x-pc-agent-persona": persona.id } });
    }
    if (request.method === "POST" && path === "/remote/file") {
      const body = await request.json().catch(() => ({}));
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url, body), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      if (!body.name || !body.data) return json({ ok: false, error: "File nahi mili, dobara choose karo." }, 400);
      if (String(body.data).length > 3e6) return json({ ok: false, error: "File bohat bari hai. Limit 2 MB hai; tasveer ho to app khud chhoti karke bhejti hai, doosri file 2 MB se chhoti rakho." }, 413);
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
      const userRef = canonicalConversationRef(body, "user") ||
        "queue:" + r.meta.last_row_id + ":user";
      if (command !== "__pc_agent_screen__") {
        await saveConversation(env, { role: "user", source: "phone", kind: "chat", text: command, ref: userRef });
      }
      await hubBroadcast(env, { type: "queue", queue_id: r.meta.last_row_id, status: "queued" });
      return json({ ok: true, queue_id: r.meta.last_row_id,
        expires_at: new Date(Date.now() + QUEUE_COMMAND_TTL_MS).toISOString(),
        persona: personaPublic(persona), timings: { queued_at: Date.now() },
        ref: userRef, canonical_id: userRef,
        idempotency_key: cleanIdempotencyKey(body.idempotency_key) });
    }
    if (request.method === "GET" && path === "/remote/status") {
      const check = await validateRemoteCode(env, remoteCodeFrom(request, url), request);
      if (check.error) return json({ ok: false, error: check.error }, check.status);
      const queueId = parseInt(url.searchParams.get("queue_id") || "", 10);
      if (!queueId) return json({ ok: false, error: "queue_id is required" }, 400);
      await ensureQueueApproval(env);
      await expireStaleQueued(env);
      const queue = await env.SYSTEM_DB.prepare(
        "SELECT id, command, source, status, created_at, task_id, approval, approval_question, approval_id FROM queue WHERE id = ?"
      ).bind(queueId).first();
      if (!queue) return json({ ok: false, error: "queue item not found" }, 404);
      // Sirf exact task_id wala task. Command-text match se purana
      // wohi-command natija naye kaam ka kabhi nahi banta (audit).
      let task = null;
      if (queue.task_id) {
        task = await env.SYSTEM_DB.prepare(
          "SELECT id, command, source, status, created_at, finished_at, report, approval FROM tasks WHERE id = ?"
        ).bind(queue.task_id).first();
      }
      // Approval haalat sirf queue row ki hai: approve ke baad queue
      // running ho jati hai, purana task/approval sheet dobara
      // nahi kholta aur aglay step par nahi lagta.
      const needsApproval2 = queue.status === "awaiting_approval";
      const approvedRaw = queue.approval ?? null;
      const approved = approvedRaw === "approved" ? true : approvedRaw === "denied" ? false : null;
      const approvalDetail = needsApproval2 ? {
        queue_id: queue.id,
        approval_id: queue.approval_id || null,
        question: queue.approval_question || null,
        command: queue.command || "",
        detail_missing: !queue.approval_question
      } : null;
      const expired = queue.status === "expired";
      return json({ ok: true, queue, task: task || null,
        task_id: queue.task_id || null,
        expired, expiry_reason: expired ? QUEUE_EXPIRY_REASON : null,
        needs_approval: needsApproval2,
        approval_detail: approvalDetail, approved, quota: await getQuota(env) });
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
      await ensureQueueApproval(env);
      const queue = await env.SYSTEM_DB.prepare(
        "SELECT task_id, status, session_id, approval_question, approval_id FROM queue WHERE id = ?"
      ).bind(queueId).first();
      if (!queue) return json({ ok: false, error: "queue item not found" }, 404);
      if (queue.session_id != null && queue.session_id !== check.session.id) {
        return json({ ok: false, error: "queue item belongs to another session" }, 403);
      }
      if (queue.status !== "awaiting_approval") {
        return json({ ok: false, error: "not awaiting approval" }, 409);
      }
      // Per-queue approval identity: jis round ki tafseel phone par
      // dikhi, faisla usi round ka hona chahiye. Purani approval_id
      // naye round par nahi chalegi.
      if (queue.approval_id && body.approval_id !== queue.approval_id) {
        return json({ ok: false, error: "approval purani hai, asal step dobara dekh kar faisla karo" }, 409);
      }
      // Blind approve band: asal step ki tafseel na ho to Approve nahi,
      // sirf Reject chal sakta hai.
      if (body.approved && !queue.approval_question) {
        return json({ ok: false, error: "asal sensitive step ki tafseel nahi aayi, blind approve nahi hoga" }, 409);
      }
      // Faisla aur status ek hi atomic update mein: approve/reject
      // ke baad queue running hai, awaiting mein phansi nahi rehti
      // aur sheet har poll par dobara nahi khulti. Approval value
      // row par rehti hai taake backend _phone_approval parh sakay;
      // agla sensitive step naya round bana kar usay saaf karta hai.
      const updated = queue.approval_id
        ? await env.SYSTEM_DB.prepare(
            "UPDATE queue SET approval = ?, status='running' WHERE id = ? AND status = 'awaiting_approval' AND approval IS NULL AND approval_id = ?"
          ).bind(decision, queueId, queue.approval_id).run()
        : await env.SYSTEM_DB.prepare(
            "UPDATE queue SET approval = ?, status='running' WHERE id = ? AND status = 'awaiting_approval' AND approval IS NULL"
          ).bind(decision, queueId).run();
      if (!updated.meta || updated.meta.changes === 0) {
        return json({ ok: false, error: "already decided" }, 409);
      }
      if (queue.task_id) {
        await env.SYSTEM_DB.prepare("UPDATE tasks SET approval = ? WHERE id = ?").bind(decision, queue.task_id).run();
      }
      await hubBroadcast(env, { type: "approval", queue_id: queueId,
        approval_id: queue.approval_id || null, approved: body.approved,
        status: "running" });
      return json({ ok: true, approved: body.approved, status: "running",
        approval_id: queue.approval_id || null });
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
      await env.SYSTEM_DB.prepare("UPDATE queue SET status='stopped', approval=NULL WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(queueId).run();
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
    if ((request.method === "GET" || request.method === "POST") && path === "/mood") {
      let moodId = null;
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        moodId = body.mood;
      }
      const mood = moodId ? await setMood(env, moodId) : await getMood(env);
      if (!mood) return json({ ok: false, error: "unknown mood" }, 400);
      if (moodId) await hubBroadcast(env, { type: "mood", mood: moodPublic(mood) });
      return json({ ok: true, mood: moodPublic(mood), moods: Object.values(MOODS).map(moodPublic) });
    }
    if ((request.method === "GET" || request.method === "POST" || request.method === "DELETE") && path === "/conversation") {
      if (request.method === "DELETE") {
        const deleted = await clearConversation(env);
        return json({ ok: true, deleted, db_cleared: true });
      }
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const ref = canonicalConversationRef(body, body.role === "agent" ? "agent" : "user");
        const id = await saveConversation(env, { role: body.role, source: body.source === "phone" ? "phone" : "pc", kind: body.kind, text: body.text, ref });
        await maybeLearnFromHistory(env);
        await maybeSelfReviewWishes(env);
        let remembered = 0;
        if (body.kind === "call" && body.role !== "agent") {
          remembered = await extractCallMemory(env, body.text).catch(() => 0);
        }
        return json({ ok: true, id, saved: id !== null, remembered, ref, canonical_id: ref });
      }
      return json({ ok: true, messages: await listConversation(env, url.searchParams.get("after"), url.searchParams.get("limit")) });
    }
    if (request.method === "POST" && path === "/conversation/batch") {
      // Desktop offline outbox: reh gayi entries ek saath database mein,
      // ref dedupe se duplicate nahi banta.
      const body = await request.json().catch(() => ({}));
      const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
      const saved = [];
      for (const item of items) {
        const ref = canonicalConversationRef(item, item?.role === "agent" ? "agent" : "user");
        const id = await saveConversation(env, { role: item?.role, source: item?.source === "phone" ? "phone" : "pc", kind: item?.kind, text: item?.text, ref });
        saved.push({ ref, canonical_id: ref, id, saved: id !== null });
      }
      await maybeLearnFromHistory(env);
        await maybeSelfReviewWishes(env);
      return json({ ok: true, saved });
    }
    if (request.method === "POST" && path === "/history/learn") {
      // Agent history parh kar seekhay: force ho to threshold/gap nahi.
      const body = await request.json().catch(() => ({}));
      const result = await learnFromHistory(env, body.force === true);
      return json({ ok: true, ...result });
    }
    if (request.method === "GET" && path === "/history") {
      const rows = await readHistory(env, url.searchParams.get("q") || url.searchParams.get("limit") || "");
      return json({ ok: true, messages: rows });
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/wishes") {
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (body.action === "review") {
          const result = await selfReviewWishes(env, body.force === true);
          return json({ ok: true, ...result, wishes: await listWishes(env) });
        }
        if (body.action === "status") {
          const wish = await setWishStatus(env, body.key, body.status);
          if (!wish) return json({ ok: false, error: "khwahish nahi mili" }, 404);
          return json({ ok: true, wish, wishes: await listWishes(env) });
        }
        return json({ ok: false, error: "unknown action" }, 400);
      }
      return json({ ok: true, wishes: await freshWishes(env) });
    }
    if ((request.method === "GET" || request.method === "POST") && path === "/world") {
      if (request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const result = await worldAction(env, body);
        return json(result, result.status || 200);
      }
      return json({ ok: true, world: await getWorld(env, false) });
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
      // Revoke matlab REVOKE-ALL (audit: sirf ek code band hota tha,
      // purane sessions zinda reh jatay thay). Owner token wala ye
      // darwaza saare pairing sessions band karta hai; naya code
      // banana parega. Code diya ho ya all:true, natija wohi hai.
      const body = await request.json().catch(() => ({}));
      if (!body.code && body.all !== true) return json({ ok: false, error: "code is required" }, 400);
      const r = await env.SYSTEM_DB.prepare(
        "UPDATE remote_sessions SET revoked = 1 WHERE revoked = 0").run();
      return json({ ok: true, revoked_all: true, revoked: r.meta?.changes ?? null });
    }
    if (request.method === "GET" && path === "/quota") {
      return json({ ok: true, quota: await getQuota(env) });
    }
    if (request.method === "GET" && path === "/search") {
      const query = (url.searchParams.get("q") || "").trim().slice(0, 500);
      if (!query) return json({ ok: false, error: "q is required" }, 400);
      if (url.searchParams.get("deep") === "1") {
        const research = await webResearch(env, query);
        if (!research.ok) return json({ ok: false, error: "research_unavailable", gemini_error: research.gemini_error || null, failures: research.failures }, 502);
        return json({ ok: true, query, provider: research.provider, answer: research.answer || "", sources: research.sources, failures: research.failures });
      }
      const found = await searchWeb(env, query);
      if (!found.ok) return json({ ok: false, error: "search_unavailable", gemini_error: found.gemini_error || null }, 502);
      return json({ ok: true, query, provider: found.provider, answer: found.answer || "", results: found.results });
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
      if (body.kind === "wishlist") {
        // Manual raasta bhi ek darwaze se: declined/done khwahish is se
        // wapas zinda nahi hoti. Owner waqai dobara kholna chahe to
        // wishes status wala raasta hai, woh wazeh faisla hai.
        let data = {};
        try { data = JSON.parse(String(body.value)); } catch { data = {}; }
        const text = String(data?.text || body.value || "").trim();
        const clash = (await listWishes(env).catch(() => []))
          .find((w) => w.key === memoryKey(body.key) || wishSimilar(w.text, text));
        if (clash && clash.status !== "open") {
          return json({ ok: false, error: "ye khwahish band ho chuki hai, is raaste se wapas zinda nahi hogi" }, 409);
        }
        if (wishImplemented({ key: memoryKey(body.key), text })) {
          return json({ ok: false, error: "ye kami poori ho chuki hai, khwahish nahi banti" }, 409);
        }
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
    if (request.method === "POST" && path === "/vision") {
      // Owner-authed only (upar isAuthed gate hai). Screenshot yahan
      // save nahi hota, sirf Gemini ko ja kar jawab wapas aata hai.
      if (await rateLimited(env, "vision:owner", 30, 60 * 1e3)) {
        return json({ ok: false, error: "Yaar vision bohat tez chal raha hai, ek minute ruk kar try karo." }, 429);
      }
      const body = await request.json().catch(() => ({}));
      const out = await askGeminiVision(env, body);
      if (out.error) return json({ ok: false, error: out.error }, out.status);
      return json(out.result);
    }
    if (request.method === "POST" && path === "/replan") {
      // Verify loop: vision ne kaha kaam nahi hua, to asal haalat de
      // kar brain se naya plan lo. Hadd desktop rakhta hai (3 chakkar).
      const body = await request.json().catch(() => ({}));
      const command = String(body.command || "").slice(0, 4000);
      if (!command) return json({ ok: false, error: "command is required" }, 400);
      const observation = String(body.observation || "").slice(0, 2000);
      const doneSteps = Array.isArray(body.done_steps) ? body.done_steps.slice(0, 20) : [];
      const prompt = "Owner ka asal hukum: " + command +
        "\n\nPehla plan chalaya gaya lekin screen vision se tasdeeq hui ke kaam abhi poora nahi hua. Screen par asal haalat: " + observation +
        "\n\nJo steps ho chukay hain: " + JSON.stringify(doneSteps).slice(0, 2000) +
        "\n\nAb sirf baqi kaam ka naya plan banao. Ho chuka kaam dobara na karo. Element na mile to screen_vision step se pehle dekho. Reply mein jhoota 'ho gaya' na kaho.";
      const memories = await retrieveMemories(env, command);
      const result = await runPlanWithSearch(env, prompt, memories, body.persona, body.state);
      if (result.error) return json({ ok: false, error: result.error }, 502);
      const plan = sanitisePlan(result.plan, command);
      if (plan.invalid)
        return planInvalidResponse(plan, { quota: await getQuota(env) });
      return json({ ok: true, plan, needs_approval: needsApproval(plan), quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/brain") {
      const body = await request.json().catch(() => ({}));
      if (!body.prompt || String(body.prompt).length > 8000) return json({ ok: false, error: "prompt is required (max 8000 chars)" }, 400);
      const memories = await retrieveMemories(env, body.prompt);
      const result = await runPlanWithSearch(env, body.prompt, memories, body.persona, body.state);
      if (result.error) return json({ ok: false, error: result.error }, 502);
      const plan = sanitisePlan(result.plan, body.prompt);
      if (plan.invalid)
        return planInvalidResponse(plan, { searched: result.searched || false,
          search_provider: result.search_provider || null,
          quota: await getQuota(env) });
      return json({ ok: true, plan, needs_approval: needsApproval(plan), searched: result.searched || false, search_provider: result.search_provider || null, quota: await getQuota(env) });
    }
    if (request.method === "POST" && path === "/command") {
      const commandStarted = Date.now();
      const body = await request.json().catch(() => ({}));
      if (!body.command || String(body.command).length > 4000) return json({ ok: false, error: "command is required (max 4000 chars)" }, 400);
      const taskId = "task-" + Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 8);
      // Canonical pehchan: idempotency_key ho to history refs usi se
      // ("<key>:user"/"<key>:agent"), warna backend ka bheja ref,
      // warna task wala purana ref. Teeno jagah ek hi pehchan.
      const idemKey = cleanIdempotencyKey(body.idempotency_key);
      const kind = body.kind === "call" || (idemKey || "").startsWith("call-tool:") ? "call" : "chat";
      const userRef = canonicalConversationRef(
        { ref: idemKey ? null : body.history_ref, idempotency_key: idemKey }, "user") || taskId + ":user";
      const agentRef = canonicalConversationRef(
        { ref: idemKey ? null : body.agent_history_ref, idempotency_key: idemKey }, "agent") || taskId + ":agent";
      // Duplicate submit gate: wohi key pehle aa chuki ho to brain
      // dobara nahi chalta, naya task nahi banta, saaf 409 milta hai.
      // Task pehle likha jata hai taake barabar aaye do submit mein
      // bhi unique index doosray ko rok de. Schema na ban sakay to
      // purana rasta chalta hai (command kabhi is wajah se na rukay).
      let taskInserted = false;
      if (idemKey) {
        try {
          await ensureTaskIdempotency(env);
          const existing = await env.SYSTEM_DB.prepare(
            "SELECT id, status FROM tasks WHERE idempotency_key = ?"
          ).bind(idemKey).first();
          if (existing) {
            return json({ ok: false, duplicate: true, task_id: existing.id,
              error: "ye command pehle hi mil chuki hai, dobara nahi chalayi",
              idempotency_key: idemKey, history_ref: userRef,
              agent_history_ref: agentRef, canonical_id: userRef }, 409);
          }
          await env.SYSTEM_DB.prepare(
            "INSERT INTO tasks (id, command, source, status, created_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)"
          ).bind(taskId, body.command, body.source || "laptop", "running", nowISO(), idemKey).run();
          taskInserted = true;
        } catch {
          if (!taskInserted) {
            const existing = await env.SYSTEM_DB.prepare(
              "SELECT id, status FROM tasks WHERE idempotency_key = ?"
            ).bind(idemKey).first().catch(() => null);
            if (existing && existing.id !== taskId) {
              return json({ ok: false, duplicate: true, task_id: existing.id,
                error: "ye command pehle hi mil chuki hai, dobara nahi chalayi",
                idempotency_key: idemKey, history_ref: userRef,
                agent_history_ref: agentRef, canonical_id: userRef }, 409);
            }
          }
        }
      }
      // Queue row par task_id shuru mein exact lagao (audit: task_id
      // aakhir mein milta tha, darmiyan mein /remote/status purana
      // wohi-command task utha leta tha). Pehli link jeetti hai,
      // stopped/done row ki pehchan nahi badalti.
      const linkQueueId = parseInt(body.queue_id, 10);
      if (linkQueueId) {
        await env.SYSTEM_DB.prepare(
          "UPDATE queue SET task_id=? WHERE id=? AND (task_id IS NULL OR task_id=?)"
        ).bind(taskId, linkQueueId, taskId).run().catch(() => {});
      }
      const memories = await retrieveMemories(env, body.command);
      const result = await runPlanWithSearch(env, body.command, memories, body.persona, body.state);
      const plan = result.error ? null : sanitisePlan(result.plan, body.command);
      const planFailed = !!result.error || !!plan?.invalid;
      if (taskInserted) {
        await env.SYSTEM_DB.prepare(
          "UPDATE tasks SET status=? WHERE id=?"
        ).bind(planFailed ? "failed" : "running", taskId).run().catch(() => {});
      } else {
        await env.SYSTEM_DB.prepare(
          "INSERT INTO tasks (id, command, source, status, created_at) VALUES (?, ?, ?, ?, ?)"
        ).bind(taskId, body.command, body.source || "laptop", planFailed ? "failed" : "running", nowISO()).run();
      }
      // Phone queue wala user message pehle hi save hai; desktop se
      // seedha aaya command yahan save hota hai taake dono par dikhe.
      // Backend ne wohi canonical ref se pehle save kiya ho to ref
      // dedupe se duplicate nahi banta.
      if (!body.queue_id) {
        await saveConversation(env, { role: "user", source: body.source === "remote-phone" ? "phone" : "pc", kind, text: body.command, ref: userRef });
      }
      if (result.error) return json({ ok: false, task_id: taskId, error: result.error,
        idempotency_key: idemKey, history_ref: userRef,
        agent_history_ref: agentRef, canonical_id: userRef }, 502);
      if (plan.invalid) {
        await saveConversation(env, { role: "agent",
          source: body.source === "remote-phone" ? "phone" : "pc",
          kind, text: plan.reply, ref: agentRef }).catch(() => null);
        return planInvalidResponse(plan, {
        task_id: taskId, memories,
        searched: result.searched || false,
        search_provider: result.search_provider || null,
        persona: personaPublic(await getPersona(env, body.persona)),
        mood: moodPublic(await getMood(env)),
        idempotency_key: idemKey, history_ref: userRef,
        agent_history_ref: agentRef, canonical_id: userRef,
        timings: { brain_ms: Date.now() - commandStarted, server_at: Date.now() },
        quota: await getQuota(env) });
      }
      return json({
        ok: true,
        task_id: taskId,
        plan,
        memories,
        needs_approval: needsApproval(plan),
        searched: result.searched || false,
        search_provider: result.search_provider || null,
        persona: personaPublic(await getPersona(env, body.persona)),
        mood: moodPublic(await getMood(env)),
        idempotency_key: idemKey, history_ref: userRef,
        agent_history_ref: agentRef, canonical_id: userRef,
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
      return json({ ok: true, queue_id: r.meta.last_row_id,
        expires_at: new Date(Date.now() + QUEUE_COMMAND_TTL_MS).toISOString() });
    }
    if (request.method === "GET" && path === "/queue") {
      // Phone Stop backend ko asal mein milay (audit): stopped aur
      // expired row bhi queue mein jati hai (pichlay 24 ghantay),
      // taake backend _queue_stopped usay dekh kar ruk sakay.
      // Contract: queue[] mein har row ka status asal hai;
      // stopped_queue_ids / expired_queue_ids alag fehrist bhi hai.
      // Stopped/expired row ki approval hamesha null hai, purana
      // faisla dobara nahi lagta. Done/failed row nahi aati.
      await ensureQueueApproval(env);
      await expireStaleQueued(env);
      const recentCutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { results } = await env.SYSTEM_DB.prepare(
        "SELECT id, command, source, status, created_at, task_id, approval, approval_id FROM queue WHERE status IN ('queued','running','awaiting_approval') OR (status IN ('stopped','expired') AND created_at >= ?) ORDER BY id ASC"
      ).bind(recentCutoff).all();
      const rows = (results || []).map((row) =>
        ["stopped", "expired"].includes(row.status)
          ? { ...row, approval: null,
              expiry_reason: row.status === "expired" ? QUEUE_EXPIRY_REASON : null }
          : row);
      return json({ ok: true, queue: rows,
        stopped_queue_ids: rows.filter((r) => r.status === "stopped").map((r) => r.id),
        expired_queue_ids: rows.filter((r) => r.status === "expired").map((r) => r.id) });
    }
    if (request.method === "POST" && path === "/queue/update") {
      const body = await request.json().catch(() => ({}));
      if (!body.queue_id || !body.status) return json({ ok: false, error: "queue_id and status are required" }, 400);
      if (!["running", "done", "failed", "stopped", "awaiting_approval", "expired"].includes(body.status)) return json({ ok: false, error: "invalid status" }, 400);
      if (body.status === "running") {
        // Purana queued hukam claim nahi hota: pehle expire karo,
        // phir atomic claim. Backend claimed:false dekh kar rukta hai.
        await expireStaleQueued(env);
        const existing = await env.SYSTEM_DB.prepare(
          "SELECT id, status, task_id FROM queue WHERE id = ?"
        ).bind(body.queue_id).first();
        if (!existing)
          return json({ ok: true, updated: body.queue_id, status: "missing", claimed: false });
        if (existing.status === "expired")
          return json({ ok: true, updated: body.queue_id, status: "expired",
            claimed: false, expired: true, expiry_reason: QUEUE_EXPIRY_REASON });
        if (existing.status !== "queued")
          return json({ ok: true, updated: body.queue_id,
            status: existing.status, claimed: false });
        // Atomic claim: only one PC instance wins a queued item.
        // task_id saath aaye to wohi exact pehchan row par lagti hai.
        const claimed = body.task_id
          ? await env.SYSTEM_DB.prepare(
              "UPDATE queue SET status='running', task_id=? WHERE id=? AND status='queued'"
            ).bind(body.task_id, body.queue_id).run()
          : await env.SYSTEM_DB.prepare(
              "UPDATE queue SET status='running' WHERE id=? AND status='queued'"
            ).bind(body.queue_id).run();
        const won = !!(claimed.meta && claimed.meta.changes > 0);
        return json({ ok: true, updated: body.queue_id, status: "running", claimed: won });
      }
      let approvalId = null, approvalQuestion = null;
      if (body.status === "awaiting_approval") {
        // New approval round: clear any previous decision (no replay),
        // asal sensitive step aur is round ki apni approval_id rakho
        // taake phone blind approve na kare aur purana faisla na lage.
        await ensureQueueApproval(env);
        approvalId = (typeof (body.approval_id || body.approval_round) === "string" &&
          (body.approval_id || body.approval_round).length <= 200)
          ? (body.approval_id || body.approval_round)
          : crypto.randomUUID();
        approvalQuestion = approvalQuestionFrom(body);
        // Stopped/expired/done row approval round mein wapas nahi
        // aati: phone Stop ke baad sheet dobara nahi khulti.
        const awaitingUpd = body.task_id
          ? await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, task_id=?, approval=NULL, approval_question=?, approval_id=? WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(body.status, body.task_id, approvalQuestion, approvalId, body.queue_id).run()
          : await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, approval=NULL, approval_question=?, approval_id=? WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(body.status, approvalQuestion, approvalId, body.queue_id).run();
        if (!awaitingUpd.meta || awaitingUpd.meta.changes === 0) {
          const existing = await env.SYSTEM_DB.prepare(
            "SELECT status FROM queue WHERE id = ?").bind(body.queue_id).first();
          return json({ ok: false,
            error: "queue item ab approval nahi le sakta, haalat: " +
              (existing?.status || "missing"),
            status: existing?.status || "missing" }, 409);
        }
      } else if (body.status === "stopped") {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, approval=NULL WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(body.status, body.queue_id).run();
      } else if (body.task_id) {
        // Phone stop/expire jeet-ta hai: baad wala done/failed
        // stopped row ko zinda nahi karta.
        await env.SYSTEM_DB.prepare("UPDATE queue SET status=?, task_id=? WHERE id=? AND status NOT IN ('stopped','expired')").bind(body.status, body.task_id, body.queue_id).run();
      } else {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status=? WHERE id=? AND status NOT IN ('stopped','expired')").bind(body.status, body.queue_id).run();
      }
      await hubBroadcast(env, { type: "queue_status", queue_id: body.queue_id, status: body.status, task_id: body.task_id || null,
        approval_id: approvalId, approval_question: approvalQuestion });
      if (body.status === "awaiting_approval") {
        await sendPush(env, "approval",
          "approval:" + body.queue_id + ":" + (approvalId || body.task_id || "")).catch(() => null);
      }
      return json({ ok: true, updated: body.queue_id, status: body.status,
        approval_id: approvalId, approval_question: approvalQuestion });
    }
    if (request.method === "POST" && path === "/stop") {
      const body = await request.json().catch(() => ({}));
      if (!body.task_id && !body.queue_id) return json({ ok: false, error: "task_id or queue_id is required" }, 400);
      if (body.task_id) {
        await env.SYSTEM_DB.prepare("UPDATE tasks SET status='stopped', finished_at=? WHERE id=?").bind(nowISO(), body.task_id).run();
      }
      if (body.queue_id) {
        await env.SYSTEM_DB.prepare("UPDATE queue SET status='stopped', approval=NULL WHERE id=? AND status IN ('queued','running','awaiting_approval')").bind(body.queue_id).run();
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
      const cleanReportReply = cleanReply(body.reply || "");
      const idemKey = cleanIdempotencyKey(body.idempotency_key);
      const agentRef = canonicalConversationRef(
        { ref: idemKey ? null : body.agent_history_ref, idempotency_key: idemKey }, "agent") || body.task_id + ":agent";
      const kind = body.kind === "call" || (idemKey || "").startsWith("call-tool:") ? "call" : "chat";
      // Duplicate report: is task ki report pehle aa chuki hai to
      // episode/push/conversation dobara nahi banta. (Phone stop
      // task ko stopped karta hai lekin report nahi likhta, is liye
      // asal report is gate se nahi rukti.)
      const priorTask = await env.SYSTEM_DB.prepare(
        "SELECT id, status, report FROM tasks WHERE id = ?"
      ).bind(body.task_id).first().catch(() => null);
      if (priorTask && priorTask.report) {
        return json({ ok: true, saved: "report+episode", duplicate: true,
          agent_history_ref: agentRef, canonical_id: agentRef,
          idempotency_key: idemKey });
      }
      const reportText = JSON.stringify({
        steps_done: body.steps_done || [],
        failures: body.failures || [],
        reply: cleanReportReply,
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
      if (cleanReportReply) {
        await saveConversation(env, { role: "agent", source: body.source === "remote-phone" ? "phone" : "pc", kind, text: cleanReportReply, ref: agentRef });
        await maybeLearnFromHistory(env);
        await maybeSelfReviewWishes(env);
      }
      await hubBroadcast(env, { type: "report", task_id: body.task_id, status: body.outcome || "done", reply: cleanReportReply, timings: body.timings || null });
      if ((body.outcome || "done") === "done" || body.outcome === "failed") {
        await sendPush(env, body.outcome === "failed" ? "failed" : "done",
          "report:" + body.task_id + ":" + (body.outcome || "done")).catch(() => null);
      }
      return json({ ok: true, saved: "report+episode",
        agent_history_ref: agentRef, canonical_id: agentRef,
        idempotency_key: idemKey });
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
      const text = cleanReply(body.text || "").trim().slice(0, 190);
      if (!text) return json({ ok: false, error: "text is required" }, 400);
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", { signal: AbortSignal.timeout(15000), method: "POST", headers: { Authorization: "Bearer " + (env.GROQ_API_KEY || ""), "Content-Type": "application/json" }, body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice: persona.voice, input: text, response_format: "wav" }) });
      if (!res.ok) return json({ ok: false, error: "tts_unavailable", provider_status: res.status, fallback: "windows-speech" }, 502);
      return new Response(res.body, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
    }
    return json({ ok: false, error: "not found: " + path }, 404);
  }
};
export {
  cleanReply,
  stripNoAccessClaims,
  RemoteHub,
  index_default as default
};
