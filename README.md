HEAD
# PhotoDash

Kerangka aplikasi desktop (Electron) bergaya VeloDash untuk batch-upload foto:
sidebar navigasi, halaman Upload dengan folder picker + preset + progress bar,
Tree Analyzer, Analytics, Accounts, Settings.

Bagian yang **sudah berfungsi beneran** (tanpa API apapun):
- Pilih folder & scan otomatis jumlah foto/video di dalamnya (rekursif)
- Preview thumbnail nama file
- Preset (disimpan selama sesi aplikasi berjalan)
- **Kompres foto asli** sebelum upload (resize sisi terpanjang + kualitas JPEG,
  pakai library `sharp`), dengan jumlah worker paralel & kualitas diatur dari
  halaman Settings
- Progress bar dua fase (kompres → upload) dengan status SELESAI/UPLOAD/DUP/GAGAL/WAKTU/KECEPATAN/ETA
- Ringkasan penghematan ukuran file (MB sebelum → sesudah kompres) di log
- Pause / Stop upload yang sedang berjalan
- Monitor CPU & RAM asli dari sistem
- Riwayat sesi upload di Dashboard

Bagian yang **masih simulasi** (perlu kamu sambungkan):
- Proses **kirim** hasil kompres ke server tujuan — lihat komentar
  `// --- Replace this block with a real upload call ---` di dalam handler
  `start-upload` pada `main.js`. File yang sudah dikompres ada di
  `file.path` (folder cache sementara), tinggal dikirim pakai `fetch` + `FormData`.

## Menjalankan

```bash
npm install
npm start
```

> **Catatan tentang `sharp`**: ini native module (bukan JS murni). `npm install`
> akan mengunduh binary yang sesuai OS/arsitektur kamu secara otomatis. Kalau
> nanti muncul error terkait modul native saat `npm start` atau setelah build
> installer, jalankan `npx electron-rebuild -f -w sharp` lalu coba lagi.

## Menyambungkan ke API tujuan

1. Buka `main.js`, cari komentar `// --- Replace this block with a real upload call ---`
   di dalam handler `start-upload`.
2. Ganti simulasi `setTimeout` dengan request HTTP asli ke endpoint kamu,
   misalnya pakai `fetch` + `FormData` (Node 18+/Electron sudah punya `fetch` bawaan):

   ```js
   const form = new FormData();
   form.append('file', new Blob([fs.readFileSync(file.path)]), file.name);
   form.append('price', config.basePrice);
   form.append('currency', config.currency);
   form.append('fototree', config.fototree);
   form.append('description', config.description);

   const res = await fetch(config.endpoint, {
     method: 'POST',
     headers: { Authorization: `Bearer ${config.token}` },
     body: form,
   });
   if (!res.ok) { failed += 1; } else { done += 1; }
   ```

3. Isi field **Endpoint** dan **Auth Token** di halaman Settings — nilainya
   sudah otomatis ikut terkirim lewat `config` ke `start-upload`, tinggal
   dipakai di `main.js`.
4. Kalau API tujuan butuh field lain (mis. `location`, `custom_date`, dsb),
   tambahkan saja di `collectConfig()` pada `src/renderer.js`.

## Build ke .exe

**Cara termudah (Windows):** setelah extract folder ini, cukup **double-click
`build-exe.bat`**. Script itu akan otomatis menjalankan `npm install` lalu
`npm run dist` — kamu tidak perlu mengetik perintah apapun. Installer `.exe`
akan muncul di folder `dist/` setelah selesai (butuh internet & beberapa menit
di percobaan pertama).

Atau manual lewat terminal:

```bash
npm run dist
```

Membutuhkan `electron-builder` (sudah ada di `devDependencies`). Hasil installer
akan muncul di folder `dist/`.

## Catatan

Kerangka ini sengaja tidak menyertakan integrasi ke marketplace foto tertentu
secara langsung, karena endpoint privat/internal marketplace pihak ketiga
biasanya tidak didokumentasikan untuk publik. Sambungkan ke API yang memang
kamu punya akses resmi untuk memakainya.

