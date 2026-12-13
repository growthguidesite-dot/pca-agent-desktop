# PC Agent Competitor Research — 2026-12-13

User order: competitor research karo, khaas Stonic AI; pehle backend/features/access match karo — unke paas access kis cheez ki hai, woh kya kar sakte hain, hum kya kar sakte hain.
Method: official competitor pages/release notes + secondary sources, aur apna code/docs (`docs/DEEP_AUDIT_2026-12-13.md`, backend/worker/src listing, version 0.2.6 tree). Koi code change/push/deploy/release is research mein nahi hua.
Sachai ki hadd: competitor features zyada tar unke apne official daaway/release notes hain, hum ne unki app haath se test nahi ki. Jahan confirm nahi, waisa likha hai. Apni taraf bhi "code mein hai" aur "user ke PC par live sabit hai" alag rakha hai.

## 1. Stonic AI — sab se qareebi competitor

Official sources: stonicai.com releases/pricing/cloud/voice-control pages (neeche links).
Latest official release v3.1.28, 12 Dec 2026, Windows 10/11 x64.

### Unka backend/access model (asal farq yahin hai)
- **Do raastay:** (a) Stonic Cloud — AI unke servers par, API key nahi chahiye, monthly plan; (b) apni API keys (Lifetime). Settings mein ek switch.
- **Pricing:** Lifetime app $79 once (3 PCs, Gen 3 updates), pehla month Cloud free, phir chhota free daily Cloud allowance; Cloud Basic $19/month, Power $49/month (~3.5x usage), daily+monthly limits app mein dikhte hain. Mobile app Cloud plan maangti hai.
- **Voice:** "New voice" (default) + "Classic" voice, ek hi ongoing chat dono mein, character/personality choice (assistant/mentor/best friend/custom), 78 languages, Roman Urdu/Hindi mix support ka daawa, push-to-talk global key, background noise handling, barge-in jaisi cheezein release notes mein.
- **PC access:** voice se app kholna, music/YouTube, file dhoondhna/small file tasks, commands chalana, files read/edit, screen use karna, risky kaam par bol kar approval, long jobs (install/download) background mein + completion batana, Stop button hamesha title bar mein, Esc se computer agent stop.
- **Screen/vision:** multi-monitor par sahi screen pehchanna, screen dekh kar kaam; file attachment chat mein (picture/PDF/Word) paperclip/paste se — apni keys par is ke liye Claude brain chahiye (release note).
- **Memory:** character khud decide karta hai kya yaad rakhna hai, purani chat se hafton purani baat dhoondhna, visual memories (photo+story), face recognition sirf PC par (daawa), chat delete karne par memories rehti hain, memory PC par.
- **Awareness/proactive:** khud bolna jab moment sahi ho, roz memories parh kar web search se 3 relevant cheezein summary ke saath ("Your world"), notifications phone par.
- **Mobile remote:** Stonic Remote — phone se character ko call kahin se bhi, phone mic/speaker, character switch, avatar on/off, phone camera se photo bhejna, notes/to-do phone sync.
- **Camera:** webcam se ek photo jab kaho, Settings switch off; Face Lock optional preview (khud kehte hain abhi fully functional nahi, off rakho).
- **Desktop presence:** floating bar/notch minimize par bhi, drag, focus nahi churata, full-screen/game mein chhup jata hai, living wallpaper, start with Windows, mic/speaker choice.
- **Trust/installer:** installer aur app digitally signed verified company se (Unknown publisher nahi), Smart App Control par chalta hai, download 368MB (pehle 896MB), guided tour, support email/WhatsApp.
- **Skills:** Skills dono voices mein kaam karti hain (tafseel confirm nahi).
- **WhatsApp:** official voice page par "quick messages — dictate short WhatsApp message and send" daawa hai. Kaise (official API ya linked device) confirm nahi.

### Marketing vs asal
- Khud kehte hain: "built first as a character you talk to — not as a tool for long or bulk jobs", everyday small tasks. Yani gehri coding/long autonomous kaam unki taqat ka daawa nahi.
- Face Lock khud preview/adhoora kehte hain.
- Ek alag site (stonic-ai-app.vercel.app) "8 specialist agents, Sarvam voice, ₹29 plans" daaway karti hai — ye official stonicai.com se match nahi karta, isay competitor ka asal feature nahi mana gaya. Ek GitHub "Stonic-AI" repo (alfaazkhanofficial) bhi hai jo Gemini Live + Python/FastAPI + Playwright architecture dikhata hai; official product se is ka rishta confirm nahi, sirf ishara hai ke category ka aam backend Gemini Live + local Python agent hai — bilkul hamari tarah.

