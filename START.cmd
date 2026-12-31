@echo off
setlocal
cd /d "%~dp0"
if not exist "scripts\local.mjs" (
  echo Please extract the entire ZIP first, then open START.cmd.
  pause
  exit /b 1
)
where node.exe >nul 2>&1
if errorlevel 1 (
  if exist "%LOCALAPPDATA%\Programs\node-v26.15.0-win-x64\node.exe" set "PATH=%LOCALAPPDATA%\Programs\node-v26.15.0-win-x64;%PATH%"
)
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Open PowerShell with Node 24 or 26 active and run .\START.cmd
  pause
  exit /b 1
)
if not "%~2"=="" exit /b 1
if /I "%~1"=="--preview" (
  node scripts\local.mjs --preview
) else if "%~1"=="" (
  node scripts\local.mjs
) else (
  echo Use START.cmd or START.cmd --preview
  exit /b 1
)
if errorlevel 1 (
  echo Setup stopped. Check the message above. No need to extract the ZIP again.
  pause
  exit /b 1
)
