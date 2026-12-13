# PC Agent — Total Deep Audit (2026-12-13)

User order: "agent ka sara ka sara totally audit karo deeply, jo function banaye hain sab bekar hain, koi kaam theek nahi kar raha."
Method: 8 parallel area audits, code trace + tests + safe live checks. Audit only — koi code change/push/deploy/release nahi hua is pass mein.
Scope note: audit working tree ka hai (82 files uncommitted/dirty, version 0.2.5 tree mein, HEAD 0.2.2). Deployed Worker/installed app byte-for-byte verify nahi hue. Windows behavior zyada tar untested hai — yehi sab se bari hadd hai.

## Executive summary — sachai

Agent bilkul bekar nahi hai, lekin user ka tajurba durust hai: jo cheezein user roz chhoota hai (call, chat jawab, duplicate, installer, search, control) wohi sab se kamzor hain, aur jo mazboot hain (auth, pairing, approval enforcement named actions par, file guards, signed updater, brain logic tests) woh nazar nahi aatein.
Tests 242 green hain (backend 186 + worker 56) lekin ~27% string-marker hain aur Windows/WebView2/installer/provider/UI-render par asal behavior test taqreeban nahi. Isi liye har live defect "tests pass, phir bhi fail" deta hai.
Teen sab se khatarnaak maslay: (1) approval bypass — cmd/PowerShell mein type+Enter, partial label "Sen", beech wala newline, Delete hotkey, code_project executable — baghair approval shell/send/delete mumkin hai. (2) Secret filter asal keys (gsk_/AIza/JWT) history/memory mein save honay deta hai. (3) Phone par blind approval — asal sensitive step phone par dikhta hi nahi.
Remote design fetch incomplete hai: loader hai, publish pipeline workflow mein hai hi nahi, aur signed UI bridge origin bug ki wajah se 403 khayegi — yani publish ho bhi jaye to chalegi nahi.

## Feature status table

| Feature | Haal |
|---|---|
| Auth/pairing/unauth block | Works, live verify |
| Chat dost lehja/casual | Broken brittle — exact regex, variation LLM par, formal guard adhoora (lowercase bhai/aapka/bataiye leak) |
| Duplicate message rok | Broken — cross source/kind duplicate, legit repeat dab sakta hai |
| Memory auto-save/recall | Partial — secret filter critical kamzor, recall crowding, person/fact call par ghayab |
| History DB/clear/learning | Broken hisay — clear ke baad episodes se purani baat context mein, learning truncation par entries hamesha ke liye skip |
| Wishes | Broken — declined wish wapas zinda, stale pehchan adhoori, push spam guard se bahar |
| Moods 5 sync | Works, partial — casual jawab mood ignore, live call mein change apply nahi |
| App kholna/reuse | Partial — title substring ghalat window, tray duplicate, verify existence sirf |
| Chrome/YouTube/VS Code | Broken intermittent — overlay focus race, VS folder verify fake (reused hardcoded), hello.py relative path ghalat jagah |
| Mouse/keyboard visible | Code theek, Windows untested; Urdu typing missing |
| Vision verify loop | Partial — vision na mile to bhi done, sensitive guard fail-open, multi-monitor/DPI nahi |
| Jhoota done rok | Kam hua, band nahi — success par plan reply hi final, postcondition nahi |
| Control overlay/takeover | Broken — capture ke baad overlay stuck show, casual par atka rehta hai; stop kai steps ignore |
| Approval | Named actions works; GUI/shell bypass critical; phone blind |
| Call tool/access | Code fix, live untested; raw shell sirf 4 patterns, 4 copies |
| Call inline chat | Partial — panel inline, transcript duplicate, agent asal mein alag session snapshot |
| Mic permission | Handler code theek, live untested; desktop volume boost missing, mute button fake |
| Voice custom lehja | Preset Fenrir hai, custom nahi; greeting desktop par trigger hi nahi hota |
| Web search/research | Chain asal hai lekin Bing purana/en-US data, 60s desktop vs ~180s chain timeout, call par search deterministic nahi, DDG dead |
| Desktop redesign UI | Structure asal, Settings mein fake controls (Worker/Brain/Text/Speed/mute/nakli QR) |
| Meri Duniya | Asal data, count unknown par 0 jhoot, detail cap par khaali |
| Perf profiles | Works partial, stale cache, remote origin par prefs reset |
| Remote design fetch | Incomplete — publish step nahi, previous fallback nahi, mixed UI, bridge origin 403 |
| Installer | Hooks v2 logic behtar, running-app upgrade test kabhi nahi, fail par khamoshi, rollback nahi |
| Mobile remote | Pairing reload/PWA/push-click dead, revoke purane sessions zinda, approval race ek global queueId, voice reconnect nahi, push untested+dedupe bugs |
| Notifications | Code asal, dedupe pehle claim phir send, asal phone test nahi |
| Security buniyad | Mazboot: pairing hash/expiry, DPAPI, signed updater; kamzor: bypass, secret, retention, token child processes ko inherit |
| Wapzen | Missing, fake claim nahi |
| Smooth live screen | Missing (pending) |
| Desktop attachment | Missing (fake button nahi, ye imaandari theek) |
| Clean Windows 10 test | Kabhi nahi hua |

