# PC Agent — Web Desktop (Tauri / WebView2)

New route approved by the owner on 2026-12-09: web UI in a desktop shell,
**view first, bugs later**. The old Tkinter app in `../latest-redesign/`
is untouched and stays as fallback.

## Phase 1 — view

- `src/index.html` started as an exact copy of the approved preview
  artifact `pc-agent-file-redesign-preview`. Phase 2 changed only:
  local fonts (below), Worker URL / owner-token inputs in Settings,
  a QR container id, and `<script src="bridge.js">`. Layout, colours,
  orb, lenses, side chat and composer are the preview's.
- `src-tauri/` is a Tauri v2 shell; on Windows it renders through the
  system **WebView2** (Edge engine) — free, no paid services, no bundled
  Chromium (Electron deliberately not used: 80–150 MB).
- Window: 1440×900, minimum 1100×700, title "PC Agent".
- Fonts are bundled locally in `src/fonts/` + `src/fonts.css`
  (Rajdhani 500/600/700, Share Tech Mono). No Google Fonts CDN at
  runtime; the UI works offline.

## Phase 2 — bridge (implemented 2026-12-09)

**Chosen approach: local Python backend, not Tauri commands.**
`backend/bridge.py` is a stdlib-only HTTP server on `127.0.0.1:47831`,
started and killed by the Tauri shell (`src-tauri/src/lib.rs` spawns
`python backend/bridge.py`, bundled as a Tauri resource). The web UI
(`src/bridge.js`) calls it with `fetch()`.

Why this over Tauri commands: the working hands are Python
(`hands.py`, `pc_agent.py`, `voice.py`, `settings_store.py` — copied
unchanged into `backend/`). A localhost backend reuses them as-is with
zero Rust-side logic, no extra crates, and it is testable without a
Rust toolchain (this VM has none). Tauri commands would still have to
spawn the same Python process and marshal every event through Rust.

Security: binds 127.0.0.1 only; every `/api/*` call needs the custom
header `X-PC-Agent-Bridge: 1` and CORS is answered only for Tauri/file/
localhost origins. OWNER_TOKEN is read via `settings_store`
(DPAPI / Credential Manager / environment), is write-only from the UI,
and is never returned, logged, or put in a URL/QR.

### Endpoints (all JSON, header required)

| Endpoint | What it does |
|---|---|
| `GET /api/health` | bridge up? configured (URL+token present)? |
| `GET /api/system` | real CPU/RAM/disk/uptime (psutil; stdlib fallback) |
| `GET /api/quota` | Worker `GET /quota` |
| `POST /api/command` `{command}` | start a job → Worker `/command`, steps run one by one |
| `GET /api/jobs/<id>` | job status, live step events, approval question, final answer |
| `POST /api/jobs/<id>/approve` `{approved}` | on-screen YES/NO only; spoken yes never approves |
| `POST /api/mic/start` / `POST /api/mic/stop` | push-to-talk record → Worker `/voice/stt` → transcript |
| `GET/POST /api/settings` | settings via `settings_store`; token write-only |
| `GET /api/memory`, `DELETE /api/memory?id=` | Worker memory view/delete |
| `POST /api/remote/pair` | Worker `/remote/pair` → code + QR SVG (token never in QR) |
| `POST /api/remote/revoke` | Worker `/remote/revoke` |
| `GET /api/remote/status` | paired state |

Wired in the UI, in order: (a) system lenses every second, red over
80/85/90% (uptime 24h), no caption; (b) command → live step lines in
the side chat, then only the final answer (no raw JSON/traceback);
(c) quota pill; (d) push-to-talk mic → transcript into the same
command field; (e) approval card waits for the on-screen buttons;
(f) Settings (Worker URL/token, voice switches, memory view/delete);
(g) Phone Remote QR/pairing + a queue poller in the backend that runs
queued `remote-phone` commands one by one, signals
`awaiting_approval` to the phone, and accepts the phone's YES/NO.

Still placeholder/demo: the in-app **Call** loop (preview simulation;
real call = repeated push-to-talk + spoken reply, not built), Brain
model picker (display only — model is a Worker secret), theme/font-size
selects, Danger Zone wipe/reset (no Worker endpoint for wipe-all),
Start-with-Windows (saved as a setting, no registry write yet),
spoken replies via Windows SAPI (voice.py exists, not yet called by
the bridge), and QR rendering needs the `qrcode` package on the laptop
(without it the UI shows the code + link as text).

