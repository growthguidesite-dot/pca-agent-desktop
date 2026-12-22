/* PC Agent male digital human renderer (2026-12-15, user approved).
   Approved Preview B: VTubeMe Nova complete humanoid (sar, gardan,
   kandhay, torso, dono baazu asal meshes), hologram shader asal
   meshes par, koi sphere torso, scanline stripes, chest rings ya
   decorative boxes nahi. Model: assets/avatar/nova.glb, licence
   CC BY 4.0, credit Settings/About mein.
   State window.PCAgentAvatarState se (avatar-state.js hologramFor:
   rang/glow/ring/tilt/smile), state change smooth lerp se.
   User order 2026-12-15: chehra stationary, NO lip-sync, NO mouth
   animation. Sar/kandhon ke gird chhotay cyan particles floating,
   baalon mein halki breeze harkat shader se (hair alag mesh nahi,
   AvatarHead ke upar/peeche walay vertices hilte hain, chehra nahi).
   Fail-safe: WebGL/model fail, Low perf ya reduced-motion par page
   error nahi, voice block nahi (async load), fallback note dikhta
   hai aur window.PCAgentAvatar3D.ready=false rehta hai. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ParticleHuman, PARTICLE_QUALITY } from "./particle-human.js";

var MODEL_URL = "assets/avatar/nova.glb";
var PARTICLES_HIGH = 320, PARTICLES_BALANCED = 180;

/* Solid / particle toggle: user choice localStorage mein yaad rehti
   hai. Default solid hai (user order 2026-12-15: realistic stationary
   chehra, gird floating particles, lip-sync nahi);
   solid approved hologram bhi asal kaam karta hai. */
var MODE_KEY = "pcagent_avatar_mode";
function savedMode() {
  try {
    var m = localStorage.getItem(MODE_KEY);
    return m === "solid" || m === "particle" ? m : "solid";
  } catch (e) { return "solid"; }
}
var avatarMode = savedMode();
var api = { ready: false, mode: avatarMode, failed: null,
  dispose: dispose, setMode: setMode,
  getMode: function () { return avatarMode; },
  particleCount: function () {
    return particle ? particle.count : 0; } };
window.PCAgentAvatar3D = api;

