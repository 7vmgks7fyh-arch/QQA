@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   正在启动 MOSS-LIVE 语音桥...
echo   手机地址会打印在下面的日志里。
echo.
node voice-server.mjs
echo.
echo   服务已退出。按任意键关闭窗口。
pause >nul
