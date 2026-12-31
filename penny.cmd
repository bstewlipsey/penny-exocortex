@echo off
setlocal
set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe"
if not exist "%NODE_EXE%" (
  where node >nul 2>nul
  if %ERRORLEVEL% EQU 0 (
    set "NODE_EXE=node"
  ) else (
    echo [ERROR] Node.js runtime not found.
    exit /b 1
  )
)
"%NODE_EXE%" "%~dp0penny_cli.js" %*
