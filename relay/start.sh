#!/bin/sh
# Start the relay and a Cloudflare quick tunnel; print the public URL and demo key.
cd "$(dirname "$0")" || exit 1
D=$(pwd)
mkdir -p run
if [ -f run/relay.pid ] && kill -0 "$(cat run/relay.pid)" 2>/dev/null; then
  echo "already running; run ./stop.sh first" >&2; exit 1
fi
[ -x bin/cloudflared ] || { echo "bin/cloudflared missing" >&2; exit 1; }
: > run/relay.log; : > run/tunnel.log
nohup python3 relay.py >> run/relay.log 2>&1 &
echo $! > run/relay.pid
nohup bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8790 >> run/tunnel.log 2>&1 &
echo $! > run/tunnel.pid
# wait for the relay (demo-key is created on its first start)
i=0
while [ ! -s "$D/demo-key" ] && [ $i -lt 50 ]; do sleep 0.2; i=$((i+1)); done
# wait for the public URL
URL=""; i=0
while [ -z "$URL" ] && [ $i -lt 90 ]; do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' run/tunnel.log | head -1)
  [ -n "$URL" ] || sleep 1
  i=$((i+1))
done
if [ -z "$URL" ]; then echo "no tunnel URL after 90 s; see run/tunnel.log" >&2; ./stop.sh; exit 1; fi
echo "Relay address: $URL"
echo "Demo key:      $(cat "$D/demo-key")"
