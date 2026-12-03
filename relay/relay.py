#!/usr/bin/env python3
"""Inbox2Parcel demo relay: a tiny CORS + auth + allowlist proxy to OpenCode Go.

Python standard library only. See README.md. The Go key is read at request time
and is never logged, printed or returned.
"""
import hmac
import http.client
import json
import os
import secrets
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))

# Models per purpose (chosen by a live test, see README.md). The client never picks.
DEFAULT_CONFIG = {
    "host": "127.0.0.1",
    "port": 8790,
    "models": {"chat": "deepseek-v4.1-flash", "vision": "deepseek-v4.1-flash"},
    "upstream_url": "https://opencode.ai/inference/go/openai/v1/chat/completions",
    "max_tokens_cap": 2000,
    "max_body_bytes": 8 * 1024 * 1024,
    "per_minute": 30,
    "per_day": 400,
    "upstream_timeout": 90,
    "demo_key_file": os.path.join(HERE, "demo-key"),
    "auth_file": os.path.expanduser("~/.local/share/opencode/auth.json"),
    "auth_entry": "opencode-go",
}

# Only these body fields are forwarded upstream.
FORWARD_FIELDS = ("messages", "tools", "tool_choice", "response_format", "temperature")


class KeyUnavailable(Exception):
    pass


def load_demo_key(path):
    """Return the demo key, generating it (chmod 600) on first use."""
    try:
        with open(path) as f:
            k = f.read().strip()
            if k:
                return k
    except FileNotFoundError:
        pass
    k = secrets.token_urlsafe(24)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(k + "\n")
    os.chmod(path, 0o600)
    return k


def read_go_key(cfg):
    env = os.environ.get("OPENCODE_GO_KEY", "").strip()
    if env:
        return env
    try:
        with open(cfg["auth_file"]) as f:
            entry = json.load(f).get(cfg["auth_entry"])
        key = entry.get("key") if isinstance(entry, dict) else None
    except (OSError, ValueError, AttributeError):
        key = None
    if not key or not isinstance(key, str):
        raise KeyUnavailable()
    return key


class Limiter:
    def __init__(self, per_minute, per_day):
        self.per_minute, self.per_day = per_minute, per_day
        self.lock = threading.Lock()
        self.recent = deque()
        self.day = time.strftime("%Y-%m-%d")
        self.today = 0

    def _roll(self, now):
        d = time.strftime("%Y-%m-%d", time.localtime(now))
        if d != self.day:
            self.day, self.today = d, 0
        while self.recent and now - self.recent[0] >= 60:
            self.recent.popleft()

    def remaining_today(self):
        with self.lock:
            self._roll(time.time())
            return max(0, self.per_day - self.today)

    def take(self):
        """Return None if allowed, else a message."""
        with self.lock:
            now = time.time()
            self._roll(now)
            if self.today >= self.per_day:
                return "daily limit reached"
            if len(self.recent) >= self.per_minute:
                return "too many requests a minute"
            self.recent.append(now)
            self.today += 1
            return None


class Relay:
    def __init__(self, cfg, out=None):
        self.cfg = cfg
        self.demo_key = load_demo_key(cfg["demo_key_file"])
        self.limiter = Limiter(cfg["per_minute"], cfg["per_day"])
        self.session = "i2p-" + uuid.uuid4().hex
        self.out = out or sys.stdout
        self.log_lock = threading.Lock()

    def log(self, purpose, model, status, tokens, ms):
        line = "%s purpose=%s model=%s status=%s tokens=%s ms=%d\n" % (
            time.strftime("%Y-%m-%dT%H:%M:%S"), purpose or "-", model or "-", status, tokens, ms)
        with self.log_lock:
            self.out.write(line)
            self.out.flush()


