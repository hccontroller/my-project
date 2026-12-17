@echo off
echo ============================================
echo   OA System - Rebind local path for migration
echo ============================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0bind-path.ps1"
echo.
echo Done. Open the app card in WorkBuddy to continue.
echo.
pause
