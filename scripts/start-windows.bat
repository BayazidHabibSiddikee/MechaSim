@echo off
setlocal enabledelayedexpansion

REM FluidSim Studio - Windows Local Launcher
cd /d "%~dp0\.."

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is required. Download from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo ==^> Installing Node.js dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)

if not exist "dist" (
  echo ==^> Building FluidSim Studio production bundle...
  call npm run build
  if errorlevel 1 exit /b 1
)

set VITE_HOST=127.0.0.1
echo ==^> Starting FluidSim Studio on http://127.0.0.1:3000
call npx vite preview --host 127.0.0.1 --port 3000
endlocal
