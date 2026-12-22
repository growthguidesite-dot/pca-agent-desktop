/* PC Agent 3D avatar (Phase 2, 2026-12-15).
   Three.js + @pixiv/three-vrm, dono local vendor (src/vendor/README.md),
   CDN nahi. Model src/assets/avatar/dost.vrm hai (VRoid CC0 sample,
   dekho us folder ka README). Model na mile, renderer fail ho ya Low
   profile ho to Phase 1 fallback orb chalta hai — app kabhi crash nahi.
   Lipsync yahan NAHI hai: munh ki harkat Phase 3 (audio analyser) hai,
   speaking state mein sirf expression badalta hai, nakli munh nahi. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

var MODEL_URL = "assets/avatar/dost.vrm";
var api = { ready: false, failed: null, model: null };
window.PCAgentAvatar3D = api;

function stage() { return document.querySelector("#avatarStage"); }

function fail(reason) {
  api.ready = false;
  api.failed = reason;
  var el = stage();
  if (el) {
    el.setAttribute("data-avatar-mode", "fallback");
    var note = el.querySelector(".avatar-fallback-note");
    if (note) {
      note.hidden = false;
      note.textContent = reason;
    }
    var canvas = el.querySelector(".avatar-canvas");
    if (canvas) canvas.hidden = true;
    var orb = el.querySelector(".callorb");
    if (orb) orb.hidden = false;
  }
  if (window.PCAgentAvatarState) window.PCAgentAvatarState.set(
    window.PCAgentAvatarState.get());
}

function quality() {
  if (window.PCAgentAvatarState) return window.PCAgentAvatarState.quality();
  return "balanced";
}

async function init() {
  var el = stage();
  if (!el) return;
  if (quality() === "low") {
    fail("Low performance profile hai, is liye 3D avatar band hai — " +
      "ye fallback orb hai. Balanced ya High par avatar ayega.");
    return;
  }
  var canvas = el.querySelector(".avatar-canvas");
  if (!canvas) return;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas, alpha: true, antialias: quality() === "high"
    });
  } catch (e) {
    fail("3D renderer is machine par nahi chala, fallback orb hai. " +
      "Call aur kaam par asar nahi.");
    return;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,
    quality() === "high" ? 2 : 1.25));

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
  camera.position.set(0, 1.45, 1.15);
  camera.lookAt(0, 1.38, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  var key = new THREE.DirectionalLight(0xd8f4ff, 1.6);
  key.position.set(1.2, 2.2, 1.6);
  scene.add(key);
  var rim = new THREE.DirectionalLight(0x873cff, 0.7);
  rim.position.set(-1.6, 1.4, -1.2);
  scene.add(rim);

  var loader = new GLTFLoader();
  loader.register(function (parser) { return new VRMLoaderPlugin(parser); });

  var gltf;
  try {
    gltf = await loader.loadAsync(MODEL_URL);
  } catch (e) {
    fail("3D avatar model file abhi nahi lagi (dost.vrm) — ye fallback " +
      "orb hai, asal 3D nahi. Model lagne par yehi stage avatar dikhayegi.");
    renderer.dispose();
    return;
  }
  var vrm = gltf.userData.vrm;
  if (!vrm) {
    fail("Model file VRM nahi hai, fallback orb hai. Call aur kaam " +
      "par asar nahi.");
    renderer.dispose();
    return;
  }
  VRMUtils.rotateVRM0(vrm);
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  scene.add(vrm.scene);
  api.model = vrm;

  /* Baahein neeche: T-pose dost jaisa nahi lagta. */
  var humanoid = vrm.humanoid;
  function bone(name) {
    return humanoid ? humanoid.getNormalizedBoneNode(name) : null;
  }
  var armL = bone("leftUpperArm"), armR = bone("rightUpperArm");
  if (armL) armL.rotation.z = 1.15;
  if (armR) armR.rotation.z = -1.15;
  var head = bone("head"), chest = bone("chest") || bone("spine");

  /* Sar/ kandhay framing: model ki asal unchai se camera rakho. */
  var box = new THREE.Box3().setFromObject(vrm.scene);
  var height = Math.max(box.max.y, 1.2);
  camera.position.set(0, height * 0.86, height * 0.72);
  camera.lookAt(0, height * 0.82, 0);

  function resize() {
    var w = canvas.clientWidth || 260, h = canvas.clientHeight || 260;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);

  /* Expressions: asal agent state se, avatar-state.js ke map se. */
  var targetExpr = {}, currentExpr = {};
  function applyState(state) {
    targetExpr = window.PCAgentAvatarState
      ? window.PCAgentAvatarState.expressionFor(state) : {};
  }
  if (window.PCAgentAvatarState) {
    applyState(window.PCAgentAvatarState.get());
    window.PCAgentAvatarState.on(applyState);
  }
  var PRESETS = ["happy", "angry", "sad", "relaxed", "surprised"];
  function tickExpressions(dt) {
    if (!vrm.expressionManager) return;
    PRESETS.forEach(function (name) {
      var want = targetExpr[name] || 0;
      var now = currentExpr[name] || 0;
      now += (want - now) * Math.min(1, dt * 6);
      currentExpr[name] = now;
      try { vrm.expressionManager.setValue(name, now); } catch (e) {}
    });
  }

  /* Blink: 2.4-5 second ke darmiyan, 0.12 second band. */
  var blinkAt = 1.5 + Math.random() * 3, blinkPhase = 0;
  function tickBlink(t, dt) {
    if (!vrm.expressionManager) return;
    var v = 0;
    if (t >= blinkAt) {
      blinkPhase += dt;
      v = Math.sin(Math.min(blinkPhase / 0.24, 1) * Math.PI);
      if (blinkPhase >= 0.24) {
        blinkPhase = 0;
        blinkAt = t + 2.4 + Math.random() * 2.6;
      }
    }
    try { vrm.expressionManager.setValue("blink", v); } catch (e) {}
  }

  var clock = new THREE.Clock();
  var fpsCap = quality() === "high" ? 60 : 30;
  var acc = 0, running = true;
  document.addEventListener("visibilitychange", function () {
    running = !document.hidden;
    clock.getDelta();
  });

  function frame() {
    requestAnimationFrame(frame);
    if (!running || quality() === "low") return;
    var dt = Math.min(clock.getDelta(), 0.05);
    acc += dt;
    if (acc < 1 / fpsCap) return;
    var step = acc;
    acc = 0;
    var t = clock.elapsedTime;
    var state = window.PCAgentAvatarState
      ? window.PCAgentAvatarState.get() : "idle";
    /* Saans + halki sar harkat; listening mein jhukao, thinking mein
       nazar upar ki taraf sar. Ye sajawat hai, state asal event se hai. */
    if (chest) chest.rotation.x = Math.sin(t * 1.4) * 0.012;
    if (head) {
      head.rotation.y = Math.sin(t * 0.55) * 0.06;
      head.rotation.z = state === "listening" ? 0.07
        : Math.sin(t * 0.4) * 0.02;
      head.rotation.x = state === "thinking" ? -0.1
        : Math.sin(t * 0.7) * 0.02;
    }
    tickExpressions(step);
    tickBlink(t, step);
    vrm.update(step);
    renderer.render(scene, camera);
  }

  canvas.hidden = false;
  var orb = el.querySelector(".callorb");
  if (orb) orb.hidden = true;
  api.ready = true;
  if (window.PCAgentAvatarState) window.PCAgentAvatarState.set(
    window.PCAgentAvatarState.get());
  frame();
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", function () {
    init().catch(function () {
      fail("3D avatar load nahi hua, fallback orb hai.");
    });
  });
else
  init().catch(function () {
    fail("3D avatar load nahi hua, fallback orb hai.");
  });
