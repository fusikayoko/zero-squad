@echo off
setlocal
set "GAME=%~dp0zero-squad\index.html"
if not exist "%GAME%" (
  echo [X] zero-squad\index.html not found next to this file.
  pause
  exit /b 1
)

set "URL=file:///%GAME:\=/%"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE2=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"

if exist "%CHROME%" ( start "" "%CHROME%" --start-maximized "%URL%" & exit /b 0 )
if exist "%EDGE%"  ( start "" "%EDGE%"  --start-maximized "%URL%" & exit /b 0 )
if exist "%EDGE2%" ( start "" "%EDGE2%" --start-maximized "%URL%" & exit /b 0 )

start "" "%GAME%"
exit /b 0
