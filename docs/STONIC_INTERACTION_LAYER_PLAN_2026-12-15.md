# PC Agent — Stonic-Style Interaction Layer Plan (2026-12-15)

> **Canonical blueprint:** user ka poora Master Blueprint `docs/MASTER_BLUEPRINT_2026-12-15.md` mein mehfooz hai, reconciliation appendix ke saath. Ye plan usi blueprint ki implementation mapping hai; jahan takrao ho (call-in-chat, sidebar/Meri Duniya, attachment button, nakli screens), blueprint ke appendix mein likhay puranay user faislay tarjeeh rakhtay hain.

## Roman Urdu khulasa pehle

**Naam ki islaah:** product **Stonic AI** hai, site **stonicai.com** hai — "Sonic" nahi. Is document mein har jagah Stonic likha hai.

**Direction (user final, 2026-12-15):** existing Python backend, Cloudflare AI brain, PC automation, approvals aur security **replace nahi** hongay. Un ke upar ek naya Stonic-style complete experience layer banega: glass UI, floating companion, natural streaming voice interruption ke saath (English/Urdu/Roman Urdu), 3D character avatar jo naturally bolay, lipsync kare, listening/speaking states mein react kare, long-term memory, context-aware tool planning, aur PC kaam existing tools se approval + verification ke saath.

**Sab se ahem sach:** ye layer abhi **plan + Phase 1 local prototype** hai. Asal 3D model asset maujood nahi, Three.js abhi code mein nahi, lipsync abhi nahi hai. Phase 1 prototype mein avatar stage, state system aur saaf fallback hai — nakli 3D ka dawa nahi. Push/deploy/release kuch nahi hua; "ho gaya" sirf user ke PC par live test ke baad.

**Pending kaam se taluq:** v0.2.8 access-fix bundle ka release faisla aur v0.2.7 ka 11-point live test abhi bhi pending hain. Naya layer un toote kaamon ko **chhupayega nahi**: call par "access nahi" wala masla pehle fix/release/test hoga ya kam az kam usi bundle mein jayega, warna khoobsurat avatar bhi wohi jhoota jawab dega. Har phase ke baad ruk kar user live test, agla phase tabhi jab pehla pass ho.

---

## 1. Code se verify kiya gaya maujooda dhacha

Har claim neeche asal file se check kiya gaya hai, guess nahi.

