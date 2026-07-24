@echo off
title PhotoDash - Build EXE
echo ===================================================
echo   PhotoDash - Build ke .exe
echo ===================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js belum terpasang di komputer ini.
    echo Silakan install dulu dari https://nodejs.org ^(pilih versi LTS^),
    echo lalu jalankan ulang file ini.
    pause
    exit /b 1
)

echo [1/2] Menginstall dependency ^(butuh internet, bisa 1-3 menit^)...
call npm install
if %errorlevel% neq 0 (
    echo [ERROR] npm install gagal. Cek pesan error di atas.
    pause
    exit /b 1
)

echo.
echo [2/2] Membangun file .exe...
call npm run dist
if %errorlevel% neq 0 (
    echo [ERROR] Build gagal. Cek pesan error di atas.
    pause
    exit /b 1
)

echo.
echo ===================================================
echo   Selesai! Installer .exe ada di folder "dist"
echo ===================================================
pause
