/* PC Agent futuristic hologram avatar (prototype, 2026-12-15).
   User faisla: VRoid character pasand nahi aye, hologram jesa dost
   chahiye, aur laganay se pehle preview dekh kar faisla hoga. Is liye
   ye module app mein default ON nahi hai — preview page
   (preview/hologram-preview.html) isay chalati hai, app ki asal screen
   par tabhi lagega jab user approve kare.
   Koi external model nahi: sar/kandhay procedural lathe geometry se,
   fresnel glow + scanlines shader se, aankhein blink karti hain, munh
   mouthOpen parameter se khulta hai. Lipsync yahan NAHI hai — woh
   Phase 3 mein audio analyser is parameter ko chalayega; abhi munh
   sirf parameter par hilta hai, nakli lipsync ka dawa nahi. */
import * as THREE from "three";

var TOKENS = { cyan: "#00D9FF", blue: "#1677FF", purple: "#873CFF",
  green: "#00E6A0", amber: "#FFB703" };

/* Teen look variants preview ke liye. Asal state rang avatar-state.js
   ke profile se atay hain; variant sirf base look badalta hai. */
export var VARIANTS = {
  cyan: { label: "Cyan hologram chehra, rings ke saath",
    base: TOKENS.cyan, rings: true, particles: 1.0, wire: 0.16,
    face: true, scan: 1.0 },
  purple: { label: "Purple-blue zyada futuristic",
    base: TOKENS.purple, rings: true, particles: 1.4, wire: 0.3,
    face: true, scan: 1.6 },
  minimal: { label: "Minimal orb-face hologram",
    base: TOKENS.cyan, rings: false, particles: 0.25, wire: 0.05,
    face: false, scan: 0.5 }
};

function profileFor(state) {
  if (window.PCAgentAvatarState)
    return window.PCAgentAvatarState.hologramFor(state);
  return { color: TOKENS.cyan, glow: 0.8, ring: 0.3, tilt: 0, smile: 0.4 };
}
function qualityOf() {
  return window.PCAgentAvatarState
    ? window.PCAgentAvatarState.quality() : "balanced";
}
function reducedMotion() {
  return !!(window.PCAgentAvatarState &&
    window.PCAgentAvatarState.reducedMotion());
}

var VERT = [
  "varying vec3 vNormal; varying vec3 vView; varying float vY;",
  "void main(){",
  "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
  "  vNormal = normalize(normalMatrix * normal);",
  "  vView = normalize(-mv.xyz); vY = position.y;",
  "  gl_Position = projectionMatrix * mv; }"
].join("\n");
var FRAG = [
  "uniform vec3 uColor; uniform float uTime; uniform float uGlow;",
  "uniform float uScan; uniform float uFlicker;",
  "varying vec3 vNormal; varying vec3 vView; varying float vY;",
  "void main(){",
  "  float fres = pow(1.0 - abs(dot(normalize(vNormal),",
  "    normalize(vView))), 2.0);",
  "  float scan = 0.72 + 0.28 * sin(vY * 90.0 * uScan - uTime * 3.0);",
  "  float a = (0.08 + fres * 0.8) * uGlow * scan * uFlicker;",
  "  gl_FragColor = vec4(uColor * (0.75 + fres * 1.1), a); }"
].join("\n");

function headGeometry(segments) {
  /* Sar, gardan aur kandhon ka silhouette ek lathe profile se. */
  var pts = [
    [0.02, -1.04], [0.55, -1.02], [0.80, -0.90], [0.74, -0.74],
    [0.40, -0.60], [0.21, -0.50], [0.20, -0.32], [0.31, -0.24],
    [0.43, -0.06], [0.47, 0.18], [0.45, 0.42], [0.35, 0.65],
    [0.17, 0.79], [0.02, 0.85]
  ].map(function (p) { return new THREE.Vector2(p[0], p[1]); });
  var geo = new THREE.LatheGeometry(pts, segments);
  geo.scale(1, 1, 0.82);
  geo.computeVertexNormals();
  return geo;
}

