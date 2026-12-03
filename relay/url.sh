#!/bin/sh
# The relay's current public address and demo key.
#   ./url.sh        print them
#   ./url.sh --js   print web/js/ai-config.js, which turns AI replies on in the page
# The address comes from the running tunnel itself: cloudflared's local metrics server answers /quicktunnel.
D=$(cd "$(dirname "$0")" && pwd)
PID=$(systemctl --user show -p MainPID --value inbox2parcel-tunnel 2>/dev/null)
PORT=$(ss -ltnpH 2>/dev/null | grep "pid=$PID," | grep -o '127\.0\.0\.1:[0-9]*' | head -1)
HOST=$([ -n "$PORT" ] && curl -s -m 5 "http://$PORT/quicktunnel" | grep -o '[a-z0-9-]*\.trycloudflare\.com')
[ -n "$HOST" ] || { echo "no tunnel address yet: systemctl --user status inbox2parcel-tunnel" >&2; exit 1; }
URL="https://$HOST"
KEY=$(cat "$D/demo-key")
if [ "$1" = "--js" ]; then
  printf "(globalThis.I2P = globalThis.I2P || {}).AI_CONFIG = { url: '%s', key: '%s' };\n" "$URL" "$KEY"
else
  echo "Relay address: $URL"
  echo "Demo key:      $KEY"
fi