| Proposed module | Abhi kya maujood hai (file) | Reuse | Naya banana hai | Bilkul nahi chhedna |
|---|---|---|---|---|
| Glass UI / avatar stage | `src/index.html` (~2,087 lines): premium dark design, `--panel-glass` token, orb states (`body[data-agent-state]`), call overlay `#callOverlay` mein `#callOrb`, voice select, Call start/Band karo, `#callLog` transcript | Poora design system, call controls, transcript, approval card | Call orb ki jagah avatar stage container (Phase 1 prototype ho gaya), floating companion window (baad ka phase) | Chat, approval, pairing, Settings ke asal controls; nakli button nahi |
| Voice streaming + interruption | `src/live-call.js` (484 lines): Gemini Live WebSocket, mic PCM 16 kHz bhejna, jawab PCM chunks `playQueue`/`playNext` 24 kHz par bajana, `clearPlayback()`, `sc.interrupted` par playback rokna, `setupComplete`, `sc.turnComplete`, input/output transcription, `pc_command` tool | Poora call raasta, token, tool, transcript dedupe | Avatar events (speaking/listening/interrupted/turnComplete), analyser node playback chain mein (Phase 3), desktop voice boost + asal mute (purana pending) | Ephemeral token model, asal Gemini key kabhi desktop par nahi; mic sirf call mein |
| Agent state | `src/bridge.js`: `setAgentState(state,label)` — idle/listening/thinking/speaking/working/approval/done/offline, `body[data-agent-state]`, orb/world/chat header sab yahin se | Yehi ek state nizam | `src/avatar-state.js` isay avatar tak le jata hai (Phase 1 ho gaya) | State hamesha asal event se, sajawati jhooti state nahi |
| Performance | `src/perf.js` (298 lines): Auto/High/Balanced/Low, `body[data-perf]`, reduced-motion, frame sample, `window.PCAgentPerf` | Yehi profiles | Avatar quality inhi profiles se: High full, Balanced reduced, Low static/fallback | Low-end Windows 10 par chalna lazmi |
| Memory / history / settings | `backend/bridge.py`: `/api/memory`, `/api/conversation`, `/api/settings` endpoints maujood; Worker D1 mein memory facts (kind/key, synonym recall), history database, auto-save, secret filter | Sab reuse; **naya memory DB nahi** jab tak specific gap sabit na ho | Semantic recall (embeddings) sirf gap sabit honay par (Phase 4); avatar/voice prefs `backend/settings_store.py` ke `_DEFAULTS` mein (abhi voice/theme/motion prefs hain, avatar prefs nahi) | Secret kabhi save nahi; history database hi asal, desktop sirf cache |
| Voice fallback | `backend/voice.py`: STT Worker/Groq Whisper, TTS Windows SAPI fallback, quota log | Fallback ke tor par barqarar | Avatar speaking state fallback TTS par bhi (Phase 3) | Laptop par bara local voice model nahi (Dell Latitude 5300, GPU nahi) |
| Vision / screen | `backend/vision.py`: screenshot memory mein, hassas screen rok, Worker Gemini vision; element-first + verify loop `backend/bridge.py`/`hands.py` | Poora hybrid loop | Avatar "working" reaction asal step se; multi-monitor baad mein | Musalsal screen sharing nahi; password/OTP screen vision ko nahi |
| Action engine | `backend/pc_agent.py` allowlist steps + approval gate, `backend/hands.py` mouse/keyboard/UI elements, terminal gate, phone approval asal step ke saath | Sab reuse | Brain tool selection/planning behtar (Phase 4) | Approval/security gates, send/delete/pay/post allowlist se bahar, overlay sirf asal input par |
| Remote UI bundle | `scripts/ui_bundle.py`: `UI_FILES = [index.html, bridge.js, live-call.js, perf.js, fonts.css]`, signed bundle, indicator kabhi remote nahi; `tests/test_ui_bundle.py` | Yehi pipeline | Avatar files `UI_FILES` mein (Phase 1: avatar-state.js, avatar.css shamil ho gaye) | Control overlay kabhi remote nahi; design publish secret abhi bhi nahi laga, app built-in design par hai |
| Tauri shell / CSP | `src-tauri/tauri.conf.json`: main window + indicator (transparent, alwaysOnTop, focus nahi leta); CSP `script-src 'self' pcui: … 'unsafe-inline'`, `connect-src http://127.0.0.1:* wss://generativelanguage.googleapis.com`, `img-src … data:` | Shell, mic permission handler, updater | Phase 2 mein CSP badalna hoga (neeche dekho); floating companion ke liye **nayi** window, indicator reuse nahi (woh security overlay hai) | Mic sirf main window/origin; overlay ka click-through/watchdog |

### Naye modules (existing files aur bari nahi hongi)

- `src/avatar-state.js` — **Phase 1 mein ban gaya.** States: idle/listening/thinking/speaking/working/approval/offline (+ done). `bridge.js` ke `setAgentState` se event leta hai, stage par `data-avatar-state` lagata hai, perf profile se quality chunta hai, model na ho to saaf fallback dikhata hai.
- `src/avatar.css` — **Phase 1 mein ban gaya.** Stage/glass/loading/fallback styles, perf-low aur reduced-motion par animation band.
- `src/avatar3d.js` — Phase 2. Three.js scene/camera/lighting, GLB/VRM load, idle/head movement, blinking, expressions.
- `src/avatar-lipsync.js` — Phase 3. Analyser volume, jaw/mouth, phir viseme.

---

## 2. Avatar / lipsync feasibility — Dell Latitude 5300 sach ke saath

Machine: 8th-gen Intel, integrated UHD graphics, discrete GPU nahi. Shell Tauri + WebView2 (Edge engine), frontend vanilla JS.

### 2D/2.5D vs 3D blendshape

