/* PC Agent avatar state (Phase 1 UI foundation, 2026-12-15).
   Ek hi asal state nizam: bridge.js ka setAgentState event bhejta hai,
   ye module usay avatar stage tak le jata hai. 3D model abhi nahi hai,
   is liye stage saaf fallback dikhata hai — nakli 3D ka dawa nahi.
   Phase 2 mein avatar3d.js window.PCAgentAvatar3D register karega,
   tab fallback note khud hat jayega. */
(function () {
  "use strict";
  var STATES = ["idle", "listening", "thinking", "speaking",
    "working", "approval", "done", "offline"];
  var LABELS = { idle: "Ready", listening: "Listening",
    thinking: "Thinking", speaking: "Speaking", working: "Working",
    approval: "Waiting for approval", done: "Done", offline: "Offline" };
  var current = "idle", listeners = [];
  /* Phase 2: state -> VRM preset expression weights. Munh ki harkat
     (lipsync) yahan nahi hai, woh Phase 3 hai; speaking mein sirf halki
     khushi hai, nakli munh nahi hilta. */
  var EXPRESSIONS = {
    idle: {},
    listening: { relaxed: 0.35 },
    thinking: { relaxed: 0.15 },
    speaking: { happy: 0.25 },
    working: {},
    approval: { surprised: 0.35 },
    done: { happy: 0.7 },
    offline: { sad: 0.35 }
  };

  function expressionFor(state) {
    var src = EXPRESSIONS[state] || {};
    var out = {};
    Object.keys(src).forEach(function (k) { out[k] = src[k]; });
    return out;
  }

  /* Futuristic hologram profiles (user faisla 2026-12-15, VRoid reject).
     Rang design tokens se hain. glow = roshni, ring = orbital rings ki
     raftaar, tilt = sar ka jhukao, smile = munh ki muskurahat.
     Munh khulna yahan nahi hai: woh mouthOpen parameter hai jo Phase 3
     lipsync (audio analyser) chalayega; abhi default 0 hai, nakli
     lipsync ka dawa nahi. */
  var HOLOGRAM = {
    idle:      { color: "#00D9FF", glow: 0.75, ring: 0.25, tilt: 0.0,
                 smile: 0.4 },
    listening: { color: "#00E6A0", glow: 1.15, ring: 0.9, tilt: 0.06,
                 smile: 0.4 },
    thinking:  { color: "#873CFF", glow: 0.9, ring: 0.45, tilt: 0.18,
                 smile: 0.1 },
    speaking:  { color: "#00D9FF", glow: 1.1, ring: 0.6, tilt: 0.0,
                 smile: 0.5 },
    working:   { color: "#1677FF", glow: 0.95, ring: 1.1, tilt: 0.08,
                 smile: 0.15 },
    approval:  { color: "#FFB703", glow: 1.0, ring: 0.12, tilt: 0.0,
                 smile: 0.0 },
    done:      { color: "#00E6A0", glow: 1.1, ring: 0.7, tilt: 0.0,
                 smile: 1.0 },
    offline:   { color: "#5F719E", glow: 0.28, ring: 0.05, tilt: 0.12,
                 smile: 0.0 }
  };

  function hologramFor(state) {
    var src = HOLOGRAM[state] || HOLOGRAM.idle;
    var out = {};
    Object.keys(src).forEach(function (k) { out[k] = src[k]; });
    return out;
  }

  /* Phase 3 ke liye tayyar parameters: munh kitna khula (0-1) aur
     bolne ki awaaz ki satah (0-1, glow ke liye). Abhi koi inhein
     audio se nahi chalata, is liye default 0 hai. */
  var mouthOpen = 0, speakingLevel = 0;
  function clamp01(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return Math.max(0, Math.min(1, v));
  }

  function reducedMotion() {
    if (document.body && document.body.classList &&
        document.body.classList.contains("ui-reduced-motion"))
      return true;
    return !!(window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function stage() { return document.querySelector("#avatarStage"); }

  function quality() {
    var perf = document.body.getAttribute("data-perf") || "balanced";
    if (perf === "low") return "low";
    if (perf === "high") return "high";
    return "balanced";
  }

  function render() {
    var el = stage();
    if (!el) return;
    el.setAttribute("data-avatar-state", current);
    el.setAttribute("data-avatar-quality", quality());
    var has3d = !!(window.PCAgentAvatar3D &&
      window.PCAgentAvatar3D.ready);
    el.setAttribute("data-avatar-mode", has3d
      ? (window.PCAgentAvatar3D.mode || "3d") : "fallback");
    var note = el.querySelector(".avatar-fallback-note");
    if (note) note.hidden = has3d;
    var label = el.querySelector(".avatar-state-label");
    if (label) label.textContent = LABELS[current] || "Ready";
  }

  function set(state) {
    if (STATES.indexOf(state) < 0) state = "idle";
    current = state;
    render();
    listeners.slice().forEach(function (fn) {
      try { fn(current); } catch (e) {}
    });
  }

  document.addEventListener("pcagent:agent-state", function (ev) {
    if (ev && ev.detail) set(ev.detail.state);
  });
  /* Perf profile badlay to avatar quality bhi usi waqt badlay. */
  new MutationObserver(render).observe(document.body,
    { attributes: true, attributeFilter: ["data-perf"] });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", render);
  else render();

  window.PCAgentAvatarState = {
    set: set,
    get: function () { return current; },
    quality: quality,
    on: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    expressionFor: expressionFor,
    hologramFor: hologramFor,
    reducedMotion: reducedMotion,
    setMouthOpen: function (v) { mouthOpen = clamp01(v); },
    getMouthOpen: function () { return mouthOpen; },
    setSpeakingLevel: function (v) { speakingLevel = clamp01(v); },
    getSpeakingLevel: function () { return speakingLevel; },
    STATES: STATES.slice()
  };
})();
