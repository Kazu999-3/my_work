@echo off
cd /d %~dp0
echo Restarting subtitle translator (extension server + screen)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8765 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3456 ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>&1
timeout /t 1 /nobreak >nul
if exist .venv\Scripts\python.exe (
    start "Subtitle Server" .venv\Scripts\python.exe server.py
) else (
    start "Subtitle Server" python server.py
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Screen will not start. Install LTS from https://nodejs.org/
  pause
  exit /b 1
)
echo Starting screen. Browser will open. If not, open http://127.0.0.1:3456
node server.mjs
pause
