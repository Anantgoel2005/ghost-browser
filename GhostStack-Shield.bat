@echo off
title GhostStack Shield
cd /d "%~dp0"
echo ===================================================
echo   GhostStack Shield - System-Wide DPI Evasion
echo ===================================================
echo Starting proxy and opening dashboard window...
echo.
node scripts\ghoststack-gui.mjs
pause
