@echo off
setlocal
cd /d "%~dp0" || exit /b 1

node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer must be available in PATH.
  pause
  exit /b 1
)

set "HOST=0.0.0.0"
if not defined PORT set "PORT=4221"
echo Computer: http://127.0.0.1:%PORT%/
echo Phone on the same Wi-Fi: use the address for your Wi-Fi adapter below.
powershell.exe -NoProfile -Command "Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | ForEach-Object { $adapter = $_.InterfaceAlias; $_.IPv4Address | ForEach-Object { '{0}: http://{1}:{2}/' -f $adapter, $_.IPAddress, $env:PORT } }"
echo Keep this window open. Press Ctrl+C to stop.
echo If the port is already in use, stop the other MaintainStuff server first.
node server/index.js
pause
