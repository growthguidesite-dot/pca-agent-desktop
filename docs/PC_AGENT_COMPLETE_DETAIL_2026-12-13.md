# PC Agent — Mukammal Detail Document

**Tareekh:** 13 December 2026 (raat)
**Mauzooda version code mein:** v0.2.7
**Ye document kya hai:** hamaray PC Agent system ki saari detail ek jagah — agent kya hai, andar code mein kya hai, har feature ki asal halat kya hai, maslay kahan hain, aur agla plan kya hai.

**Stage ka matlab (har daway ke saath yehi lafz istemal hua hai):**
- **Live sabit** — asal istemal mein chal kar dikha hai.
- **Publish** — release/server par chala gaya hai, lekin user ke PC/phone par live test baqi hai. Publish ka matlab "theek ho gaya" nahi hai.
- **Local** — sirf code mein tayyar hai, push/deploy/release nahi hua.
- **Code mein hai, live baqi** — feature bana hua hai lekin asal Windows/phone par tasdeeq nahi hui.
- **Nahi hai / adhoora** — feature maujood nahi ya aadha hai, saaf likha hai.

**Sab se ahem sach pehle:** Agent bilkul bekar nahi hai, lekin jo cheezein roz chhooi jati hain — call, chat jawab, duplicate, installer, search, PC control — wohi sab se kamzor rahi hain. Mazboot hisay (login hifazat, pairing, approval, file hifazat, signed update) nazar nahi aatay. Tests pass honay ko kabhi "fixed" nahi mana jayega; asal saboot user ke apne PC par live test hai.

---

## 1. Agent kya hai

PC Agent ek secure Windows desktop dost-agent hai:

- Windows 10/11 PC par install hota hai, ek hi installer se, end user ko Python, Node.js, NPM ya Rust nahi chahiye. **Stage: publish, user ke Windows 11 par install ho kar chala hai; saaf (clean) Windows 10/11 machine par acceptance test abhi baqi hai, is liye project formally complete nahi hai.**
- Chat mein dost ki tarah baat karta hai aur PC par asal kaam bhi karta hai: app kholna, khuli app ke andar kaam, file/folder, code, screenshot, system maloomat, web search/research.
- Live voice call desktop app ke andar bhi hai aur mobile remote par bhi. Call alag agent nahi hai: wohi chat dost, wohi memory, wohi mood, wohi guftagu, call ki baat usi chat mein likhi jati hai. **Stage: code mein hai aur publish hai, lekin call ka PC-kaam wala hissa live test mein abhi bhi masla de raha hai (section 14 dekho).**
- Mobile remote sirf phone ke liye hai: chat, call, screen screenshot, approval, file bhejna.
- User ki machine: Dell Latitude 5300, 8th-gen Intel, integrated graphics, discrete GPU nahi. Is liye voice aur brain cloud par chaltay hain, laptop par bara local model nahi chalta.

### Character, lehja, roast

- Best-friend type character: normal insaan ki tarah baat bhi, kaam bhi. User ko "yaar / tum / tujhe" keh kar bulata hai, "aap / janab / Bhai / Sir" kabhi nahi. Ye usool prompt mein bhi hai aur formal-lehja guard code mein bhi (lowercase bhai/aapka/bataiye leak band kiya gaya). **Stage: publish; lehja phir bhi kabhi kabhi model ke mood par nikal jata raha hai, is liye guard lagaya gaya, live tasdeeq jaari hai.**
- Halki shararat aur halka dostana roast user ki apni marzi se hai: mirchi bohat kam, zyada tar halka maza. User gussa kare to pehle saath aur mood theek, phir halka roast. Kabhi zaleel/insult nahi, hassas topic par roast kabhi nahi, yaad ki baat invent kabhi nahi. Approval/hifazat ke waqt bilkul serious, roast band.
- Kami chhupana ya bheek mangna dono mana hai: agent apni kami khud pehchan kar dost ki tarah batata hai ("yaar mujhe ye kami mehsoos ho rahi hai"), research se doosray AI se compare bhi kar sakta hai, lekin access sirf user ki approval se barhta hai, agent khud ko access kabhi nahi deta.

### Mood (5)

Dono jagah (PC aur phone) ek hi mood, Worker par save, ek jagah badlo to doosri jagah bhi badal jata hai:

1. Normal Dost
2. Mazak Wala
3. Shararat Wala
4. Gussa Wala Dost (doston wala nakhra, zaleel kabhi nahi)
5. Serious Kaam Wala

**Stage: publish. Audit mein mood sync partial tha (casual jawab mood ignore karta tha, live call ke beech mood change apply nahi hota tha); ye hadd abhi bhi note hai.**

### Awaaz / voice

