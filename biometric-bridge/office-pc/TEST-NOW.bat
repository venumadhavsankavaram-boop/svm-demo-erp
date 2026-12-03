@echo off
setlocal
cd /d "%~dp0"
title Biometric helper - test (sends nothing)
set "PY="
py --version >nul 2>&1
if not errorlevel 1 set "PY=py"
if not defined PY (
  python --version >nul 2>&1
  if not errorlevel 1 set "PY=python"
)
if not defined PY (
  echo Python is not installed. Install it from python.org/downloads and tick "Add python.exe to PATH".
  pause
  exit /b 1
)
%PY% -m pip install --quiet pyzk
%PY% bridge.py --test
echo.
pause
