"""Installer lock regression (2026-12-13).

v0.2.3 manual install par NSIS ne kaha tha:
  "Error opening file for writing: ...\\PC Agent\\pc-agent-backend.exe"
Wajah: purani app + backend sidecar chal rahe thay aur Windows ne
file lock ki hui thi. Tauri ka default NSIS template chalti app ko
band nahi karta, aur auto-update mein stop_backend installer ke
BAAD chalta tha.

Fix ke do hisay yahan pin kiye gaye hain:
1. src-tauri/windows/hooks.nsh — PREINSTALL/PREUNINSTALL par sirf
   "PC Agent.exe" aur "pc-agent-backend.exe" band karo (pehle
   narmi se, phir force, retry + intezar ke saath).
2. src-tauri/src/lib.rs install_update — download pehle, phir
   stop_backend, phir install. download_and_install wapas nahi ana
   chahiye.
"""

import json
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class InstallerHooksTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = json.loads(read("src-tauri", "tauri.conf.json"))
        cls.hooks = read("src-tauri", "windows", "hooks.nsh")
        cls.lib = read("src-tauri", "src", "lib.rs")

    def test_config_points_at_hooks_file(self):
        nsis = self.config["bundle"]["windows"]["nsis"]
        self.assertEqual(nsis["installerHooks"], "./windows/hooks.nsh")
        self.assertTrue(
            os.path.exists(os.path.join(ROOT, "src-tauri", "windows", "hooks.nsh"))
        )
        # Passive updater install aur currentUser mode barqarar.
        self.assertEqual(nsis["installMode"], "currentUser")
        self.assertEqual(
            self.config["plugins"]["updater"]["windows"]["installMode"], "passive"
        )

    def test_preinstall_and_preuninstall_hooks_exist(self):
        self.assertIn("!macro NSIS_HOOK_PREINSTALL", self.hooks)
        self.assertIn("!macro NSIS_HOOK_POSTINSTALL", self.hooks)
        self.assertIn("!macro NSIS_HOOK_PREUNINSTALL", self.hooks)
        self.assertIn("!insertmacro PC_AGENT_KILL_RUNNING", self.hooks)

    def test_only_pc_agent_processes_are_killed(self):
        killed = re.findall(r'taskkill /F /T /IM "([^"]+)"', self.hooks)
        self.assertTrue(killed, "force kill lines missing")
        self.assertEqual(set(killed), {"PC Agent.exe", "pc-agent-backend.exe"})

    def test_graceful_close_before_force_and_retry_with_wait(self):
        pre = self.hooks[self.hooks.index("!macro NSIS_HOOK_PREINSTALL"):]
        graceful = pre.index("CloseMainWindow")
        force = pre.index("!insertmacro PC_AGENT_KILL_RUNNING")
        self.assertLess(graceful, force)
        self.assertIn("Sleep", self.hooks)

    def test_kill_by_path_and_rename_fallback(self):
        # v0.2.4 mein sirf taskkill kaafi nahi nikla: ab path se kill
        # aur chalti exe ko rename karke raaste se hatana lazmi hai.
        self.assertIn("ExecutablePath.StartsWith('$INSTDIR\\'", self.hooks)
        self.assertIn(
            '!insertmacro PC_AGENT_MOVE_ASIDE "pc-agent-backend.exe" backend',
            self.hooks,
        )
        self.assertIn(
            '!insertmacro PC_AGENT_MOVE_ASIDE "PC Agent.exe" mainapp',
            self.hooks,
        )
        self.assertIn('Rename "$INSTDIR\\${FILE}" "$INSTDIR\\${FILE}.old"', self.hooks)
        # Rename fail ho to kill + intezar + retry loop.
        self.assertIn("IntCmp $PcAgentTry 15", self.hooks)
        # POSTINSTALL .old saaf karta hai, reboot fallback sameet.
        self.assertIn('Delete /REBOOTOK "$INSTDIR\\pc-agent-backend.exe.old"', self.hooks)
        self.assertIn('Delete /REBOOTOK "$INSTDIR\\PC Agent.exe.old"', self.hooks)

    def test_user_data_is_never_deleted(self):
        self.assertNotIn("APPDATA", self.hooks)
        self.assertNotIn("RMDir", self.hooks)
        # Delete sirf apni exes (.old rename-shuda, ya POSTUNINSTALL
        # mein reh gayi asal exe) par, kabhi asal data par nahi.
        for line in self.hooks.splitlines():
            if line.strip().startswith("Delete "):
                self.assertTrue(
                    ".old" in line
                    or "pc-agent-backend.exe" in line
                    or "PC Agent.exe" in line,
                    line,
                )

    def test_update_downloads_then_stops_backend_then_installs(self):
        start = self.lib.index("async fn install_update")
        body = self.lib[start : self.lib.index("\n}\n", start)]
        self.assertNotIn(".download_and_install(", body)
        download = body.index(".download(")
        stop = body.index("stop_backend(&app)")
        install = body.index("update.install(&bytes)")
        self.assertLess(download, stop)
        self.assertLess(stop, install)
        # Install fail ho to backend wapas chalta hai.
        self.assertIn("spawn_backend(&token)", body)


if __name__ == "__main__":
    unittest.main()
