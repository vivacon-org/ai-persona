#!/bin/zsh
# Builds the client, stops any existing server on WEB_PORT, and runs the AI Persona
# web server attached to this terminal (live logs, press Ctrl+C to stop).
#   ./scripts/install-server.sh           build and run in foreground
#   ./scripts/install-server.sh --remove  stop server and remove any login auto-start entry
set -euo pipefail
LABEL=com.aipersona.web
PLIST=~/Library/LaunchAgents/$LABEL.plist
ROOT=${0:A:h:h}
PORT=${WEB_PORT:-8787}
LOGS=$ROOT/server/logs

stop_existing() {
  launchctl bootout gui/$UID/$LABEL 2>/dev/null || true
  local pids
  pids=$(lsof -ti tcp:"$PORT" -sTCP:LISTEN 2>/dev/null || true)
  if [[ -n "$pids" ]]; then
    echo "Stopping existing process on port $PORT (PID ${pids//$'\n'/, })..."
    kill -9 ${=pids} 2>/dev/null || true
  fi
}

if [[ "${1:-}" == "--remove" ]]; then
  stop_existing
  rm -f "$PLIST"
  echo "Removed."
  exit 0
fi

mkdir -p "$LOGS"
[[ -d "$ROOT/client/node_modules" ]] || (cd "$ROOT/client" && npm install)
[[ -d "$ROOT/server/node_modules" ]] || (cd "$ROOT/server" && npm install)
(cd "$ROOT/client" && npm run build >/dev/null)

stop_existing

echo "Running: http://localhost:$PORT (press Ctrl+C to stop)"
cd "$ROOT/server"
exec "$ROOT/server/node_modules/.bin/tsx" src/node/node.ts
