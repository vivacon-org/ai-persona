#!/bin/zsh
# Runs the AI Persona web server on this Mac all the time (starts at login, restarts if it stops).
#   ./scripts/install-server.sh           install or update
#   ./scripts/install-server.sh --remove  uninstall
set -euo pipefail
LABEL=com.aipersona.web
PLIST=~/Library/LaunchAgents/$LABEL.plist
ROOT=${0:A:h:h}
NODE_DIR=${$(command -v node):h}
PORT=${WEB_PORT:-8787}
LOGS=$ROOT/server/logs
mkdir -p "$LOGS"
launchctl bootout gui/$UID/$LABEL 2>/dev/null || true
lsof -ti tcp:"$PORT" | xargs kill -9 2>/dev/null || true
if [[ "${1:-}" == "--remove" ]]; then rm -f "$PLIST"; echo "Removed."; exit 0; fi
[[ -d "$ROOT/client/node_modules" ]] || (cd "$ROOT/client" && npm install)
[[ -d "$ROOT/server/node_modules" ]] || (cd "$ROOT/server" && npm install)
(cd "$ROOT/client" && npm run build >/dev/null)
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$ROOT/server/node_modules/.bin/tsx</string><string>src/node/node.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT/server</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$NODE_DIR:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOGS/web.log</string>
  <key>StandardErrorPath</key><string>$LOGS/web.log</string>
</dict></plist>
EOF
launchctl bootstrap gui/$UID "$PLIST"
echo "Running: http://localhost:8787  (log: $LOGS/web.log)"
