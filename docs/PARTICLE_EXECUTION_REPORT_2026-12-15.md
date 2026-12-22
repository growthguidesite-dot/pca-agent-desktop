# PC Agent — Male Particle Human: Execution Report (First Task, Inspection Only)

Date: 2026-12-15. Ye sirf repository inspection aur report hai. Interface ya code
change nahi hua. Implementation user approval ke baad hogi.

## 1. Existing application architecture

- Desktop shell: Tauri v2 + Rust (`src-tauri/`), Windows WebView2 render.
  Main window `src/app.html` (nayi interface), purani `src/index.html` backup.
- Frontend: plain HTML/CSS/vanilla JS, koi framework nahi.
  `src/bridge.js` (1421 lines, backend/agent state), `src/live-call.js`
  (553, Gemini Live), `src/perf.js` (298, High/Balanced/Low), `src/app.js`
  (213, layout/nav), `src/app.css` (497).
- Local backend: Python sidecar `backend/` — `bridge.py` (local API),
  `hands.py`/`pc_agent.py` (PC automation), `features.py`, `vision.py`,
  `voice.py`, `control_overlay.py`, `settings_store.py`. PyInstaller onefile.
- Cloud: Cloudflare Worker `worker/src/index.js` (brain, memory/history DB,
  mobile remote, Gemini Live token/session).
- Installer: NSIS, signed auto-update public releases repo se.
- Remote UI bundle: `scripts/ui_bundle.py` UI_FILES list signed bundle banata
  hai; vendor/model installer se atay hain, bundle se nahi.

## 2. Current avatar implementation — asal haalat

Do alag cheezein maujood hain, dono local hain, push/deploy/release nahi hua:

A. **Solid Nova integrated (approved character):** `src/avatar-holo3d.js`
   (626 lines) approved male humanoid ko center stage mein render karta hai,
   hologram shader asal meshes par, states asal agent events par,
   `src/avatar-lipsync.js` (73) playback volume se munh, `src/avatar-state.js`
   (143) state machine. `src/app.html` line 71 avatar stage, line 415 module
   script. Circuits Memory/Skills/Character/Settings asal panels, Agent Town
   `/api/jobs`, World Monitor `/api/world`. Tests backend 291/291, Worker
   69/69 reported. Windows live test baqi hai.

B. **Particle prototype (independent):** `src/particle-human.js` (169 lines)
   sirf `preview/particle-human.html` se import hota hai, main app se wired
   NAHI hai, `scripts/ui_bundle.py` UI_FILES mein bhi nahi. Mesh surface
   sampling, GPU BufferGeometry + GLSL ShaderMaterial, skinning weights aur
   blink/jaw morph deltas attributes mein. Teen previews A/B/C dikhaye ja
   chuke hain (software render, headless WebGL is machine par band hai).

Purane modules `src/avatar3d.js`, `src/avatar-hologram.js` bhi maujood hain
(pichli directions), app default solid Nova hai.

## 3. Current 3D rendering technology

- Three.js 0.180.0 local vendor (`src/vendor/three.module.min.js`,
  `three.core.min.js`, addons GLTFLoader), MIT licence files saath.
- `@pixiv/three-vrm` 3.6.1 (`src/vendor/three-vrm.module.min.js`), MIT.
- Koi CDN nahi, sab local bundled. CSP local model load allow karta hai.
- Solid path: GLTFLoader se `src/assets/avatar/nova.glb`, custom hologram
  shader (fresnel, controlled transparency), morph targets blink/smile/jaw.
- Particle path: BufferGeometry points, custom GLSL vertex/fragment,
  bone matrices uniform se skinning vertex shader mein.

## 4. Gemini Live audio architecture

`src/live-call.js` asal code se verify:
- Mic: `getUserMedia` (line 433), audio downsample karke 16 kHz PCM
  base64 WebSocket par (`audio/pcm;rate=16000`, line 409).
- Assistant audio: PCM chunks `playQueue` mein (line 507), `playNext()`
  24 kHz buffer bana kar play karta hai (line 150).
- Analyser: `playAnalyser` fftSize 1024 (line 84-86), playback chain
  BufferSource → analyser → destination. Lipsync samples isi se atay hain
  (line 51-54), sirf assistant awaaz, mic kabhi nahi.
- Interruption: `sc.interrupted` (line 485) par queue clear, munh foran band.
- `setupComplete` (463), `turnComplete` (510) lifecycle events maujood.
- **Viseme timestamps available NAHI hain.** Gemini Live sirf PCM audio aur
  transcription deta hai, phoneme timing nahi. Is liye speaking animation
  amplitude-driven approximation hogi, phoneme-perfect dawa kabhi nahi hoga.

## 5. Exact files jo modify hongi (approval ke baad)

- `src/app.html` — particle module script + solid/particle toggle UI.
- `src/avatar-holo3d.js` — stage controller dono renderers ko sambhale,
  ya particle mode par delegate kare.
- `src/live-call.js` — sirf analyser amplitude particle controller tak
  pohanchana, maujooda pipeline change nahi.
- `src/avatar-state.js` — states particle controller ko bhi jayen.
- `src/perf.js` — particle quality counts perf profile se juden.
- `scripts/ui_bundle.py` — `particle-human.js` UI_FILES mein add.
- `tests/test_ui_bundle.py` + naya particle test file.
- Backend/Worker files change NAHI hongi.

