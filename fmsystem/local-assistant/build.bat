@echo off
chcp 65001 >nul
echo ============================================
echo   打包 进销存本地助手 为 exe
echo ============================================

cd /d "%~dp0"

python -m PyInstaller --noconfirm --clean --onefile ^
  --name "进销存本地助手" ^
  --add-data "web;web" ^
  --hidden-import pypdf ^
  --hidden-import openpyxl ^
  --hidden-import requests ^
  --hidden-import pypdfium2 ^
  --hidden-import core.paths ^
  --hidden-import winrt.windows.media.ocr ^
  --hidden-import winrt.windows.globalization ^
  --hidden-import winrt.windows.graphics.imaging ^
  --hidden-import winrt.windows.storage ^
  --hidden-import winrt.windows.storage.streams ^
  --hidden-import winrt.windows.foundation ^
  --hidden-import winrt.windows.foundation.collections ^
  main.py

echo.
echo ============================================
echo   打包完成，exe 位于 dist\进销存本地助手.exe
echo ============================================
pause
