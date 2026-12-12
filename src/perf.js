/* PC Agent Stage 6 — Adaptive Performance engine.
   Sirf visual profile chunta hai (body[data-perf]); backend, API,
   chat, call ya approval logic ko haath nahi lagata.
   Modes: auto / high / balanced / low.
   Auto asal available maloomat par faisla karta hai:
   processor cores, deviceMemory (agar mile), pixel ratio,
   Windows reduced-motion, aur ek chhota frame-timing sample.
   CPU/RAM load sirf halka ishara hai, salahiyat ka saboot nahi,
   is liye woh yahan istemal hi nahi hota ke ghalat faisla na ho.
   Maloomat na mile to mehfooz fallback Balanced hai.
   Preference localStorage pcagent_ui_* keys mein rehti hai
   (backend settings.json ko chhedna backend tabdeeli mangta). */
(function () {
  "use strict";
  var MODES = ["auto", "high", "balanced", "low"];
  var PROFILES = ["high", "balanced", "low"];
  var LABELS = { high: "High", balanced: "Balanced", low: "Low" };
  var KEY_MODE = "pcagent_ui_perf_mode";
  var KEY_AUTO = "pcagent_ui_perf_auto";
  var KEY_LEGACY = "pcagent_ui_perf";
  var TOGGLES = [
    { key: "pcagent_ui_anim", id: "perfAnimSwitch", cls: "ui-no-anim",
      invert: true, def: true },
    { key: "pcagent_ui_particles", id: "perfParticlesSwitch",
      cls: "ui-no-particles", invert: true, def: true },
    { key: "pcagent_ui_glow", id: "perfGlowSwitch", cls: "ui-no-glow",
      invert: true, def: true },
    { key: "pcagent_ui_reduced_motion", id: "perfMotionSwitch",
      cls: "ui-reduced-motion", invert: false, def: null }
  ];

  function store(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function osReducedMotion() {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) { return false; }
  }

  var mode = store(KEY_MODE);
  if (MODES.indexOf(mode) < 0) {
    /* Stage 2 ki saved choice manual samjhi jayegi, zaya nahi hogi. */
    var legacy = store(KEY_LEGACY);
    mode = PROFILES.indexOf(legacy) >= 0 ? legacy : "auto";
  }
  var cachedAuto = store(KEY_AUTO);
  var active = mode === "auto"
    ? (PROFILES.indexOf(cachedAuto) >= 0 ? cachedAuto : "balanced")
    : mode;
  var reason = mode === "auto"
    ? "Auto jaanch kar raha hai, tab tak Balanced mehfooz hai"
    : "Tum ne khud chuna hai";
  var assessed = false, badSamples = 0, lastRecheck = 0, sampling = false;

  /* --- Auto ka faisla: pure function, test mein stub ho sakta hai.
     signals: {cores, deviceMemory, dpr, reducedMotion,
               frameMs (median), longFrameRatio}
     Koi number invent nahi hota: jo signal na mile woh score mein
     shamil hi nahi, aur sab ghayab hon to Balanced fallback. --- */
  function chooseProfile(s) {
    s = s || {};
    if (s.reducedMotion)
      return { profile: "low", score: null,
        reason: "Windows mein reduced motion on hai, is liye Low" };
    var score = 0, seen = 0, notes = [];
    if (typeof s.cores === "number" && s.cores > 0) {
      seen++;
      if (s.cores >= 8) { score += 2; notes.push(s.cores + " cores"); }
      else if (s.cores >= 4) { score += 1; notes.push(s.cores + " cores"); }
      else if (s.cores <= 2) { score -= 2; notes.push("sirf " + s.cores + " cores"); }
    }
    if (typeof s.deviceMemory === "number" && s.deviceMemory > 0) {
      seen++;
      if (s.deviceMemory >= 8) { score += 2; notes.push("memory ka ishara acha"); }
      else if (s.deviceMemory >= 4) { score += 1; }
      else if (s.deviceMemory <= 2) { score -= 2; notes.push("memory ka ishara kam"); }
    }
    if (typeof s.frameMs === "number" && s.frameMs > 0) {
      seen++;
      if (s.frameMs <= 17.5) { score += 2; notes.push("frame raftaar naram"); }
      else if (s.frameMs <= 22) { score += 1; }
      else if (s.frameMs >= 34) { score -= 3; notes.push("frame ruk ruk kar"); }
      else if (s.frameMs >= 26) { score -= 2; notes.push("frame sust"); }
      if (typeof s.longFrameRatio === "number" && s.longFrameRatio > 0.25) {
        score -= 2; notes.push("aksar lambe frame");
      }
    }
    if (typeof s.dpr === "number" && s.dpr >= 2) score -= 1;
    if (!seen)
      return { profile: "balanced", score: null,
        reason: "System ki maloomat nahi mili, mehfooz Balanced rakha" };
    var profile = score >= 5 ? "high" : (score <= -3 ? "low" : "balanced");
    return { profile: profile, score: score,
      reason: "Auto ne " + LABELS[profile] + " chuna" +
        (notes.length ? " (" + notes.join(", ") + ")" : "") };
  }

  function busy() {
    var st = document.body.getAttribute("data-agent-state");
    if (["thinking", "working", "approval", "listening", "speaking"]
        .indexOf(st) >= 0) return true;
    var call = document.querySelector("#callOverlay");
    return !!(call && call.classList.contains("on"));
  }

  function apply() {
    document.body.setAttribute("data-perf", active);
    document.body.setAttribute("data-perf-mode", mode);
    render();
  }
  function render() {
    document.querySelectorAll("[data-perf-mode-btn]").forEach(function (b) {
      var on = b.getAttribute("data-perf-mode-btn") === mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var st = document.querySelector("#perfStatus");
    if (st) st.textContent = "Active profile: " + LABELS[active] +
      (mode === "auto" ? " · Auto ne chuna" : " · tum ne khud chuna (Manual)");
    var rs = document.querySelector("#perfReason");
    if (rs) rs.textContent = reason +
      ". Ye choice is PC par save rehti hai.";
  }

  function setMode(next, silent) {
    if (MODES.indexOf(next) < 0) return;
    mode = next;
    save(KEY_MODE, mode);
    badSamples = 0;
    if (mode === "auto") {
      assessed = false;
      active = PROFILES.indexOf(cachedAuto) >= 0 ? cachedAuto : "balanced";
      reason = "Auto jaanch kar raha hai, tab tak " + LABELS[active] + " hai";
      apply();
      scheduleAssess(600);
    } else {
      active = mode;
      reason = "Tum ne khud chuna hai, Auto isay nahi badlega";
      apply();
    }
    if (!silent) {
      var t = document.querySelector("#toast");
      if (t) {
        t.textContent = mode === "auto"
          ? "Performance Auto par hai"
          : "Performance " + LABELS[active] + " par hai";
        t.classList.add("show");
        setTimeout(function () { t.classList.remove("show"); }, 2600);
      }
    }
  }

  /* Ek chhota frame sample: koi musalsal loop nahi, sample ke baad
     rAF band. Window chhupi ho ya agent busy ho to sample nahi. */
  function frameSample(frames, done) {
    if (sampling || document.visibilityState === "hidden" ||
        typeof requestAnimationFrame !== "function") { done(null); return; }
    sampling = true;
    var deltas = [], last = null, left = frames;
    function step(ts) {
      if (last !== null) deltas.push(ts - last);
      last = ts;
      if (--left > 0 && document.visibilityState !== "hidden") {
        requestAnimationFrame(step);
        return;
      }
      sampling = false;
      if (deltas.length < 10) { done(null); return; }
      var sorted = deltas.slice().sort(function (a, b) { return a - b; });
      var median = sorted[Math.floor(sorted.length / 2)];
      var long = deltas.filter(function (d) { return d > 34; }).length;
      done({ frameMs: median, longFrameRatio: long / deltas.length });
    }
    requestAnimationFrame(step);
  }

  function signals(frame) {
    var nav = window.navigator || {};
    return {
      cores: typeof nav.hardwareConcurrency === "number"
        ? nav.hardwareConcurrency : null,
      deviceMemory: typeof nav.deviceMemory === "number"
        ? nav.deviceMemory : null,
      dpr: window.devicePixelRatio || null,
      reducedMotion: osReducedMotion(),
      frameMs: frame ? frame.frameMs : null,
      longFrameRatio: frame ? frame.longFrameRatio : null
    };
  }

  function assess() {
    if (mode !== "auto" || assessed) return;
    if (document.visibilityState === "hidden" || busy()) {
      scheduleAssess(4000); return;
    }
    frameSample(60, function (frame) {
      if (mode !== "auto") return;
      var verdict = chooseProfile(signals(frame));
      assessed = true;
      active = verdict.profile;
      cachedAuto = active;
      save(KEY_AUTO, active);
      reason = verdict.reason;
      lastRecheck = Date.now();
      apply();
    });
  }
  var assessTimer = null;
  function scheduleAssess(delay) {
    clearTimeout(assessTimer);
    assessTimer = setTimeout(assess, delay);
  }

  /* Recheck: sirf Auto mein, sirf neeche ki taraf, lagataar do
     kharab sample par ek darja. Kaam/call/approval ke beech kabhi
     nahi, aur upar kabhi nahi (woh restart ya manual se hoga),
     is liye profile idhar udhar nahi uchhalta. */
  function recheck() {
    if (mode !== "auto" || !assessed || active === "low") return;
    if (document.visibilityState === "hidden" || busy()) return;
    if (Date.now() - lastRecheck < 60000) return;
    lastRecheck = Date.now();
    frameSample(30, function (frame) {
      if (!frame || mode !== "auto" || busy()) return;
      var bad = frame.frameMs >= 30 || frame.longFrameRatio >= 0.35;
      badSamples = bad ? badSamples + 1 : 0;
      if (badSamples >= 2) {
        badSamples = 0;
        active = active === "high" ? "balanced" : "low";
        cachedAuto = active;
        save(KEY_AUTO, active);
        reason = "Frame lagataar sust thay, Auto ne " + LABELS[active] +
          " kar diya taake app responsive rahe";
        apply();
      }
    });
  }
  setInterval(recheck, 10 * 60 * 1000);

  /* Window chhupi/minimized ho to sajawati animation ruk jaye,
     wapas aane par khud chal pare (CSS body.perf-hidden se). */
  document.addEventListener("visibilitychange", function () {
    var hidden = document.visibilityState === "hidden";
    document.body.classList.toggle("perf-hidden", hidden);
    if (!hidden) {
      if (mode === "auto" && !assessed) scheduleAssess(800);
      else recheck();
    }
  });

  /* --- Appearance toggles: sab asal wired, koi fake switch nahi --- */
  function toggleValue(t) {
    var v = store(t.key);
    if (v === "1") return true;
    if (v === "0") return false;
    return t.def === null ? osReducedMotion() : t.def;
  }
  function applyToggles() {
    TOGGLES.forEach(function (t) {
      var on = toggleValue(t);
      document.body.classList.toggle(t.cls, t.invert ? !on : on);
      var el = document.getElementById(t.id);
      if (el) el.setAttribute("aria-checked", on ? "true" : "false");
    });
  }
  TOGGLES.forEach(function (t) {
    var el = document.getElementById(t.id);
    if (!el) return;
    el.addEventListener("click", function () {
      save(t.key, toggleValue(t) ? "0" : "1");
      applyToggles();
    });
  });
  document.querySelectorAll("[data-perf-mode-btn]").forEach(function (b) {
    b.addEventListener("click", function () {
      setMode(b.getAttribute("data-perf-mode-btn"));
    });
  });

  applyToggles();
  apply();
  if (mode === "auto") scheduleAssess(1200);

  /* Test/diagnostic surface: sirf parhna aur wohi setMode jo
     Settings button chalata hai. */
  window.PCAgentPerf = {
    getState: function () {
      return { mode: mode, active: active, reason: reason,
        assessed: assessed };
    },
    setMode: setMode,
    chooseProfile: chooseProfile
  };
})();
