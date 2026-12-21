@echo off
chcp 65001 >nul
cd /d %~dp0
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js が見つかりません。https://nodejs.org/ から LTS 版を入れてください。
  pause
  exit /b 1
)
echo 字幕翻訳ツールを起動します。ブラウザが自動で開きます。
echo 開かない場合は http://127.0.0.1:3456 を開いてください。
echo 終わるときはこの画面を閉じてください。
node server.mjs
pause
