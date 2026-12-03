# Inbox2Parcel demo relay

The browser-only demo in `web/` uses this relay for the AI replies to customer chats (Lab 3).

A small Python 3 (standard library only) relay between the browser-only demo page and the OpenCode Go API.
OpenCode sends no CORS headers, so a page cannot call it directly. The relay runs on the Fedora box, holds the
Go key, and a Cloudflare quick tunnel gives it a temporary https address for the demo.

- Listens on `127.0.0.1:8790`. Auth is `Authorization: Bearer <demo key>`. The demo key is random, created on the
  first start, stored chmod 600 in `~/inbox2parcel-relay/demo-key`. It is not the Go key.
- `GET /health` (needs the key) returns the chosen models and `remaining_today`.
- `POST /v1/chat/completions` takes an OpenAI-style body plus `"purpose": "chat"` or `"vision"`. The relay picks
  the model for that purpose; a `model` sent by the client is ignored. Only `messages`, `tools`, `tool_choice`,
  `response_format`, `temperature` and `max_tokens` are forwarded; streaming is turned off.
- Errors: `{"error": {"code", "message"}}` with 401 (bad key), 413 (too big), 429 (limit), 502 (upstream failure,
  or no Go key), 504 (upstream timeout). Upstream error bodies are not passed on.
- The Go key is read at request time from the `opencode-go` entry of `~/.local/share/opencode/auth.json`
  (or env `OPENCODE_GO_KEY`). It is never logged, printed or returned. The log has one line per request
  (time, purpose, model, status, tokens, ms), never content.

## Always on (Fedora user services)

The relay and its quick tunnel run all the time as `systemd --user` services (lingering is on, so they survive
logout and reboot, and restart if they crash). Install once from this folder on Fedora:

    cp systemd/*.service ~/.config/systemd/user/ && systemctl --user daemon-reload
    systemctl --user enable --now inbox2parcel-relay inbox2parcel-tunnel

The page reads the address and key from `web/js/ai-config.js` (git-ignored, so a fresh clone has none and runs with
AI replies off; copy `web/` to the pendrive from the Mac). The address changes only when the tunnel restarts (for
example when Fedora reboots); the page then shows "AI couldn't reply". Write the file again from the Mac and recopy it:

    ssh fedora '~/inbox2parcel-relay/url.sh --js' > ~/Inbox2Parcel/web/js/ai-config.js

`./url.sh` alone prints the address (asked from the running tunnel) and key.
Logs: `journalctl --user -u inbox2parcel-relay -u inbox2parcel-tunnel`.
Tests (no network, no key needed): `python3 tests/test_relay.py`.

## Limits

Body at most 8 MB; 30 requests a minute; 400 a day (counted in memory, reset on restart or at midnight);
`max_tokens` clamped to 2000; upstream timeout 90 s. Change them in `config.json` next to `relay.py`
(keys as in `DEFAULT_CONFIG`, e.g. `{"per_day": 200}`) or point `I2P_RELAY_CONFIG` at another file.

## Models (chosen 2026-12-03 by a live test, 13 successful calls)

Chat and vision both use `deepseek-v4.1-flash`: correct tool calls on 3 Banglish messages, friendly follow-up,
and the only model that read the receipt number correctly. It "thinks" first, so for vision keep `max_tokens`
at 2000 (a handwritten receipt used about 1000 reasoning tokens). Each call costs roughly 0.02 to 0.1 cent.
Alternatives tried: `hy4-flash` (same tool behaviour, but ran out of tokens on the handwritten receipt) and
`glm-5.3-flash` (fast, but misread the receipt number). Change `models` in `config.json` to switch.

## Why not the free models

OpenCode's `-free` models are restricted to the OpenCode client; third-party clients such as this relay are not
allowed to use them. The demo therefore uses the paid Go models, inside the existing $10/month plan.
