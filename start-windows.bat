@echo off
cd /d "%~dp0"
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)" >nul 2>&1
if errorlevel 1 (
 echo Please install Node.js 24 or newer from https://nodejs.org/
 pause
 exit /b 1
)
echo Open http://127.0.0.1:4221 in your browser.
echo Keep this window open. Press Ctrl+C to stop.
node server/index.js
pause
