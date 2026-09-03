@echo off
title Picdrop - Publish Update ke GitHub
echo ===================================================
echo   Picdrop Upload Assistant - Publish Update
echo ===================================================
echo.
echo Script ini akan build .exe DAN otomatis upload sebagai
echo GitHub Release, supaya user yang sudah install bisa
echo dapat notifikasi update otomatis.
echo.
echo SYARAT SEBELUM JALANKAN INI:
echo  1. Sudah punya repo GitHub (lihat README-AUTO-UPDATE.md)
echo  2. Sudah isi "owner" dan "repo" di package.json (bagian publish)
echo  3. Sudah set GH_TOKEN (Personal Access Token GitHub)
echo     di Environment Variables Windows
echo  4. Sudah naikkan nomor "version" di package.json
echo.
pause
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js belum terpasang di komputer ini.
    echo Silakan install dulu dari https://nodejs.org ^(pilih versi LTS^).
    pause
    exit /b 1
)
if "%GH_TOKEN%"=="" (
    echo [ERROR] Environment variable GH_TOKEN belum di-set.
    echo Lihat README-AUTO-UPDATE.md untuk cara membuatnya.
    pause
    exit /b 1
)

echo.
echo ===================================================
echo   Catatan Rilis (Release Notes)
echo ===================================================
echo Tulis 1-3 baris yang bakal muncul di popup update user.
echo Kosongkan baris kalau nggak butuh (misal cuma 1-2 baris).
echo Boleh pakai simbol apa saja (&, %%, dsb) - aman.
echo.

set NOTES_FILE=%TEMP%\picdrop-release-notes.md
if exist "%NOTES_FILE%" del "%NOTES_FILE%"

REM Ditangani lewat PowerShell (bukan "set /p" CMD biasa) supaya teks yang
REM diketik user aman dari simbol yang biasanya berbahaya di batch script
REM (&, %, |, <, >, ^, tanda kutip) -- CMD "set /p" + "echo %VAR%" gampang
REM pecah kalau ada simbol itu (persis penyebab window ini nutup sendiri
REM sebelumnya kalau catatan rilis mengandung "&").
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$lines = @();" ^
  "$labels = @('Baris 1', 'Baris 2 (opsional)', 'Baris 3 (opsional)');" ^
  "foreach ($label in $labels) {" ^
  "  $line = Read-Host $label;" ^
  "  if ($line -ne '') { $lines += $line }" ^
  "}" ^
  "if ($lines.Count -eq 0) { $lines = @('Peningkatan performa dan perbaikan bug') }" ^
  "$lines | Out-File -FilePath '%NOTES_FILE%' -Encoding utf8"

echo.
echo Catatan rilis yang akan dipakai:
echo ---------------------------------------------------
type "%NOTES_FILE%"
echo ---------------------------------------------------
echo.
pause

echo [1/2] Menginstall dependency...
call npm install
if %errorlevel% neq 0 (
    echo [ERROR] npm install gagal.
    pause
    exit /b 1
)
echo.
echo [2/2] Build + Publish ke GitHub Releases...
call npx electron-builder --publish always -c.releaseInfo.releaseNotesFile="%NOTES_FILE%"
if %errorlevel% neq 0 (
    echo [ERROR] Publish gagal. Cek pesan error di atas.
    echo Penyebab umum: GH_TOKEN salah/expired, atau owner/repo
    echo di package.json belum sesuai nama repo GitHub kamu.
    pause
    exit /b 1
)

del "%NOTES_FILE%" >nul 2>nul

echo.
echo ===================================================
echo   Selesai! Update sudah live di GitHub Releases,
echo   lengkap dengan catatan rilis yang kamu tulis.
echo   User yang sudah install akan dapat notifikasi
echo   otomatis saat membuka aplikasi.
echo ===================================================
pause
