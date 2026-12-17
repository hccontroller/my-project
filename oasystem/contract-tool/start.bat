@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 合同自动生成系统

echo.
echo   ============================================
echo      合同自动生成系统  正在启动...
echo   ============================================
echo.

set "PY=C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe"
if not exist "%PY%" set "PY=python"

rem 服务已在运行时直接打开界面，避免端口占用导致启动失败后窗口一闪而过
"%PY%" -c "import socket,sys;s=socket.socket();r=s.connect_ex(('127.0.0.1',5000));s.close();sys.exit(0 if r==0 else 1)" >nul 2>nul
if not errorlevel 1 (
  echo   检测到服务已在运行，正在打开浏览器界面...
  start "" "http://127.0.0.1:5000"
  echo.
  echo   界面已打开。本窗口可直接关闭；要停止服务，请关闭原来那个命令行窗口。
  echo.
  pause
  exit /b 0
)

"%PY%" -c "import flask, xlrd, olefile, win32com" >nul 2>nul
if errorlevel 1 (
  echo   首次运行，正在安装所需依赖，请稍候...
  "%PY%" -m pip install xlrd olefile openpyxl flask pywin32
  echo.
)

echo   服务地址： http://127.0.0.1:5000
echo   启动后浏览器会自动打开；关闭本窗口即停止服务。
echo.
"%PY%" app.py

echo.
echo   服务已停止。
pause
