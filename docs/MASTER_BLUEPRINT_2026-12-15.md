# PC Agent — Sonic AI Style Complete Master Blueprint

> **Canonical document note (2026-12-15):** Ye blueprint user ne 2026-12-15 ko diya tha, neeche us ka asal matan mehfooz hai, apni taraf se feature nahi joda gaya. Jahan blueprint user ke puranay faislon se takrata hai, wahan puranay faislay ko tarjeeh hai — tafseel aakhir mein **Appendix: Reconciliation** mein hai. Implementation plan is se jura hai: `docs/STONIC_INTERACTION_LAYER_PLAN_2026-12-15.md`.

**Project:** PC Agent Desktop
**Target:** Windows Desktop Application
**Reference:** Sonic AI-style experience
**Existing Repository:** https://github.com/growthguidesite-dot/pca-agent-desktop

**Product Vision:**
PC Agent ko ek advanced personal AI desktop assistant banana jo ek intelligent human-like 3D avatar ke saath real-time baat kar sake, user ki preferences aur conversations yaad rakhe, screen samajh sake, PC par tasks perform kare aur ek modern futuristic interface provide kare.

---

# 1. Final Product Vision

PC Agent ek ordinary chatbot nahi hona chahiye. Iska experience ek personal AI companion jaisa hona chahiye.

User application open kare to usay ek polished desktop environment mile jahan:

- 3D AI avatar visible ho.
- Avatar real-time voice conversation kar sake.
- Bolte waqt lips naturally move karein.
- User bolay to avatar listening state mein aaye.
- AI soch raha ho to thinking animation ho.
- PC par task execute ho to working state show ho.
- User ki permission required ho to approval interface aaye.
- AI previous conversations aur relevant memories use kar sake.
- User natural language mein PC control kar sake.
- Chat, voice, memory aur PC automation ek hi agent identity share karein.

**Core principle:** Existing PC Agent ka brain aur automation system preserve karna hai. Sonic-style experience uske upar build karna hai.

# 2. Application ke Main Modules

## A. Main Dashboard

Application open hone par main dashboard show ho.

### Dashboard layout

**Left Sidebar**
- Home
- AI Chat
- Live Voice
- Memory
- PC Control
- Skills
- Activity History
- Settings

**Center Area**
- Large 3D AI avatar
- Agent greeting
- Current status
- Voice interaction controls
- Quick actions

**Right Panel**
- Current task
- Recent activity
- System status
- Active tools
- Memory/context indicators

**Bottom Area**
- Chat input
- Microphone button
- Send button
- Attachment button
- Voice mode button

Design language:
- Dark futuristic interface
- Glassmorphism, but not excessive
- Subtle cyan/blue/purple lighting
- Clean typography
- Smooth transitions
- Minimal text clutter
- Responsive layout
- Windows desktop native feel

## B. 3D AI Avatar

Avatar application ka central visual element hoga.

### Avatar requirements

- High-quality 3D human-like character
- Head and shoulders visible by default
- Natural face proportions
- Realistic eyes and blinking
- Natural head movement
- Idle breathing animation
- Facial expressions
- Smooth mouth animation
- Speaking and listening states
- Thinking expression
- Emotion-based expressions
- Camera zoom and framing controls

### Recommended technology

- Three.js for 3D rendering
- GLB or VRM character model
- Facial blendshapes / morph targets
- Animation mixer
- Web Audio API for audio analysis

### Avatar animation states

1. Idle — normal breathing and blinking.
2. Listening — attentive face and subtle head movement.
3. Thinking — slight gaze/head movement.
4. Speaking — synchronized mouth animation.
5. Happy — subtle smile.
6. Confused — questioning expression.
7. Working — focused expression.
8. Approval — attentive waiting state.
9. Interrupted — speaking animation immediately stops.
10. Offline — low-motion fallback state.

### Lipsync system

First stage:
- Audio playback analyser.
- Audio volume detection.
- Jaw and mouth opening.
- Smooth animation interpolation.

Advanced stage:
- Viseme mapping.
- Phoneme timing.
- A, E, I, O, U and consonant mouth shapes.
- Facial expression blending.
- Speech timing synchronization.

Important: Audio volume animation is only basic lipsync. Natural speech synchronization requires viseme/phoneme timing or a suitable speech-animation solution.

