# SDS - yalitilmis YZ demo ortamini baslatir (yalnizca kurgusal veri: sds_ai_demo).
# Gemini ayarlari ve anahtar backend/.env dosyasindan okunur; bu betik anahtari okumaz veya yazdirmaz.
# AI_BLOCKED_DATABASES (.env) degistirilmez: sds, sds_dev ve sds_demo YZ'ye kapali kalir.
# Kullanim:  powershell -ExecutionPolicy Bypass -File .\baslat-yz-demo.ps1
# Arka uc: http://localhost:5010/api   On yuz: http://localhost:5180
$root = $PSScriptRoot
function Test-Port([int]$p) { [bool](Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue) }
if (-not (Test-Path "$root\backend\dist\server.js")) { Write-Host "Once derleyin: cd backend; npm run build" -ForegroundColor Yellow; exit 1 }
if (Test-Port 5010) { Write-Host "Port 5010 zaten kullaniliyor (YZ demo arka ucu calisiyor olabilir)." -ForegroundColor Yellow }
else {
  $cmd = "Set-Location '$root\backend'; `$host.UI.RawUI.WindowTitle='SDS YZ demo arka uc :5010'; " +
         "`$env:MONGODB_URI='mongodb://127.0.0.1:27017/sds_ai_demo'; `$env:PORT='5010'; " +
         "`$env:CLIENT_URL='http://localhost:5180'; `$env:UPLOAD_DIR='$root\backend\uploads\ai-demo'; node dist/server.js"
  Start-Process powershell -ArgumentList '-NoExit', '-Command', $cmd
}
if (Test-Port 5180) { Write-Host "Port 5180 zaten kullaniliyor (YZ demo on yuzu calisiyor olabilir)." -ForegroundColor Yellow }
else { Start-Process powershell -ArgumentList '-NoExit', '-Command', "Set-Location '$root\frontend'; `$host.UI.RawUI.WindowTitle='SDS YZ demo on yuz :5180'; `$env:VITE_PROXY_TARGET='http://localhost:5010'; npx vite --port 5180 --strictPort" }
Write-Host "YZ demo: http://localhost:5180" -ForegroundColor Green
