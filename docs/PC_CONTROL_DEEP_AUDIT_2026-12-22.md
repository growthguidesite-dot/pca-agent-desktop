# PC Agent PC Control Deep Audit — 2026-12-22

Sirf diagnosis. Koi code fix, push, deploy ya release nahi hua.

## Summary — seedhi baat

Agent PC control is liye nahi kar pa raha ke ek wajah nahi, chaar wajahen ek saath hain:

1. **Sab se bari wajah: fixes user ke PC tak pahunche hi nahi.** Local code mein no-access fix, control-loop fix, naya interface sab hai, lekin user ne 2026-12-15 ko "Abhi release nahi" kaha tha. Installed version v0.2.7 hai jis mein call tool-call fix nahi tha. Git HEAD ab bhi 0.2.2 ke zamane ka hai (64ad165), working tree mein 174 files dirty/untracked hain, 18 tracked files mein 12,205 insertions uncommitted hain, version file ab bhi 0.2.7 hai. Yani jo code yahan hai woh user ke PC wala code nahi hai.
2. **Call par model tool call hi nahi karta, aur nudge guard kamzor hai.** Gemini Live mein tool forcing nahi chalta, tool call prompt par hai. Nudge guard code mein hai aur wired hai, lekin us ki task-pehchan regex aam baatein miss karti hai ("screen dikhao", "Gmail check karo", "open Chrome", "delete kar do"), desktop par NO_ACCESS_RE wala raasta dead code hai, aur nudge ki kamyabi agli request ki hifazat khatam kar deti hai (flag poisoning).
3. **Chat brain ka plan kharab ho to bhi "done" ban jata hai.** Brain JSON parse fail, unknown action, ya khaali steps — teeno surat mein job done aur jawab plan ka pehle se likha dawa. Step ka asal natija (file parhna, search, browser text) final jawab tak jata hi nahi.
4. **Screen control ghalat jagah lag sakta hai aur Stop phone se kaam hi nahi karta.** click_text poori desktop par dhoondta hai foreground window par nahi, read_ui_list 500 items par arbitrary kaat deta hai, approval ke baad typing ghalat window mein ja sakti hai, aur phone Stop ka signal backend ko kabhi milta hi nahi.

Quota masla nahi hai. Voice preset hai, custom nahi.

## Raasta 1: Desktop chat

Trace: `src/app.html` (Tauri entry, tauri.conf.json:13) -> `src/bridge.js:554` submit -> `POST /api/command` -> `backend/bridge.py:1958` -> `_run_job:997` -> Worker `/command` (worker/src/index.js:5868) -> brain plan -> `_execute_steps:859` -> `pc_agent.do_step:572` -> `hands.py` asal mouse/keyboard/app.

Buniyadi raasta bandha hua hai: per-launch token, loopback bind, approval gates, allowlist sab maujood. Rukawatein:

- **Brain JSON fail = jhoota done.** `askBrain` (worker:3412) JSON mode/schema nahi deta, seedha JSON.parse. Fence ya extra text aaye to steps khaali, reply raw model text, backend usay done bana deta hai (bridge.py:1048, 1128).
- **Unknown action khamoshi se drop** (worker sanitisePlan:4333), reply ka "ho gaya" phir bhi final.
- **Structured detail object** Worker mein `[object Object]` ban jata hai (worker:4333 String(detail)).
- **Step result final jawab tak nahi jata.** read_file, find_file, browser text, search — final jawab plan reply hai, asal parhi maloomat nahi (bridge.py:568 _result_summary sirf summary/pc_health/open_app).
- **UI reload par chal raha job kho jata hai** (bridge.js:158 currentJob sirf memory mein; discoverRemoteJobs sirf phone jobs adopt karta hai). Approval par atka job 600s lock rokta hai.
- **Backend restart ke baad UI hamesha poll par atki** — 404 unknown job par pollJob khamoshi se return, currentJob clear nahi (bridge.js:506).
- **UI fetch ka koi timeout nahi** (bridge.js:161), submit atak jaye to input kho gaya, Stop bhi nahi chalta.
- **edit_file bina old ke poori file overwrite/truncate** kar sakta hai, approval bhi nahi (pc_agent.py:356).
- **click_text approval bypass:** requested "message" label "Send message" se match, approval gate sirf requested text dekhta hai (pc_agent.py:438, hands.py:88). "now" -> "Pay now" bhi.
- **Checkpoint resume wohi command dobara chalata hai**, done steps repeat ho sakte hain (bridge.py:2014).
- Report/history network calls _run_lock ke andar hain, agla kaam late hota hai (bridge.py:1143).

## Raasta 2: Desktop call (Gemini Live)

Trace: `src/live-call.js:451` pc_command declaration -> model toolCall -> `pcToolCommand:356` -> local bridge `/api/command` source call -> job poll 800ms -> toolResponse model ko.

