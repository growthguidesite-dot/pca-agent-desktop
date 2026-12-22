# PC Agent — Stonic-Inspired Male AI Companion Plan (2026-12-15)

Stage: Phase 1–7 preview tak. Step 8 approval par ruka hai. Integration, purchase,
push, deploy, release kuch nahi hua.

## Phase 1 — Repository inspection (asal files, guess nahi)

- Frontend: plain HTML/CSS/vanilla JS, koi framework nahi. Nayi screen
  `src/app.html` + `src/app.css` + `src/app.js` (385/469/82 lines), purani
  `src/index.html` (2102 lines) backup. `src/bridge.js` (1421) frontend-backend
  communication, `src/live-call.js` (553) Gemini Live, `src/perf.js` (298)
  High/Balanced/Low, `src/avatar-state.js`, `src/avatar3d.js`,
  `src/avatar-hologram.js`, `src/avatar-holo3d.js`, `src/avatar-lipsync.js`,
  `src/avatar.css`, `src/indicator.html` control overlay.
- Windows desktop: Tauri 2 (`src-tauri/tauri.conf.json`, main window `app.html`,
  frontendDist `../src`, NSIS bundle, updater), Rust `src-tauri/src/lib.rs`,
  Python sidecar `backend/bridge.py` (2166) local API 127.0.0.1, PyInstaller.
- Three.js: local vendor `src/vendor/` — three 0.180.0 + @pixiv/three-vrm
  3.6.1, dono MIT, CDN nahi, takreeban 1.1 MB. GLTFLoader addons maujood.
- Current 3D models: `src/assets/avatar/rocketbox-female.glb` (MIT, female,
  reject shuda), preview mein `preview/models/` nova/sky/ember (VTubeMe
  CC BY 4.0), gala-guest + ara-gentleman (MakeHuman CC0), rocketbox-female.
- Gemini Live: `src/live-call.js` — mic `getUserMedia`, 16 kHz PCM bhejta hai,
  assistant audio 24 kHz PCM `playQueue`/`playNext()` se bajta hai,
  `playAnalyser` playback par laga hai (BufferSource → analyser → destination),
  `setupComplete`, `sc.interrupted`, `sc.turnComplete` events maujood.
  Token `backend/bridge.py` `/api/live/token` se, key frontend mein nahi.
- Memory/skills/automation/approval: `backend/bridge.py` routes `/api/memory`,
  `/api/skills`, `/api/conversation`, `/api/history`, `/api/persona`,
  `/api/mood`, `/api/settings`, `/api/command`, `/api/jobs`,
  `/api/jobs/<id>/approve`, `/api/jobs/<id>/stop`, `/api/remote/pair`.
  Automation `backend/hands.py`, brain `backend/pc_agent.py`,
  `backend/features.py`, vision `backend/vision.py`, settings
  `backend/settings_store.py`. Cloud brain `worker/src/index.js`.
- Frontend-backend map: `src/bridge.js` Tauri `get_bridge_info` se port leta
  hai, phir `fetch(http://127.0.0.1:<port>/api/...)`. `setAgentState()` ek hi
  state nizam hai jo avatar ko bhi event deta hai.
- Bundle: `scripts/ui_bundle.py` UI_FILES mein app/avatar files hain; vendor
  aur model remote bundle se bahar, installer se atay hain. CSP
  `connect-src 'self' pcui: http://127.0.0.1:* wss://generativelanguage.googleapis.com`.

## Phase 3 — Teen male candidates (asal file inspect)

### 1. VTubeMe Nova — SELECTED preview ke liye
- Source: https://vtubeme.com/free-vrm-avatars (Nova page wahi se)
- Licence: CC BY 4.0 — commercial, modification, redistribution allowed,
  credit lazmi: "Avatar model by VTubeMe (https://vtubeme.com)".
- File inspect: `preview/models/nova.glb` 5,467,216 bytes, 16,867 triangles,
  10 meshes, 73 joints, 23 textures, 66 morph targets.
- Blendshapes: eyeBlink L/R, eyeWide, eyeSquint, eyeLook up/down/in/out,
  brow down/inner/outer, cheekPuff/Squint, noseSneer, mouthSmile/Frown/Pucker/
  Press/Stretch/Dimple/Roll/Shrug/UpperUp/LowerDown/Funnel/Left/Right/Close,
  jawOpen/Forward/Left/Right, visemes aa E ih oh ou PP FF TH DD kk CH SS nn RR sil.
