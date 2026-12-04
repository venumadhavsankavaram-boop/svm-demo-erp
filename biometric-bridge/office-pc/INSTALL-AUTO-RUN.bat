@echo off
setlocal
cd /d "%~dp0"
title Biometric helper - run automatically every 5 minutes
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
schtasks /delete /f /tn "SVM Biometric Helper" >nul 2>&1
schtasks /create /f /sc minute /mo 5 /tn "SVM Biometric Helper" /tr "wscript.exe \"%~dp0RUN-QUIET.vbs\""
if errorlevel 1 (
  echo.
  echo SOMETHING WENT WRONG - the automatic run was NOT set up. Please send a photo of this window.
  pause
  exit /b 1
)
schtasks /run /tn "SVM Biometric Helper" >nul 2>&1
echo.
echo Done. The helper now runs by itself every 5 minutes while this computer is on.
echo Its notes are saved in helper-log.txt in this folder.
echo To stop it later: open Task Scheduler and delete "SVM Biometric Helper".
pause
