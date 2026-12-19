@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
set "SERVER_DIR=%ROOT%\server"
set "LOGS_DIR=%SERVER_DIR%\logs"
if not exist "%LOGS_DIR%" mkdir "%LOGS_DIR%"
cd /d "%SERVER_DIR%"
call "%SERVER_DIR%\node_modules\.bin\tsx.cmd" src\node\node.ts >> "%LOGS_DIR%\web.log" 2>&1