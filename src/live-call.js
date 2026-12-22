/* PC Agent desktop live call (Gemini Live).
   Token: local bridge -> Worker /remote/live-token (owner auth) mints a
   single-use ephemeral token. The real Gemini key never reaches
   this page. PC ka kaam pc_command tool se local bridge ke
   /api/command job mein jata hai (mobile call wala wohi tool);
   pehle ye tool desktop call mein declare hi nahi tha, is liye
   model "mere paas system access hi nahi hai" keh deta tha. Voice is the closest Live preset (Fenrir default) with
   the chosen shararti-dost style instruction; the custom voice #3 does
   not run in Live yet and is never presented as custom here. */
(function () {
  "use strict";
  /* TOOL-CALL GUARD (pure hisa, DOM se pehle): Gemini Live mein tool
     forcing nahi chalta, model hukam par tool call kiye baghair
     "access nahi hai" bol sakta hai (2026-12-13 live fail, audit
     2026-12-22 Raasta 2). Guard teen cheezein pakadta hai: user ki
     baat PC task hai ya nahi, agent ne access se inkaar kiya ya
     nahi, aur har turn ke baad nudge bhejna hai ya nahi. Purani
     kamzoriyan theek ki gayi hain: TASK_RE aam shaklein miss karta
     tha, NO_ACCESS_RE wala raasta dead code tha, nudge ki kamyabi
     agli request ki hifazat khatam kar deti thi (flag poisoning),
     exact-string hamesha yaad rehti thi, aur sirf noun walay sawal
     ("VS Code kya hai?") par bhi nudge ja sakta tha. */
  var URDU_TASK_RE = /(کھولو|کھول دو|بند کرو|بند کر دو|چلاؤ|چلا دو|بناؤ|بنا دو|لکھو|لکھ دو|مٹاؤ|ڈیلیٹ|چیک کرو|دکھاؤ|دکھا دو|بھیجو|بھیج دو|تلاش کرو|ڈھونڈو|اسکرین شاٹ|اسکرین دکھا|معلومات بتاؤ|کر دو|ٹائپ کرو|کلک کرو|سرچ کرو|ڈاؤن لوڈ|روک دو|شروع کرو|سیو کرو|کاپی کرو|آواز بڑھاؤ|آواز کم کرو|والیوم بڑھاؤ|والیوم کم کرو)/;
  /* Mazboot Roman Urdu hukam: action stem + do/karo, ya seedhi
     imperative shakal. Sirf noun (youtube/folder/vs code) kabhi
     task nahi — pehle wali regex noun par bhi nudge bhej deti thi. */
  var ROMAN_STRONG_RE = /\b(khol|band|chala|bana|likh|mita|hata|bhej|dikha|rok|shuru|save|copy|paste|type|click|search|download|install|delete|check|open|close|start|stop|play|restart|create|edit|update|move|rename|remove|launch|run)\s*(do|karo|kro|kar do|kr do|karna|krna|kar lo|kr lo)\b|\b(kholo|kholna|chalao|chalana|banao|likho|mitao|hatao|bhejo|dikhao|lagao|dhoondo|badhao|roko)\b|\b(kam|tez)\s+(karo|kr do)\b|\b(volume|awaz|awaaz)\s+(badhao|kam|tez|up|down)\b|\b(photo|tasveer|screenshot)\s+(lo|lena)\b|\b(screen|gmail|email|inbox|desktop)\s+(dekho|dekh lo)\b|\b(folder|file|code|website|app)\s+banana\b|\b(likhna|bhejna|mitana|hatana)\s+(hai|chahiye)\b/i;
  /* PC maloomat wala sawal bhi tool ka kaam hai, lekin "RAM kya
     hai" jaisa ilm wala sawal nahi. */
  var SYSTEM_INFO_RE = /\b(pc|system|battery|ram|cpu|disk|storage)\b[^.!?]{0,30}\b(maloomat|info|batao|kitni|kitna|check|status|usage|health)\b|\b(maloomat|info)\s+(batao|de do|do)\b/i;
  var INFO_QUESTION_RE = /\b(kya hai|kya hota|kya hoti|kaun hai|kaisa hai|kaisi hai|what is|what's|what does|who is|tell me about|ke baare mein batao|ke bare mein batao|ka matlab|meaning of)\b|کیا ہے|کیا ہوتا|کیا ہوتی|کون ہے/i;
  var HOW_QUESTION_RE = /\b(kaise|kesay|how to|how do|how can)\b|کیسے/i;
  var ENGLISH_TASK_RE = /\b(open|close|delete|remove|check|show|send|type|click|search|download|install|play|start|stop|restart|save|copy|move|rename|launch|run)\s+(the\s+|my\s+|a\s+|an\s+|this\s+|that\s+)?[a-z0-9]|\btake\s+(a\s+|the\s+)?(screenshot|photo|picture)\b|\bfind\s+(the\s+|my\s+|a\s+)?(file|folder|document|photo|email)\b|\b(create|make|write)\s+(a\s+|an\s+|the\s+|my\s+)?(folder|file|document|code|note|email|letter|app|website|script)\b/i;
  var NON_PC_OBJECT_RE = /\b(send|show|tell|make)\s+(me\s+)?(a\s+|an\s+)?(joke|story|poem|shayari|kahani)\b|\b(start|stop)\s+(talking|speaking|singing)\b/i;
  var GENERIC_KAR_DO_RE = /\b(kar|kr)\s*(do|de do|dena)\b|\b(kardo|krdo)\b/i;
  var FOLLOWUP_RE = /^(haan|han|ha|yes|ok|okay|theek hai|chalo|please|ye|yeh)?\s*(kar do|kr do|kardo|krdo|karde|do it|go ahead)[\s.!]*$|^(ہاں\s*)?کر دو[۔\s]*$/i;
  function isPcTask(text) {
    var t = String(text || "").trim().toLowerCase();
    if (!t) return false;
    if (URDU_TASK_RE.test(t)) return true;
    if (ROMAN_STRONG_RE.test(t) || SYSTEM_INFO_RE.test(t)) return true;
    /* Ilm wala sawal ("VS Code kya hai?", "Chrome kaise kholte
       hain?") task nahi, chahe us mein app ka naam ya English verb
       aa jaye. "kar ke dikhao" ho to woh hukam hai. */
    if ((INFO_QUESTION_RE.test(t) || HOW_QUESTION_RE.test(t)) &&
        !/\b(kar ke|karke)\s+dikhao\b/.test(t)) return false;
    if (NON_PC_OBJECT_RE.test(t)) return false;
    if (ENGLISH_TASK_RE.test(t)) return true;
    if (/\bscreenshot\b/.test(t)) return true;
    /* Aam "kar do / kr do" hukam hai ("delete kar do" upar pakda
       gaya, "haan kar do" / "ye kar do" yahan), lekin mazaak/baat
       wala kar do PC ka kaam nahi. */
    if (GENERIC_KAR_DO_RE.test(t) &&
        !/\b(mazaak|mazak|baat)\s+(kar|kr)\s*do\b/.test(t)) return true;
    return false;
  }
  function isFollowup(text) {
    return FOLLOWUP_RE.test(String(text || "").trim().toLowerCase());
  }
  var NO_ACCESS_RE = /(mere paas|meray paas|mujhe)[^.!?]{0,60}(access|rasai)\s+nahi|access nahi hai|(system|pc|computer)(\s+ka)?\s+access nahi|main\s+(pc|computer|system)[^.!?]{0,50}nahi kar sakta|main[^.!?]{0,40}(pc|computer)[^.!?]{0,30}control nahi|i\s+(don't|do not|cannot|can't)\s+(have\s+)?(access|control)|no access to\s+(your|the)\s+(pc|computer|system)|cannot access your|رسائی نہیں|ایکسس نہیں|پی سی پر کام نہیں کر سکتا|کمپیوٹر پر کام نہیں کر سکتا/i;
  function isNoAccessClaim(text) {
    return NO_ACCESS_RE.test(String(text || ""));
  }
  /* Har turn ke aakhir par faisla. toolCalled sirf isi turn ka hai
     aur har evaluateTurn par reset hota hai — nudge walay turn mein
     tool call ho jaye to agli nayi request par guard dobara armed
     rehta hai (flag poisoning khatam). Nudge ek task instance par
     ek dafa; wohi command user dobara kahe to woh naya instance
     hai, dobara nudge ja sakta hai (exact-string yaad nahi). */
  function createGuard() {
    var pendingTask = "", lastTask = "", nudgeSentForPending = false,
        nudgeOutstanding = false, toolCalled = false;
    return {
      onToolCall: function () { toolCalled = true; },
      reset: function () {
        pendingTask = ""; lastTask = ""; nudgeSentForPending = false;
        nudgeOutstanding = false; toolCalled = false;
      },
      evaluateTurn: function (userText, agentText, opts) {
        var u = String(userText || "").trim();
        var canNudge = !opts || opts.canNudge !== false;
        var called = toolCalled; toolCalled = false;
        if (called) {
          if (u && isPcTask(u) && !isFollowup(u)) lastTask = u;
          else if (pendingTask) lastTask = pendingTask;
          pendingTask = ""; nudgeSentForPending = false;
          nudgeOutstanding = false;
          return { nudge: false, task: "", reason: "tool-called" };
        }
        if (nudgeOutstanding) {
          nudgeOutstanding = false;
          pendingTask = ""; nudgeSentForPending = false;
          if (!u) /* Correction turn tool ke baghair khatam: loop nahi. */
            return { nudge: false, task: "", reason: "nudge-failed" };
          /* User ne nayi baat ki: neechay nayi request ki tarah. */
        }
        var noAccess = isNoAccessClaim(agentText);
        var task = "";
        if (u && isPcTask(u) && !isFollowup(u)) {
          task = u; lastTask = u;
        } else if (u && isFollowup(u)) {
          /* "haan kar do": asal kaam pichli request hai. */
          task = lastTask ? lastTask + " (user ne kaha: " + u + ")" : u;
        } else if (noAccess && pendingTask) {
          /* Agent access se inkaar kare aur pichli user baat task
             thi jo abhi pending hai: nudge lazmi. Yehi raasta pehle
             dead code tha. */
          task = pendingTask;
        }
        if (!task)
          return { nudge: false, task: "",
            reason: noAccess ? "no-access-no-pending" : "casual" };
        if (!u && nudgeSentForPending)
          return { nudge: false, task: "", reason: "already-nudged" };
        pendingTask = (u && isPcTask(u) && !isFollowup(u)) ? u
          : (lastTask || u || pendingTask);
        if (!canNudge)
          return { nudge: false, task: task, reason: "cannot-nudge-now" };
        nudgeSentForPending = true; nudgeOutstanding = true;
        return { nudge: true, task: task,
          reason: noAccess ? "no-access" : "task-no-tool" };
      }
    };
  }
  /* Chal rahay tool jobs ki pehchan: toolCallCancellation aaye to
     sirf diag nahi, asal backend job bhi stop ho. Cancellation job
     id milne se pehle aa jaye to register woh id wapas deta hai
     taake caller use foran stop kare. */
  function createToolJobTracker() {
    var active = {}, cancelled = {}, order = [];
    return {
      register: function (fcId, jobId) {
        if (fcId == null || jobId == null) return null;
        active[String(fcId)] = String(jobId);
        return cancelled[String(fcId)] ? String(jobId) : null;
      },
      cancel: function (ids) {
        var stop = [];
        (ids || []).forEach(function (id) {
          if (id == null) return;
          var key = String(id);
          if (cancelled[key]) return;
          cancelled[key] = true; order.push(key);
          while (order.length > 50) delete cancelled[order.shift()];
          if (active[key]) { stop.push(active[key]); delete active[key]; }
        });
        return stop;
      },
      isCancelled: function (fcId) {
        return fcId != null && !!cancelled[String(fcId)];
      },
      finish: function (fcId) {
        if (fcId != null) delete active[String(fcId)];
      }
    };
  }
  var PCAgentCallGuard = { isPcTask: isPcTask, isFollowup: isFollowup,
    isNoAccessClaim: isNoAccessClaim, createGuard: createGuard,
    createToolJobTracker: createToolJobTracker };
  if (typeof window !== "undefined") window.PCAgentCallGuard = PCAgentCallGuard;
  if (typeof globalThis !== "undefined")
    globalThis.PCAgentCallGuard = PCAgentCallGuard;
  /* Headless behavior tests (node) ke liye: DOM na ho to sirf pure
     guard hisa de kar ruk jao, poori call UI chalane ki koshish nahi. */
  if (typeof document === "undefined") return;
  var $ = function (s) { return document.querySelector(s); };
  var overlay = $("#callOverlay"), orb = $("#callOrb"), wave = $("#callWave"),
      statusEl = $("#callStatus"), diagEl = $("#callDiag"),
      logEl = $("#callLog"), voiceEl = $("#callVoice"),
      toggleBtn = $("#btnCallToggle"), closeBtn = $("#btnCallClose"),
      callBtn = $("#btnCall"), callLabel = $("#btnCallLabel");
  if (!overlay || !toggleBtn) return;
  var VOICES = ["Puck","Achird","Fenrir","Sadachbia","Zubenelgenubi","Umbriel"];
  var saved = null;
  try { saved = localStorage.getItem("pcagent_voice_v3cheeky"); } catch (e) {}
  voiceEl.value = VOICES.indexOf(saved) >= 0 ? saved : "Fenrir";
  voiceEl.onchange = function () {
    try { localStorage.setItem("pcagent_voice_v3cheeky", voiceEl.value); } catch (e) {}
    setDiag("Awaaz chun li — agli call par yehi chalegi");
  };
  var ws = null, micStream = null, audioCtx = null, processor = null,
      playCtx = null, playAnalyser = null, playQueue = [], playing = false,
      currentSource = null, startedAt = 0, firstAudioAt = 0, live = false,
      myLine = null, agentLineEl = null;
  /* Avatar munh ki harkat: sirf assistant ki playback awaaz ki
     volume se (analyser ke time-domain samples), mic input se
     kabhi nahi. Ye volume-driven harkat hai. Lipsync module na ho
     ya koi ghalti de to call bilkul pehle jaisi chalti hai: har
     jagah guard hai, lipsync call ko rok nahi sakta. */
  var lipsyncRaf = 0, lipsyncLastTs = 0, lipsyncSamples = null;
  function lipsyncModule() {
    var l = window.PCAgentAvatarLipsync;
    return (l && l.tick && l.volumeFromSamples &&
      l.startSpeaking && l.stopSpeaking) ? l : null;
  }
  function lipsyncLoop(ts) {
    lipsyncRaf = 0;
    if (!playing || !playAnalyser) return;
    var l = lipsyncModule();
    if (!l) return;
    var dt = lipsyncLastTs ? (ts - lipsyncLastTs) / 1000 : 0.016;
    lipsyncLastTs = ts;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.1) dt = 0.1;
    if (!lipsyncSamples || lipsyncSamples.length !== playAnalyser.fftSize)
      lipsyncSamples = new Uint8Array(playAnalyser.fftSize);
    try {
      playAnalyser.getByteTimeDomainData(lipsyncSamples);
      l.tick(l.volumeFromSamples(lipsyncSamples), dt);
    } catch (e) { return; }
    if (playing && window.requestAnimationFrame)
      lipsyncRaf = window.requestAnimationFrame(lipsyncLoop);
  }
  function lipsyncStart() {
    var l = lipsyncModule();
    if (!l) return;
    try { l.startSpeaking(); } catch (e) { return; }
    if (!lipsyncRaf && window.requestAnimationFrame) {
      lipsyncLastTs = 0;
      lipsyncRaf = window.requestAnimationFrame(lipsyncLoop);
    }
  }
  /* Foran munh band: queue khatam/listening, interrupted aur
     cleanup (clearPlayback ke zariye) teeno yahin aate hain. */
  function lipsyncStop() {
    if (lipsyncRaf && window.cancelAnimationFrame)
      window.cancelAnimationFrame(lipsyncRaf);
    lipsyncRaf = 0; lipsyncLastTs = 0;
    var l = lipsyncModule();
    if (l) { try { l.stopSpeaking(); } catch (e) {} }
  }
  /* Playback pipeline: BufferSource -> analyser -> destination.
     Analyser sirf sunta hai, awaaz badalta nahi; ban na sakay to
     source seedha destination jata hai, call pehle jaisi. */
  function ensurePlayAnalyser() {
    if (!playCtx || playAnalyser) return playAnalyser;
    try {
      playAnalyser = playCtx.createAnalyser();
      playAnalyser.fftSize = 1024;
      playAnalyser.connect(playCtx.destination);
    } catch (e) { playAnalyser = null; }
    return playAnalyser;
  }
  function setStatus(s) { statusEl.textContent = s; }
  /* Stage 3: dashboard core ko asal call state do (sirf hook). */
  function setCore(state) {
    var b = window.PCAgentBridge;
    if (b && b.setAgentState) b.setAgentState(state);
  }
  function setDiag(s) { diagEl.textContent = s; }
  /* Permission denied defect: pehle catch raw English err.message
     ("Permission denied") dikhata tha, wajah samajh nahi ati thi.
     Asal wajah WebView2 mic permission thi (Rust handler ab lag
     gaya hai); phir bhi Windows privacy band ho to ye saaf Roman
     Urdu rehnumai milegi. Token/auth masla is se alag rakha hai. */
  function callErrorMessage(err, stage) {
    var name = String((err && err.name) || "");
    var raw = String((err && err.message) || err || "");
    if (stage === "mic" && (name === "NotAllowedError" ||
        name === "SecurityError" || /permission denied/i.test(raw)))
      return "Mic ki permission band hai yaar, is liye call start nahi hui. " +
        "Windows Settings kholo, Privacy & security, phir Microphone: " +
        "Microphone access ON karo aur Let desktop apps access your microphone bhi ON karo. " +
        "Phir yahan Dobara try karo dabao. Ye token ka masla nahi hai.";
    if (stage === "mic" && name === "NotFoundError")
      return "Mic nahi mila yaar. Headset ya mic laga kar Windows sound settings mein default input check karo, phir Dobara try karo.";
    if (stage === "mic" && (name === "NotReadableError" || name === "AbortError"))
      return "Mic kisi aur app mein busy lag raha hai yaar. Doosri call ya recording band karke Dobara try karo.";
    if (stage === "token" && /401|403|pair|owner token|Worker URL/i.test(raw))
      return "Call ka token nahi mila yaar, ye mic ki permission nahi hai. " +
        "Settings mein Worker URL aur owner token check karo, phir Dobara try karo. Asal wajah: " + raw;
    if (stage === "token")
      return "Call ka token nahi mila yaar, ye mic ki permission nahi hai. " +
        "Internet aur Worker check karke Dobara try karo. Asal wajah: " + raw;
    return raw || "Call start nahi hui, Dobara try karo.";
  }
  function addLog(text, me) {
    var d = document.createElement("div");
    if (me) d.className = "me";
    d.textContent = text; logEl.appendChild(d);
    var chatlog = $("#chatlog"); if (chatlog) chatlog.scrollTop = chatlog.scrollHeight; return d;
  }
  function b64(buf) {
    var bytes = new Uint8Array(buf), s = "";
    for (var i = 0; i < bytes.length; i += 8192)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function unb64(t) {
    var s = atob(t), bytes = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes.buffer;
  }
  function playNext() {
    if (playing) return;
    if (!playQueue.length) {
      /* Queue khatam: munh band, wapas listening. */
      lipsyncStop();
      if (live) { orb.className = "callorb listening"; if (wave) wave.classList.add("on"); setCore("listening"); }
      return;
    }
    playing = true; orb.className = "callorb speaking"; if (wave) wave.classList.add("on"); setCore("speaking");
    var pcm = new Int16Array(playQueue.shift());
    var buf = playCtx.createBuffer(1, pcm.length, 24000);
    var ch = buf.getChannelData(0);
    for (var i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    currentSource = playCtx.createBufferSource();
    currentSource.buffer = buf;
    currentSource.connect(ensurePlayAnalyser() || playCtx.destination);
    currentSource.onended = function () { playing = false; currentSource = null; playNext(); };
    currentSource.start();
    lipsyncStart();
  }
  function clearPlayback() {
    /* Interrupted/cleanup: pehle munh foran band, phir queue saaf. */
    lipsyncStop();
    playQueue = [];
    if (currentSource) {
      try { currentSource.onended = null; currentSource.stop(); } catch (e) {}
      currentSource = null;
    }
    playing = false;
  }
  var moodInstruction = "", userLine = "", agentLine = "";
  /* Canonical pehchan bridge.js se (PCAgentIdentity). Har transcript
     line ka apna ref hota hai: retry wohi ref dobara bhejta hai, is
     liye backend/Worker ref-dedupe se duplicate nahi banata, aur
     wohi baat dobara kehna (naya ref) legit repeat rehta hai. */
  function identity() {
    return window.PCAgentIdentity ||
      (window.PCAgentBridge && window.PCAgentBridge.identity) || null;
  }
  function newKey(prefix) {
    var id = identity();
    if (id && id.newIdempotencyKey) return id.newIdempotencyKey(prefix);
    return prefix + ":" + Date.now().toString(36) + "-" +
      Math.floor(Math.random() * 0xffffffff).toString(36);
  }
  function postTranscriptLine(bridge, role, text, attempt) {
    var ref = newKey("call") + ":" + role;
    if (bridge.noteLocalCallRef) bridge.noteLocalCallRef(ref);
    var body = JSON.stringify({ role: role, kind: "call", text: text,
      ref: ref, idempotency_key: ref });
    bridge.api("/api/conversation", { method: "POST", body: body })
      .catch(function () {
        /* Ek retry, wohi ref: pehli koshish asal mein pohanch gayi
           ho to ref-dedupe duplicate rok dega. */
        if (!attempt) setTimeout(function () {
          bridge.api("/api/conversation",
            { method: "POST", body: body }).catch(function () {});
        }, 1500);
      });
  }
  function flushTranscript() {
    var bridge = window.PCAgentBridge;
    var u = userLine.trim(), a = agentLine.trim();
    userLine = ""; agentLine = "";
    if (!bridge) return;
    if (u) postTranscriptLine(bridge, "user", u, 0);
    if (a) postTranscriptLine(bridge, "agent", a, 0);
  }

  /* PC ACCESS (call access defect fix): hukam mile to model ko
     pc_command tool lazmi call karna hai, pehle mana kabhi nahi.
     Ye hidayat context (yaadein/khwahishen) ke BAAD lagti hai taake
     kamiyon wali baatein bunyadi PC access se takra na jayein. */
  var PC_ACCESS = " PC ACCESS — SAB SE ZAROORI: Tum PC Agent ho aur tumhare paas user ke asal PC ka access HAI. pc_command tool se tum asal PC par kaam kar sakte ho: apps kholna (VS Code, Chrome waghera), files aur folders banana ya badalna, code likhna, screenshot lena, system ki maloomat lena. Jab user PC par koi kaam kahe to pehle mana bilkul mat karo, aur ye kabhi mat kaho ke mere paas system access nahi hai ya main PC par kaam nahi kar sakta — ye jhoot hoga, access tumhare paas hai. Hukam milte hi foran pc_command tool call karo, command saaf alfaz mein likho; khuli hui app ho to command mein likho ke usi window mein kaam kare, dobara na khole. Sirf baat-cheet, sawal jawab ya mazaak ho to tool mat use karo. Tool ka result aane se pehle ho gaya kabhi na kaho; result aaye to wohi dost lehje mein bol kar batao, koi step fail ho to saaf batao kya hua aur kya nahi hua, raw English error kabhi na parho. Hassas kaam par approval screen aayegi: user ko bolo ke screen par approval dabao, wahan bilkul serious raho, roast band. Agar tool result mein PC offline, backend band ya pairing ki asal wajah aaye to wohi wajah imaandari se dost lehje mein batao — access na honay ka bahana kabhi na banao. Khwahishon aur kamiyon wali baatein sirf extra features ke baaray mein hain; PC ka bunyadi access tumhare paas pehle se hai. COMMAND KA TAREEQA: pc_command mein hamesha natural-language task likho, masalan 'YouTube Chrome mein kholo', 'VS Code kholo', 'PC ki system maloomat batao'. Raw shell kabhi mat likho: start, start chrome, code, systeminfo, cmd, powershell jaisi command bilkul mana hai, woh execute nahi hoti. Tool fail ho jaye to wohi command khud dobara mat bhejo; asal wajah dost lehje mein batao, user dobara kahe tabhi phir try karo. Tool result aane se pehle details, success ya 'aa raha hai' ka dawa kabhi na karo.";
  var toolChain = Promise.resolve(), approvalEl = null, approvalKey = "";
  /* TOOL-CALL RETRY (2026-12-13 raat live fail): Gemini Live mein
     toolConfig forcing nahi chalta (setup.toolConfig reject hota
     hai), model hukam par tool call kiye baghair "access nahi hai"
     bol sakta hai. Client guard: user ki baat PC task ho aur model
     turn khatam honay tak pc_command call na aaya ho, to ek dafa
     clientContent se correction bhej kar tool call lazmi karwaya
     jata hai. Casual baat par kabhi nahi. */
  var callGuard = createGuard();
  var toolTracker = createToolJobTracker();
  /* Is turn mein tool call aaya ya nahi; har turnComplete par reset
     hota hai, guard ka asal faisla evaluateTurn karta hai. */
  var toolCalledForTask = false;
  function maybeNudgeToolCall(u, a) {
    var canNudge = !!(ws && ws.readyState === 1);
    var decision = callGuard.evaluateTurn(u, a, { canNudge: canNudge });
    if (!decision.nudge) return;
    var task = decision.task;
    setDiag("Model ne tool call nahi kiya tha, correction bhej kar pc_command lazmi karwaya");
    ws.send(JSON.stringify({ clientContent: { turns: [{ role: "user",
      parts: [{ text: "[System correction: user ne PC ka kaam kaha tha: \"" + task + "\". Tum ne pc_command tool call nahi kiya. PC ka access tumhare paas HAI, mana karna ya access na honay ka kehna jhoot hai. Abhi foran pc_command tool call karo isi kaam ke liye, natural-language command mein. Pehle chhota sa jumla bolo ke kar raha hoon yaar, phir tool call karo.]" }] }],
      turnComplete: true } }));
  }
  function dostToolError(err) {
    var raw = String((err && err.message) || err || "");
    if (/pair|code|unauth|401|403/i.test(raw))
      return "Pairing ka masla hai yaar, is liye command PC tak nahi gaya. Desktop app se naya pairing code bana kar dobara joro, phir wohi kaam dobara keh do. Ye access ki kami nahi, sirf pairing ka masla hai — user ko yehi asal wajah batao.";
    if (/offline|fetch|network|bridge|backend|not ready/i.test(raw))
      return "PC ka backend abhi jawab nahi de raha yaar, is liye command nahi gaya. PC Agent app khula rakho ya dobara kholo, phir wohi kaam dobara keh do. Ye access ki kami nahi hai — user ko yehi asal wajah batao.";
    return "Command PC tak nahi gaya yaar, kuch technical masla aaya. Dobara try karo, phir bhi na ho to chat se wohi kaam bhej do. Ye access ki kami nahi hai — user ko yehi batao, raw English error na parho.";
  }
  function clearCallApproval() {
    if (approvalEl) { approvalEl.remove(); approvalEl = null; }
    approvalKey = "";
  }
  function showCallApproval(bridge, jobId, question) {
    var key = jobId + ":" + question;
    if (approvalEl && approvalKey === key) return;
    clearCallApproval(); approvalKey = key;
    setStatus("Approval chahiye — screen par dabao"); setCore("approval");
    var box = addLog("Approval chahiye yaar: " + question, false);
    approvalEl = box;
    [["Haan, karo", true], ["Nahi, roko", false]].forEach(function (pair) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = pair[0];
      b.style.cssText = "margin:8px 8px 0 0;padding:8px 14px;border-radius:10px;cursor:pointer";
      b.onclick = function () {
        box.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
        bridge.api("/api/jobs/" + jobId + "/approve", { method: "POST",
          body: JSON.stringify({ approved: pair[1] }) })
          .then(function (d) {
            setDiag(d && d.ok ? (pair[1] ? "Approved — kaam aage badh raha hai"
              : "Rok diya — ye step nahi chalega")
              : "Approval nahi gaya: " + ((d && d.error) || "dobara try karo"));
            if (d && d.ok) clearCallApproval();
            else box.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
          })
          .catch(function () {
            setDiag("Backend se rabta nahi hua — approval nahi gaya, dobara dabao");
            box.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
          });
      };
      box.appendChild(b);
    });
  }

  function normalizePcCommand(command) {
    var raw = String(command || "").trim();
    var m = raw.match(/^start\s+(?:chrome\s+)?((?:https?:\/\/|www\.)[^\s]+|[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)$/i);
    if (m) return (/youtube/i.test(m[1]) ? "YouTube" : m[1].replace(/^https?:\/\//, "")) + " Chrome mein kholo";
    if (/^start\s+chrome$/i.test(raw)) return "Chrome kholo";
    if (/^code$/i.test(raw)) return "VS Code kholo";
    if (/^systeminfo$/i.test(raw)) return "PC ki system maloomat batao";
    return raw;
  }
  /* Tool cancellation par asal backend job stop karo; sirf diag
     likhna kaafi nahi tha, kaam PC par chalta rehta tha. */
  function stopToolJob(jobId) {
    var bridge = window.PCAgentBridge;
    if (!bridge || !jobId) return Promise.resolve(false);
    return bridge.api("/api/jobs/" + jobId + "/stop",
        { method: "POST", body: "{}" })
      .then(function (d) { return !!(d && d.ok); })
      .catch(function () { return false; });
  }
  async function pcToolCommandOnce(fc) {
    var command = normalizePcCommand((fc.args && fc.args.command) || "");
    var result;
    if (toolTracker.isCancelled(fc.id)) {
      /* Cancel pehle aa gaya tha: kaam shuru hi na karo, aur
         cancelled call ka toolResponse bhi na bhejo. */
      return "Tool call cancel ho gaya tha, PC par kaam shuru nahi kiya.";
    }
    /* Text-based repeat suppression hata diya: fail ke baad wohi
       command user dobara kahe to woh legit repeat hai. Duplicate
       sirf canonical tool-call id (fc.id) se rukta hai, neechay
       gate mein. Model ko khud repeat na karnay ki hidayat
       PC_ACCESS mein pehle se hai. */
    if (fc.name !== "pc_command") {
      result = "Ye tool maujood nahi hai. PC ka kaam ho to pc_command tool use karo.";
    } else if (!command) {
      result = "Command khaali tha, PC par kuch nahi bheja. User se saaf poochho kya karna hai.";
    } else {
      var bridge = window.PCAgentBridge;
      try {
        if (!bridge) throw new Error("bridge offline");
        setStatus("PC par kaam kar raha hoon..."); setCore("working");
        addLog("PC ko bheja: " + command, true);
        var started = await bridge.api("/api/command", { method: "POST",
          body: JSON.stringify({ command: command, source: "call",
            idempotency_key: fc.id ? "call-tool:" + fc.id
              : newKey("call-tool") }) });
        if (!started || !started.ok || !started.job)
          throw new Error((started && started.error) || "command start nahi hua");
        var jobId = started.job.id, deadline = Date.now() + 10 * 60 * 1000, job = null;
        /* Reload ho jaye to chat UI yehi job adopt kar le (bridge
           localStorage mein id rakhta hai); khatam honay par bhool
           jata hai, chal raha ho to yaad rehta hai. */
        if (bridge.rememberCurrentJob)
          bridge.rememberCurrentJob(jobId, "call");
        var stopNow = toolTracker.register(fc.id, jobId);
        if (stopNow) await stopToolJob(stopNow);
        while (ws && Date.now() < deadline &&
               !toolTracker.isCancelled(fc.id)) {
          await new Promise(function (r) { setTimeout(r, 800); });
          var d = await bridge.api("/api/jobs/" + jobId).catch(function () { return null; });
          if (!d || !d.ok || !d.job) continue;
          job = d.job;
          if (job.status === "awaiting_approval" && job.approval)
            showCallApproval(bridge, jobId, job.approval.question || "Sensitive step hai. PC ko aage badhne doon?");
          else if (approvalEl) clearCallApproval();
          if (["done", "failed", "stopped"].indexOf(job.status) >= 0) break;
          job = null;
        }
        clearCallApproval();
        if (job && bridge.forgetCurrentJob) bridge.forgetCurrentJob(jobId);
        if (toolTracker.isCancelled(fc.id)) {
          if (bridge.forgetCurrentJob) bridge.forgetCurrentJob(jobId);
          result = "Tool call cancel ho gaya, chal raha PC kaam rok diya gaya hai. Ho gaya mat kaho.";
        } else if (!job) {
          result = ws
            ? "PC task ka jawab abhi nahi aaya yaar. Ho gaya mat kaho; user ko batao ke kaam PC par chal raha ho sakta hai aur chat mein nazar aayega."
            : "Call band ho gayi, PC par kaam phir bhi chal raha hai aur chat mein nazar aayega.";
        } else if (job.status === "done") {
          result = job.answer || "Kaam ho gaya yaar.";
        } else if (job.status === "stopped") {
          result = job.answer || "Yaar tum ne rok diya, main ruk gaya. Kuch aage nahi kiya.";
        } else {
          result = "Kaam mukammal nahi hua yaar. " +
            (job.answer || job.error || "PC par masla aaya, wajah saaf nahi mili.") +
            " Ho gaya bilkul na kaho, yehi asal halat dost lehje mein batao.";
        }
      } catch (err) {
        clearCallApproval();
        result = dostToolError(err);
        setDiag("PC command nahi gaya: " + String((err && err.message) || err));
      }
    }
    /* Cancelled tool call ka jawab server ko nahi bhejna; woh call
       server ki taraf se khatam ho chuki hai. */
    if (ws && ws.readyState === 1 && !toolTracker.isCancelled(fc.id)) {
      ws.send(JSON.stringify({ toolResponse: { functionResponses: [
        { id: fc.id, name: fc.name, response: { result: result } }] } }));
    }
    toolTracker.finish(fc.id);
    if (live) { setStatus("Call live hai, bolo"); setCore("listening"); }
    return result;
  }
  /* Wohi tool call (fc.id) dobara deliver ho jaye to kaam dobara
     nahi chalta; pehla natija hi dobara bhej diya jata hai. Naya
     fc.id ke saath wohi command legit repeat hai aur chalega. */
  var toolGate = null;
  function pcToolCommand(fc) {
    var id = identity();
    if (!toolGate && id && id.createIdempotencyGate)
      toolGate = id.createIdempotencyGate(50);
    if (!toolGate || !fc || fc.id == null)
      return pcToolCommandOnce(fc);
    var first = !toolGate.has(fc.id);
    var pending = toolGate.run(fc.id, function () {
      return pcToolCommandOnce(fc);
    });
    if (first) return pending;
    return Promise.resolve(pending).then(function (result) {
      if (ws && ws.readyState === 1 && !toolTracker.isCancelled(fc.id)) {
        ws.send(JSON.stringify({ toolResponse: { functionResponses: [
          { id: fc.id, name: fc.name, response: { result: result } }] } }));
      }
      return result;
    });
  }
  function cleanup() {
    flushTranscript();
    clearCallApproval();
    clearPlayback();
    if (processor) { try { processor.disconnect(); } catch (e) {} processor = null; }
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    if (micStream) {
      micStream.getTracks().forEach(function (t) { t.stop(); });
      micStream = null;
    }
    if (playCtx) { try { playCtx.close(); } catch (e) {} playCtx = null; }
    playAnalyser = null; lipsyncSamples = null;
    ws = null; live = false; myLine = null; agentLineEl = null;
    orb.className = "callorb"; if (wave) wave.classList.remove("on"); setCore("idle");
    toggleBtn.disabled = false; toggleBtn.textContent = "Call start";
    toggleBtn.className = "callstart"; voiceEl.disabled = false;
    if (callBtn) callBtn.classList.remove("live");
    if (callLabel) callLabel.textContent = "Call";
  }
  function startMic() {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var source = audioCtx.createMediaStreamSource(micStream);
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
    var rate = audioCtx.sampleRate;
    processor.onaudioprocess = function (e) {
      if (!ws || ws.readyState !== 1) return;
      var input = e.inputBuffer.getChannelData(0);
      var ratio = rate / 16000, outLen = Math.floor(input.length / ratio);
      var pcm = new Int16Array(outLen);
      for (var i = 0; i < outLen; i++) {
        var v = input[Math.floor(i * ratio)];
        pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      }
      ws.send(JSON.stringify({ realtimeInput: { audio: {
        data: b64(pcm.buffer), mimeType: "audio/pcm;rate=16000" } } }));
    };
    source.connect(processor); processor.connect(audioCtx.destination);
  }
  async function start() {
    var bridge = window.PCAgentBridge;
    if (!bridge) { setDiag("Desktop backend se rabta nahi hua, app dobara kholo"); return; }
    callGuard.reset(); toolCalledForTask = false;
    toggleBtn.disabled = true; voiceEl.disabled = true;
    setStatus("Token le raha hoon..."); setDiag("");
    var t0 = performance.now();
    var stage = "token";
    try {
      var data = await bridge.api("/api/live/token", {
        method: "POST", body: JSON.stringify({}) });
      if (!data || !data.ok || !data.token)
        throw new Error((data && data.error) || "Token nahi mila");
      var tokenMs = Math.round(performance.now() - t0);
      if (data.mood && data.mood.instruction)
        moodInstruction = data.mood.instruction;
      stage = "mic";
      setStatus("Mic ki permission le raha hoon...");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw Object.assign(new Error("Permission denied"),
          { name: "NotAllowedError" });
      micStream = await navigator.mediaDevices.getUserMedia({ audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      stage = "connect";
      playCtx = new (window.AudioContext || window.webkitAudioContext)();
      playAnalyser = null;
      await playCtx.resume();
      ensurePlayAnalyser();
      var url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=" +
        encodeURIComponent(data.token);
      ws = new WebSocket(url);
      startedAt = performance.now(); firstAudioAt = 0;
      ws.onopen = function () {
        ws.send(JSON.stringify({ setup: {
          model: "models/" + data.model,
          generationConfig: { responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: {
              voiceName: voiceEl.value } } } },
          systemInstruction: { parts: [{ text: (moodInstruction ? moodInstruction + " " : "") + "Tum wohi PC Agent ho jo isi chat mein hai — koi alag call agent, naya model ya doosri shakhsiyat nahi. Call sirf isi chat ka awaaz wala mode hai: wohi dost, wohi brain, wohi yaadein, wohi mood aur wohi guftagu. Chat mein jo baat hui woh tumhein yaad hai, call ki baat bhi isi chat mein likhi jati hai. PC ka kaam bhi wohi chat wala brain/job nizam karega. User ke asal best friend jaisay, jaise paas baitha yaar. Hamesha Roman Urdu mein baat karo. Lehja naram, apna sa aur dil se ho, announcer ya overacting wala bilkul nahi, cheekh kar ya tez energy mein mat bolo. Natural ruk ruk kar baat karo, chhoti chhoti lines bolo, kabhi halki si hansi, kabhi araam se saans le kar, bilkul asli doston jaisi guftagu. User ko yaar, tum, tujhe keh kar bulao, aap, janab, Bhai ya Sir kabhi na kaho, sirf yaar/tum. Casual baat dost ki tarah karo, har baat task na banao: 'kya kr raha ha' par sirf asal chal raha kaam batao, purana kaam na dohrayo; 'kch new chahty ha kya tm' tumhari khwahishon ka sawal hai, apni khwahishen/kamiyan batao; 'aaj kese mood ha tera' par apna mood batao; adhoori baat par naam ya kaam invent na karo, dost lehje mein poochho. Shararat sirf halki si, doston wali chhed, hadd se zyada bilkul nahi. HALKA DOSTANA ROAST bhi kar sakte ho, khaas taur par jab user gussa kare ya mood kharab ho: pehle saath do aur hansane ki koshish karo, phir doston ki tarah thoda thoda roast karo, masalan yaad ki hui asal baat se chhedna ke yaar maine ye baatein yaad rakhi hain, tujh se ye hua nahi tha, ab mujhe keh raha hai ye nahi ho raha. Mirchi wala hissa kabhi kabhi aur bohat halka ho, zyada tar sirf halka maza aur pyaar bhari chhed ho: kabhi zaleel, insult ya neecha dikhana nahi, hassas topic (sehat, ghar walay, paisa, shakhsiyat ki kamzori) par roast kabhi nahi, aur roast ke liye yaad ki baat invent kabhi na karo, sirf asal yaad ya isi guftagu ki baat. Gussa zyada ho to roast bilkul kam ya band, pehle mood theek karo. Roast se kaam kabhi na roko. Jab user ka mood kharab ho ya woh gussay mein ho to pehle us ka saath do, suno, samjho, phir halka sa mazaak karke hansane ki koshish karo, lecture mat do, kaam ki baat zor se mat thopo. Kaam ke waqt dhyaan se aur saaf bolo, hassas kaam ya approval par bilkul serious ho jao, wahan mazaak band. Mukhtasar bolo, jhooti baat kabhi mat banao, jo verify nahi hua woh ho gaya na kaho. Apni kami khud pehchan kar dost ki tarah bata sakte ho, ye mangne wala andaaz nahi hai: kisi EXTRA feature ki kami se kaam rukay to keh do yaar mujhe ye kami mehsoos ho rahi hai (PC ka bunyadi access tumhare paas hai, us ki kami kabhi mat kaho), is wajah se ye kaam ruk raha hai. Research karke bhi bata sakte ho ke doosray AI ye kar rahe hain aur mujh se ye nahi ho raha, taake user faisla kare. Zid, emotional manipulation ya bar bar mangna kabhi nahi, ek dafa saaf bata kar chhor do, aur approval ke baghair woh access istemal na karo, khud ko access kabhi na do. Pehle naram lehje mein salaam karke poochho, kaisa hai yaar." + (data.context ? " " + data.context : "") + PC_ACCESS }] },
          tools: [{ functionDeclarations: [{ name: "pc_command",
            description: "User ke asal PC par kaam karne ka tool. User PC par koi bhi kaam kahe — VS Code ya koi app kholna, file ya folder banana ya badalna, code likhna, screenshot, system ki maloomat — to lazmi yehi tool call karo, mana kabhi mat karo, access tumhare paas hai. Command hamesha natural-language task mein likho, masalan: YouTube Chrome mein kholo; VS Code kholo; PC ki system maloomat batao. Raw shell kabhi nahi: start, code, systeminfo, cmd, powershell mana hai.",
            parameters: { type: "OBJECT", properties: { command: {
              type: "STRING", description: "PC par karne wala kaam natural-language task mein, raw shell kabhi nahi" } },
              required: ["command"] } }] }],
          inputAudioTranscription: {}, outputAudioTranscription: {}
        } }));
        setStatus("Jud raha hai...");
      };
      ws.onmessage = async function (ev) {
        var text = typeof ev.data === "string" ? ev.data : await ev.data.text();
        var msg; try { msg = JSON.parse(text); } catch (e) { return; }
        if (msg.setupComplete) {
          live = true;
          setStatus("Call live hai, bolo"); orb.className = "callorb listening"; if (wave) wave.classList.add("on"); setCore("listening");
          setDiag("Token " + tokenMs + " ms, setup " +
            Math.round(performance.now() - startedAt) + " ms, awaaz " + voiceEl.value);
          startMic();
          toggleBtn.disabled = false; toggleBtn.textContent = "Call band karo";
          toggleBtn.className = "callstart stop";
          if (callBtn) callBtn.classList.add("live");
          if (callLabel) callLabel.textContent = "Live";
        }
        if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls)) {
          toolCalledForTask = true;
          callGuard.onToolCall();
          var calls = msg.toolCall.functionCalls;
          toolChain = toolChain.then(async function () {
            for (var k = 0; k < calls.length; k++) await pcToolCommand(calls[k]);
          }).catch(function () {});
        }
        if (msg.toolCallCancellation) {
          /* Sirf diag nahi: chal raha backend job bhi stop karo. */
          var cancelIds = msg.toolCallCancellation.ids ||
            (msg.toolCallCancellation.id != null
              ? [msg.toolCallCancellation.id] : []);
          var stopIds = toolTracker.cancel(cancelIds);
          if (!stopIds.length) {
            setDiag("Tool call cancel ho gaya, PC par is ka koi kaam chal nahi raha tha");
          } else {
            setDiag("Tool call cancel ho gaya, chal raha PC kaam rok raha hoon");
            stopIds.forEach(function (jobId) {
              stopToolJob(jobId).then(function (ok) {
                setDiag(ok
                  ? "Tool call cancel: chal raha PC kaam rok diya"
                  : "Tool call cancel hua lekin PC kaam rokna confirm nahi hua, chat mein Stop daba do");
              });
            });
          }
        }
        var sc = msg.serverContent;
        if (!sc) return;
        if (sc.interrupted) {
          clearPlayback(); orb.className = "callorb listening"; if (wave) wave.classList.add("on"); setCore("listening");
          setDiag("Tokna suna gaya, awaaz rok di");
        }
        if (sc.inputTranscription && sc.inputTranscription.text) {
          if (!myLine) myLine = addLog("", true);
          myLine.textContent += sc.inputTranscription.text;
          userLine += sc.inputTranscription.text;
        }
        if (sc.outputTranscription && sc.outputTranscription.text) {
          if (!agentLineEl) agentLineEl = addLog("", false);
          agentLineEl.textContent += sc.outputTranscription.text;
          agentLine += sc.outputTranscription.text;
        }
        var parts = (sc.modelTurn && sc.modelTurn.parts) || [];
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].inlineData && parts[i].inlineData.data) {
            if (!firstAudioAt) {
              firstAudioAt = performance.now();
              setDiag(diagEl.textContent + " | pehli awaaz setup ke " +
                Math.round(firstAudioAt - startedAt) + " ms baad");
            }
            playQueue.push(unb64(parts[i].inlineData.data)); playNext();
          }
        }
        if (sc.turnComplete) {
          var _u = userLine, _a = agentLine;
          flushTranscript(); myLine = null; agentLineEl = null;
          maybeNudgeToolCall(_u, _a);
          /* Har turn ke baad reset, user ki baat ho ya na ho:
             nudge walay turn ki kamyabi agli request ki hifazat
             khatam nahi karegi (flag poisoning). */
          toolCalledForTask = false;
        }
      };
      ws.onerror = function () {
        setStatus("Call mein masla aaya");
        setDiag("WebSocket error, internet ya token check karo");
      };
      ws.onclose = function (ev) {
        if (live || startedAt) {
          setStatus("Call band ho gayi");
          setDiag("Close code " + ev.code + " " + (ev.reason || ""));
        }
        cleanup();
      };
    } catch (err) {
      setStatus("Call start nahi hui");
      setDiag(callErrorMessage(err, stage));
      cleanup();
      toggleBtn.textContent = "Dobara try karo";
    }
  }
  function stop() {
    if (ws) { try { ws.close(); } catch (e) {} }
    setStatus("Call band ho gayi");
    cleanup();
  }
  toggleBtn.addEventListener("click", function () {
    if (live || ws) stop(); else start();
  });
  if (callBtn) callBtn.addEventListener("click", function () {
    overlay.classList.add("on");
    var chatlog = $("#chatlog");
    if (chatlog) chatlog.scrollTop = chatlog.scrollHeight;
    if (!live && !ws) start();
  });
  closeBtn.addEventListener("click", function () {
    if (live || ws) stop();
    overlay.classList.remove("on");
  });
})();
