@echo off
cd /d %~dp0
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install LTS from https://nodejs.org/
  pause
  exit /b 1
)
echo Starting subtitle translator. Browser will open.
echo If not, open http://127.0.0.1:3456
node server.mjs
pause