## Top root causes — bar bar kyun tootta hai

1. Test pyramid ulta hai: logic par 242 tez tests, Windows/WebView2/installer/provider/UI par string markers + fresh-install smoke. Upgrade-over-running-app, asal mic, asal provider quota — kabhi test nahi.
2. Working tree aur release alag hain: 82 uncommitted files, docs workflow asal workflow se aagay. "Tests pass" ka release artifact se pakka rishta nahi.
3. Prompt-only enforcement: lehja, done-na-kaho, approval label, source/date — jahan deterministic guard chahiye wahan instruction hai, model mood par hai.
4. Ek hi logic ki kai copies: raw shell translation 4 jagah, dedupe 3 windows (90s/600s/600s), formal guard sirf ek raastay par.
5. Identity ki jagah heuristic: duplicate text se, approval label substring se, app title substring se, wish implemented regex se.
6. Fail-open/khamoshi: vision guard, rate limit, installer rename fail, transcript flush, world load fail — sab khamoshi se aagay barh jatay hain, user ko wajah nahi milti.
7. Snapshot/session design: call alag session snapshot hai, pairing code persist nahi, queueId global hai — sync/race defects yahin se aate hain.

## Prioritized fix plan

Phase 0 — Hifazat (pehle, chhota): shell-app approval gate, newline/delete/partial-label/coordinate gates, code_project executable gate, secret filter prefixes+entropy, phone approval par asal step dikhao, bridge token env scrub, live-test page auth. Effort ~2-3 din.
Phase 1 — Roz ka dard: overlay stuck + navigate focus race, relative path home-resolve, formal guard mukammal, casual fuzzy + task-verb guard, active-work age, kr resume/status, wish ek darwaza + push guard, canonical idempotency duplicate, pairing persist + revoke-all, approval per-queue. Effort ~3-4 din.
Phase 2 — Call/search sach: desktop gain+mute asal, greeting turn, tool result status lazmi, search date-sort/locale/timeout budget/cache, call search deterministic, voice reconnect. Effort ~2-3 din.
Phase 3 — Pipeline sach: tree commit saaf, workflow ek sach, remote UI publish + pcui origin + all-or-nothing fallback, installer upgrade smoke CI mein, JS behavior tests, provider contract tests, asal D1 tests. Effort ~3-4 din.
Phase 4 — Windows saboot: clean Win10/11 VM matrix, asal Dell par call/mic/installer upgrade/duplicate/search checklist, har release dated result. Setup 1-2 din, phir har release ~30 min.

## Jo user ke Windows test ke baghair kabhi "ho gaya" nahi kehna
Mic permission, installer lock upgrade, call access/YouTube/VS Code, overlay takeover, duplicate live, gold search app ke andar, remote UI load, push notification asal phone par, clean Windows install.

## Achhi cheezein barqarar rakho
Auth/pairing/unauth live blocked, desktop-side approval enforcement named actions, file path guards, DPAPI, signed updater crypto, deterministic casual/research-fail raastay, backend behavior tests asal HTTP par, docs ki imaandaari ke EXE banna completion nahi (bas stale hain, update chahiye).
