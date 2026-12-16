@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "WB_PY=C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe"
if exist "%WB_PY%" (
    "%WB_PY%" main.py
) else (
    python main.py
)
if errorlevel 1 pause