# 3. Voice Conversation System

Existing Gemini Live integration ko preserve aur upgrade karna hai.

### Required functionality

- Real-time voice conversation.
- Low-latency audio streaming.
- Natural interruption.
- User can speak while AI is responding.
- AI stops audio immediately when interrupted.
- Live transcription.
- Output transcription.
- Voice selection.
- Microphone permission handling.
- Reconnection after network failure.
- Voice and chat share the same agent identity.

### Voice flow

1. User clicks Live Voice.
2. Microphone starts after permission.
3. User speaks.
4. Audio is sent to Gemini Live.
5. AI generates audio response.
6. Audio is streamed to playback.
7. Avatar receives speaking events.
8. Lipsync follows playback.
9. Conversation is saved in shared history.

### Important rule

Voice conversation ko separate assistant nahi banana. Chat aur Live Voice dono same PC Agent brain, memory aur tools use karein.

# 4. AI Brain and Intelligence

Existing AI backend ko central brain ke taur par preserve karna hai.

### Intelligence features

- Natural language understanding.
- Multi-step task planning.
- Context-aware replies.
- Tool selection.
- Task progress updates.
- Error recovery.
- Follow-up questions.
- Conversation continuity.
- User preference awareness.
- Confirmation before sensitive operations.

### Agent workflow

User request → Intent understanding → Task planning → Permission check → Tool execution → Result verification → User response → History update.

### Planning system

Complex tasks ko small steps mein divide kare.

Example:

User: "Mere desktop par project folder banao aur usmein basic website create karo."

Agent:
1. Task samjhe.
2. Folder location identify kare.
3. Required files plan kare.
4. Permission rules check kare.
5. Files create kare.
6. Files verify kare.
7. Completion report de.

Agent ko task complete hone ka claim tabhi karna chahiye jab result verify ho.

# 5. Long-Term Memory System

Existing `/api/memory` aur `/api/conversation` functionality ko pehle inspect karke reuse karna hai.

### Memory categories

- User preferences
- Communication style
- Frequently used applications
- Ongoing projects
- Important instructions
- Previous decisions
- Relevant conversation context

### Memory functions

- Save useful information.
- Retrieve relevant memories.
- Update outdated information.
- Avoid duplicate entries.
- Respect user deletion requests.
- Separate short-term conversation context from long-term memory.
- Show memory activity in the interface.

### Memory privacy

- User should be able to inspect memory.
- User should be able to disable memory.
- Sensitive information should not be stored unnecessarily.
- Memory should never override explicit current instructions.

# 6. PC Automation System

Existing PC automation is one of the most important assets. Isay replace nahi karna.

### Required capabilities

- Open and close applications.
- Read and create files.
- Organize folders.
- Perform supported keyboard and mouse actions.
- Understand screenshots.
- Verify task results.
- Run supported workflows.
- Monitor task progress.
- Stop running tasks.
- Recover from common errors.

### Security requirements

- Approval before sensitive actions.
- Clear permission boundaries.
- No hidden access escalation.
- Stop/cancel control.
- Safe handling of credentials.
- Validate all tool inputs.
- Keep execution logs.
- Never report unverified success.

Existing approval gates, stop controls and protected credential storage must remain functional.

# 7. Advanced Sonic-Style Features

These are planned enhancements, not assumed existing capabilities.

## A. Personality System
- Custom agent personality.
- Friendly conversational tone.
- Configurable language.
- Voice personality.
- Response length preferences.

## B. Emotion and Expression
- Detect conversational context.
- Select appropriate facial expression.
- Blend expressions naturally.
- Avoid exaggerated or distracting animations.

## C. Skills System
- Modular skills.
- Installable capabilities.
- Skill descriptions.
- Enable/disable controls.
- Permission boundaries.

## D. Screen Understanding
- User-authorized screenshot capture.
- Screen content understanding.
- Explain visible errors.
- Help with application workflows.
- Confirm before actions that need approval.

## E. Web Research
- Search the web.
- Summarize findings.
- Compare information.
- Cite external sources.
- Keep web research separate from local PC execution permissions.

## F. Activity Timeline
- Recent conversations.
- Current task progress.
- Completed tasks.
- Failed tasks.
- Approval history.
- Tool activity.

# 8. Exact Existing Codebase File Plan