- **Halka 2D/2.5D** (layered image/SVG, mouth shapes badalna): CPU/GPU par sab se halka, Low profile par bhi chalega, lekin "realistic living face" wala ehsaas kamzor; mouth shapes pehle se banani hongi.
- **3D GLB/VRM + Three.js:** asal head movement, blinking, expressions aur blendshape lipsync mumkin hai. Ek halka model (kam polygons, chhoti textures, sirf sar/upper body) integrated UHD par chalna chahiye, lekin ye **andaaza hai, is machine par test nahi hua** — Phase 2 ka pehla kaam yehi napna hai: FPS, CPU %, call ke saath garam hona.
- **Model mein facial blendshapes/morph targets lazmi hain** (jaw open, mouth shapes, blink, brow waghera). Baghair morph targets ke model sirf hil sakta hai, natural lipsync nahi hogi. VRM models mein aam tor par viseme blendshapes hotay hain; GLB mein model par munhasir hai — khareedne/chunne se pehle morph target list check lazmi.
- **Model asset abhi maujood nahi.** Source, licence (commercial istemal, doston ko dena), size (installer abhi ~77.6 MB hai; model MBs mein hoga) — ye sawaal **khula hai, invent nahi kiya gaya**. User ke character ki pasand (young dost) ke mutabiq model chunna user ka faisla hoga.

### Performance profiles ke saath

- **High:** full 3D, shadows/halki lighting, 60 FPS koshish, expressions + lipsync.
- **Balanced:** 3D lekin kam resolution/pixel ratio, shadows band, 30 FPS cap.
- **Low / reduced-motion:** 3D band ya static frame, fallback orb/stage, koi animation nahi. Call aur kaam par asar kabhi nahi — avatar sajawat hai, kaam pehle.
- Window chhupi ho ya call band ho to render loop ruk jaye (battery/CPU), jaisa abhi `perf.js`/visibility ka usool hai.

### Lipsync — do stage, imaandaar hadd

**Gemini Live audio se phoneme data direct nahi milta.** Jo milta hai: PCM audio chunks (24 kHz) aur output transcription text. Is liye:

1. **Stage 1 (reliable):** playback chain mein WebAudio `AnalyserNode` laga kar asal volume (RMS) napna, us se jaw/mouth open band karna smoothing ke saath. Ye asal awaaz par react karta hai, lekin **volume-only ko proper phoneme lipsync nahi kaha jayega** — munh khulta band hota hai, harf ki shakal nahi banti.
2. **Stage 2 (viseme):** output transcription ke harf/lafz ko audio timing ke saath mila kar A/O/E/F/M jaisi viseme shapes chalana. Hadd saaf hai: transcription audio ke saath exact time par nahi aati, Roman Urdu/Urdu harf se munh ki shakal andaaza hai, is liye ye **estimation hai, asal phoneme timing nahi**. Galat viseme volume-only se zyada bura lag sakta hai; is liye Stage 2 tabhi on hoga jab live test mein Stage 1 se behtar lage.
3. Interruption par (`sc.interrupted` + `clearPlayback`) munh foran band aur state listening — ye event code mein pehle se hai.

### Three.js aur purani "no new frameworks" hidayat

Purani hidayat thi: koi naya framework nahi. **User ne 2026-12-15 ko khud Three.js kaha hai, ye us hidayat ka wazeh override hai sirf is interaction layer ke liye.** Asar saaf likha hai:

- **Bundle size:** Three.js library sainkadon KB ki hai (exact size version chunne par napenge), model us ke upar MBs. Installer aur remote UI bundle dono barhenge.
- **Offline:** library aur model **local bundled** hongay, CDN nahi — warna offline app tootegi aur CSP bhi rokegi.
- **CSP:** maujooda CSP mein `connect-src` mein `'self'` nahi hai, is liye local GLB `fetch` se load karna abhi block hoga. Phase 2 mein CSP mein sirf zaroori izafa hoga (`connect-src 'self' pcui:`, textures ke liye `img-src blob:` agar zaroorat pari) — security review ke saath, andha relax nahi.
- **Remote UI bundle:** avatar JS/CSS bundle mein jayegi; bara model remote bundle mein **nahi** rakhenge (signed bundle bara hoga aur design publish secret abhi laga hi nahi) — model installer ke saath bundled asset hoga, UI usay local path se load karegi, na mile to fallback.

---

## 3. Phases (user wale) — scope, files, live test, risk

Har phase ke baad rukna hai, user apne PC par live test karega, phir agla. "Fixed" sirf live test ke baad.

### Phase 1 — UI foundation (local prototype tayyar, live test baqi)

