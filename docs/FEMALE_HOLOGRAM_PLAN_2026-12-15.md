# PC Agent — Female Hologram Avatar: Plan + Preview (2026-12-15)

Stage saaf hai: ye preview aur local prototype hai. App ki asal screen
par default nahi laga, push/deploy/release nahi hua. User preview dekh
kar faisla karega ke lagana hai ya nahi.

## User spec (khulasa)

- Futuristic female AI character, semi-transparent holographic skin,
  cyan/electric-blue glowing edges, subtle purple highlights, glowing
  eyes, floating particles, premium sci-fi.
- Natural face proportions, cartoon robot nahi, static image final nahi.
- Three.js + properly licensed GLB/VRM, @pixiv/three-vrm agar VRM ho,
  morph targets/blendshapes lazmi.
- States: idle, listening, thinking, speaking, interrupted (speaking
  foran ruke). Maujooda working/approval/done/offline bhi rehte hain.
- Lipsync asal assistant audio playback se, mic se nahi. Pehle Web
  Audio volume se jaw/mouth, phir viseme AA EE OH OU FV MBP agar model
  support kare. Volume ko phoneme lipsync nahi kaha jayega.
- Orb ki jagah avatar; controls, transcript, voice settings, stop
  preserve. Performance High/Balanced/Low, fallback orb, voice playback
  avatar load se block na ho, CSP/local assets, ui_bundle.

## Repo inspect (maujooda halat)

- `src/index.html`: call overlay mein `#avatarStage`, canvas, fallback
  orb, controls/transcript/voice select maujood (Phase 1).
- `src/avatar-state.js`: asal agent state se stage, quality profile,
  ab hologram state profiles (rang/glow/ring/tilt/smile) aur
  `mouthOpen`/`speakingLevel` parameters bhi.
- `src/avatar3d.js`: Three.js 0.180 + three-vrm 3.6.1 local vendor,
  VRM load ki koshish, model na mile to fallback. Ye app mein pehle se
  hai lekin model file nahi, is liye fallback orb hi dikhta hai.
- `src/live-call.js`: Gemini Live PCM playback `playQueue/playNext`
  24 kHz, `clearPlayback`, `sc.interrupted`, `setupComplete`,
  `turnComplete` — lipsync yahin se jurega, mic se nahi.
- `src/perf.js`: High/Balanced/Low + reduced-motion.
- `scripts/ui_bundle.py`: avatar JS/CSS bundle mein, vendor/model nahi.
- CSP mein local model load ka chhota izafa pehle se hai
  (`connect-src 'self' pcui:`, `img-src blob:`), bahari site nahi khuli.

## Female model options (licence/size/blendshapes)

### 1. Microsoft Rocketbox Female_Adult_07 — preview mein istemal
- Licence: MIT (Microsoft). Use/change/sell/redistribute allowed,
  licence notice saath rakhna hai.
- File: GLB 4.48 MB, 8,308 triangles — Dell Latitude 5300 ke liye halka.
- Blendshapes: 67 morph targets, jin mein 15 Oculus visemes
  (`viseme_aa/E/I/O/U/FF/PP` waghera = AA EE OH OU FV MBP), ARKit
  jawOpen, eyeBlink, mouthSmile, brow shapes.
- Look: realistic female, baal peeche bandhay, business jacket.
  Hologram material se sci-fi look banta hai, lekin kapray suit walay
  hain aur baal style saada hai — ye hadd preview mein saaf dikhti hai.
- Source: Microsoft Rocketbox library (MIT), GLB conversion
  react-ai-voice-avatar repo se, licence file preview/models mein hai.
  Asal app ke liye model apnay paas local bundled hoga, kisi vendor
  URL par nirbhar nahi. Behtar hoga ke final model Microsoft ke asal
  repo se khud convert karke size aur chhota kiya jaye (textures
  hologram mein zyada kaam ke nahi, 4.48 MB se kam ho sakta hai).

### 2. VTubeMe Nova / Ember — photorealistic female VRM
- Licence: CC BY 4.0, credit lazmi (VTubeMe link).
- Nova 5.2 MB, 16,867 triangles; Ember 4.9 MB, 23,039 triangles.
  VRM 0.x + GLB, 118 shape keys, A/I/U/E/O lip sync, blink, emotions.
- Look zyada young/casual hai, lekin wazan Rocketbox se zyada aur
  credit ki shart hai. Download signup ke baghair hai.
- Source: https://vtubeme.com/free-vrm-avatars

### 3. VRoid female samples (Sendagaya Shino, Vivi, Vita, Victoria)
- Licence: CC0 (pixiv FAQ), full face, lip sync, blink, emotions.
- Hadd: user ko VRoid look pasand nahi aya. Hologram shader se rang
  badal jayega lekin anime proportions aur baal waisay hi rahenge,
  is liye sifarish nahi. Official download login mangta hai.

