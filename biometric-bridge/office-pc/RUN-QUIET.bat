@echo off
setlocal
cd /d "%~dp0"
set "PY="
py --version >nul 2>&1
if not errorlevel 1 set "PY=py"
if not defined PY (
  python --version >nul 2>&1
  if not errorlevel 1 set "PY=python"
)
if not defined PY exit /b 1
%PY% bridge.py --once >> helper-log.txt 2>&1
