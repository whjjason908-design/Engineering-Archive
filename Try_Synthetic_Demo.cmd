@echo off
setlocal
cd /d "%~dp0"
rem Prefers the bundled runtime; falls back to an installed Python 3.11+.
rem Each way runs the program once: an error exit is shown, never retried.
if exist "%~dp0runtime\python.exe" (
  "%~dp0runtime\python.exe" "app\demo_ui.py" --launch
  goto done
)
where py >nul 2>&1
if not errorlevel 1 (
  py -3 "app\demo_ui.py" --launch
  goto done
)
where python >nul 2>&1
if not errorlevel 1 (
  python "app\demo_ui.py" --launch
  goto done
)
echo The bundled runtime folder is missing and Python 3.11 or newer was not found.
echo Extract the whole zip again, or see the instructions text file in this folder.
pause
exit /b 1
:done
if errorlevel 1 pause
exit /b
