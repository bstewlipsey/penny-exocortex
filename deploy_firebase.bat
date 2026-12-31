@echo off
setlocal
title Deploy Penny to Firebase Hosting (<YOUR_FIREBASE_PROJECT_ID>.web.app)
cd /d "%~dp0"

if exist "%LOCALAPPDATA%\nodejs-portable\node-v22.14.0-win-x64\node.exe" (
  set "PATH=%LOCALAPPDATA%\nodejs-portable\node-v22.14.0-win-x64;%PATH%"
)

echo Syncing clean frontend files to public\ ...
if not exist "public" mkdir "public"
copy /Y "index.html" "public\index.html" >nul
copy /Y "styles.css" "public\styles.css" >nul
copy /Y "app.js" "public\app.js" >nul
copy /Y "console.html" "public\console.html" >nul
copy /Y "console.css" "public\console.css" >nul
copy /Y "console.js" "public\console.js" >nul
copy /Y "exocortex_engine.js" "public\exocortex_engine.js" >nul

if "%FIREBASE_PROJECT_ID%"=="" set /p FIREBASE_PROJECT_ID=Enter your Firebase Project ID: 
npx -y firebase-tools@latest deploy --only hosting,database --project %FIREBASE_PROJECT_ID%
echo.
echo Live URL: https://%FIREBASE_PROJECT_ID%.web.app
pause