## Build on the owner's Windows laptop

Prerequisites (all free): Python 3.12+ on PATH (`python` command),
Node.js LTS, Rust (rustup, MSVC toolchain), Microsoft C++ Build Tools
("Desktop development with C++"), WebView2 Runtime (built into
Windows 11). No card, no paid plan.

Extract to `C:\Users\Abdul Qudoos\Downloads\pc-agent-web-desktop`, then:

```cmd
cd /d "C:\Users\Abdul Qudoos\Downloads\pc-agent-web-desktop\backend"
pip install -r requirements.txt
cd /d "C:\Users\Abdul Qudoos\Downloads\pc-agent-web-desktop"
npm install
npm run dev
```

`npm run dev` opens the app; the shell starts the Python bridge itself.
First run: Settings → paste Worker URL + owner token → Save (token is
stored DPAPI-encrypted, never in a file). Installer:

```cmd
cd /d "C:\Users\Abdul Qudoos\Downloads\pc-agent-web-desktop"
npm run build
```

Output: `src-tauri\target\release\bundle\msi\` and `...\bundle\nsis\`.
The installed app still needs Python + `backend\requirements.txt`
packages on the laptop (the bridge is Python, not compiled).

## Verification status (2026-12-09, this VM)

Verified here:
- `python3 -m py_compile backend/*.py` pass; `node --check
  src/bridge.js` pass; all JSON configs parse.
- Backend started and curled: `/api/health` (403 without the bridge
  header), `/api/system` twice 1s apart (real changing CPU, uptime
  counting), `/api/settings`, `/api/remote/status`, empty-command 400,
  mic-stop-without-start error, and a command job that failed honestly
  with "token must be set" (no traceback in the job answer).
- Approval flow unit-tested with a fake Worker plan: delete_file
  paused for approval; NO → job `stopped`, YES → job `done`.
- UI files served locally: index/bridge.js/fonts.css/font files all
  HTTP 200; zero `fonts.googleapis` references remain; CORS header
  answered for the localhost origin.
- Worker `/health` live: `{"ok":true,"service":"pc-agent-office"}`.

NOT verified here:
- **Tauri/Rust build**: no Rust/Cargo in this VM, so `lib.rs` is not
  compile-checked. First build is on the Windows laptop. No Windows
  EXE claim until then.
- **Screenshot**: no browser engine in this VM (Chrome headless capture
  blocked by policy, no Playwright/Firefox), so `screenshots/` is empty
  and the rendered view still needs the laptop visual check.
- Real quota/command/mic/remote round trips need the OWNER_TOKEN and
  the laptop's mic/Windows hands — untested end to end.

## Phase 3 — standalone installer + hardening (2026-12-12)

- Backend is frozen with PyInstaller (`backend/pc-agent-backend.spec`)
  into a onefile sidecar, bundled via Tauri `externalBin`
  (`src-tauri/binaries/pc-agent-backend-x86_64-pc-windows-msvc.exe`,
  built by `scripts/build_sidecar.py` / CI). Installed app needs **no
  Python/Node/Rust**. Debug builds only fall back to `python bridge.py`.
- Shell generates a per-launch token, sidecar binds a free port and
  announces `PC_AGENT_BRIDGE_READY {"port":…}` on stdout; UI receives
  `{port, token}` via the `get_bridge_info` Tauri command. Crash →
  OFFLINE with honest error; exit → sidecar process tree killed.
- NSIS-only, per-user install, WebView2 `downloadBootstrapper`
  (silent). Settings/state in `%APPDATA%\PC Agent` survive
  upgrade/uninstall. Browser automation uses installed Edge
  (`channel="msedge"`), no Playwright browser download.
- Security hardening + audit: `docs/SECURITY_AUDIT.md`. Tests:
  `docs/TEST_REPORT.md` (23 unittest tests). CI:
  `.github/workflows/windows-build.yml` (tests → sidecar → NSIS →
  SHA256 → silent-install smoke → artifact). Clean Windows VM test and
  Worker-source review remain outstanding — see TEST_REPORT.md.
