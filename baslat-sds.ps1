# SDS - normal demo ortamini baslatir (veritabani: backend/.env icindeki MONGODB_URI, ornegin sds_demo).
# Kullanim:  powershell -ExecutionPolicy Bypass -File .\baslat-sds.ps1
# Arka uc: http://localhost:5000/api   On yuz: http://localhost:5173
$root = $PSScriptRoot
function Test-Port([int]$p) { [bool](Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue) }
if (-not (Test-Path "$root\backend\dist\server.js")) { Write-Host "Once derleyin: cd backend; npm run build" -ForegroundColor Yellow; exit 1 }
if (Test-Port 5000) { Write-Host "Port 5000 zaten kullaniliyor (arka uc calisiyor olabilir)." -ForegroundColor Yellow }
else { Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\backend'; `$host.UI.RawUI.WindowTitle='SDS arka uc :5000'; node dist/server.js" }
if (Test-Port 5173) { Write-Host "Port 5173 zaten kullaniliyor (on yuz calisiyor olabilir)." -ForegroundColor Yellow }
else { Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\frontend'; `$host.UI.RawUI.WindowTitle='SDS on yuz :5173'; npx vite --port 5173 --strictPort" }
Write-Host "Normal SDS: http://localhost:5173" -ForegroundColor Green
