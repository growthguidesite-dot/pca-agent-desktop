# PC Agent — Dimagh Redesign (Audit + Design, 2026-12-12)

User ki hidayat: abilities, memory, character, sochne ka andaaz, kaam
karne ka andaaz, baat karne ka andaaz — har cheez badalni hai. Ye
document audit aur design hai, implementation nahi. Push/deploy nahi hua.

Usool: apni creativity kam, wohi tareeqa jo research aur baray agents
(ChatGPT, Claude Code waghera) mein asal mein kaam karta hai:
**samjho → plan → amal → verify → report**, aur memory par user ka
poora control (dekhna, theek karna, mitana).

---

## 1. Audit — abhi dimagh kaisa hai

### Brain kahan hai
- **Worker** (`worker/src/index.js`): asal dimagh yahin hai.
  `SYSTEM_PROMPT` + 6 personas + Groq model
  (`env.GROQ_MODEL`, default `llama-3.3-70b-versatile`, temperature 0.2).
  Brain ek hi martaba poora plan JSON mein deta hai:
  `{"steps":[...], "reply":"..."}`.
- **Desktop backend** (`backend/pc_agent.py`, `bridge.py`): dimagh nahi,
  sirf haath hai. Plan ke steps ek ek karke chalata hai, strict
  allowlist (32 actions) aur approval desktop par enforce hoti hai
  (send/delete/pay/post, delete_file, run_code, run_tests, executable
  file likhna). Stop har step se pehle check hota hai. Ye hissa mazboot
  hai, isay nahi cherna.
- Web search: Brain pehle `search_web` step mangta hai, Worker
  DuckDuckGo se asal results la kar dobara poochta hai. Ye acha hai.

### Sab se bari kamzori: plan andha hai, verify nahi hota
- Plan screen dekhe baghair banta hai. Prompt kehta hai "pehla step UI
  list parho", lekin baaki saaray steps usi andhay plan mein pehle se
  likhay hotay hain. Har step ke baad nayi screen state desktop ko
  milti hai (`result["screen"]`) lekin woh Brain ko **kabhi wapas nahi
  jati**. Matlab agent dekh kar faisla nahi karta, pehle se likhi
  script chalata hai.
- Ghalti par: pehle failure par ruk jata hai, dobara sochta (replan)
  nahi, doosra tareeqa nahi aazmata.
- `reply` kaam shuru honay se **pehle** likhi jati hai. Kaam fail ho
  jaye to wohi purani reply ke aakhir mein "One step could not finish"
  jud jata hai. "Ho gaya" ka saboot nahi hota, sirf dawa hota hai.
- Prompt mein ajeeb bojh hai: SELF-REPORT aur WISHES rules (har kami
  par lambi "Sir, mujhe is cheez ki kami lag rahi hai..." wali taqreer,
  aur "tum kya chahte ho" par kam az kam 5 khwahishen). Ye har jawab
  ko lamba aur ghair-fitri banata hai.
- Aakhri line: **"Work in English only."** User Roman Urdu mein baat
  karta hai, agent English mein jawab deta hai. Yehi baat-cheet ki sab
  se bari kharabi hai.

### Memory abhi
- `MEMORY_DB` (D1) mein do table: `facts` (kind/key/value) aur
  `episodes` (command, summary, outcome).
- Facts sirf **haath se** bante hain (desktop Settings se key/value
  likhna) ya skills ke tor par. Agent khud user ki pasand/aadat kabhi
  note nahi karta.
- Recall: command ke alfaaz se `LIKE %word%` keyword search, zyada se
  zyada 5 facts. Roman Urdu alfaaz English key se match nahi karte, to
  aksar kuch yaad nahi aata. Skills saari (50 tak) har command mein
  bhej di jati hain, chahe mutaliqa hon ya na hon.
- Conversation memory: aakhri 10 episodes ke command + purani reply.
  Outcome (kaam hua ya fail) shamil nahi, to agent ko ye bhi yaad
  nahi ke pichla kaam asal mein hua tha ya nahi. Ye memory saaray
  devices/sessions ke liye ek hi hai.