## 2. Baqi category

- **Claude (Anthropic) Computer Use / Cowork:** screenshot dekh kar mouse/keyboard se asal desktop apps chalana, terminal/IDE bhi. Paid plan (Pro/Max) chahiye. Taqat: vision model quality. Kamzori hamare muqablay: dost character/voice-first nahi, mobile remote dost nahi, mehnga.
- **ChatGPT Work / computer use (OpenAI):** desktop app mein GUI dekh/chala sakta hai (Windows par foreground, screen le leta hai), connected apps + browser, finished document/spreadsheet/deck dena maqsad. Operator wala cloud browser local files/apps nahi chhoo sakta tha.
- **Google Gemini Computer Use API:** model screenshot dekh kar click/type/scroll/drag/hotkey actions deta hai, hamara code execute karta hai; browser/desktop/mobile environments; **free tier nahi, paid API key lazmi**, token billing, screenshot input tokens. Ye hamare liye sab se ahem hai: hum pehle se Gemini use karte hain, ye tool hamari screen-control reliability ka seedha upgrade ban sakta hai — lekin paisa lagega.
- **Microsoft Copilot (Windows):** Voice ("Hey Copilot"), Vision (share ki hui app/screen dekh kar samjhana/highlight, click/type nahi karta), Actions (preview, alag Agent Workspace sandbox mein multi-step kaam, off by default, Insider/Labs gated). Taqat: Windows ke andar hona. Kamzori: dost character/memory/mobile remote nahi, Actions abhi preview.
- **Manus jaisay cloud agents:** apni virtual computer par kaam, user ke asal PC/apps/files tak access nahi. Hamari category se alag.

## 3. Hum — PC Agent asal haal (code + audit se)

Version tree 0.2.6; Phase 0+1 push + Worker deploy ho chuka, Windows build/release abhi chal raha hai, user PC par install/live test nahi. Is liye neeche "hai" ka matlab code mein hai, live sabit nahi.

**Backend:** Tauri+Rust shell, Python sidecar (PyAutoGUI/pywinauto/pywin32/psutil/Playwright-Edge), Cloudflare Worker (brain/memory/remote/live token), Gemini Live voice, signed auto-update, NSIS installer (~77.6MB — Stonic ke 368MB se bohat halka).

**Access jo hai (code mein):**
- App kholna/reuse koshish, visible mouse/keyboard, UI element parh kar click/type/scroll/shortcut
- Screenshot + vision verify loop (elements pehle, vision jab zaroorat)
- Files: dhoondhna/parhna (PDF/Word/Excel), create/edit, project banana, read-back verify (Phase 0)
- Web search/research chain (Bing RSS waghera), sources ki koshish
- Shell/command approval ke saath; Phase 0 mein cmd/PowerShell type+Enter, Delete, partial label "Sen", coordinate Pay-click — sab approval-gated (local+push, live test baqi)
- Memory auto-save/recall (D1), history DB, moods 5 sync PC/mobile, wishes system, Meri Duniya visual world + background research
- Mobile remote PWA: chat+call, screenshot-on-demand, image upload, approvals phone par asal step ke saath (Phase 0), push notifications code mein
- Call chat ke andar inline, same dost/memory/mood (design), control overlay + Esc/button takeover
- Pairing/auth, DPAPI, signed updater, secret filter Phase 0 mein mazboot

**Jo nahi hai / kamzor hai (audit sach):**
- Live reliability: call/search/duplicate/installer/control roz ke defects; Windows asal test ki kami sab se bari hadd
- Desktop attachment nahi (Stonic mein hai), camera/face nahi, floating bar/minimized presence nahi, push-to-talk global key nahi, start-with-Windows confirm nahi
- Code signing nahi (Unknown publisher; Stonic signed hai)
- Smooth live screen (WebRTC) nahi, screenshot-on-demand sirf
- WhatsApp/Wapzen nahi
- Custom voice Live mein nahi (preset + lehja instruction), desktop voice boost/mute asal nahi (Phase 2 pending)
- Remote design fetch adhoora (publish secret/step nahi)
- Cloud plan/billing nahi — user ki apni Gemini key free tier par hai, quota khatam to voice/search rukta hai (yehi kai live defects ki jar hai)
- Multi-monitor/DPI vision nahi, Urdu typing GUI mein missing

