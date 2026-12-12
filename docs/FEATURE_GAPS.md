# PC Agent — Feature Gaps (2026-12-13)

Ye fehrist code aur docs se verify karke banayi gayi hai. "Ban gaya"
ka matlab hai code maujood hai (kuch cheezein local hain aur desktop
update/release ke baad hi user ki app mein ayengi); "reh gaya" ka
matlab hai abhi asal implementation nahi hai. Jhoota dawa nahi:
jo sirf prompt mein likha hai woh feature nahi maana gaya.

## Ban gaya

| Feature | Haal |
|---|---|
| Dost character, Roman Urdu, halka roast, 5 moods (PC + phone) | Code mein hai, mood Worker par save, dono jagah ek hi |
| Auto-memory (pasand, mood, aadat, shakhsiyat) + secret filter | Chat, call aur history-learning teeno se save; password/OTP/token kabhi nahi |
| Skills istemal (chat + live call context) | Enabled skills prompt/call instruction mein jati hain |
| Awareness (khuli apps, folder, pichla kaam) | Har plan se pehle maujooda haalat; khuli app dobara nahi khulti |
| Existing app control (Chrome sameet) + control overlay | Usi window mein kaam, "Control mujhe do"/Esc se foran stop, approval par overlay sikudta hai |
| Mouse/keyboard asal istemal, tez raftaar | Cursor chalta nazar aata hai, typing asal bande jaisi tez |
| Sach wala jawab (verify ke baad "ho gaya") | Jawab asal natijay se banta hai, fail par saaf wajah Roman Urdu mein |
| Approval bypass band (GUI Send/Pay/Enter) | Hassas click/Enter par approval lazmi |
| PC/mobile conversation sync + history database | Ek hi guftagu dono par, agent history parh kar seekhta hai (lessons) |
| Desktop history save + clear | Database asal source, local sirf offline cache |
| Image upload compress | Phone par hi resize/compress, low-memory error ka fix |
| Mobile + desktop live call (Gemini Live) | Dost lehja, barge-in, PC command call se, approval screen par |
| Auto-update (signed, public releases repo) | Update notice + one-click; pehli dafa manual install lazmi tha |
| Screenshot on demand phone par | Chat mein screen image aati hai |
| Web search (halki) | DuckDuckGo ke pehle 5 results se jawab, andaza mana |
| Screen vision + verify loop (local, release baqi) | Hybrid: pehle UI elements, element na mile/shak ho to EK screenshot Gemini vision (Worker se), icon-only button coordinates se, GUI kaam ke baad verify, na ho to replan zyada se zyada 3 chakkar. Password screen par vision band, screenshot save nahi hota. Asal Windows/Gemini test release ke baad |
| Gehri web research (local, release baqi) | Research walay sawal par search ke baad behtareen 3-5 pages khol kar asal text, muqabla, jawab source links ke saath; page fail ho to saaf wajah + doosra source. Aam sawal par halki search hi |
| Khwahishen / self-expression | Fehrist PC + phone par, rozana hadd ke saath khud jaiza (fail history + web muqabla), nayi khwahish ek dafa dost lehje mein, mana par dobara zor nahi |
| Meri Duniya (agent ki apni duniya) | Ban gaya (local): roz ki diary asal history/lessons se (secret/hassas baat kabhi nahi, owner band kar sakta hai), khwahishen, seekhay sabak, apne goals owner ijazat se, mood/shakhsiyat; PC + phone dono par ek hi data |
| Background research | Ban gaya (local): PC on rahe to waqt ki hadd (1-24 ghantay, default 6) ke saath khud mauzu chunn kar gehri research, knowledge note source ke saath duniya/diary mein, nayi skill/khwahish sirf tajweez (approval ke baghair access nahi), owner ka kaam/CPU/battery par ruk jati hai, owner band kar sakta hai |

## Reh gaya (asal gaps)

| Feature | Kyun reh gaya / agla qadam |
|---|---|
| Smooth live screen (24-30 fps) | Abhi screenshot-on-demand hai. Frame wala tareeqa 1-2 fps dega; asal smooth ke liye WebRTC alag phase, desktop indicator/approval ke saath. User ne pending mein rakha hai |
| Wapzen WhatsApp integration | Design tayyar hai (allowlisted number, test number pehle), implementation nahi. Wapzen official Meta product nahi, linked-device risk hai |
| System volume / lock / sleep / window minimize-maximize | Dedicated action nahi hai (sirf approval wali shell command se mumkin, woh asal feature nahi) |
| Urdu script typing | Type sirf English haroof mein hai, Urdu script par saaf error aata hai |
| Windows code signing | Update signing hai, lekin SmartScreen "unknown publisher" wala certificate nahi khareeda gaya |
| Push notifications | Ban gaya (local): phone Web Push + PC Windows notification, kaam done/fail/approval/khwahish par. Live honay ke liye VAPID secrets + Worker deploy + desktop update chahiye (docs/PUSH_NOTIFICATIONS.md) |
| Per-device sessions + audit log | Har phone alag session/revoke aur kis ne kab kya kiya, ye nahi hai. Dost ko dene se pehle zaroori |
| Mobile app (native/PWA install) | Remote abhi web page hai; installable PWA/native app faisla baqi hai |
| Clean Windows 10/11 acceptance test | Installer CI smoke pass hai aur user ke Windows 11 par chala hai, lekin saaf VM (baghair Python/Node/Rust) test baqi hai. Is ke baghair project complete nahi kaha jayega |
| Scheduled tasks / routines | "Roz 9 baje report" jaisa schedule nahi hai |
| Wake word | Call button dabana parta hai; mic hamesha on wala nizam privacy ki wajah se nahi lagaya |
| Clipboard parhna, file rename/move/copy | Clipboard paste hai, parhna nahi; rename/move/copy ke dedicated action nahi |
| Email/message bhejna, post, payment | Jaan boojh kar nahi: sirf draft banta hai, bhejna owner khud karta hai (approval bypass band rakhne ke liye) |
| Multi-PC support | Ek phone se do PC nahi chalte |
| Backup/export memory+settings | Naye PC par sab wapas lanay ka export nahi hai |
| Offline/local brain | Internet na ho to agent kaam nahi karta; laptop par local model mumkin nahi (GPU nahi) |

## Usool

Har gap agent ki khwahish ban sakta hai, lekin access sirf owner ki
approval se badhega. Agent khud ko access kabhi nahi dega, aur mana
honay par wohi khwahish dobara nahi dohrayega.