- Koi source, tareekh ki wazahat, confidence, expiry ya conflict
  handling nahi: same key dobara save ho to purani value chup chaap
  badal jati hai. Secret bhi fact mein save ho sakta hai, koi rok nahi.
- Desktop par: checkpoint.json (aadha kaam, 24 ghantay), shortcuts.json,
  settings. Asal memory PC par nahi, sirf D1 mein hai.
- Achi baat: desktop UI mein memory dekhna, add/edit aur delete pehle
  se hai. Phone par memory dekhne ka koi tareeqa nahi.

### Character abhi
- 6 personas: Calm Jarvis (default), Friendly dost, Strict manager,
  Funny, Serious, Teacher. Har ek sirf **awaaz + raftaar + lehja**
  badalta hai. Prompt khud kehta hai "Character changes tone only".
  Soch, kaam ka tareeqa, yaad — sab ek jaisa rehta hai.
- Default Jarvis "Sir" kehta hai, English mein, formal. User ke
  Roman Urdu, seedhay andaaz se match nahi karta.

### Abilities abhi (32 actions)
Mazboot: open_app, click/type/hotkey/scroll, file create/edit/read/
delete (guarded paths), find_file, read_document (txt/docx/xlsx/pdf),
browser_task (Playwright, read/click/fill), code_project, run_tests,
run_code, pc_health, screenshot, shortcuts, search_web.
Kamzor/namukammal:
- `screen_understand` asal vision nahi: UI list ke naam filter karta
  hai, tasveer dekh kar samajhna nahi hai.
- `browse_read` aur `browse_open` ek hi kaam karte hain.
- `send/delete/pay/post` allowlist mein hain lekin desktop par in ka
  koi asal handler nahi — plan mein aa jayein to "unknown action" par
  fail honge. Jhooti ability hai.
- Clipboard sirf paste hai, parhna nahi. Volume, lock/sleep, window
  band/minimize, notification parhna, calendar/email, WhatsApp —
  kuch nahi.
- Ek waqt mein ek hi command, queue hai lekin schedule/routine waqt
  par chalana nahi.

### Baat karne ka andaaz abhi
- English only, reply pehle se likhi hui, aksar lambi (wishes rule).
- Voice aur chat mein ek hi reply jati hai: voice par bhi utni hi
  lambi jitni chat par. Voice ke liye chhota jawab alag nahi banta.

---

## 2. Naya design

### 2.1 Default character (ek, mazboot)
Naam tajweez: **"PC Agent"** hi rahe, koi filmi naam nahi. Rawaiya:
- Mukhtasar, saaf, kaam par focus. Pehle natija, phir tafseel agar
  zaroori ho.
- Jhoot kabhi nahi: jo verify nahi hua woh "ho gaya" nahi kehta.
  Na ho sakay to saaf wajah aur agla qadam.
- Khatarnak/na-wapas honay wala kaam (delete, send, pay, post, code
  chalana) pehle poochta hai — maujooda approval waisa hi rahega.
- Roman Urdu default, user English bole to English. "Sir" wala formal
  lehja khatam, aap/tum user ki pasand par (sawal neeche hai).
- Personas khatam ya sirf awaaz ki pasand reh jayein: lehja ek hi
  mazboot rakho, awaaz 2-3 mein se chun lo. 6 nakli shakhsiyatein
  user ko confuse karti hain, kaam nahi badaltin.

### 2.2 Sochne/kaam karne ka naya tareeqa (sab se bari tabdeeli)
Ek-shot andha plan khatam. Naya loop, jo baray agents ka sabit-shuda
tareeqa hai (gather → act → verify → repeat):
1. **Samjho:** command + relevant memory + (screen task ho to) asal
   UI list pehle parho.
2. **Plan:** chhota plan banao, user ko ek line mein batao kya karne
   ja raha hoon (lambay kaam par).
3. **Amal:** ek step chalao.
4. **Verify:** step ka asal natija dekho — nayi screen state, file
   maujood hai ya nahi, test pass/fail. Natija Brain ko wapas jaye.
5. **Dobara socho:** ghalti ho to wajah dekh kar doosra tareeqa
   aazmao, zyada se zyada 2-3 koshish, phir ruk kar saaf report do.
   Andha dhund aage nahi barhna.
