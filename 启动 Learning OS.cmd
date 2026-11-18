@echo off
cd /d "%~dp0"
echo 正在构建并启动 Learning OS，浏览器会自动打开 http://localhost:5180/
echo 关闭这个窗口即停止本机服务；安装到桌面后，断网也能从桌面图标打开。
echo.
call npm.cmd run start
pause
