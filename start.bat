@echo off
cd /d "%~dp0"

REM Lanza el servidor Node en una ventana nueva
start "Servidor Node" cmd /k "npm start"

REM Espera unos segundos a que el server levante
timeout /t 3 /nobreak >nul

REM Lanza el túnel Cloudflare en esta ventana
cloudflared tunnel --url http://localhost:3000