## 4. Comparison table

| Feature/Access | Competitor (kaun) | Hum | Gap | Match ke liye kya chahiye |
|---|---|---|---|---|
| Voice dost character, Roman Urdu | Stonic (official daawa) | Hai, lehja user-approved | Chhota | Reliability, greeting/volume fix (Phase 2) |
| Ek hi chat/memory har jagah | Stonic v3.1.28 | Code mein, duplicate/sync defects rahe | Darmiyana | Canonical ID (Phase 1 ho gaya, live test), call same session asal |
| PC control reliability (screen dekh kar sahi click) | Claude/Gemini Computer Use mazboot model; Stonic everyday tasks | UI elements+vision loop, intermittent | **Bara** | Gemini Computer Use paid API ya vision model upgrade + verify loop sakht |
| Approval/hifazat | Stonic bol kar approval; Copilot sandbox | Phase 0 gates code mein | Chhota (agar live pass) | User live test, phone approval asal step |
| File attachment chat mein | Stonic (paperclip/paste) | Mobile hai, desktop nahi | Darmiyana | Desktop upload endpoint + UI, approval |
| Mobile remote call | Stonic Remote (Cloud plan) | PWA chat+call, pairing | Chhota-darmiyana | Push asal test, reconnect, photo bhejna hai |
| Camera/face memory | Stonic (preview) | Nahi | Darmiyana | User approval camera access, local-only processing; privacy pehle |
| Floating bar / hamesha hazir | Stonic | Nahi, overlay sirf kaam par | Darmiyana | Tauri always-on-top chhoti window, focus-na-churana |
| Push-to-talk global | Stonic | Nahi | Chhota | Global hotkey (Rust), mic permission |
| Proactive awareness/world | Stonic Your world roz 3 cheezein | Meri Duniya + wishes + research | Chhota | Roz ki summary quality, notification asal test |
| Signed installer | Stonic signed company | Unknown publisher | **Bara (trust)** | Code-signing certificate, paisa + company/identity verification |
| Cloud plan (key jhanjhat khatam) | Stonic $19-49/mo | User ki free key, quota rukawat | **Bara (backend)** | Apna server billing/quota system ya paid Gemini key; paisa lagega |
| Multi-monitor screen pehchan | Stonic v3.1.27 | Nahi | Darmiyana | Monitor enumeration + per-monitor capture |
| WhatsApp message | Stonic daawa (tareeqa confirm nahi) | Wapzen plan pending | Darmiyana | Wapzen test number, allowlist, approval |
| Live screen streaming | Kisi ka wazeh daawa nahi mila | Nahi (pending) | Barabar | WebRTC phase, indicator/approval |
| Installer size | Stonic 368MB | ~77.6MB | Hum aagay | Barqarar rakho |
| Qeemat user ke liye | Stonic $79 + $19/mo | Free (apni key) | Hum aagay, lekin quota | Paid key/Cloud faisla user ka |

## 5. Priority order — pehle backend/access match

1. **Reliability sab se pehle (backend asal match):** jo access hai wohi har dafa kaam kare — call tool, search source ke saath, duplicate band, installer upgrade, control sirf asal kaam par. Ye Phase 0+1 live test se sabit hoga. Bina is ke naya feature bekar hai, Stonic ki asal taqat yehi hai ke roz ka kaam rukta nahi.
2. **Screen-control model upgrade:** Gemini Computer Use API (paid) ko maujooda element-first loop ke saath jorna — element mile to tez, na mile to Computer Use. User approval + paid Gemini billing chahiye; free mein nahi hoga. Pehle chhota test: ek task ki asal cost napo.
3. **Quota/backend faisla:** free key ki daily limit hi voice/search rukne ki jar hai. Options: (a) user paid Gemini key (sasta, apna control), (b) Stonic jaisa Cloud plan (server+billing banana parega, bara kaam). Pehle (a) recommend hai.
4. **Desktop attachment + floating bar + push-to-talk:** teeno chhotay, roz nazar anay walay Stonic-match features. Free, sirf mehnat + mic/hotkey permission.
5. **Multi-monitor + Urdu typing + voice boost/mute asal:** Phase 2 ke saath.
6. **Code signing:** paisa + identity; jab doston/customers ko dena ho tab lazmi, abhi defer theek hai.
7. **Camera/face + WhatsApp/Wapzen:** sab se aakhir, privacy/approval sab se zyada; Wapzen test number pehle.

