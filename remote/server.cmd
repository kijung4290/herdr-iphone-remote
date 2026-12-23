@echo off
rem Keeps the Herdr remote server running. 75: new version, start again now. 77: another one is running, stop.
cd /d "%~dp0app"
:loop
"%REMOTE_NODE%" herdr-server.js
if "%errorlevel%"=="77" exit /b 0
if "%errorlevel%"=="75" goto loop
ping -n 4 127.0.0.1 >nul
goto loop
