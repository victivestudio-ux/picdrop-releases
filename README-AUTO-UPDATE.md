# Setup Auto-Update (Picdrop Upload Assistant)

Fitur ini bikin aplikasi otomatis cek versi terbaru setiap dibuka. Kalau ada
update, aplikasi download di background lalu muncul popup nanya user mau
install sekarang atau nanti.

Sumber update yang dipakai: **GitHub Releases** (gratis, tidak perlu server sendiri).

---

## Setup Sekali Saja

### 1. Buat repo GitHub
Buat repo baru di GitHub (boleh **Private**, tidak masalah — token di langkah
3 tetap bisa akses repo private).

Contoh: `github.com/namamu/picdrop-releases`

### 2. Isi `package.json`
Buka `package.json`, cari bagian `"publish"`, ganti:

```json
"publish": {
  "provider": "github",
  "owner": "namamu",
  "repo": "picdrop-releases",
  "releaseType": "release"
}
```

Ganti `namamu` dan `picdrop-releases` sesuai repo GitHub kamu.

### 3. Buat GitHub Personal Access Token (GH_TOKEN)
Token ini dibutuhkan supaya komputer kamu boleh upload file ke GitHub Releases.

1. Buka https://github.com/settings/tokens
2. Klik **Generate new token** → **Generate new token (classic)**
3. Centang scope **`repo`** (akses penuh ke repo, termasuk private)
4. Klik **Generate token**, lalu **copy** token-nya (cuma muncul sekali!)

### 4. Simpan token sebagai Environment Variable di Windows
1. Tekan tombol Windows → ketik **"Environment Variables"** → buka
   **"Edit the system environment variables"**
2. Klik tombol **Environment Variables...**
3. Di bagian **User variables**, klik **New...**
   - Variable name: `GH_TOKEN`
   - Variable value: (paste token dari langkah 3)
4. Klik OK di semua dialog, lalu **restart Command Prompt / komputer**
   supaya variable-nya kebaca.

---

## Setiap Kali Mau Rilis Update Baru

1. Buka `package.json`, naikkan nomor `"version"` (misalnya dari `0.1.0` ke `0.1.1`)
2. Jalankan `publish-update.bat`
3. Tunggu sampai selesai — otomatis build `.exe` DAN upload ke GitHub Releases
4. Selesai. User yang sudah install aplikasi akan otomatis dapat notifikasi
   update ini saat mereka buka aplikasinya (biasanya dalam beberapa detik
   setelah app dibuka, karena app cek update otomatis).

> Build biasa (tanpa publish, cuma bikin .exe lokal untuk testing) tetap pakai
> `build-exe.bat` seperti biasa — itu tidak berubah dan tidak butuh token.

---

## Cara Kerja Auto-Update untuk User

1. User buka aplikasi Picdrop seperti biasa
2. ~3 detik kemudian, aplikasi diam-diam cek ke GitHub apakah ada versi baru
3. Kalau ada:
   - Muncul notifikasi kecil "Update Tersedia" (download berjalan di background)
   - Setelah selesai download, muncul popup: **"Install Sekarang"** atau **"Nanti Saja"**
   - Kalau pilih "Install Sekarang" → app restart otomatis dan versi baru terpasang
   - Kalau pilih "Nanti Saja" → update akan otomatis terpasang saat user menutup aplikasi
4. Kalau tidak ada update baru → tidak ada popup sama sekali, user tidak terganggu

---

## Troubleshooting

**"Publish gagal" / error 401 saat `publish-update.bat`**
→ Token GH_TOKEN salah, expired, atau belum di-set. Ulangi langkah 3-4.

**"Publish gagal" / error 404**
→ Nama `owner`/`repo` di `package.json` tidak sesuai repo GitHub yang asli,
atau token tidak punya akses ke repo tersebut.

**User tidak dapat notifikasi update**
→ Pastikan `version` di `package.json` benar-benar dinaikkan sebelum publish
(kalau versinya sama, `electron-updater` menganggap tidak ada update baru).

**Auto-update tidak berfungsi sama sekali saat development (`npm start`)**
→ Ini normal. `electron-updater` hanya aktif pada aplikasi yang sudah di-build
jadi `.exe` dan terpasang lewat installer, bukan saat dijalankan langsung
lewat `npm start`.