## Sources
- Stonic releases: https://stonicai.com/releases/
- Stonic voice control: https://stonicai.com/features/voice-control/
- Stonic pricing: https://stonicai.com/pricing/
- Stonic Cloud: https://stonicai.com/cloud/
- Stonic free/price blog: https://stonicai.com/blog/is-stonic-ai-free/
- GitHub Stonic (rishta confirm nahi): https://github.com/alfaazkhanofficial/Stonic-AI/releases/tag/v1.0.0
- Computer use overview: https://lapu.ai/computer-use-ai
- Gemini Computer Use GA/pricing (secondary): https://www.datastudios.org/post/gemini-api-computer-use-generally-available-interactions-generatecontent
- Copilot Vision/Actions (secondary): https://windowsforum.com/news/windows-11-copilot-expands-to-proactive-multimodal-ai-assistant.385291/
- Apna audit: docs/DEEP_AUDIT_2026-12-13.md

## 6. Gehri research — unka system theek kyun chalta hai

### Stonic ka architecture (official blog, "How It Actually Works")
Char layers: (1) listening/speech recognition, (2) character layer — LLM + personality + memory, (3) helping layer/hands — Windows tools, critical actions pehle poochte hain, (4) experience layer — cinematic UI jo dikhata hai AI kya sun/soch/kar raha hai. Rule: files PC par, memory PC par, Awareness/camera ke apne off switches.
Release notes se reliability ke tareeqay saaf dikhte hain:
- **Chhoti, bar bar releases:** Oct–Dec 2026 mein v3.1.9 se v3.1.28 tak taqreeban har haftay release, har release ek do cheezein theek karti hai (noise par reply cut, key limit par exact wajah wala card, server busy par khud reconnect, clock ghalat ho to bhi app khulna, task fail par repeat loop band, approval dobara dobara na mangna). Yani asal users ke asal defects fix ho kar wapas jate hain — yehi woh loop hai jo hamaray paas kamzor hai.
- **Error par exact wajah + kya karna hai:** key limit/busy/country card, voice start na ho to wajah line, plan khatam honay se pehle batana, usage kitna bacha app mein dikhana.
- **Ek chat, ek memory:** New/Classic voice, phone, PC — ek hi ongoing chat/memory account par. Duplicate/sync ka masla design se hi khatam.
- **Stop hamesha haath mein:** title bar Stop, Esc, floating bar se stop/mute.
- **Scope chhota rakha:** khud kehte hain long/bulk jobs ke liye nahi, everyday small tasks. Kam daawa, zyada nibhana.
- **Paid backend:** Cloud plan se quota unki zimmedari, user ki free key khatam honay par app nahi marti; chhota free daily allowance bhi.
- **Signed installer + Smart App Control support:** install rukawat kam.
- Solo developer, Pakistan se (official blog) — yani ye koi bari company ka kamaal nahi, process ka kamaal hai.

Ek ghair-official docs site (stonicai.vercel.app) plan→act→observe→verify loop aur specialist agents bayan karti hai; official se rishta confirm nahi, lekin category ka durust tareeqa yehi hai aur Claude/Gemini computer-use bhi yehi loop hai: screenshot, action, naya screenshot, verify, max iterations cap, error wapas model ko taake woh khud sudhare.

### Baray labs ka reliability tareeqa
- Model sirf action tajweez karta hai, hamara code execute karta hai; har step ke baad naya screenshot = verify.
- Consequential action (send/pay/delete/submit) par exact action+target dikha kar confirmation; stale approval reject.
- Loop cap (max iterations) jo model ke manne par munhasir nahi.
- Screen/web content ko data samjho, instruction nahi (prompt injection hifazat).
- Paid mazboot vision model — click ki jagah pehchanna hi asal farq hai.

## 7. Hamara system kharab kyun hota hai — saboot ke saath

Audit (`DEEP_AUDIT_2026-12-13.md`) + asal defect history se, har wajah ke saath competitor ka rok-tham:

