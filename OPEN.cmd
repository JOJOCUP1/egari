@echo off
setlocal
cd /d "%~dp0"
start "" "frontend\index.html"
if errorlevel 1 pause