6. **Report:** aakhir mein saboot ke saath: kya hua, kya nahi hua,
   file/screen/test ka hawala. Reply kaam ke **baad** likhi jaye,
   pehle nahi.
- Haddain: zyada se zyada steps (masalan 25) aur waqt ki hadd, Stop
  har lamha kaam kare, approval beech mein aaye to wahi ruk kar poochay.
- Chhotay seedhay kaam (app kholo, volume) par loop ka bojh na pare:
  ek step, verify, jawab. Loop sirf wahan jahan zaroorat ho.

### 2.3 Memory ka naya design
Teen hisay, ChatGPT memory jaisay control ke saath:
- **Pasand aur haqaiq (facts):** naam, zubaan, pasandeeda apps/folder,
  kaam ke projects, aham log, aadatain. Agent khud note kare jab user
  wazeh kahe ("yaad rakho...") ya baar baar ek hi pasand nazar aaye —
  lekin save karne par ek line mein bata de ke yaad kar liya.
- **Kaam ki tareekh (episodes):** har kaam ka command, natija
  (done/failed/stopped), aur saboot. Aakhri 10 nahi, mutaliqa purana
  kaam dhoond kar laye.
- **Skills/routines:** maujooda skills waisi hi, lekin sirf mutaliqa
  skill bheji jaye, saari 50 nahi.
Qawaid:
- **Secrets kabhi memory mein nahi:** password, token, OTP, card —
  save karne se inkaar, aur puranay facts mein nazar aaye to warning.
- Har memory ke saath source aur tareekh: "aap ne 12 Dec ko kaha tha".
- Ghalat/purani maloomat: nayi baat purani se takraye to purani ko
  replaced nishan lagaye, chup chaap na badlay. User "ye ghalat hai"
  kahe to foran theek.
- User control: desktop aur phone dono par memory ki list, edit,
  delete, aur "sab bhool jao". Delete asal delete ho.
- Recall behtar: keyword ke saath ma'na (meaning) se bhi dhoonday
  (embeddings), taake Roman Urdu baat English fact se mil sakay.
- Conversation memory har device/session ki alag, aur outcome samet.

### 2.4 Abilities — priority
Pehle jhooti/kamzor abilities theek karo, phir nayi:
1. **Verify wala loop** (2.2) — ye ability nahi, dimagh hai, sab se
   pehle.
2. `send/delete/pay/post` ya to asal handler ke saath aayein ya
   allowlist se niklein. Jhooti ability khatam.
3. Asal screen samajh: screenshot vision model se parhna, jab UI list
   kaafi na ho.
4. Roz ke chhotay kaam: volume, lock/sleep/restart (approval se),
   window band/minimize, clipboard parhna/likhna.
5. Waqt par kaam: schedule/reminder ("roz 9 baje..."), routine ek
   command se.
6. Push notification phone par (approval chahiye / kaam ho gaya).
7. Baad mein: WhatsApp (Wapzen, pending design maujood hai), live
   screen (pending hai), email/calendar jorna.

### 2.5 Baat karne ka naya andaaz
- Roman Urdu default, user ki zubaan ke peeche chalo.
- **Voice:** 1-2 chhotay jumlay, pehle natija. Lambi tafseel chat mein
  bhej do, bol kar na sunao.
