@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Install Node.js 24 LTS and open this again.
 pause
 exit /b 1
)
if not exist "node_modules\express\package.json" (
 echo Installing the project's locked packages for first use...
 call npm ci --ignore-scripts --no-audit --no-fund
 if errorlevel 1 (
  pause
  exit /b 1
 )
)
node scripts/open-mail.mjs --open
if errorlevel 1 pause
