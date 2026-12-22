@echo off
cd /d %~dp0
set DICT=03_SYSTEMS\live_subtitle_translator\data\lol_dictionary.json
if exist %DICT% copy /y %DICT% %TEMP%\lol_dictionary_local.json >nul
git checkout -- %DICT% 2>nul
git pull
if exist %TEMP%\lol_dictionary_local.json (
  node 03_SYSTEMS\live_subtitle_translator\merge_dictionary.mjs %TEMP%\lol_dictionary_local.json %DICT% %DICT%
)
pause
