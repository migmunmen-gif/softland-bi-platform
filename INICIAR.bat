@echo off
title Enterprise Intelligence Platform
echo.
echo  === Enterprise Intelligence Platform ===
echo  Backend  : http://localhost:8000
echo  Frontend : http://localhost:5173
echo.

start "Backend - FastAPI" cmd /k "cd /d "%~dp0backend" && python -m uvicorn app.main:app --reload"
timeout /t 3 /nobreak >nul
start "Frontend - React" cmd /k "cd /d "%~dp0frontend" && npm run dev"
timeout /t 4 /nobreak >nul
start http://localhost:5173

echo  Abriendo navegador...
echo  Cierra esta ventana cuando quieras detener los servidores.
pause
