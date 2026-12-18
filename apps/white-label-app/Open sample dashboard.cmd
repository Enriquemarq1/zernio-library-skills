@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\express\package.json" (
  echo Run npm ci --ignore-scripts in this folder first.
  pause
  exit /b 1
)
set "PORT=43761"
node scripts/demo.mjs --open-inbox
if errorlevel 1 pause
