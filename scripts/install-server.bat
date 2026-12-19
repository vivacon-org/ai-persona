@echo off
setlocal
REM Builds the client, stops any existing server on WEB_PORT, and runs the AI Persona
REM web server attached to this terminal (live logs, press Ctrl+C to stop).
REM   scripts\install-server.bat           build and run in foreground
REM   scripts\install-server.bat --remove  stop server and remove any login auto-start entry

set "TASK_NAME=AIPersonaServer"
if "%WEB_PORT%"=="" set "WEB_PORT=8787"
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "CLIENT_DIR=%ROOT%\client"
set "SERVER_DIR=%ROOT%\server"
set "LOGS_DIR=%SERVER_DIR%\logs"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "STARTUP_VBS=%STARTUP_DIR%\%TASK_NAME%.vbs"

if /i "%~1"=="--remove" (
  schtasks /End /TN "%TASK_NAME%" >nul 2>&1
  schtasks /Delete /TN "%TASK_NAME%" /F >nul 2>&1
  if exist "%STARTUP_VBS%" del /F /Q "%STARTUP_VBS%" >nul 2>&1
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING') do taskkill /PID %%a /T /F >nul 2>&1
  echo Removed %TASK_NAME%.
  exit /b 0
)

if not exist "%LOGS_DIR%" mkdir "%LOGS_DIR%"

if not exist "%CLIENT_DIR%\node_modules" (
  pushd "%CLIENT_DIR%"
  call npm install || exit /b 1
  popd
)
if not exist "%SERVER_DIR%\node_modules" (
  pushd "%SERVER_DIR%"
  call npm install || exit /b 1
  popd
)

pushd "%CLIENT_DIR%"
call npm run build >nul || exit /b 1
popd

REM Stop any existing server on WEB_PORT.
schtasks /End /TN "%TASK_NAME%" >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING') do (
  echo Stopping existing process on port %WEB_PORT% (PID %%a^)...
  taskkill /PID %%a /T /F >nul 2>&1
)

REM Run attached to this terminal so logs stream live and Ctrl+C stops the server.
echo Running: http://localhost:%WEB_PORT% (press Ctrl+C to stop)
cd /d "%SERVER_DIR%"
call "%SERVER_DIR%\node_modules\.bin\tsx.cmd" src\node\node.ts