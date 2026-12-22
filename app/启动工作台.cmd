@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
node launch.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4321/"