Repository: `growthguidesite-dot/pca-agent-desktop`

The following is the proposed implementation map. Existing files should be rechecked against the latest repository revision before editing.

## Existing files to modify

| File | Planned responsibility |
|---|---|
| `src/index.html` | Main dashboard, sidebar, avatar stage, chat and panels |
| `src/live-call.js` | Live audio events, playback synchronization, interruption and avatar hooks |
| `src/bridge.js` | Frontend/backend communication and agent state integration |
| `src/perf.js` | Performance monitoring and low-quality fallback |
| `backend/bridge.py` | Existing API integration and any required new endpoints |
| `backend/settings_store.py` | Avatar, voice and interface preferences |
| `backend/voice.py` | Voice utilities and fallback support |
| `scripts/ui_bundle.py` | Include new frontend files in remote UI packaging |
| `src-tauri/tauri.conf.json` | Check CSP and local asset compatibility |
| `tests/test_ui_bundle.py` | Bundle coverage tests |

## New frontend files

| File | Responsibility |
|---|---|
| `src/avatar3d.js` | Three.js scene, camera, lighting and character |
| `src/avatar-lipsync.js` | Mouth animation and viseme mapping |
| `src/avatar-state.js` | Avatar states and expression controller |
| `src/avatar.css` | Avatar styling |
| `src/dashboard.js` | Dashboard interactions |
| `src/sidebar.js` | Navigation and panel controls |
| `src/activity.js` | Activity timeline and task status |
| `src/memory-ui.js` | Memory management interface |
| `src/settings-ui.js` | Settings interface |

## New backend files (only if needed)

| File | Responsibility |
|---|---|
| `backend/memory_service.py` | Memory retrieval and management abstraction |
| `backend/agent_events.py` | Consistent agent event definitions |
| `backend/avatar_preferences.py` | Avatar-specific settings validation |

These backend modules should only be added if existing backend services do not already provide the functionality.

# 9. Suggested Project Structure

```text
pca-agent-desktop/
│
├── src/
│   ├── index.html
│   ├── bridge.js
│   ├── live-call.js
│   ├── perf.js
│   │
│   ├── avatar3d.js
│   ├── avatar-lipsync.js
│   ├── avatar-state.js
│   ├── avatar.css
│   │
│   ├── dashboard.js
│   ├── sidebar.js
│   ├── activity.js
│   ├── memory-ui.js
│   └── settings-ui.js
│
├── backend/
│   ├── bridge.py
│   ├── voice.py
│   ├── settings_store.py
│   ├── memory_service.py
│   └── agent_events.py
│
├── scripts/
│   └── ui_bundle.py
│
├── tests/
│   ├── test_ui_bundle.py
│   ├── test_avatar_states.py
│   ├── test_voice_events.py
│   └── test_memory_service.py
│
└── src-tauri/
    └── tauri.conf.json
```

This is a proposed target structure, not a claim that every listed file already exists.

# 10. UI Screens

The application should have these main screens.

## Screen 1 — Home
- 3D avatar.
- Greeting.
- Quick actions.
- Current agent state.
- System status.

## Screen 2 — Chat
- Full conversation history.
- Streaming responses.
- Tool activity.
- Attachments.
- Voice input.

## Screen 3 — Live Voice
- Large 3D avatar.
- Live transcript.
- Microphone controls.
- Voice selector.
- Connection status.
- Mute and end-call controls.

## Screen 4 — Memory
- Saved preferences.
- Project context.
- Important memories.
- Search and edit.
- Delete and disable controls.

## Screen 5 — PC Control
- Available capabilities.
- Current task.
- Approval requests.
- Task progress.
- Stop button.

## Screen 6 — Skills
- Installed skills.
- Skill descriptions.
- Enable and disable.
- Permission information.

## Screen 7 — Activity
- Recent tasks.
- Execution results.
- Errors.
- Tool history.

## Screen 8 — Settings
- Voice preferences.
- Avatar selection.
- Animation quality.
- Language.
- Theme.
- Memory settings.
- Privacy and security.
- Performance settings.

# 11. Development Roadmap

## Phase 0 — Repository Audit

- Read the latest repository.
- Map all existing endpoints.
- Understand the current UI.
- Identify existing memory features.
- Check audio playback implementation.
- Review security and approval flows.
- Record baseline performance.

