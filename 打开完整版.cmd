@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if exist "growth-workbench-next\launch.mjs" cd growth-workbench-next
if exist "app\launch.mjs" cd app
node launch.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:4321/"
