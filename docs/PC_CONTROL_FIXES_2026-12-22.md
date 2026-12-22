# PC Agent PC Control Fixes — 2026-12-22

## Summary — seedhi baat

Audit ke saaray maslay local code mein fix kar diye hain, har fix ke saath regression test hai jo pehle fail hua phir pass. **Push, deploy, release kuch nahi hua** — user ka "abhi release nahi" faisla barqarar hai, is liye ye fixes abhi user ke PC tak nahi pahunche. User ab bhi purana v0.2.7 chala raha hai; asal farq tab nazar aayega jab user khud release ki ijazat de aur apne Windows PC par live test kare.

Test saboot (khud chalaya, 2026-12-22): backend poori suite **366/366 pass**, Worker **78/78 pass**, `node --check` teeno JS files par saaf. Saaf baat: ye Linux par mocks/fakes/DOM-stub ka saboot hai, asal Windows, mic, screen, DPI aur elevated window ka saboot nahi hai. Woh user ke PC par live test se hi pakka hoga.

## 1. Call tool-call guard

Masla: TASK_RE aam baatein miss karta tha, desktop NO_ACCESS_RE dead code tha, nudge ki kamyabi agli request ki hifazat khatam kar deti thi, sirf noun walay sawal par bhi ghalat nudge ja sakta tha, tool cancellation par chal raha job cancel nahi hota tha.

Fix:
- `src/live-call.js` `PCAgentCallGuard.isPcTask()`: "screen dikhao", "Gmail check karo", "open Chrome", "delete kar do", "PC ki maloomat batao", "kr do" spelling, follow-up "haan kar do", Urdu script variants, English verb+object sab pakadta hai. Sirf noun walay sawal ("VS Code kya hai?", "how to open Chrome?", "ek joke sunao") par nudge nahi jata.
- `createGuard().evaluateTurn()`: NO_ACCESS dead code khatam — task jaisi baat par agent "access nahi" bolay, ya pichli request pending ho / "haan kar do" aaye to nudge lazmi jata hai, asal pichli request ke saath.
- Flag poisoning khatam: tool-call flag har turn par reset, exact-string yaad khatam — wohi command dobara aaye to dobara nudge ja sakta hai, lekin ek hi task par nudge loop nahi banta.
- `createToolJobTracker` / `stopToolJob`: `toolCallCancellation` par chal raha backend job `POST /api/jobs/<id>/stop` se asal mein cancel hota hai; cancellation job id se pehle aaye to job bante hi stop; cancelled call ka toolResponse server ko nahi jata.
- Mobile taraf wahi fix Worker mein: `liveTaskLike`, `liveLooseTaskLike`, `liveShouldNudge`, `maybeNudgeLiveToolCall` (worker/src/index.js). Agent "access nahi" bolay aur user baat task jaisi thi to nudge jata hai, casual baat par nahi.

Test: `tests/test_pc_control_frontend_20261222.py` asal live-call.js node vm mein chala kar guard state machine test karta hai (pehle 4/4 fail, ab 6/6 pass). Worker nudge test worker suite mein hai.

Baqi: asal Gemini Live par model ka tool call rawaiya aur WebView2 mic — user ke PC par live test.

## 2. Chat brain jhoota done

Masla: brain JSON parse fail / unknown action / khaali steps par job done aur jawab dawa; step ka asal natija final jawab tak nahi jata tha; structured detail `[object Object]` ban jata tha.

Fix:
- Worker `parseBrainPlanContent`, `invalidPlan`, `sanitisePlan`, `planInvalidResponse`: fence/extra text se balanced JSON nikalta hai; parse fail, ghalat shakal, unknown action, hadd se zyada steps, ya khaali steps ke saath dawa wala reply — sab invalid plan, koi step nahi chalta, reply mein saaf Roman Urdu wajah. Casual jawab aur imandaar clarification valid rehte hain. Detail object `JSON.stringify` se jata hai.
- Contract: invalid plan par HTTP 502, `{ok:false, error_code:"brain_plan_invalid", invalid:true, task_id, plan:{steps:[], valid:false, reply:<wajah>}}`. Backend `pc_agent.request` is body ko exception ki bajaye wapas deta hai taake bridge task_id aur wajah ke saath job failed kare.
- Backend `bridge._validate_plan`: invalid/error flag, Worker ok:False, unknown action, kharab step, khaali steps + dawa — job done nahi, saaf wajah ke saath fail, koi step execute nahi. Casual chat bina steps ke chalta hai. Replan steps bhi validate hotay hain.
- `bridge._result_summary`: read_file, read_document, find_file, search_web, browser text, list_running_apps, file write, screenshot, click ka asal natija final jawab mein jata hai; fail par bhi ho chukay steps ka natija jawab mein hai.