**Deliverable:** Verified technical architecture and implementation checklist.

## Phase 1 — UI Foundation

- Create dashboard structure.
- Build sidebar navigation.
- Create main avatar stage.
- Add chat panel.
- Add activity panel.
- Add responsive layouts.
- Preserve existing call functionality.

**Deliverable:** Working Sonic-style desktop interface.

## Phase 2 — 3D Avatar

- Integrate Three.js.
- Load a compatible VRM/GLB model.
- Implement camera and lighting.
- Add idle animations.
- Add facial expressions.
- Add performance fallback.
- Add avatar settings.

**Deliverable:** Interactive 3D character.

## Phase 3 — Voice and Lipsync

- Connect existing Gemini Live audio.
- Add playback analyser.
- Implement jaw and mouth movement.
- Add viseme support.
- Synchronize speaking state.
- Handle interruption.
- Test microphone and output devices.

**Deliverable:** Real-time talking avatar.

## Phase 4 — Intelligence

- Improve task planning.
- Integrate memory retrieval.
- Share conversation history.
- Add personality settings.
- Connect tool execution.
- Add better progress reporting.

**Deliverable:** Consistent intelligent PC Agent.

## Phase 5 — Advanced Features

- Screen understanding.
- Skills interface.
- Web research.
- Emotion-aware expressions.
- Advanced activity timeline.
- Customizable avatar.

**Deliverable:** Expanded assistant capabilities.

## Phase 6 — Security and Reliability

- Regression tests.
- Permission tests.
- Approval tests.
- Credential protection.
- Network failure recovery.
- Memory privacy checks.
- Stop/cancel validation.

**Deliverable:** Reliable and safe application.

## Phase 7 — Windows Release

- Clean Windows installation.
- Dependency packaging.
- Asset packaging.
- Installer testing.
- Startup performance.
- GPU and CPU performance.
- Upgrade and recovery tests.

**Deliverable:** Production-ready Windows desktop build.

# 12. Performance Requirements

3D rendering must not make the entire desktop application slow.

Planned performance modes:

**High**
- High-resolution avatar.
- Better lighting.
- Full facial animation.

**Balanced**
- Medium-resolution model.
- Reduced shadows.
- Standard animation quality.

**Low**
- Reduced render resolution.
- Limited effects.
- Lower animation frequency.

**Fallback**
- Existing orb interface.
- Voice and PC automation continue working.

The application should detect rendering failures and switch to fallback rather than crash.

# 13. Testing and Acceptance Criteria

The project is not complete until these tests pass.

### UI
- [ ] Dashboard loads correctly.
- [ ] Navigation works.
- [ ] Chat works.
- [ ] Avatar loads.
- [ ] Avatar fallback works.

### 3D Avatar
- [ ] Character model loads.
- [ ] Idle animation works.
- [ ] Eyes blink.
- [ ] Expressions work.
- [ ] Mouth moves with audio.
- [ ] Animation stops on interruption.

### Voice
- [ ] Microphone works.
- [ ] Gemini Live connects.
- [ ] Audio streams correctly.
- [ ] Transcription appears.
- [ ] User can interrupt.
- [ ] Voice and chat share history.

### Intelligence
- [ ] Agent uses conversation context.
- [ ] Relevant memories are retrieved.
- [ ] Tasks are planned correctly.
- [ ] Tools are executed through existing permission rules.
- [ ] Results are verified.

### PC Automation
- [ ] Existing commands still work.
- [ ] Approval system works.
- [ ] Stop button works.
- [ ] Error handling works.
- [ ] No unauthorized execution.

### Windows
- [ ] Clean install works.
- [ ] App starts correctly.
- [ ] Assets load offline where expected.
- [ ] Performance modes work.
- [ ] Installer and upgrade work.

# 14. Important Development Rules

1. Do not rewrite the entire backend.
2. Do not remove existing PC automation.
3. Do not break the phone remote functionality.
4. Do not remove approval gates.
5. Do not store API keys in frontend code.
6. Do not create a second independent AI personality for Live Voice.
7. Do not claim lipsync is complete when only waveform animation exists.
8. Do not add duplicate memory databases without auditing existing services.
9. Do not load untrusted 3D assets or scripts.
10. Keep the application usable if the 3D renderer fails.
11. Every major feature must have a test.
12. Commit and test each development phase separately.

