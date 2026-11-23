#!/usr/bin/env bash
set -euo pipefail

# FluidSim Studio — Linux Local Launcher (Vite Web Studio)
# Defaults to strict loopback binding (127.0.0.1:3000) for local desktop security.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

HOST="${VITE_HOST:-127.0.0.1}"
PORT="${PORT:-3000}"
MODE="${1:-preview}"

if [ ! -d node_modules ]; then
  echo "Dependencies not installed. Running ./install.sh first..."
  bash "$ROOT_DIR/install.sh"
fi

if [ "$MODE" = "dev" ]; then
  echo "==> Starting FluidSim Studio (dev server) at http://${HOST}:${PORT}"
  exec npx vite --host "$HOST" --port "$PORT"
else
  if [ ! -d dist ]; then
    echo "==> Building production bundle..."
    npm run build
  fi
  echo "==> Starting FluidSim Studio at http://${HOST}:${PORT}"
  exec npx vite preview --host "$HOST" --port "$PORT"
fi
