#!/usr/bin/env bash
set -euo pipefail

# FluidSim Studio — Modern Linux Installer (Node.js / Vite / TypeScript)
# Replaces the obsolete legacy Python/PySide6 installer.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "==> FluidSim Studio Linux Setup"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 20) is required. Install Node.js 20+ via your package manager or nvm." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js v20+ is required (found $(node -v))." >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required." >&2
  exit 1
fi

echo "==> Installing Node.js dependencies..."
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

echo "==> Running type check & production build..."
npm run lint
npm run build

echo ""
echo "FluidSim Studio installed successfully."
echo "Start locally with: ./run.sh"
echo "Or run tests with:  npm test"
