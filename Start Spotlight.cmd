@echo off
rem Starts Spotlight AI in the background (tray icon; Alt+` opens the bar).
if not exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo Spotlight AI is not set up on this PC yet. Run "Setup.cmd" in this folder first.
  pause
  exit /b 1
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
