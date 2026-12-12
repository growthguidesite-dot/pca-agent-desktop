"""Push notifications wiring: PC Windows notification + docs.

Asal Windows notification aur asal phone push yahan test nahi ho
saktay (Linux); ye tests sirf wiring sabit karte hain ke plugin,
capability, Settings switch aur triggers maujood hain, aur
notification mein hassas text nahi jata.
"""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


class DesktopNotificationWiring(unittest.TestCase):
    def test_tauri_plugin_and_capability(self):
        self.assertIn("tauri-plugin-notification", read("src-tauri/Cargo.toml"))
        self.assertIn("tauri_plugin_notification::init()", read("src-tauri/src/lib.rs"))
        self.assertIn('"notification:default"',
                      read("src-tauri/capabilities/default.json"))

    def test_settings_switch_and_triggers(self):
        html = read("src/index.html")
        self.assertIn('id="notifySwitch"', html)
        js = read("src/bridge.js")
        self.assertIn("plugin:notification|notify", js)
        self.assertIn('notifyDesktop(job.status', js)          # done/failed
        self.assertIn('notifyDesktop("approval"', js)          # approval
        self.assertIn('notifyDesktop("wish"', js)              # nayi khwahish
        self.assertIn("pcAgentNotify", js)                     # band karne ka option
        # Notification body fixed paigham hai, job ka jawab/command nahi
        self.assertNotIn("body: job.answer", js)
        self.assertNotIn("body: job.command", js)

    def test_docs_vapid_steps_and_limits(self):
        doc = read("docs/PUSH_NOTIFICATIONS.md")
        self.assertIn("VAPID_PRIVATE_KEY", doc)
        self.assertIn("wrangler secret put", doc)
        self.assertIn("Add to Home Screen", doc)
        # Private key code mein hardcode nahi
        worker = read("worker/src/index.js")
        self.assertIn("env.VAPID_PRIVATE_KEY", worker)


if __name__ == "__main__":
    unittest.main()
