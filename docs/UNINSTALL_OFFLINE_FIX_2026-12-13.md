# v0.2.6 uninstall + OFFLINE defect — jaanch aur local fix (2026-12-13)

User report 21:20 PKT: "naya version 2.6 uninstall hi nahi ho raha,
uninstall kiya uninstall hi nahi hua aur ye offline show ho raha hai."

Stage: **local code + tests sirf. Push/deploy/release nahi hua,
user PC par install/live test nahi. "Fixed" nahi hai.**

## Saboot se wajahen

### Uninstall aadha reh jana
- `src-tauri/windows/hooks.nsh` PREUNINSTALL sirf process kill karta
  tha; install wala rename hathiyaar (chalti exe ko `.old` karna)
  uninstall mein nahi tha.
- Koi process (orphan backend, `.old` renamed exe, antivirus scan)
  file lock rakhe to Tauri template ka `Delete` khamoshi se fail ho
  jata hai: registry/shortcut nikal jate hain, exe folder mein reh
  jati hai, app phir khul jati hai. POSTUNINSTALL hook tha hi nahi,
  `.old` files bhi reh jati theen.

### OFFLINE
- Signed remote UI ka origin `http://pcui.localhost` backend ki
  `ALLOWED_ORIGINS` mein nahi tha. Local asal backend chala kar
  sabit kiya: pcui origin par `/api/system` **403**, tauri origin
  par **200**. Yani remote UI chale to har call 403, app OFFLINE.
- Desktop discover sirf ek dafa, 10 second: backend dair se uthe
  (PyInstaller onefile + AV scan) ya crash ke baad dobara uthe to
  UI purane ghalat port par atki rehti thi, aur asal wajah
  (`info.error`) phenk di jati thi. 403 ko bhi "backend band"
  jaisa dikhaya jata tha.
- Shell backend ki stderr phenk deta tha aur crash par restart
  nahi karta tha: ek crash = hamesha OFFLINE, wajah gayab.
- Worker live theek hai (health 200, bina login live-test 401,
  ui manifest 404 yani bundled design). Server masla nahi.
  Token env scrub wajah nahi: backend local asal chala, token
  ke saath 200, ghalat token/origin par 403.

## Local fix
- `hooks.nsh`: PREUNINSTALL kill ke baad dono exes rename karke
  asal naam se hatata hai; naya POSTUNINSTALL `.old` aur reh gayi
  exe saaf karta hai (`/REBOOTOK` fallback). User data ko haath nahi.
  Install-over-running wala rasta bilkul wohi rakha hai.
- `backend/bridge.py`: pcui origins allowed (token phir bhi lazmi).
  Fix ke baad local asal test: pcui 200, tauri 200, evil 403.
- `src/bridge.js`: discover wajah yaad rakhta hai, fail par
  throttled rediscover, 403 aur backend-band ki wajah alag alag
  screen par ("Offline wajah: ...").
- `src-tauri/src/lib.rs`: backend crash par khud restart (max 3),
  stderr ki aakhri wajah UI tak, jaan boojh kar band karne par
  restart nahi.

## Tests
- Backend **254/254** (naye `tests/test_uninstall_offline.py` sameet),
  Worker **68/68**, JS syntax theek.
- Rust/NSIS compile yahan nahi ho saka (cargo/makensis nahi);
  woh Windows CI build mein sabit hoga. Windows par asal
  uninstall/offline sirf user ke live test se sabit hoga.

## User ke liye fori recovery (terminal nahi)
1. PC Agent app band karo (upar right wala X).
2. Keyboard par Ctrl+Shift+Esc dabao, Task Manager khulega.
3. List mein "PC Agent" aur "pc-agent-backend" jo bhi dikhe,
   us par click karke neeche "End task" dabao. Dono khatam karo.
4. Phir Settings > Apps > Installed apps > PC Agent > teen nuqtay
   > Uninstall.
5. Phir bhi reh jaye ya error aaye to us screen ka screenshot
   bhejo, aur batao app ab bhi khulti hai ya sirf folder reh gaya.
