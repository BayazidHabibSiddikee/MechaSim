@echo off
REM MechaSim — Windows Desktop Launcher (From Simulation to Creation)
REM Starts MechaSim locally on http://127.0.0.1:3000 with loopback security.

cd /d "%~dp0"

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo Error: Node.js 20+ is required. Download it from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo ==> Installing MechaSim dependencies...
  call npm install
)

if not exist "dist" (
  echo ==> Building MechaSim production bundle...
  call npm run build
)

echo ==> Starting MechaSim on http://127.0.0.1:3000 ...
call npx vite preview --host 127.0.0.1 --port 3000
