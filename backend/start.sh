#!/usr/bin/env bash
set -euo pipefail

# Launch bgutil PO token server strictly on localhost:4416
(
  cd /opt/bgutil/server/node_modules
  exec deno run --allow-env --allow-net --allow-ffi=. --allow-read=. ../src/main.ts -H 127.0.0.1 -p 4416
) &

# Poll http://127.0.0.1:4416/ping for up to 8 seconds
ready=0
for _ in $(seq 1 16); do
  if curl -fsS -m 1 http://127.0.0.1:4416/ping >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 0.5
done

if [ "$ready" -eq 1 ]; then
  echo "[start.sh] bgutil PO token server ready on 127.0.0.1:4416"
else
  echo "[start.sh] WARNING: bgutil PO token server did not respond on 127.0.0.1:4416 within 8s; continuing anyway" >&2
fi

exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-8000}"