Test: Worker suite mein 9 naye regression tests (pehle fail, ab pass); backend naye tests mein jhoota-done cases. Ek purani test expectation badli: fake abilities (send/pay) ab drop honay ke bajaye poora plan invalid karti hain — yehi audit ka hukum tha. `tests/test_phase01_glue.py` ka FakeWorker pehle khaali steps + "Ho gaya yaar." deta tha, jo ab jhoota done hai; fake ko casual jawab par kar diya taake glue test asal maqsad (idempotency refs) par rahe.

Baqi: asal brain model ke kharab JSON ki asal shaklein live istemal mein hi nazar aayengi.

## 3. Phone Stop, purana natija, approval queue

Masla: phone Stop backend ko milta hi nahi tha; purana natija naye kaam par lag sakta tha; approval ke baad queue awaiting mein phansi rehti thi aur purani approval aglay step par lag sakti thi; global queueId race; duplicate fc.id; offline hukam ki expiry nahi thi.

Fix:
- Worker `GET /queue`: stopped/expired rows (pichlay 24 ghantay) `queue[]` mein asal status ke saath, plus `stopped_queue_ids` / `expired_queue_ids`. Stopped/expired row ki approval hamesha null.
- Backend `_stopped_ids_from_reply` dono shaklein parhta hai (row bhi, `stopped_queue_ids`/`expired_queue_ids` list bhi); `_apply_queue_stops` aur hub `queue_status` event chal raha/approval par atka job asal mein rokte hain; approval wait ke andar har poll par stop check hai.
- `/remote/status` command-text match fallback khatam; task sirf exact `queue.task_id` se milta hai. `/command` ko queue_id mile to brain se pehle hi row par task_id lag jata hai.
- `/remote/approve`: faisla aur `status='running'` ek hi atomic update mein. Naya sensitive step naya round: purana faisla null, nayi approval_id; purani id se approve 409. Backend har round ki identity (`approval_round`, job uid + seq + question hash) `approval_id` ke tor par bhi bhejta hai, Worker wohi id rakhta hai, backend snapshot aur hub event dono round match kiye baghair approval nahi lete. Queue update fail ho to us round mein phone approval qabool nahi, desktop approval chalta hai.
- Phone page race khatam: `poll(silent,targetQueueId)`, `callQueueId`/`chatQueueId` alag, har command apna job track karta hai, Stop apnay job ko rokta hai, chat double-tap se do rows nahi bantin.
- Duplicate fc.id gate (`makeToolIdGate`): wohi id dobara aaye to kaam dobara nahi chalta, pehla natija wapas jata hai.
- Offline expiry (`expireStaleQueued`): queued hukam 10 minute baad expired, chalaya nahi jata, wajah Roman Urdu mein milti hai.

Test: Worker suite ke queue/stop/status/approval/expiry/race tests; backend naye tests mein stop/approval-round cases, plus contract jod ke 3 tests (`WorkerContractIntegrationTests`).

Baqi: phone par asal call/chat aur Stop ka live test deploy ke baad hi hoga, jo abhi mana hai. Queued expiry sirf `queued` par hai; running/awaiting purani row rokna Stop ka kaam hai.

## 4. Screen click/type aur approval bypass

Masla: click_text poori desktop par dhoondta tha; read_ui_list 500 cap arbitrary, timeout nahi, hidden element target ban sakta tha; approval ke baad typing PC Agent apni window mein ja sakti thi; "message" se "Send message" baghair approval dab sakta tha; icon-only Send/Confirm/Allow baghair approval; screenshot khud phone store upload ho jata tha.

Fix:
- `features.click_text` pehle foreground window, phir baqi (`hands.select_label_match`); hidden/offscreen/rect-0,0 element target nahi banta.
- `hands.read_ui_list`: foreground-first, visible/offscreen filter, per-window cap (total 2000, doosri window 250), 8s timeout — hung app par saaf ok:False, job atkta nahi.
- `control_overlay.pin_approval_target`: approval se pehle wala foreground pin hota hai; Approve ke baad typing/click asal target window mein wapas focus ho kar jata hai, PC Agent apni window target kabhi nahi banti. Plain type/hotkey/paste se pehle foreground verify, fail ho to `InputBlockedError`.
- Approval gate asal matched label par: "message" -> "Send message", "now" -> "Pay now" approval lazmi (click_text aur use_existing_app dono). Confirm/Allow/Install/Uninstall/Approve sensitive regex mein. Icon-only (bina naam) Button/MenuItem coordinate click aur bina-label vision icon click approval ke baghair nahi. `alt+f4`/`ctrl+w`/`ctrl+shift+w` hotkey gate mein.
- Screenshot phone store par sirf phone-manga job par upload hota hai, desktop job par kabhi nahi.
- Vision fail-closed: UI list fail ho to screenshot vision ko jata hi nahi; kam confidence par locate click nahi; label target se bilkul alag ho to vision click nahi; coordinates clamp, x=1000 screen se bahar nahi.
- `edit_file` bina `old` ke poori file overwrite/truncate approval ke baghair nahi hota.

