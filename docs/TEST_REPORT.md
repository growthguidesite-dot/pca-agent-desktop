# PCA Agent — Test Report (2026-12-12)

Environment here: Linux VM, Python 3.12.3, Node 24, **no Rust/Windows
toolchain**. Windows-only hands (pyautogui/pywinauto/SAPI/mic) raise
honest `NotImplementedError`/errors off Windows — verified graceful.

## Reproduced before fixes (original source)

Backend started on Linux, curled:
- health 403 without header / 200 with static header; system, settings,
  remote status OK; empty command 400; mic stop/start honest errors.
- `GET /api/memory`, `/api/shortcuts` → **502 `name 'body' is not defined`**
- `Host: evil.example` → **200** (no DNS-rebinding guard)
- `POST /api/jobs/job-1/stop` → **404** (no stop endpoint)
- Second instance on same port → **traceback crash** (address in use)
- CORS: evil origin not reflected; Tauri origin reflected. `null` origin
  was allowed (removed).

## After fixes (this VM)

```
python3 -m py_compile backend/*.py        # OK
node --check src/bridge.js                # OK
python3 -m unittest discover -s tests -v  # 23 tests, OK (~1.3 s)
```

Test coverage (`tests/test_bridge.py`, stdlib unittest):
backend startup on free port; auth blocked (no header / no token /
wrong token); Host + Origin guards + CORS; routes incl. previously
broken GETs; body validation (bad JSON, non-object, oversize 413);
mic errors; approve-only-while-awaiting (409 pre-approval); stop queued
job; stop during approval; rate limit 429; port-conflict fallback;
unknown AI action blocked; sensitive actions require approval;
executable write requires approval; stop event blocks step;
`run_tests` stop actually kills the process tree (<10 s vs 30 s sleep);
sensitive file reads blocked (`.env`, `.ssh/id_rsa`) while normal reads
work; UNC blocked; browse-URL SSRF guard; Worker-URL guard + invalid
URL not saved; WebSocket frame-size/fragmentation rejection.

Live re-check after fixes: ready handshake line, 403 unauthenticated,
200 authenticated, memory route now reaches Worker-config check (no
NameError), evil Host 403, second instance falls back to a free port
and announces it, `/api/shutdown` exits cleanly (code 0).

## Verified on Windows CI + owner's PC (2026-12-12, later)

- Windows CI run #3 on commit `c6045fa` (`mainBinaryName: "PC Agent"`
  fix — before it, the installed binary took the Cargo package name
  and the smoke step failed with `installed app missing:
  ...\PC Agent\PC Agent.exe`) **succeeded**:
  https://github.com/growthguidesite-dot/pca-agent-desktop/actions/runs/48984922031
  That run includes backend tests, PyInstaller sidecar build + smoke,
  Tauri/NSIS installer build, checksum, and the silent
  install → launch → sidecar running → uninstall smoke with settings
  preserved. Artifact: `pc-agent-windows-installer`, 76.1 MB,
  digest `sha256:a9c8f87a263a9358598d0f06baf9d5fbb426906a248fae45b8553d563fe70b0f`.
- Owner installed that artifact on their own Windows 11 PC: SmartScreen
  showed **unknown publisher** (installer is unsigned), owner chose
  Run anyway, app launched, and the `pc-agent-backend` sidecar process
  was running alongside it. This is real-device evidence for
  install + launch + sidecar start on one Windows 11 machine — it is
  **not** a clean-machine test (that PC's preinstalled software state
  is unknown).

## NOT tested yet

- **Clean Windows 10/11 VM acceptance** (no Python/Node/NPM/Rust):
  not done, owner deferred it until the installer is shared with
  someone else. A GitHub runner is not a clean VM — Python/Node/
  WebView2 are preinstalled there, so the WebView2 bootstrapper path
  and true clean-machine behaviour still need a fresh VM test.
- **Code signing**: installer is unsigned; SmartScreen unknown
  publisher warning is expected until signing is set up.
- Real Worker round trips (remote command/quota/mic/TTS) end-to-end
  with the owner's phone: not yet done. Phone must re-pair once after
  the 2026-12-12 Worker deploy (old sessions invalidated).
- Windows hands (click/type/UI list/SAPI/mic/DPAPI) exercised on the
  real laptop beyond app launch: not yet done.
- Upgrade/reinstall over an existing install on a real PC (settings
  preserved is CI-smoke-verified only).

## Definition-of-done status