1. **Windows par asal test nahi.** Tests 242 green thay lekin ~27% sirf code mein lafz dhoondhte thay; mic, installer upgrade, WebView2, asal Chrome, phone push kabhi test nahi hue. Nateeja: mic permission denied, installer lock error do dafa, overlay race. Stonic har haftay asal users ke defects fix karta hai; hum "tests pass" ko saboot samajhte rahe.
2. **Fix user tak pahuncha hi nahi.** Installer lock ki wajah se v0.2.3/v0.2.4 ke fixes install hi nahi hue, aur hum "fix ho gaya" kehte rahe. Competitor signed installer + auto-update + "what's new" dikhata hai; hamara update check pehle sirf ek dafa 4 second par tha, fail khamosh.
3. **Free quota backend.** Gemini free tier khatam = voice 400, search fail, "thodi dair baad" jhooti tasalli. Stonic Cloud plan mein quota unka masla hai aur app usage dikhati hai; hamaray paas na usage meter, na exact wajah wala card.
4. **Ek logic ki kai copies.** Raw shell translation 4 jagah, dedupe 3 windows, formal guard ek raastay par — ek jagah fix, doosri jagah purana rawaiya. Call mein pc_command tool hi declare nahi tha, is liye "access nahi hai" kaha.
5. **Identity ki jagah andaza.** Duplicate text se, approval label substring se ("Sen"→Send), app title substring se, wish regex se. Competitor ek chat/one memory design se ye class hi khatam karta hai.
6. **Prompt-only enforcement.** Lehja, jhoota done, source/date — jahan code ka guard chahiye wahan model ko instruction thi; model mood par hai. Isi liye "Bhai/aap", invented folder name, stale task.
7. **Fail-open khamoshi.** Vision na mile to bhi done, installer rename fail khamosh, search fail par wajah nahi. Stonic har fail par exact wajah + agla step deta hai.
8. **Scope bohat bara, ek saath.** Redesign 9 stages, wishes, world, moods, push, remote design fetch — sab ek saath, jabke roz ka call/chat/search hi tootta tha. Stonic scope chhota rakhta hai: character + everyday tasks.
9. **Working tree vs release alag.** Audit ke waqt 82 files uncommitted, docs workflow asal se aagay. Jo test hua wohi release hua, is ka pakka rishta nahi tha.
10. **Verify loop kamzor.** "Open kar diya" baghair postcondition ke; hello.py ghalat jagah ban kar bhi done. Labs ka loop har step screenshot se verify karta hai.

Sach ye hai: hamara backend Stonic se buniyadi tor par kamzor nahi — wohi Gemini Live, wohi Python hands, wohi Playwright. Farq process ka hai: chhoti releases, asal user defects ka loop, exact error wajah, ek chat/memory, paid quota, aur scope ki pabandi.

## 8. Plan — phase-wise

### Phase A — Reliability pehle (backend/access match ki buniyad)
- v0.2.6 install + user live checklist (installer purani app khuli rakh kar, approval bypass, phone approval, duplicate, casual bina patti, pairing reload, gold rate source ke saath, call VS Code).
- Har fail exact wajah ke saath report; jo fail wohi agla fix, naya feature nahi.
- Windows asal test aadat: har release se pehle upgrade-over-running-app smoke CI mein, mic/call checklist dated result.
- Access/approval/paisa: koi naya nahi. Saboot: user PC live checklist pass.

### Phase B — Backend quota faisla
- Usage meter app mein (kitna bacha, kab reset), key limit par exact wajah card — Stonic wala tareeqa.
- Paid Gemini key ka chhota test: asal roz ka kharcha napo. User approval + paisa (chhota). Cloud plan banana abhi nahi.
- Saboot: quota khatam honay par app wajah bataye, khamosh na mare; voice/search rukna band ya wazeh.

### Phase C — Screen control mazboot (access match asal)
- Element-first loop barqarar, na mile to Gemini Computer Use (paid) ya mazboot vision; har step verify screenshot, loop cap, error model ko wapas.
- Multi-monitor pehchan, Urdu typing.
- Access/approval/paisa: paid API billing user approval se. Saboot: VS Code folder+file, Chrome YouTube, kisi nayi app mein click — teen asal task baghair jhoota done.

### Phase D — Roz nazar anay walay Stonic-match features
- Desktop attachment (paperclip/paste), floating bar (focus na churaye), push-to-talk global key, start with Windows, voice boost/mute asal, greeting.
- Free, sirf mehnat + mic/hotkey permission. Saboot: user roz istemal mein test kare.

### Phase E — Trust aur phailao
- Code signing certificate (paisa + identity) jab doosron ko dena ho; clean Windows 10/11 test.
- Camera/face (local-only, off switch pehle), WhatsApp/Wapzen test number + allowlist + approval.
- Saboot: Unknown publisher khatam, clean install video/report.

Har phase ke baad ruk kar user live test; agla phase tabhi jab pehla asal mein pass ho. Yehi woh tabdeeli hai jo Stonic ko theek chalati hai aur hamain bhi chalaye gi.
