@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
node server.mjs --phone-preview
if errorlevel 1 pause