Done: source inspection, audit + fixes, tests, sidecar/Tauri/NSIS
configuration, CI workflow, docs, source pushed to
growthguidesite-dot/pca-agent-desktop, Worker fixes deployed to
pc-agent-office (bindings preserved, minimal /health verified; phones
must re-pair), Windows CI installer build green (run #3, above),
owner's Windows 11 install + launch + sidecar verified.
**Not complete**: clean Windows VM acceptance, code signing, real
phone/Worker round trip, and Windows hands on the real laptop are
still outstanding. A generated EXE alone is not completion.

## Worker tests (added after Worker source obtained)

`node --test worker/test/worker.test.mjs` — 5 tests OK with in-memory
fake D1: minimal health + owner-token enforcement; 12-char pairing
code hashed at rest + fragment URL + header auth; **legacy `?code=`
query rejected on API/WS/command routes and old `/remote?code=`
bookmark gets the re-pair page with the code never embedded, while
header/body/fragment flow still works** (change prepared locally
2026-12-12, **not yet deployed** — deploy only after the phone has
re-paired on the current Worker, see SECURITY_AUDIT.md); approval 409
before awaiting / single decision / atomic queue claim; hub drops
forged approval events, answers ping only. Worker deployed 2026-12-12
with owner approval; existing pairing sessions invalidated — phone
must re-pair.
Backend re-run same day: `python3 -m unittest discover -s tests` —
23 tests OK.
GitHub repo creation via the integration failed with
`403 Resource not accessible by integration`; the owner created/
selected `pca-agent-desktop`, after which the source was pushed.

## User-reported UI bugs on installed app (2026-12-12, Windows 11)

Owner report: on start/call the app itself started default tasks
(system check etc.), Approve/Reject did nothing, uptime/disk values
were wrong / not real-time, command/chat UI confusing.

Root cause confirmed in source: `src/index.html` still shipped the
preview's inline simulated task engine (fake chrome/downloads/health/
note/custom tasks) including a fake voice-call loop that auto-ran
"Check my system health" → "Open Chrome" → "Tidy my downloads" with
fake approval cards. bridge.js capture-phase handlers suppressed the
simulated approval resolver while no real job existed, so
Approve/Reject appeared dead. Fake initial values (quota 742, pairing
timer, sample memories) were also in the markup, and the Windows
system-readings fallback returned uptime 0 / RAM 0 without psutil.

Fix (local only, NOT yet in any installer): simulated engine, fake
call loop and fake initial values removed from the shipped UI;
Approve/Reject/Stop wired exactly once in bridge.js to the real
`/api/jobs/<id>/approve|stop` with visible feedback and 409/offline
error handling; approval card only for a real `awaiting_approval`
job; system readings poll `/api/system` every 2 s while visible,
unknown values show "—", Windows fallbacks use GetTickCount64 /
GlobalMemoryStatusEx / GetSystemTimes + shutil disk; command box
simplified to mic + input + Send (+ Stop while running), Enter sends.

Tests: backend unittest 32 OK (23 existing + 9 new UI/system
regression tests in `tests/test_ui_and_system.py`), worker tests
5/5, `node --check src/bridge.js` OK, inline script syntax OK.
Still requires: push + Windows CI rebuild + reinstall on the owner's
PC to verify on device. Not verified on Windows yet.

## Phone Remote redesign + voice fix (2026-12-12, local only)

Owner report: phone Remote UI looked beginner-made; agent voice did
not come through properly, it did not hear the user, conversation did
not work. Phone test deferred by owner.

Root causes confirmed in `worker/src/index.js` remote page:
1. **Rendered script was syntactically invalid.** The page is a
   template literal; `\n`/`\t`/`\uXXXX` inside the embedded script were
   interpreted by the template, putting literal newlines inside JS
   string literals. The browser threw a SyntaxError and the whole
   remote script (buttons, mic, TTS, WebSocket) never ran. Verified by
   rendering `/remote` locally and `node --check` failing pre-fix.
2. `splitSentences` used `/s+/g` (the `\s` was eaten by the template),
   deleting every letter "s" from spoken text.
3. Volume slider was fake (1x-4x label, playback always volume 1).
4. Call VAD silence window was 450 ms, cutting sentences mid-pause;
   barge-in threshold too high; simultaneous `SpeechRecognition`
   (en-US only) fought `getUserMedia` for the mic on mobile.
5. New `Audio()` per sentence with no gesture unlock (iOS autoplay
   blocks), greeting spoken before mic permission, TTS/playback
   errors swallowed silently, hold-to-talk had no pointercancel or
   minimum-duration guard.

