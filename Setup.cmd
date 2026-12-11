@echo off
rem One-time setup on a new PC: downloads what Spotlight AI needs into this folder.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed for the setup. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)

echo Installing Spotlight AI's components. This downloads about 600 MB and takes a few minutes...
call npm install --no-fund --no-audit
if errorlevel 1 (
  echo.
  echo The installation failed. Check your internet connection and run this again.
  pause
  exit /b 1
)

rem npm does not always fetch Electron's program file; fetch it explicitly if it is missing.
if not exist "node_modules\electron\dist\electron.exe" call node "node_modules\electron\install.js"
if not exist "node_modules\electron\dist\electron.exe" (
  echo.
  echo Electron could not be downloaded. Check your internet connection and run this again.
  pause
  exit /b 1
)

echo.
echo Done. Start Spotlight AI with "Start Spotlight.cmd".
pause
