#!/usr/bin/env bash
set -euo pipefail

# FluidSim Studio — Apple macOS Double-Click Launcher
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> FluidSim Studio (macOS Launcher)"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ is required. Install via Homebrew (brew install node) or nodejs.org." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "==> Installing Node.js dependencies..."
  npm install
fi

if [ ! -d dist ]; then
  echo "==> Building FluidSim Studio production bundle..."
  npm run build
fi

export VITE_HOST="127.0.0.1"
echo "==> Launching FluidSim Studio at http://127.0.0.1:3000"
(sleep 1 && open "http://127.0.0.1:3000") &
exec npx vite preview --host 127.0.0.1 --port 3000
