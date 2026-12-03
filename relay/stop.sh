#!/bin/sh
# Stop the tunnel and the relay.
cd "$(dirname "$0")" || exit 1
for n in tunnel relay; do
  f=run/$n.pid
  if [ -f "$f" ]; then
    p=$(cat "$f")
    if kill -0 "$p" 2>/dev/null; then
      kill "$p" 2>/dev/null
      i=0; while kill -0 "$p" 2>/dev/null && [ $i -lt 25 ]; do sleep 0.2; i=$((i+1)); done
      kill -9 "$p" 2>/dev/null
    fi
    rm -f "$f"
  fi
done
echo "relay and tunnel stopped"
