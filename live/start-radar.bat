@echo off
chcp 65001 >nul
title 型態雷達 即時報價
cd /d "%~dp0"
:loop
echo 啟動即時報價伺服器...
node live.mjs
echo 伺服器停止了，10 秒後自動重新啟動（要結束請直接關閉這個視窗）
timeout /t 10 /nobreak >nul
goto loop
