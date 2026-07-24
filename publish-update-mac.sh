#!/bin/bash
# Picdrop Upload Assistant - Publish Update macOS ke GitHub
#
# Sama seperti publish-update.bat versi Windows, tapi untuk macOS.
# Build .dmg/.zip DAN upload ke GitHub Releases yang sama dengan versi
# Windows, supaya auto-update juga jalan untuk user Mac.
#
# SYARAT SEBELUM JALANKAN INI (baca README-AUTO-UPDATE.md untuk detail):
#   1. Sudah punya repo GitHub yang sama dipakai untuk build Windows
#   2. Sudah set GH_TOKEN di environment (export GH_TOKEN=ghp_xxx)
#   3. Sudah naikkan nomor "version" di package.json

set -e

echo "==================================================="
echo "  Picdrop Upload Assistant - Publish Update macOS"
echo "==================================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js belum terpasang. Install dari https://nodejs.org"
    exit 1
fi

if [ -z "$GH_TOKEN" ]; then
    echo "[ERROR] Environment variable GH_TOKEN belum di-set."
    echo "Jalankan dulu: export GH_TOKEN=ghp_xxxxxxxxxxxx"
    echo "(token yang SAMA dipakai untuk publish Windows, scope 'repo')"
    exit 1
fi

echo "[1/2] Menginstall dependency..."
npm install

echo ""
echo "[2/2] Build + Publish macOS ke GitHub Releases..."
npx electron-builder --mac --publish always

echo ""
echo "==================================================="
echo "  Selesai! Build macOS sudah live di GitHub Releases,"
echo "  di release yang SAMA dengan versi Windows."
echo "  User Mac yang sudah install akan dapat notifikasi"
echo "  update otomatis juga."
echo "==================================================="
