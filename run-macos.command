#!/usr/bin/env bash
set -euo pipefail

# MechaSim — Apple macOS Double-Clickable Desktop Launcher (From Simulation to Creation)
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HOST="${VITE_HOST:-127.0.0.1}"
PORT="${PORT:-3000}"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 20) is required on macOS. Install via https://nodejs.org or 'brew install node'." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "==> Installing MechaSim dependencies..."
  npm install
fi

if [ ! -d dist ]; then
  echo "==> Building MechaSim production bundle..."
  npm run build
fi

echo "==> Starting MechaSim on http://${HOST}:${PORT}"
exec npx vite preview --host "$HOST" --port "$PORT"
