# Setup: Cek Lisensi Online (1 Kode = 1 Perangkat)

Panduan ini cuma perlu dikerjakan **SEKALI**. Semua lewat browser, tidak perlu
install apa-apa di laptop.

Yang mau dicapai: kalau ada yang coba pakai kode lisensi yang sama di 2
laptop berbeda, laptop kedua akan ditolak saat aktivasi ("Kode ini sudah
diaktivasi di perangkat lain.").

---

## Bagian 1 — Bikin Google Sheet penyimpan data

1. Buka [sheets.google.com](https://sheets.google.com), klik **+ Blank** untuk bikin spreadsheet baru.
2. Beri nama spreadsheet-nya, misalnya **"Picdrop License Claims"** (klik judul di kiri atas).
3. Klik kanan tab **Sheet1** di pojok kiri bawah → **Rename** → ganti jadi persis: `Claims` (huruf besar C, tanpa spasi).
4. Di baris 1, isi 3 kolom header:
   - A1: `Kode Lisensi`
   - B1: `Machine ID`
   - C1: `Waktu Klaim`

Sheet ini akan otomatis terisi sendiri nanti — kamu tidak perlu isi manual,
cukup sesekali dibuka untuk melihat kode mana sudah dipakai di mana.

---

## Bagian 2 — Pasang kode server (Apps Script)

1. Masih di spreadsheet yang sama, klik menu **Extensions** (Ekstensi) → **Apps Script**. Akan terbuka tab baru.
2. Di editor itu, akan ada file `Code.gs` dengan isi default (`function myFunction() {}`). **Hapus semua isinya.**
3. Buka file `google-apps-script/Code.gs` yang saya siapkan (ada di folder project ini), **copy semua isinya**, lalu **paste** ke editor Apps Script tadi.
4. Klik ikon **Save** (gambar disket) di toolbar, atau `Ctrl+S`.

---

## Bagian 3 — Deploy jadi "Web App" (dapat link URL)

1. Klik tombol biru **Deploy** di kanan atas → **New deployment**.
2. Klik ikon gerigi ⚙️ di sebelah "Select type" → pilih **Web app**.
3. Isi:
   - **Description**: `Picdrop license claim` (bebas)
   - **Execute as**: `Me (email kamu)`
   - **Who has access**: `Anyone` — ini WAJIB "Anyone", supaya aplikasi Picdrop bisa memanggilnya. Jangan pilih yang lain.
4. Klik **Deploy**.
5. Google akan minta izin akses (**Authorize access**) → pilih akun Google kamu → mungkin muncul peringatan "Google hasn't verified this app" → klik **Advanced** → **Go to (nama project) (unsafe)** → **Allow**. Ini normal karena scriptnya buatan sendiri, bukan aplikasi pihak ketiga yang mencurigakan.
6. Setelah selesai, muncul kotak **"Web app URL"** — copy link itu (bentuknya seperti `https://script.google.com/macros/s/AKfycb.../exec`).

**Simpan link ini baik-baik, ini yang akan dipakai di langkah berikutnya.**

---

## Bagian 4 — Tes dulu server-nya hidup

Tempel link tadi ke tab browser baru, tekan Enter. Kalau muncul teks kecil
seperti ini, berarti server-nya sudah jalan dengan benar:

```json
{"ok":true,"info":"Picdrop license claim server is running."}
```

Kalau muncul halaman error/login Google, cek lagi langkah 3.3 — pastikan
"Who has access" itu **Anyone**, bukan "Only myself".

---

## Bagian 5 — Sambungkan ke aplikasi Picdrop

1. Buka file `license.js` di folder project (source code yang sudah saya edit).
2. Cari baris ini (dekat bagian bawah file):
   ```js
   const PICDROP_CLAIM_URL = 'PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE';
   ```
3. Ganti bagian `'PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE'` dengan link Web App dari Bagian 3 tadi (tetap pakai tanda kutip `'...'`), contoh:
   ```js
   const PICDROP_CLAIM_URL = 'https://script.google.com/macros/s/AKfycbXXXXXXXXXXXXXXXX/exec';
   ```
4. Save file-nya.

---

## Bagian 6 — Build ulang aplikasi

Seperti biasa lewat `build-exe.bat` di laptop kamu. Setelah jadi, cek:

- Aktivasi kode BARU di laptop A → harus berhasil, dan muncul baris baru otomatis di Google Sheet "Claims".
- Aktivasi kode YANG SAMA di laptop B → harus **ditolak** dengan pesan "Kode ini sudah diaktivasi di perangkat lain."
- Aktivasi ulang kode yang SAMA di laptop A lagi (misal habis install ulang Windows) → tetap **berhasil**, karena machine ID-nya sama.

---

## Yang tidak berubah

- Pemakaian sehari-hari aplikasi (buka app, upload foto, dst) tetap 100%
  jalan seperti biasa, **tidak butuh internet setiap saat** — pengecekan
  online ini HANYA terjadi sekali, di momen aktivasi kode.
- Kalau internet mati pas aktivasi, aktivasi akan gagal dengan pesan "Butuh
  koneksi internet untuk aktivasi pertama kali" — coba lagi setelah internet
  tersambung.