Test: backend naye 58 tests mein ye sab cases (pehle 53 tests mein 30 fail + 16 error thay puranay code par).

Baqi: asal Chrome/WhatsApp window mein approval ke baad typing, icon-only Send par approval sheet, hung app timeout — Windows live test.

## 5. UI state

Masla: reload par chal raha job/approval gayab; backend restart ke baad poll hamesha atki; fetch timeout nahi tha; submit atakay to input kho jata tha.

Fix (`src/bridge.js`):
- Current job id (+source, command text nahi) `localStorage` key `pcAgentCurrentJobV1` mein; load par backend se confirm karke wohi activity/approval card wapas. Discover ab chal raha laptop job bhi adopt karta hai; call wala job call live honay par beech mein adopt nahi hota, reload ke baad adopt hota hai.
- Poll par 404 unknown job: saaf finish, currentJob aur stored id clear, jawab mein sach ke halat maloom nahi, ho gaya nahi keh sakta.
- Har fetch par `AbortController` timeout (`fetchWithTimeout`): default 20s, system poll 5s, job/quota poll 10s, live token 30s, transcription/wishes-review 60s. Timeout par backend gira farz nahi hota.
- Input job start confirm honay par hi saaf hota hai; timeout/fail/Stop par likhi baat mehfooz. Submit ke darmiyan Stop/Esc fetch abort karta hai; job ban gaya ho to adopt ho kar Stop ka mauqa deta hai. Poll/discover in-flight guard.

Test: frontend naye tests DOM stub ke saath asal wiring chalate hain — stored approval job reload par wapas, 404 par saaf finish, atka submit Stop se ruka aur input mehfooz.

Baqi: asal app mein reload ke baad approval card — Windows/WebView2 live test.

## 6. Windows halat

Masla: DPI awareness code mein tha hi nahi; screenshot sirf primary monitor; elevated window par input khamoshi se rukta tha lekin ok:True milta tha; UAC/lock screen pehchan nahi thi.

Fix (`backend/hands.py`, `backend/vision.py`):
- `ensure_dpi_awareness`: SetProcessDpiAwarenessContext per-monitor-v2, shcore fallback, legacy fallback, Linux par no-op; import par aur screenshot/UI-list se pehle call hota hai.
- Screenshot multi-monitor `ImageGrab.grab(all_screens=True)`, na chale to primary-only note natijay mein saaf likha jata hai. Vision capture all-screens + virtual-screen origin offset.
- Elevated window (integrity level jaanch), UAC (`consent.exe`), lock screen (`LogonUI.exe`) pehchan kar input se pehle saaf fail wajah — ok:True ka jhoot nahi. Jaanch type/hotkey/paste/click, coordinate element, click_text target aur use_existing_app sab par hai.

Test: backend naye tests mein DPI no-op, multi-monitor offset, elevated/UAC fail cases mocks par.

Baqi: 125/150% DPI par UIA rect/screenshot/cursor milna, doosra monitor (left/negative origin) vision click, elevated terminal par saaf fail, UAC prompt — ye sab asal Windows par hi sabit hoga.

## Kya baqi hai, saaf fehrist

1. **Release nahi hua.** Ye sab local code hai. User ki ijazat ke baghair push/deploy/release nahi hoga, purana faisla barqarar hai. User ke PC par ab bhi v0.2.7 hai.
2. Asal Windows live test: call par VS Code/Chrome khulna, "screen dikhao", approval ke baad typing sahi window mein, icon-only Send approval, phone Stop chal rahay job aur approval wait dono par, reload par approval card, 125% DPI, doosra monitor, elevated terminal, UAC.
3. Deployed Worker ka asal version is kaam mein verify nahi hua, kyunke deploy mana tha.
4. Clean Windows 10/11 installer test pehle ki tarah baqi hai, project complete nahi kaha ja sakta.
