@echo off
title AetherOS Localhost Launcher
echo.
echo  ============================================================
echo   AetherOS - Starting Local Backend + Frontend (localhost:3000)
echo  ============================================================
echo.

cd /d "%~dp0"

REM Start server.ts (serves API + Vite SPA on http://localhost:3000)
start "AetherOS Server" cmd /c "npx tsx server.ts"

echo Waiting for http://127.0.0.1:3000 to respond...
powershell -NoProfile -Command "$ok=$false; for($i=0; $i -lt 45; $i++){ try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2; if($r.StatusCode -eq 200){ $ok=$true; break } } catch {}; Start-Sleep -Milliseconds 700 }; if($ok){ Write-Host 'AetherOS is ready at http://localhost:3000' } else { Write-Host 'Server is still starting; opening browser...' }"

start "" "http://localhost:3000"
echo.
echo  Opened http://localhost:3000 in your default browser.
echo  Close the "AetherOS Server" window when finished testing.
pause
