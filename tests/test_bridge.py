"""Desktop bridge tests — stdlib unittest, no Windows-only imports.

Run: python -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ["APPDATA"] = tempfile.mkdtemp(prefix="pca-test-appdata-")
os.environ["PC_AGENT_BRIDGE_TOKEN"] = "test-bridge-token"

import bridge  # noqa: E402
import features  # noqa: E402
import hands  # noqa: E402
import pc_agent  # noqa: E402
import settings_store  # noqa: E402

TOKEN = "test-bridge-token"


class BridgeServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = bridge.make_server(0)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def req(self, method, path, headers=None, body=None, raw=None):
        hdrs = {"Content-Type": "application/json"}
        hdrs.update(headers or {})
        data = raw if raw is not None else (
            json.dumps(body).encode() if body is not None else None)
        request = urllib.request.Request(
            "http://127.0.0.1:%d%s" % (self.port, path),
            method=method, headers=hdrs, data=data)
        try:
            with urllib.request.urlopen(request, timeout=5) as resp:
                return resp.status, dict(resp.headers), json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as exc:
            payload = exc.read()
            try:
                return exc.code, dict(exc.headers), json.loads(payload or b"{}")
            except Exception:
                return exc.code, dict(exc.headers), {}

    def auth(self, **extra):
        headers = {"X-PC-Agent-Bridge": "1", "X-PC-Agent-Token": TOKEN}
        headers.update(extra)
        return headers

    def test_health_requires_header_and_token(self):
        self.assertEqual(self.req("GET", "/api/health")[0], 403)
        self.assertEqual(self.req("GET", "/api/health",
                                  {"X-PC-Agent-Bridge": "1"})[0], 403)
        self.assertEqual(self.req("GET", "/api/health", self.auth(
            **{"X-PC-Agent-Token": "wrong"}))[0], 403)
        status, _, body = self.req("GET", "/api/health", self.auth())
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertNotIn("worker_url", body)

    def test_host_and_origin_guards(self):
        self.assertEqual(self.req("GET", "/api/health",
                                  self.auth(Host="evil.example"))[0], 403)
        self.assertEqual(self.req("GET", "/api/health",
                                  self.auth(Origin="https://evil.example"))[0], 403)
        status, headers, _ = self.req("OPTIONS", "/api/command",
                                      {"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        self.assertNotIn("Access-Control-Allow-Origin", headers)
        status, headers, _ = self.req("OPTIONS", "/api/command",
                                      {"Origin": "http://tauri.localhost"})
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"),
                         "http://tauri.localhost")

    def test_routes_and_fixed_get_bugs(self):
        for path in ("/api/system", "/api/settings", "/api/remote/status",
                     "/api/shortcuts", "/api/resume", "/api/pc-health"):
            status, _, body = self.req("GET", path, self.auth())
            self.assertEqual(status, 200, path)
            self.assertIn("ok", body)
        self.assertEqual(self.req("GET", "/api/nope", self.auth())[0], 404)
        self.assertEqual(self.req("POST", "/api/command", self.auth(), {})[0], 400)
        self.assertEqual(self.req("POST", "/api/command", self.auth(),
                                  {"command": "x" * 5000})[0], 400)

    def test_jobs_list_includes_remote_phone_jobs(self):
        # Desktop UI discovers phone jobs via GET /api/jobs; without it a
        # phone command ran on the PC but never appeared in the app.
        job = bridge._new_job("kya kar rahe ho", source="remote-phone",
                              queue_id=424242)
        status, _, body = self.req("GET", "/api/jobs", self.auth())
        self.assertEqual(status, 200)
        mine = [j for j in body["jobs"] if j["id"] == job["id"]]
        self.assertEqual(len(mine), 1)
        self.assertEqual(mine[0]["source"], "remote-phone")
        self.assertEqual(mine[0]["command"], "kya kar rahe ho")
        self.assertNotIn("_stop_event", mine[0])

    def test_body_validation(self):
        self.assertEqual(self.req("POST", "/api/command", self.auth(),
                                  raw=b"not json")[0], 400)
        self.assertEqual(self.req("POST", "/api/command", self.auth(),
                                  raw=b"[1,2]")[0], 400)
        self.assertEqual(self.req("POST", "/api/command", self.auth(),
                                  raw=b"x" * (bridge.MAX_BODY_BYTES + 1))[0], 413)

    def test_mic_errors(self):
        status, _, body = self.req("POST", "/api/mic/stop", self.auth(), {})
        self.assertEqual(status, 200)
        self.assertFalse(body["ok"])

    def test_live_token_uses_owner_auth_and_hides_key(self):
        import unittest.mock as mock
        seen = {}

        class Resp:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self):
                return json.dumps({"ok": True, "token": "eph-1",
                                   "model": "gemini-4-live"}).encode()

        def fake_urlopen(req, timeout=None):
            seen["url"] = req.full_url
            seen["auth"] = req.get_header("Authorization")
            seen["body"] = json.loads(req.data.decode())
            return Resp()

        with mock.patch.object(settings_store, "load_connection_credentials",
                               return_value=("https://w.workers.dev", "owner-x")), \
             mock.patch.object(bridge.urllib.request, "urlopen", fake_urlopen):
            out = bridge.live_token("bogus-model")
        self.assertTrue(out["ok"])
        self.assertEqual(out["token"], "eph-1")
        self.assertEqual(seen["url"], "https://w.workers.dev/remote/live-token")
        self.assertEqual(seen["auth"], "Bearer owner-x")
        self.assertEqual(seen["body"], {"model": "gemini-4-live"})
        self.assertNotIn("owner-x", json.dumps(out))

    def test_live_token_unconfigured_is_visible_error(self):
        import unittest.mock as mock
        with mock.patch.object(settings_store, "load_connection_credentials",
                               return_value=("", "")):
            out = bridge.live_token()
        self.assertFalse(out["ok"])
        self.assertIn("Settings", out["error"])

    def test_approve_only_while_awaiting(self):
        job = bridge._new_job("test", source="laptop")
        status, _, _ = self.req("POST", "/api/jobs/%s/approve" % job["id"],
                                self.auth(), {"approved": True})
        self.assertEqual(status, 409)  # pre-approval must not count
        job["status"] = "awaiting_approval"
        status, _, _ = self.req("POST", "/api/jobs/%s/approve" % job["id"],
                                self.auth(), {"approved": "yes"})
        self.assertEqual(status, 400)
        status, _, _ = self.req("POST", "/api/jobs/%s/approve" % job["id"],
                                self.auth(), {"approved": True})
        self.assertEqual(status, 200)
        self.assertTrue(job["_approval_event"].is_set())

    def test_stop_queued_job(self):
        job = bridge._new_job("never runs", source="laptop")
        status, _, body = self.req("POST", "/api/jobs/%s/stop" % job["id"],
                                   self.auth(), {})
        self.assertEqual(status, 200)
        self.assertEqual(body["job"]["status"], "stopped")
        bridge._run_job(job)  # must return without calling the Worker
        self.assertEqual(job["status"], "stopped")

    def test_stop_during_approval(self):
        job = bridge._new_job("delete something", source="laptop")
        job["status"] = "running"
        ask = bridge._make_approval_callback(job)
        result = []
        thread = threading.Thread(target=lambda: result.append(ask("delete?")))
        thread.start()
        time.sleep(0.2)
        self.req("POST", "/api/jobs/%s/stop" % job["id"], self.auth(), {})
        thread.join(timeout=5)
        self.assertEqual(result, [False])

    def test_rate_limit(self):
        original = bridge.RATE_LIMITS["command"]
        bridge.RATE_LIMITS["command"] = (2, 60)
        bridge._rate_hits["command"].clear()
        try:
            codes = [self.req("POST", "/api/command", self.auth(), {})[0]
                     for _ in range(3)]
            self.assertEqual(codes[-1], 429)
        finally:
            bridge.RATE_LIMITS["command"] = original
            bridge._rate_hits["command"].clear()

    def test_port_conflict_falls_back(self):
        other = bridge.make_server(self.port)  # busy -> free port
        try:
            self.assertNotEqual(other.server_address[1], self.port)
        finally:
            other.server_close()


class ActionPolicyTest(unittest.TestCase):
    def test_unknown_action_blocked(self):
        result = pc_agent.do_step({"action": "shell_exec", "detail": "calc"})
        self.assertFalse(result["ok"])
        self.assertIn("not allowed", result["error"])

    def test_sensitive_actions_require_approval(self):
        for action in ("send", "delete", "pay", "post", "delete_file",
                       "run_code", "run_tests"):
            result = pc_agent.do_step(
                {"action": action, "detail": "x"},
                approval_callback=lambda q: False)
            # send/delete/pay/post are not even allowlisted (no handler);
            # the rest must pause for approval. Either way: never runs.
            self.assertFalse(result["ok"], action)
            self.assertTrue(result.get("stopped_by_owner")
                            or "not allowed" in result.get("error", ""), action)

    def test_executable_write_requires_approval(self):
        result = pc_agent.do_step(
            {"action": "write_file",
             "detail": json.dumps({"path": "evil.bat", "content": "x"})},
            approval_callback=lambda q: False)
        self.assertTrue(result.get("stopped_by_owner"))

    def test_stop_event_blocks_step(self):
        stop = threading.Event()
        stop.set()
        result = pc_agent.do_step({"action": "read_ui_list", "detail": ""},
                                  stop_event=stop)
        self.assertTrue(result.get("stopped_by_owner"))

    def test_run_tests_stop_kills_process(self):
        stop = threading.Event()
        timer = threading.Timer(0.5, stop.set)
        timer.start()
        started = time.time()
        result = features.run_tests(
            {"command": "%s -c \"import time; time.sleep(30)\"" % sys.executable},
            stop_event=stop)
        timer.cancel()
        self.assertTrue(result.get("stopped"))
        self.assertLess(time.time() - started, 10)


class FileGuardTest(unittest.TestCase):
    def test_sensitive_reads_blocked(self):
        with tempfile.TemporaryDirectory() as tmp:
            env_file = os.path.join(tmp, ".env")
            with open(env_file, "w") as fh:
                fh.write("SECRET=1")
            with self.assertRaises(ValueError):
                hands.read_file(env_file)
            ssh = os.path.join(tmp, ".ssh", "id_rsa")
            os.makedirs(os.path.dirname(ssh))
            with open(ssh, "w") as fh:
                fh.write("key")
            with self.assertRaises(ValueError):
                hands.read_file(ssh)
            ok = os.path.join(tmp, "notes.txt")
            with open(ok, "w") as fh:
                fh.write("hello")
            self.assertEqual(hands.read_file(ok)["text"], "hello")

    def test_traversal_and_unc_blocked(self):
        with self.assertRaises(ValueError):
            hands._guarded_path(r"\\server\share\file.txt")

    def test_browse_url_guard(self):
        for url in ("file:///etc/passwd", "http://127.0.0.1/admin",
                    "http://169.254.169.254/latest/meta-data",
                    "http://192.168.1.1/", "javascript:alert(1)"):
            with self.assertRaises(ValueError, msg=url):
                hands.validate_browse_url(url)
        self.assertEqual(hands.validate_browse_url("https://example.com"),
                         "https://example.com")

    def test_worker_url_guard(self):
        for url in ("http://x.workers.dev", "https://127.0.0.1",
                    "https://192.168.0.1", "https://user:pw@x.dev",
                    "https://x.dev/?code=1", "https://localhost"):
            with self.assertRaises(RuntimeError, msg=url):
                settings_store.validate_worker_url(url)
        self.assertEqual(
            settings_store.validate_worker_url("https://x.workers.dev/"),
            "https://x.workers.dev")

    def test_invalid_worker_url_not_saved(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "settings.json")
            with self.assertRaises(RuntimeError):
                settings_store.save_settings(
                    {"worker_url": "https://127.0.0.1"}, path=path)
            self.assertFalse(os.path.exists(path))

    def test_ws_frame_size_cap(self):
        import socket as socket_module
        left, right = socket_module.socketpair()
        try:
            # text frame, length 127 -> huge declared length
            left.sendall(bytes([0x81, 127]) + (10_000_000).to_bytes(8, "big"))
            with self.assertRaises(ConnectionError):
                bridge._ws_recv(right)
            left.sendall(bytes([0x01, 0]))  # fragmented
            with self.assertRaises(ConnectionError):
                bridge._ws_recv(right)
        finally:
            left.close()
            right.close()


if __name__ == "__main__":
    unittest.main()


class ExtraHardeningTest(unittest.TestCase):
    def test_worker_host_change_clears_saved_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "settings.json")
            import json as _json
            with open(path, "w") as fh:
                _json.dump({"worker_url": "https://a.workers.dev",
                            "token_backend": "credential_manager"}, fh)
            saved = settings_store.save_settings(
                {"worker_url": "https://b.example.com"}, path=path)
            self.assertFalse(saved["token_set"])

    def test_browse_userinfo_and_weird_ips_blocked(self):
        for url in ("https://user:pw@example.com", "http://2130706433/",
                    "http://0x7f000001/", "http://0177.0.0.1/"):
            with self.assertRaises(ValueError, msg=url):
                hands.validate_browse_url(url)


class RemoteScreenTest(unittest.TestCase):
    def test_screenshot_upload_downscales_and_posts(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "shot.png")
            Image.new("RGB", (2400, 1200), (20, 40, 60)).save(path)
            calls = []
            orig = pc_agent._req
            pc_agent._req = lambda m, p, b=None: calls.append((m, p, b)) or {"ok": True, "id": 7}
            try:
                att = bridge._upload_screenshot_to_phone(path)
            finally:
                pc_agent._req = orig
            self.assertEqual(att["id"], 7)
            self.assertEqual(att["kind"], "screenshot")
            self.assertTrue(att["name"].endswith(".jpg"))
            import base64 as _b64
            raw = _b64.b64decode(calls[0][2]["data"])
            self.assertLess(len(raw), 1_900_000)
            self.assertEqual(calls[0][1], "/files/to-phone")

    def test_screen_command_skips_brain_and_reports_attachment(self):
        calls = []
        def fake_req(method, path, body=None):
            calls.append((method, path, body))
            if path == "/files/to-phone":
                return {"ok": True, "id": 9}
            return {"ok": True}
        orig_req, orig_step = pc_agent._req, pc_agent.do_step
        pc_agent._req = fake_req
        pc_agent.do_step = lambda step, approval_callback=None, stop_event=None: {
            "ok": True, "path": __file__}
        orig_upload = bridge._upload_screenshot_to_phone
        bridge._upload_screenshot_to_phone = lambda p: {
            "id": 9, "name": "pc-screen.jpg", "kind": "screenshot"}
        try:
            job = bridge._new_job(bridge.SCREEN_COMMAND,
                                  source="remote-phone", queue_id=3)
            bridge._run_job(job)
        finally:
            pc_agent._req, pc_agent.do_step = orig_req, orig_step
            bridge._upload_screenshot_to_phone = orig_upload
        self.assertEqual(job["status"], "done")
        paths = [c[1] for c in calls]
        self.assertNotIn("/command", paths)  # no Brain round trip
        report = [c for c in calls if c[1] == "/report"][0][2]
        self.assertEqual(report["attachments"][0]["kind"], "screenshot")
