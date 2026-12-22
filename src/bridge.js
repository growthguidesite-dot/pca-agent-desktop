/* PC Agent bridge: real data instead of preview demo values.
   Talks only to the local backend sidecar started by the Tauri shell.
   The shell picks a free port + per-launch token and hands both to this
   page via the get_bridge_info command; the fixed port below is only a
   dev fallback when the page runs outside Tauri. If the backend is
   unreachable the UI says OFFLINE honestly instead of inventing readings. */
(function () {
  "use strict";
  /* Canonical message identity (Phase 1, 2026-12-13 audit).
     Duplicate ki pehchan TEXT se nahi hoti: wohi baat dobara kehna
     (legit repeat) dabna nahi chahiye, aur wohi message PC/Phone/
     call se alag source/kind ke saath aaye to duplicate bhi nahi
     banna chahiye. Pehchan sirf canonical id / idempotency key se
     hai. Ek message kai pehchanen le kar aa sakta hai (ref,
     server_id, canonical_id...); koi ek bhi pehle dekhi hui se mil
     jaye to wohi message hai. Jis message ki koi pehchan hi nahi,
     woh kabhi duplicate nahi maana jata.
     Interface (backend/Worker taraf ke liye): desktop har nayi
     baat ke saath idempotency_key bhejta hai; history refs usi se
     banein, maslan "<key>:user" aur "<key>:agent", aur conversation
     rows mein wohi ref (ya canonical_id/idempotency_key field)
     wapas aaye. Tab cross-source duplicate yahan pakka rukega. */
  var identityCounter = 0;
  function newIdempotencyKey(prefix) {
    identityCounter += 1;
    var rand = "";
    try {
      if (typeof crypto !== "undefined" && crypto.randomUUID)
        rand = crypto.randomUUID();
    } catch (e) {}
    if (!rand)
      rand = Date.now().toString(36) + "-" + identityCounter.toString(36) +
        "-" + Math.floor(Math.random() * 0xffffffff).toString(36);
    return String(prefix || "msg") + ":" + rand;
  }
  function canonicalKeys(m) {
    var keys = [];
    if (!m || typeof m !== "object") return keys;
    ["canonical_id", "idempotency_key", "message_id", "ref"].forEach(
      function (field) {
        var v = m[field];
        if (v != null && String(v).trim())
          keys.push(field + ":" + String(v).trim());
      });
    /* ref "server:<id>" aur server_id <id> ek hi pehchan hain:
       server sync copy aur local synced copy yahin milti hain. */
    var ref = m.ref != null ? String(m.ref).trim() : "";
    var serverRef = ref.match(/^server:(\d+)$/);
    if (serverRef) keys.push("server_id:" + serverRef[1]);
    if (m.server_id != null && String(m.server_id).trim())
      keys.push("server_id:" + String(m.server_id).trim());
    /* Local row id: wohi row list mein dobara aaye to pakda jaye.
       Alag copies ke local id alag hotay hain, is liye is se koi
       legit message kabhi nahi dabta. */
    if (m.id != null && String(m.id).trim())
      keys.push("row_id:" + String(m.id).trim());
    return keys;
  }
  function dedupeMessages(msgs) {
    var seen = {}, out = [];
    (msgs || []).forEach(function (m) {
      var keys = canonicalKeys(m);
      var dup = keys.some(function (k) { return seen[k]; });
      if (dup) return;
      keys.forEach(function (k) { seen[k] = true; });
      out.push(m);
    });
    return out;
  }
  /* Tool-call idempotency gate: wohi canonical tool call id dobara
     aaye to kaam dobara nahi chalta, pehla natija wapas milta hai.
     Alag id ke saath wohi command legit repeat hai, chalegi. Id na
     ho to gate kuch nahi rokta (text se pehchan kabhi nahi). */
  function createIdempotencyGate(limit) {
    var cache = {}, order = [], max = limit || 50;
    return {
      run: function (id, fn) {
        if (id == null || String(id) === "") return fn();
        var key = String(id);
        if (Object.prototype.hasOwnProperty.call(cache, key))
          return cache[key];
        var result = fn();
        cache[key] = result;
        order.push(key);
        while (order.length > max) delete cache[order.shift()];
        return result;
      },
      has: function (id) {
        return id != null &&
          Object.prototype.hasOwnProperty.call(cache, String(id));
      }
    };
  }
  var PCAgentIdentity = {
    newIdempotencyKey: newIdempotencyKey,
    canonicalKeys: canonicalKeys,
    dedupeMessages: dedupeMessages,
    createIdempotencyGate: createIdempotencyGate
  };
  if (typeof window !== "undefined") window.PCAgentIdentity = PCAgentIdentity;
  /* UI state core (pure hisa, audit 2026-12-22 Raasta 1): har fetch
     par timeout, backend restart ke baad 404 unknown job ki pehchan,
     reload par chal raha job adopt karne ka chunao, aur stored job
     id ki shakal. DOM ke baghair node mein test hota hai. */
  function fetchWithTimeout(fetchFn, url, opts, timeoutMs) {
    opts = opts || {};
    var ms = timeoutMs > 0 ? timeoutMs : 20000;
    if (typeof AbortController === "undefined") return fetchFn(url, opts);
    var controller = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true; controller.abort();
    }, ms);
    var callerSignal = opts.signal || null;
    function onCallerAbort() { controller.abort(); }
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort();
      else if (callerSignal.addEventListener)
        callerSignal.addEventListener("abort", onCallerAbort);
    }
    var fetchOpts = Object.assign({}, opts, { signal: controller.signal });
    function cleanup() {
      clearTimeout(timer);
      if (callerSignal && callerSignal.removeEventListener)
        callerSignal.removeEventListener("abort", onCallerAbort);
    }
    return Promise.resolve()
      .then(function () { return fetchFn(url, fetchOpts); })
      .then(function (r) { cleanup(); return r; }, function (e) {
        cleanup();
        if (timedOut) {
          var err = new Error("request timeout (" + ms + "ms)");
          err.name = "TimeoutError"; err.code = "timeout";
          throw err;
        }
        throw e;
      });
  }
  var ACTIVE_JOB_STATUSES = ["queued", "running", "awaiting_approval"];
  function isActiveJobStatus(status) {
    return ACTIVE_JOB_STATUSES.indexOf(status) >= 0;
  }
  function isUnknownJobResponse(d) {
    return !!d && d.ok === false &&
      (d._httpStatus === 404 || d.error === "unknown job");
  }
  /* Discover chunao: chal raha (active) kaam sab se pehle, lekin
     call wala job periodic discover adopt nahi karta (call UI usay
     khud dikhati hai; reload par stored id se adopt hota hai).
     Phone ka khatam shuda unseen job purane rawaiye ki tarah ek
     dafa dikhta hai. Khatam shuda laptop job adopt nahi hota —
     woh stored id se sirf ek dafa wapas aata hai. */
  function pickAdoptableJob(jobs, seenRemoteJobs) {
    var list = (jobs || []).filter(function (j) {
      return j && j.id != null;
    });
    var i, job;
    for (i = list.length - 1; i >= 0; i--) {
      job = list[i];
      if (isActiveJobStatus(job.status) && job.source !== "call")
        return job;
    }
    for (i = list.length - 1; i >= 0; i--) {
      job = list[i];
      if (job.source === "remote-phone" &&
          !(seenRemoteJobs && seenRemoteJobs[job.id])) return job;
    }
    return null;
  }
  function serializeStoredJob(id, savedAt, source) {
    var out = { id: String(id), savedAt: savedAt || Date.now() };
    if (source) out.source = String(source);
    return JSON.stringify(out);
  }
  function parseStoredJob(raw) {
    if (!raw) return null;
    try {
      var d = JSON.parse(raw);
      if (!d || d.id == null || String(d.id) === "") return null;
      var out = { id: String(d.id), savedAt: d.savedAt || 0 };
      if (d.source) out.source = String(d.source);
      return out;
    } catch (e) { return null; }
  }
  var PCAgentBridgeCore = {
    fetchWithTimeout: fetchWithTimeout,
    isActiveJobStatus: isActiveJobStatus,
    isUnknownJobResponse: isUnknownJobResponse,
    pickAdoptableJob: pickAdoptableJob,
    serializeStoredJob: serializeStoredJob,
    parseStoredJob: parseStoredJob
  };
  if (typeof window !== "undefined")
    window.PCAgentBridgeCore = PCAgentBridgeCore;
  /* Headless behavior tests (node) ke liye: DOM na ho to sirf pure
     identity/core hisa de kar ruk jao, poori UI chalane ki koshish nahi. */
  if (typeof document === "undefined") {
    if (typeof globalThis !== "undefined") {
      globalThis.PCAgentIdentity = PCAgentIdentity;
      globalThis.PCAgentBridgeCore = PCAgentBridgeCore;
    }
    return;
  }
  var BASE = "http://127.0.0.1:47831";
  var bridgeToken = "";
  /* v0.2.6 live defect (2026-12-13): app OFFLINE dikhati rahi.
     Purana discover sirf ek dafa, 10 second tak koshish karta tha;
     backend dair se uthe (PyInstaller onefile + antivirus scan)
     ya crash ke baad dobara uthe to BASE purane ghalat port par
     atka rehta tha aur asal wajah (info.error) phenk di jati thi.
     Ab: wajah yaad rakho, aur har fail par throttled rediscover
     karo taake backend jab bhi uthe, UI khud jud jaye. */
  var bridgeError = "";
  var bridgeFound = false;
  var lastDiscoverAt = 0;
  function discover(attempt) {
    var invoke = window.__TAURI__ && window.__TAURI__.core &&
      window.__TAURI__.core.invoke;
    if (!invoke) return Promise.resolve(false);
    lastDiscoverAt = Date.now();
    return invoke("get_bridge_info").then(function (info) {
      if (info && info.port) {
        BASE = "http://127.0.0.1:" + info.port;
        bridgeToken = info.token || "";
        bridgeError = "";
        bridgeFound = true;
        return true;
      }
      bridgeFound = false;
      if (info && info.error) bridgeError = String(info.error);
      if (attempt < 40) return new Promise(function (res) {
        setTimeout(function () { res(discover(attempt + 1)); }, 250);
      });
      if (!bridgeError)
        bridgeError = "Backend abhi start nahi hua, intezar kar raha hoon";
      return false;
    }).catch(function (e) {
      bridgeFound = false;
      bridgeError = "Desktop shell se backend ki maloomat nahi mili: " +
        (e && e.message ? e.message : e);
      return false;
    });
  }
  var bridgeReady = discover(0);
  /* Fail ke baad dobara dhoondo, lekin har poll par nahi: 3s throttle.
     Backend restart ho to naya port yahin se mil jayega. */
  function rediscover() {
    if (Date.now() - lastDiscoverAt < 3000) return bridgeReady;
    bridgeReady = discover(40);
    return bridgeReady;
  }
  var $ = function (s) { return document.querySelector(s); };
  var CIRC = 169.6, LIMITS = { cpu: 80, ram: 85, disk: 90 };
  var online = false, currentJob = null, pollTimer = null, seenEvents = 0;
  var seenRemoteJobs = {};

  /* Har fetch par timeout (AbortController): pehle koi timeout nahi
     tha, submit atak jaye to input kho jata tha aur Stop bhi nahi
     chalta tha. Default 20s; sust kaam (transcription, wishes
     review) apna timeoutMs dete hain, tez poll chhota. Timeout ya
     caller-abort par backend gira sabit nahi hota, is liye woh
     rediscover nahi chalata. */
  function api(path, opts) {
    opts = opts || {};
    var timeoutMs = opts.timeoutMs;
    delete opts.timeoutMs;
    if (!timeoutMs) {
      /* Tez poll chhota timeout taake atakti request agli poll ke
         upar na charhay; baqi sab default 20s. */
      if (path === "/api/system") timeoutMs = 5000;
      else if (path === "/api/quota" || path.indexOf("/api/jobs/") === 0)
        timeoutMs = 10000;
      else if (path === "/api/live/token") timeoutMs = 30000;
    }
    var ready = bridgeFound ? bridgeReady : rediscover();
    return ready.then(function () {
      opts.headers = Object.assign({ "Content-Type": "application/json",
        "X-PC-Agent-Bridge": "1", "X-PC-Agent-Token": bridgeToken },
        opts.headers || {});
      return fetchWithTimeout(function (url, fetchOpts) {
        return fetch(url, fetchOpts).then(function (r) {
          return r.json().then(function (d) {
            d._httpStatus = r.status; return d;
          });
        });
      }, BASE + path, opts, timeoutMs || 20000).catch(function (e) {
        if (e && (e.name === "TimeoutError" || e.name === "AbortError"))
          throw e;
        /* Backend gira ya port badal gaya: agli koshish naye port
           par hogi, purane par atki nahi rahegi. */
        bridgeFound = false;
        rediscover();
        throw e;
      });
    });
  }
  /* Reload par chal raha job/approval wapas: current job ki id
     localStorage mein rehti hai (sirf id + source, command ka text
     nahi). Load par adopt hota hai; khatam honay par bhool jata
     hai. Call wala job bhi yahin yaad hota hai taake reload ke
     baad chat mein nazar aye, lekin call live ho to periodic
     discover usay beech mein adopt nahi karta. */
  var CURRENT_JOB_KEY = "pcAgentCurrentJobV1";
  function rememberCurrentJob(id, source) {
    if (id == null) return;
    try {
      localStorage.setItem(CURRENT_JOB_KEY,
        serializeStoredJob(id, Date.now(), source));
    } catch (e) {}
  }
  function forgetCurrentJob(id) {
    try {
      var stored = parseStoredJob(localStorage.getItem(CURRENT_JOB_KEY));
      if (!id || (stored && String(stored.id) === String(id)))
        localStorage.removeItem(CURRENT_JOB_KEY);
    } catch (e) {}
  }
  function readStoredJob() {
    try {
      return parseStoredJob(localStorage.getItem(CURRENT_JOB_KEY));
    } catch (e) { return null; }
  }
  function toast(msg) {
    var t = $("#toast"); if (!t) return;
    t.textContent = msg; t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 3200);
  }

  /* Stage 3: ek hi agent-state nizam. State hamesha asal event se:
     idle/listening/thinking/speaking/working/approval/done/offline.
     Orb, status label, chat header aur topbar dot sab yahin se. */
  var agentState = "idle", lastWorld = null, lastWishes = null, lastQuota = null;
  var STATE_LABELS = { idle: "Ready", listening: "Listening", thinking: "Thinking",
    speaking: "Speaking", working: "Working", approval: "Waiting for approval",
    done: "Done", offline: "Offline" };
  function setAgentState(state, label) {
    if (!STATE_LABELS[state]) state = "idle";
    agentState = state;
    document.body.setAttribute("data-agent-state", state);
    /* Phase 1 avatar: wohi asal state avatar stage ko bhi jaye. */
    document.dispatchEvent(new CustomEvent("pcagent:agent-state",
      { detail: { state: state, label: label || STATE_LABELS[state] } }));
    var orb = $("#orbwrap"); if (orb) orb.setAttribute("data-state", state);
    var txt = label || STATE_LABELS[state];
    var os = $("#orbstate"); if (os) os.innerHTML = "<b></b>";
    if (os) os.querySelector("b").textContent = txt;
    var cs = $("#chatAgentState"); if (cs) cs.textContent = txt.toUpperCase();
    /* Stage 4: Meri Duniya ke core par bhi wohi asal state label. */
    document.querySelectorAll(".wv-core-state").forEach(function (el) {
      el.textContent = txt;
    });
    /* Stage 5: typing indicator + waveform bhi asal state se.
       Waveform audio level nahi, sirf state animation hai. */
    var tl = $("#typingLabel");
    if (tl && (state === "thinking" || state === "working"))
      tl.textContent = txt + "…";
    var vw = $("#voiceWave");
    if (vw) vw.classList.toggle("on", state === "listening");
    var form = $("#cmdform");
    if (form) form.classList.toggle("listening", state === "listening");
    var cw = $("#callWave");
    if (cw) cw.classList.toggle("on",
      state === "listening" || state === "speaking");
  }
  function showTyping(show, label) {
    var row = $("#typingRow"); if (!row) return;
    row.hidden = !show;
    if (show && label) {
      var tl = $("#typingLabel"); if (tl) tl.textContent = label;
    }
    if (show) {
      var log = $("#chatlog"); if (log) log.scrollTop = log.scrollHeight;
    }
  }
  /* Stage 4: window chhupi ho to duniya ki sajawati animation ruk
     jaye (CSS body.wv-hidden se). Koi timer/loop nahi badha. */
  document.addEventListener("visibilitychange", function () {
    document.body.classList.toggle("wv-hidden",
      document.visibilityState === "hidden");
  });
  /* Stage 7: polling scheduler. Jo data sirf screen par dikhta hai
     (quota, mood, wishes, world, live status) woh window chhupi ho
     to poll nahi hota; wapas aane par ek dafa foran taza ho jata
     hai. Phone task discovery aur job poll jaan boojh kar chalte
     rehte hain taake chhupi window mein bhi approval/notification
     miss na ho. Visible haalat mein waqfa bilkul wohi purana hai. */
  var visibleTasks = [];
  function everyVisible(fn, ms) {
    visibleTasks.push(fn);
    return setInterval(function () {
      if (document.visibilityState !== "hidden") fn();
    }, ms);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") return;
    visibleTasks.forEach(function (fn) { try { fn(); } catch (e) {} });
    tickSystem(); syncConversation();
  });
  function agentBusy() {
    return ["thinking", "working", "approval", "listening", "speaking"]
      .indexOf(agentState) >= 0;
  }

  /* Windows notification (Tauri notification plugin; browser mein Web
     Notification fallback). Sirf chhota fixed Roman Urdu paigham jata
     hai, command/reply ka text nahi, hassas maloomat kabhi nahi.
     App saamne ho to toast/card hi kaafi hai, notification tab aata
     hai jab window peeche ho. Ek kaam, ek notification (dedupe). */
  var NOTIFY_MESSAGES = {
    done: "Yaar, kaam ho gaya hai. App khol kar natija dekh lo.",
    failed: "Yaar, kaam nahi ho saka. App khol kar wajah dekh lo.",
    approval: "Yaar, ek kaam ke liye tumhari approval chahiye hai.",
    wish: "Yaar, meri ek nayi khwahish hai, app mein dekh lo."
  };
  var notifiedKeys = {};
  function notifyEnabled() {
    try { return localStorage.getItem("pcAgentNotify") !== "0"; } catch (e) { return true; }
  }
  function notifyDesktop(kind, key) {
    if (!notifyEnabled() || !NOTIFY_MESSAGES[kind]) return;
    var dedupe = kind + ":" + (key || "");
    if (notifiedKeys[dedupe]) return;
    notifiedKeys[dedupe] = true;
    if (document.visibilityState !== "hidden" && document.hasFocus()) return;
    var invoke = window.__TAURI__ && window.__TAURI__.core &&
      window.__TAURI__.core.invoke;
    var body = NOTIFY_MESSAGES[kind];
    if (invoke) {
      invoke("plugin:notification|is_permission_granted").then(function (granted) {
        if (granted) return "granted";
        return invoke("plugin:notification|request_permission");
      }).then(function (perm) {
        if (perm === "granted" || perm === true) {
          return invoke("plugin:notification|notify",
            { options: { title: "PC Agent", body: body } });
        }
      }).catch(function () { /* notification na jaye to kaam nahi rukta */ });
    } else if (window.Notification && Notification.permission === "granted") {
      try { new Notification("PC Agent", { body: body }); } catch (e) {}
    }
  }
  var notifySwitch = $("#notifySwitch");
  function renderNotifySwitch() {
    if (!notifySwitch) return;
    notifySwitch.setAttribute("aria-checked", notifyEnabled() ? "true" : "false");
    var st = $("#notifyStatus");
    if (st) st.textContent = notifyEnabled()
      ? "Notification on hai: kaam ho jaye, fail ho ya approval chahiye ho to Windows notification ayega"
      : "Notification band hai";
  }
  if (notifySwitch) notifySwitch.addEventListener("click", function () {
    var on = !notifyEnabled();
    try { localStorage.setItem("pcAgentNotify", on ? "1" : "0"); } catch (e) {}
    renderNotifySwitch();
    toast(on ? "Notification on ho gaya" : "Notification band kar diya");
    if (on) {
      var invoke = window.__TAURI__ && window.__TAURI__.core &&
        window.__TAURI__.core.invoke;
      if (invoke) invoke("plugin:notification|request_permission").catch(function () {});
      else if (window.Notification && Notification.permission === "default") {
        Notification.requestPermission().catch(function () {});
      }
    }
  });
  renderNotifySwitch();
  function setStatus(text, ok) {
    var lbl = document.querySelector(".topbar .status .lbl");
    if (lbl) lbl.textContent = text;
    var dot = document.querySelector(".topbar .livedot");
    if (dot) dot.style.background = ok ? "" : "var(--red)";
    if (!ok && !agentBusy()) setAgentState("offline");
    if (ok && agentState === "offline") setAgentState("idle");
  }
  function setLens(key, pct) {
    var ring = document.querySelector('[data-lens="' + key + '"]');
    var num = document.querySelector('[data-num="' + key + '"]');
    if (pct == null || isNaN(pct)) {  /* unknown: show —, never a fake number */
      if (ring) ring.style.strokeDashoffset = CIRC;
      if (num) num.textContent = "—";
      return;
    }
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    if (ring) ring.style.strokeDashoffset = (CIRC * (1 - pct / 100)).toFixed(1);
    if (num) num.textContent = pct + "%";
    var lens = ring ? ring.closest(".lens") : null;
    if (lens) lens.classList.toggle("danger", pct > LIMITS[key]);
  }
  function fmtUp(s) {
    s = Math.max(0, Math.floor(s));
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), ss = s % 60;
    if (d > 0) return d + "d " + h + "h";
    if (h > 0) return h + ":" + String(m).padStart(2, "0");
    return m + ":" + String(ss).padStart(2, "0");
  }

  /* (a) real system readings every 2s while the window is visible */
  function clearSystem() {
    ["cpu", "ram", "disk"].forEach(function (k) { setLens(k, null); });
    var up = $("#uptime"); if (up) up.textContent = "—";
    var ring = document.querySelector('[data-lens="up"]');
    if (ring) ring.style.strokeDashoffset = CIRC;
  }
  var lastOfflineReason = "";
  function showOffline(reason) {
    online = false;
    setStatus("OFFLINE", false);
    clearSystem();
    /* Sirf OFFLINE nahi, asal wajah bhi, ek dafa jab wajah badle. */
    if (reason && reason !== lastOfflineReason) {
      lastOfflineReason = reason;
      toast("Offline wajah: " + reason);
      if (!agentBusy()) setAgentState("offline", "Offline — " + reason);
    }
  }
  function tickSystem() {
    if (document.visibilityState === "hidden") return;
    api("/api/system").then(function (d) {
      if (!d.ok) {
        /* Backend jawab de raha hai lekin mana kar raha hai (maslan
           403 auth/origin): ye "backend band" nahi hai, wajah alag
           hai aur wohi dikhani hai. */
        showOffline(d._httpStatus === 403
          ? "backend ne pehchan qabool nahi ki (403), app dobara kholo"
          : (d.error || ("backend error " + (d._httpStatus || ""))));
        return;
      }
      lastOfflineReason = "";
      online = true; setStatus("ONLINE", true);
      setLens("cpu", d.cpu); setLens("ram", d.ram); setLens("disk", d.disk);
      var up = $("#uptime");
      if (up) up.textContent = d.uptime_seconds == null ? "—" : fmtUp(d.uptime_seconds);
      var ring = document.querySelector('[data-lens="up"]');
      if (ring) {
        var pct = d.uptime_seconds == null ? 0 :
          Math.min(100, (d.uptime_seconds % 86400) / 864);
        ring.style.strokeDashoffset = (CIRC * (1 - pct / 100)).toFixed(1);
      }
    }).catch(function () {
      showOffline(bridgeError ||
        "backend jawab nahi de raha, khud dobara judne ki koshish jaari hai");
    });
  }
  /* (c) real quota */
  function tickQuota() {
    api("/api/quota").then(function (d) {
      var q = d && d.quota; if (!q) return;
      lastQuota = q; renderInsights();
      var used = $("#qused"); if (used) used.textContent = q.brain_requests;
      var fill = $("#qfill");
      if (fill && q.brain_limit) fill.style.width =
        Math.min(100, 100 * q.brain_requests / q.brain_limit) + "%";
    }).catch(function () { /* not configured yet — keep last value */ });
  }
  /* Is session mein call log mein pehle se dikh rahi lines ke refs:
     synced history mein wohi line dobara na dikhe (transcript
     duplicate). Reload par ye registry khaali hoti hai, tab synced
     copy hi dikhti hai. Pehchan ref se hai, text se kabhi nahi. */
  var localCallRefs = {};
  function noteLocalCallRef(ref) {
    if (ref) localCallRefs["ref:" + ref] = true;
  }
  window.PCAgentBridge = { api: api, toast: toast,
    setAgentState: setAgentState, noteLocalCallRef: noteLocalCallRef,
    rememberCurrentJob: rememberCurrentJob,
    forgetCurrentJob: forgetCurrentJob,
    identity: PCAgentIdentity };
  tickSystem(); tickQuota();
  setInterval(tickSystem, 2000);
  everyVisible(tickQuota, 15000);

  /* (b)+(e) command → live step lines → approval card → final answer only */
  function showStop(show) {
    var b = $("#btnSend"); if (!b) return;
    b.classList.toggle("stopping", !!show);
    b.type = show ? "button" : "submit";
    b.disabled = false;
    b.setAttribute("aria-label", show ? "Stop task" : "Send command");
    b.title = show ? "Stop" : "Send";
  }
  /* Chal rahi activity ki canonical pehchanen: synced history mein
     wohi message aa jaye to local bubble/report chhupa do. Text
     milanay se nahi — wohi baat dobara kehna legit hai aur us ka
     bubble purani copy ki wajah se chhupna nahi chahiye. */
  var activityUserKeys = {}, activityAgentKeys = {};
  function noteActivityJob(job, idempotencyKey) {
    if (idempotencyKey) {
      activityUserKeys["ref:" + idempotencyKey + ":user"] = true;
      activityUserKeys["idempotency_key:" + idempotencyKey] = true;
      activityAgentKeys["ref:" + idempotencyKey + ":agent"] = true;
    }
    if (job && job.uid) {
      activityUserKeys["ref:job:" + job.uid + ":user"] = true;
      activityAgentKeys["ref:job:" + job.uid + ":agent"] = true;
    }
    if (job && job.queue_id != null)
      activityUserKeys["ref:queue:" + job.queue_id + ":user"] = true;
  }
  function showActivity(command, idempotencyKey) {
    activityUserKeys = {}; activityAgentKeys = {};
    noteActivityJob(null, idempotencyKey);
    showStop(true);
    var empty = $("#chatempty"); if (empty) empty.style.display = "none";
    var act = $("#activity"); act.hidden = false; act.classList.remove("finished");
    $("#usermsg").hidden = false;
    $("#userbubble").textContent = command;
    $("#actPlan").textContent = "";
    $("#actSteps").innerHTML = "";
    $("#reportBody").textContent = "";$("#reportBody").style.display="";
    $("#stopped").classList.remove("show");
    $("#approval").classList.remove("show");
    $("#actLabel").textContent = "Thinking…";
    var ut = $("#usertime");
    if (ut) ut.textContent = new Date().toLocaleTimeString([],
      { hour: "2-digit", minute: "2-digit" });
    setAgentState("thinking");
    showTyping(true, "Thinking…");
    seenEvents = 0;
  }
  function addStepLine(text) {
    var li = document.createElement("li");
    li.className = "act-step";
    li.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="m4.5 12.5 5 5 10-11"/></svg><span></span><span class="st-time"></span>';
    li.querySelector("span").textContent = text;
    var st = li.querySelector(".st-time");
    if (st) st.textContent = new Date().toLocaleTimeString([],
      { hour: "2-digit", minute: "2-digit" });
    $("#actSteps").appendChild(li);
    $("#actLabel").textContent = text;
    showTyping(true, text);
    if (agentState !== "approval") setAgentState("working");
    var log = $("#chatlog"); log.scrollTop = log.scrollHeight;
  }
  function finishJob(job) {
    clearInterval(pollTimer); pollTimer = null; currentJob = null;
    pollInFlight = false;
    /* Khatam shuda job reload par dobara adopt na ho. Sirf wohi id
       bhoolo jo khatam hui hai; submit fail (bina id) par kisi aur
       chal rahay job ki yaad nahi mit ti. */
    if (job && job.id != null) forgetCurrentJob(job.id);
    showStop(false);
    showTyping(false);
    $("#approval").classList.remove("show");
    $("#activity").classList.add("finished"); /* step lines disappear */
    $("#reportBody").textContent = job.answer || job.error || "Done.";
    setAgentState(job.status === "done" ? "done" : (online ? "idle" : "offline"));
    setTimeout(function () {
      if (!agentBusy())
        setAgentState(online ? "idle" : "offline");
    }, 3200);
    tickQuota();
    if (job.status === "done" || job.status === "failed") {
      notifyDesktop(job.status, job.id || job.task_id || Date.now());
    }
    var log = $("#chatlog"); log.scrollTop = log.scrollHeight;
  }
  var pollInFlight = false;
  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(pollJob, 500);
  }
  function pollJob() {
    if (!currentJob || pollInFlight) return;
    var jobId = currentJob;
    pollInFlight = true;
    api("/api/jobs/" + jobId).then(function (d) {
      pollInFlight = false;
      if (currentJob !== jobId) return;
      if (!d.ok) {
        /* Backend restart ke baad job ghayab: pehle poll khamoshi se
           return kar deta tha aur UI hamesha atki rehti thi. Ab saaf
           finish, currentJob clear, ho gaya ka jhoota dawa nahi. */
        if (isUnknownJobResponse(d)) {
          finishJob({ id: jobId, status: "failed",
            answer: "Backend restart ho gaya lagta hai yaar, is kaam ki halat ab maloom nahi. Ho gaya nahi keh sakta — kaam dobara keh do, main phir se kar dun ga." });
        }
        return;
      }
      var job = d.job;
      (job.events || []).slice(seenEvents).forEach(function (ev) {
        if (ev.kind === "step") addStepLine(ev.text);
      });
      seenEvents = (job.events || []).length;
      if (job.status === "awaiting_approval" && job.approval) {
        $("#approvalText").textContent = job.approval.question;
        $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
        $("#approval").classList.add("show");
        showTyping(false);
        setAgentState("approval");
        var log2 = $("#chatlog"); if (log2) log2.scrollTop = log2.scrollHeight;
        notifyDesktop("approval", job.id + ":" + (job.approval.question || ""));
      } else {
        $("#approval").classList.remove("show");
      }
      if (["done", "failed", "stopped"].indexOf(job.status) >= 0) finishJob(job);
    }).catch(function () {
      pollInFlight = false;
      /* Transient (backend restart ka darmiyani lamha bhi): agli
         poll dobara try karegi; job asal mein ghayab ho to 404 par
         upar saaf finish ho jayega, hamesha atki nahi rahegi. */
    });
  }
  function jobLabel(job) {
    if (job.command === "__pc_agent_screen__") return "Phone se screen manga";
    if (job.source === "remote-phone") return "Phone: " + job.command;
    return job.command || "Chal raha kaam";
  }
  function adoptJob(job) {
    currentJob = job.id;
    rememberCurrentJob(job.id, job.source);
    showActivity(jobLabel(job));
    noteActivityJob(job, null);
    startPolling(); pollJob();
  }
  /* Reload adopt: stored id wala job backend se confirm karke wohi
     activity view mein wapas lao (approval card poll se khud
     aayega). 404 ho to stored id saaf karke sach batao. Backend
     abhi utha na ho to stored rakho, discover dobara try karega.
     Call live ho to call wala job beech mein adopt na karo. */
  var adoptInFlight = false;
  function adoptStoredJob() {
    if (currentJob || submitInFlight || adoptInFlight)
      return Promise.resolve(false);
    var stored = readStoredJob();
    if (!stored) return Promise.resolve(false);
    if (stored.source === "call") {
      var callLabel = $("#btnCallLabel");
      if (callLabel && callLabel.textContent === "Live")
        return Promise.resolve(false);
    }
    adoptInFlight = true;
    return api("/api/jobs/" + encodeURIComponent(stored.id))
      .then(function (d) {
        adoptInFlight = false;
        if (currentJob || submitInFlight) return false;
        if (d.ok && d.job) { adoptJob(d.job); return true; }
        if (isUnknownJobResponse(d)) {
          forgetCurrentJob(stored.id);
          toast("Pichla kaam backend restart ki wajah se nahi mila yaar, woh dobara keh do");
        }
        return false;
      }).catch(function () { adoptInFlight = false; return false; });
  }
  /* Remote-phone jobs: the phone queues commands through the Worker and
     the backend runs them, but this UI only ever polled jobs it started
     itself, so phone chat/tasks never appeared on the desktop. Discover
     them and adopt the newest unseen one into the same activity view
     (approval/stop then work from the desktop too). */
  function discoverRemoteJobs() {
    if (currentJob || submitInFlight) return;
    /* Stored job (reload wala) sab se pehle; backend load par utha
       na ho to yahin se dobara koshish hoti hai. */
    if (readStoredJob()) { adoptStoredJob(); return; }
    api("/api/jobs").then(function (d) {
      if (!d.ok || currentJob || submitInFlight) return;
      /* Chal raha laptop/phone job bhi adopt ho (reload par sirf
         phone wala nahi); chunao pickAdoptableJob karta hai. */
      var job = pickAdoptableJob(d.jobs || [], seenRemoteJobs);
      if (!job) return;
      if (job.source === "remote-phone") {
        /* Older unseen remote jobs are history; only show the newest. */
        (d.jobs || []).forEach(function (j) {
          if (j.source === "remote-phone") seenRemoteJobs[j.id] = true;
        });
      }
      adoptJob(job);
    }).catch(function () { /* backend offline; system tick reports it */ });
  }
  setInterval(discoverRemoteJobs, 2000);
  var form = $("#cmdform");
  var submitInFlight = false, submitAbort = null,
      submitStopRequested = false;
  /* Load par stored job adopt karo (reload wala chal raha
     kaam/approval wapas); backend dair se uthe to discover
     interval dobara try karta rahega. */
  adoptStoredJob();
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var input = $("#cmdinput"), v = input.value.trim();
    /* currentJob jawab ke baad set hota hai; us se pehle doosra
       Enter wohi kaam dobara bhej deta tha. In-flight guard wohi
       ek submit hai — kaam khatam honay ke baad wohi baat dobara
       bhejna legit repeat hai, woh nahi rukta. */
    if (!v || currentJob || submitInFlight) return;
    if (!online) { toast("Backend is not ready yet — wait a moment or reopen the app"); return; }
    var idempotencyKey = newIdempotencyKey("pc-chat");
    submitInFlight = true; submitStopRequested = false;
    submitAbort = typeof AbortController !== "undefined"
      ? new AbortController() : null;
    showActivity(v, idempotencyKey);
    /* Input abhi saaf nahi hota: submit atak jaye, timeout ho ya
       Stop dabay to likhi baat input mein mehfooz rehti hai. Job
       start confirm honay par hi input saaf hota hai, woh bhi tab
       jab user ne darmiyan mein kuch aur na likha ho. */
    api("/api/command", { method: "POST", timeoutMs: 15000,
        signal: submitAbort ? submitAbort.signal : undefined,
        body: JSON.stringify({
          command: v, idempotency_key: idempotencyKey, source: "pc" }) })
      .then(function (d) {
        submitInFlight = false; submitAbort = null;
        if (!d.ok) { toast(d.error || "Could not start"); finishJob({ status: "failed", answer: d.error }); return; }
        if (input.value.trim() === v) input.value = "";
        currentJob = d.job.id;
        rememberCurrentJob(d.job.id, d.job.source);
        noteActivityJob(d.job, idempotencyKey);
        startPolling(); pollJob();
        /* Submit ke darmiyan Stop dabaya tha lekin job phir bhi
           ban gaya: ab asal job ko stop karo. */
        if (submitStopRequested) {
          submitStopRequested = false;
          stopJob();
        }
      })
      .catch(function (err) {
        submitInFlight = false; submitAbort = null;
        var stopped = submitStopRequested;
        submitStopRequested = false;
        finishJob({ status: stopped ? "stopped" : "failed",
          answer: stopped
            ? "Submit rok diya yaar, tumhari likhi baat input mein mehfooz hai. Agar kaam backend tak pohanch gaya tha to woh yahan khud nazar aayega, wahan Stop daba dena."
            : (err && err.name === "TimeoutError"
              ? "Backend ne waqt par jawab nahi diya yaar, tumhari likhi baat input mein mehfooz hai. Kaam backend tak gaya ho to woh yahan khud nazar aayega; na aye to dobara bhej do."
              : "Bridge is offline. The desktop shell starts it — reopen the app. Tumhari likhi baat input mein mehfooz hai.") });
      });
  });
  $("#cmdinput").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (form.requestSubmit) form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  });
  function decide(approved) {
    if (!currentJob) { toast("Koi task approval ka wait nahi kar raha"); return; }
    $("#btnApprove").disabled = true; $("#btnReject").disabled = true;
    api("/api/jobs/" + currentJob + "/approve",
        { method: "POST", body: JSON.stringify({ approved: approved }) })
      .then(function (d) {
        if (d.ok) {
          $("#approval").classList.remove("show");
          toast(approved ? "Approved — kaam aage badh raha hai" : "Rejected — ye step nahi chalega");
          setAgentState("working");
          showTyping(true, "Working…");
        } else {
          /* e.g. 409: job no longer awaiting (already decided/stopped) */
          toast(d.error || "Approval nahi gaya — dobara try karo");
          $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
        }
        pollJob();
      })
      .catch(function () {
        toast("Bridge offline — approval nahi gaya");
        $("#btnApprove").disabled = false; $("#btnReject").disabled = false;
      });
  }
  var sendBtn = $("#btnSend");
  function stopJob() {
    /* Submit abhi atak raha hai, job id mili nahi: fetch abort
       karo. Job phir bhi ban gaya ho to submit handler ya discover
       use adopt karke Stop ka mauqa dega. */
    if (submitInFlight && !currentJob) {
      submitStopRequested = true;
      if (submitAbort) submitAbort.abort();
      toast("Rok raha hoon…");
      return;
    }
    if (!currentJob || !sendBtn) return;
    sendBtn.disabled = true;
    api("/api/jobs/" + currentJob + "/stop",
        { method: "POST", body: "{}" }).then(function (d) {
      toast(d.ok ? "Stopping…" : (d.error || "Stop failed"));
      sendBtn.disabled = false;
      pollJob();
    }).catch(function () { sendBtn.disabled = false; toast("Bridge offline"); });
  }
  if (sendBtn) sendBtn.addEventListener("click", function () {
    if (!currentJob && !submitInFlight) return; /* send mode: form submit handles it */
    stopJob();
  });
  /* Stage 5: Esc = chal raha kaam roko. Call overlay khula ho to
     Esc wahan ka hai, yahan nahi; control overlay alag window hai. */
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || (!currentJob && !submitInFlight)) return;
    var ov = $("#callOverlay");
    if (ov && ov.classList.contains("on")) return;
    e.preventDefault();
    stopJob();
  });
  /* Wired exactly once, to the real backend job. */
  $("#btnApprove").addEventListener("click", function () { decide(true); });
  $("#btnReject").addEventListener("click", function () { decide(false); });

  /* (d) push-to-talk mic → Worker STT → same command field */
  var mic = $("#micbtn"), recording = false;
  function micDown(e) {
    e.preventDefault();
    if (recording) return;
    api("/api/mic/start", { method: "POST", body: "{}" }).then(function (d) {
      if (!d.ok) { toast(d.error || "Microphone unavailable"); return; }
      recording = true; mic.classList.add("live");
      mic.setAttribute("aria-pressed", "true");
      setAgentState("listening");
    }).catch(function () { toast("Bridge offline — mic unavailable"); });
  }
  function micUp(e) {
    e.preventDefault();
    if (!recording) return;
    recording = false; mic.classList.remove("live");
    mic.setAttribute("aria-pressed", "false");
    setAgentState("thinking", "Transcribing");
    api("/api/mic/stop", { method: "POST", body: "{}", timeoutMs: 60000 }).then(function (d) {
      setAgentState(online ? "idle" : "offline");
      if (!d.ok) { toast(d.error || "Didn't hear anything"); return; }
      $("#cmdinput").value = d.text;
      $("#cmdinput").focus();
      toast("Heard — check it, then Send");
      tickQuota();
    }).catch(function () { toast("Bridge offline — mic unavailable"); });
  }
  mic.addEventListener("pointerdown", micDown);
  mic.addEventListener("pointerup", micUp);
  mic.addEventListener("pointerleave", micUp);
  mic.addEventListener("pointercancel", micUp);

  /* (f) settings: load + save (token write-only) */
  function loadSettings() {
    api("/api/settings").then(function (d) {
      if (!d.ok) return;
      var s = d.settings;
      var url = $("#setWorkerUrl"); if (url) url.value = s.worker_url || "";
      var ts = $("#tokenStatus");
      if (ts) ts.textContent = s.token_set ? "saved (" + s.token_source + ")" : "not set";
      var ws = $("#workerStatus");
      if (ws) ws.textContent = (s.worker_url || "") +
        (s.token_set ? " · token saved" : " · token not set");
      document.querySelectorAll(".switch").forEach(function (sw) {
        var label = sw.getAttribute("aria-label") || "";
        var key = { "Voice commands": "microphone_enabled",
                    "Spoken replies": "voice_replies",
                    "Start with Windows": "startup_enabled",
                    "Keep PC awake": "keep_awake" }[label];
        if (key && typeof s[key] === "boolean")
          sw.setAttribute("aria-checked", s[key] ? "true" : "false");
      });
    }).catch(function () { /* offline; leave preview values */ });
  }
  loadSettings();
  var saveBtn = $("#btnSaveSettings");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    var settings = { worker_url: $("#setWorkerUrl").value.trim() };
    document.querySelectorAll(".switch").forEach(function (sw) {
      var label = sw.getAttribute("aria-label") || "";
      var key = { "Voice commands": "microphone_enabled",
                  "Spoken replies": "voice_replies",
                  "Start with Windows": "startup_enabled",
                  "Keep PC awake": "keep_awake" }[label];
      if (key) settings[key] = sw.getAttribute("aria-checked") === "true";
    });
    var token = $("#setOwnerToken").value.trim();
    api("/api/settings", { method: "POST", body: JSON.stringify({
      settings: settings, owner_token: token || null }) })
      .then(function (d) {
        $("#setOwnerToken").value = "";
        toast(d.ok ? "Settings saved" : (d.error || "Save failed"));
        loadSettings(); tickQuota();
      }).catch(function () { toast("Bridge offline — settings not saved"); });
  });

  /* (f) memory view/delete — real Worker memories */
  function loadMemory() {
    api("/api/memory").then(function (d) {
      if (!d.ok || !Array.isArray(d.memories)) return;
      var list = $("#memlist"); if (!list) return;
      list.innerHTML = "";
      if (!d.memories.length) {
        list.innerHTML = '<div class="memitem"><span class="grow">No memories saved yet.</span></div>';
        return;
      }
      d.memories.forEach(function (m) {
        var row = document.createElement("div"); row.className = "memitem";
        var text = document.createElement("span"); text.className = "grow";
        text.textContent = m.value || m.key || JSON.stringify(m);
        row.appendChild(text);
        var edit=document.createElement("button"); edit.className="btn-ghost"; edit.textContent="Edit";
        edit.addEventListener("click",function(){ $("#memKey").value=m.key||""; $("#memValue").value=m.value||""; toast("Memory edit ke liye load ho gayi"); });
        row.appendChild(edit);
        if (m.id != null) {
          var del = document.createElement("button");
          del.className = "del"; del.setAttribute("aria-label", "Delete memory");
          del.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="M4 6.5h16M9.5 6V4h5v2M6.5 6.5l1 13h9l1-13"/></svg>';
          del.addEventListener("click", function () {
            api("/api/memory?id=" + encodeURIComponent(m.id), { method: "DELETE" })
              .then(function (r) { toast(r.ok ? "Memory deleted" : (r.error || "Delete failed")); loadMemory(); });
          });
          row.appendChild(del);
        }
        list.appendChild(row);
      });
    }).catch(function () { /* offline; keep preview list */ });
  }
  loadMemory();
  document.querySelectorAll('[data-sec="memory"]').forEach(function (b) {
    b.addEventListener("click", loadMemory);
  });


  var saveMemoryBtn=$("#btnSaveMemory");
  if(saveMemoryBtn) saveMemoryBtn.addEventListener("click",function(){
    var key=$("#memKey").value.trim(), value=$("#memValue").value.trim();
    if(!key||!value){toast("Memory key aur value dono likho");return;}
    api("/api/memory",{method:"POST",body:JSON.stringify({key:key,value:value,kind:"fact"})})
      .then(function(r){toast(r.ok?"Memory saved":(r.error||"Save failed")); if(r.ok){$("#memKey").value="";$("#memValue").value="";loadMemory();}});
  });
  function loadSkills(){
    api("/api/skills").then(function(d){
      var list=$("#skilllist"); if(!list||!d.ok) return; list.innerHTML="";
      if(!d.skills.length){list.innerHTML='<div class="memitem"><span class="grow">No skills yet.</span></div>';return;}
      d.skills.forEach(function(sk){
        var row=document.createElement("div");row.className="memitem";
        var text=document.createElement("span");text.className="grow";
        text.textContent=sk.name+" — "+sk.instruction+(sk.enabled===false?" (disabled)":" (enabled)");
        row.appendChild(text);
        var edit=document.createElement("button");edit.className="btn-ghost";edit.textContent="Edit";
        edit.addEventListener("click",function(){$("#skillName").value=sk.name;$("#skillInstruction").value=sk.instruction;$("#skillEnabled").checked=sk.enabled!==false;});
        row.appendChild(edit);
        var toggle=document.createElement("button");toggle.className="btn-ghost";toggle.textContent=sk.enabled===false?"Enable":"Disable";
        toggle.addEventListener("click",function(){api("/api/skills",{method:"POST",body:JSON.stringify({name:sk.name,instruction:sk.instruction,enabled:sk.enabled===false})}).then(function(){loadSkills();});});
        row.appendChild(toggle);
        var del=document.createElement("button");del.className="del";del.textContent="Delete";
        del.addEventListener("click",function(){api("/api/skills?id="+encodeURIComponent(sk.id),{method:"DELETE"}).then(function(r){toast(r.ok?"Skill deleted":"Delete failed");loadSkills();});});
        row.appendChild(del); list.appendChild(row);
      });
    }).catch(function(){});
  }
  var saveSkillBtn=$("#btnSaveSkill");
  if(saveSkillBtn) saveSkillBtn.addEventListener("click",function(){
    var name=$("#skillName").value.trim(), instruction=$("#skillInstruction").value.trim();
    if(!name||!instruction){toast("Skill name aur instruction dono likho");return;}
    api("/api/skills",{method:"POST",body:JSON.stringify({name:name,instruction:instruction,enabled:$("#skillEnabled").checked})})
      .then(function(r){toast(r.ok?"Skill saved":(r.error||"Save failed")); if(r.ok){$("#skillName").value="";$("#skillInstruction").value="";loadSkills();}});
  });
  loadSkills();
  document.querySelectorAll('[data-sec="skills"]').forEach(function(b){b.addEventListener("click",loadSkills);});

  /* (g) Phone Remote pairing — real Worker code + QR (token never in QR) */
  var pairTimer = null;
  function pair() {
    api("/api/remote/pair", { method: "POST", body: "{}", timeoutMs: 30000 }).then(function (d) {
      if (!d.ok) { toast(d.error || "Pairing failed — check Settings"); return; }
      $("#paircode").textContent = d.code;
      var box = $("#qrbox");
      var svgOk = d.qr_svg && /^(<\?xml[^>]*\?>\s*)?<svg[\s>]/.test(d.qr_svg) &&
        !/<script|\son\w+\s*=|href\s*=\s*["']?\s*javascript:/i.test(d.qr_svg);
      if (box && svgOk) box.innerHTML = d.qr_svg;
      else if (box) {
        box.innerHTML = "";
        var p = document.createElement("p");
        p.style.cssText = "color:var(--dim);padding:12px";
        p.textContent = "Open on phone:";
        var span = document.createElement("span");
        span.className = "mono"; span.textContent = d.remote_url || "";
        p.appendChild(document.createElement("br")); p.appendChild(span);
        box.appendChild(p);
      }
      var phone = $("#btnPhone"); if (phone) phone.classList.add("linked");
      var expires = d.expires_at ? Date.parse(d.expires_at) : Date.now() + 86400000;
      clearInterval(pairTimer);
      var tickPairTimer = function () {
        var left = Math.max(0, Math.floor((expires - Date.now()) / 1000));
        var el = $("#pairtimer");
        if (el) el.textContent = String(Math.floor(left / 3600)).padStart(2, "0") +
          ":" + String(Math.floor((left % 3600) / 60)).padStart(2, "0") +
          ":" + String(left % 60).padStart(2, "0");
        if (!left) clearInterval(pairTimer);
      };
      tickPairTimer();
      pairTimer = setInterval(tickPairTimer, 1000);
      toast("Pairing code ready — scan with your phone");
    }).catch(function () { toast("Bridge offline — pairing unavailable"); });
  }
  $("#btnNewCode").addEventListener("click", function () { pair(); });
  $("#btnRevoke").addEventListener("click", function () {
    api("/api/remote/revoke", { method: "POST", body: "{}" }).then(function (d) {
      toast(d.ok ? "Phone access revoked" : (d.error || "Revoke failed"));
      $("#paircode").textContent = "— — —";
      var phone = $("#btnPhone"); if (phone) phone.classList.remove("linked");
    }).catch(function () { toast("Bridge offline"); });
  });

  /* Clear chat: view only, never memory; not while a job runs */
  var clearBtn = $("#btnClearChat");
  if (clearBtn) clearBtn.addEventListener("click", function () {
    if (currentJob || submitInFlight) { toast("Task chal raha hai — pehle Stop karo ya khatam hone do"); return; }
    activityUserKeys = {}; activityAgentKeys = {}; localCallRefs = {};
    $("#activity").hidden = true;
    $("#usermsg").hidden = true;
    showTyping(false);
    $("#userbubble").textContent = "";
    $("#actSteps").innerHTML = ""; $("#actPlan").textContent = "";
    $("#reportBody").textContent = "";
    $("#approval").classList.remove("show");
    $("#stopped").classList.remove("show");
    var empty = $("#chatempty"); if (empty) empty.style.display = "";
    /* Saved history screen se chhupa do (delete nahi), nayi baat par
       wapas dikhegi. Asal delete Settings > Chat history se hai. */
    var ids = (convSig || "").split(",").map(Number).filter(Boolean);
    historyHiddenUntil = ids.length ? Math.max.apply(null, ids) : 0;
    convSig = ""; renderSyncHistory([]);
    $("#cmdinput").value = ""; $("#cmdinput").focus();
    toast("Chat clear ho gayi — saved history Settings se clear hogi");
  });

  /* Voice character + live hub status */
  function loadPersona(){var sel=$("#personaSelect");if(!sel)return;api("/api/persona").then(function(d){if(d.ok&&d.persona){sel.value=d.persona.id;var st=$("#personaStatus");if(st)st.textContent=d.persona.name+" · mood/lehja on hai";}}).catch(function(){});}
  var personaSel=$("#personaSelect");
  if(personaSel)personaSel.addEventListener("change",function(){api("/api/persona",{method:"POST",body:JSON.stringify({persona:personaSel.value})}).then(function(d){toast(d.ok?("Voice character: "+d.persona.name):"Character change nahi hua");loadPersona();}).catch(function(){toast("Bridge offline — character change nahi hua");});});
  function loadLive(){api("/api/health").then(function(d){var el=$("#liveStatus");if(el)el.textContent=d.live&&d.live.connected?"Live phone connection on hai":"Live connection reconnect ho raha hai (fallback on)";}).catch(function(){});}
  loadPersona();loadLive();everyVisible(loadLive,10000);

  /* Mood: Worker par save, PC aur phone dono par ek hi. Ek jagah
     badlo to doosri jagah poll/broadcast se badal jata hai. */
  function applyMood(m){var sel=$("#moodSelect");if(sel&&m)sel.value=m.id;var st=$("#moodStatus");var chip=$("#moodChip");if(chip&&m)chip.textContent=m.name+" \u00b7 dost lehja";if(st&&m)st.textContent=m.name+" \u00b7 PC aur phone dono par ek hi mood";}
  function loadMood(){api("/api/mood").then(function(d){if(d.ok)applyMood(d.mood);}).catch(function(){});}
  var moodSel=$("#moodSelect");
  if(moodSel)moodSel.addEventListener("change",function(){api("/api/mood",{method:"POST",body:JSON.stringify({mood:moodSel.value})}).then(function(d){if(d.ok){applyMood(d.mood);toast("Mood: "+d.mood.name+" \u2014 phone par bhi yehi ho gaya");}else toast("Mood change nahi hua");}).catch(function(){toast("Bridge offline \u2014 mood change nahi hua");});});
  loadMood();everyVisible(loadMood,15000);

  /* Meri khwahishen: agent ki apni kamiyan/khwahishen, PC aur phone
     dono par ek hi fehrist. "Abhi nahi" par woh khwahish band ho jati
     hai aur agent dobara zor nahi deta. */
  function renderWishes(wishes){
    lastWishes=wishes||[];renderInsights();
    var box=$("#wishlist");if(!box)return;
    var open=(wishes||[]).filter(function(w){return w.status==="open";});
    box.innerHTML="";
    if(!open.length){
      box.innerHTML='<div class="memitem"><span class="grow">Abhi koi khwahish nahi hai. Kami mehsoos hui to dost ki tarah khud bata dun ga.</span></div>';
      return;
    }
    open.forEach(function(w){
      var div=document.createElement("div");div.className="memitem";
      var span=document.createElement("span");span.className="grow";
      span.textContent="Meri khwahish ye hai: "+w.text+
        (w.blocked?" Mujhe ye kami mehsoos hoti hai, is se ye kaam rukta hai: "+w.blocked:"")+
        (w.compare?" "+w.compare:"");
      div.appendChild(span);
      [["declined","Abhi nahi"],["done","Poori ho gayi"]].forEach(function(pair){
        var b=document.createElement("button");b.className="btn-ghost";b.type="button";
        b.textContent=pair[1];
        b.addEventListener("click",function(){
          api("/api/wishes",{method:"POST",body:JSON.stringify({action:"status",key:w.key,status:pair[0]})})
            .then(function(d){if(d.ok){renderWishes(d.wishes);
              toast(pair[0]==="declined"?"Theek hai yaar, is par dobara zor nahi dun ga":"Wah yaar, ye khwahish poori ho gayi");}
              else toast("Khwahish update nahi hui");})
            .catch(function(){toast("Bridge offline \u2014 khwahish update nahi hui");});
        });
        div.appendChild(b);
      });
      box.appendChild(div);
    });
  }
  var seenWishKeys = null;
  function loadWishes(){api("/api/wishes").then(function(d){
    if(!d.ok)return;
    var open=(d.wishes||[]).filter(function(w){return w.status==="open";});
    if(seenWishKeys===null){seenWishKeys={};open.forEach(function(w){seenWishKeys[w.key]=true;});}
    else open.forEach(function(w){
      if(!seenWishKeys[w.key]){seenWishKeys[w.key]=true;notifyDesktop("wish",w.key);}
    });
    renderWishes(d.wishes);
  }).catch(function(){});}
  var wishReviewBtn=$("#btnWishReview");
  if(wishReviewBtn)wishReviewBtn.addEventListener("click",function(){
    wishReviewBtn.disabled=true;toast("Khud jaiza le raha hoon\u2026");
    api("/api/wishes",{method:"POST",timeoutMs:60000,body:JSON.stringify({action:"review",force:true})})
      .then(function(d){wishReviewBtn.disabled=false;
        if(d.ok){renderWishes(d.wishes);
          toast(d.new_wishes&&d.new_wishes.length?"Nayi khwahish guftagu mein bata di hai":"Jaiza ho gaya, nayi khwahish nahi hai");}
        else toast("Jaiza nahi ho saka");})
      .catch(function(){wishReviewBtn.disabled=false;toast("Bridge offline \u2014 jaiza nahi ho saka");});
  });
  loadWishes();everyVisible(loadWishes,30000);

  /* Meri Duniya: diary, sabak, goals, shakhsiyat. Data Worker DB se,
     PC aur phone dono par ek jaisa. Goals ijazat se hi aagay. */
/* VISUAL DUNIYA: beech mein orb, gird asal knowledge ke sitaaray.
   Har nuqta DB ke asal record se hai, click par tafseel khulti hai.
   Neeche live sargarmi: abhi kya kar raha hai, aaj kahan gaya. */
/* Rang Stage 2 tokens se: green/cyan/warning/violet/pink. */
var WV_KINDS={knowledge:["Knowledge","#00E6A0"],sabak:["Sabak","#00D9FF"],
 khwahish:["Khwahish","#FFB703"],goal:["Goal","#A78BFA"],
 skill:["Skill","#4DA3FF"],dost:["Dost AI","#F472B6"]};
/* Stage 4: har module ka apna SVG icon (static markup, user data nahi). */
var WV_ICONS={
 knowledge:'<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
 sabak:'<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 1 3.5 10.9c-.7.6-1 1.3-1 2.1h-5c0-.8-.3-1.5-1-2.1A6 6 0 0 1 12 3z"/>',
 khwahish:'<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/>',
 goal:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>',
 skill:'<path d="M13 2 4.5 13.5H10L9 22l8.5-11.5H12z"/>',
 diary:'<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M8 15h5"/>'};
/* Module ki jagah stage ke % mein; connection line bhi yahin se. */
var WV_MOD_POS={knowledge:[18,14],sabak:[82,14],khwahish:[14,50],
 goal:[86,50],skill:[18,86],diary:[82,86]};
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
 svg.setAttribute("preserveAspectRatio","none");
 svg.setAttribute("aria-hidden","true");stage.appendChild(svg);
 /* Stage 4: SVG orbital paths (ghoomti hui dashed ellipses). */
 [[46,40,"p1"],[37,32,"p2"],[27,23,"p3"]].forEach(function(o){
  var el=document.createElementNS("http://www.w3.org/2000/svg","ellipse");
  el.setAttribute("cx","50");el.setAttribute("cy","50");
  el.setAttribute("rx",String(o[0]));el.setAttribute("ry",String(o[1]));
  el.setAttribute("class","wv-orbit-path "+o[2]);svg.appendChild(el);});
 [46,34,22].forEach(function(r){var ring=wvEl("i","wv-ring");
  ring.style.width=(r*2)+"%";ring.style.height=(r*2)+"%";stage.appendChild(ring);});
 /* Core ke gird depth rings; raftaar/rang asal agent state se (CSS). */
 ["r3","r2","r1"].forEach(function(r){
  var cr=wvEl("i","wv-core-ring "+r);cr.setAttribute("aria-hidden","true");
  stage.appendChild(cr);});
 var orb=wvEl("div","wv-orb wv-orb-"+(now.state||"aaram"));
 orb.appendChild(wvEl("span",null,(w.personality&&w.personality.mood?w.personality.mood.name:"Dost")));
 orb.appendChild(wvEl("small","wv-core-state",STATE_LABELS[agentState]||"Ready"));
 stage.appendChild(orb);
 /* Stage 4: 6 orbital modules — icon, asal count, status, core se
    glowing connection. Click par wohi detail panel, wohi data. */
 var MODULES=[["knowledge","Knowledge",st.knowledge],["sabak","Sabak",st.lessons],
  ["khwahish","Khwahish",st.wishes],["goal","Goal",st.goals],
  ["skill","Skill",st.skills],["diary","Diary",st.diary_days]];
 function wvShowDetail(){detail.classList.remove("wv-detail-in");
  void detail.offsetWidth;detail.classList.add("wv-detail-in");}
 MODULES.forEach(function(mod){
  var kind=mod[0],count=mod[2]==null?0:mod[2],pos=WV_MOD_POS[kind];
  var mline=document.createElementNS("http://www.w3.org/2000/svg","line");
  mline.setAttribute("x1","50");mline.setAttribute("y1","50");
  mline.setAttribute("x2",String(pos[0]));mline.setAttribute("y2",String(pos[1]));
  mline.setAttribute("class","wv-modline wv-modline-"+kind);svg.appendChild(mline);
  var b=wvEl("button","wv-module wv-mod-"+kind+(count?"":" is-empty"));b.type="button";
  b.style.left=pos[0]<50?"max(var(--mod-clamp,64px),"+pos[0]+"%)":"min(calc(100% - var(--mod-clamp,64px)),"+pos[0]+"%)";
  b.style.top=pos[1]+"%";
  b.setAttribute("aria-pressed","false");
  b.setAttribute("aria-label",mod[1]+" module, "+count+" record, "+
   (count?"active":"khaali"));
  b.title=mod[1]+" · "+count;
  var icon=wvEl("span","wv-mod-icon");icon.setAttribute("aria-hidden","true");
  icon.innerHTML='<svg viewBox="0 0 24 24">'+WV_ICONS[kind]+"</svg>";
  b.appendChild(icon);
  var text=wvEl("span","wv-mod-text");
  text.appendChild(wvEl("span","wv-mod-label",mod[1]));
  text.appendChild(wvEl("small","wv-mod-status",count?"Active":"Khaali hai"));
  b.appendChild(text);
  b.appendChild(wvEl("b","wv-mod-count",String(count)));
  b.addEventListener("mouseenter",function(){stage.setAttribute("data-hover",kind);});
  b.addEventListener("mouseleave",function(){stage.removeAttribute("data-hover");});
  b.addEventListener("focus",function(){stage.setAttribute("data-hover",kind);});
  b.addEventListener("blur",function(){stage.removeAttribute("data-hover");});
  b.addEventListener("click",function(){
   var all=stage.querySelectorAll(".wv-module.on,.wv-node.on");
   for(var j=0;j<all.length;j++){all[j].classList.remove("on");
    all[j].setAttribute("aria-pressed","false");}
   b.classList.add("on");b.setAttribute("aria-pressed","true");
   stage.setAttribute("data-selected",kind);
   detail.innerHTML="";
   detail.appendChild(wvEl("small","wv-kind","Module"));
   detail.appendChild(wvEl("b",null,mod[1]+" \u00b7 "+count));
   var items=[];
   if(kind==="diary"){
    (w.diary||[]).slice(0,3).forEach(function(d){items.push(d.day+": "+d.text);});
    if(!items.length)items.push(w.diary_enabled===false
      ?"Diary band hai. Settings ke Memory hisay se on ho sakti hai."
      :"Aaj ki diary abhi bani nahi hai.");
   }else{
    ((w.visual&&w.visual.nodes)||[]).filter(function(n){return n.kind===kind;})
     .slice(0,5).forEach(function(n){items.push(n.label);});
    if(kind==="sabak"&&!items.length)
     (w.lessons||[]).slice(0,5).forEach(function(l){items.push(l.text);});
    if(kind==="khwahish"&&!items.length)
     (w.wishes||[]).slice(0,5).forEach(function(x){items.push(x.text);});
    if(!items.length)items.push("Abhi is module mein kuch record nahi hai, yaar.");
   }
   items.forEach(function(t){detail.appendChild(wvEl("p",null,"\u2022 "+t));});
   wvShowDetail();
  });
  stage.appendChild(b);
 });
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
  var dot=wvEl("i",null);dot.style.animationDelay=(-(i%9)*0.5)+"s";
  b.appendChild(dot);
  b.appendChild(wvEl("span",null,n.label.length>26?n.label.slice(0,26)+"…":n.label));
  b.addEventListener("click",function(){
   var all=stage.querySelectorAll(".wv-node.on,.wv-module.on");
   for(var j=0;j<all.length;j++){all[j].classList.remove("on");
    all[j].setAttribute("aria-pressed","false");}
   stage.removeAttribute("data-selected");
   b.classList.add("on");detail.innerHTML="";
   detail.appendChild(wvEl("small","wv-kind",meta[0]+(n.status?" · "+n.status:"")+(n.time?" · "+wvTime(n.time):"")));
   detail.appendChild(wvEl("b",null,n.label));
   if(n.detail)detail.appendChild(wvEl("p",null,n.detail));
   (n.sources||[]).forEach(function(s){
    if(!s||!s.url)return;var a=wvEl("a","wv-src",s.title||s.url);
    a.href=s.url;a.target="_blank";a.rel="noopener noreferrer";detail.appendChild(a);});
   wvShowDetail();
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

  var worldState=null;
  function worldItem(box,text){
    var div=document.createElement("div");div.className="memitem";
    var span=document.createElement("span");span.className="grow";
    span.textContent=text;div.appendChild(span);box.appendChild(div);
    return div;
  }
  function renderWorld(w){
    worldState=w;lastWorld=w;renderInsights();
    var box=$("#worldbox");if(!w)return;
    var side=$("#worldside");
    if(side){side.innerHTML="";renderWorldVisual(side,w);}
    if(!box)return;
    /* Stage 7: Settings wali duniya sirf tab bane jab Settings
       khula ho; warna doosri poori orbital copy har minute banti
       thi. Settings khulte hi cached data se ban jati hai. */
    var settingsView=$("#view-settings");
    if(settingsView&&!settingsView.classList.contains("on")){
      worldBoxDirty=true;return;
    }
    worldBoxDirty=false;
    box.innerHTML="";
    renderWorldVisual(box,w);
    worldItem(box,w.personality.name+" \u00b7 "+w.personality.mood.name+" \u2014 "+w.personality.summary);
    if(!w.diary_enabled)worldItem(box,"Diary band hai. Chaho to upar se on kar do.");
    else if(w.diary&&w.diary.length)w.diary.slice(0,3).forEach(function(d){
      worldItem(box,"Diary "+d.day+": "+d.text);});
    else worldItem(box,"Aaj ki diary abhi bani nahi hai.");
    if(w.lessons&&w.lessons.length)
      worldItem(box,"Seekhay sabak: "+w.lessons.map(function(l){return l.text;}).join(" | "));
    if(w.wishes&&w.wishes.length)
      worldItem(box,"Meri khwahishen: "+w.wishes.map(function(x){return x.text;}).join(" | "));
    (w.goals||[]).filter(function(g){return g.status==="proposed"||g.status==="approved";})
      .slice(0,3).forEach(function(g){
        var div=worldItem(box,(g.status==="approved"?"Mera goal: ":"Mera tajweez karda goal: ")+
          g.title+" \u2014 "+g.why);
        var pairs=g.status==="proposed"
          ?[["approved","Ijazat hai"],["declined","Abhi nahi"]]
          :[["done","Poora ho gaya"]];
        pairs.forEach(function(pair){
          var b=document.createElement("button");b.className="btn-ghost";b.type="button";
          b.textContent=pair[1];
          b.addEventListener("click",function(){
            api("/api/world",{method:"POST",body:JSON.stringify(
              {action:"goal_status",key:g.key,status:pair[0]})})
              .then(function(d){if(d.ok){renderWorld(d.world);
                toast(pair[0]==="approved"?"Shukriya yaar, goal shuru kar diya":
                      pair[0]==="done"?"Wah yaar, goal poora ho gaya":
                      "Theek hai yaar, is goal par zor nahi dun ga");}
                else toast("Goal update nahi hua");})
              .catch(function(){toast("Bridge offline \u2014 goal update nahi hua");});
          });
          div.appendChild(b);
        });
      });
    if(w.knowledge&&w.knowledge.length)w.knowledge.slice(0,3).forEach(function(k){
      var kd=worldItem(box,"Research note: "+k.title+" \u2014 "+k.note);
      (k.sources||[]).forEach(function(src){if(!src||!src.url)return;
        var a=document.createElement("a");a.className="wv-src";a.href=src.url;
        a.target="_blank";a.rel="noopener noreferrer";a.textContent=src.title||src.url;
        kd.querySelector(".grow").appendChild(a);});});
    var rs=$("#researchStatus");
    if(rs&&w.research)rs.textContent=w.research.enabled
      ?"Background research on hai, har "+w.research.interval_hours+" ghantay. Tumhara kaam chal raha ho to ruk jati hai, nayi skill sirf tajweez banti hai."
      :"Background research band hai.";
    var rt=$("#btnResearchToggle");
    if(rt&&w.research)rt.textContent=w.research.enabled?"Research band karo":"Research on karo";
    var ri=$("#researchInterval");
    if(ri&&w.research)ri.value=String(w.research.interval_hours);
    var t=$("#btnDiaryToggle");
    if(t)t.textContent=w.diary_enabled?"Diary band karo":"Diary on karo";
  }
  var worldBoxDirty=false;
  document.querySelectorAll('[data-view="settings"]').forEach(function(btn){
    btn.addEventListener("click",function(){
      setTimeout(function(){
        if(worldBoxDirty&&lastWorld)renderWorld(lastWorld);
      },0);
    });
  });
  function loadWorld(){api("/api/world").then(function(d){
    if(d.ok)renderWorld(d.world);}).catch(function(){});}
  var diaryToggleBtn=$("#btnDiaryToggle");
  if(diaryToggleBtn)diaryToggleBtn.addEventListener("click",function(){
    var on=!(worldState&&worldState.diary_enabled);
    api("/api/world",{method:"POST",body:JSON.stringify(
      {action:"diary_toggle",enabled:on})})
      .then(function(d){if(d.ok){renderWorld(d.world);
        toast(on?"Diary on ho gayi":"Diary band ho gayi");}
        else toast("Diary change nahi hui");})
      .catch(function(){toast("Bridge offline \u2014 diary change nahi hui");});
  });
  var diaryRefreshBtn=$("#btnDiaryRefresh");
  if(diaryRefreshBtn)diaryRefreshBtn.addEventListener("click",function(){
    api("/api/world",{method:"POST",body:JSON.stringify({action:"diary_refresh"})})
      .then(function(d){if(d.ok){renderWorld(d.world);toast("Aaj ki diary taza ho gayi");}
        else toast("Diary taza nahi hui");})
      .catch(function(){toast("Bridge offline \u2014 diary taza nahi hui");});
  });
  var researchToggleBtn=$("#btnResearchToggle");
  if(researchToggleBtn)researchToggleBtn.addEventListener("click",function(){
    var on=!(worldState&&worldState.research&&worldState.research.enabled);
    api("/api/world",{method:"POST",body:JSON.stringify(
      {action:"research_toggle",enabled:on})})
      .then(function(d){if(d.ok){renderWorld(d.world);
        toast(on?"Background research on ho gayi":"Background research band ho gayi");}
        else toast("Research change nahi hui");})
      .catch(function(){toast("Bridge offline \u2014 research change nahi hui");});
  });
  var researchNowBtn=$("#btnResearchNow");
  if(researchNowBtn)researchNowBtn.addEventListener("click",function(){
    researchNowBtn.disabled=true;toast("Background research kar raha hoon\u2026");
    api("/api/world",{method:"POST",body:JSON.stringify({action:"research_now"})})
      .then(function(d){researchNowBtn.disabled=false;
        if(d.ok){renderWorld(d.world);
          toast(d.research&&d.research.researched
            ?"Research ho gayi, duniya mein note jama kar diya"
            :"Research abhi nahi hui: "+((d.research&&d.research.skipped)||"wajah maloom nahi"));}
        else toast("Research nahi ho saki");})
      .catch(function(){researchNowBtn.disabled=false;
        toast("Bridge offline \u2014 research nahi hui");});
  });
  var researchIntervalSel=$("#researchInterval");
  if(researchIntervalSel)researchIntervalSel.addEventListener("change",function(){
    api("/api/world",{method:"POST",body:JSON.stringify(
      {action:"research_interval",hours:Number(researchIntervalSel.value)})})
      .then(function(d){if(d.ok){renderWorld(d.world);toast("Research waqt set ho gaya");}
        else toast("Waqt set nahi hua");})
      .catch(function(){toast("Bridge offline \u2014 waqt set nahi hua");});
  });
  /* Stage 3 Insights: sirf maujooda cached data, koi naya backend nahi. */
  function insList(el,items,empty){
    if(!el)return;el.innerHTML="";
    if(!items||!items.length){el.appendChild(wvEl("p",null,empty));return;}
    var ul=document.createElement("ul");
    items.slice(0,6).forEach(function(t){
      var li=document.createElement("li");li.textContent=t;ul.appendChild(li);});
    el.appendChild(ul);
  }
  function renderInsights(){
    var statsEl=$("#insStats");if(!statsEl)return;
    var w=lastWorld,st=(w&&w.stats)||{};
    statsEl.innerHTML="";
    [["Knowledge",st.knowledge],["Sabak",st.lessons],["Khwahishen",st.wishes],
     ["Goals",st.goals],["Skills",st.skills],["Diary din",st.diary_days]
    ].forEach(function(pair){
      var c=wvEl("span","chip cyan",pair[0]+" "+(pair[1]==null?"—":pair[1]));
      statsEl.appendChild(c);});
    var nowEl=$("#insNow");
    if(nowEl)nowEl.textContent=w&&w.activity&&w.activity.now
      ?"Abhi: "+(w.activity.now.label||w.activity.now.state||"")
      :"Duniya ka data abhi loading hai.";
    insList($("#insWishes"),
      (lastWishes||[]).filter(function(x){return x.status==="open";})
        .map(function(x){return x.text;}),
      "Abhi koi khuli khwahish nahi hai.");
    insList($("#insLessons"),
      ((w&&w.lessons)||[]).map(function(l){return l.text;}),
      "Abhi koi sabak record nahi hai.");
    insList($("#insDiary"),
      ((w&&w.diary)||[]).slice(0,3).map(function(d){return d.day+": "+d.text;}),
      w&&w.diary_enabled===false?"Diary band hai.":"Aaj ki diary abhi bani nahi hai.");
    var q=$("#insQuota");
    if(q)q.textContent=lastQuota
      ?lastQuota.brain_requests+" / "+(lastQuota.brain_limit||"—"):"—";
  }
  document.querySelectorAll('[data-view="insights"]').forEach(function(b){
    b.addEventListener("click",function(){renderInsights();loadWorld();loadWishes();});
  });
  loadWorld();everyVisible(loadWorld,60000);



  /* History ka asal source DATABASE hai (agent wahan se parh kar
     seekhta hai). Local cache sirf offline dikhane aur outbox ke liye
     hai; backend database wali baatein cache mein merge kar deta hai
     (duplicate baghair), is liye screen par ek hi list render hoti hai. */
  var convAfter=0,convSig="",historyHiddenUntil=0;
  function renderSyncHistory(msgs){
    var box=$("#syncHistory");if(!box)return;
    /* Duplicate rok sirf canonical pehchan se (ref/server_id/
       canonical_id/idempotency_key). Text+waqt wala purana tareeqa
       cross-source duplicate pakadta hi nahi tha (source/kind key
       mein thay) aur 600s ke andar legit repeat daba deta tha. */
    msgs=dedupeMessages(msgs).filter(function(m){
      return !canonicalKeys(m).some(function(k){return localCallRefs[k];});
    });
    /* Local activity wala user bubble/report aur synced history ek
       hi message do baar dikhate thay: wohi canonical pehchan sync
       mein aa jaye to local chhupa do. Text milana band hai. */
    var rb=$("#reportBody");
    var hasKey=function(m,keys){
      return canonicalKeys(m).some(function(k){return keys[k];});
    };
    if(msgs.some(function(m){
      return m.role!=="agent"&&hasKey(m,activityUserKeys);})){
      var um=$("#usermsg");if(um)um.hidden=true;
    }
    if(rb&&msgs.some(function(m){
      return m.role==="agent"&&hasKey(m,activityAgentKeys);})){
      rb.style.display="none";
    }
    var sig=msgs.map(function(m){
      return canonicalKeys(m).join("+")||("id:"+m.id);
    }).join(",");
    if(sig===convSig)return;convSig=sig;
    box.innerHTML="";
    var empty=$("#chatempty");
    if(empty&&msgs.length)empty.style.display="none";
    /* Stage 5: din ki grouping (Aaj/Kal/tareekh), PC/Phone rang,
       dono taraf avatar + pehchan. Data wohi, sirf peshkash. */
    var lastDay="";
    function dayLabel(d){
      var t=new Date();t.setHours(0,0,0,0);
      var y=new Date(t.getTime()-86400000);
      var dd=new Date(d);dd.setHours(0,0,0,0);
      if(dd.getTime()===t.getTime())return "Aaj";
      if(dd.getTime()===y.getTime())return "Kal";
      return d.toLocaleDateString([],{day:"numeric",month:"short",year:"numeric"});
    }
    msgs.slice(-60).forEach(function(m){
      var when=m.ts?new Date(m.ts*1000):null;
      if(when){
        var dl=dayLabel(when);
        if(dl!==lastDay){
          lastDay=dl;
          var g=document.createElement("div");g.className="daygroup";
          g.textContent=dl;box.appendChild(g);
        }
      }
      var agent=m.role==="agent";
      var div=document.createElement("div");
      div.className="syncmsg "+(agent?"agent":"user")+
        (m.source==="phone"?" src-phone":" src-pc");
      var meta=document.createElement("span");meta.className="msgmeta";
      var tag=document.createElement("span");tag.className="srclabel";
      tag.textContent=(agent?"PC Agent":"Tum")+" \u00b7 "+
        (m.source==="phone"?"Phone":"PC")+(m.kind==="call"?" \u00b7 Call":"");
      meta.appendChild(tag);
      if(when){
        var tm=document.createElement("span");tm.className="msgtime";
        tm.textContent=when.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
        meta.appendChild(tm);
      }
      var bub=document.createElement("span");bub.className="bubble";
      bub.textContent=m.text||"";
      var body=document.createElement("span");body.className="msgbody";
      body.appendChild(meta);body.appendChild(bub);
      var av=document.createElement("span");av.className="avatar";
      av.textContent=agent?"PC":"TUM";av.setAttribute("aria-hidden","true");
      if(agent){div.appendChild(av);div.appendChild(body);}
      else{div.appendChild(body);div.appendChild(av);}
      box.appendChild(div);
    });
    var log=$("#chatlog");if(log)log.scrollTop=log.scrollHeight;
  }
  function loadHistory(){
    api("/api/history").then(function(d){
      if(!d.ok||!Array.isArray(d.messages))return;
      var msgs=d.messages.filter(function(m){return (m.id||0)>historyHiddenUntil;});
      renderSyncHistory(msgs);
      var st=$("#historyStatus");
      if(st)st.textContent=d.messages.length?
        d.messages.length+" messages database mein save hain"+(d.pending_sync?" ("+d.pending_sync+" bhejna baaki)":""):
        "Abhi koi history database mein save nahi hai";
    }).catch(function(){
      var st=$("#historyStatus");
      if(st)st.textContent="History load nahi hui yaar \u2014 backend se rabta nahi hua, app khula rakho ya dobara kholo. Purani guftagu is waqt dikhai nahi de rahi.";
    });
  }
  function syncConversation(){
    if(document.visibilityState==="hidden")return;
    api("/api/conversation?after="+convAfter+"&limit=100").then(function(d){
      if(d.ok&&Array.isArray(d.messages))
        d.messages.forEach(function(m){convAfter=Math.max(convAfter,m.id||0);});
      loadHistory();
    }).catch(function(){loadHistory();});
  }
  loadHistory();syncConversation();setInterval(syncConversation,5000);
  var clearHistBtn=$("#btnClearHistory");
  if(clearHistBtn)clearHistBtn.addEventListener("click",function(){
    if(!window.confirm("Saari chat history database se clear kar dun? Phone par bhi saaf ho jayegi, ye wapas nahi ayegi. Memory waisi ki waisi rahegi."))return;
    api("/api/history",{method:"DELETE"}).then(function(d){
      if(d.ok){convSig="";historyHiddenUntil=0;renderSyncHistory([]);
        var empty=$("#chatempty");if(empty)empty.style.display="";
        toast(d.db_cleared?"History database se clear ho gayi":"History is PC se clear ho gayi, database server miltay hi saaf ho jayegi");}
      else toast("History clear nahi hui");
      loadHistory();
    }).catch(function(){toast("Bridge offline \u2014 history clear nahi hui");});
  });
})();
