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

## NOT tested here (needs Windows / CI)

- Tauri/Rust compile (`lib.rs` not compile-checked — no toolchain here;
  first compile is in GitHub Actions).
- PyInstaller sidecar build (Windows-only), NSIS installer generation.
- Silent install → launch → sidecar health → uninstall, settings
  preserved: implemented as a CI smoke step, **not yet run**.
- **Clean Windows 10/11 VM acceptance** (no Python/Node/NPM/Rust):
  not done. A GitHub runner is not a clean VM — Python/Node/WebView2
  are preinstalled there, so the WebView2 bootstrapper path and true
  clean-machine behaviour still need a fresh VM test by the owner.
- Real Worker round trips (command/quota/mic/remote) need the owner
  token + Worker; approval flow is unit-tested with fakes only.
- Windows hands (click/type/UI list/SAPI/mic/DPAPI) on a real laptop.

## Definition-of-done status

Done here: source inspection, audit + fixes, tests, sidecar/Tauri/NSIS
configuration, CI workflow, docs.
Update 2026-12-12 (later): repository access granted, source pushed to
growthguidesite-dot/pca-agent-desktop (file-by-file via Contents API —
the snapshot push's git-trees call returns 403 for this integration;
binary/large assets are base64/text chunks decoded by
scripts/decode_assets.py), Worker fixes deployed to pc-agent-office
(bindings preserved, minimal /health verified; phones must re-pair).
CI installer build + clean Windows VM test: see below / still required.

## Worker tests (added after Worker source obtained)

`node --test worker/test/worker.test.mjs` — 4 tests OK with in-memory
fake D1: minimal health + owner-token enforcement; 12-char pairing
code hashed at rest + fragment URL + header auth; approval 409 before
awaiting / single decision / atomic queue claim; hub drops forged
approval events, answers ping only. Worker deployed 2026-12-12 with owner approval; existing pairing
sessions invalidated — phone must re-pair.
GitHub repo creation via the integration failed with
`403 Resource not accessible by integration`; the owner created/
selected `pca-agent-desktop`, after which the source was pushed.