---

## Build untuk macOS

Ada dua cara: **GitHub Actions (rekomendasi — tidak perlu Mac sama sekali)**
atau build manual di Mac asli.

### Opsi A: GitHub Actions (otomatis, di cloud, gratis)

Ini cara paling praktis kalau tidak punya Mac. GitHub menyediakan komputer
macOS gratis untuk menjalankan build — semuanya terjadi di server GitHub,
kamu tidak perlu install apapun di Mac.

**Setup sekali saja:**
1. Buka repo GitHub kamu (`victivestudio-ux/picdrop-releases` atau repo
   tempat source code ini di-push) → **Settings** → **Secrets and variables**
   → **Actions** → **New repository secret**
2. Name: `GH_TOKEN`, Value: token yang sama dipakai untuk publish Windows
   (yang scope-nya `repo`)
3. Push folder project ini (termasuk folder `.github/workflows/`) ke repo
   GitHub kamu — kalau belum pernah push source code, cukup:
   ```bash
   git init
   git add .
   git commit -m "initial"
   git remote add origin https://github.com/victivestudio-ux/picdrop-releases.git
   git push -u origin main
   ```

**Setiap kali mau rilis versi baru (macOS + Windows sekaligus):**
1. Naikkan `version` di `package.json` seperti biasa
2. Jalankan `publish-update.bat` di Windows seperti biasa (ini publish
   bagian Windows)
3. Buat dan push tag versi yang sama, contoh untuk versi 0.1.7:
   ```bash
   git add package.json
   git commit -m "bump version to 0.1.7"
   git tag v0.1.7
   git push origin main --tags
   ```
4. Tag ini otomatis memicu GitHub Actions untuk build macOS di cloud dan
   upload ke release GitHub yang sama — cek progressnya di tab **Actions**
   pada halaman repo GitHub
5. Setelah selesai (~5-10 menit), release itu akan berisi file Windows
   (`.exe`) DAN macOS (`.dmg`, `.zip`) sekaligus, dan auto-update jalan
   untuk kedua platform

Bisa juga dipicu manual tanpa push tag: buka tab **Actions** di GitHub →
pilih workflow **"Build & Publish macOS"** → tombol **"Run workflow"**.

### Opsi B: Build manual di Mac asli

Kalau suatu saat punya akses Mac fisik dan mau build langsung di situ tanpa
lewat GitHub Actions:

**Build lokal (testing, tidak publish)**
```bash
chmod +x build-mac.sh
./build-mac.sh
```
Hasil: `dist/Picdrop Upload Assistant-<versi>.dmg` dan `-mac.zip`.

**Publish ke GitHub Releases (sama seperti Windows)**
```bash
export GH_TOKEN=ghp_xxxxxxxxxxxx   # token yang sama dipakai untuk Windows
chmod +x publish-update-mac.sh
./publish-update-mac.sh
```
Ini upload ke **release GitHub yang sama** dengan build Windows — jadi satu
angka `version` di `package.json` mencakup kedua platform sekaligus, dan
auto-update untuk user Mac maupun Windows sama-sama jalan dari repo yang sama.

### Soal peringatan keamanan macOS ("unidentified developer")
Aplikasi ini **belum di-sign** dengan Apple Developer certificate (butuh
akun berbayar $99/tahun dari Apple). Tanpa itu, saat user Mac pertama kali
membuka aplikasi, macOS akan menampilkan peringatan "cannot be opened
because the developer cannot be verified".

Cara user membuka aplikasi meski begitu:
1. Klik kanan (atau Control+klik) pada aplikasi di Applications — **jangan
   double-click biasa**
2. Pilih **Open**
3. Muncul dialog konfirmasi yang sama, tapi kali ini ada tombol **Open** —
   klik itu
4. Setelah pertama kali dibuka dengan cara ini, selanjutnya bisa
   double-click seperti biasa

Ini cukup untuk pemakaian internal/beta. Kalau nanti aplikasi mau
didistribusikan lebih luas dan pengalaman ini terasa mengganggu, opsi
selanjutnya adalah mendaftar Apple Developer Program untuk code-signing dan
notarization — supaya peringatan ini hilang sepenuhnya.
