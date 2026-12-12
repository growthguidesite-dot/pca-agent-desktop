"""Meri Duniya: desktop wiring.

Asal nizam Worker par hai (worker tests: diary asal record se,
secret nahi, goal ijazat se, diary band). Yahan sirf ye sabit hota
hai ke desktop app duniya dikhati hai aur diary toggle/refresh aur
goal ijazat Worker tak jata hai.
"""
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class WorldWiringTests(unittest.TestCase):
    def test_desktop_ui_and_proxy(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        bridge = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        self.assertIn("Meri Duniya", html)
        self.assertIn('id="worldbox"', html)
        self.assertIn('id="btnDiaryToggle"', html)
        self.assertIn('id="btnDiaryRefresh"', html)
        self.assertIn("Diary band karo", html)
        self.assertIn("/api/world", js)
        self.assertIn("diary_toggle", js)
        self.assertIn("goal_status", js)
        self.assertIn("Ijazat hai", js)
        self.assertIn("Seekhay sabak", js)
        self.assertIn('"/api/world"', bridge)
        self.assertIn('"/world"', bridge)

    def test_worker_world_core(self):
        worker = (ROOT / "worker" / "src" / "index.js").read_text(
            encoding="utf-8")
        for marker in ("agent_diary", "agent_goals", "getWorld",
                       "buildDiaryText", "proposeGoals",
                       '"/remote/world"', '"/world"',
                       "diary_enabled", "worldPersonality"):
            self.assertIn(marker, worker)


    def test_background_research_wiring(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        bridge = (ROOT / "backend" / "bridge.py").read_text(encoding="utf-8")
        worker = (ROOT / "worker" / "src" / "index.js").read_text(
            encoding="utf-8")
        self.assertIn("Background research", html)
        self.assertIn('id="btnResearchToggle"', html)
        self.assertIn('id="researchInterval"', html)
        self.assertIn("research_toggle", js)
        self.assertIn("research_now", js)
        self.assertIn("Research note", js)
        # Desktop tick: owner busy / CPU / battery par rukta hai.
        self.assertIn("_background_research_loop", bridge)
        self.assertIn("_owner_busy", bridge)
        self.assertIn("battery_low", bridge)
        self.assertIn("research_tick", bridge)
        # Worker: knowledge, hadd, skill sirf tajweez (disabled).
        self.assertIn("agent_knowledge", worker)
        self.assertIn("backgroundResearch", worker)
        self.assertIn("bg_research_interval_hours", worker)
        self.assertIn("enabled: false, proposed: true", worker)


    def test_visual_world_and_side_layout(self):
        html = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "src" / "bridge.js").read_text(encoding="utf-8")
        worker = (ROOT / "worker" / "src" / "index.js").read_text(
            encoding="utf-8")
        # Tawazun layout (user 2026-12-13): orb thoda bara, duniya
        # normal planet visual beech mein, chat normal side par.
        self.assertIn('class="sidepanel"', html)
        self.assertIn('class="worldmain"', html)
        self.assertIn('id="worldside"', html)
        self.assertIn("MERI DUNIYA", html)
        self.assertIn('class="side chatmain"', html)
        self.assertIn("grid-template-columns:288px minmax(0,1fr) "
                      "minmax(360px,38%)", html)
        self.assertIn(".sidepanel .orb{width:148px", html)
        self.assertIn(".sidepanel .lens .dial{width:54px", html)
        self.assertIn(".worldmain .wv-stage{height:min(560px", html)
        self.assertNotIn(".chatmain{flex:1", html)
        # Visual manzar dono jagah, click tafseel, live sargarmi.
        for marker in ("renderWorldVisual", "wv-stage", "wv-orb",
                       "wv-node", "Aaj ki sargarmi", "Aaj kahan kahan gaya"):
            self.assertIn(marker, js)
            self.assertIn(marker, worker)
        self.assertIn('renderWorldVisual(side,w)', js)
        # Stage 4 interactive world (desktop sirf): orbital SVG paths,
        # module icons/status/connection, core rings, hidden pause.
        for marker in ("wv-orbit-path", "wv-modline", "wv-core-ring",
                       "WV_ICONS", "wv-mod-status", "wv-core-state",
                       "data-selected", "wv-hidden"):
            self.assertIn(marker, js + html)
        for kind in ("knowledge", "sabak", "khwahish", "goal",
                     "skill", "diary"):
            self.assertIn(kind + ":", js)  # WV_ICONS/WV_MOD_POS keys
        self.assertIn("worldVisualNodes", worker)
        self.assertIn("worldActivity", worker)
        self.assertIn("worldPlacesFrom", worker)



if __name__ == "__main__":
    unittest.main()