# 15. Recommended Technology Stack

| Component | Technology |
|---|---|
| Desktop shell | Existing Tauri 2 |
| Frontend | Existing HTML, CSS and JavaScript |
| 3D rendering | Three.js |
| Avatar format | VRM or compatible GLB |
| Facial animation | Morph targets / blendshapes |
| Audio analysis | Web Audio API |
| Real-time AI voice | Existing Gemini Live |
| Backend | Existing Python backend |
| Cloud layer | Existing Cloudflare Worker |
| Memory | Existing memory and conversation services, after audit |
| Testing | Existing test framework plus new regression tests |

Technology versions and licensing must be checked before adding dependencies.

# 16. Recommended Implementation Order

The most important rule is to build the product in working stages.

**First:** Make the interface look and feel like the target experience.

**Second:** Make the 3D avatar render reliably.

**Third:** Connect the avatar to real voice playback and lipsync.

**Fourth:** Integrate memory, intelligence and task planning.

**Fifth:** Polish advanced features, security, performance and Windows packaging.

Do not attempt to build every advanced feature simultaneously.

# 17. Final Definition of Done

PC Agent will be considered Sonic-style ready when:

- It has a polished modern Windows desktop interface.
- A 3D character is visible and interactive.
- The character speaks with synchronized mouth animation.
- Voice conversations feel real-time and interruptible.
- Chat and voice share one AI identity.
- The assistant remembers relevant user context.
- The assistant can perform existing PC automation.
- Tasks show progress and verified results.
- Sensitive actions still require the correct approval.
- Memory and privacy controls work.
- The application remains usable on lower-performance PCs.
- The Windows installer works on a clean machine.

**Final Product Goal:** A personal AI desktop companion with a 3D talking avatar, intelligent memory, real-time voice, screen understanding and safe PC automation — built on the existing PC Agent architecture.


---

# Appendix: Reconciliation (2026-12-15)

Ye appendix blueprint ko user ke puranay faislon aur maujooda code ki asal halat se milata hai. **Usool: jahan takrao ho, user ka purana wazeh faisla blueprint par tarjeeh rakhta hai**, jab tak user khud usay badal na de. Neeche har takrao, us ka hal ya pending faisla, aur saboot likha hai.

## 1. Naam: Stonic, Sonic nahi

Reference product **Stonic AI** hai, site **stonicai.com** hai. Blueprint mein "Sonic-style" lafz sirf experience ke style ke liye hai; document, code aur user se baat mein product ka naam Stonic likha jayega, Sonic nahi. PC Agent ka apna naam aur dost character barqarar rahega, ye kisi aur product ki copy nahi, us jaisa experience hai.

## 2. Call-in-chat rule vs alag Live Voice screen — FAISLA PENDING

User ka wazeh faisla (2026-12-13): **Call naya panel nahi kholega aur naya agent/model/personality nahi hoga.** Wahi chat dost, wahi memory, wahi mood, wahi conversation — call usi chat ke andar sune, bole aur likhe.

Blueprint mein alag **Live Voice screen** (Screen 3) aur sidebar mein Live Voice item hai. Ye seedha takrao hai.

**Tajweez (user faisla pending):** Live Voice ek *view* ho sakta hai jahan avatar bara dikhe, lekin identity, memory, mood aur conversation ek hi rahen, aur chat ke andar call wala raasta kabhi na toote. Blueprint ka apna rule #6 bhi yahi kehta hai: "Do not create a second independent AI personality for Live Voice." Jab tak user faisla na de, maujooda call-in-chat raasta hi asal hai aur koi alag Live Voice screen nahi banegi jo usay tode.

## 3. Sidebar aur Meri Duniya — FAISLA PENDING

| Blueprint sidebar | Maujooda app (code se verify, `src/index.html`) | Mapping |
|---|---|---|
| Home | Home | Wohi |
| AI Chat | Chat | Wohi |
| Live Voice | Alag item nahi, call chat ke andar hai | Point 2 wala pending faisla |
| Memory | Alag screen nahi, Meri Duniya ke modules (Knowledge, Sabak, Khwahish, Goal, Skill, Diary) aur Insights | Memory screen bane to data `/api/memory` + `/api/world` se ayega (point 5) |
| PC Control | Alag screen nahi, chat + approval card + control overlay | Screen bane to `/api/jobs`, `/api/system` se data ayega |
| Skills | Meri Duniya ka Skill module, `/api/skills` endpoint maujood | Module ko screen banana user faisla |
| Activity History | Insights + history (`/api/history`, `/api/conversation`) | Activity screen ka data maujood hai |
| Settings | Settings | Wohi, avatar/voice prefs judenge |
| — | About | Blueprint mein nahi, hatana user faisla |
| — | **Meri Duniya** orbital modules | Blueprint mein nahi |