- **Scope:** avatar stage container call overlay mein (orb ki jagah stage, controls/transcript/approval bilkul preserve), `avatar-state.js`, `avatar.css`, loading/fallback (model na ho to saaf likha fallback, nakli 3D dawa nahi), bridge/live-call events wiring, perf profile respect, `ui_bundle.py` UI_FILES + test.
- **Files:** `src/index.html` (chhota izafa), `src/avatar-state.js` (naya), `src/avatar.css` (naya), `src/bridge.js` (ek event dispatch), `scripts/ui_bundle.py`, `tests/test_ui_bundle.py`, `tests/test_avatar_phase1.py` (naya).
- **User live test:** call overlay kholo — stage dikhe, fallback saaf likha ho; call start par state Listening, bolne par Speaking, kaam par Working, approval par Approval; controls/transcript pehle jaisay; Settings mein Low profile par animation band.
- **Risk:** stage layout chat ko tang kar de; is liye stage chhota aur responsive rakha hai, screenshot se check kiya gaya hai (asal Windows/WebView2 par tasdeeq baqi).

### Phase 2 — 3D avatar

- **Scope:** Three.js local vendor, `avatar3d.js`, GLB/VRM model (blendshapes lazmi), idle/head/blink/expressions, CSP izafa, model asset installer mein, loading progress + fail par fallback.
- **Pehle faislay:** model source/licence/size user ke saath; Three.js version pin.
- **User live test:** avatar dikhe, blink/idle natural lage, call ke dauran app slow/garam na ho, Low par fallback, model hata kar fallback saaf aye.
- **Risk:** sab se bara — model licence/quality aur is machine par performance. Dono nap kar hi aage.
- **Status 2026-12-15 (local, release nahi):** user ne anime/VRoid chuna. Model Sakurada Fumiriya (official FAQ CC0) lekin official VRoid Hub download login mangta hai (`401 signed in required`), is liye `src/assets/avatar/dost.vrm` abhi khaali slot hai, mirror se nahi uthaya. Baqi local tayyar hai: three 0.180.0 + @pixiv/three-vrm 3.6.1 local vendor (~1.1 MB, MIT), `src/avatar3d.js` (scene/camera/lighting, idle saans/blink/sar, state expressions, High/Balanced/Low, fail par fallback), CSP mein sirf `connect-src 'self' pcui:` + `img-src blob:` izafa, `avatar3d.js` remote bundle mein, vendor/model bundle se bahar. Tests backend 269/269, Worker 69/69. Screenshot is machine par nahi ho saka (headless Chrome policy band), render tasdeeq user Windows test mein. Lipsync Phase 3 hai.

### Phase 3 — Voice + lipsync

- **Scope:** `avatar-lipsync.js` Stage 1 volume jaw, phir Stage 2 viseme estimation; interruption par munh band; desktop voice boost + asal mute (purana pending isi phase mein); English/Urdu/Roman Urdu lehja barqarar.
- **User live test:** bolte waqt munh awaaz ke saath khulay band ho, tokne par foran ruke, mute asal mein band kare, volume saaf sunai de.
- **Risk:** viseme estimation ajeeb lage; Stage 1 hi default rahega jab tak Stage 2 live mein behtar sabit na ho.

### Phase 4 — Intelligence

- **Scope:** semantic memory sirf sabit gap par (pehle maujooda D1 facts/synonym recall napna), context-aware tool planning, call tool-call reliability (v0.2.8 wala fix is se pehle live sabit ho), mood/expression ka taluq (mood badlay to avatar expression bhi).
- **User live test:** purani baat yaad aye baghair dohraye, call par PC kaam asal mein ho, "access nahi" kabhi na aye.
- **Risk:** naya memory nizam purani memory ko tode; is liye pehle gap ka saboot, phir chhota izafa.

### Phase 5 — Testing / packaging

- **Scope:** poori live checklist (install purani app khuli rakh kar, ONLINE, uninstall, call mic, avatar states, lipsync, approval asal command, duplicate nahi, pairing reload, gold rate source ke saath), installer size, clean Windows 10/11 test jab doosron ko dena ho, code signing faisla.
- **User live test:** checklist har number pass/fail, fail par screenshot.
- **Risk:** bara bundle release mein purani ghalti dohraye; is liye chhoti release, exact wajah, stage alag alag report.

---

## 4. Kya bilkul nahi hoga

- Backend/brain/automation/approval/security replace nahi.
- Preset awaaz ko custom nahi kaha jayega; volume-only ko phoneme lipsync nahi kaha jayega; fallback ko 3D nahi kaha jayega.
- Model/licence invent nahi; CDN se library/model nahi; secret bundle mein nahi.
- Naya layer pending toote kaam (v0.2.8 access fix, v0.2.7 live test) ko chhupayega nahi.
- Push/deploy/release user ki bundled approval ke baghair nahi.
