@echo off
cd /d "%~dp0.."
node scripts/dev.mjs desktop
if errorlevel 1 pause
