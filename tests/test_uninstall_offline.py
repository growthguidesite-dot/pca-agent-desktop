"""v0.2.6 live defect (2026-12-13): uninstall nahi hua, app OFFLINE.

1. Uninstall: locked exe par template ka Delete khamoshi se fail
   hota tha, exe reh jati thi. PREUNINSTALL ab exes rename karke
   asal naam se hatata hai, POSTUNINSTALL .old saaf karta hai.
2. Offline: signed remote UI ka origin (pcui.localhost) bridge ki
   allowed list mein nahi tha, har /api call 403, app OFFLINE.
   Discover ek-dafa/10s tha aur asal wajah phenk deta tha; ab
   rediscover + exact wajah. Backend crash par shell khud restart
   karta hai aur stderr ki aakhri wajah rakhta hai.
"""

import os
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, os.path.join(ROOT, "backend"))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class OriginGuardTest(unittest.TestCase):
    def test_own_origins_allowed_foreign_denied(self):
        import bridge

        for origin in (
            "http://tauri.localhost",
            "tauri://localhost",
            "http://pcui.localhost",
            "pcui://localhost",
            "https://pcui.localhost",
            "http://127.0.0.1:1234",
            "",
        ):
            self.assertTrue(bridge._origin_allowed(origin), origin)
        for origin in (
            "https://evil.example",
            "http://pcui.localhost.evil.example",
            "http://tauri.localhost.evil.example",
        ):
            self.assertFalse(bridge._origin_allowed(origin), origin)


class UninstallHooksTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hooks = read("src-tauri", "windows", "hooks.nsh")

    def test_preuninstall_moves_exes_aside(self):
        pre = self.hooks[self.hooks.index("!macro NSIS_HOOK_PREUNINSTALL"):]
        pre = pre[: pre.index("!macroend")]
        self.assertIn(
            '!insertmacro PC_AGENT_MOVE_ASIDE "pc-agent-backend.exe" unbackend',
            pre,
        )
        self.assertIn(
            '!insertmacro PC_AGENT_MOVE_ASIDE "PC Agent.exe" unmainapp', pre
        )
        # Kill pehle, rename baad mein.
        self.assertLess(
            pre.index("PC_AGENT_KILL_RUNNING"), pre.index("PC_AGENT_MOVE_ASIDE")
        )

    def test_postuninstall_cleans_leftovers(self):
        self.assertIn("!macro NSIS_HOOK_POSTUNINSTALL", self.hooks)
        post = self.hooks[self.hooks.index("!macro NSIS_HOOK_POSTUNINSTALL"):]
        for name in (
            "pc-agent-backend.exe.old",
            "PC Agent.exe.old",
            "pc-agent-backend.exe",
            "PC Agent.exe",
        ):
            self.assertIn(f'Delete /REBOOTOK "$INSTDIR\\{name}"', post)
        self.assertNotIn("APPDATA", post)
        self.assertNotIn("RMDir", post)


class OfflineRecoveryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.js = read("src", "bridge.js")
        cls.lib = read("src-tauri", "src", "lib.rs")

    def test_discover_keeps_reason_and_rediscovers(self):
        self.assertIn("function rediscover()", self.js)
        self.assertIn("bridgeError", self.js)
        # Asal wajah phenki nahi jati, screen par dikhti hai.
        self.assertIn("Offline wajah: ", self.js)
        self.assertIn("403", self.js)

    def test_backend_restart_and_stderr_tail(self):
        self.assertIn("restarts: Mutex::new(0)", self.lib)
        self.assertIn("*restarts < 3", self.lib)
        self.assertIn("stderr_tail", self.lib)
        self.assertIn("*state.stopping.lock().unwrap() = true", self.lib)


if __name__ == "__main__":
    unittest.main()