- Tool declare hai, handler wired hai, approval call screen par dikhta hai, duplicate fc.id gate hai.
- **Tool forcing nahi hai** — model ka tool call prompt par hai. Yehi purani asal wajah thi.
- **Nudge guard hai lekin kamzor:**
  - TASK_RE (live-call.js:222) aam shaklein miss karta hai: "delete kar do", "screen dikhao", "Gmail check karo", "open Chrome", "PC ki maloomat batao", Urdu script, "kr do" spelling, follow-up "haan kar do".
  - NO_ACCESS_RE dead hai: live-call.js:229-230 pehle task-ya-no-access, phir foran task lazmi — agent "access nahi" bol de aur user ki baat regex miss kare to nudge nahi jayega. Bilkul wohi surat jis ke liye guard bana tha.
  - Flag poisoning: nudge walay turn mein tool call ho jaye to toolCalledForTask true reh jata hai, agli asal request par nudge suppress.
  - nudgeSentFor exact string hamesha yaad, wohi command legit dobara aaye to doosra nudge nahi.
  - Ulta ghalat positive: sirf noun "youtube/folder/vs code" par sawal ("VS Code kya hai?") bhi correction se pc_command karwa sakta hai.
- Tool cancellation par chal raha job cancel nahi hota (live-call.js:481).

## Raasta 3: Mobile remote

Trace: phone page Worker embedded (worker:751) -> queueCommand -> D1 SYSTEM_DB queue (worker:5471) -> hub wake/poll -> desktop `_check_queue_once` (bridge.py:1201) atomic claim -> `_run_job` -> report -> phone poll/toolResponse. Mobile call tool declaration worker:1746, liveToolCommand:1664, nudge maybeNudgeLiveToolCall:1636 (wahi regex kamzori, agent ki baat nudge ko milti hi nahi).

Naye pakkay bugs:

- **Phone Stop asal mein rokta nahi.** Worker GET /queue sirf queued/running/awaiting deta hai (worker:5963), backend _queue_stopped stopped row dhoondta hai jo kabhi milegi nahi (bridge.py:637). Hub queue_status event bridge ignore karta hai. Chal raha job steps chalata rahega, approval wait 600s tak atka reh sakta hai.
- **Purana natija naye kaam ka ban sakta hai.** task_id aakhir mein milta hai; darmiyan mein /remote/status wohi command wala sab se taza purana task utha leta hai (worker:5509). "Chrome kholo" dobara kaho to purana "ho gaya" sunega, naya kaam peechay chalta rahega.
- **Approval ke baad queue awaiting mein phansi rehti hai**, sheet har poll par dobara khulti hai, aur queue update fail ho to purani approval aglay sensitive step par lag sakti hai (worker:5559, bridge.py:417).
- **Global queueId race:** call poll aur chat command ek saath hon to pehla poll doosray job ko track karega (worker:1010).
- **Claim pehle execution baad mein:** _run_lock ke peechay khara job phone ko running dikhta hai, call ka 10 minute deadline khatam, kaam baad mein chalta hai. Bridge crash ho to row running mein phansi, koi lease/requeue nahi.
- **pcOnline stale** ho sakta hai; offline queue command ki koi expiry nahi, PC ghanton baad khulay to purana hukam achanak chalega.
- Mobile par duplicate fc.id gate nahi; sendChat double-tap se do queue row.

## Raasta 4: Screen control loop

Trace: plan steps -> do_step approval gates -> action -> read_ui_list observe (bridge.py:734) -> fail par retry phir vision locate (618/828) -> vision verify Worker /vision (worker:4413, model chain gemini-3.5-flash-lite) -> replan zyada se zyada 3. Vision na chale to jhoota done nahi kehta — ye hissa theek hai.

Kamzoriyan:

- **Approval ke baad typing ghalat window mein** ja sakti hai: Approve dabane se main app foreground, before_gui_step usi ko target maan leta hai (control_overlay.py:312). Plain type/hotkey/paste mein foreground verification hai hi nahi.
- **click_text poori desktop** par pehla match click karta hai, background window ka Send/OK pehle mil sakta hai (features.py:46). read_ui_list visible/offscreen filter nahi karta, rect 0,0 wala hidden element failsafe corner click kar sakta hai.
- **read_ui_list 500 cap arbitrary** (hands.py:600), foreground-first nahi, timeout nahi. Chrome/VS Code mein asal target 500 se bahar reh sakta hai, approval gate bhi andha. Hung app par UIA atak jaye to job, lock, overlay sab atke, Stop bhi be-asar.
- **Approval bypass:** icon-only Send par koi approval nahi; Confirm/Allow/Install/alt+f4/ctrl+w baghair approval (code chala kar confirm); screenshot step baghair approval aur tasveer khud phone store upload ho jati hai desktop job par bhi.
- **Vision fail-open:** UI list fail ho to screenshot phir bhi Gemini ko jata hai (vision.py:76); confidence andekha, label mukhtalif ho tab bhi click; x=1000 screen se bahar pixel.
- **Overlay exclusive control sirf step ke dauran** hai; verify/replan ke 45-90s mein user typing kar sakta hai aur agla step badli screen par chalega.
- **Windows khatray jo Linux tests mein pass hain:** DPI awareness kahin set nahi (125/150% scaling par UIA rect/screenshot/cursor milna unverified), screenshot sirf primary monitor, elevated window par SendInput UIPI se khamoshi se rukta hai lekin ok:True milta hai, UAC/lock screen code pehchanta nahi, pyautogui failsafe corner exception, Urdu typing plain type mein check nahi, CoInitialize nahi, frozen exe mein pyautogui import sirf Windows build par pata chalega.

