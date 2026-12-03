import io
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import relay  # noqa: E402

GO_KEY = "sk-test-GO-KEY-0123456789"


class FakeUpstream:
    """Fake OpenCode on 127.0.0.1. mode: ok | error | slow | garbage."""

    def __init__(self):
        self.mode = "ok"
        self.calls = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_POST(self):
                n = int(self.headers["Content-Length"])
                body = json.loads(self.rfile.read(n))
                outer.calls.append({"body": body, "headers": dict(self.headers)})
                if outer.mode == "slow":
                    time.sleep(1.2)
                if outer.mode == "error":
                    data, code = b'{"error":"allowance used up"}', 429
                elif outer.mode == "garbage":
                    data, code = b"<html>nope", 200
                else:
                    data = json.dumps({"choices": [{"message": {"role": "assistant", "content": "ok"}}],
                                       "usage": {"total_tokens": 42}}).encode()
                    code = 200
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                try:
                    self.wfile.write(data)
                except OSError:
                    pass

        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.srv.daemon_threads = True
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    def close(self):
        self.srv.shutdown()
        self.srv.server_close()


class Base(unittest.TestCase):
    cfg_over = {}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.up = FakeUpstream()
        self.auth_file = os.path.join(self.tmp.name, "auth.json")
        with open(self.auth_file, "w") as f:
            json.dump({"opencode-go": {"type": "api", "key": GO_KEY}}, f)
        cfg = json.loads(json.dumps(relay.DEFAULT_CONFIG))
        cfg.update(port=0, upstream_url="http://127.0.0.1:%d/v1/chat/completions" % self.up.port,
                   demo_key_file=os.path.join(self.tmp.name, "demo-key"), auth_file=self.auth_file,
                   models={"chat": "chat-model-x", "vision": "vision-model-y"})
        cfg.update(self.cfg_over)
        os.environ.pop("OPENCODE_GO_KEY", None)
        self.log = io.StringIO()
        self.srv = relay.make_server(cfg, self.log)
        self.base = "http://127.0.0.1:%d" % self.srv.server_address[1]
        self.key = self.srv.relay.demo_key
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.up.close()
        self.tmp.cleanup()

    def call(self, method, path, body=None, key="default", headers=None, raw=None):
        h = {"Content-Type": "application/json"}
        if key == "default":
            key = self.key
        if key is not None:
            h["Authorization"] = "Bearer " + key
        h.update(headers or {})
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode())
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as e:
            with e:
                return e.code, dict(e.headers), e.read()

    def chat(self, **kw):
        body = {"purpose": "chat", "messages": [{"role": "user", "content": "hi"}]}
        body.update(kw)
        return self.call("POST", "/v1/chat/completions", body)


class TestAuthAndCors(Base):
    def test_health_needs_key(self):
        self.assertEqual(self.call("GET", "/health", key=None)[0], 401)
        self.assertEqual(self.call("GET", "/health", key="wrong")[0], 401)
        s, h, b = self.call("GET", "/health")
        self.assertEqual(s, 200)
        j = json.loads(b)
        self.assertTrue(j["ok"])
        self.assertEqual(j["models"], {"chat": "chat-model-x", "vision": "vision-model-y"})
        self.assertEqual(j["remaining_today"], 400)

    def test_chat_needs_key_and_makes_no_upstream_call(self):
        s, _, b = self.call("POST", "/v1/chat/completions",
                            {"purpose": "chat", "messages": [{"role": "user", "content": "x"}]}, key="nope")
        self.assertEqual(s, 401)
        self.assertEqual(json.loads(b)["error"]["code"], "unauthorized")
        self.assertEqual(self.up.calls, [])

    def test_preflight_204_without_key(self):
        s, h, b = self.call("OPTIONS", "/v1/chat/completions", key=None)
        self.assertEqual(s, 204)
        self.assertEqual(b, b"")
        self.assertEqual(h["Access-Control-Allow-Origin"], "*")
        self.assertIn("authorization", h["Access-Control-Allow-Headers"])
        self.assertIn("content-type", h["Access-Control-Allow-Headers"])
        for m in ("GET", "POST", "OPTIONS"):
            self.assertIn(m, h["Access-Control-Allow-Methods"])

    def test_cors_on_errors_and_success(self):
        self.assertEqual(self.call("GET", "/health", key=None)[1]["Access-Control-Allow-Origin"], "*")
        self.assertEqual(self.chat()[1]["Access-Control-Allow-Origin"], "*")

    def test_demo_key_file_is_600_and_stable(self):
        p = self.srv.relay.cfg["demo_key_file"]
        self.assertEqual(os.stat(p).st_mode & 0o777, 0o600)
        self.assertEqual(relay.load_demo_key(p), self.key)


