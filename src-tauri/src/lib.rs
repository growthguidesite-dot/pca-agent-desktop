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
    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            for _ in BufReader::new(stderr).lines().map_while(Result::ok) {}
        });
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
                    let mut info = state.info.lock().unwrap();
                    info.port = None;
                    info.error = Some(format!(
                        "The PC Agent backend stopped unexpectedly ({}). Reopen the app.",
                        status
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
    update
        .download_and_install(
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
    // Stop the sidecar before restart so the installer can replace files
    // and no orphan backend keeps running.
    stop_backend(&app);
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let token = random_token();
    tauri::Builder::default()
        .manage(BridgeState {
            child: Mutex::new(None),
            info: Mutex::new(BridgeInfo {
                port: None,
                token: token.clone(),
                error: None,
            }),
        })
        .manage(IndicatorState {
            last_heartbeat: Mutex::new(std::time::Instant::now()),
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![get_bridge_info, check_for_update, install_update, show_indicator, hide_indicator, indicator_heartbeat])
        .setup(move |app| {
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
