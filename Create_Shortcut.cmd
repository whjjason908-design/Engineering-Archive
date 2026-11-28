@echo off
setlocal
rem Creates "Engineering Archive" on the desktop with the bookshelf icon.
rem Supports both bundled standalone runtime\pythonw.exe and system-installed Python.
cd /d "%~dp0"
set "EA_HOME=%~dp0"
if not exist "%EA_HOME%app\ea_web\static\icons\app.ico" (
  echo The icon file is missing. Extract the whole zip again.
  pause
  exit /b 1
)
set "EA_PY="
set "EA_PYW="
if exist "%EA_HOME%runtime\python.exe" (
  set "EA_PY=%EA_HOME%runtime\python.exe"
  if exist "%EA_HOME%runtime\pythonw.exe" set "EA_PYW=%EA_HOME%runtime\pythonw.exe"
)
if not defined EA_PY (
  where py >nul 2>&1
  if not errorlevel 1 set "EA_PY=py -3"
)
if not defined EA_PY (
  where python >nul 2>&1
  if not errorlevel 1 set "EA_PY=python"
)
if not defined EA_PY (
  echo The bundled runtime folder is missing and Python 3.11 or newer was not found. Extract the whole zip again.
  pause
  exit /b 1
)
if not defined EA_PYW (
  for /f "usebackq delims=" %%i in (`%EA_PY% -c "import sys, pathlib; p = pathlib.Path(sys.executable).with_name('pythonw.exe'); print(p if p.is_file() else '')"`) do set "EA_PYW=%%i"
)
if defined EA_PYW (
  echo Using "%EA_PYW%"
) else (
  echo pythonw.exe was not found; the shortcut will start with a minimised console instead.
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$home2 = $env:EA_HOME; $q = [string][char]34;" ^
  "$desk = [Environment]::GetFolderPath('Desktop');" ^
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desk 'Engineering Archive.lnk'));" ^
  "if ($env:EA_PYW) { $s.TargetPath = $env:EA_PYW; $s.Arguments = $q + (Join-Path $home2 'app\launch.py') + $q; $s.WindowStyle = 1 }" ^
  "else { $s.TargetPath = $env:ComSpec; $s.Arguments = '/c ' + $q + $q + (Join-Path $home2 'Launch_Windows.cmd') + $q + $q; $s.WindowStyle = 7 }" ^
  "$s.WorkingDirectory = $home2;" ^
  "$s.IconLocation = (Join-Path $home2 'app\ea_web\static\icons\app.ico') + ',0';" ^
  "$s.Description = 'Engineering Archive';" ^
  "$s.Save();"^
  "$send = Join-Path ([Environment]::GetFolderPath('SendTo')) 'Engineering Archive.lnk';"^
  "Copy-Item -LiteralPath (Join-Path $desk 'Engineering Archive.lnk') -Destination $send -Force"
if errorlevel 1 goto failed
if exist "%EA_HOME%runtime\python.exe" (
  "%EA_HOME%runtime\python.exe" "%EA_HOME%app\ea_web\winshell.py" shortcut desktop
) else (
  %EA_PY% "%EA_HOME%app\ea_web\winshell.py" shortcut desktop
)
goto done
:failed
echo Could not create the shortcut. You can make one by hand: right-click Launch_Windows.cmd, Create shortcut,
echo then Properties, Change Icon, and choose app\ea_web\static\icons\app.ico.
pause
exit /b 1
:done
echo Done: "Engineering Archive" is on your desktop. Right-click it and choose "Pin to taskbar" if you like.
echo Drop files or folders on the shortcut, or right-click them and choose Send to, Engineering Archive, to add them.
echo If you pinned an older version of the shortcut, unpin it first and pin the new one.
echo If the program ever fails to start from the shortcut, run Launch_Windows.cmd to see why,
echo or open logs\engineering-archive.log.
pause