## Raasta 5: Release state ka farq

- Git HEAD 64ad165 (0.2.2 zamana), version files 0.2.7, working tree 174 dirty/untracked, 12,205 insertions uncommitted. control_overlay.py aur vision.py untracked hain.
- Installed v0.2.7 mein no-access nudge fix, control-loop fix, naya interface nahi gaya. User ka "Abhi release nahi" (2026-12-15) ab bhi khara hai.
- Deployed Worker byte-for-byte verify nahi hua is audit mein. Worker code local mein bohat aagay hai; live Worker konsa version hai, ye verify nahi hua.
- Yani user jo test karta hai woh purana code hai, aur jo code yahan theek kiya gaya woh user tak gaya hi nahi. Yehi "fix ho gaya phir bhi nahi chalta" ki jad hai.

## Tests

Relevant backend tests 109 pass, test_bridge + test_call_commands 42 pass, Worker 69 pass (unittest, Linux). Saaf baat: ye asal Windows saboot nahi hain. Mocks/fakes hain — FakePyAutoGui, injected focus, nakli vision. Asal UIA, DPI, multi-monitor, elevated window, overlay focus race, WebView2 mic, installer upgrade — kuch bhi in se sabit nahi hota. Kuch tests string-marker hain.

## Asal wajahen rank order mein

1. Fixes release hi nahi hue — user purana v0.2.7 chala raha hai. Saboot: git status/log, version 0.2.7, 174 dirty files.
2. Call model tool call nahi karta + nudge regex/flag kamzor. Saboot: live-call.js:222-236, worker:1634-1644.
3. Brain plan kharab = jhoota done, step result jawab tak nahi. Saboot: worker:3412, 4333; bridge.py:568, 1048.
4. Phone Stop kaam nahi karta, purana natija naye par lagta hai, approval queue phansti hai. Saboot: worker:5963, 5509, 5559; bridge.py:637.
5. Screen click/type ghalat jagah: click_text desktop-wide, read_ui_list 500 cap, approval ke baad focus. Saboot: features.py:46, hands.py:600, control_overlay.py:312.
6. UI state kho jana: reload par job/approval gayab, restart ke baad poll hamesha atki, fetch timeout nahi. Saboot: bridge.js:158, 506, 161.
7. Approval bypass naye variants: "message"->"Send message", icon-only Send, Confirm/Allow, screenshot auto-upload. Saboot: pc_agent.py:438, 405; bridge.py:894.
8. Windows asal halat kabhi test nahi: DPI, doosra monitor, elevated, UAC, mic. Saboot: code mein DPI awareness ghayab, tests Linux mocks.

## Theek karne ka plan (fix shuru nahi kiya)

1. Pehle release pipeline sach karo: working tree commit, ek bundled v0.2.8, user approval, phir user ke PC par live checklist. Is ke baghair baqi sab andaza hai.
2. Nudge theek karo: NO_ACCESS dead raasta, regex ki aam shaklein, flag reset har turn par, exact-string yaad khatam.
3. Brain plan validation: JSON schema/mode, fence extraction, invalid/unknown/khaali plan done nahi, step result final jawab/brain tak.
4. Phone queue contract: stopped row backend ko mile, task_id shuru mein, approval ke baad status running, purani approval round check.
5. Screen hifazat: click_text foreground-scoped, read_ui_list foreground-first + visible filter + timeout, approval ke baad asal target par focus wapas, matched-label approval, screenshot upload rok.
6. UI recovery: reload par job/approval adopt, 404 par saaf finish, fetch timeout/backoff.
7. Asal Windows test matrix: 125% DPI, doosra monitor, elevated terminal, UAC, icon-only Send, approval ke baad type, call par VS Code/Chrome, phone Stop. Har release par dated natija.

Verify nahi hua: deployed Worker ka asal version, installed app ka byte-for-byte code, asal Windows behavior. Ye teeno live test se hi pakkay honge.