**Meri Duniya khatam karna ya blueprint sidebar ke saath jodna, ye user ka faisla pending hai.** User ne 2026-12-13 ko Meri Duniya ko visual duniya ke tor par khaas manga tha (menu/diary nahi, planet/map jaisa visual), is liye woh khud bakhud nahi hategi. Tajweez: blueprint sidebar navigation ho aur Meri Duniya Home ke center mein visual rahe, lekin ye bhi user ke faislay par hai.

## 4. Attachment button: nakli button nahi

Blueprint ke Bottom Area aur Chat screen mein attachment button hai. **Desktop par attachment/upload abhi maujood nahi hai** (mobile remote par upload hai). Purana usool barqarar: nakli button nahi lagega. Pehle asal desktop upload bane, file asal mein agent tak jaye aur test ho, tab button aye. Tab tak composer mein attachment button nahi dikhega.

## 5. Skills / Memory / Activity screens: peeche asal data lazmi

Nakli screen nahi banegi. Har blueprint screen ke peeche maujooda data code se verify karke map kiya gaya hai (`backend/bridge.py` endpoints):

| Blueprint screen | Maujooda asal data | Gap |
|---|---|---|
| Memory | `/api/memory`, `/api/conversation`, `/api/world` (Meri Duniya modules), Worker D1 memory facts, auto-save, secret filter | Search/edit/delete/disable controls UI mein nahi; semantic (embedding) recall nahi, synonym recall hai. Naya memory DB nahi banega jab tak specific gap sabit na ho |
| Skills | `/api/skills` endpoint maujood, Meri Duniya Skill module | Installable skills, enable/disable aur permission UI nahi; peeche ka data kitna asal hai, screen bananay se pehle audit hoga |
| Activity | `/api/history`, `/api/jobs`, `/api/conversation` | Approval history aur tool activity ka ek jaga timeline view nahi |
| PC Control | `/api/jobs`, `/api/system`, `/api/command`, approval gate, control overlay | Capabilities list aur task progress ka alag screen nahi |
| Settings | `/api/settings`, `/api/mood`, `/api/persona`, `backend/settings_store.py` | Avatar selection/animation quality prefs nahi (Phase 2); kuch puranay switches nakli thay, woh wire ya hataye jayenge, nakli nahi rahenge |

Jo screen bane, us ka har number aur list asal endpoint se ayegi. Data na ho to screen nahi, gap likha jayega.

## 6. Phase numbering: blueprint Phase 0–7 vs hamara Phase 1 prototype

Hamara **Phase 1 local prototype** (2026-12-15, sirf local, push/deploy/release nahi) blueprint ke phases mein is tarah baithta hai:

- **Blueprint Phase 0 (Repository Audit):** ho chuka hai — `docs/STONIC_INTERACTION_LAYER_PLAN_2026-12-15.md` mein code se verify ki gayi mapping, endpoints, audio pipeline aur CSP rukawat likhi hai.
- **Blueprint Phase 1 (UI Foundation):** **aadha hua hai.** Avatar stage (`#avatarStage`) call overlay mein lag gaya, `src/avatar-state.js` (idle/listening/thinking/speaking/working/approval/offline) aur `src/avatar.css` ban gaye, saaf fallback note ke saath ("3D avatar model abhi nahi laga"), `scripts/ui_bundle.py` ke `UI_FILES` mein shamil, backend tests **262/262**, Worker **69/69** pass. **Baqi hai:** dashboard structure, sidebar navigation (point 3 ka faisla pending), activity panel, responsive layouts ki live tasdeeq. Screenshot nahi ho saka (headless browser nahi), layout ki tasdeeq user ke Windows live test mein hogi.
- **Blueprint Phase 2 (3D Avatar):** shuru nahi. Three.js, `src/avatar3d.js`, model, camera/lighting, idle/expressions — sab baqi. Model asset maujood nahi (point 7).
- **Blueprint Phase 3 (Voice and Lipsync):** shuru nahi. `src/avatar-lipsync.js`, analyser, viseme baqi. Gemini Live audio pipeline maujood hai (`src/live-call.js` PCM `playQueue`/`playNext` 24 kHz, interruption), lekin avatar se jura nahi.
- **Blueprint Phase 4 (Intelligence):** buniyad maujood (memory, conversation, tool execution, approval), planning/progress behtari baqi.
- **Blueprint Phase 5 (Advanced):** screen understanding aur web research ki buniyad maujood, skills UI/emotion expressions baqi.
- **Blueprint Phase 6 (Security and Reliability):** approval/secret/stop gates maujood aur test shuda, lekin asal Windows par live tasdeeq baqi (point 7).
- **Blueprint Phase 7 (Windows Release):** installer pipeline maujood, clean Windows test baqi (point 7).