def make_handler(relay):
    cfg = relay.cfg

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "Inbox2ParcelRelay/0.1"

        def log_message(self, *a):  # silence default access log (it has paths only, but keep one format)
            pass

        def _send(self, status, obj=None):
            body = b"" if obj is None else json.dumps(obj).encode()
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            if status != 204:
                self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if getattr(self, "_close", False):
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            if body:
                self.wfile.write(body)

        def _err(self, status, code, message):
            self._send(status, {"error": {"code": code, "message": message}})

        def _authed(self):
            h = self.headers.get("Authorization", "")
            if not h.startswith("Bearer "):
                return False
            return hmac.compare_digest(h[7:].strip().encode(), relay.demo_key.encode())

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "authorization, content-type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            t0 = time.time()
            if self.path.split("?")[0] != "/health":
                return self._err(404, "not_found", "not found")
            if not self._authed():
                return self._err(401, "unauthorized", "bad or missing key")
            self._send(200, {"ok": True, "models": dict(cfg["models"]),
                             "remaining_today": relay.limiter.remaining_today()})

        def do_POST(self):
            t0 = time.time()
            if self.path.split("?")[0] != "/v1/chat/completions":
                self._close = True
                return self._err(404, "not_found", "not found")
            if not self._authed():
                self._close = True
                relay.log(None, None, 401, 0, 0)
                return self._err(401, "unauthorized", "bad or missing key")
            try:
                n = int(self.headers.get("Content-Length", ""))
                if n < 0:
                    raise ValueError
            except ValueError:
                self._close = True
                return self._err(400, "bad_request", "Content-Length required")
            if n > cfg["max_body_bytes"]:
                self._close = True  # body is not read; drop the connection
                relay.log(None, None, 413, 0, 0)
                return self._err(413, "too_large", "request body too large")
            raw = self.rfile.read(n)
            why = relay.limiter.take()
            if why:
                relay.log(None, None, 429, 0, int((time.time() - t0) * 1000))
                return self._err(429, "rate_limited", why)
            try:
                body = json.loads(raw, parse_constant=_reject_const)
                assert isinstance(body, dict)
                purpose = body.get("purpose")
                model = cfg["models"][purpose]
                assert isinstance(body.get("messages"), list) and body["messages"]
            except (ValueError, AssertionError, KeyError, TypeError):
                relay.log(None, None, 400, 0, int((time.time() - t0) * 1000))
                return self._err(400, "bad_request",
                                 'need JSON with "messages" and "purpose" of "chat" or "vision"')
            out = {k: body[k] for k in FORWARD_FIELDS if k in body}
            out["model"] = model
            out["stream"] = False
            mt = body.get("max_tokens")
            if isinstance(mt, bool) or not isinstance(mt, (int, float)) or mt != mt or mt < 1:
                mt = cfg["max_tokens_cap"]
            out["max_tokens"] = min(int(mt), cfg["max_tokens_cap"])

            status, payload, tokens = self._upstream(out)
            relay.log(purpose, model, status, tokens, int((time.time() - t0) * 1000))
            self._send(status, payload)

        def _upstream(self, out):
            try:
                key = read_go_key(cfg)
            except KeyUnavailable:
                return 502, {"error": {"code": "key_unavailable",
                                       "message": "relay has no OpenCode Go key"}}, 0
            req = urllib.request.Request(
                cfg["upstream_url"], data=json.dumps(out).encode(), method="POST",
                headers={"Authorization": "Bearer " + key, "Content-Type": "application/json",
                         "User-Agent": "Inbox2Parcel-demo-relay/0.1",
                         "x-opencode-session": relay.session})
            try:
                with urllib.request.urlopen(req, timeout=cfg["upstream_timeout"]) as r:
                    data = json.loads(r.read())
                    code = r.status
            except urllib.error.HTTPError as e:
                e.close()
                return 502, {"error": {"code": "upstream_error",
                                       "message": "upstream answered HTTP %d" % e.code}}, 0
            except (TimeoutError, http.client.HTTPException, OSError, ValueError) as e:
                if isinstance(e, TimeoutError) or "timed out" in str(getattr(e, "reason", e)):
                    return 504, {"error": {"code": "upstream_timeout",
                                           "message": "upstream took too long"}}, 0
                return 502, {"error": {"code": "upstream_unreachable",
                                       "message": "could not get a valid answer from upstream"}}, 0
            if not isinstance(data, dict):
                return 502, {"error": {"code": "upstream_error", "message": "unexpected upstream reply"}}, 0
            u = data.get("usage")
            tokens = u.get("total_tokens", 0) if isinstance(u, dict) else 0
            return code, data, tokens if isinstance(tokens, int) else 0

    return Handler


def _reject_const(c):
    raise ValueError("non-finite number")


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    path = os.environ.get("I2P_RELAY_CONFIG", os.path.join(HERE, "config.json"))
    try:
        with open(path) as f:
            over = json.load(f)
        for k, v in over.items():
            if k == "models" and isinstance(v, dict):
                cfg["models"].update(v)
            else:
                cfg[k] = v
    except FileNotFoundError:
        pass
    return cfg


def make_server(cfg, out=None):
    relay = Relay(cfg, out)
    srv = ThreadingHTTPServer((cfg["host"], cfg["port"]), make_handler(relay))
    srv.daemon_threads = True
    srv.relay = relay
    return srv


def main():
    cfg = load_config()
    srv = make_server(cfg)
    print("relay listening on http://%s:%d (chat=%s vision=%s)" % (
        cfg["host"], srv.server_address[1], cfg["models"]["chat"], cfg["models"]["vision"]), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
