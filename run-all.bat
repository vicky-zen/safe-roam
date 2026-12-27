@echo off
setlocal
cd /d "%~dp0"

echo Stopping any existing SafeRoam instances on ports 3000, 4000, 4200...
for %%P in (3000 4000 4200) do (
  for /f "tokens=5" %%A in ('netstat -ano -p tcp ^| findstr /R /C:":%%P .*LISTENING"') do (
    taskkill /F /T /PID %%A >nul 2>nul
  )
)
timeout /t 1 /nobreak >nul

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

where wt >nul 2>nul
if %errorlevel%==0 (
  echo Starting Backend ^(4000^), Web Client ^(3000^), and Web Admin ^(4200^) in one grouped Terminal window...
  wt -w saferoam ^
    new-tab --title "Backend (4000)" -d "%ROOT%" cmd /k "node scripts/run-backend-local.mjs" ; ^
    new-tab --title "Web Client (3000)" -d "%ROOT%" cmd /k "npm run dev:client" ; ^
    new-tab --title "Web Admin (4200)" -d "%ROOT%" cmd /k "npm run env:local --workspace=apps/web-admin && npx --workspace=apps/web-admin ng serve --host 0.0.0.0 --port 4200"
  goto :done
)

echo Starting Backend ^(4000^), Web Client ^(3000^), and Web Admin ^(4200^) in this single CMD window...
start /b "" cmd /c "cd /d "%ROOT%" && node scripts/run-backend-local.mjs"
start /b "" cmd /c "cd /d "%ROOT%" && npm run dev:client"
start /b "" cmd /c "cd /d "%ROOT%" && npm run env:local --workspace=apps/web-admin && npx --workspace=apps/web-admin ng serve --host 0.0.0.0 --port 4200"

echo.
echo All services are running in this window. Press Ctrl+C or close this window to stop.
:done
echo.
echo URLs:
echo   API Gateway: http://localhost:4000/api/v1
echo   Web Client:  http://localhost:3000/
echo   Web Admin:   http://localhost:4200/
if not exist "%SystemRoot%\System32\wt.exe" (
  where wt >nul 2>nul
  if errorlevel 1 pause >nul
)