## 6. Exact new modules required

- `src/particle-human.js` — maujood hai (prototype), integration ke liye
  stage lifecycle (mount/dispose/resize) aur state/audio API mukammal hoga.
- Koi aur naya module lazmi nahi; shader isi file mein hai. Agar file bari
  hui to `src/particle-shader.js` alag ho sakta hai, faisla implementation
  par, pehle se invent nahi.

## 7. Model sourcing aur licensing plan

- Current: VTubeMe Nova, source https://vtubeme.com/free-vrm-avatars,
  licence CC BY 4.0 (`src/assets/avatar/LICENSE-vtubeme-nova.md`), commercial
  use/modification/redistribution allowed, credit About mein lazmi.
  File `src/assets/avatar/nova.glb` 5,467,216 bytes, 16,867 triangles,
  73 joints, 66 morph targets (visemes aa/E/ih/oh/ou/PP/FF/TH/DD/kk/CH/SS/
  nn/RR, jawOpen, blink, brow, smile), 23 embedded textures. Free $0.
- Alternatives inspect shuda: VTubeMe Kai CC BY (49,799 tris, bhari, kapray
  body mesh ka hissa), Ara "The Gentleman" MakeHuman CC0 (55,688 tris,
  chehra uncanny), Rocketbox male MIT (mannequin, reject shuda).
- Hadd: photorealistic handsome chehra free licensed mein nahi mila; paid
  CGTrader options $24–$49 range mein thay, purchase approval ke baghair nahi.
- Baal Nova mein texture hain, alag geometry nahi — particle hairline sirf
  silhouette se parhegi, ye hadd pehle se wazeh hai.

## 8. Particle rendering implementation plan

- Sampling: triangle area ke hisaab se uniform surface sampling, region
  weights — head 6x, eyeballs 4x, eyelashes 6x, body 1x, outfit_top 0.85x,
  outfit_bottom 0.35x (kamar se neeche fade), shoes excluded. Outfit meshes
  silhouette ke liye shamil, lekin particles par kapray ka rang/texture nahi,
  T-shirt pehchani nahi jati.
- Attributes: position, normal, skinIndex/skinWeight, blink/jaw morph
  deltas, size, seed, region. Per-frame CPU geometry reconstruction nahi.
- GPU: BufferGeometry points, GLSL ShaderMaterial, vertex shader mein bone
  skinning + morph deltas + organic noise, fragment mein soft circular
  particle, cyan/blue/white/halka violet, controlled glow, chehra
  overexpose nahi.
- Quality: Low 20,000 / Balanced 50,000 / High 90,000 particles
  (`PARTICLE_QUALITY` prototype mein maujood), perf profile se juda hoga.
- Performance: Dell Latitude 5300 integrated UHD, discrete GPU nahi.
  Balanced default rakha jayega, Low fallback, hidden window render band,
  dispose lazmi. **Benchmark asal Windows hardware par hi hoga, abhi FPS/GPU
  ka koi dawa nahi.**

## 9. Potential technical risks

1. Chehray ki tafseel particle framing mein naram parhti hai; daarhi ki hadd
   munh ke gird roshan oval jaisi dikh sakti hai (preview mein dekha gaya).
2. Baal texture honay se hairline kamzor; premium hairstyle ka ehsaas
   particle mode mein mehdood hoga.
3. 90k particles integrated GPU par smoothness ghata sakte hain; quality
   auto-drop aur Balanced default lazmi hoga.
4. Software-render previews asal GPU look se mukhtalif ho sakte hain;
   Windows/WebView2 live test hi asal saboot hoga.
5. Lipsync amplitude approximation hai; zyada dawa karna trust torega.
6. Do renderers (solid + particle) stage par hon to memory/dispose ghalti
   se leak ho sakta hai; toggle par purana renderer dispose lazmi.
7. Model semi-realistic hai; particle glow chehray ki kamzori chhupa sakta
   hai lekin photorealistic nahi banayega.

## Gates A–E ki mojooda haalat

- Gate A (original male model): dikhaya ja chuka, Preview A.
- Gate B (particle conversion): dikhaya ja chuka, Preview B 50k, C 90k.
- Gate C (face/body movement particle geometry ke saath): animated preview
  mein blink/breathing/head/jaw parameter se hai; asal app mein sabit nahi.
- Gate D (real speaking animation): **baqi hai.** Asal Gemini Live audio se
  munh sirf integration + Windows live test par sabit hoga.
- Gate E (main app integration): approval ke baad, abhi nahi hua.

## Files inspected

`src/app.html`, `src/app.js`, `src/app.css`, `src/bridge.js`,
`src/live-call.js`, `src/perf.js`, `src/avatar-holo3d.js`,
`src/avatar-lipsync.js`, `src/avatar-state.js`, `src/avatar3d.js`,
`src/avatar-hologram.js`, `src/particle-human.js`, `src/index.html`,
`src/vendor/` (three 0.180, three-vrm 3.6.1, licences),
`src/assets/avatar/` (nova.glb, licences), `preview/particle-human.html`,
`backend/` listing, `worker/src/`, `src-tauri/`, `scripts/ui_bundle.py`,
`tests/` listing, `docs/PARTICLE_HUMAN_PLAN_2026-12-15.md`,
`docs/MALE_COMPANION_PLAN_2026-12-15.md`.
