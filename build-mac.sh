#!/bin/bash
# Picdrop Upload Assistant - Build untuk macOS (lokal, tidak publish)
#
# Jalankan script ini di komputer MAC (bukan Windows/Linux) untuk membuat
# file .dmg dan .zip yang bisa diinstall di Mac lain.
#
# Cara pakai:
#   1. Buka Terminal di folder project ini
#   2. Jalankan: chmod +x build-mac.sh && ./build-mac.sh
#
# Hasil ada di folder dist/ setelah selesai.

set -e

echo "==================================================="
echo "  Picdrop Upload Assistant - Build untuk macOS"
echo "==================================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js belum terpasang."
    echo "Install dulu dari https://nodejs.org (pilih versi LTS),"
    echo "atau lewat Homebrew: brew install node"
    exit 1
fi

echo "[1/2] Menginstall dependency..."
npm install

echo ""
echo "[2/2] Build .dmg dan .zip untuk macOS..."
npx electron-builder --mac

echo ""
echo "==================================================="
echo "  Selesai! File ada di folder dist/"
echo "  - Picdrop Upload Assistant-<versi>.dmg"
echo "  - Picdrop Upload Assistant-<versi>-mac.zip"
echo ""
echo "  CATATAN: Aplikasi ini belum di-sign dengan Apple"
echo "  Developer certificate. Saat pertama dibuka di Mac"
echo "  lain, user akan lihat peringatan keamanan."
echo "  Solusinya: klik kanan pada aplikasi -> Open ->"
echo "  klik 'Open' lagi di dialog konfirmasi (bukan"
echo "  double-click biasa)."
echo "==================================================="
