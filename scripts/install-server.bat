@echo off
setlocal
REM Runs the AI Persona web server on Windows at login via Task Scheduler.
REM   scripts\install-server.bat           install or update
REM   scripts\install-server.bat --remove  uninstall

set "TASK_NAME=AIPersonaServer"
if "%WEB_PORT%"=="" set "WEB_PORT=8787"
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "CLIENT_DIR=%ROOT%\client"
set "SERVER_DIR=%ROOT%\server"
set "LOGS_DIR=%SERVER_DIR%\logs"

if /i "%~1"=="--remove" (
  schtasks /End /TN "%TASK_NAME%" >nul 2>&1
  schtasks /Delete /TN "%TASK_NAME%" /F >nul 2>&1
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

set "RUN_CMD=cmd.exe /c \"cd /d \"\"%SERVER_DIR%\"\" && \"\"%SERVER_DIR%\node_modules\.bin\tsx.cmd\"\" src\node\node.ts >> \"\"%LOGS_DIR%\web.log\"\" 2>&1\""

schtasks /End /TN "%TASK_NAME%" >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING') do taskkill /PID %%a /T /F >nul 2>&1
schtasks /Create /TN "%TASK_NAME%" /SC ONLOGON /RL LIMITED /F /TR "%RUN_CMD%" >nul || exit /b 1
schtasks /Run /TN "%TASK_NAME%" >nul || exit /b 1

echo Running: http://localhost:8787  (log: %LOGS_DIR%\web.log)
