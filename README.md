# PC Agent — Web Desktop (Tauri / WebView2)

Windows desktop app: Tauri v2 shell + bundled Python backend sidecar.
**End users need no Python, Node.js, NPM, or Rust** — the NSIS installer
contains everything (WebView2 is bootstrapped by the installer if missing;
it is built into Windows 11 and current Windows 10).

## Install (end user)

Download `PC Agent_<version>_x64-setup.exe` from the GitHub Actions artifact
(or a release), verify it against `SHA256SUMS.txt`, run it. Per-user
install, no admin needed. Settings/token live in `%APPDATA%\PC Agent`
(token DPAPI-encrypted) and survive upgrade/uninstall.

First run: Settings → paste Worker URL + owner token → Save.

## Build (developer / CI)

Prerequisites on the **build** machine only: Node.js LTS, Rust stable
(MSVC), Python 3.12 x64, Microsoft C++ Build Tools.

```cmd
python scripts\decode_assets.py        :: restore fonts/icons from assets-base64\ (repo is UTF-8-only)
pip install -r backend\requirements-build.txt
python scripts\build_sidecar.py        :: PyInstaller -> src-tauri\binaries\pc-agent-backend-x86_64-pc-windows-msvc.exe
npm install
npm run build                          :: Tauri NSIS installer
```

Output: `src-tauri\target\release\bundle\nsis\*.exe` + checksum in CI.

Dev without freezing (debug builds only fall back to system Python):

```cmd
pip install -r backend\requirements.txt
npm install
npm run dev
```

Tests (any OS, stdlib only):

```cmd
python -m unittest discover -s tests -v
node --check src\bridge.js
```

## How it fits together

- `src-tauri/` — Tauri shell. Spawns the sidecar
  (`pc-agent-backend.exe`, externalBin), generates a per-launch token,
  reads the sidecar's free-port handshake, hands `{port, token}` to the
  UI, kills the sidecar tree on exit, surfaces crashes as OFFLINE.
- `backend/bridge.py` — stdlib HTTP bridge on 127.0.0.1 (free port),
  token-authenticated, rate-limited. Jobs run one by one; sensitive
  steps pause for on-screen approval; Stop actually cancels.
- `backend/pc_agent.py` / `hands.py` / `features.py` / `voice.py` —
  the agent's hands (Windows automation), with a strict action
  allowlist enforced on the desktop.
- `src/` — web UI (no build step, local fonts, offline-capable).
- Remote phone / brain / voice STT live in the Cloudflare Worker in
  `worker/` (deploy separately with wrangler; secrets via
  `wrangler secret put`, never in files). See `docs/SECURITY_AUDIT.md`.

Browser automation uses installed Microsoft Edge via Playwright
`channel="msedge"` (no browser download on a clean PC), falling back to
Playwright's Chromium if present.

See `ARCHITECTURE.md`, `docs/SECURITY_AUDIT.md`, `docs/TEST_REPORT.md`.
