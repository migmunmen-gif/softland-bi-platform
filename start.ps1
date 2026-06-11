# Enterprise Intelligence Platform — Start Script
$root = $PSScriptRoot

Write-Host "`n=== Enterprise Intelligence Platform ===" -ForegroundColor Cyan
Write-Host "Backend  : http://localhost:8000" -ForegroundColor Green
Write-Host "Frontend : http://localhost:5173" -ForegroundColor Green
Write-Host "API Docs : http://localhost:8000/api/docs" -ForegroundColor Yellow
Write-Host ""

# Backend
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
  Set-Location '$root\backend'
  Write-Host 'Starting FastAPI backend...' -ForegroundColor Cyan
  python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
"@

Start-Sleep -Seconds 2

# Frontend
Start-Process powershell -ArgumentList "-NoExit", "-Command", @"
  Set-Location '$root\frontend'
  Write-Host 'Starting React frontend...' -ForegroundColor Cyan
  npm run dev
"@

Write-Host "Servers starting... Open http://localhost:5173" -ForegroundColor Green