Fix (local, NOT deployed): mobile-only professional redesign (one-hand
portrait, large touch targets, safe-area insets, clear
idle/listening/thinking/speaking/error states with level meter,
approval card shows the command, latency/quota/persona/volume tucked
into Settings details, no fake/demo content); template escapes fixed;
single reusable audio element unlocked on first tap; real volume
slider persisted; browser-TTS fallback with voice selection and
visible error if both paths fail; VAD silence 1.1 s, pre-roll,
sustained barge-in, no SpeechRecognition loop; hold-to-talk with
pointer capture/cancel, 600 ms minimum, iOS mp4 mime fallback;
friendly mic-permission errors. Pairing stays fragment/header only.

Tests: worker tests 6/6 (new regression test renders `/remote`,
parses the script with `new Function`, checks UI ids/states, no
`?code=`), backend unittest 33 OK, rendered remote JS
`node --check` OK. NOT verified on a real phone yet: deploy + owner
phone voice test (call, hold-to-talk, approval, file) still pending.
Feature research: `docs/FEATURE_RESEARCH.md` (desktop, phone remote,
shared/Worker, combined roadmap; research only, not implemented).

## Remote UI v3 — minimal voice orb (2026-12-12, local, NOT deployed)

Owner rejected the card-based redesign visually: too much text, big
buttons/icons; he wants to talk to the agent, not read. Researched
most-loved voice UIs (ChatGPT Advanced Voice orb, Gemini Live,
Sesame, Character.AI calls, Siri glow) — all share an empty dark
screen, one living indicator, speaking as the control. V3 follows
that pattern without copying assets/branding: full-screen near-black,
center animated orb reacting to state (idle breathe, listening pulse
+ mic-level glow, thinking swirl, speaking pulse, error dim/red),
one tiny status word, last transcript line only (small, fading),
3 small circular bottom controls (keyboard, mic/call, stop), tiny
connected dot top-left, settings icon top-right. Command text/send +
hold-to-talk in a keyboard bottom sheet; approval bottom sheet only
while awaiting approval; activity/persona/file/quota/volume/latency
in a settings sheet. All 08a2369 voice fixes kept (rendered-script
SyntaxError, splitSentences, VAD 1.1 s, no SpeechRecognition loop,
single audio unlock, barge-in, hold guards, mime fallback); all
existing element ids preserved. Tests: worker 6/6 (v3 orb/sheets/no
card wall asserted), backend 33 OK, rendered JS node --check OK.
Screenshot (WeasyPrint render, headless Chrome blocked by policy;
real phone browser will differ slightly in icon rendering):
`remote-ui-v3.png` beside the repo. NOT deployed, real-phone voice
test still pending.

## Remote v4 — Chat + Live Call two modes (2026-12-12, local, NOT deployed)

Owner asked: typing command too, where does the screen show, where to
send a media file — ChatGPT-like chat + live call system. Implemented:
top Chat | Call toggle (Chat default, mode remembered). Call mode is
the v3 orb screen unchanged in spirit, all voice fixes kept. Chat
mode: dark minimal message list (user right bubbles, agent plain left
text, small grey live step lines), inline approval card in chat
(session-bound, same /remote/approve), pill composer with attach (+),
screen button, text input, tap-to-dictate mic (Whisper into composer),
send arrow; Stop appears while a task runs and now really stops it:
new session-bound POST /remote/stop marks the queue stopped and the
PC checks between steps / during approval wait (a single in-flight
action may still finish). Media: attach uses existing POST
/remote/file (2 MB UI limit), chip in composer and sent message, PC
saves to Downloads/PC Agent Inbox; agent-sent files/images appear in
chat (download link, or tappable image with full-screen viewer).
Screen: composer screen button queues a screenshot-on-demand command;
PC takes the screenshot, downscales to JPEG (max 1280px), uploads via
existing /files/to-phone, report carries sanitized attachments, chat
shows the image tappable full-screen. Any agent screenshot step also
uploads the same way. This is NOT live streaming: no continuous
capture/encode/transport exists; true streaming would need a desktop
capture loop + WebRTC (signaling/TURN via Worker or a relay),
bandwidth/privacy/approval design. Chat history persists in
localStorage (pcAgentChatV1, last 60, no pairing code/token stored),
clear-chat in settings sheet. Pairing fragment/header only, rate
limits unchanged. Tests: worker 7/7 (v4 ids/modes, stop session-bound,
report attachments sanitized + screen task upsert, no ?code=),
backend 35 OK (screenshot downscale/upload, screen command skips
Brain and reports attachment), rendered remote JS node --check OK.
Screenshots (WeasyPrint render 390x844 @2x, headless Chrome blocked;
sample messages injected for the render only):
remote-v4-chat.png, remote-v4-call.png beside the repo. NOT deployed;
real-phone test (chat, attach, screen image, stop, call) still
pending after bundled push/deploy + new installer.
