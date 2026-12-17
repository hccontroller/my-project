@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo  从云端数据生成保真合同（需本机已安装 WPS 或 Excel）
echo ============================================================
echo.
python generate_from_json.py %1
echo.
echo 生成完成。按任意键关闭...
pause >nul
