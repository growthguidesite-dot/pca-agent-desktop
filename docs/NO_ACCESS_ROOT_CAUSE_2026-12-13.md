# "Access nahi hai" — asal wajah, code saboot ke saath (2026-12-13 raat)

User live test v0.2.7: agent ab bhi kehta hai "mere paas koi access
nahi hai / maine koshish ki". Ye report generic summary nahi, code
trace hai: har raasta file/line ke saath.

## 1. Har raaste ka trace

### Desktop call — `src/live-call.js`
- Tool DECLARE hai: line 382, setup mein `tools:[{functionDeclarations:
  [{name:"pc_command",...}]}]`, PC_ACCESS hidayat line 147.
- Tool call aaye to `msg.toolCall` handler -> `pcToolCommand` ->
  bridge `/api/command` job -> poll -> toolResponse. Ye rasta bandha
  hua hai, approval bhi call ke andar dikhta hai.
- Tool fail ho to `dostToolError` asal wajah (pairing/backend offline)
  model ko deta hai, "access ki kami nahi" saath likh kar.

### Mobile call — `worker/src/index.js`
- Tool DECLARE hai: line 1746 (mobile), line 4745 (live-test page).
- Tool call -> `liveToolCommand` -> queue -> desktop job -> poll ->
  toolResponse. PC offline ho to asal wajah foran, queue mein nahi dalta.

### Chat brain — Worker `/command` + `backend/bridge.py`
- Brain JSON plan deta hai (steps+reply), bridge steps chalata hai.
- `cleanReply` (worker line ~4295) formal lehja guard karta tha,
  lekin "access nahi" walay jumlay par KOI code guard nahi tha.
- SYSTEM_PROMPT ki "APNI KAMI KHUD PEHCHANO" line model ko sikhati
  thi: access ki kami se kaam rukay to keh do "mujhe ye kami mehsoos
  ho rahi hai" — model isay bunyadi PC access par bhi laga deta tha.
- Bridge job fail honay par jawab generic tha: "ye kaam shuru hi
  nahi ho saka" — asal wajah (401/offline/quota) gayab, model us
  khaali jagah ko "access nahi hai" se bhar deta tha.

### Call context — `liveContext` (worker line 2338)
- Har call ki systemInstruction mein aakhri 12 conversation lines aur
  open wishes jati hain. Un lines mein agent ki apni purani
  "access nahi hai" wali baatein hon to model wohi andaaz dohrata
  hai (imitation). Open wishes mein purani screen-access kami bhi
  bunyadi access se takrati thi. PC_ACCESS aakhir mein tha lekin
  muqabla barabar ka tha, code guard koi nahi.

## 2. Asal wajah (rank ke saath, saboot se)

1. **Model tool call hi nahi karta, sirf bol deta hai.** Gemini Live
   mein toolConfig forcing nahi chalta — `setup.toolConfig` reject
   hota hai (close 1007); forcing sirf generateContent mein hai.
   Hamaray code mein toolConfig tha bhi nahi. Yani hukam par tool
   call karna sirf prompt hidayat thi, model ke mood par. Model
   tool ki jagah refusal bol de to client chup tha — koi retry,
   koi correction nahi thi. **Ye sab se bari wajah hai.**
2. **Context imitaion:** purani "access nahi" lines + access-kami
   wishes har call mein dobara ja kar model ko wohi sikhate thay.
3. **Chat brain mein code guard nahi tha** aur kami wali prompt line
   refusal ko badhawa deti thi; generic bridge fail asal wajah
   chhupa deta tha.
4. **Tool fail -> paraphrase:** backend offline/403 (v0.2.6 ka
   offline masla asal tha) par asal wajah model ko milti thi lekin
   model usay "access nahi, koshish ki" bana kar bol sakta tha;
   is par bhi koi code rok nahi thi.
5. Refuted: tool declare na hona (teeno call raaston par declare
   hai), pairing/token expiry (woh ho to call start hi nahi hoti,
   token error alag dikhta hai), remote design purana bundle
   (manifest 404, built-in design chalta hai jis mein tool hai).

## 3. Stonic backend vs hamara backend (public saboot)

| Cheez | Stonic (public) | PC Agent (code) |
|---|---|---|
| Voice | Gemini Live jaisa preset + character layer (official pages; asal andar ka code public nahi) | Gemini Live, Fenrir preset + dost instruction |
| PC kaam | Voice -> local app tools: app kholna, file, command, screen (features page) | Voice -> pc_command -> queue/job -> Python hands (pywinauto/PyAutoGUI) |
| Approval | Risky kaam par bol kar approval, UI mein | Approval UI + phone par asal step, Phase 0 gates |
| "Done" | Release notes: fail par exact wajah card, repeat loop band | Tool result ke baad hi done; verify loop GUI par |
| Farq asal | Chhoti weekly releases, har fail exact wajah, ek chat/memory, paid quota unki zimmedari, scope chhota | Prompt-only pabandi kai jagah, ek logic ki kai copies, free key, asal Windows test kam |

Jo public nahi: Stonic ka asal tool-calling code, model forcing,
retry loop — is ka public saboot nahi, guess nahi kiya gaya.
Sources: stonicai.com/releases, /pricing, /features/voice-control
(2026-12-13 research, docs/COMPETITOR_RESEARCH_2026-12-13.md).

## 4. Fix (LOCAL only, push/deploy/release nahi)

1. **Call tool-call retry (desktop + mobile):** user ki baat PC task
   ho aur model turn khatam honay tak pc_command call na aaya ho to
   client ek dafa clientContent correction bhejta hai: access hai,
   abhi pc_command call karo. Casual baat par kabhi nahi, ek task
   par ek hi dafa. (`src/live-call.js` maybeNudgeToolCall,
   worker maybeNudgeLiveToolCall)
2. **No-access code guard (Worker):** `stripNoAccessClaims`
   cleanReply ke andar — "mere paas access nahi / system access
   nahi / I don't have access" wala jumla code se badal jata hai:
   "Yaar PC ka access mere paas hai, access ki kami nahi hai."
   Extra feature ki asal kami (live screen/camera/WhatsApp) mehfooz.
   Chat, call transcript, report, TTS — har reply raasta yahin se
   guzarta hai.
3. **Context safai:** liveContext ab agent ki purani no-access lines
   aur purani screen/PC-access wishes call mein nahi bhejta.
4. **Chat prompt:** PC ACCESS line shuru mein, kami wali line sirf
   EXTRA feature tak mehdood.
5. **Bridge exact wajah:** `_dost_failure_reason` — 401 par owner
   token, 403 par ijazat, network par internet, quota par quota,
   warna asal error; har jawab mein "ye access ki kami nahi hai".

## 5. Tests

- Backend **259/259** pass (5 naye behavior tests:
  tests/test_no_access_guard.py).
- Worker **69/69** pass (naya no-access guard behavior test sameet).
- JS syntax dono files theek. Prompt size cap test pass.

## 6. Stage aur agla step

Stage: **local code + tests. Push nahi, deploy nahi, release nahi,
tumhare PC par install nahi, live test nahi.** "Fixed" abhi nahi.

Agla step: ek bundled approval — push + Worker deploy + v0.2.8
Windows build/release, phir tumhara live test: call par "VS Code
kholo" (tool call lazmi, refusal nahi), chat par PC kaam, backend
band karke kaam (asal wajah, access ka bahana nahi).