/* ---- chhoti madad ---- */
function clamp01(v) {
  v = Number(v);
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
function canvasEl() { return document.getElementById("avatarCanvas"); }
function stageEl() {
  var c = canvasEl();
  if (c && c.closest) {
    var s = c.closest("#avatarStage");
    if (s) return s;
  }
  return document.querySelector("#avatarStage");
}
function perf() {
  if (window.PCAgentAvatarState && window.PCAgentAvatarState.quality)
    return window.PCAgentAvatarState.quality();
  var p = document.body && document.body.getAttribute("data-perf");
  return p === "low" || p === "high" ? p : "balanced";
}
function reducedMotion() {
  if (window.PCAgentAvatarState && window.PCAgentAvatarState.reducedMotion)
    return !!window.PCAgentAvatarState.reducedMotion();
  if (document.body && document.body.classList &&
      document.body.classList.contains("ui-reduced-motion")) return true;
  return !!(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function stateNow() {
  return window.PCAgentAvatarState ? window.PCAgentAvatarState.get() : "idle";
}
function profileFor(state) {
  if (window.PCAgentAvatarState && window.PCAgentAvatarState.hologramFor)
    return window.PCAgentAvatarState.hologramFor(state);
  return { color: "#00D9FF", glow: 0.85, ring: 0.35, tilt: 0, smile: 0.4 };
}
function syncStateUi() {
  /* avatar-state.js ka render() mode/note khud bhi sambhalta hai;
     yahan sirf usay dobara chalana hai taake stage asal haal dikhaye. */
  try {
    if (window.PCAgentAvatarState)
      window.PCAgentAvatarState.set(window.PCAgentAvatarState.get());
  } catch (e) {}
}

/* Fallback: canvas chhupao, orb + note dikhao, ready=false.
   Voice/chat par koi asar nahi — ye sirf tasveer hai. */
function showFallback(reason) {
  api.ready = false;
  if (reason) api.failed = reason;
  var el = stageEl();
  if (el) {
    el.setAttribute("data-avatar-mode", "fallback");
    var note = el.querySelector(".avatar-fallback-note");
    if (note) {
      if (reason) note.textContent = reason;
      note.hidden = false;
    }
    var c = canvasEl();
    if (c) c.hidden = true;
    var orb = el.querySelector(".callorb");
    if (orb) orb.hidden = false;
  }
  syncStateUi();
  /* avatar-state render note ko ready ke hisaab se chhupa sakta hai;
     fallback mein note lazmi dikhna chahiye, is liye aakhir mein
     dobara wazeh kar do. */
  if (el) {
    var n2 = el.querySelector(".avatar-fallback-note");
    if (n2) n2.hidden = false;
  }
}
function showCanvas() {
  var el = stageEl(), c = canvasEl();
  if (c) c.hidden = false;
  if (el) {
    el.setAttribute("data-avatar-mode", avatarMode);
    var note = el.querySelector(".avatar-fallback-note");
    if (note) note.hidden = true;
    var orb = el.querySelector(".callorb");
    if (orb) orb.hidden = true;
  }
}

/* ---- renderer haal ---- */
var renderer = null, scene = null, camera = null, model = null;
var particle = null, particleQuality = null;
var bones = {}, morphMeshes = [], points = null;
var particleBase = null, particleSeeds = null;
var uniforms = null;
var headBase = null, neckBase = null, spineBase = null;
var gazeNext = 3, gazeTarget = 0, gazeCur = 0;
var initialized = false, initializing = false, loadFailed = false;
var disposed = false, rafId = null, clock = null;
var tAnim = 0, frameAcc = 0, resizeObs = null, perfObs = null;
var motionQuery = null;

/* Smooth state profile: maujooda qeematein target ki taraf naram
   chalti hain, state badalne par jhatka nahi lagta. */
var cur = { color: new THREE.Color("#00D9FF"), glow: 0.85,
  ring: 0.35, tilt: 0, smile: 0.4, headDown: 0 };
var exprCur = {};   /* expression morph weights, smoothed */

/* State -> chehray ke morphs (smile profile se alag aata hai).
   Munh khulna yahan NAHI hai — woh lipsync parameter hai. */
var EXPRESSIONS = {
  idle:      { browOuterUpLeft: 0.05, browOuterUpRight: 0.05 },
  listening: { browInnerUp: 0.22, eyeLookOutLeft: 0.18,
               eyeLookInRight: 0.18 },
  thinking:  { browInnerUp: 0.4, eyeLookUpLeft: 0.45,
               eyeLookUpRight: 0.45, mouthPucker: 0.18 },
  speaking:  { browOuterUpLeft: 0.12, browOuterUpRight: 0.12 },
  working:   { browDownLeft: 0.18, browDownRight: 0.18,
               eyeSquintLeft: 0.15, eyeSquintRight: 0.15,
               mouthPressLeft: 0.12, mouthPressRight: 0.12 },
  approval:  { browInnerUp: 0.35, browOuterUpLeft: 0.3,
               browOuterUpRight: 0.3, eyeWideLeft: 0.35,
               eyeWideRight: 0.35 },
  done:      { browOuterUpLeft: 0.2, browOuterUpRight: 0.2 },
  offline:   { browInnerUp: 0.25, mouthFrownLeft: 0.3,
               mouthFrownRight: 0.3, eyeLookDownLeft: 0.3,
               eyeLookDownRight: 0.3 }
};
var HEAD_DOWN = { idle: 0, listening: 0.01, thinking: 0.05,
  speaking: 0, working: 0.04, approval: -0.02, done: -0.01,
  offline: 0.06 };

function setMorph(name, v) {
  for (var i = 0; i < morphMeshes.length; i++) {
    var o = morphMeshes[i], d = o.morphTargetDictionary || {};
    if (name in d) o.morphTargetInfluences[d[name]] = v;
  }
}

/* Munh: sirf asal lipsync parameter. weights() jo de wohi lagao,
   aur viseme_aa / jawOpen / viseme_E har frame getMouthOpen se
   bhar do agar weights mein na hon. Awaaz band = munh band. */
function applyMouth() {
  /* User order: NO lip-sync, NO mouth animation. Munh hamesha band,
     koi morph nahi lagta chahe awaaz chal rahi ho. */
  return 0;
}
function speakingLevel() {
  try {
    var st = window.PCAgentAvatarState;
    return st && st.getSpeakingLevel ? clamp01(st.getSpeakingLevel()) : 0;
  } catch (e) { return 0; }
}

/* ---- approved Preview B hologram shader ---- */
function hologramify(mat) {
  /* Approved Preview B shader: chehra wazeh, outfit energy suit,
     aankhein asal, koi scanline stripes nahi, controlled fresnel. */
  var isEye = /Eyeball|Cornea/i.test(mat.name || "");
  var isOutfit = /^outfit/i.test(mat.name || "");
  var isHead = /AvatarHead/i.test(mat.name || "");
  var m = new THREE.MeshPhysicalMaterial({
    map: mat.map || null, normalMap: mat.normalMap || null,
    color: isEye ? 0xffffff : new THREE.Color(0xd8f2ff),
    transparent: true, opacity: isEye ? 0.97 : 0.94,
    roughness: 0.42, clearcoat: 0.25,
    emissive: new THREE.Color(0x0a3d66),
    emissiveIntensity: isEye ? 0 : 0.05,
    side: THREE.FrontSide, depthWrite: true });
  m.customProgramCacheKey = function () {
    return "nova-holo-" + (isEye ? "eye" : isOutfit ? "outfit" : isHead ? "head" : "skin");
  };
  var mixAmt = isEye ? "0.0" : isOutfit ? "0.88" : "0.42";
  var fresAmt = isEye ? "0.08" : "0.42";
  m.onBeforeCompile = function (sh) {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = "varying vec3 vWp; varying vec3 vNw; " +
      "uniform float uTime;\n" +
      sh.vertexShader
      .replace("#include <skinning_vertex>",
        "#include <skinning_vertex>\n" + (isHead ?
        /* Baal alag mesh nahi (AvatarHead texture hai): sar ke
           upar/peeche walay vertices par halki breeze, chehra
           (saamne, aankhon se neeche) bilkul stationary. */
        " { float hairMask = smoothstep(1.685, 1.79, transformed.y)" +
        "     * smoothstep(0.10, -0.02, transformed.z" +
        "         - (transformed.y - 1.70) * 0.9);" +
        "   float breeze = sin(uTime * 1.7 + transformed.y * 22.0" +
        "       + transformed.x * 14.0) * 0.5" +
        "     + sin(uTime * 0.9 + transformed.x * 9.0) * 0.5;" +
        "   transformed.x += breeze * 0.0035 * hairMask;" +
        "   transformed.z += breeze * 0.0022 * hairMask;" +
        "   transformed.y += sin(uTime * 1.3 + transformed.x * 18.0)" +
        "       * 0.0016 * hairMask; }" : ""))
      .replace("#include <worldpos_vertex>",
        "#include <worldpos_vertex>\n" +
        " vWp=(modelMatrix*vec4(transformed,1.0)).xyz;\n" +
        " vNw=normalize(mat3(modelMatrix)*objectNormal);");
    sh.fragmentShader = ("varying vec3 vWp; varying vec3 vNw; " +
      "uniform float uTime; uniform float uGlow; uniform vec3 uColor;\n" +
      sh.fragmentShader)
      .replace("#include <map_fragment>", "#include <map_fragment>\n" +
        "      { float lum = dot(diffuseColor.rgb, " +
        "vec3(0.299,0.587,0.114));\n" +
        "        vec3 holo = mix(vec3(0.015,0.10,0.24), " +
        "vec3(0.55,0.92,1.0), pow(lum,0.85));\n" +
        "        diffuseColor.rgb = mix(diffuseColor.rgb, holo, " +
        mixAmt + "); }")
      .replace("#include <dithering_fragment>",
        "      { vec3 V = normalize(cameraPosition - vWp);\n" +
        "        float fres = pow(1.0 - abs(dot(normalize(vNw), V)), 2.6);\n" +
        "        gl_FragColor.rgb += uColor * fres * " + fresAmt +
        " * uGlow;\n" +
        "        gl_FragColor.rgb += vec3(0.40,0.18,0.88) * fres * " +
        "0.18 * uGlow;\n" +
        "        gl_FragColor.a *= mix(0.25, 1.0, " +
        "smoothstep(0.80, 1.02, vWp.y)); }\n" +
        "      #include <dithering_fragment>");
  };
  return m;
}

function buildScene() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 40);
  camera.position.set(0, 1.60, 1.02);   /* sar, gardan, kandhay */
  camera.lookAt(0, 1.55, 0);

  scene.add(new THREE.AmbientLight(0xbfe0ff, 0.5));
  var key = new THREE.DirectionalLight(0xfff0e4, 1.7);
  key.position.set(1.3, 2.5, 2.4); scene.add(key);
  var rim = new THREE.DirectionalLight(0x8a4dff, 2.0);
  rim.position.set(-2.3, 2.0, -1.9); scene.add(rim);
  var rim2 = new THREE.DirectionalLight(0x00c8ff, 1.7);
  rim2.position.set(2.1, 1.3, -1.7); scene.add(rim2);

  /* Chhotay cyan-blue glowing particles sar aur kandhon ke gird
     floating — chehra particles se nahi banta, chehra asal model. */
  var ppos = new Float32Array(PARTICLES_HIGH * 3);
  particleSeeds = new Float32Array(PARTICLES_HIGH * 2);
  for (var i = 0; i < PARTICLES_HIGH; i++) {
    var a = Math.random() * Math.PI * 2;
    var rad = 0.24 + Math.pow(Math.random(), 1.4) * 0.55;
    ppos[i * 3] = Math.cos(a) * rad;
    ppos[i * 3 + 1] = 1.28 + Math.random() * 0.72;
    ppos[i * 3 + 2] = -0.18 + Math.sin(a) * rad * 0.45;
    particleSeeds[i * 2] = Math.random() * Math.PI * 2;
    particleSeeds[i * 2 + 1] = 0.5 + Math.random();
  }
  particleBase = ppos.slice();
  var pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute("position", new THREE.BufferAttribute(ppos, 3));
  points = new THREE.Points(pgeo, new THREE.PointsMaterial({
    color: 0x7fe6ff, size: 0.0075, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
    sizeAttenuation: true }));
  scene.add(points);

  uniforms = { uTime: { value: 0 }, uGlow: { value: 1 },
    uColor: { value: new THREE.Color(0x00d9ff) } };
}

/* Particle character: wohi approved model, surface sampling se
   luminous particles. Quality perf profile se: Low 20k, Balanced
   50k, High 90k. Profile badlay to purana geometry dispose karke
   naya banta hai — per-frame reconstruction kabhi nahi. */
function buildParticle() {
  if (!model || !scene) return;
  var q = perf();
  if (particle && particleQuality === q) return;
  disposeParticle();
  particle = new ParticleHuman(model, { quality: q });
  particleQuality = q;
  particle.setPixelRatio(renderer ? renderer.getPixelRatio() : 1);
  scene.add(particle.points);
}
function disposeParticle() {
  if (!particle) return;
  if (scene) scene.remove(particle.points);
  particle.dispose();
  particle = null;
  particleQuality = null;
}
function applyModeVisibility() {
  if (model) model.visible = avatarMode === "solid";
  if (particle) particle.points.visible = avatarMode === "particle";
  if (points) points.visible = avatarMode === "solid";
}
function syncModeButtons() {
  document.querySelectorAll("[data-avatar-mode-btn]").forEach(
    function (b) {
      var on = b.getAttribute("data-avatar-mode-btn") === avatarMode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
}
function setMode(mode) {
  if (mode !== "solid" && mode !== "particle") return;
  avatarMode = mode;
  api.mode = mode;
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
  syncModeButtons();
  if (!initialized) { refreshMode(); return; }
  if (mode === "particle") buildParticle();
  applyModeVisibility();
  lastModeSig = null;
  refreshMode();
  if (reducedMotion()) renderStatic();
}

function applyPerfSettings() {
  if (!renderer) return;
  var p = perf();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,
    p === "high" ? 2 : p === "low" ? 1 : 1.5));
  if (avatarMode === "particle" && initialized) buildParticle();
  if (particle) particle.setPixelRatio(renderer.getPixelRatio());
  applyModeVisibility();
  if (points)
    points.geometry.setDrawRange(0,
      p === "high" ? PARTICLES_HIGH : PARTICLES_BALANCED);
  resize();
}
var lastSizeSig = "";
function resize() {
  var c = canvasEl();
  if (!c || !renderer || !camera) return;
  var w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;   /* overlay band hai; khulne par RO bulayega */
  var sig = w + "x" + h + "@" + renderer.getPixelRatio();
  if (sig !== lastSizeSig) {
    lastSizeSig = sig;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  if (reducedMotion() && initialized) renderStatic();
  else startLoop();   /* overlay khula hai to loop dobara chalao */
}

/* Ek frame ki poori haal: state profile smooth, expression, blink,
   munh (asal parameter), rings/particles/glow. dt=0 par static pose. */
var blinkNext = 2.2, blinkStart = -1;
var WHITE = new THREE.Color(0xffffff);
var tmpColor = new THREE.Color();
function poseFrame(dt) {
  var state = stateNow();
  var prof = profileFor(state);
  var k = dt > 0 ? 1 - Math.exp(-dt * 6) : 1;   /* smooth state change */
  cur.color.lerp(tmpColor.set(prof.color), k);
  cur.glow += (prof.glow - cur.glow) * k;
  cur.ring += (prof.ring - cur.ring) * k;
  cur.tilt += (prof.tilt - cur.tilt) * k;
  cur.smile += (prof.smile - cur.smile) * k;
  cur.headDown += ((HEAD_DOWN[state] || 0) - cur.headDown) * k;

  uniforms.uTime.value = tAnim;
  uniforms.uColor.value.copy(cur.color);
  uniforms.uGlow.value = cur.glow * 1.1 + speakingLevel() * 0.35;

  var amp = Math.max(0.25, Math.min(1, cur.glow));
  /* Chehra stationary: model/head/neck koi harkat nahi. Sirf baal
     breeze shader se aur gird particles floating hain. */

  /* Chehra: pehle sab saaf, phir smoothed expression + blink + munh */
  morphMeshes.forEach(function (o) { o.morphTargetInfluences.fill(0); });
  var target = {};   /* stationary chehra: expression morphs band */
  var base = {};
  Object.keys(base).forEach(function (n) { target[n] = base[n]; });
  var names = {};
  Object.keys(target).forEach(function (n) { names[n] = 1; });
  Object.keys(exprCur).forEach(function (n) { names[n] = 1; });
  Object.keys(names).forEach(function (n) {
    var want = target[n] || 0;
    var now = exprCur[n] || 0;
    now += (want - now) * k;
    if (Math.abs(now) < 0.001) now = 0;
    exprCur[n] = now;
    if (now) setMorph(n, now);
  });
  var blink = 0;
  if (dt > 0) {
    if (blinkStart < 0 && tAnim >= blinkNext) blinkStart = tAnim;
    if (blinkStart >= 0) {
      var bp = (tAnim - blinkStart) / 0.18;
      if (bp >= 1) {
        blinkStart = -1;
        blinkNext = tAnim + 2.4 + Math.random() * 2.4;
      } else blink = Math.sin(bp * Math.PI);
    }
  }
  setMorph("eyeBlinkLeft", blink);
  setMorph("eyeBlinkRight", blink);
  var mouth = applyMouth();
  /* Particle mode: wohi bones/morph haal particles par — blink
     shader mein, munh asal assistant-audio amplitude se (jaw
     morph delta), sar/saans bone skinning se. Geometry har frame
     dobara nahi banti, sirf uniforms badaltay hain. */
  if (avatarMode === "particle" && particle) {
    if (model) model.updateMatrixWorld(true);
    particle.setState(state, prof.color);
    particle.update(tAnim, mouth);
  }

  if (points && particleBase) {
    var attr = points.geometry.getAttribute("position");
    var n = Math.min(attr.count,
      perf() === "high" ? PARTICLES_HIGH : PARTICLES_BALANCED);
    for (var pi = 0; pi < n; pi++) {
      var ph = particleSeeds[pi * 2], sp = particleSeeds[pi * 2 + 1];
      attr.array[pi * 3] = particleBase[pi * 3] +
        Math.sin(tAnim * 0.35 * sp + ph) * 0.018;
      attr.array[pi * 3 + 1] = particleBase[pi * 3 + 1] +
        Math.sin(tAnim * 0.5 * sp + ph * 1.7) * 0.022;
      attr.array[pi * 3 + 2] = particleBase[pi * 3 + 2] +
        Math.cos(tAnim * 0.28 * sp + ph) * 0.012;
    }
    attr.needsUpdate = true;
    points.material.opacity = 0.55 + 0.35 * Math.min(1, cur.glow);
  }
}

function renderStatic() {
  if (!initialized || !renderer) return;
  poseFrame(0);           /* animation band, ek static frame */
  try { renderer.render(scene, camera); } catch (e) {}
}

function shouldRun() {
  return initialized && !disposed &&
    (perf() !== "low" || avatarMode === "particle") &&
    !reducedMotion() && !document.hidden;
}
function frame() {
  rafId = null;
  if (!shouldRun()) return;
  var c = canvasEl();
  if (!c || !c.clientWidth || !c.clientHeight) {
    /* Overlay band hai: loop roko, ResizeObserver khulne par
       resize() se dobara chala dega. CPU fazool nahi ghumta. */
    if (clock) clock.getDelta();
    return;
  }
  rafId = requestAnimationFrame(frame);
  var dt = Math.min(clock.getDelta(), 0.05);
  frameAcc += dt;
  var cap = perf() === "high" ? 0 : 1 / 30;   /* balanced 30fps cap */
  if (cap && frameAcc < cap) return;
  var step = frameAcc;
  frameAcc = 0;
  tAnim += step;
  poseFrame(step);
  try { renderer.render(scene, camera); } catch (e) { stopLoop(); }
}
function startLoop() {
  if (rafId != null || !shouldRun()) return;
  if (clock) clock.getDelta();   /* rukne ka waqt jump na banay */
  frameAcc = 0;
  rafId = requestAnimationFrame(frame);
}
function stopLoop() {
  if (rafId != null) cancelAnimationFrame(rafId);
  rafId = null;
}

/* Perf / reduced-motion / visibility badlay to haal dobara sambhalo.
   Body class ki har tabdeeli yahan aati hai, is liye signature
   badlay baghair kuch dobara mat karo (buffer re-alloc na ho). */
var lastModeSig = null;
function refreshMode() {
  if (disposed) return;
  var sig = avatarMode + "|" + perf() + "|" +
    (reducedMotion() ? "rm" : "anim") + "|" +
    (document.hidden ? "hidden" : "visible") + "|" +
    (initialized ? "ready" : loadFailed ? "failed" : "loading");
  if (sig === lastModeSig) return;
  lastModeSig = sig;
  if (loadFailed) { stopLoop(); showFallback(api.failed); return; }
  if (perf() === "low" && avatarMode === "solid") {
    stopLoop();
    showFallback("Low performance profile hai, is liye 3D hologram " +
      "band hai — ye fallback orb hai. Balanced ya High par hologram ayega.");
    return;
  }
  if (!initialized) { init(); return; }
  api.failed = null;
  showCanvas();
  api.ready = true;
  syncStateUi();
  applyPerfSettings();
  if (reducedMotion()) { stopLoop(); renderStatic(); }
  else startLoop();
}

async function init() {
  if (initialized || initializing || disposed || loadFailed) return;
  if (perf() === "low" && avatarMode === "solid") {
    refreshMode(); return; }
  var c = canvasEl();
  if (!c) return;   /* stage abhi nahi; DOMContentLoaded par dobara */
  initializing = true;
  try {
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: c, antialias: true, alpha: true });
    } catch (e) {
      loadFailed = true;
      showFallback("3D renderer is machine par nahi chala, fallback " +
        "orb hai. Call aur kaam par asar nahi.");
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    c.addEventListener("webglcontextlost", function (ev) {
      ev.preventDefault();
      stopLoop();
      loadFailed = true;
      showFallback("3D hologram ruk gaya hai, fallback orb hai. " +
        "Call aur kaam par asar nahi.");
    });

    buildScene();
    applyPerfSettings();

    /* Model async load: voice/chat kabhi block nahi hotay */
    var gltf;
    try {
      gltf = await new GLTFLoader().loadAsync(MODEL_URL);
    } catch (e) {
      loadFailed = true;
      showFallback("3D hologram model load nahi hua, fallback orb " +
        "hai. Call aur kaam par asar nahi.");
      return;
    }
    if (disposed) return;
    model = gltf.scene;
    model.traverse(function (o) {
      o.frustumCulled = false;
      if (o.isBone) bones[o.name] = o;
    });
    scene.add(model);
    morphMeshes = [];
    model.traverse(function (o) {
      if (!o.isSkinnedMesh) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      if (/outfit_shoes/.test(o.name) ||
          /outfit_shoes/.test(mats[0].name || "")) {
        o.visible = false; return;
      }
      var mapped = mats.map(function (m) { return hologramify(m); });
      o.material = mapped.length === 1 ? mapped[0] : mapped;
      if (o.morphTargetInfluences) morphMeshes.push(o);
    });
    /* Pose: baazu natural neeche, kohni halki mudi (approved preview) */
    model.updateMatrixWorld(true);
    function rotWorld(name, angle) {
      var b = bones[name];
      if (!b || !b.parent) return;
      var pq = new THREE.Quaternion();
      b.parent.getWorldQuaternion(pq);
      var wq = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 0, 1), angle);
      b.quaternion.premultiply(
        pq.clone().invert().multiply(wq).multiply(pq));
    }
    rotWorld("LeftArm", -0.98); rotWorld("RightArm", 0.98);
    rotWorld("LeftForeArm", -0.18); rotWorld("RightForeArm", 0.18);
    model.updateMatrixWorld(true);
    headBase = bones.Head ? bones.Head.rotation.clone() : null;
    neckBase = bones.Neck ? bones.Neck.rotation.clone() : null;
    spineBase = bones.Spine2 ? bones.Spine2.rotation.clone() : null;

    clock = new THREE.Clock();
    initialized = true;
    api.failed = null;
    if (avatarMode === "particle") buildParticle();
    applyModeVisibility();
    if (perf() === "low" && avatarMode === "solid") {
      refreshMode(); return; }
    showCanvas();
    applyPerfSettings();   /* load ke darmiyan perf badla ho to bhi sahi */
    /* Pehla frame: canvas chhupa ho tab bhi buffer tayyar rakho */
    poseFrame(0);
    try { renderer.render(scene, camera); } catch (e) {}
    api.ready = true;      /* model load ho gaya, hologram tayyar */
    syncStateUi();
    if (reducedMotion()) renderStatic();
    else startLoop();
  } catch (e) {
    /* Koi bhi ghair mutawaqqa kharabi page error na banay */
    loadFailed = true;
    showFallback("3D hologram load nahi hua, fallback orb hai. " +
      "Call aur kaam par asar nahi.");
  } finally {
    initializing = false;
  }
}