- User ne 19 previews mein se #3 custom cheeky/shararti dost voice chuni thi aur wohi lehja rakhnay ko kaha tha. **Sach ye hai ke woh custom voice sirf TTS mein chalti hai, Gemini Live call mein direct nahi chalti.** Live call mein sab se qareeb preset istemal hota hai aur lehja instruction se wohi dost style diya jata hai. Preset ko custom keh kar pesh karna mana hai.
- Desktop live-call voice options (6 Gemini Live presets): Puck, Achird, **Fenrir (default)**, Sadachbia, Zubenelgenubi, Umbriel.
- Persona/awaaz options (6, sirf awaaz ka farq, character ek hi dost): Daniel, Hannah (default), Troy, Austin, Diana, Autumn.
- Mobile call par awaaz ka volume 2.8 guna gain + limiter ke saath barhaya gaya tha. **Stage: deploy/publish, user ki tasdeeq adhoori.**
- **Desktop voice boost abhi nahi hai aur desktop mute button nakli (fake) hai — ye Phase 2 ka kaam hai, abhi theek nahi hua.**
- Mic sirf call section mein sunta hai; call se chat par jao to call khud khatam aur mic band. Chat khula ho to background mein sunna mana hai (ye asal ghalti thi, "thank you" jaisay stray message jatay thay).

---

## 2. Architecture — system andar se kaisa hai

Teen baray hisay hain:

### 2.1 Desktop app (Tauri + WebView2)

- Shell **Tauri v2 + Rust** hai, Windows par **WebView2** (Edge engine) mein web UI chalti hai. Electron jaan boojh kar nahi liya gaya.
- Frontend plain **HTML, CSS, vanilla JavaScript** hai, koi React/Vue framework nahi, koi build step nahi, fonts bundled hain.
- Main window 1440×900 (minimum 1100×700). Doosri chhupi window control overlay (indicator) hai.
- Rust shell har launch par random token banata hai, Python backend ko free port par uthata hai, aur UI ko `{port, token}` deta hai. Backend crash ho to UI ko OFFLINE ke saath asal wajah milti hai aur restart ki koshish hoti hai (zyada se zyada 3 dafa, v0.2.7 mein).
- Mic permission: Rust handler sirf main window ko, sirf apne origin par, sirf microphone allow karta hai; camera/location allow nahi. Windows ki privacy setting phir bhi asal darwaza hai.
- Auto-update Tauri updater se hai, minisign signature lazmi hai.

### 2.2 Local Python backend (sidecar)

- `backend/` mein Python backend hai jo **PyInstaller onefile** se `pc-agent-backend.exe` banta hai aur installer ke andar bundle hota hai. End user ko Python nahi chahiye.
- Ye sirf `127.0.0.1` par sunta hai, har call par per-launch secret token lazmi hai, Host/Origin check hai (DNS-rebinding guard), rate limits aur size caps hain.
- Asal haath (mouse/keyboard/screen/file) yahin hain: PyAutoGUI, pywinauto (UI elements parhna), pywin32, psutil, Playwright (installed Edge, alag profile).
- System readings asal hain (CPU/RAM/DISK/UPTIME); value na mile to "—" dikhta hai, nakli 0% nahi.

### 2.3 Cloudflare Worker (`pc-agent-office`)