Avatar states mein farq: blueprint ke 10 states mein se hamaray paas 7 asal event se chalte hain (idle/listening/thinking/speaking/working/approval/offline). **Happy, Confused aur Interrupted** alag states abhi nahi — interrupted par playback rukta hai lekin avatar expression state nahi banta; ye Phase 2/3 mein ayenge, sajawati jhooti state nahi lagegi.

## 7. Pending sach aur Definition of Done se taluq

Blueprint ki Definition of Done tabhi poori hogi jab ye pending cheezein bhi band hon:

- **v0.2.8 access fix:** call par "access nahi" ka fix local tayyar hai, release ka faisla pending hai. Ye band na ho to avatar bhi wohi jhoota jawab dega — khoobsurat chehra toote kaam ko nahi chhupayega.
- **v0.2.7 live test:** 11-point checklist user ke PC par baqi hai (install lock, ONLINE, uninstall, call mic, approval mein asal command/step, duplicate, control patti, pairing reload, gold rate source ke saath, call screen task). Is ke baghair maujooda buniyad hi confirm nahi.
- **3D model asset:** source, licence aur size khula sawaal hai. Model mein facial blendshapes/morph targets lazmi hain warna natural lipsync nahi hogi. Untrusted asset nahi lagega (blueprint rule #9), licence check pehle hoga.
- **CSP rukawat:** maujooda CSP ke `connect-src` mein `'self'` nahi, is liye local GLB/VRM load Phase 2 mein chhotay, review shuda CSP izafay ke baghair block hoga. Library aur model local bundled hongay, CDN nahi.
- **Dell Latitude 5300 performance:** 8th-gen Intel, integrated UHD graphics, discrete GPU nahi. Avatar High/Balanced/Low/Fallback profiles ke andar rahega, Low par reduced/static, renderer fail ho to orb fallback aur voice/automation chalte rahenge (blueprint Section 12). Performance ka asal saboot user ke laptop par live test hai, yahan ke tests nahi.
- **Clean Windows test:** Definition of Done ki aakhri line ("installer works on a clean machine") abhi sabit nahi; user ne ye test filhaal defer kiya tha, jab doosron ko dena ho tab hoga. Us ke baghair project complete nahi kaha jayega.
- **Remote design publish:** design-bundle secret abhi nahi laga, app built-in design par chalti hai; naye frontend modules bundle mein shamil hain lekin remote design fetch live nahi.

## 8. Acceptance checklist aur stage zubaan

Section 13 ki checklist hamari stage zubaan mein parhi jayegi. Har item ke saath stage alag likha jayega:

**local code → tests pass → pushed → Worker deployed → release published → user ke PC par installed → user live-tested.**

- Tests pass honay se item tick nahi hoga, khaas kar woh test jo sirf code mein lafz dhoondhta hai.
- "Avatar loads", "Mic works", "Clean install works" jaisay item sirf asal Windows/WebView2/mic/installer par sabit hongay.
- **"Complete" sirf tab** jab user apne PC par live test pass kare aur clean Windows install ka saboot ho. Us se pehle har report mein saaf likha jayega kya nahi hua aur agla step kya hai.
- Har phase ke baad ruk kar user live test hoga; agla phase tabhi jab pehla asal mein pass ho (blueprint rule #12 aur user ka staged-approval usool).
