// PC Agent — Tauri v2 desktop shell.
//
// Production: spawns the bundled PyInstaller sidecar
// (pc-agent-backend.exe, Tauri externalBin, installed next to this exe).
// The end user's PC needs NO Python/Node/Rust. The shell generates a
// per-launch secret token, asks the sidecar for a free port
// (PC_AGENT_BRIDGE_PORT=0), reads its PC_AGENT_BRIDGE_READY stdout line,
// and hands {port, token} to the UI via the get_bridge_info command.
// The sidecar is killed when the app exits; if it crashes, the UI shows
// OFFLINE with an honest error instead of fake readings.
//
// Dev only (debug builds): if the sidecar binary is absent, falls back to
// `python backend/bridge.py` so `npm run dev` works without freezing.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::Manager;

#[derive(Clone, serde::Serialize)]
struct BridgeInfo {
    port: Option<u16>,
    token: String,
    error: Option<String>,
}

struct BridgeState {
    child: Mutex<Option<Child>>,
    info: Mutex<BridgeInfo>,
    // Backend crash par khud dobara uthanay ki koshishen (hadd ke
    // andar), aur jaan boojh kar band kiya gaya ho to restart nahi.
    restarts: Mutex<u32>,
    stopping: Mutex<bool>,
}

// Overlay heartbeat: indicator page har poll par heartbeat bhejti hai.
// Page crash/hang ho jaye to watchdog overlay hata deta hai taake user
// band screen ke peeche phansa na rahe.
struct IndicatorState {
    last_heartbeat: Mutex<std::time::Instant>,
}

#[tauri::command]
fn get_bridge_info(state: tauri::State<'_, BridgeState>) -> BridgeInfo {
    state.info.lock().unwrap().clone()
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("OS random source unavailable");
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn sidecar_path() -> Option<PathBuf> {
    // Installed layout: externalBin lands next to the main executable
    // (target-triple suffix stripped by Tauri).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in ["pc-agent-backend.exe", "pc-agent-backend"] {
                let candidate = dir.join(name);
                if candidate.exists() {
                    return Some(candidate);
                }
            }
        }
    }
    // Dev layout: src-tauri/binaries/pc-agent-backend-<triple>.exe
    let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");
    if let Ok(entries) = std::fs::read_dir(&dev_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("pc-agent-backend") {
                return Some(entry.path());
            }
        }
    }
    None
}

fn spawn_backend(token: &str) -> Result<Child, String> {
    let mut command;
    if let Some(sidecar) = sidecar_path() {
        command = Command::new(sidecar);
    } else if cfg!(debug_assertions) {
        // Dev fallback only — never in the shipped installer.
        let script = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("backend")
            .join("bridge.py");
        if !script.exists() {
            return Err("Backend sidecar is missing from this installation.".into());
        }
        command = Command::new("python");
        command.arg(&script);
    } else {
        return Err("Backend sidecar is missing from this installation.".into());
    }
    command
        .env("PC_AGENT_BRIDGE_PORT", "0") // free port, announced on stdout
        .env("PC_AGENT_BRIDGE_TOKEN", token)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .spawn()
        .map_err(|e| format!("Could not start the PC Agent backend: {}", e))
}

fn watch_backend(app: tauri::AppHandle, mut child: Child) {
    // Parse the ready handshake, then watch for crashes.
    if let Some(stdout) = child.stdout.take() {
        let app2 = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Some(json) = line.strip_prefix("PC_AGENT_BRIDGE_READY ") {
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(json) {
                        if let Some(port) = value.get("port").and_then(|p| p.as_u64()) {
                            if let Some(state) = app2.try_state::<BridgeState>() {
                                let mut info = state.info.lock().unwrap();
                                info.port = Some(port as u16);
                                info.error = None;
                            }
                        }
                    }
                }
            }
        });
    }
    // Stderr phenko mat: backend giray to aakhri wajah UI tak
    // pahunchni chahiye, sirf generic OFFLINE nahi (2026-12-13).
    let stderr_tail = std::sync::Arc::new(Mutex::new(String::new()));
    if let Some(stderr) = child.stderr.take() {
        let tail = stderr_tail.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let line = line.trim().to_string();
                if !line.is_empty() {
                    *tail.lock().unwrap() = line.chars().take(300).collect();
                }
            }
        });
    }
    if let Some(state) = app.try_state::<BridgeState>() {
        *state.stopping.lock().unwrap() = false;
    }
    if let Some(state) = app.try_state::<BridgeState>() {
        *state.child.lock().unwrap() = Some(child);
    }
    // Crash monitor: if the sidecar exits while the app is open, surface it.
    let app3 = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let Some(state) = app3.try_state::<BridgeState>() else {
            return;
        };
        let mut guard = state.child.lock().unwrap();
        match guard.as_mut() {
            Some(child) => match child.try_wait() {
                Ok(Some(status)) => {
                    *guard = None;
                    drop(guard);
                    let tail = stderr_tail.lock().unwrap().clone();
                    let stopping = *state.stopping.lock().unwrap();
                    let mut restarts = state.restarts.lock().unwrap();
                    if !stopping && *restarts < 3 {
                        // Crash par app hamesha ke liye OFFLINE na
                        // rahe: backend khud dobara uthao (zyada se
                        // zyada 3 dafa), UI rediscover se jud jayegi.
                        *restarts += 1;
                        let attempt = *restarts;
                        drop(restarts);
                        {
                            let mut info = state.info.lock().unwrap();
                            info.port = None;
                            info.error = Some(format!(
                                "Backend band ho gaya ({}), dobara start kar raha hoon (koshish {}/3). {}",
                                status, attempt, tail
                            ));
                        }
                        std::thread::sleep(std::time::Duration::from_secs(1));
                        let token = state.info.lock().unwrap().token.clone();
                        match spawn_backend(&token) {
                            Ok(new_child) => watch_backend(app3.clone(), new_child),
                            Err(message) => {
                                state.info.lock().unwrap().error = Some(message);
                            }
                        }
                        return;
                    }
                    let mut info = state.info.lock().unwrap();
                    info.port = None;
                    info.error = Some(format!(
                        "Backend band ho gaya ({}). {} App band karke dobara kholo.",
                        status, tail
                    ));
                    return;
                }
                Ok(None) => {}
                Err(_) => return,
            },
            None => return, // shutting down normally
        }
    });
}

