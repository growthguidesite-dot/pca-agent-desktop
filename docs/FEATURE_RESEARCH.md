# PCA Agent — Feature Research (2026-12-12)

Ye research hai, implementation nahi. Har feature ke saath user value,
current stack (Tauri + Python sidecar + Cloudflare Worker + Groq) par
feasibility, security/approval asar, aur effort (S = din, M = hafta,
L = kai haftay) diya gaya hai.

## 1. Desktop PC Agent app

| Feature | User value | Feasibility | Security / approval | Effort |
|---|---|---|---|---|
| Code signing + auto-update (Tauri updater, signed releases) | "Unknown publisher" khatam, nayi version khud update | Tauri updater ready hai; signing certificate khareedna parega, update manifest GitHub Releases par | Update sirf signed ho to install; rollback plan chahiye | M |
| Screenshot / screen view phone par bhejna | Phone se dekho PC par kya ho raha hai | Backend screenshot pehle se leta hai; Worker se image bhejna, size cap | Har screenshot approval ya sirf owner session; screen par secrets ho sakte hain, kabhi auto nahi | M |
| Scheduled tasks ("roz 9 baje report banao") | Agent baghair kahe kaam kare | Python scheduler + settings store; Worker cron bhi mumkin | Schedule banana approval se; sensitive action phir bhi approval maange | M |
| Wake word ("PC Agent" bolte hi sunna) | Hands-free, call button nahi dabana | Local chhota wake-word model sidecar mein; mic hamesha on | Privacy: mic hamesha on wazeh indicator + off switch lazmi; audio local hi process ho | L |
| Memory / skills behtar karna (search, edit, export) | Agent aap ki pasand yaad rakhe, galti sudhaaro | D1 memory pehle se hai; UI mein list/edit/delete | Memory mein secrets na jayein; delete asal mein delete ho | S-M |
| Multi-step task history + undo | Dekho kya hua, galti wapas lo | Checkpoint pehle se hai; history UI + file undo | Undo bhi approval se agar file badle | M |
| App shortcuts / routines ("Work mode": VS Code + Chrome + music) | Ek command, kai kaam | Shortcuts system maujood hai; routine editor chahiye | Routine ke steps allowlist mein hi | S |
| Local LLM fallback (offline mode) | Internet na ho to bhi basic kaam | Chhota local model sidecar ke saath, size bara hoga | Model download signed; offline mein bhi approval waisa hi | L |

## 2. Phone Remote (mobile only)

| Feature | User value | Feasibility | Security / approval | Effort |
|---|---|---|---|---|
| Push notifications (approval chahiye, task done) | Phone band ho tab bhi pata chale | Web Push (VAPID) Worker se; iOS par home-screen PWA chahiye | Notification mein command ka sensitive text na ho, sirf "approval chahiye" | M |
| PWA install (home screen icon, full screen) | App jaisa experience, browser chrome nahi | Manifest + service worker remote page mein | Service worker pairing code cache na kare | S |
| Live screen view (screenshot stream) | PC ki screen phone par dekho | Screenshot polling 1-2 fps, ya WebRTC (mushkil) | Sirf owner session, wazeh "screen share on" PC par | M-L |
| File transfer behtar (bara file, progress, resume) | 2 MB limit khatam | R2 storage Worker ke saath, chunked upload | Virus/size scan, download sirf paired session | M |
| Voice notes / command history phone par | Purani baat dobara suno/bhejo | Queue history Worker mein pehle se hai; UI list | History delete ka option | S |
| Per-device sessions (har phone alag, revoke ek) | Dost ko do to sirf us ka access band karo | remote_sessions mein device naam/label | Har session alag code, expiry, last-seen | S-M |
| Quick action buttons (Lock PC, Screenshot, Volume, Sleep) | Ek tap, bolna bhi nahi | Maujooda queue/allowlist se | Lock/sleep jaisay action approval ya confirm se | S |
| Haptic + sound feedback states | Bina dekhe pata chale suna/bol raha hai | navigator.vibrate, chhoti beep | — | S |

## 3. Shared / Worker abilities

| Feature | User value | Feasibility | Security / approval | Effort |
|---|---|---|---|---|
| Wapzen WhatsApp voice integration | WhatsApp call se PC control, phone remote ki zaroorat nahi | Wapzen API Request tool -> Worker queue -> desktop; design pehle se tayyar hai | Sirf allowlisted number command de; baaki sirf info; sensitive par approval; test number pehle; Wapzen official Meta product nahi, linked-device risk | M-L |
| Behtar STT/TTS (Roman Urdu voice, kam latency) | Awaaz natural, baat tez | Groq Whisper + Orpheus maujood; streaming TTS sentence-wise pehle se | Quota aur rate limit waisay hi | S-M |
| Brain model choice / cost control | Sasta ya smart, khud chuno | Groq models Worker config se | Quota display saaf ho | S |
| Audit log (kis ne, kab, kya command di) | Bharosa aur galti ki tehqeeq | D1 table, desktop + phone UI mein list | Log mein secrets/token kabhi nahi; retention limit | S-M |
| Multi-PC support (ghar + office) | Ek phone, do PC | Queue mein pc_id, desktop register kare | Har PC alag token, command ghalat PC par na jaye | M |
| Backup / export settings+memory | Naya PC, sab wapas | JSON export, encrypted file | Export file password se; token export na ho | S |

## Combined prioritized roadmap

**Pehle ye 3 (recommended next):**
1. **Code signing + auto-update** — sharing se pehle sab se zaroori;
   "unknown publisher" aur purani version par atke rehna dono khatam.
2. **Per-device sessions + audit log** — dost ko dene se pehle safety
   ki buniyaad; kis ka access hai aur kis ne kya kiya, dono saaf.
3. **Push notifications + PWA** — phone remote asal mein usable hoga;
   approval ke liye page khula rakhna nahi parega.

Us ke baad: screenshot/screen view phone par, scheduled tasks,
quick actions, phir Wapzen WhatsApp integration (test number se),
aur aakhir mein wake word / local LLM jaisay baray kaam.

Har feature ka usool wahi rahega: sensitive action hamesha approval
se, secrets kabhi URL/log/export mein nahi, aur koi feature demo ya
fake data ke saath ship nahi hoga.