- **Chat:** mukammal tafseel, steps ki list, saboot, file ke naam.
- Kaam ke dauran chhoti progress ("Chrome khul gaya, ab login page
  dekh raha hoon"), khamoshi nahi.
- WISHES/SELF-REPORT wali lambi taqreer khatam. Kami ho to ek line:
  "Ye main abhi nahi kar sakta, kyunki X nahi hai. Y ho to kar dunga."

---

## 3. Kahan se aayegi har tabdeeli

| Tabdeeli | Sirf Worker deploy | Desktop build + auto-update | Dono |
|---|---|---|---|
| Naya character, Roman Urdu, voice/chat andaaz | ✔ | | |
| Prompt saaf karna (wishes rule khatam) | ✔ | | |
| Memory: auto-note, source/tareekh, secret rok, behtar recall | ✔ (D1 schema samet) | phone/desktop par list UI ke liye chhota hissa | ✔ |
| Verify wala loop (natija Brain ko wapas, replan) | plan/verify ki soch | step natija bhejna, loop chalana | ✔ |
| Jhooti abilities nikalna | ✔ | allowlist saaf karna | ✔ |
| Screen vision, volume/lock/window, clipboard | | ✔ | model Worker se |
| Schedule/routine, push notification | ✔ | schedule chalana desktop par | ✔ |
| Persona sirf awaaz ki pasand karna | ✔ | desktop settings UI | ✔ |

Matlab: pehla bara hissa (character, zubaan, andaaz, memory ke qawaid)
sirf Worker deploy se aa jayega, naya installer nahi chahiye. Verify
wala loop aur nayi abilities desktop build maangti hain, jo
auto-update se khud aa jayegi, haath se install nahi karna hoga.

## 4. User se sawal (zyada se zyada 3)
1. Agent aap ko kis lehje mein bulaye: "aap" wala adab, "tum" wala
   dostana, ya "Sir" wala formal? Aur naam "PC Agent" hi rahe ya koi
   naam rakhein?
2. Memory khud note kare (pasand/aadat dekh kar) aur bata kar save
   kare, ya sirf tab yaad rakhe jab aap wazeh kahen "yaad rakho"?
3. Kaam ke dauran agent kitna bole: har step ki khabar, sirf shuru
   aur aakhir, ya sirf ghalti/approval par?

---

## 5. Implementation — pehla hissa (Worker-only, local, 2026-12-12 raat)

User faislay: character dost type, normal insaan jaisi baat + kaam;
memory khud bakhud save ho bina poochay (mood, shakhsiyat,
pasand/napasand, aadat, kaam ka waqt, psychology samajhne wali chhoti
maloomat, internal/external dono); kaam ke dauran dost jaisa bolna
(tasdeeq, zaroorat par progress, aakhir mein natija).

Local lag gaya hai, push/deploy nahi hua:
- Naya system prompt: dost character, Roman Urdu default, reply 1-3
  chhotay jumlay, "English only" aur WISHES/SELF-REPORT taqreer khatam,
  verify kiye baghair "ho gaya" nahi, khatarnak kaam par approval waisa hi.
- Auto-memory: Brain har jawab ke saath `remember` bhejta hai (zyada se
  zyada 5, kind: preference/mood/habit/personality/fact/project/person),
  Worker bina poochay MEMORY_DB mein save karta hai, source + tareekh
  ke saath. Same kind+key purani value replace karti hai. Secrets
  (password/token/API key/OTP/PIN/card/bank) server-side sakht rok se
  kabhi save nahi hotay, manual /memory par bhi yehi rok hai.
- Recall: Roman Urdu <-> English synonyms (pasand/preference waghera),
  aur core profile (preference/personality/habit/mood ki taaza 5)
  har command ke saath. Skills sirf mutaliqa wali, saari 50 nahi.
  Episodes mein outcome bhi recent conversation mein jata hai.
- Persona sirf awaaz ki pasand hai (Daniel/Hannah/Troy/Austin/Diana/
  Autumn awaaz), character ek hi dost wala, default Hannah (dost).
  Purani saved persona id waisi hi chalegi, sirf awaaz badlegi.
- Jhooti abilities send/delete/pay/post Worker se hat gayin: plan mein
  aayein to sanitise mein gir jati hain, Brain draft bana kar saaf
  batata hai ke bhejna owner ko khud hoga. Approval delete_file,
  run_code, run_tests par waisa hi hai.
- Tests: worker 12/12, backend 35/35.

Deploy se live hoga: character, zubaan, andaaz, auto-memory, recall,
awaaz ki pasand, jhooti abilities khatam. Naya installer nahi chahiye.
Desktop build wala hissa reh gaya: verify loop (natija Brain ko wapas,
replan), asal screen vision, volume/lock/window/clipboard, schedule,
push notification, desktop settings UI mein persona labels. Ye
auto-update se aayega jab bane ga.
