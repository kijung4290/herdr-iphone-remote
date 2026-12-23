@echo off
rem Double-click to install (Herdr). For VS Code terminals instead: install.bat vscode
rem Runs install.ps1 with execution policy bypass for this run only.
set "MODE=%~1"
if "%MODE%"=="" set "MODE=auto"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -RemoteHost %MODE%
pause