- Face/hair/body: adult male, side-part baal, halki daarhi, mature jawline,
  teal sweater. Semi-realistic, photorealistic nahi. Dell Latitude 5300 par halka.
- Qeemat: free, $0.

### 2. Ara 3D Gen "The Gentleman" (MakeHuman)
- Source: https://github.com/olatunde85/3d-gen , builder https://www.ara3dgen.com/
- Licence: character data MakeHuman CC0 1.0 public domain, commercial allowed,
  credit lazmi nahi; generator code MIT.
- File inspect: `preview/models/ara-gentleman.glb` asal export
  (`npx ara3d export --preset "The Gentleman" --detail medium --no-animations`),
  5,791,540 bytes, 55,688 triangles, 69 joints, 13 textures, 34 morph targets
  (blink, brow, jawOpen, mouthSmile/Frown/Pucker/Press/Stretch,
  viseme_aa/E/I/O/U/PP/FF/TH/DD/kk/CH/SS/nn/RR).
- Face/hair/body: realistic proportions, lekin MakeHuman chehra halka uncanny,
  outfit formal, triangles Nova se teen guna zyada — laptop par bhari.
- Qeemat: free, $0.

### 3. VTubeMe Kai
- Source: https://vtubeme.com/free-vrm-avatars/kai
- Licence: CC BY 4.0, commercial/modification/redistribution allowed, credit lazmi.
- Verification: official page par file se measured data — 49,799 triangles,
  47,277 vertices, 1.75 m, 54/55 humanoid bones, 118 shape keys, lip sync
  A/I/U/E/O, blink/wink, emotions joy/angry/sorrow/fun, 8.2 MB VRM 0.x.
  Hadd: is pass mein Kai ki asal file local download nahi ho saki (page se
  direct file link text fetch mein nahi mila), is liye local inspect Nova aur
  Gentleman jaisa nahi hua. Short dark hair, graphic tee — T-shirt wala look
  user ko pasand nahi, aur 49,799 tris laptop par bhari.
- Qeemat: free, $0.

Reject shuda raastay: VRoid Hub (anime look user ko pasand nahi aya),
Ready Player Me (31 Jan 2026 band), Rocketbox male (MIT, 67 blendshapes,
halka, lekin mannequin/business look user reject kar chuka),
Sketchfab/CGTrader paid (maslan CGTrader realistic male $34.99–$49,
RenderHub ARKit male $24 sale par) — purchase approval ke baghair nahi,
aur FBX conversion + licence sharaait alag jaanch mangti hain.

Selected wajah: Nova sab se halka, 66 morphs, mature male jawline/daarhi,
licence saaf, asal file inspect shuda. Hadd: semi-realistic, sweater outfit
hologram mein dissolve hoga, photorealistic handsome nahi.

## Phase 4–7 — Preview jo banaya

- `preview/male-companion.html` animated preview, states idle/listening/
  thinking/speaking, blink/breathing/head movement, core pulse, waveform.
  Munh preview parameter se hai, asal lipsync dawa nahi.
- `screenshots/male-companion-preview.png` 1600×900 asal Nova model software
  render (headless WebGL policy band hai is machine par), hologram material:
  translucent cyan, fresnel edge, scanlines halki, violet rim, fine particles,
  dissolve fade, chehra wazeh. Left Memory/Skills/Character/Settings circuits
  core se wired, right live Guftagu, bottom mic/call/stop/keyboard.
- Lipsync plan approval ke baad: `src/live-call.js` ke maujooda
  `playAnalyser` se amplitude, viseme morphs aa/E/oh/ou/PP/FF mapping,
  jawOpen, lip closure, interrupted par foran band. Phoneme timestamps
  Gemini Live se nahi miltay, ye audio-reactive approximation hoga,
  phoneme-perfect dawa nahi hoga.
- Performance plan: async load, High/Balanced/Low (`src/perf.js`),
  particle count quality se, hidden par render band, WebGL fail par orb fallback.

## Step 8 — Approval par ruka hai

Approval ke baad hi: full interface integration (`src/app.html` center),
Gemini Live lipsync wiring, circuits ko asal `/api/memory`, `/api/skills`,
`/api/persona`+`/api/mood`, `/api/settings` se connect, PC automation test,
Windows packaging test, bundled release ka alag faisla.