export function createHologram(canvas, opts) {
  opts = opts || {};
  var variant = VARIANTS[opts.variant] || VARIANTS.cyan;
  var quality = opts.quality || qualityOf();
  var state = opts.state || "idle";
  var api = { ready: false, failed: null, mode: "hologram",
    variant: opts.variant || "cyan" };

  if (quality === "low") {
    api.failed = "Low performance profile hai, hologram band hai — " +
      "fallback orb chalega.";
    return api;
  }
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true,
      antialias: quality === "high", preserveDrawingBuffer: true });
  } catch (e) {
    api.failed = "3D renderer is machine par nahi chala, fallback orb hai.";
    return api;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,
    quality === "high" ? 2 : 1.25));

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  camera.position.set(0, 0.05, 3.4);
  camera.lookAt(0, -0.08, 0);

  var group = new THREE.Group();
  scene.add(group);
  var headGroup = new THREE.Group();
  group.add(headGroup);

  var uniforms = {
    uColor: { value: new THREE.Color(variant.base) },
    uTime: { value: 0 }, uGlow: { value: 0.8 },
    uScan: { value: variant.scan }, uFlicker: { value: 1 }
  };
  var holoMat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: uniforms,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  var geo = headGeometry(quality === "high" ? 56 : 36);
  var head = new THREE.Mesh(geo, holoMat);
  headGroup.add(head);
  var wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: new THREE.Color(variant.base), wireframe: true,
    transparent: true, opacity: variant.wire,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  wire.scale.setScalar(1.003);
  headGroup.add(wire);

  /* Futuristic cap/visor arc sar ke upar. */
  var cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.50, 28, 10, 0, Math.PI * 2, 0,
      Math.PI * 0.42),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(variant.base),
      wireframe: true, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  cap.scale.set(1, 1.05, 0.86);
  cap.position.y = 0.22;
  cap.rotation.x = -0.18;
  headGroup.add(cap);

  function glowMat(opacity) {
    return new THREE.MeshBasicMaterial({
      color: new THREE.Color(variant.base), transparent: true,
      opacity: opacity, blending: THREE.AdditiveBlending,
      depthWrite: false });
  }
  /* Aankhein: blink scaleY se. */
  var eyes = [];
  [-0.17, 0.17].forEach(function (x) {
    var eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12),
      glowMat(0.95));
    eye.scale.set(1.5, 0.75, 0.5);
    eye.position.set(x, 0.22, 0.40);
    headGroup.add(eye);
    eyes.push(eye);
    var brow = new THREE.Mesh(
      new THREE.TorusGeometry(0.085, 0.011, 8, 24, Math.PI * 0.8),
      glowMat(0.8));
    brow.position.set(x, 0.33, 0.405);
    brow.rotation.z = Math.PI * 0.1;
    headGroup.add(brow);
  });
  /* Naak ki halki lakeer. */
  var nose = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014,
    0.20, 8), glowMat(0.55));
  nose.position.set(0, 0.04, 0.45);
  nose.rotation.x = 0.25;
  headGroup.add(nose);

  /* Munh: smile arc aur khula ring, mouthOpen parameter se. */
  var mouthGroup = new THREE.Group();
  mouthGroup.position.set(0, -0.17, 0.405);
  headGroup.add(mouthGroup);
  var smileArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.10, 0.013, 8, 32, Math.PI), glowMat(0.95));
  smileArc.rotation.z = Math.PI;
  mouthGroup.add(smileArc);
  var mouthRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.085, 0.014, 8, 32), glowMat(0.95));
  mouthRing.visible = false;
  mouthGroup.add(mouthRing);
  var mouthInner = new THREE.Mesh(new THREE.CircleGeometry(0.08, 24),
    glowMat(0.0));
  mouthGroup.add(mouthInner);

  /* Orbital rings aur particles. */
  var rings = [];
  if (variant.rings) {
    [[1.02, 0.35, 0.5], [1.14, -0.25, -0.35], [0.92, 1.15, 0.2]]
      .forEach(function (r, i) {
        var ring = new THREE.Mesh(
          new THREE.TorusGeometry(r[0], 0.008, 8, 96), glowMat(0.5));
        ring.rotation.set(r[1], r[2], 0);
        ring.userData.speed = (i % 2 ? -1 : 1) * (0.25 + i * 0.12);
        group.add(ring);
        rings.push(ring);
      });
  }
  var pCount = Math.round((quality === "high" ? 900 : 350) *
    variant.particles);
  var pGeo = new THREE.BufferGeometry();
  var pos = new Float32Array(pCount * 3);
  for (var i = 0; i < pCount; i++) {
    var a = Math.random() * Math.PI * 2;
    var rad = 0.75 + Math.random() * 0.75;
    pos[i * 3] = Math.cos(a) * rad;
    pos[i * 3 + 1] = -1.15 + Math.random() * 2.3;
    pos[i * 3 + 2] = Math.sin(a) * rad * 0.7;
  }
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  var particles = new THREE.Points(pGeo, new THREE.PointsMaterial({
    color: new THREE.Color(variant.base), size: 0.02, transparent: true,
    opacity: 0.65, blending: THREE.AdditiveBlending,
    depthWrite: false }));
  group.add(particles);

  /* Projection base: neeche roshni ka cone aur disc rings. */
  var cone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 1.0, 0.55, 48, 1, true),
    glowMat(0.07));
  cone.position.y = -1.32;
  group.add(cone);
  [0.62, 0.85, 1.05].forEach(function (r) {
    var disc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.01, 8, 72),
      glowMat(0.55));
    disc.rotation.x = Math.PI / 2;
    disc.position.y = -1.58;
    group.add(disc);
  });

  var colorMats = [wire.material, cap.material, particles.material,
    cone.material].concat(rings.map(function (r) { return r.material; }));
  headGroup.traverse(function (o) {
    if (o.material && o.material.color &&
        colorMats.indexOf(o.material) < 0) colorMats.push(o.material);
  });

  var targetColor = new THREE.Color(variant.base);
  var curGlow = 0.8, curRing = 0.3, curTilt = 0, curSmile = 0.4;
  function applyState(s) {
    state = s;
    var p = profileFor(s);
    /* Variant ka base rang idle mein; state rang baqi states mein.
       Purple variant mein thinking/idle purple hi rehta hai. */
    targetColor.set(s === "idle" ? variant.base : p.color);
    api._profile = p;
  }
  applyState(state);
  if (window.PCAgentAvatarState && !opts.fixedState)
    window.PCAgentAvatarState.on(applyState);

  function resize() {
    var w = canvas.clientWidth || 480, h = canvas.clientHeight || 480;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (window.ResizeObserver && !opts.fixedSize)
    new ResizeObserver(resize).observe(canvas);

  var clock = new THREE.Clock();
  var fpsCap = quality === "high" ? 60 : 30;
  var acc = 0, running = true, raf = 0;
  var blinkAt = 1.6, blinkPhase = 0;
  var still = reducedMotion() || !!opts.still;

  function renderOnce(t) {
    var p = api._profile || profileFor(state);
    var mouth = opts.mouthOpen != null ? opts.mouthOpen
      : (window.PCAgentAvatarState
        ? window.PCAgentAvatarState.getMouthOpen() : 0);
    var level = opts.speakingLevel != null ? opts.speakingLevel
      : (window.PCAgentAvatarState
        ? window.PCAgentAvatarState.getSpeakingLevel() : 0);
    curGlow += ((p.glow + level * 0.35) - curGlow) * 0.08;
    curRing += (p.ring - curRing) * 0.05;
    curTilt += (p.tilt - curTilt) * 0.05;
    curSmile += (p.smile - curSmile) * 0.08;
    uniforms.uColor.value.lerp(targetColor, 0.06);
    colorMats.forEach(function (m) { m.color.copy(uniforms.uColor.value); });
    uniforms.uTime.value = t;
    uniforms.uGlow.value = curGlow *
      (state === "listening" ? 1 + Math.sin(t * 3.2) * 0.08 : 1);
    uniforms.uFlicker.value = still ? 1
      : 0.96 + Math.sin(t * 47) * 0.02 + Math.sin(t * 13.7) * 0.02;

    group.position.y = still ? 0 : Math.sin(t * 1.4) * 0.03;
    headGroup.rotation.z = curTilt * 0.6 +
      (still ? 0 : Math.sin(t * 0.5) * 0.02);
    headGroup.rotation.x = curTilt +
      (still ? 0 : Math.sin(t * 0.7) * 0.015);
    headGroup.rotation.y = still ? 0 : Math.sin(t * 0.45) * 0.07;

    var blink = 1;
    if (!still && t >= blinkAt) {
      blinkPhase += 1 / 30;
      blink = 1 - Math.sin(Math.min(blinkPhase / 0.24, 1) * Math.PI) * 0.9;
      if (blinkPhase >= 0.24) {
        blinkPhase = 0;
        blinkAt = t + 2.4 + Math.random() * 2.6;
      }
    }
    eyes.forEach(function (e) { e.scale.y = 0.75 * blink; });

    smileArc.visible = mouth < 0.05;
    smileArc.scale.set(1, 0.25 + curSmile * 0.75, 1);
    mouthRing.visible = mouth >= 0.05;
    mouthRing.scale.set(1.2, 0.2 + mouth * 1.0, 1);
    mouthInner.material.opacity = mouth * 0.45;
    mouthInner.scale.set(1.15, 0.2 + mouth * 0.95, 1);

    if (!still) {
      rings.forEach(function (r) {
        r.rotation.z += r.userData.speed * curRing * 0.02;
        r.rotation.y += r.userData.speed * curRing * 0.012;
      });
      particles.rotation.y = t * 0.05 * (0.4 + curRing);
    }
    renderer.render(scene, camera);
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!running || qualityOf() === "low") return;
    var dt = Math.min(clock.getDelta(), 0.05);
    acc += dt;
    if (acc < 1 / fpsCap) return;
    acc = 0;
    renderOnce(clock.elapsedTime);
  }
  document.addEventListener("visibilitychange", function () {
    running = !document.hidden;
    clock.getDelta();
  });

  api.setState = applyState;
  api.renderOnce = renderOnce;
  api.stop = function () {
    cancelAnimationFrame(raf);
    renderer.dispose();
  };
  api.ready = true;
  /* Preview/screenshot ke liye kuch frames chala kar rang settle karo. */
  for (var k = 0; k < 24; k++) renderOnce(1.2 + k * 0.05);
  if (!opts.still) frame();
  return api;
}