Ready Player Me band ho chuka hai (31 Jan 2026), woh raasta nahi.

## Preview jo tayyar hai

- `preview/female-hologram-preview.html` — Rocketbox female par teen
  hologram look variants, har ek Listening/Speaking/Thinking/Approval
  rang ke saath. Speaking mein munh blendshape (viseme_aa + jawOpen)
  se khula hai, sirf preview ke liye.
- `preview/hologram-preview.html` — bina model ke procedural hologram
  sar (pehla prototype), teen variants. Female nahi hai, is liye ye
  sirf muqablay ke liye hai.
- Screenshots `screenshots/female-hologram-*.png` asal headless
  Chromium render se hain, mockup nahi.
- Preview kholne ke liye file browser mein kholo; module CORS ki wajah
  se kuch browsers file:// par rok sakte hain, tab screenshots hi
  asal saboot hain.

## Modules (prototype halat)

- `src/avatar-hologram.js`: procedural hologram (fresnel/scanline
  shader, rings, particles, blink, mouthOpen parameter), teen variants,
  High/Balanced/Low, reduced-motion, hidden par render band, fail par
  fallback. App default mein ON nahi.
- `src/avatar-lipsync.js`: volume se munh (RMS, smoothing), viseme
  naam map, interrupted par foran band. App default mein ON nahi.
- `src/avatar-state.js`: hologram profiles + parameters jure hain,
  purana behavior mehfooz hai.
- `src/avatar.css`, `src/avatar3d.js`: is pass mein nahi chhede.

## Approve honay ke baad implementation tartib

1. Chuna gaya variant + model final, licence notice bundle mein,
   model local asset, installer size nap kar report.
2. `avatar3d.js` mein female GLB/VRM load + hologram material,
   orb ki jagah avatar, controls/transcript/stop preserve,
   voice playback avatar load se block na ho (async, fail par orb).
3. States idle/listening/thinking/speaking/interrupted asal events
   se; interrupted par munh aur glow foran band.
4. Lipsync stage 1: live-call playback analyser se volume jaw/mouth.
   Stage 2: transcription timing se viseme AA EE OH OU FV MBP.
5. Performance High/Balanced 30 FPS/Low fallback, reduced-motion,
   Dell Latitude 5300 par user live test, phir bundled release faisla.

## Haddain

- Preview still render hai, animation smoothness Windows/WebView2
  live test se sabit hogi.
- Rocketbox female ke kapray suit walay aur baal saada hain; zyada
  futuristic look chahiye to VTubeMe ya custom model par jana hoga.
- Lipsync abhi prototype logic hai, asal awaaz se test baqi hai.

## Redesign preview (user ne 12-card gallery reject ki, 2026-12-15)

- Ek hi complete application preview: `preview/app-preview.html`,
  screenshot `screenshots/hologram-app-preview.png` (1600x900, asal
  Three.js render). Gallery, repeated variations aur fazool headings
  nahi. Center mein bara hologram chest-up, left patli sidebar, right
  chat panel alag, neeche call controls.
- Chaar states preview mein chalti hain (chhota state switch sirf
  preview ke liye): idle saans/blink/float, listening aankh/brow,
  thinking purple rang + particles tez, speaking munh parameter se.
  Speaking munh preview parameter hai, asal lipsync dawa nahi.
- Material: glass-like translucent skin, fresnel cyan rim, scanlines,
  neeche ki taraf dissolve fade, purple rim light, glowing eyes,
  energy rings, particles, fog/vignette, ACES tone mapping.
- Model ab bhi Rocketbox Female_Adult_07 hai (MIT, 4.48 MB, 8,308
  triangles, 67 blendshapes). Hadd saaf hai: suit outfit aur bandhay
  baal hologram rang mein ghul gaye hain lekin chehra semi-realistic
  hai, photorealistic nahi, aur baal ghane nahi lagtay.
- Behtar model VTubeMe Nova verify hua: CC BY 4.0 credit lazmi,
  5.2 MB, 16,867 triangles, 118 shape keys, A/I/U/E/O lip sync,
  blink/emotions, no signup download (vtubeme.com/free-vrm-avatars/nova).
  Is pass mein us ki file download nahi ho saki kyun ke page text mein
  direct download link nahi aya; file miltay hi wohi preview Nova par
  chalega, chehra aur baal zyada natural hongay. Ember doosra option
  hai (23,039 triangles, zyada bhari).
- App default mein kuch nahi laga, push/deploy/release nahi hua.
  User preview approve kare to: Nova file local asset + credit,
  avatar3d mein hologram material, orb fallback, Gemini Live playback
  analyser se lipsync, phir bundled release ka alag faisla.
