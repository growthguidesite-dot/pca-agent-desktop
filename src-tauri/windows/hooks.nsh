; PC Agent NSIS installer hooks (Tauri v2 installerHooks).
;
; Masla (2026-12-13, v0.2.3 manual install): purani PC Agent app aur
; us ka backend sidecar (pc-agent-backend.exe) chal rahe thay, is liye
; Windows ne file lock kar di aur installer ne kaha:
;   "Error opening file for writing: ...\PC Agent\pc-agent-backend.exe"
; Abort / Retry / Ignore. Tauri ka default NSIS template chalti hui
; app/sidecar ko khud band nahi karta.
;
; Fix: files copy honay se PEHLE (NSIS_HOOK_PREINSTALL) aur uninstall
; se pehle (NSIS_HOOK_PREUNINSTALL) sirf PC Agent ki apni do
; processes band karo:
;   1. "PC Agent.exe" ko pehle narmi se band honay ko kaho
;      (CloseMainWindow) taake app apna backend khud saaf band kare.
;   2. Thora intezar, phir jo reh jaye usay force band karo.
;   3. Dobara koshish + intezar, taake Windows file lock chhor de.
; Sirf yehi do image names chhoye jatay hain, koi aur process nahi.
; User data/settings/history (%APPDATA%\PC Agent) ko haath nahi lagta.

!macro PC_AGENT_STOP_RUNNING
  DetailPrint "Closing running PC Agent..."
  ; 1) Graceful: main window band karo, app Exit par backend bhi
  ;    band kar deti hai (src-tauri/src/lib.rs stop_backend).
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process -Name 'PC Agent' -ErrorAction SilentlyContinue | ForEach-Object { [void]$$_.CloseMainWindow() }"`
  Sleep 2000
  ; 2) Force: jo reh gaya ho (app ya orphan backend), tree sameet.
  nsExec::ExecToLog 'taskkill /F /T /IM "PC Agent.exe"'
  nsExec::ExecToLog 'taskkill /F /T /IM "pc-agent-backend.exe"'
  Sleep 1500
  ; 3) Retry: PyInstaller onefile ka bootloader child kabhi dair se
  ;    band hota hai; doosri koshish file unlock pakka karti hai.
  nsExec::ExecToLog 'taskkill /F /T /IM "pc-agent-backend.exe"'
  nsExec::ExecToLog 'taskkill /F /T /IM "PC Agent.exe"'
  Sleep 1000
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro PC_AGENT_STOP_RUNNING
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro PC_AGENT_STOP_RUNNING
!macroend
