; PC Agent NSIS installer hooks (Tauri v2 installerHooks).
;
; Masla (2026-12-13, v0.2.3 aur phir v0.2.4 manual install): purani
; PC Agent app / backend sidecar (pc-agent-backend.exe) chal raha tha,
; Windows ne file lock kar di aur installer ne kaha:
;   "Error opening file for writing: ...\PC Agent\pc-agent-backend.exe"
; Abort / Retry / Ignore.
;
; Pehla fix sirf taskkill + intezar tha, woh asal install mein kaafi
; nahi nikla: PyInstaller onefile ka bootloader/child, orphan backend
; ya antivirus scan file ko kill ke baad bhi kuch dair lock rakh
; sakta hai, aur NSIS File phir bhi fail ho jata hai.
;
; Mazboot fix (is file mein):
;   1. Pehle narmi se main window band karo.
;   2. Force kill: image name se bhi, aur install folder ke andar
;      se chalne wali har process path se bhi (orphan/child sameet).
;   3. Phir asal hathiyaar: purani exe ko Rename karke .old kar do.
;      Windows chalti hui exe ko bhi rename karne deta hai (usi
;      volume par), is liye lock reh bhi jaye to naya file asal
;      naam par likha ja sakta hai. Rename fail ho to kill + intezar
;      + dobara koshish, zyada se zyada 15 chakkar.
;   4. POSTINSTALL mein .old files saaf karo (na hon to reboot par).
; Sirf PC Agent ki apni processes/files chhoyi jati hain. User data,
; settings aur history ko haath nahi lagta.

Var PcAgentTry

!macro PC_AGENT_KILL_RUNNING
  ; Image name se (main app + sidecar, tree sameet).
  nsExec::ExecToLog 'taskkill /F /T /IM "pc-agent-backend.exe"'
  nsExec::ExecToLog 'taskkill /F /T /IM "PC Agent.exe"'
  ; Path se: install folder ke andar se chalne wali koi bhi process
  ; (orphan backend, PyInstaller child, purana naam, sab).
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith('$INSTDIR\', 'OrdinalIgnoreCase') } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
!macroend

; Ek exe ko raaste se hatao: pehle purani .old saaf, phir rename.
; Rename na ho to kill + intezar + retry. LABEL sirf NSIS label ke
; liye hai (file naam mein space/dot label mein nahi chal sakta).
!macro PC_AGENT_MOVE_ASIDE FILE LABEL
  IfFileExists "$INSTDIR\${FILE}" 0 pcagent_aside_done_${LABEL}
    Delete /REBOOTOK "$INSTDIR\${FILE}.old"
    StrCpy $PcAgentTry 0
    pcagent_aside_loop_${LABEL}:
      ClearErrors
      Rename "$INSTDIR\${FILE}" "$INSTDIR\${FILE}.old"
      IfErrors 0 pcagent_aside_done_${LABEL}
      ; Rename bhi na ho to process ab bhi zinda hai: maro, ruko,
      ; dobara koshish karo.
      !insertmacro PC_AGENT_KILL_RUNNING
      Sleep 1000
      IntOp $PcAgentTry $PcAgentTry + 1
      IntCmp $PcAgentTry 15 pcagent_aside_done_${LABEL} pcagent_aside_loop_${LABEL} pcagent_aside_done_${LABEL}
  pcagent_aside_done_${LABEL}:
!macroend

!macro NSIS_HOOK_PREINSTALL
  DetailPrint "Closing running PC Agent..."
  ; 1) Graceful: main window band karo, app Exit par backend bhi
  ;    band kar deti hai (src-tauri/src/lib.rs stop_backend).
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process -Name 'PC Agent' -ErrorAction SilentlyContinue | ForEach-Object { [void]$$_.CloseMainWindow() }"`
  Sleep 2000
  ; 2) Force kill (name + path), phir lock ka intezar.
  !insertmacro PC_AGENT_KILL_RUNNING
  Sleep 1500
  ; 3) Purani exes raaste se hatao taake File extract kabhi lock
  ;    par na rukay, process zinda reh bhi jaye to bhi.
  !insertmacro PC_AGENT_MOVE_ASIDE "pc-agent-backend.exe" backend
  !insertmacro PC_AGENT_MOVE_ASIDE "PC Agent.exe" mainapp
  Sleep 500
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Rename ki hui purani exes saaf karo; ab bhi lock hon to Windows
  ; reboot par hata dega. Nayi files ko haath nahi lagta.
  Delete /REBOOTOK "$INSTDIR\pc-agent-backend.exe.old"
  Delete /REBOOTOK "$INSTDIR\PC Agent.exe.old"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Closing running PC Agent..."
  nsExec::ExecToLog `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process -Name 'PC Agent' -ErrorAction SilentlyContinue | ForEach-Object { [void]$$_.CloseMainWindow() }"`
  Sleep 2000
  !insertmacro PC_AGENT_KILL_RUNNING
  Sleep 1500
  !insertmacro PC_AGENT_KILL_RUNNING
  Sleep 1000
  ; v0.2.6 live defect (2026-12-13): uninstall kiya, app phir bhi
  ; reh gayi aur OFFLINE dikhati rahi. Wajah: koi process (orphan
  ; backend / .old renamed exe / AV scan) file lock rakhe to Tauri
  ; template ka Delete khamoshi se fail ho jata hai, registry aur
  ; shortcut nikal jate hain lekin exe folder mein reh jati hai.
  ; Install wala hi hathiyaar yahan bhi: exes ko rename karke asal
  ; naam se hata do (chalti exe bhi rename ho jati hai), phir
  ; POSTUNINSTALL .old saaf karega, lock reh jaye to reboot par.
  ; Is se uninstall kabhi aadha nahi rehta: asal naam wali exe
  ; har haal mein gayab hogi.
  !insertmacro PC_AGENT_MOVE_ASIDE "pc-agent-backend.exe" unbackend
  !insertmacro PC_AGENT_MOVE_ASIDE "PC Agent.exe" unmainapp
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Template asal naam wali files, shortcuts aur registry hata
  ; chuka hota hai. Yahan sirf rename-shuda .old aur agar koi exe
  ; phir bhi reh gayi ho to woh saaf karo; lock ho to reboot par.
  ; User data/settings/history ko haath nahi lagta.
  Delete /REBOOTOK "$INSTDIR\pc-agent-backend.exe.old"
  Delete /REBOOTOK "$INSTDIR\PC Agent.exe.old"
  Delete /REBOOTOK "$INSTDIR\pc-agent-backend.exe"
  Delete /REBOOTOK "$INSTDIR\PC Agent.exe"
!macroend