- Ek hi bari JavaScript file (`worker/src/index.js`, takreeban 6,082 lines) mein sab hai: brain prompt, mobile remote page, live call token, search/research, memory/history, wishes, duniya, push notifications, remote design bundle.
- Worker URL: `https://pc-agent-office.pcagent-qudoos-4827.workers.dev`
- Do D1 databases: `pc-agent-system` (queue, sessions, settings, quota, conversation, push, UI bundles) aur `pc-agent-memory` (memory facts, skills, wishes, lessons). Ek Durable Object hub live WebSocket ke liye hai.
- Secrets sirf Worker secrets mein rehtay hain (naam: `OWNER_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, VAPID keys). Asal API key phone ya desktop UI tak kabhi nahi jati; call ke liye sirf short-lived ephemeral token milta hai.

### 2.4 Models

| Kaam | Model / raasta | Stage |
|---|---|---|
| Chat brain (plan banana) | Worker par Groq `llama-3.3-70b-versatile` (code mein var) | Publish, live jawab ki quality ka masla raha hai |
| Live call awaaz | Gemini Live, code mein models: `gemini-4-live`, `gemini-3.8-live`, `gemini-3.1-flash-live-preview` (Worker jo de wohi chalta hai) | Publish, PC-kaam tool live masla de raha hai |
| Screen vision | Gemini vision Worker ke zariye; purana model 404 deta tha, naya model chain lagaya gaya | Publish v0.2.7, asal screenshot par live tasdeeq baqi |
| Web search | Gemini Google Search grounding → Bing RSS → DuckDuckGo chain | Publish, server-side asal natija mila, app ke andar live tasdeeq baqi |
| Gehri research | Pages khol kar parhna, source links ke saath | Code mein hai, publish, live tasdeeq baqi |
| Bol kar likhna (STT) | Groq Whisper Worker ke zariye | Code mein hai |
| TTS fallback | Windows SAPI | Code mein hai, asal istemal mehdood |

Laptop par koi bara local voice/brain model nahi chalta; sab cloud/Worker ya Windows built-in hai.

---

## 3. Chat brain — baat se kaam tak ka safar

1. User desktop ya phone se message bhejta hai. Har message ki canonical pehchan (idempotency key) hoti hai; wohi message dobara submit ho to kaam dobara nahi chalta aur duplicate nahi banta. Duplicate rok ab text se nahi, pehchan se hai. **Stage: publish v0.2.6+, live tasdeeq checklist mein hai.**
2. Casual baat ("kia kr rhy ho", "tera mood kesa ha", khwahishon ka sawal, salaam) dost routing se seedha jawab pati hai, purana kaam invent nahi hota. Task wala lafz ho to kaam nahi rukta.
3. Raw shell command (`start chrome`, `code`, `systeminfo`) natural task mein badal jati hai ("Chrome kholo", "VS Code kholo"), raw shell execute nahi hoti.
4. Backend awareness bhejta hai: khuli apps/windows, VS Code ka current folder, adhoora checkpoint, pichlay kaam ka natija. Agent ko pata hona chahiye pehle kya khula tha aur kaam kahan ruka tha, har dafa naye siray se shuru nahi karna.
5. Worker brain plan banata hai (zyada se zyada 50 steps). Steps ek ek karke desktop par chaltay hain, pehle fail par ruk jata hai, har step ke baad checkpoint save hota hai.
6. Khatam par asal natija Worker ko report hota hai — plan wala dawa nahi. Fail ho to jawab asal natijay se banta hai: kya ho gaya, kya nahi hua, wajah Roman Urdu mein. Raw English error user ko nahi dikhaya jata.
7. "Ho gaya" sirf verify ke baad. Tasdeeq na ho to saaf kehta hai ke tasdeeq nahi ho saki, wajah ke saath.

**Brain ki purani kamzoriyan jo theek ki gayi:** andha plan, step ka natija brain ko wapas na milna, jawab kaam se pehle likhna, English-only prompt, memory khud save na hona, nakli abilities (`send/delete/pay/post` handler ke baghair). **Stage: code mein theek, publish; jawab ki quality aur lehja live mein abhi bhi kabhi kabhi girta hai.**

### Abilities (38 actions)

Brain sirf allowlist walay actions de sakta hai: app kholna/focus/khuli app istemal, click/type/hotkey/scroll, UI list parhna, screenshot, browser kholna/parhna, file banana/badlana/parhna, code likhna/project banana, tests chalana, screen vision, file dhoondhna, document parhna, shortcut save/list, PC health, adhoora kaam resume, web search/research, history parhna.

`send / delete / pay / post` jaan boojh kar allowlist mein **nahi** hain: agent draft bana sakta hai, bhejna/payment owner khud karega.

---

## 4. PC control pipeline

Usool: **pehle UI elements, phir zaroorat par screenshot vision, musalsal screen sharing kabhi nahi.**

1. GUI kaam ho tab hi control overlay aur Esc watch on hota hai. Chat, research, app kholna, screenshot par control patti kabhi nahi aani chahiye.
2. Har step strict allowlist se guzarta hai; allowlist se bahar action desktop par hi reject, Worker jo bhi kahe.
3. Khuli app (Chrome, VS Code) usi window mein control hoti hai, doosri copy nahi khulti. App khuli na ho to saaf fail. Har input se pehle foreground verify hota hai taake ghalat window mein type na ho.
4. Label matching exact ya word-boundary hai: "Sen" maangne par "Send" nahi dabega.
5. Har GUI step ke baad screen dobara parhi jati hai aur replan ko asal screen milti hai.
6. Step fail ho to pehle UI dobara parh kar ek retry, phir vision se jagah dhoondh kar click.
7. Verify loop: GUI kaam ke baad screenshot vision se tasdeeq, adhoora ho to naya plan, zyada se zyada 3 chakkar, ek job mein zyada se zyada 16 tasveerein. Vision na chale to "ho gaya" nahi kehta.
8. Stop teen tareeqon se: Stop button, Esc, overlay ka "Control mujhe do". Approval ke dauran stop aa jaye to approved step bhi nahi chalta.

**Stage: publish v0.2.7 (verify loop aur vision model chain is mein hai). Asal Windows par click ki jagah, vision coordinates, multi-monitor/DPI live sabit nahi. Urdu script typing GUI mein abhi nahi hai. Paid Gemini Computer Use nahi lagaya gaya, woh alag faisla hai.**

### Control overlay (patti)

- Sirf asal mouse/keyboard step par aati hai, poori screen par sab se upar, user ke aam clicks neeche wali app tak nahi jatay.
- Sirf asal input ke chhotay lamhay mein click-through hoti hai taake target app ko focus mile. **Imaandaar hadd:** us chhotay waqfay mein user ka click ya typing guzar sakti hai.
- Watchdog hai: patti atak jaye to khud hat jati hai. Screenshot ke liye chhupti hai aur sirf tab wapas aati hai jab pehle nazar aa rahi thi aur job abhi chal raha ho.
- **Stage: publish; patti ka atakna aur casual baat par ana v0.2.6/v0.2.7 mein theek kiya gaya, live tasdeeq checklist mein hai.**

### Vision

- Screenshot memory mein rehta hai, disk par save nahi hota, history mein nahi jata.
- Password/OTP/card wali screen vision ko bheji hi nahi jati.
- Modes: jagah dhoondhna (locate), tasdeeq (verify), screen bayan (describe).

---

## 5. Approval aur hifazat

Asal approval gate desktop par hai, Worker ke flag par bharosa nahi kiya jata.

**Hamesha approval:** send, delete, pay, post, file delete, code chalana, tests chalana.
**GUI hassas label:** Send/Submit/Pay/Delete/Post/Login/Transfer jaisa button dabana ho to approval, coordinate click par bhi element pehchan kar gate lagta hai.
**Terminal gate:** samne cmd/PowerShell/terminal ho to type, Enter, paste, right-click sab approval maangte hain aur sawal mein asal command dikhti hai. Text ke andar newline ho to bhi approval. Messaging app mein Enter bhi gated hai.
**Executable file:** `.bat/.ps1/.exe` jaisi file banana approval maangta hai, project ke andar bhi. Aam file/code (`.py` samet) baghair prompt banti hai aur likhne ke baad parh kar verify hoti hai.
**Phone approval:** asal sensitive step phone par dikhta hai, secret chhupa kar. Tafseel na ho to Approve band, sirf Reject. Andha approve khatam. Har approval round ki apni pehchan hai, purani approval naye round par nahi chalti.
**Bola hua "yes" approve nahi karta:** sirf screen par button ya phone ka Yes/No.
**File hifazat:** Windows/Program Files, `.ssh/.aws/.gnupg`, credential stores, `.env`/key files, browser profiles parhna/likhna blocked hai. Relative path home se resolve hota hai, install folder/System32 se nahi.
**Secret filter:** asal API key shaklein, JWT, card number, lamba high-entropy token history/memory/diary mein save nahi hota. Aam Roman Urdu aur file naam mehfooz hain.
**Bridge token:** child processes ko inherit nahi hota. Owner token encrypted store mein hai, UI ko kabhi wapas nahi jata.

**Stage: Phase 0 hifazat publish v0.2.6+ aur Worker deploy live verify (bina login 401). Asal Windows/phone par approval ka live test checklist mein baqi hai. VS Code ke integrated terminal mein type gated nahi hai (process ek hi hai), Enter gate phir bhi hai — ye maloom hadd hai.**

### Pairing (phone jorna)

- 12 characters ka code, database mein sirf hash, 24 ghantay TTL, code URL fragment mein (server ko nahi jata), ghalat koshishon par rate limit.
- Pairing code page reload par zinda rehta hai. Revoke se saare purane sessions band ho jatay hain, naya code lazmi.
- **Stage: publish, live tasdeeq checklist mein hai.**

---

## 6. Call pipeline — desktop aur mobile

### Desktop call

1. Call button chat ke andar hi call kholta hai, alag panel/agent nahi.
2. Local backend Worker se single-use ephemeral Gemini Live token lata hai; asal key desktop tak nahi aati. Saath mood instruction aur context (core memories + skills) milta hai.
3. Mic permission error par Roman Urdu rehnumai milti hai (Windows Privacy → Microphone ke steps), token masla us se alag dikhta hai.
4. Connection seedha Google Gemini Live WebSocket se hai, jawab sirf audio, transcription on, ek hi tool: `pc_command`.
5. PC kaam ho to model `pc_command` tool call karta hai, wohi chat wala job nizam chalta hai, approval aaye to chat mein button, natija tool se model ko wapas, phir model dost lehje mein bol kar batata hai. Raw shell call se bhi natural task mein badal jati hai.
6. Call ki baat-cheet chat log mein live likhti hai aur history mein save hoti hai, duplicate pehchan se rukta hai.

### Mobile call

- Wohi Gemini Live raasta phone par, `pc_command` tool se PC kaam, approval phone ki screen par asal step ke saath.
- Purani STT/TTS pipeline fallback ke tor par hai.
- Chat mode mein mic background mein nahi sunta; call se chat par jane se call khatam.
- Awaaz gain 2.8 guna limiter ke saath.

**Stage: dono publish hain, lekin user ka live tajurba ye hai ke agent abhi bhi kabhi kabhi "mere paas access nahi hai" keh deta hai. Ye is waqt ka sab se bara khula masla hai — section 14 dekho. Call ko "theek" nahi kaha ja sakta jab tak live test mein VS Code/YouTube/system maloomat wala kaam asal mein na ho jaye.**

---

## 7. Memory, history, seekhna

- **History asal mein database mein hai** (Worker conversation table), desktop file sirf offline cache + outbox hai. Agent apni history parh kar ghaltiyon se seekh sakta hai. PC aur phone ki baatein ek hi list mein PC/Phone label ke saath dikhti hain.
- **Memory khud bakhud save hoti hai, poochay baghair:** mood, shakhsiyat, pasand/napasand, aadat, routine, kis kaam mein waqt lagta hai, ahem log/project, chhoti mufeed maloomat. Nayi baat purani ko replace karti hai.
- **Secrets kabhi save nahi:** password, token, OTP, PIN, card number — filter code mein hai (section 5).
- Skills bhi database mein hain, sirf mutaliqa skill brain ko milti hai.
- History clear local + database dono se hoti hai; offline ho to pending nishan reh jata hai taake purani copy wapas na aaye. Memory clear se alag hai.
- **Stage: publish. Audit mein kuch hisay partial thay (clear ke baad purani baat context mein ana, recall crowding); ye haddain note hain, live tasdeeq jaari hai.**

## 8. Khwahishen (wishes) aur apni duniya

### Khwahishen

- Agent apni kamiyan aur khwahishen khud pehchanta hai: roz stuck kaam aur doosray AI se gap check, ek waqt mein ek khwahish dost lehje mein, list PC aur phone dono par.
- Mana ki gayi (declined) khwahish kisi raaste se wapas zinda nahi hoti, baar baar tang nahi karta.
- Access sirf user ki approval se barhta hai.
- **Stage: publish; pehle chaar khwahishen ek saath spam hui theen aur purani khwahish wapas zinda ho jati thi, ye theek kiya gaya, live tasdeeq baqi hai.**

### Meri Duniya (apni duniya)

- Visual orbital duniya hai, menu ya diary nahi: Knowledge, Sabak, Khwahishen, Goals, Skills, Diary modules, beech mein core, asal counts aur haalat.
- Background research: PC/app on ho to waqt ki hadd ke andar khud research karta hai, knowledge barhata hai, competitors par nazar rakhta hai. Owner ka kaam chal raha ho, CPU zyada ho ya battery kam ho to research ruk jati hai.
- **Stage: publish; visual layout par user ki aakhri raaye aur live tasdeeq baqi hai. Count maloom na ho to 0 dikhane wala jhoot audit mein note tha.**

## 9. Search aur research

- Search chain: Gemini Google Search grounding → Bing RSS → DuckDuckGo. Teeno fail hon to imandaar wajah, jhooti tasalli nahi.
- Gehri research pages khol kar asal text parhti hai aur source links ke saath jawab deti hai, sirf snippets nahi.
- Gold rate jaisay sawal par tareekh aur source lazmi hai; Sunday ko aakhri market din ka rate, jhoota "aaj" dawa nahi.
- **Stage: publish aur server-side asal natija mila hai (gold khabar source ke saath). App ke andar poochhne par jawab kaisa aata hai, ye live test mein sabit hoga. Call par search abhi deterministic nahi hai.**

## 10. Mobile remote

Ek hi page, do mode: **Chat** aur **Call**, dark minimal design, voice-first central orb.

- Chat: typing, file/image bhejna (2 MB hadd, image phone par compress), bol kar likhna, screen button se screenshot chat mein, approval chat mein, history sync.
- Call: section 6 dekho.
- Settings: mood, notification on/off, awaaz, volume, Meri Duniya, khwahishen, history saaf karna.
- Push notifications: kaam done/fail, approval chahiye, nayi khwahish — notification mein sirf chhota fixed Roman Urdu paigham, private maloomat kabhi nahi, dono jagah off switch. Android par permission lazmi, iPhone par pehle home-screen install lazmi.
- **Stage: publish/deploy. Asal phone par push aur poora round-trip live tasdeeq baqi hai. Smooth live screen (24–30 fps video jaisi) abhi nahi hai, screenshot-on-demand hai; asal smooth ke liye WebRTC alag phase hai, user ne pending rakha hai.**

## 11. Desktop UI

- Labeled sidebar: Home, Chat, Insights, Settings, About. Premium futuristic dark design, asal system values, koi nakli data nahi.
- Home: talking orb (asal states), Meri Duniya orbital modules, system monitor (CPU/RAM/DISK/UPTIME asal), right chat panel PC/Phone label aur timestamp ke saath.
- Adaptive performance: Auto/High/Balanced/Low, kamzor Windows 10 machine par bhi chale, reduced-motion ka ehtaram, window chhupi ho to animation aur polling rukti hai.
- Settings: general, appearance, voice, remote pairing, memory, skills, danger zone.
- **Maloom nakli cheezein jo abhi theek nahi huin: desktop mute button nakli hai, desktop voice boost nahi hai, kuch Settings switches nakli hain. Desktop attachment (file bhejna) abhi nahi hai, is liye nakli attach button bhi nahi lagaya gaya.**

---

## 12. Installer, update, release pipeline

- Installer **NSIS**, per-user install, WebView2 na ho to download bootstrapper. Takreeban 77.6 MB.
- Code repo private hai: `growthguidesite-dot/pca-agent-desktop`. Releases repo public hai: `growthguidesite-dot/pca-agent-releases`, wahan sirf installer + signature + `latest.json` jatay hain.
- Auto-update: app khultay hi check, chhota notice, ek click download/install/restart. Minisign signature match na ho to install nahi hota. Update signature aur Windows code-signing alag cheezein hain: **code-signing certificate abhi nahi hai, is liye "Unknown publisher" warning aati hai.**
- Installer purani app/backend ko khud band karke file badalta hai, lock ho to rename wala tareeqa, uninstall par reh gayi files saaf, user data ko haath nahi. **Stage: publish v0.2.7; purani app khuli rakh kar install aur asal uninstall user ke live test mein sabit hoga. Pehle v0.2.3/v0.2.4 installer lock ki wajah se install hi nahi hue thay aur fixes user tak pahunche hi nahi thay — ye sab se bari process ghalti thi.**
- Build GitHub Actions Windows runner par hota hai: tests, PyInstaller sidecar, Tauri installer, silent install/launch/uninstall smoke, phir release publish.

### Remote design fetch (design Worker se ana)

- Maqsad: UI design badalnay par bara Windows build na chalana pare, app signed design bundle Worker se le le.
- Loader, signature/hash verify, cache, offline fallback bundled design, kill switch — code mein hai. Control overlay kabhi remote nahi hota.
- **Adhoora sach: design bundle publish wala secret abhi tak nahi laga, signed bundle publish nahi hua, manifest 404 hai, app andar walay (built-in) design par chal rahi hai. Ye feature live nahi hai.** Secret ki value agent ke paas nahi hai, woh sirf user ke PC aur Worker mein hai, nikali ya invent nahi ki ja sakti.

## 13. Versions v0.2.2 – v0.2.7 mein kya aya

- **v0.2.2:** Desktop redesign (9 stages), moods, sync, history database, wishes, duniya, desktop call, auto-update fixes ka bara bundle. Publish hua, lekin user ke roz ke maslay (duplicate, formal lehja, gold search, call access) is ke baad bhi rahe.
- **v0.2.3:** Remote design bootstrap, duplicate/control fixes, search chain. **Install lock error se user ke PC par install hi nahi hua.**
- **v0.2.4:** Installer lock fix ki pehli koshish, call-in-chat, shell-command translation. **Phir bhi lock error aya, fix asal mein kaam nahi kiya. Baad mein install hua to Call par "permission denied" aya.**
- **v0.2.5:** Mic permission handler fix, installer lock fix v2. Publish hua, user ka install/call test adhoora raha.
- **v0.2.6:** Phase 0+1 — approval bypass band, phone approval mein asal step, secret filter, control patti atakna, Chrome navigate race, file jagah, pehchan se duplicate, pairing reload, declined khwahish wapas na ana. Push + Worker deploy + publish hua. **User ne live report kiya: uninstall nahi ho raha aur OFFLINE dikh raha hai.**
- **v0.2.7:** Uninstall fix, offline ki asal wajah (design origin 403, backend dobara dhoondhna, crash par restart), screen control verify loop + naya vision model chain, jhoota "Rok diya" fix. Publish Latest, build aur silent smoke pass. **User ke PC par install aur 11-point live test baqi hai; "fixed" abhi nahi kaha ja sakta.**

Installer v0.2.7: https://github.com/growthguidesite-dot/pca-agent-releases/releases/download/v0.2.7/PC.Agent_0.2.7_x64-setup.exe

## 14. Maloom maslay — khulay aur sach

1. **"Mere paas access nahi hai" wala masla abhi khula hai.** User ne 13 December raat live report kiya ke agent abhi bhi yehi kehta hai. Call mein `pc_command` tool code mein declare hai aur instruction sakht hai ke mana kabhi na karo, lekin model phir bhi kabhi tool call nahi karta ya fail ko "access nahi" bana deta hai. Is ki gehri code jaanch alag se chal rahi hai; jab tak live test mein call par VS Code/YouTube/system wala kaam asal mein na ho, call ko theek nahi mana jayega.
2. **Remote design fetch adhoora hai** (section 12): publish secret nahi laga, app built-in design par hai.
3. **Desktop voice boost nahi, mute button nakli, kuch Settings switches nakli** — Phase 2 ka kaam.
4. **Clean Windows 10/11 acceptance test kabhi nahi hua.** User ne filhaal apni Windows 11 machine kaafi mani hai aur ye test doosron ko dene tak defer hai, lekin is ke baghair project complete nahi kaha jayega.
5. **Code signing nahi hai:** Unknown publisher warning aati hai.
6. **Desktop attachment nahi hai** (mobile upload hai).
7. **Smooth live screen nahi hai:** screenshot-on-demand hai, 24–30 fps ke liye WebRTC alag phase hai.
8. **Wapzen/WhatsApp nahi hai:** design tayyar hai (WhatsApp → Wapzen voice agent → Worker queue → PC Agent, sirf user ka allowlisted number PC command de sakay, hassas kaam par approval, pehle test number), implementation nahi hui. Wapzen official Meta product nahi hai, linked-device risk hai.
9. **Camera/face, floating bar, push-to-talk global key, start-with-Windows tasdeeq** — nahi hain ya confirm nahi.
10. **Urdu script typing, multi-monitor/DPI vision** — nahi hai.
11. **Khamoshi wali jaghain baqi hain:** kuch desktop/mobile load fail par wajah nahi dikhti, kuch generic English toasts hain. Usool tay hai: fail ho to exact wajah + kya karna hai, khamoshi nahi.
12. **Per-device sessions/audit log nahi hai** — dost ko dene se pehle zaroori hoga.

### System baar baar kyun girta raha — asal wajahen

1. Asal Windows par test nahi hua: tests green thay lekin mic, installer upgrade, Chrome, phone asal mein test nahi hue thay.
2. Fix user tak pahuncha hi nahi: installer lock se do versions install nahi hue aur "ho gaya" kaha jata raha.
3. Ek logic ki kai copies: wohi kaam kai jagah, ek jagah theek doosri jagah purana.
4. Pehchan ki jagah andaza: duplicate text se, "Sen" se Send, app title ke tukray se window.
5. Prompt-only pabandi: lehja aur "done" model ke mood par chhoda gaya, code guard nahi tha.
6. Fail-open khamoshi: cheez na chale to wajah chhupa kar "ho gaya" ya khamoshi.
7. Scope bohat bara ek saath: redesign, wishes, duniya, moods, push, design fetch — jabke roz ka call/chat/search tootta tha.
8. Verify loop kamzor: screen dobara parhi hi nahi jati thi, vision model purana 404 deta tha.

**Quota is list mein nahi hai — neeche section 16 dekho.**

## 15. Stonic se backend farq (saboot ke saath, mukhtasar)

Hadd pehle: Stonic ki maloomat unke official pages/release notes se hai, unki app haath se test nahi ki gayi.

- Stonic latest v3.1.28, Windows 10/11, signed installer 368 MB, Lifetime $79 ek dafa (3 PC) ya Cloud $19–49/month ya apni API keys. Mobile app Cloud plan maangti hai.
- Un ke paas: ek hi chat/memory PC, phone aur dono awaazon mein, voice dost character, 78 languages aur Roman Urdu mix ka daawa, app kholna/music/YouTube/file kaam/commands/screen use, risky kaam par bol kar approval, Stop hamesha title bar mein aur Esc se stop, desktop attachment, floating bar, push-to-talk, multi-monitor, camera/face memory (Face Lock woh khud preview kehte hain), roz 3 cheezein wali proactive duniya, phone remote call.
- Woh khud kehte hain: long/bulk jobs ke liye nahi, roz ke chhotay kaam. Solo developer hai Pakistan se.
- Un ka system theek kyun chalta hai: chhoti weekly releases jo asal user defects theek karti hain, har error par exact wajah aur kya karna hai, ek chat ek memory design se duplicate/sync masla hi nahi banta, paid Cloud quota un ki zimmedari, scope chhota, daawa kam nibhana zyada.
- **Asal farq process ka hai, buniyad ka nahi:** hamara backend bhi wohi Gemini Live, wohi Python hands, wohi Playwright hai. Hum installer size (77.6 MB) aur qeemat (free, apni key) mein aagay hain; reliability, signed installer aur cloud quota mein peeche hain.
- Baray labs ka screen loop screenshot → action → naya screenshot verify hai. Gemini Computer Use paid hai, free tier nahi; ye hamari screen reliability ka seedha upgrade ban sakta hai lekin paisa lagega aur user ki approval chahiye hogi.

## 16. Credits / quota ki asal halat

**Quota masla nahi hai.** User ne saaf bataya hai: roz **1000 credits** milte hain, roz sirf **50–100** use hotay hain, baqi expire ho jatay hain. User ki hidayat hai: **kaam barhao, credits use honay do, kam paren to aur le lenge.** Credits bachanay wali soch ghalat hai aur dobara nahi dohrayi jayegi.

Is ka matlab amal mein: verify loops, research, screen checks bharpoor chalenge. Vision hadd ek job mein 4 se 16 aur rozana 200 se 600 is liye barhayi gayi. Brain ki rozana hadd code mein 1000 hai aur quota app mein dikhta hai.

## 17. File map — konsi file kya karti hai

| File | Kaam |
|---|---|
| `src/index.html` (~2,087 lines) | Desktop UI: sidebar, orb, Meri Duniya, chat, Settings, Insights, About |
| `src/bridge.js` | UI se backend ki saari calls, job poll, approval card, sync, pairing, wishes/world render |
| `src/live-call.js` | Desktop live call: token, mic, Gemini Live WebSocket, `pc_command` tool, transcript |
| `src/perf.js` | Adaptive performance Auto/High/Balanced/Low |
| `src/indicator.html` | Control overlay patti (kabhi remote nahi hoti) |
| `src-tauri/src/lib.rs` | Rust shell: backend uthana, token, mic permission, updater, remote design loader, overlay window |
| `src-tauri/windows/hooks.nsh` | Installer/uninstaller hooks: purani app band karna, reh gayi files saaf |
| `backend/bridge.py` (~2,137 lines) | Local HTTP bridge, jobs, approval callback, phone queue, awareness, verify/replan loop |
| `backend/pc_agent.py` | Step chalana, approval gate, allowlist, search |
| `backend/hands.py` | Asal haath: mouse/keyboard, UI elements, screenshot, app control, file hifazat |
| `backend/vision.py` | Screenshot vision: locate/verify/describe, hassas screen rok |
| `backend/features.py` | History cache/outbox, checkpoint, shortcuts, secret pehchan |
| `backend/control_overlay.py` | Overlay focus/click-through/watchdog/Esc |
| `backend/settings_store.py` | Settings aur owner token encrypted store |
| `backend/voice.py` | STT/TTS fallback |
| `worker/src/index.js` (~6,082 lines) | Poora cloud hissa: brain, mobile remote, call token, search/research, memory/history, wishes, duniya, push, design bundle |
| `worker/wrangler.toml` | Worker bindings template (asal IDs deploy par bharti hain) |
| `scripts/build_sidecar.py` | PyInstaller sidecar banana |
| `scripts/ui_bundle.py` | Signed design bundle banana/publish karna |
| `scripts/decode_assets.py` | Fonts/icons restore + hash verify |
| `tests/` (23 files) | Backend tests |
| `worker/test/worker.test.mjs` | Worker tests |
| `docs/` | Audit, research, checklist aur ye document |

## 18. Tests ki halat

- Backend **254/254** pass, Worker **68/68** pass (is document ke waqt chalakar verify).
- **Imaandaar hadd:** bohat se tests code ke lafz dhoondhte thay, asal behavior nahi. Windows, mic, installer upgrade, asal Chrome, asal phone, asal search app ke andar — ye tests se sabit nahi hotay. Isi liye har live defect "tests pass, phir bhi fail" deta raha.
- Usool ab ye hai: naya test asal behavior par ho, aur "fixed" sirf user ke live test ke baad.

## 19. Agla plan — phases

Har phase ke baad ruk kar user ka live test hoga; agla phase tabhi jab pehla asal mein pass ho. Naya feature tab tak nahi jab tak roz ka kaam theek na ho.

- **Phase A — Reliability:** v0.2.7 ki 11-point live checklist user ke PC par (install purani app khuli rakh kar, ONLINE ya asal wajah, uninstall/reinstall, Call mic, cmd aur phone approval mein asal command/step, duplicate nahi, chhoti baat par control patti nahi, pairing reload, gold rate source ke saath, call par screen kaam ki asal wajah jhoota "ho gaya" nahi). Jo fail, wohi agla fix.
- **"Access nahi" wala masla** is ke saath sab se pehle: call tool asal mein chale, fail ho to exact wajah dost lehje mein, "access nahi" kabhi na kahe jab tool maujood ho.
- **Phase 2 — Call/search sach:** desktop voice boost aur asal mute, nakli Settings switches wire ya hatao, greeting, call search deterministic, search tareekh/source hamesha.
- **Phase C — Screen control mazboot:** element-first loop barqarar, har step verify, credits bharpoor; paid Gemini Computer Use sirf user ki approval aur chhotay kharcha test ke baad. Saboot: teen asal task baghair jhoota done.
- **Phase D — Roz nazar anay walay features:** desktop attachment, floating bar, push-to-talk, start with Windows.
- **Phase E — Trust aur phailao:** code signing aur clean Windows 10/11 test jab doosron ko dena ho; camera aur Wapzen sab se aakhir, privacy aur test number ke saath.
- **Remote design fetch** ya to mukammal karo (secret lagao, signed bundle publish, bridge tasdeeq, live test) ya saaf defer karo; aadha live nahi chhodna.

## 20. Aakhri sach

Agent ki buniyad kamzor nahi hai: hifazat, pairing, approval, file guards, signed update, memory/history database, dost character aur PC control ka dhacha asal hai. Kamzori process ki rahi hai: asal Windows test nahi, fix user tak nahi pahuncha, khamoshi aur jhoota "ho gaya". Ab usool tay hai: chhoti release, exact wajah, credits verify par bharpoor, aur "fixed" sirf user ke live test ke baad.
