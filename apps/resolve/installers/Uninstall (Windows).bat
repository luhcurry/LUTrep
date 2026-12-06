@echo off
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs" & exit /b)
rmdir /s /q "%ProgramData%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.lutrep.resolve"
echo LUTrep removed. Your LUTs are kept.
pause
