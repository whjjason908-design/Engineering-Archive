@echo off
setlocal
cd /d "%~dp0"

for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
set "BIN_PATH=%ROOT_DIR%\engineering-archive.exe"
set "ICON_PATH=%ROOT_DIR%\app\ea_web\static\icons\app.ico"
set "SHORTCUT=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Engineering Archive.lnk"

if /i "%~1"=="--uninstall" goto :uninstall
if /i "%~1"=="--register" goto :register

where cargo >nul 2>nul
if errorlevel 1 (
  echo Error: cargo not found. Install Rust first: https://rustup.rs
  pause
  exit /b 1
)

echo Building Engineering Archive native window launcher (release)...
cargo build --release
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)

copy /y "target\release\engineering-archive.exe" "%BIN_PATH%" >nul
if errorlevel 1 (
  echo Failed to copy binary to project root.
  pause
  exit /b 1
)

echo Cleaning target\ build artifacts...
cargo clean

echo Built: "%BIN_PATH%"

:register
if not exist "%BIN_PATH%" (
  echo Error: "%BIN_PATH%" not found. Run build.cmd first.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut('%SHORTCUT%');" ^
  "$s.TargetPath = '%BIN_PATH%';" ^
  "$s.WorkingDirectory = '%ROOT_DIR%';" ^
  "if (Test-Path '%ICON_PATH%') { $s.IconLocation = '%ICON_PATH%,0' };" ^
  "$s.Description = 'Engineering Archive';" ^
  "$s.Save()"
if errorlevel 1 (
  echo Warning: could not register Start Menu shortcut.
) else (
  echo Registered in Start Menu search: "%SHORTCUT%"
)
goto :eof

:uninstall
if exist "%SHORTCUT%" del /f /q "%SHORTCUT%"
echo Removed Start Menu shortcut.
endlocal
