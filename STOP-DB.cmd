@echo off
setlocal
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Programs\node-v26.15.0-win-x64\node.exe" set "PATH=%LOCALAPPDATA%\Programs\node-v26.15.0-win-x64;%PATH%"
node scripts\local.mjs --stop
pause
