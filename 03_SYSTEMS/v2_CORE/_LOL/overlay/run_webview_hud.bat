@echo off
chcp 65001 >nul
echo Starting Sovereign HUD v3.0 (WebView2 Transparent Overlay)...
"D:\my_work\.venv\Scripts\python.exe" "D:\my_work\03_SYSTEMS\v2_CORE\_LOL\overlay\run_webview_hud.py" %*