fn stop_backend(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<BridgeState>() {
        *state.stopping.lock().unwrap() = true;
        if let Ok(mut guard) = state.child.lock() {
            if let Some(mut child) = guard.take() {
                // Onefile sidecar: kill the process tree so no orphan
                // bootloader child keeps the port.
                #[cfg(windows)]
                {
                    let _ = Command::new("taskkill")
                        .args(["/PID", &child.id().to_string(), "/T", "/F"])
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .status();
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}


// ---- Auto-update (Tauri updater) ----
// Frontend is plain HTML (no bundler), so update check/install run here
// in Rust and the UI calls these commands via __TAURI__.core.invoke.
// Progress is emitted as "update-progress" events {downloaded,total}.
use tauri::Emitter;
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, serde::Serialize)]
struct UpdateInfo {
    available: bool,
    version: Option<String>,
    notes: Option<String>,
    current: String,
}

#[tauri::command]
async fn check_for_update(app: tauri::AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        Some(update) => Ok(UpdateInfo {
            available: true,
            version: Some(update.version.clone()),
            notes: update.body.clone(),
            current,
        }),
        None => Ok(UpdateInfo { available: false, version: None, notes: None, current }),
    }
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = updater
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Koi update available nahi hai".to_string())?;
    let app2 = app.clone();
    let mut downloaded: u64 = 0;
    // Download pehle, install baad mein — alag alag. Pehle
    // download_and_install tha aur stop_backend us ke BAAD chalta tha,
    // lekin Windows par installer download_and_install ke andar hi
    // chal jata hai: chalti hui pc-agent-backend.exe file lock kar
    // deti thi aur installer "Error opening file for writing" par
    // ruk jata tha (2026-12-13). Ab package download + verify honay
    // ke baad, installer chalanay se pehle backend band hota hai.
    // Download fail ho to backend chalta rehta hai, app tooti nahi.
    let bytes = update
        .download(
            move |chunk, total| {
                downloaded += chunk as u64;
                let _ = app2.emit(
                    "update-progress",
                    serde_json::json!({ "downloaded": downloaded, "total": total }),
                );
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    stop_backend(&app);
    if let Err(e) = update.install(&bytes) {
        // Install na ho saka to backend dobara chala do, warna app
        // baghair backend ke khuli reh jayegi.
        if let Some(state) = app.try_state::<BridgeState>() {
            let token = state.info.lock().unwrap().token.clone();
            match spawn_backend(&token) {
                Ok(child) => watch_backend(app.clone(), child),
                Err(message) => {
                    state.info.lock().unwrap().error = Some(message);
                }
            }
        }
        return Err(e.to_string());
    }
    // Windows par install() installer chala kar app khud band kar
    // deta hai; restart doosray platforms ke liye hai.
    app.restart();
}


// ---- Exclusive-control overlay ("Agent kaam kar raha hai") ----
// A second, transparent, always-on-top window (src/indicator.html).
// Mode "full": covers the primary monitor so the user's ordinary
// clicks land on the overlay instead of the app underneath, and it
// takes focus so ordinary typing stops there too; only the pill's
// "Control mujhe do" button or Esc hands control back (the overlay
// page stops the job through the bridge). Mode "pill": shrinks to the
// bottom pill while the agent waits for approval, so the user can
// still click Approve/Reject in the main app. The overlay is
// content-protected, so agent screenshots do not include it. The
// backend briefly makes it click-through around the agent's own GUI
// steps (backend/control_overlay.py). It can never lock the user
// out: button/Esc always work, it hides itself when no job is
// active, and closing it just hides it.
#[tauri::command]
fn show_indicator(app: tauri::AppHandle, mode: String) -> Result<(), String> {
    let window = app
        .get_webview_window("indicator")
        .ok_or_else(|| "indicator window missing".to_string())?;
    let monitor = window
        .primary_monitor()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "no monitor".to_string())?;
    let mpos = *monitor.position();
    let msize = *monitor.size();
    let scale = monitor.scale_factor();
    window
        .set_always_on_top(true)
        .map_err(|e| e.to_string())?;
    if mode == "pill" {
        let w = (620.0 * scale) as u32;
        let h = (110.0 * scale) as u32;
        window
            .set_size(tauri::PhysicalSize::new(w, h))
            .map_err(|e| e.to_string())?;
        window
            .set_position(tauri::PhysicalPosition::new(
                mpos.x + (msize.width.saturating_sub(w) / 2) as i32,
                mpos.y + msize.height.saturating_sub(h + (12.0 * scale) as u32) as i32,
            ))
            .map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
    } else {
        // Saare monitors dhako, sirf primary nahi: doosray monitor par
        // click karke user agent ke kaam mein dakhal na de sakay.
        let (mut min_x, mut min_y) = (mpos.x, mpos.y);
        let (mut max_x, mut max_y) = (
            mpos.x + msize.width as i32,
            mpos.y + msize.height as i32,
        );
        if let Ok(monitors) = window.available_monitors() {
            for m in monitors {
                let pos = *m.position();
                let size = *m.size();
                min_x = min_x.min(pos.x);
                min_y = min_y.min(pos.y);
                max_x = max_x.max(pos.x + size.width as i32);
                max_y = max_y.max(pos.y + size.height as i32);
            }
        }
        window
            .set_size(tauri::PhysicalSize::new(
                (max_x - min_x) as u32,
                (max_y - min_y) as u32,
            ))
            .map_err(|e| e.to_string())?;
        window
            .set_position(tauri::PhysicalPosition::new(min_x, min_y))
            .map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        // Focus so the user's typing and Esc land on the overlay.
        let _ = window.set_focus();
    }
    Ok(())
}

#[tauri::command]
fn indicator_heartbeat(state: tauri::State<'_, IndicatorState>) {
    *state.last_heartbeat.lock().unwrap() = std::time::Instant::now();
}

#[tauri::command]
fn hide_indicator(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("indicator") {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---- Remote UI loader (docs/REMOTE_UI.md) ----
// Design/UI Worker se signed bundle ki surat mein aata hai taake sirf UI
// tabdeeli par bara Windows build na chalana pare. Signature hi asal
// darwaza hai: manifest par wohi minisign key lagti hai jo updater ki
// hai, private key sirf CI secret mein hai, Worker par kabhi nahi.
// Worker compromise ho jaye to woh sirf purana signed bundle ya kuch
// nahi de sakta (DoS); nakli UI nahi bhej sakta. Har failure par app
// bundled UI par rehta hai — kabhi khaali screen nahi. Indicator
// overlay kabhi remote nahi hota (whitelist mein hai hi nahi).
mod remote_ui {
    use std::borrow::Cow;
    use std::collections::BTreeMap;
    use std::io::Read as _;
    use std::path::{Path, PathBuf};
    use std::sync::OnceLock;
    use std::time::Duration;
    use tauri::Manager as _;

    pub(crate) const SCHEME: &str = "pcui";
    const UI_BASE: &str = "https://pc-agent-office.pcagent-qudoos-4827.workers.dev/ui";
    // Wohi minisign public key jo tauri.conf.json ke
    // plugins.updater.pubkey mein hai (base64-wrapped minisign.pub
    // file). Dono hamesha aik saath badlo, warna remote UI chup chaap
    // bundled par gir jayega.
    const UPDATER_PUBKEY_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQ2RUNDRDcyNjZBQzM5MEUKUldRT09heG1jczNzUmcySGt0SXZTWGRJUit2dm1hWDdsNVpZTEUvazJycHRZNDNUcmtReloxUFoK";
    // Backend API version jo ye app samajhta hai; manifest ka
    // min_backend_api is se bara ho to bundle qabool nahi hoga.
    const BACKEND_API: u64 = 1;
    // Sirf ye files remote aa sakti hain (scripts/ui_bundle.py ki
    // UI_FILES se match). Fonts bundled rehte hain, indicator.html
    // kabhi remote nahi. Nayi UI file chahiye ho to pehle app release
    // mein ye whitelist barhani hogi.
    const ALLOWED_FILES: [&str; 14] = [
        "app.html", "app.css", "app.js", "index.html", "bridge.js",
        "live-call.js", "perf.js", "avatar-state.js", "avatar3d.js",
        "avatar-hologram.js", "avatar-holo3d.js", "avatar-lipsync.js",
        "avatar.css", "particle-human.js",
    ];
    // tauri.conf.json app.security.csp ka mirror — dono aik saath
    // badlo. Tauri CSP sirf bundled (tauri://) assets par lagata hai,
    // is liye pcui responses par ye header khud lagana lazmi hai,
    // warna remote JS par connect-src ki pabandi nahi hogi aur woh
    // internet par data bhej sakega. connect-src jaan boojh kar waisa
    // hi hai: sirf local backend (127.0.0.1) aur Gemini Live, Worker
    // ka origin kahin nahi. Windows par custom protocol
    // http://pcui.localhost ban jata hai, is liye woh origin bhi hai;
    // document ka apna origin 'self' se bhi cover hota hai.
    const CSP: &str = "default-src 'self' pcui: http://pcui.localhost; script-src 'self' pcui: http://pcui.localhost 'unsafe-inline'; style-src 'self' pcui: http://pcui.localhost 'unsafe-inline'; font-src 'self' pcui: http://pcui.localhost; img-src 'self' pcui: http://pcui.localhost data: blob:; connect-src 'self' pcui: http://pcui.localhost http://127.0.0.1:* wss://generativelanguage.googleapis.com";
    const MAX_MANIFEST_BYTES: u64 = 64 * 1024;
    const MAX_SIG_BYTES: u64 = 8 * 1024;
    const MAX_BUNDLE_BYTES: u64 = 5 * 1024 * 1024;
    const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
    const RECHECK: Duration = Duration::from_secs(6 * 60 * 60);

    // app-data ke andar ui/ folder; setup mein set hota hai. Protocol
    // handler setup se pehle register hota hai, is liye OnceLock: set
    // honay se pehle request aaye to sirf bundled asset milega.
    static UI_DIR: OnceLock<PathBuf> = OnceLock::new();

    fn log(msg: impl std::fmt::Display) {
        eprintln!("[remote-ui] {}", msg);
    }

    // Windows/WebView2 custom scheme ko http://<scheme>.localhost par
    // map karta hai; navigate bhi usi surat mein karna parta hai.
    fn ui_url() -> &'static str {
        if cfg!(windows) {
            "http://pcui.localhost/app.html"
        } else {
            "pcui://localhost/app.html"
        }
    }

    fn bundled_url() -> &'static str {
        if cfg!(windows) {
            "http://tauri.localhost/app.html"
        } else {
            "tauri://localhost/app.html"
        }
    }

    #[derive(Clone, Copy, Default)]
    struct UiState {
        ui_version: u64,
        // Sab se bara version jo kabhi dekha/install kiya. Is se purana
        // signed bundle bhi qabool nahi (rollback attack rokne ke liye).
        highest_seen: u64,
    }

    fn read_state(ui_dir: &Path) -> UiState {
        let Ok(text) = std::fs::read_to_string(ui_dir.join("state.json")) else {
            return UiState::default();
        };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
            return UiState::default();
        };
        UiState {
            ui_version: value.get("ui_version").and_then(|v| v.as_u64()).unwrap_or(0),
            highest_seen: value
                .get("highest_seen")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
        }
    }

    fn write_state(ui_dir: &Path, state: UiState) -> Result<(), String> {
        std::fs::create_dir_all(ui_dir).map_err(|e| e.to_string())?;
        let body = serde_json::json!({
            "ui_version": state.ui_version,
            "highest_seen": state.highest_seen,
        })
        .to_string();
        let tmp = ui_dir.join("state.json.tmp");
        std::fs::write(&tmp, body).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, ui_dir.join("state.json")).map_err(|e| e.to_string())
    }

    fn sha256_hex(data: &[u8]) -> String {
        use sha2::Digest as _;
        sha2::Sha256::digest(data)
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect()
    }

    // "0.2.3" jaisi saada semver compare; suffix (-beta waghera) ignore.
    fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
        let core = text.trim().split('-').next()?;
        let mut parts = [0u64; 3];
        for (i, part) in core.split('.').enumerate() {
            if i >= 3 {
                return None;
            }
            parts[i] = part.parse().ok()?;
        }
        Some((parts[0], parts[1], parts[2]))
    }

    fn app_version() -> (u64, u64, u64) {
        parse_version(env!("CARGO_PKG_VERSION")).unwrap_or((0, 0, 0))
    }

    // Tauri pubkey/signature base64-wrapped minisign file hoti hai;
    // raw minisign text bhi qabool hai.
    fn unwrap_minisign(text: &str) -> Option<String> {
        let trimmed = text.trim();
        if trimmed.contains("untrusted comment") {
            return Some(trimmed.to_string());
        }
        use base64::Engine as _;
        let compact: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(compact)
            .ok()?;
        String::from_utf8(bytes).ok()
    }

    fn verify_manifest(manifest: &[u8], sig_text: &str) -> Result<(), String> {
        let pubkey_text =
            unwrap_minisign(UPDATER_PUBKEY_B64).ok_or("updater pubkey decode nahi hua")?;
        let public_key = minisign_verify::PublicKey::decode(&pubkey_text)
            .map_err(|e| format!("pubkey decode: {:?}", e))?;
        let sig_unwrapped =
            unwrap_minisign(sig_text).ok_or("signature decode nahi hua")?;
        let signature = minisign_verify::Signature::decode(&sig_unwrapped)
            .map_err(|e| format!("signature decode: {:?}", e))?;
        // false = legacy (non-prehashed) signature qabool nahi; Tauri
        // signer aur naya minisign dono prehashed sign karte hain.
        public_key
            .verify(manifest, &signature, false)
            .map_err(|e| format!("signature verify fail: {:?}", e))
    }

    fn fetch(url: &str, max_bytes: u64) -> Result<Vec<u8>, String> {
        let response = ureq::get(url)
            .timeout(Duration::from_secs(20))
            .set("User-Agent", concat!("PC-Agent/", env!("CARGO_PKG_VERSION")))
            .call()
            .map_err(|e| format!("GET {}: {}", url, e))?;
        let mut bytes = Vec::new();
        response
            .into_reader()
            .take(max_bytes + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("GET {} read: {}", url, e))?;
        if bytes.len() as u64 > max_bytes {
            return Err(format!("GET {}: size limit se bara", url));
        }
        Ok(bytes)
    }
    fn manifest_files(
        manifest: &serde_json::Value,
    ) -> Result<&serde_json::Map<String, serde_json::Value>, String> {
        let files = manifest
            .get("files")
            .and_then(|f| f.as_object())
            .ok_or("manifest.files missing")?;
        if !files.contains_key("app.html") {
            return Err("manifest mein app.html nahi".into());
        }
        for name in files.keys() {
            if !ALLOWED_FILES.contains(&name.as_str()) {
                return Err(format!("manifest mein mana file: {}", name));
            }
        }
        Ok(files)
    }

    // Manifest ki bunyadi shartein (schema/version gates alag hain).
    // Wapas ui_version deta hai.
    fn check_manifest_basics(manifest: &serde_json::Value) -> Result<u64, String> {
        if manifest.get("schema").and_then(|v| v.as_u64()) != Some(1) {
            return Err("manifest schema pehchana nahi gaya".into());
        }
        let ui_version = manifest
            .get("ui_version")
            .and_then(|v| v.as_u64())
            .filter(|v| *v >= 1)
            .ok_or("manifest ui_version ghalat")?;
        let min_app = manifest
            .get("min_app_version")
            .and_then(|v| v.as_str())
            .and_then(parse_version)
            .ok_or("manifest min_app_version ghalat")?;
        if min_app > app_version() {
            return Err(format!(
                "UI v{} ko app {} chahiye, ye app {} hai",
                ui_version,
                manifest
                    .get("min_app_version")
                    .and_then(|v| v.as_str())
                    .unwrap_or("?"),
                env!("CARGO_PKG_VERSION")
            ));
        }
        let min_backend = manifest
            .get("min_backend_api")
            .and_then(|v| v.as_u64())
            .ok_or("manifest min_backend_api ghalat")?;
        if min_backend > BACKEND_API {
            return Err(format!(
                "UI v{} ko backend API {} chahiye, ye {} hai",
                ui_version, min_backend, BACKEND_API
            ));
        }
        manifest_files(manifest)?;
        Ok(ui_version)
    }

    fn file_matches(data: &[u8], meta: &serde_json::Value) -> bool {
        meta.get("size").and_then(|v| v.as_u64()) == Some(data.len() as u64)
            && meta.get("sha256").and_then(|v| v.as_str()) == Some(sha256_hex(data).as_str())
    }

    // Cached bundle (ui/current) tab hi valid hai jab us ke manifest ki
    // signature bhi verify ho aur har file ka hash/size match kare.
    // Local tamper ya adhoora install => None => bundled UI.
    fn validate_current(ui_dir: &Path) -> Option<u64> {
        let current = ui_dir.join("current");
        let manifest_bytes = std::fs::read(current.join("manifest.json")).ok()?;
        let sig_text = std::fs::read_to_string(current.join("manifest.json.sig")).ok()?;
        verify_manifest(&manifest_bytes, &sig_text).ok()?;
        let manifest: serde_json::Value = serde_json::from_slice(&manifest_bytes).ok()?;
        if manifest.get("disabled").and_then(|v| v.as_bool()) == Some(true) {
            return None;
        }
        let ui_version = check_manifest_basics(&manifest).ok()?;
        // Rollback: highest_seen se purana cache qabool nahi.
        if ui_version < read_state(ui_dir).highest_seen {
            return None;
        }
        for (name, meta) in manifest_files(&manifest).ok()? {
            let data = std::fs::read(current.join(name)).ok()?;
            if !file_matches(&data, meta) {
                return None;
            }
        }
        Some(ui_version)
    }

    fn unzip_verify(
        bundle: &[u8],
        manifest: &serde_json::Value,
    ) -> Result<Vec<(String, Vec<u8>)>, String> {
        let files = manifest_files(manifest)?;
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bundle))
            .map_err(|e| format!("bundle zip kharab: {}", e))?;
        if archive.len() != files.len() {
            return Err("bundle files ki tadaad manifest se match nahi".into());
        }
        let mut seen: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| format!("bundle entry: {}", e))?;
            let name = entry.name().to_string();
            // Whitelist hi path-traversal ka jawab hai: sirf yehi naam,
            // koi slash/dotdot/indicator/extra file nahi.
            if !ALLOWED_FILES.contains(&name.as_str()) {
                return Err(format!("bundle mein mana file: {}", name));
            }
            if seen.contains_key(&name) {
                return Err(format!("bundle mein duplicate file: {}", name));
            }
            if entry.size() > MAX_FILE_BYTES {
                return Err(format!("{} size limit se bari", name));
            }
            let mut data = Vec::new();
            entry
                .by_ref()
                .take(MAX_FILE_BYTES + 1)
                .read_to_end(&mut data)
                .map_err(|e| format!("{} read: {}", name, e))?;
            let meta = files.get(&name).ok_or("manifest file missing")?;
            if !file_matches(&data, meta) {
                return Err(format!("{} hash/size match nahi hua", name));
            }
            seen.insert(name, data);
        }
        if seen.len() != files.len() {
            return Err("bundle files manifest se match nahi".into());
        }
        Ok(seen.into_iter().collect())
    }

    // staging mein likho, phir current->previous, staging->current.
    // Windows par directory rename existing target par fail hota hai,
    // is liye pehle target hatana parta hai; ye bilkul atomic nahi,
    // lekin beech mein crash ho to validate_current fail hoga aur app
    // bundled UI par gir jayega (khaali screen kabhi nahi).
    fn install(
        ui_dir: &Path,
        files: &[(String, Vec<u8>)],
        manifest_bytes: &[u8],
        sig_bytes: &[u8],
    ) -> Result<(), String> {
        let staging = ui_dir.join("staging");
        let current = ui_dir.join("current");
        let previous = ui_dir.join("previous");
        let _ = std::fs::remove_dir_all(&staging);
        std::fs::create_dir_all(&staging).map_err(|e| e.to_string())?;
        for (name, data) in files {
            std::fs::write(staging.join(name), data).map_err(|e| e.to_string())?;
        }
        // Manifest+signature bundle ke saath travel karte hain taake
        // startup par cache ki signature dobara verify ho sakay.
        std::fs::write(staging.join("manifest.json"), manifest_bytes)
            .map_err(|e| e.to_string())?;
        std::fs::write(staging.join("manifest.json.sig"), sig_bytes)
            .map_err(|e| e.to_string())?;
        let _ = std::fs::remove_dir_all(&previous);
        if current.exists() {
            std::fs::rename(&current, &previous).map_err(|e| e.to_string())?;
        }
        if let Err(e) = std::fs::rename(&staging, &current) {
            // Purana wapas lao taake app ke paas kuch to ho.
            let _ = std::fs::rename(&previous, &current);
            return Err(e.to_string());
        }
        Ok(())
    }

    fn navigate_main(app: &tauri::AppHandle, url: &str) {
        let Some(window) = app.get_webview_window("main") else {
            log("main window nahi mili, navigate skip");
            return;
        };
        match url::Url::parse(url) {
            Ok(parsed) => {
                if let Err(e) = window.navigate(parsed) {
                    log(format!("navigate {} fail: {}", url, e));
                }
            }
            Err(e) => log(format!("url parse {}: {}", url, e)),
        }
    }

    fn window_on_pcui(app: &tauri::AppHandle) -> bool {
        app.get_webview_window("main")
            .and_then(|w| w.url().ok())
            .map(|u| u.scheme() == SCHEME || u.host_str() == Some("pcui.localhost"))
            .unwrap_or(false)
    }

    fn check_inner(app: &tauri::AppHandle, ui_dir: &Path) -> Result<(), String> {
        let manifest_bytes = fetch(&format!("{}/manifest.json", UI_BASE), MAX_MANIFEST_BYTES)?;
        let sig_bytes = fetch(&format!("{}/manifest.json.sig", UI_BASE), MAX_SIG_BYTES)?;
        let sig_text =
            String::from_utf8(sig_bytes.clone()).map_err(|_| "signature text nahi")?;
        // Signature exact manifest bytes par; is ke baghair kuch qabool nahi.
        verify_manifest(&manifest_bytes, &sig_text)?;
        let manifest: serde_json::Value =
            serde_json::from_slice(&manifest_bytes).map_err(|e| format!("manifest JSON: {}", e))?;
        let ui_version = check_manifest_basics(&manifest)?;
        let state = read_state(ui_dir);

        if manifest.get("disabled").and_then(|v| v.as_bool()) == Some(true) {
            // Signed kill switch. Purana replay kiya gaya kill switch
            // (highest_seen se peeche) ignore hota hai taake Worker
            // compromise naya UI wapas na kheench sakay. Dobara enable
            // karne ke liye is se bara ui_version publish karna hoga.
            if ui_version < state.highest_seen {
                log(format!("purana kill switch v{} ignore", ui_version));
                return Ok(());
            }
            log(format!("kill switch v{}: cached UI saaf, bundled par wapas", ui_version));
            let _ = std::fs::remove_dir_all(ui_dir.join("current"));
            let _ = std::fs::remove_dir_all(ui_dir.join("previous"));
            write_state(
                ui_dir,
                UiState {
                    ui_version: 0,
                    highest_seen: state.highest_seen.max(ui_version),
                },
            )?;
            if window_on_pcui(app) {
                navigate_main(app, bundled_url());
            }
            return Ok(());
        }

        if ui_version <= state.highest_seen || ui_version <= state.ui_version {
            log(format!("UI v{} pehle se hai, naya kuch nahi", ui_version));
            return Ok(());
        }

        let bundle_meta = manifest.get("bundle").ok_or("manifest.bundle missing")?;
        let want_sha = bundle_meta
            .get("sha256")
            .and_then(|v| v.as_str())
            .ok_or("manifest bundle.sha256 missing")?;
        if let Some(size) = bundle_meta.get("size").and_then(|v| v.as_u64()) {
            if size > MAX_BUNDLE_BYTES {
                return Err("bundle size limit se bara".into());
            }
        }
        // bundle.url sirf usi Worker ke /ui/ ke neeche qabool hai,
        // signed honay ke bawajood kahin aur nahi bheja jayega.
        let bundle_url = bundle_meta
            .get("url")
            .and_then(|v| v.as_str())
            .filter(|u| u.starts_with(&format!("{}/", UI_BASE)))
            .map(|u| u.to_string())
            .unwrap_or_else(|| format!("{}/{}/bundle.zip", UI_BASE, ui_version));
        let bundle = fetch(&bundle_url, MAX_BUNDLE_BYTES)?;
        if sha256_hex(&bundle) != want_sha {
            return Err("bundle hash match nahi hua".into());
        }
        if let Some(size) = bundle_meta.get("size").and_then(|v| v.as_u64()) {
            if bundle.len() as u64 != size {
                return Err("bundle size match nahi hua".into());
            }
        }
        let files = unzip_verify(&bundle, &manifest)?;
        install(ui_dir, &files, &manifest_bytes, &sig_bytes)?;
        write_state(
            ui_dir,
            UiState {
                ui_version,
                highest_seen: state.highest_seen.max(ui_version),
            },
        )?;
        log(format!("UI v{} install ho gaya", ui_version));
        // Limitation: naya UI foran navigate kar deta hai, chahe chat/
        // call chal rahi ho. Aagay idle honay par ya user se pooch kar
        // reload karna behtar hoga.
        navigate_main(app, ui_url());
        Ok(())
    }

    fn check_once(app: &tauri::AppHandle, ui_dir: &Path) {
        if let Err(e) = check_inner(app, ui_dir) {
            // Har failure par maujooda (cached ya bundled) UI chalta
            // rehta hai; sirf log hota hai.
            log(format!("update check fail, maujooda UI barqarar: {}", e));
        }
    }
    fn mime_for(path: &str) -> &'static str {
        if path.ends_with(".html") {
            "text/html; charset=utf-8"
        } else if path.ends_with(".js") {
            "text/javascript; charset=utf-8"
        } else if path.ends_with(".css") {
            "text/css; charset=utf-8"
        } else if path.ends_with(".glb") {
            "model/gltf-binary"
        } else if path.ends_with(".ttf") {
            "font/ttf"
        } else {
            "application/octet-stream"
        }
    }

    fn response(status: u16, mime: &str, body: Vec<u8>) -> tauri::http::Response<Cow<'static, [u8]>> {
        tauri::http::Response::builder()
            .status(status)
            .header("Content-Type", mime)
            .header("Content-Security-Policy", CSP)
            .header("Cache-Control", "no-store")
            .body(Cow::Owned(body))
            .unwrap_or_else(|_| tauri::http::Response::new(Cow::Owned(Vec::new())))
    }

    // Cached file tab hi serve hoti hai jab woh stored manifest ke
    // hash/size se match kare (manifest ki signature startup/install
    // par verify hoti hai). Warna bundled asset.
    fn read_verified_cache_file(ui_dir: &Path, name: &str) -> Option<Vec<u8>> {
        let current = ui_dir.join("current");
        let manifest_bytes = std::fs::read(current.join("manifest.json")).ok()?;
        let manifest: serde_json::Value = serde_json::from_slice(&manifest_bytes).ok()?;
        let meta = manifest.get("files")?.get(name)?;
        let data = std::fs::read(current.join(name)).ok()?;
        if file_matches(&data, meta) {
            Some(data)
        } else {
            None
        }
    }

    fn is_font_path(path: &str) -> bool {
        // fonts.css bundled fonts ko fonts/<name>.ttf se mangta hai.
        let Some(rest) = path.strip_prefix("fonts/") else {
            return false;
        };
        let Some(stem) = rest.strip_suffix(".ttf") else {
            return false;
        };
        !stem.is_empty()
            && stem
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    }

    // pcui:// protocol handler. Sirf whitelist files cache se, fonts
    // aur missing files bundled assets se, baaki sab 404.
    // indicator.html whitelist mein nahi, is liye yahan se kabhi nahi
    // milta; overlay hamesha bundled tauri:// se load hota hai.
    pub(crate) fn handle(
        app: &tauri::AppHandle,
        request: tauri::http::Request<Vec<u8>>,
    ) -> tauri::http::Response<Cow<'static, [u8]>> {
        let raw_path = request.uri().path().to_string();
        let trimmed = raw_path.trim_start_matches('/');
        let path = if trimmed.is_empty() { "app.html" } else { trimmed };
        if path.contains('%') || path.contains('\\') || path.contains("..") {
            return response(404, "text/plain; charset=utf-8", b"not found".to_vec());
        }
        if ALLOWED_FILES.contains(&path) {
            if let Some(ui_dir) = UI_DIR.get() {
                if let Some(bytes) = read_verified_cache_file(ui_dir, path) {
                    return response(200, mime_for(path), bytes);
                }
            }
        } else if !is_font_path(path)
            && !path.starts_with("vendor/")
            && !path.starts_with("assets/avatar/")
            && path != "fonts.css"
        {
            return response(404, "text/plain; charset=utf-8", b"not found".to_vec());
        }
        // Bundled fallback (fonts hamesha yahin se).
        let asset = app
            .asset_resolver()
            .get(format!("/{}", path))
            .or_else(|| app.asset_resolver().get(path.to_string()));
        match asset {
            Some(asset) => response(200, mime_for(path), asset.bytes.to_vec()),
            None => response(404, "text/plain; charset=utf-8", b"not found".to_vec()),
        }
    }

    // Setup se bulaya jata hai. Valid cache ho to main window pcui par
    // navigate hoti hai, warna bundled index.html hi rehta hai (jo
    // window pehle se load kar rahi hai). Background thread foran aur
    // phir har 6 ghantay mein naya signed UI check karta hai.
    pub(crate) fn start(app: &tauri::AppHandle) {
        let ui_dir = match app.path().app_data_dir() {
            Ok(dir) => dir.join("ui"),
            Err(e) => {
                log(format!("app data dir nahi mila, remote UI band: {}", e));
                return;
            }
        };
        if let Err(e) = std::fs::create_dir_all(&ui_dir) {
            log(format!("ui dir nahi bana, remote UI band: {}", e));
            return;
        }
        let _ = UI_DIR.set(ui_dir.clone());
        if let Some(version) = validate_current(&ui_dir) {
            // Crash ke baad state peeche reh gaya ho to theek kar do.
            let state = read_state(&ui_dir);
            if state.ui_version != version || state.highest_seen < version {
                let _ = write_state(
                    &ui_dir,
                    UiState {
                        ui_version: version,
                        highest_seen: state.highest_seen.max(version),
                    },
                );
            }
            log(format!("cached UI v{} valid hai, pcui par ja rahe hain", version));
            navigate_main(app, ui_url());
        } else {
            log("valid cached UI nahi, bundled UI chalega");
        }
        let app = app.clone();
        std::thread::spawn(move || {
            // Setup wali navigate kisi race mein reh gayi ho to aik
            // martaba phir koshish; us ke baad sirf naya install ya
            // kill switch hi navigate karega.
            std::thread::sleep(Duration::from_secs(1));
            if !window_on_pcui(&app) && validate_current(&ui_dir).is_some() {
                navigate_main(&app, ui_url());
            }
            loop {
                check_once(&app, &ui_dir);
                std::thread::sleep(RECHECK);
            }
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let token = random_token();
    tauri::Builder::default()
        // Call "permission denied" defect: WebView2 bina
        // PermissionRequested handler ke getUserMedia ko khamoshi se
        // deny kar deta hai, Windows mic privacy on ho tab bhi.
        // Sirf apni main window, sirf apne origins (bundled
        // tauri.localhost / signed remote pcui.localhost), sirf
        // microphone allow hai. Camera/location waghera Default,
        // yani WebView2 ka apna rawaiya. Windows privacy setting
        // phir bhi asal darwaza hai: woh band ho to mic nahi milega
        // aur UI Roman Urdu rehnumai dikhayegi.
        .on_permission_request(|webview, kind| {
            use tauri::webview::{PermissionKind, PermissionResponse};
            let own_origin = webview.url().map(|url| {
                matches!(url.scheme(), "tauri" | "pcui")
                    || matches!(
                        url.host_str(),
                        Some("tauri.localhost") | Some("pcui.localhost")
                    )
            }).unwrap_or(false);
            if webview.label() == "main"
                && own_origin
                && matches!(kind, PermissionKind::Microphone)
            {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Default
            }
        })
        .manage(BridgeState {
            child: Mutex::new(None),
            info: Mutex::new(BridgeInfo {
                port: None,
                token: token.clone(),
                error: None,
            }),
            restarts: Mutex::new(0),
            stopping: Mutex::new(false),
        })
        .manage(IndicatorState {
            last_heartbeat: Mutex::new(std::time::Instant::now()),
        })
        // Remote UI (docs/REMOTE_UI.md): pcui:// cached signed UI
        // serve karta hai, bundled fallback ke saath. Custom protocol
        // origin Tauri ke liye local hai, is liye capabilities mein
        // remote urls ki zaroorat nahi; signed UI ko bundled UI jitna
        // hi ikhtiyar milta hai, is liye signature hi darwaza hai.
        .register_uri_scheme_protocol(remote_ui::SCHEME, |ctx, request| {
            remote_ui::handle(ctx.app_handle(), request)
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![get_bridge_info, check_for_update, install_update, show_indicator, hide_indicator, indicator_heartbeat])
        .setup(move |app| {
            // Main window pehle bundled index.html load karti hai;
            // valid cached remote UI ho to ye pcui par le jayega aur
            // background mein naya signed UI check karega.
            remote_ui::start(app.handle());
            if let Some(indicator) = app.get_webview_window("indicator") {
                // Agent screenshots must not include the overlay.
                let _ = indicator.set_content_protected(true);
                // Closing the overlay only hides it; it must exist for
                // the next task and never take the app down with it.
                let indicator2 = indicator.clone();
                indicator.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = indicator2.hide();
                    }
                });
            }
            // Overlay watchdog: page heartbeat ruk jaye (crash/hang)
            // aur overlay nazar aa raha ho to 6 second baad hata do.
            {
                let handle = app.handle().clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    let stale = handle
                        .try_state::<IndicatorState>()
                        .map(|st| {
                            st.last_heartbeat.lock().unwrap().elapsed()
                                > std::time::Duration::from_secs(6)
                        })
                        .unwrap_or(false);
                    if stale {
                        if let Some(w) = handle.get_webview_window("indicator") {
                            if w.is_visible().unwrap_or(false) {
                                let _ = w.hide();
                            }
                        }
                    }
                });
            }
            match spawn_backend(&token) {
                Ok(child) => watch_backend(app.handle().clone(), child),
                Err(message) => {
                    if let Some(state) = app.try_state::<BridgeState>() {
                        state.info.lock().unwrap().error = Some(message);
                    }
                }
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building PC Agent")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                stop_backend(app_handle);
            }
        });
}
