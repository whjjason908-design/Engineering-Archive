@echo off
setlocal
cd /d "%~dp0"
set "EA_PY="
where py >nul 2>&1
if not errorlevel 1 set "EA_PY=py -3"
if not defined EA_PY (
  where python >nul 2>&1
  if not errorlevel 1 set "EA_PY=python"
)
if not defined EA_PY goto missing
%EA_PY% "app\run_tests.py"
set "ea_test_result=%errorlevel%"
echo.
echo Test exit code: %ea_test_result%   (0 = all passed)
pause
exit /b %ea_test_result%
:missing
echo Python 3.11 or newer was not found. Read README.md.
pause
exit /b 1
