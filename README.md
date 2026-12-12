# PCA Agent Desktop

Private Windows desktop application for the owner's personal PCA Agent.

## Build on Windows

Requirements: Windows 10/11, Python 3.12+, Node.js LTS, Rust MSVC toolchain, and Microsoft C++ Build Tools.

```powershell
python -m pip install -r backend/requirements.txt
npm install
npm run build
```

Tauri produces Windows NSIS and MSI bundles under `src-tauri/target/release/bundle/`.

The current bridge launcher uses the system Python interpreter. Install backend requirements before launching the app. Node.js is needed for building, not for running the installed desktop app.

## Credentials

Configure the Worker URL and owner token in the app's Settings. Never commit tokens, API keys, .env files, or personal credentials.