class TestProxy(Base):
    def test_purpose_maps_model_and_client_model_ignored(self):
        self.chat(model="gpt-super-expensive")
        self.call("POST", "/v1/chat/completions",
                  {"purpose": "vision", "model": "evil", "messages": [{"role": "user", "content": "x"}]})
        self.assertEqual(self.up.calls[0]["body"]["model"], "chat-model-x")
        self.assertEqual(self.up.calls[1]["body"]["model"], "vision-model-y")
        for c in self.up.calls:
            self.assertNotIn("purpose", c["body"])

    def test_unknown_purpose_rejected(self):
        s, _, b = self.chat(purpose="admin")
        self.assertEqual(s, 400)
        s, _, b = self.call("POST", "/v1/chat/completions", {"messages": [{"role": "user", "content": "x"}]})
        self.assertEqual(s, 400)
        self.assertEqual(self.up.calls, [])

    def test_headers_and_forwarding(self):
        tools = [{"type": "function", "function": {"name": "t", "parameters": {"type": "object"}}}]
        s, _, b = self.chat(tools=tools, tool_choice="auto", stream=True, junk=1)
        self.assertEqual(s, 200)
        j = json.loads(b)
        self.assertEqual(j["usage"]["total_tokens"], 42)
        c = self.up.calls[0]
        self.assertEqual(c["headers"]["Authorization"], "Bearer " + GO_KEY)
        self.assertEqual(c["headers"]["User-Agent"], "Inbox2Parcel-demo-relay/0.1")
        self.assertTrue({k.lower(): v for k, v in c["headers"].items()}["x-opencode-session"])
        self.assertEqual(c["body"]["tools"], tools)
        self.assertIs(c["body"]["stream"], False)
        self.assertNotIn("junk", c["body"])

    def test_max_tokens_clamp(self):
        for sent, want in ((50000, 2000), (300, 300), (None, 2000), ("x", 2000), (-5, 2000)):
            self.up.calls.clear()
            kw = {} if sent is None else {"max_tokens": sent}
            self.chat(**kw)
            self.assertEqual(self.up.calls[0]["body"]["max_tokens"], want, sent)

    def test_nan_rejected(self):
        s, _, _ = self.call("POST", "/v1/chat/completions",
                            raw=b'{"purpose":"chat","messages":[{"role":"user","content":"x"}],"temperature":NaN}')
        self.assertEqual(s, 400)


class TestLimits(Base):
    cfg_over = {"max_body_bytes": 2000, "per_minute": 3, "per_day": 400}

    def test_body_too_large(self):
        s, _, b = self.chat(messages=[{"role": "user", "content": "a" * 5000}])
        self.assertEqual(s, 413)
        self.assertEqual(json.loads(b)["error"]["code"], "too_large")
        self.assertEqual(self.up.calls, [])

    def test_rate_limit_per_minute(self):
        self.assertEqual([self.chat()[0] for _ in range(3)], [200, 200, 200])
        s, _, b = self.chat()
        self.assertEqual(s, 429)
        self.assertEqual(json.loads(b)["error"]["code"], "rate_limited")
        self.assertEqual(len(self.up.calls), 3)

    def test_remaining_today_counts_down(self):
        self.chat()
        self.assertEqual(json.loads(self.call("GET", "/health")[2])["remaining_today"], 399)


class TestDailyLimit(Base):
    cfg_over = {"per_day": 2}

    def test_daily(self):
        self.assertEqual([self.chat()[0] for _ in range(2)], [200, 200])
        self.assertEqual(self.chat()[0], 429)
        self.assertEqual(json.loads(self.call("GET", "/health")[2])["remaining_today"], 0)


class TestUpstreamFailures(Base):
    cfg_over = {"upstream_timeout": 0.5}

    def test_upstream_http_error_maps_to_502(self):
        self.up.mode = "error"
        s, _, b = self.chat()
        self.assertEqual(s, 502)
        e = json.loads(b)["error"]
        self.assertEqual(e["code"], "upstream_error")
        self.assertNotIn("allowance", b.decode())

    def test_timeout_maps_to_504(self):
        self.up.mode = "slow"
        s, _, b = self.chat()
        self.assertEqual(s, 504)
        self.assertEqual(json.loads(b)["error"]["code"], "upstream_timeout")

    def test_garbage_upstream_502(self):
        self.up.mode = "garbage"
        self.assertEqual(self.chat()[0], 502)

    def test_upstream_down_502(self):
        self.up.close()
        self.up = FakeUpstream()  # tearDown closes this one; original port is now dead
        self.assertEqual(self.chat()[0], 502)

    def test_missing_go_key_502(self):
        os.remove(self.auth_file)
        s, _, b = self.chat()
        self.assertEqual(s, 502)
        self.assertEqual(json.loads(b)["error"]["code"], "key_unavailable")


class TestKeySecrecy(Base):
    def test_env_override_wins(self):
        os.environ["OPENCODE_GO_KEY"] = "sk-env-override-key"
        try:
            self.chat()
        finally:
            os.environ.pop("OPENCODE_GO_KEY")
        self.assertEqual(self.up.calls[0]["headers"]["Authorization"], "Bearer sk-env-override-key")

    def test_keys_never_in_logs_or_responses(self):
        seen = []
        for mode in ("ok", "error", "garbage"):
            self.up.mode = mode
            seen.append(self.chat(messages=[{"role": "user", "content": "secret customer text"}]))
        seen.append(self.call("GET", "/health"))
        seen.append(self.call("GET", "/health", key="wrong"))
        seen.append(self.call("OPTIONS", "/v1/chat/completions", key=None))
        os.remove(self.auth_file)
        seen.append(self.chat())
        blob = self.log.getvalue() + "".join(
            json.dumps(h) + b.decode() for _, h, b in seen)
        self.assertNotIn(GO_KEY, blob)
        self.assertNotIn(self.key, blob)  # demo key is not echoed either
        self.assertNotIn("secret customer text", self.log.getvalue())
        self.assertNotIn("Bearer", blob)

    def test_log_line_shape(self):
        self.chat()
        line = self.log.getvalue().strip().splitlines()[-1]
        for part in ("purpose=chat", "model=chat-model-x", "status=200", "tokens=42", "ms="):
            self.assertIn(part, line)


if __name__ == "__main__":
    unittest.main()