function dispose() {
  if (disposed) return;
  disposed = true;
  stopLoop();
  if (resizeObs) resizeObs.disconnect();
  if (perfObs) perfObs.disconnect();
  document.removeEventListener("visibilitychange", onVisibility);
  if (motionQuery && motionQuery.removeEventListener)
    motionQuery.removeEventListener("change", refreshMode);
  disposeParticle();
  if (scene) {
    scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      var mats = Array.isArray(o.material) ? o.material
        : (o.material ? [o.material] : []);
      mats.forEach(function (m) {
        if (m.map) m.map.dispose();
        if (m.normalMap) m.normalMap.dispose();
        m.dispose();
      });
    });
  }
  if (renderer) renderer.dispose();
  api.ready = false;
  initialized = false;
}
function onVisibility() {
  if (document.hidden) stopLoop();   /* window hidden: render band */
  else refreshMode();
}

/* ---- shuruaat: observers + async init, kuch block nahi ---- */
function boot() {
  var c = canvasEl();
  if (c && window.ResizeObserver) {
    resizeObs = new ResizeObserver(resize);
    resizeObs.observe(c);
    if (c.parentElement) resizeObs.observe(c.parentElement);
  }
  if (document.body && window.MutationObserver) {
    perfObs = new MutationObserver(refreshMode);
    perfObs.observe(document.body,
      { attributes: true, attributeFilter: ["data-perf", "class"] });
  }
  document.addEventListener("visibilitychange", onVisibility);
  if (window.matchMedia) {
    motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.addEventListener)
      motionQuery.addEventListener("change", refreshMode);
  }
  /* State badlay aur animation band ho (reduced-motion) to static
     frame naye rang/expression ke saath dobara banao */
  if (window.PCAgentAvatarState && window.PCAgentAvatarState.on)
    window.PCAgentAvatarState.on(function () {
      if (initialized && reducedMotion() &&
          (perf() !== "low" || avatarMode === "particle"))
        renderStatic();
    });
  document.querySelectorAll("[data-avatar-mode-btn]").forEach(
    function (b) {
      b.addEventListener("click", function () {
        setMode(b.getAttribute("data-avatar-mode-btn"));
      });
    });
  syncModeButtons();
  refreshMode();
}
if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", boot);
else boot();

export default api;
