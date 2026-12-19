@echo off
setlocal
REM Runs the AI Persona web server on Windows at login (Task Scheduler if elevated,
REM otherwise per-user Startup folder + hidden background process - no admin needed).
REM   scripts\install-server.bat           install or update
REM   scripts\install-server.bat --remove  uninstall

set "TASK_NAME=AIPersonaServer"
if "%WEB_PORT%"=="" set "WEB_PORT=8787"
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "CLIENT_DIR=%ROOT%\client"
set "SERVER_DIR=%ROOT%\server"
set "LOGS_DIR=%SERVER_DIR%\logs"
set "LAUNCHER=%ROOT%\scripts\run-server.cmd"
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
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING') do taskkill /PID %%a /T /F >nul 2>&1

REM Try Task Scheduler first (succeeds when elevated); otherwise use per-user Startup folder.
schtasks /Create /TN "%TASK_NAME%" /SC ONLOGON /RL LIMITED /F /TR "\"%LAUNCHER%\"" >nul 2>&1
if errorlevel 1 goto :nonadmin

if exist "%STARTUP_VBS%" del /F /Q "%STARTUP_VBS%" >nul 2>&1
schtasks /Run /TN "%TASK_NAME%" >nul || exit /b 1
echo Running via Task Scheduler: http://localhost:%WEB_PORT%
echo Log: %LOGS_DIR%\web.log
exit /b 0

:nonadmin
REM Non-admin fallback: hidden VBS launcher in user Startup folder + start immediately.
> "%STARTUP_VBS%" (
  echo Set sh = CreateObject("WScript.Shell"^)
  echo sh.Run """%LAUNCHER%""", 0, False
)
wscript.exe "%STARTUP_VBS%"
echo Running in background (Startup folder): http://localhost:%WEB_PORT%
echo Log: %LOGS_DIR%\web.log
exit /b 0