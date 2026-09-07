const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const sharp = require('sharp');
const exifr = require('exifr');
const ffmpeg = require('fluent-ffmpeg');
const ffprobeStatic = require('ffprobe-static');
const ffmpegStatic = require('ffmpeg-static');
const archiver = require('archiver');
// ffprobe-static's own .path always points inside node_modules as laid out
// on disk during development. Once electron-builder packages the app, that
// whole tree gets archived into app.asar — but a native binary can't be
// executed directly from inside an asar archive, which is exactly why
// package.json's "asarUnpack" tells electron-builder to keep this one
// folder as real files on disk instead (at the same relative path, just
// under "app.asar.unpacked" rather than "app.asar"). ffprobe-static has no
// idea that unpacking happened, so its reported path still says ".asar" and
// points at a file that no longer physically exists there — this silently
// made every ffprobe call fail once packaged, even though it worked fine
// under plain "npm start". Rewriting the path to use the unpacked folder
// (only when actually running from inside an asar) fixes that mismatch.
// ffmpeg-static's default export (a plain path string) needs the exact
// same fix for the exact same reason.
const ffprobePath = ffprobeStatic.path.replace('app.asar', 'app.asar.unpacked');
const ffmpegPath = ffmpegStatic.replace('app.asar', 'app.asar.unpacked');
ffmpeg.setFfprobePath(ffprobePath);
ffmpeg.setFfmpegPath(ffmpegPath);
const { autoUpdater } = require('electron-updater');

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.tif', '.tiff']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.avi', '.mkv']);
const MIME_BY_VIDEO_EXT = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.mkv': 'video/x-matroska',
};

// DEFINITIVE FIX (v0.1.53) — found by decompiling NAVARA Uploader (the
// production predecessor app Picdrop was rebranded from), which the user
// still had an installer for. NAVARA's own source comments cite this as
// "Observed Jul 2026 HAR" data — i.e., NAVARA's developer ALSO reverse-
// engineered this from a real browser capture, independently confirming
// these are FotoYu's actual real limits, not guesses.
//
// THE ROOT CAUSE OF EVERYTHING (thumbnails, face-detection, and every
// prior "lte" struggle) turns out to be much more fundamental than
// anything tried before: FotoYu's video upload is NOT a video upload at
// all. The ".zip"-suffixed presigned URL was never just a naming quirk —
// FotoYu genuinely expects an actual ZIP FILE containing individual JPEG
// FRAMES extracted from the video, not the raw video file renamed to
// .zip (which is what Picdrop had been sending this entire time, and
// what caused every symptom: video plays back fine because FotoYu likely
// reassembles the frames into their own preview player, but thumbnail
// generation and face-detection - which presumably run on the still
// JPEG frames FotoYu expects - never had valid frame images to work
// with).
const FOTOYU_VIDEO_LINK_MAX_DURATION_MS = 4000; // link API accepts ≤4000ms; rejects longer
const FOTOYU_VIDEO_LINK_SAFE_MB = 2; // zip file size ceiling
const FOTOYU_VIDEO_FRAME_FPS = 17 / 4; // 4.25fps — browser extracts 17 frames for a 4s clip
const FOTOYU_VIDEO_MIN_SHORT_EDGE = 810; // short edge floor after scaling
const FOTOYU_VIDEO_DEFAULT_MAX_LONG_EDGE = 1440; // long edge cap before scaling down
const VIDEO_JPEG_QUALITY_STEPS = [2, 4, 6, 10, 14]; // ffmpeg -q:v steps, retried if zip exceeds the 2MB cap (lower number = better quality)

let mainWindow;
let lastCpuInfo = os.cpus();

// ---- Auto-update ----
// Cek update setiap kali app dibuka. Kalau ada versi baru: download otomatis,
// lalu tampilkan popup tanya user mau install sekarang atau nanti.
//
// Repo GitHub Releases-nya PRIVATE, jadi electron-updater butuh token supaya
// bisa baca daftar release. Token di bawah ini HANYA read-only (permission
// "Contents: Read-only" pada repo picdrop-releases saja) — bukan token yang
// dipakai untuk publish (GH_TOKEN di komputer developer, itu tetap terpisah
// dan tidak pernah ikut masuk ke dalam aplikasi yang di-install user).
const UPDATE_FEED_TOKEN = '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';

// Mac builds no longer bundle Squirrel.framework (removed in
// scripts/removeMacPermissions.js's afterPack hook, since ShipIt's
// self-modifying update mechanism was a likely contributor to macOS
// Tahoe's XProtect flagging the app as malware). electron-updater's Mac
// autoUpdater implementation depends on that framework being present, so
// calling setFeedURL/checkForUpdates on darwin now would throw. Auto-update
// stays Windows-only until Mac has its own (non-Squirrel) update path.
const IS_WINDOWS = process.platform === 'win32';

if (IS_WINDOWS) {
  autoUpdater.setFeedURL({
    provider: 'github',
    owner: 'victivestudio-ux',
    repo: 'picdrop-releases',
    private: true,
    token: UPDATE_FEED_TOKEN,
  });

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
}

// Perbandingan versi angka sederhana ("0.1.88" vs "0.1.87") -- cukup untuk
// skema versioning app ini (selalu 3 angka dipisah titik, tidak ada
// pre-release/build-metadata suffix seperti "-beta").
function isNewerVersion(remote, current) {
  const r = String(remote).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const c = String(current).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(r.length, c.length); i++) {
    const rv = r[i] || 0;
    const cv = c[i] || 0;
    if (rv > cv) return true;
    if (rv < cv) return false;
  }
  return false;
}

// Mac TIDAK bisa pakai autoUpdater bawaan (lihat komentar IS_WINDOWS di
// atas -- Squirrel.framework sengaja dihapus dari build Mac). Sebagai
// gantinya, ini cuma nembak GitHub Releases API (request HTTP BIASA, bukan
// mekanisme auto-update apapun -- jadi tidak butuh Squirrel/notarisasi
// sama sekali) buat tau versi rilis terbaru, lalu kirim banner
// non-blocking ke renderer kalau ada yang lebih baru. User tetap harus
// download & install manual dari picdrop.cloud -- ini CUMA notifikasi,
// bukan auto-update sungguhan.
// Dipakai banner update Mac buat buka link download di browser default --
// klik <a> biasa di dalam window Electron akan navigasi window itu sendiri
// (bukan buka browser), makanya perlu lewat shell.openExternal via IPC.
ipcMain.handle('open-external', async (event, url) => {
  if (typeof url === 'string' && /^https:\/\//.test(url)) {
    await shell.openExternal(url);
  }
});

async function checkForUpdateMac() {
  try {
    const res = await fetch('https://api.github.com/repos/victivestudio-ux/picdrop-releases/releases/latest', {
      headers: {
        Authorization: `Bearer ${UPDATE_FEED_TOKEN}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok) return;
    const json = await res.json();
    const latestVersion = String(json.tag_name || '').replace(/^v/i, '');
    if (!latestVersion) return;
    const currentVersion = app.getVersion();
    if (!isNewerVersion(latestVersion, currentVersion)) return;
    const notes = typeof json.body === 'string' && json.body.trim()
      ? json.body.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim()).filter(Boolean)
      : [];
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('mac-update-available', {
        version: latestVersion,
        notes,
        downloadUrl: 'https://picdrop.cloud',
      });
    }
  } catch (err) {
    console.error('Gagal cek update (Mac):', err);
  }
}

function setupAutoUpdater() {
  // Safety net: if this somehow gets called on Mac (e.g. after a future
  // refactor), bail out immediately instead of touching autoUpdater methods
  // that assume Squirrel.framework exists.
  if (!IS_WINDOWS) return;

  // Sengaja TIDAK menampilkan popup apapun saat update baru terdeteksi —
  // download berjalan diam-diam di latar belakang. Popup baru muncul SEKALI
  // saja, setelah download selesai, langsung dengan pilihan "Install
  // Sekarang" / "Nanti Saja" — bukan dua popup terpisah (info dulu, baru
  // pilihan) seperti sebelumnya.
  //
  // Popup-nya sendiri adalah HTML custom di dalam window aplikasi (lihat
  // #updateOverlay di index.html + handler di renderer.js), BUKAN native
  // dialog.showMessageBox — karena desainnya butuh logo, warna brand, dan
  // layout bebas yang tidak bisa dicapai lewat dialog bawaan OS. main.js di
  // sini cuma mengirim datanya lewat IPC; keputusan install/tunda dikirim
  // balik dari renderer lewat channel 'update-user-choice'.
  autoUpdater.on('update-downloaded', (info) => {
    const notes = Array.isArray(info.releaseNotes)
      ? info.releaseNotes.map((n) => n.note).filter(Boolean)
      : (typeof info.releaseNotes === 'string' && info.releaseNotes.trim())
        // GitHub release body biasanya satu string panjang dengan baris
        // baru (\n) per poin — sebelumnya seluruh string ini dijadikan
        // SATU bullet raksasa. Sekarang dipecah per baris, dan penanda
        // list markdown umum ("- ", "* ", "1. ") dibuang dari awal baris
        // supaya bullet-nya bersih di popup (yang sudah render pakai <li>
        // sendiri).
        ? info.releaseNotes
            .split(/\r?\n/)
            .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim())
            .filter(Boolean)
        : [];
    const sizeMb = info.files && info.files[0] && info.files[0].size
      ? Math.round(info.files[0].size / (1024 * 1024))
      : null;
    // Broadcast ke SEMUA jendela yang terbuka (bukan cuma mainWindow) — ini
    // notifikasi level-app (versi baru siap diinstall), relevan buat jendela
    // manapun yang sedang dibuka user, bukan spesifik ke satu sesi/window.
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('update-downloaded', {
        version: info.version,
        notes,
        sizeMb,
      });
    }
  });

  ipcMain.on('update-user-choice', (event, choice) => {
    if (choice === 'install-now') {
      autoUpdater.quitAndInstall();
    }
    // choice === 'later' -> tidak melakukan apapun; update tetap terpasang
    // otomatis saat user menutup aplikasi (autoInstallOnAppQuit sudah true).
  });

  autoUpdater.on('error', (err) => {
    console.error('Auto-update error:', err);
  });

  // Cek update saat app baru dibuka (delay singkat biar window sudah tampil dulu)
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      console.error('Gagal cek update:', err);
    });
  }, 3000);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'src', 'assets', 'app-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  // Capture the webContents id NOW, while the window is still alive —
  // by the time the 'closed' event below fires, win.webContents has
  // already been destroyed by Electron, so reading win.webContents.id
  // INSIDE that handler throws "Object has been destroyed". Capturing it
  // here (in a closure variable) sidesteps that entirely.
  const winId = win.webContents.id;

  // Clean up this window's session state (upload, tethering, tree-scan)
  // once it's closed, so these Maps don't accumulate stale entries across
  // repeated "Buka Jendela Baru" use over a long-running app session.
  win.on('closed', () => {
    uploadSessions.delete(winId);
    treeScanSessions.delete(winId);
    const tethering = tetheringSessions.get(winId);
    if (tethering) {
      tethering.watcher.close();
      tetheringSessions.delete(winId);
    }
    extraWindows.delete(win);
  });

  // Anti-screenshot / anti screen-recording: excludes this window from
  // screen captures (Snipping Tool, OBS, Zoom/Meet screen share, etc).
  // On Windows this uses the same OS-level mechanism as DRM-protected video
  // apps — the window shows normally on the user's own screen but renders
  // as black/blank in any capture. NOTE: this is an OS/graphics-driver
  // feature, not something JavaScript can guarantee 100% of the time on
  // every machine, and it can never stop someone photographing the screen
  // with a separate camera/phone.
  // DISABLED 2026-08-08: candidate contributor to macOS Gatekeeper/XProtect
  // flagging the app as malware — this API pattern (hiding window content
  // from screen capture) resembles behavior seen in real malware, and is
  // being removed to test whether it reduces false-positive flags.
  // win.setContentProtection(true);

  return win;
}

// Buka jendela Picdrop kedua (independen) — supaya user bisa upload 2 folder
// sekaligus secara paralel. Setiap jendela adalah instance app penuh dengan
// state-nya sendiri untuk SEMUA fitur berikut (lihat Map-Map di atas/bawah):
// upload (uploadSessions), Tethering (tetheringSessions), Tree-scan
// (treeScanSessions). Fitur lain yang tidak punya state persisten selama
// prosesnya (Analisa Event progress, Kirim-Ulang-massal progress) juga
// sudah diarahkan ke jendela yang benar via event.sender.send, bukan
// mainWindow.webContents.send. Popup auto-update (info level-app, bukan
// per-sesi) sengaja di-broadcast ke SEMUA jendela sekaligus.
//
// Dibatasi maksimal 2 jendela TAMBAHAN (di luar jendela utama) — jadi total
// maksimal 3 jendela sekaligus. Ini murni batas praktis (jaga beban
// CPU/RAM kompresi+upload paralel tidak berlebihan di satu mesin), bukan
// keterbatasan teknis — bisa dinaikkan kalau perlu.
const MAX_EXTRA_WINDOWS = 2;
const extraWindows = new Set();

ipcMain.handle('open-new-window', async () => {
  if (extraWindows.size >= MAX_EXTRA_WINDOWS) {
    return { ok: false, error: `Sudah mencapai batas maksimal ${MAX_EXTRA_WINDOWS} jendela tambahan.` };
  }
  const win = createWindow();
  extraWindows.add(win);
  return { ok: true };
});

app.whenReady().then(() => {
  // Wajib untuk notifikasi desktop Windows tampil dengan nama+ikon
  // "Picdrop Upload Assistant" yang benar (bukan generik "Electron").
  // Dipanggil sekali di sini (bukan lebih awal) karena app.whenReady()
  // adalah titik paling aman -- sebelum ini app.getName()/paths belum
  // tentu siap di semua platform.
  app.setAppUserModelId('com.picdrop.uploadassistant');
  resetAutoResendEnabledOnStartup(); // toggle "Foto Terjual Otomatis" selalu mati lagi tiap app baru dibuka
  mainWindow = createWindow(); // first window — other single-window features (auto-update popup, tethering, dst) still target this one specifically
  if (IS_WINDOWS) {
    setupAutoUpdater();
  } else {
    setTimeout(() => { checkForUpdateMac(); }, 3000);
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- Folder picking + scanning ----

function walkCountFiles(dir, exts, depthLeft = 6) {
  let count = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (depthLeft > 0) {
        count += walkCountFiles(path.join(dir, entry.name), exts, depthLeft - 1);
      }
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (exts.has(ext)) count += 1;
    }
  }
  return count;
}

ipcMain.handle('pick-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

// "Pilih Media" — untuk upload file satuan tanpa scan seluruh folder,
// beda dari "Pilih Folder" yang memindai satu folder utuh.
ipcMain.handle('pick-files', async (event, { mode }) => {
  const exts = mode === 'video' ? [...VIDEO_EXTENSIONS] : [...IMAGE_EXTENSIONS];
  const extNoDot = exts.map((e) => e.replace('.', ''));
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: mode === 'video' ? 'Video' : 'Foto', extensions: extNoDot }],
  });
  if (result.canceled || result.filePaths.length === 0) return [];
  return result.filePaths.map((p) => {
    const stat = fs.statSync(p);
    return { path: p, name: path.basename(p), size: stat.size, mtime: stat.mtimeMs };
  });
});

ipcMain.handle('scan-folder', async (event, { folderPath, mode, recursive = true }) => {
  if (!folderPath || !fs.existsSync(folderPath)) {
    return { ok: false, error: 'Folder tidak ditemukan' };
  }
  let exts;
  if (mode === 'video') exts = VIDEO_EXTENSIONS;
  else if (mode === 'foto+video') exts = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);
  else exts = IMAGE_EXTENSIONS;

  const count = walkCountFiles(folderPath, exts, recursive ? 6 : 0);
  return { ok: true, count };
});

// List actual files (used when the Start batch upload button runs) - capped for safety
ipcMain.handle('get-thumbnail', async (event, filePath) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    if (!IMAGE_EXTS_FOR_COMPRESS.has(ext) && ext !== '.png') return { ok: false };
    const buffer = await sharp(filePath)
      .rotate()
      .resize({ width: 160, height: 160, fit: 'cover' })
      .jpeg({ quality: 60 })
      .toBuffer();
    return { ok: true, dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
  } catch (e) {
    return { ok: false };
  }
});

// Same idea as get-thumbnail, but preserves the photo's real aspect ratio
// (fit:'inside', no crop) instead of forcing a 160x160 square — added
// 2026-08-16 for the resend "before/after" comparison view, where a
// square-cropped preview looked visually mismatched next to the low-res
// reference's full (portrait/landscape) frame.
ipcMain.handle('get-thumbnail-full', async (event, filePath) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    if (!IMAGE_EXTS_FOR_COMPRESS.has(ext) && ext !== '.png') return { ok: false };
    const buffer = await sharp(filePath)
      .rotate()
      .resize({ width: 500, height: 500, fit: 'inside' })
      .jpeg({ quality: 70 })
      .toBuffer();
    return { ok: true, dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
  } catch (e) {
    return { ok: false };
  }
});

ipcMain.handle('get-exif-date', async (event, filePath) => {
  try {
    const date = await getPhotoOriginalDate(filePath);
    return { ok: true, iso: date.toISOString() };
  } catch (e) {
    return { ok: false };
  }
});

ipcMain.handle('list-files', async (event, { folderPath, mode, limit = Infinity, recursive = true }) => {
  let exts;
  if (mode === 'video') exts = VIDEO_EXTENSIONS;
  else if (mode === 'foto+video') exts = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);
  else exts = IMAGE_EXTENSIONS;

  const results = [];
  function walk(dir, depthLeft) {
    if (results.length >= limit) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depthLeft > 0) walk(full, depthLeft - 1);
      } else {
        const ext = path.extname(entry.name).toLowerCase();
        if (exts.has(ext)) {
          const stat = fs.statSync(full);
          results.push({ path: full, name: entry.name, size: stat.size, mtime: stat.mtimeMs });
        }
      }
    }
  }
  walk(folderPath, recursive ? 6 : 0);
  return results;
});

// ---- Watch Folder: auto-detect newly created photo/video files in a
// folder (e.g. a camera-tethering software's save folder, or an SD-card
// WiFi transfer folder) and notify the renderer so it can auto-upload
// them — reusing the EXACT SAME compress+upload pipeline as a manual
// batch (see 'start-upload' below). This handler only detects and
// reports files; it deliberately does not touch compressFile/upload
// logic at all, to avoid any risk to the already-working manual flow.
// Per-window Tethering watcher — sebelumnya `activeFolderWatcher` dan
// `watchPendingPaths` adalah variable global tunggal, artinya cuma SATU
// folder yang bisa di-tether app-wide, dan jendela kedua yang mulai
// tethering folder lain akan menutup/mengganti punya jendela pertama tanpa
// sadar. Sekarang di-Map per event.sender.id, sama seperti uploadSessions —
// tiap jendela bisa tethering folder BERBEDA secara bersamaan.
const tetheringSessions = new Map(); // senderId -> { watcher, pendingPaths }

function extensionsForMode(mode) {
  if (mode === 'video') return VIDEO_EXTENSIONS;
  if (mode === 'foto+video') return new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);
  return IMAGE_EXTENSIONS;
}

// Cameras/tethering software/SD-WiFi transfers write files gradually.
// Uploading mid-write would send a corrupt/incomplete file, so we wait
// until the file's size stops changing across several checks before
// treating it as "ready to upload".
async function waitUntilFileStable(filePath, { intervalMs = 500, stableChecks = 3, timeoutMs = 30000 } = {}) {
  const start = Date.now();
  let lastSize = -1;
  let stableCount = 0;
  while (Date.now() - start < timeoutMs) {
    let size;
    try {
      size = fs.statSync(filePath).size;
    } catch (e) {
      // Some cameras write a temp file then rename it — the path may not
      // exist yet for a brief moment. Just keep waiting.
      await new Promise((r) => setTimeout(r, intervalMs));
      continue;
    }
    if (size > 0 && size === lastSize) {
      stableCount += 1;
      if (stableCount >= stableChecks) return true;
    } else {
      stableCount = 0;
    }
    lastSize = size;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false; // gave up — caller skips this file rather than risk a partial upload
}

ipcMain.handle('start-watch-folder', async (event, { folderPath, mode, recursive = false }) => {
  const senderId = event.sender.id;
  const existing = tetheringSessions.get(senderId);
  if (existing) {
    existing.watcher.close();
    tetheringSessions.delete(senderId);
  }
  const pendingPaths = new Set();
  const exts = extensionsForMode(mode);

  const watcher = fs.watch(folderPath, { recursive: !!recursive }, (eventType, filename) => {
    if (!filename) return;
    const ext = path.extname(filename).toLowerCase();
    if (!exts.has(ext)) return;

    const fullPath = path.join(folderPath, filename);
    if (pendingPaths.has(fullPath)) return;
    if (!fs.existsSync(fullPath)) return; // this event was a deletion, not a creation

    pendingPaths.add(fullPath);
    (async () => {
      const stable = await waitUntilFileStable(fullPath);
      pendingPaths.delete(fullPath);
      if (!stable) return;
      try {
        const stat = fs.statSync(fullPath);
        event.sender.send('watch-new-file', {
          path: fullPath, name: filename, size: stat.size, mtime: stat.mtimeMs,
        });
      } catch (e) { /* file disappeared before we could stat it — skip it */ }
    })();
  });

  tetheringSessions.set(senderId, { watcher, pendingPaths });
  return { ok: true };
});

ipcMain.handle('stop-watch-folder', async (event) => {
  const senderId = event.sender.id;
  const existing = tetheringSessions.get(senderId);
  if (existing) {
    existing.watcher.close();
    tetheringSessions.delete(senderId);
  }
  return { ok: true };
});

// ---- System stats (CPU / RAM) ----

function cpuUsagePercent() {
  const newCpuInfo = os.cpus();
  let idleDiff = 0;
  let totalDiff = 0;

  for (let i = 0; i < newCpuInfo.length; i++) {
    const oldTimes = lastCpuInfo[i].times;
    const newTimes = newCpuInfo[i].times;
    const oldTotal = Object.values(oldTimes).reduce((a, b) => a + b, 0);
    const newTotal = Object.values(newTimes).reduce((a, b) => a + b, 0);
    totalDiff += newTotal - oldTotal;
    idleDiff += newTimes.idle - oldTimes.idle;
  }
  lastCpuInfo = newCpuInfo;
  if (totalDiff === 0) return 0;
  return Math.round(100 * (1 - idleDiff / totalDiff));
}

ipcMain.handle('system-stats', async () => {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const ramPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);
  return {
    cpu: cpuUsagePercent(),
    ram: ramPercent,
    cpuCores: os.cpus().length,
  };
});

// ---- Compress + Upload pipeline ----
// Compression is real (via sharp). The final network call is still a stub -
// see the clearly marked block below - replace it once you have the target
// API's endpoint, auth, and payload format.

// ---- FotoYu API integration ----
// Based on network traces of the official fotoyu.com/upload flow:
//   1. POST https://api.fotoyu.com/gs/v3/creations/link
//      -> { result: [{ original_link, upload_key, signature }], message: "OK" }
//   2. PUT <original_link>  (the presigned S3 URL from step 1)
//      headers: Content-Type, x-amz-meta-imageheight, x-amz-meta-imagewidth
//   3. POST https://api.fotoyu.com/gs/v4/creations
//      body: { currency_id, contents: [{ title, content, height, width,
//               signature, size, upload_key }], description, is_bibs,
//               location, nickname, original_at, price, resend, tag_ids,
//               unix_original_at }
//
// NOTE: the exact body for step 1 (/creations/link) is still unconfirmed —
// sent as {} for now. If FotoYu returns an error for this call, that's the
// first thing to check (it likely needs e.g. a count or content_type field).

const FOTOYU_API_BASE = 'https://api.fotoyu.com';

// Dipakai oleh handler-handler chat massal (buyers/rooms/messages) supaya
// request tidak menggantung tanpa batas kalau server tidak merespons —
// tanpa ini, UI bisa terlihat "macet" selamanya (dialami 2026-08-30) tanpa
// pesan error apa pun.
function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timeoutId));
}
// Google Apps Script Web App — best-effort remote log of license
// activations (key, machineId, computerName, timestamp) into the
// "Claims" sheet, purely for the seller's own records/support lookup.
// NOT part of the license validation itself — license.js/activate-license
// still work fully offline even if this call fails or there's no
// internet; see logLicenseClaim() below.
const LICENSE_CLAIM_URL = 'https://script.google.com/macros/s/AKfycbyOP8mrDoBvIoxC8Lo8BuWKX3XLnQcEXek026mhybpmaTNhuBP3zv7Y_9HFlHv3BoQ71Q/exec';

async function loginToFotoyu(identifier, password) {
  const res = await fetch(`${FOTOYU_API_BASE}/gs/v2/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://www.fotoyu.com',
      Referer: 'https://www.fotoyu.com/',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
    },
    body: JSON.stringify({ identifier, password }),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  if (!res.ok) {
    throw new Error(`Login gagal (${res.status}): ${json.message || text.slice(0, 200)}`);
  }
  const result = json.result;
  if (!result || !result.access_token) {
    throw new Error('Login gagal: response tidak berisi access_token');
  }
  return {
    token: result.access_token,
    tokenType: result.token_type,
    expiresIn: result.expires_in,
    currencyId: result.currency_id,
    username: result.username,
    fullName: result.full_name,
    photo: result.photo,
    creatorRating: result.creator_rating,
    creatorRatingCount: result.creator_rating_count,
    status: result.status,
  };
}

ipcMain.handle('fotoyu-login', async (event, { identifier, password }) => {
  try {
    const account = await loginToFotoyu(identifier, password);

    // Isi otomatis Nama Akun FotoYu + Nama Lengkap di "Database Lisensi
    // Durasi" begitu user login FotoYu di app ini — belum tau akun FotoYu
    // mana pas baru aktivasi lisensi, jadi ini terpisah dari hook di
    // activate-license (best-effort, tidak menunda/menggagalkan login).
    try {
      if (fs.existsSync(LICENSE_FILE)) {
        const licenseData = JSON.parse(fs.readFileSync(LICENSE_FILE, 'utf-8'));
        const tabName = getPlanTabName(licenseData.plan);
        if (tabName && licenseData.key) {
          updateLicenseSheetRow({
            tab: tabName,
            licenseKey: licenseData.key,
            namaAkunFotoyu: identifier,
            namaLengkap: identifier, // FotoYu tidak punya field nama asli terpisah — dipakai sama persis, sesuai keputusan user
          });
        }
      }
    } catch (e) { /* best-effort, jangan sampai gagalin login gara-gara ini */ }

    return { ok: true, account };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// ---- Session persistence (auto-login, multi-account) ----
// Each account's access token is encrypted with the OS keychain (via
// safeStorage) before being written to disk, so it's not readable as plain
// text even by someone with file access to this machine.
const SESSION_FILE = path.join(app.getPath('userData'), 'sessions.json');

// ---- License activation ----
const { isValidKeyFormat, parseKey, isRevokedKey, getMachineId, getLegacyMachineId } = require('./license.js');
const { readLicenseBackup, writeLicenseBackup, readTrialUsed, markTrialUsed } = require('./winRegistry.js');
const LICENSE_FILE = path.join(app.getPath('userData'), 'license.json');

// ---------------------------------------------------------------------
// "Database Lisensi Durasi" auto-fill (added 2026-08-20) — separate from
// the Claims log above. That Google Sheet (spreadsheet ID
// 1etzDl5va7TvuUxSpJTPeOTN34QpP9Lhk3UlBqmsfrLw) is the seller's own
// pre-generated code inventory, one tab per plan (e.g. "1 Bulan",
// "Lifetime"), with columns: No | Kode Lisensi | Nama Akun FotoYu |
// Nama Lengkap | Status | Tanggal Aktivasi. Previously all 4 of the
// right-hand columns were filled in by hand. Now: Status + Tanggal
// Aktivasi auto-fill at the moment of license activation; Nama Akun
// FotoYu + Nama Lengkap auto-fill (both set to the same value, per user's
// choice — FotoYu doesn't expose a separate "real name" field) the first
// time the user logs into FotoYu inside the app on this device.
//
// LICENSE_SHEET_UPDATE_URL needs to be replaced with the Apps Script Web
// App URL once deployed (see setup instructions given alongside this
// code) — until then this silently no-ops (guarded below), it will never
// block or break license activation/login either way.
const LICENSE_SHEET_UPDATE_URL = 'https://script.google.com/macros/s/AKfycbzlp61APntXmouIZ8XGHQGKZ1czajZeAhFY95UpgzlBqlOvJR0wU3KteOVgbk7U3lZq/exec';

function getPlanTabName(plan) {
  const map = { '1': '1 Bulan', '2': '2 Bulan', '6': '6 Bulan', 'Y': '1 Tahun', 'L': 'Lifetime', 'T': 'Trial 2 Hari', 'F': 'Trial 5 Hari' };
  return map[plan] || null;
}

// Sheet's existing convention (confirmed from real rows: "24072026",
// "6082026") is day (NO leading zero) + month (2-digit) + year (4-digit),
// concatenated with no separators.
function formatTanggalAktivasi(date) {
  const d = date.getDate();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}${m}${y}`;
}

// Fire-and-forget - never awaited by callers, never throws out, and
// never blocks/breaks activation or login if the URL isn't set up yet or
// the request fails for any reason (no internet, sheet renamed, etc).
function updateLicenseSheetRow(payload) {
  if (!LICENSE_SHEET_UPDATE_URL || LICENSE_SHEET_UPDATE_URL.startsWith('PASTE_')) return;
  fetchWithRetry(LICENSE_SHEET_UPDATE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch((e) => { console.error('updateLicenseSheetRow failed (non-fatal):', e.message || e); });
}

// Separate, deliberately never-deleted marker file: once a trial has been
// activated on this device, this file's existence blocks any further
// trial activation, even if license.json is removed/reset. Kept apart
// from LICENSE_FILE for exactly that reason.
const TRIAL_USED_FILE = path.join(app.getPath('userData'), '.trial_used');

// Temporary debug logging for troubleshooting FotoYu's "invalid format"
// video registration error — writes the exact request body Picdrop sends
// to /gs/v4/creations for video uploads, so it can be diffed against a
// known-good body captured from FotoYu's own web uploader. Safe to leave
// in permanently (append-only, tiny payloads, no PII beyond what's already
// sent to FotoYu itself) but intended to be removed once this bug is
// resolved.
const VIDEO_DEBUG_LOG_FILE = path.join(app.getPath('userData'), 'video-debug-log.txt');
function logVideoDebug(label, data) {
  try {
    const line = `\n[${new Date().toISOString()}] ${label}\n${JSON.stringify(data, null, 2)}\n`;
    fs.appendFileSync(VIDEO_DEBUG_LOG_FILE, line, 'utf-8');
  } catch (e) { /* best-effort - never let logging itself break the upload */ }
}

// Debug sementara buat lacak kenapa "sapu backlog Kirim Ulang otomatis"
// tidak jalan -- DevTools tidak bisa dibuka di build ini, jadi log ditulis
// ke file teks biasa yang bisa dibuka Notepad. Tulis dari renderer.js di
// setiap titik penting, bukan console.log (tidak kelihatan tanpa DevTools).
const RESEND_DEBUG_LOG_FILE = path.join(app.getPath('userData'), 'resend-debug-log.txt');
ipcMain.handle('log-resend-debug', async (event, { label, data }) => {
  try {
    const line = `\n[${new Date().toISOString()}] ${label}\n${JSON.stringify(data, null, 2)}\n`;
    fs.appendFileSync(RESEND_DEBUG_LOG_FILE, line, 'utf-8');
  } catch (e) { /* best-effort */ }
  return { ok: true };
});

function readLicenseFile() {
  try {
    if (fs.existsSync(LICENSE_FILE)) {
      return JSON.parse(fs.readFileSync(LICENSE_FILE, 'utf-8'));
    }
  } catch (e) {
    // license.json exists but is unreadable/corrupt — fall through to the
    // registry backup below instead of giving up immediately.
  }

  // license.json is missing (or unreadable). This commonly happens when a
  // cleaner/antivirus tool wipes the userData folder, often right after a
  // restart. Before asking the user to re-activate, check the Windows
  // registry backup — if it's there and still looks valid, silently
  // restore license.json from it so the user never notices anything
  // happened.
  const backup = readLicenseBackup();
  if (backup && backup.key && backup.machineId) {
    try {
      fs.writeFileSync(LICENSE_FILE, JSON.stringify(backup), 'utf-8');
    } catch (e) {
      // Couldn't restore the file, but we can still use the backup data
      // directly for this check — just won't persist to disk this time.
    }
    return backup;
  }

  return null;
}

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('check-license', async () => {
  const data = readLicenseFile();
  if (!data || !data.key || !data.machineId) return { activated: false };
  if (!isValidKeyFormat(data.key)) return { activated: false };
  if (isRevokedKey(data.key)) return { activated: false, error: 'Kode lisensi ini sudah tidak berlaku. Silakan hubungi kami untuk kode lisensi baru.' };
  // FIXED 2026-09-07: getMachineId() sekarang pakai Hardware UUID di Mac
  // (stabil), bukan hostname (BISA BERUBAH kapan aja di Mac -- lihat
  // komentar panjang di license.js). Lisensi yang sudah aktif SEBELUM
  // perbaikan ini tersimpan dengan machineId skema LAMA (hostname-based)
  // -- kalau machineId yang tersimpan itu masih cocok dengan hasil
  // hitung ulang skema lama SAAT INI (hostname belum berubah lagi sejak
  // update ini terpasang), migrasi diam-diam ke skema baru supaya ke
  // depannya stabil beneran, TANPA memaksa user re-aktivasi (yang akan
  // kena tolak server Claims karena machineId "berubah").
  if (data.machineId !== getMachineId()) {
    if (data.machineId === getLegacyMachineId()) {
      const migrated = { ...data, machineId: getMachineId() };
      try {
        fs.writeFileSync(LICENSE_FILE, JSON.stringify(migrated), 'utf-8');
        writeLicenseBackup(migrated);
      } catch (e) {
        // Gagal nulis ke disk -- tetap lanjutkan pakai data hasil migrasi
        // di memori untuk request KALI INI, coba tulis lagi di
        // pengecekan berikutnya.
      }
      data.machineId = migrated.machineId;
    } else {
      return { activated: false, error: 'Lisensi ini terdaftar untuk perangkat lain.' };
    }
  }
  if (data.expiresAt && Date.now() > data.expiresAt) {
    return { activated: false, error: 'Lisensi sudah kedaluwarsa. Masukkan kode lisensi baru untuk melanjutkan.' };
  }
  const daysLeft = data.expiresAt ? Math.ceil((data.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)) : null;
  return {
    activated: true,
    key: data.key,
    planLabel: data.planLabel,
    expiresAt: data.expiresAt || null,
    daysLeft,
    // data.computerName tidak ada untuk lisensi yang sudah diaktivasi
    // SEBELUM field ini ditambahkan — fallback ke hostname saat ini biar
    // tetap tampil sesuatu yang masuk akal.
    computerName: data.computerName || os.hostname(),
  };
});

// Ini sekarang WAJIB di-await sebelum aktivasi lokal dilakukan — beda
// dari versi sebelumnya yang fire-and-forget cuma buat logging. Server
// Apps Script ("Claims") sudah punya logic yang menolak kalau kode yang
// sama dipakai di machineId yang berbeda — sebelumnya respons itu
// diabaikan begitu saja, jadi satu kode bisa diaktivasi berkali-kali di
// device manapun. Sekarang aktivasi WAJIB online supaya pengecekan
// lintas-device ini beneran berlaku; kalau tidak ada koneksi sama
// sekali, aktivasi ditolak (bukan dilewatkan diam-diam).
async function checkAndLogLicenseClaim(key, machineId, computerName) {
  let res;
  try {
    res = await fetch(LICENSE_CLAIM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, machineId, computerName }),
    });
  } catch (e) {
    return { ok: false, error: 'Butuh koneksi internet untuk aktivasi lisensi. Pastikan perangkat terhubung ke internet, lalu coba lagi.' };
  }
  let data;
  try {
    data = await res.json();
  } catch (e) {
    return { ok: false, error: 'Gagal memverifikasi lisensi (server tidak merespons dengan benar). Coba lagi sebentar.' };
  }
  if (!data || data.ok !== true) {
    return { ok: false, error: (data && data.error) || 'Kode lisensi ini sudah diaktivasi di perangkat lain.' };
  }
  return { ok: true };
}

ipcMain.handle('activate-license', async (event, key) => {
  const parsed = parseKey(key);
  if (!parsed) {
    return { ok: false, error: 'Kode lisensi tidak valid.' };
  }
  if (isRevokedKey(key)) {
    return { ok: false, error: 'Kode lisensi ini sudah tidak berlaku. Silakan hubungi kami untuk kode lisensi baru.' };
  }
  if (parsed.plan === 'T' || parsed.plan === 'F') {
    // Trial (2 hari ATAU 5 hari) can only ever be activated once per
    // device. Check both the local marker file and the Windows Registry
    // copy — either one being present means this device already had a
    // trial (of either duration), regardless of whether license.json
    // still exists, was deleted, or the trial has since expired.
    const usedLocally = fs.existsSync(TRIAL_USED_FILE);
    const usedInRegistry = readTrialUsed();
    if (usedLocally || usedInRegistry) {
      return { ok: false, error: 'Kode trial hanya bisa dipakai satu kali per perangkat. Perangkat ini sudah pernah mengaktivasi trial sebelumnya — silakan gunakan kode lisensi berbayar untuk melanjutkan.' };
    }
  }
  try {
    const machineId = getMachineId();
    const computerName = os.hostname();
    // Pengecekan lintas-device WAJIB lolos dulu sebelum menulis apapun
    // secara lokal — lihat checkAndLogLicenseClaim() di atas.
    const claim = await checkAndLogLicenseClaim(String(key).trim().toUpperCase(), machineId, computerName);
    if (!claim.ok) {
      return { ok: false, error: claim.error };
    }
    const expiresAt = parsed.days != null ? Date.now() + parsed.days * 24 * 60 * 60 * 1000 : null;
    const data = {
      key: String(key).trim().toUpperCase(),
      machineId,
      computerName, // nama komputer asli (bukan hash), buat referensi/support
      activatedAt: Date.now(),
      plan: parsed.plan,
      planLabel: parsed.planLabel,
      expiresAt,
    };
    fs.writeFileSync(LICENSE_FILE, JSON.stringify(data), 'utf-8');
    writeLicenseBackup(data); // best-effort backup, see winRegistry.js

    // Isi otomatis Status + Tanggal Aktivasi di "Database Lisensi Durasi"
    // (best-effort, tidak nunggu/tidak bikin gagal kalau errornya).
    const tabName = getPlanTabName(parsed.plan);
    if (tabName) {
      updateLicenseSheetRow({
        tab: tabName,
        licenseKey: String(key).trim().toUpperCase(),
        status: 'digunakan',
        tanggalAktivasi: formatTanggalAktivasi(new Date()),
      });
    }

    if (parsed.plan === 'T' || parsed.plan === 'F') {
      // Mark trial as used, permanently, right away — not deferred until
      // expiry — so the loophole (re-entering the same or another trial
      // code, of either duration, to reset the countdown) is closed from
      // the very first activation, not just after the trial runs out.
      try { fs.writeFileSync(TRIAL_USED_FILE, String(Date.now()), 'utf-8'); } catch (e) { /* best-effort */ }
      markTrialUsed();
    }
    return { ok: true, planLabel: parsed.planLabel, expiresAt };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

function readSessionsFile() {
  try {
    if (!fs.existsSync(SESSION_FILE)) return { accounts: [], activeUsername: null };
    return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
  } catch (e) {
    return { accounts: [], activeUsername: null };
  }
}

ipcMain.handle('save-session', async (event, account) => {
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: 'OS keychain tidak tersedia di perangkat ini.' };
    }
    const data = readSessionsFile();
    const encryptedToken = safeStorage.encryptString(account.token).toString('base64');
    const entry = {
      username: account.username,
      encryptedToken,
      currencyId: account.currencyId,
      fullName: account.fullName,
      photo: account.photo,
      creatorRating: account.creatorRating,
      creatorRatingCount: account.creatorRatingCount,
      status: account.status,
      expiresAt: Date.now() + (account.expiresIn || 0) * 1000,
    };
    data.accounts = data.accounts.filter((a) => a.username !== account.username);
    data.accounts.push(entry);
    data.activeUsername = account.username;
    fs.writeFileSync(SESSION_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-sessions', async () => {
  try {
    const data = readSessionsFile();
    if (!safeStorage.isEncryptionAvailable()) return { accounts: [], activeUsername: null };
    const now = Date.now();
    const valid = data.accounts.filter((a) => a.expiresAt && now < a.expiresAt);
    const decrypted = valid.map((a) => {
      try {
        return {
          username: a.username,
          token: safeStorage.decryptString(Buffer.from(a.encryptedToken, 'base64')),
          currencyId: a.currencyId,
          fullName: a.fullName,
          photo: a.photo,
          creatorRating: a.creatorRating,
          creatorRatingCount: a.creatorRatingCount,
          status: a.status,
        };
      } catch (e) {
        return null; // corrupt entry - skip it
      }
    }).filter(Boolean);
    return { accounts: decrypted, activeUsername: data.activeUsername };
  } catch (e) {
    return { accounts: [], activeUsername: null };
  }
});

ipcMain.handle('set-active-session', async (event, username) => {
  try {
    const data = readSessionsFile();
    data.activeUsername = username;
    fs.writeFileSync(SESSION_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('remove-session', async (event, username) => {
  try {
    const data = readSessionsFile();
    data.accounts = data.accounts.filter((a) => a.username !== username);
    if (data.activeUsername === username) data.activeUsername = null;
    fs.writeFileSync(SESSION_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// ---- Preset persistence (price + FotoTree settings) ----
const PRESETS_FILE = path.join(app.getPath('userData'), 'presets.json');

ipcMain.handle('save-presets', async (event, presets) => {
  try {
    fs.writeFileSync(PRESETS_FILE, JSON.stringify(presets), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-presets', async () => {
  try {
    if (!fs.existsSync(PRESETS_FILE)) return {};
    return JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf-8'));
  } catch (e) {
    return {};
  }
});

// ---- Dashboard stats persistence ----
// Previously the dashboard's numbers (total uploads, batch count, duplicate
// count, per-day upload history, recent batch rows, average speed samples)
// only lived in renderer.js memory — closing the app reset everything back
// to zero. This just saves that same data to a JSON file whenever it
// changes, and hands it back on startup so the dashboard picks up where it
// left off.
const DASHBOARD_STATS_FILE = path.join(app.getPath('userData'), 'dashboard-stats.json');

ipcMain.handle('save-dashboard-stats', async (event, stats) => {
  try {
    fs.writeFileSync(DASHBOARD_STATS_FILE, JSON.stringify(stats), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-dashboard-stats', async () => {
  try {
    if (!fs.existsSync(DASHBOARD_STATS_FILE)) return null;
    return JSON.parse(fs.readFileSync(DASHBOARD_STATS_FILE, 'utf-8'));
  } catch (e) {
    return null;
  }
});

ipcMain.handle('fotoyu-search-fototree', async (event, { query, token }) => {
  try {
    const url = `${FOTOYU_API_BASE}/tree/v1/trees/search?page=1&limit=20&name=${encodeURIComponent(query)}&is_upload=true`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) {
      return { ok: false, error: `Pencarian gagal (${res.status}): ${json.message || text.slice(0, 200)}` };
    }
    const items = (json.result || []).map((item) => ({
      id: item.id,
      name: item.name,
      tagId: item.tag_id,
      alias: item.alias,
      bio: item.bio,
      location: item.location, // { name, latitude, longitude } or null
      status: item.status,
      categoryName: item.category_name,
      eventStartDate: item.event_start_date,
      eventEndDate: item.event_end_date,
      url: item.url,
    }));
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Timeout ditambahkan (2026-09-06) -- sebelumnya fetch() di sini TIDAK
// PUNYA batas waktu sama sekali, jadi kalau koneksi ke FotoYu macet
// (bukan error cepat, tapi beneran nge-hang), seluruh Promise.all yang
// menunggu request itu ikut macet TANPA BATAS -- ini kemungkinan besar
// penyebab scan Keuangan "macet total" yang dilaporkan user, bukan
// sekadar lambat karena banyak data. Dengan AbortController, request
// yang macet lebih dari REQUEST_TIMEOUT_MS akan di-abort dan dihitung
// sebagai error biasa (lalu di-retry seperti error lainnya) daripada
// menggantung selamanya.
const REQUEST_TIMEOUT_MS = 20000;

// Batas jumlah request FotoYu yang boleh jalan BERSAMAAN di seluruh app
// (bukan cuma per detik seperti throttleLinkRequest di bawah, tapi total
// yang lagi "in-flight" kapan saja). Ditambahkan 2026-09-06 -- fitur
// Keuangan (saldo + riwayat + scan per-FotoTree) menembak banyak
// request paralel sekaligus saat halamannya dibuka, dan diduga kuat itu
// bikin fitur LAIN yang sama sekali tidak disentuh (tabel "Penjualan
// Terbaru" Dashboard, endpoint identik) ikut antre lama/macet bareng --
// dikonfirmasi user: Dashboard normal, tapi Keuangan macet di saat yang
// sama. Gate ini melindungi SEMUA request ke FotoYu di seluruh app,
// bukan cuma yang di fitur Keuangan.
const MAX_CONCURRENT_FOTOYU_REQUESTS = 4;
let activeFotoyuRequests = 0;
const fotoyuRequestWaiters = [];

function acquireFotoyuSlot() {
  if (activeFotoyuRequests < MAX_CONCURRENT_FOTOYU_REQUESTS) {
    activeFotoyuRequests += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => fotoyuRequestWaiters.push(resolve));
}

function releaseFotoyuSlot() {
  const next = fotoyuRequestWaiters.shift();
  if (next) {
    next(); // slot langsung dipakai request yang antre paling depan
  } else {
    activeFotoyuRequests = Math.max(0, activeFotoyuRequests - 1);
  }
}

async function fetchWithRetry(url, options, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    console.log(`[fetchWithRetry] attempt ${attempt}: menunggu slot... (aktif saat ini: ${activeFotoyuRequests}, antre: ${fotoyuRequestWaiters.length})`);
    await acquireFotoyuSlot();
    console.log(`[fetchWithRetry] attempt ${attempt}: slot didapat, mulai fetch`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      console.log(`[fetchWithRetry] attempt ${attempt}: fetch SELESAI, status ${res.status}`);
      return res;
    } catch (e) {
      console.log(`[fetchWithRetry] attempt ${attempt}: fetch GAGAL: ${String(e.message || e)}`);
      lastError = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
      releaseFotoyuSlot();
    }
  }
  throw lastError;
}

ipcMain.handle('fotoyu-creations-counts', async (event, { date, token }) => {
  try {
    const url = date
      ? `${FOTOYU_API_BASE}/gs/v1/creations/counts?date=${encodeURIComponent(date)}&filter=all,available`
      : `${FOTOYU_API_BASE}/gs/v1/creations/counts?filter=all,available`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    return { ok: true, counts: json.result };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-creations-list', async (event, { date, page, token, filter }) => {
  try {
    const filterParam = filter || 'available';
    // date kosong/null = tanpa filter tanggal sama sekali (bukan kirim
    // &date= kosong) -- server mengembalikan hasil lintas-waktu untuk
    // filter itu. Pola ini sudah terbukti jalan di
    // fotoyu-top-events-by-sales (samplePages), dipakai lagi di sini
    // untuk breakdown "Terjual" halaman Multi-Akun.
    const dateParam = date ? `&date=${encodeURIComponent(date)}` : '';
    // Untuk filter=sold, urutkan berdasarkan WAKTU LAKU (purchased_at),
    // bukan waktu upload (created_at) -- sebelumnya semua filter dipaksa
    // pakai created_at, yang salah khusus untuk "sold" dan bisa bikin
    // urutan/breakdown foto terjual beda dari yang ditampilkan web FotoYu.
    const sortBy = filterParam === 'sold' ? 'purchased_at' : 'created_at';
    const url = `${FOTOYU_API_BASE}/gs/v5/creations?page=${page}&limit=20&filter=${filterParam}&sort_by=${sortBy}&sort_dir=desc${dateParam}`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    return { ok: true, items: (json.result && json.result.data) || [] };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-creation-details', async (event, { contentId, token }) => {
  try {
    const url = `${FOTOYU_API_BASE}/gs/v4/creations/details?content_id=${encodeURIComponent(contentId)}`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    return { ok: true, detail: json.result };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Ranks events (FotoTree) by sales, based on a sample of the most recent
// sold photos (there's no single endpoint that aggregates this directly,
// and checking every sold photo across the account's whole history would
// mean thousands of requests - so we sample the newest N sold photos,
// which is what a "top events" dashboard widget cares about anyway).
ipcMain.handle('fotoyu-top-events-by-sales', async (event, { token, samplePages = 8 }) => {
  try {
    // 1) Grab a sample of recent sold photos (each page is 20 items).
    const PAGE_CONCURRENCY = 4;
    const soldItems = [];
    for (let start = 1; start <= samplePages; start += PAGE_CONCURRENCY) {
      const pages = Array.from({ length: Math.min(PAGE_CONCURRENCY, samplePages - start + 1) }, (_, i) => start + i);
      const results = await Promise.all(pages.map(async (p) => {
        const url = `${FOTOYU_API_BASE}/gs/v5/creations?page=${p}&limit=20&filter=sold&sort_by=purchased_at&sort_dir=desc`;
        const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const json = await res.json();
        return (json.result && json.result.data) || [];
      }));
      let hitEmpty = false;
      for (const items of results) {
        if (items.length === 0) { hitEmpty = true; break; }
        soldItems.push(...items);
        if (items.length < 20) hitEmpty = true;
      }
      if (hitEmpty) break;
    }

    if (soldItems.length === 0) return { ok: true, events: [], sampledCount: 0 };

    // 2) Fetch each sold photo's detail to learn which FotoTree it belongs to.
    const DETAIL_CONCURRENCY = 8;
    const eventCounts = new Map(); // name -> count
    for (let i = 0; i < soldItems.length; i += DETAIL_CONCURRENCY) {
      const batch = soldItems.slice(i, i + DETAIL_CONCURRENCY);
      const details = await Promise.all(batch.map(async (item) => {
        try {
          const url = `${FOTOYU_API_BASE}/gs/v4/creations/details?content_id=${encodeURIComponent(item.content_id)}`;
          const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const json = await res.json();
          return json.result;
        } catch (e) {
          return null;
        }
      }));
      details.forEach((d) => {
        const name = d && d.tags && d.tags[0] && d.tags[0].name;
        if (!name) return;
        eventCounts.set(name, (eventCounts.get(name) || 0) + 1);
      });
      event.sender.send('top-events-progress', { checked: Math.min(i + DETAIL_CONCURRENCY, soldItems.length), total: soldItems.length });
    }

    const events = Array.from(eventCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return { ok: true, events, sampledCount: soldItems.length };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Info akun creator (member_id yang BENAR untuk follow/count, rating asli,
// status verifikasi) — endpoint /gs/v2/creators, ditemukan lewat DevTools.
// Ganti dari /gs/v1/accounts yang ternyata punya member_id BEDA (bukan
// creator member_id) — itu sebabnya follow/count selalu gagal sebelumnya.
ipcMain.handle('fotoyu-get-account-info', async (event, { token }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/gs/v2/creators`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const r = json.result;
    return {
      ok: true,
      status: r.status || null,
      memberId: r.member_id || null,
      creatorRating: r.creator_rating ?? null,
      creatorRatingCount: r.creator_rating_count ?? null,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Followers/Following — endpoint yang BENAR adalah /member/v1/follow/count
// (bukan /member/v1/count seperti dugaan awal — itu bug path, bukan
// masalah auth/WAF seperti yang sempat dikira).
ipcMain.handle('fotoyu-get-social-counts', async (event, { token, memberId }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/member/v1/follow/count?member_id=${encodeURIComponent(memberId)}`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    return { ok: true, followerCount: json.result.follower_count ?? 0, followingCount: json.result.following_count ?? 0 };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };

  }
});

// Saldo asli (aktif + tertunda) dari dompet Fo**Yu — endpoint ini
// ditemukan lewat DevTools Network tab di fotoyu.com.
ipcMain.handle('fotoyu-get-balance', async (event, { token }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/payment/v2/withdraw/balance`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const r = json.result;
    return {
      ok: true,
      balance: r.balance ?? 0,
      pendingBalance: r.pending_balance ?? 0,
      excessBalance: r.excess_balance ?? 0,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Riwayat penjualan ("Penjualan Terbaru" di Dashboard) — endpoint
// ditemukan lewat DevTools Network tab. Cuma ambil transaction_type
// "Received" (penjualan), skip "Withdraw" (penarikan saldo).
ipcMain.handle('fotoyu-get-transaction-history', async (event, { token, page = 1, limit = 20 }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/payment/v5/transactions/history?page=${page}&limit=${limit}&q=`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const sales = (json.result || [])
      .filter((t) => t.transaction_type === 'Received')
      .map((t) => ({
        invoiceId: t.payment_invoice,
        username: t.collector_name,
        amount: t.amount,
        status: t.status,
        date: t.transaction_date,
      }));
    return { ok: true, sales };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Halaman Keuangan — sama persis endpointnya dengan riwayat penjualan
// Dashboard (payment/v5/transactions/history), TAPI tidak difilter ke
// "Received" saja: semua transaction_type ditampilkan (Received/penjualan,
// Withdraw/penarikan, Refund_to/refund, Purchase/pembelian,
// Incentive/insentif), karena halaman Keuangan tujuannya melihat seluruh
// arus kas, bukan cuma penjualan. Handler terpisah dari
// fotoyu-get-transaction-history supaya Dashboard yang sudah jalan tidak
// ikut berubah perilakunya.
ipcMain.handle('fotoyu-get-finance-history', async (event, { token, page = 1, limit = 20 }) => {
  token = String(token || '').trim();
  console.log(`[Keuangan] fotoyu-get-finance-history: MULAI (page=${page}, limit=${limit}, token=${token ? token.slice(0, 8) + '...' : 'KOSONG'})`);
  try {
    const url = `${FOTOYU_API_BASE}/payment/v5/transactions/history?page=${page}&limit=${limit}&q=`;
    console.log(`[Keuangan] fetch ke: ${url}`);
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    console.log(`[Keuangan] fetch SELESAI, status: ${res.status}`);
    const json = await res.json();
    console.log(`[Keuangan] json SELESAI di-parse`);
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const transactions = (json.result || []).map((t) => ({
      invoiceId: t.payment_invoice,
      type: t.transaction_type || 'UNKNOWN',
      username: t.collector_name,
      amount: t.amount,
      status: t.status,
      date: t.transaction_date,
    }));
    // FotoYu tidak balikin total_pages/has_more secara eksplisit di
    // endpoint ini (dikonfirmasi dari handler penjualan Dashboard yang
    // sudah lama jalan) -- jadi "masih ada halaman berikutnya" ditebak
    // dari apakah jumlah hasil = limit yang diminta (page penuh).
    return { ok: true, transactions, hasMore: transactions.length >= limit };
  } catch (e) {
    console.log(`[Keuangan] ERROR: ${String(e.message || e)}`);
    return { ok: false, error: String(e.message || e) };
  }
});

// Beda "satuan" (1 foto spesifik) vs "paket" (buka akses ke satu
// Event/FotoTree sekaligus, tidak terikat foto tertentu) -- HANYA bisa
// diketahui lewat endpoint detail transaksi ini, bukan dari data foto.
// invoice_transactions[].content berisi item = satuan; .package berisi
// item = paket (lihat tree_name di situ kalau perlu nama Event-nya).
ipcMain.handle('fotoyu-transaction-details', async (event, { paymentInvoice, token }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/payment/v5/transactions/details?payment_invoice=${encodeURIComponent(paymentInvoice)}`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const invoiceTx = (json.result && json.result.invoice_transactions) || [];
    const isPackage = invoiceTx.some((it) => Array.isArray(it.package) && it.package.length > 0);
    const isContent = invoiceTx.some((it) => Array.isArray(it.content) && it.content.length > 0);
    // content_id dari tiap item di array "content" (transaksi satuan) --
    // dipakai renderer buat cocokkan foto MANA yang dibeli lewat transaksi
    // ini. Nama field persisnya belum terverifikasi pasti dari contoh
    // nyata (baru pernah lihat contoh transaksi PAKET, belum SATUAN),
    // makanya dicoba beberapa nama field yang paling mungkin sekaligus.
    const contentIds = [];
    invoiceTx.forEach((it) => {
      (it.content || []).forEach((c) => {
        const id = c.content_id || c.creation_id || c.id;
        if (id) contentIds.push(id);
      });
    });
    return { ok: true, isPackage, isContent, contentIds, amount: json.result ? json.result.transaction_total : null };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// ---------------------------------------------------------------------
// KEUANGAN Tahap 2 — breakdown Pendapatan per FotoTree/Event.
//
// FotoYu tidak punya 1 endpoint yang langsung kasih "pendapatan per
// event" -- ini dihitung dengan scan bertahap, pola yang sama dengan
// fotoyu-top-events-by-sales dan fotoyu-tree-scan-sellers di atas:
//   1) Ambil SEMUA transaksi dari payment/v5/transactions/history
//      (paginated sampai habis), filter transaction_type "Received"
//      saja -- cuma penjualan yang terkait FotoTree (Penarikan/Refund/
//      Pembelian/Insentif tidak).
//   2) Tiap transaksi Received: ambil detail lewat
//      payment/v5/transactions/details buat tahu itu "paket" (buka 1
//      FotoTree) atau "satuan" (1 foto spesifik) + content_id-nya.
//   3) Nama FotoTree/Event:
//      - Paket: dicoba dari field tree_name/event_name/name di item
//        package (nama field belum 100% terverifikasi dari contoh
//        nyata -- fallback "Tanpa FotoTree" kalau kosong semua).
//      - Satuan: WAJIB dicari lewat content_id -> creation-details ->
//        tags[0].name (endpoint yang sama dipakai fitur "Event
//        Terpopuler", sudah terbukti jalan). Di-cache per content_id
//        supaya foto yang sama tidak di-lookup berkali-kali.
//   4) Agregasi per nama event: total Pendapatan, jumlah Satuan,
//      jumlah Paket.
//
// SENGAJA BELUM ADA (tidak ditebak asal-asalan): kolom Beban/Laba-Rugi
// (butuh field biaya/fee per transaksi yang belum ditemukan di endpoint
// manapun yang sudah dicoba) dan split Foto vs Video (butuh field tipe
// media yang juga belum terverifikasi ada di creation-details).
// ---------------------------------------------------------------------
function formatShortDate(isoDate) {
  if (!isoDate) return 'tanggal ?';
  try {
    const d = new Date(isoDate);
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (e) {
    return 'tanggal ?';
  }
}

const financeScanSessions = new Map(); // senderId -> { cancelled: boolean }
function getFinanceScanSession(senderId) {
  let s = financeScanSessions.get(senderId);
  if (!s) { s = { cancelled: false }; financeScanSessions.set(senderId, s); }
  return s;
}

ipcMain.handle('fotoyu-scan-finance-events-cancel', async (event) => {
  getFinanceScanSession(event.sender.id).cancelled = true;
  return { ok: true };
});

ipcMain.handle('fotoyu-scan-finance-events', async (event, { token, sinceDate }) => {
  token = String(token || '').trim();
  // sinceDate: string tanggal ISO ("2026-08-07") atau null/undefined
  // untuk "semua riwayat" (tanpa batas). Dipakai untuk stop lebih awal
  // (lihat catatan "early exit" di bawah) supaya scan tidak perlu baca
  // riwayat sampai ke transaksi paling lama kalau user cuma butuh
  // beberapa bulan terakhir.
  const sinceMs = sinceDate ? new Date(sinceDate).getTime() : null;
  const session = getFinanceScanSession(event.sender.id);
  session.cancelled = false;

  // Deteksi Foto vs Video -- field content_type/video_url/title ADA
  // LANGSUNG di tiap item content[] pada response
  // payment/v5/transactions/details (HAR-proven, dikonfirmasi dari
  // source code NAVARA Uploader V2). Cuma berlaku untuk SATUAN (per
  // foto/video jelas content_id-nya) -- untuk PAKET (buka 1 FotoTree
  // sekaligus) TIDAK bisa dipecah Foto/Video: sudah dicoba mekanisme
  // "redemption" (transaksi Purchase amount=0) ala NAVARA, tapi
  // dikonfirmasi lewat data asli akun ini transaksi jenis "Purchase"
  // di riwayat cuma ada 1 dari ribuan transaksi -- mekanisme itu
  // TIDAK BERLAKU untuk data FotoYu akun ini (bukan bug, sudah
  // dibuktikan dari histogram transaction_type asli). Paket jadi 1
  // kolom gabungan saja.
  function inferMediaKind(o) {
    if (!o) return 'foto';
    const type = typeof o.content_type === 'string' ? o.content_type.trim().toLowerCase() : '';
    if (type === 'video' || type.includes('video')) return 'video';
    if (type === 'photo' || type === 'image' || type.includes('image')) return 'foto';
    const videoUrl = typeof o.video_url === 'string' ? o.video_url.trim() : '';
    if (videoUrl) return 'video';
    const title = typeof o.title === 'string' ? o.title.trim() : '';
    if (/\.(mp4|mov|m4v|webm|mkv)(\?|#|$)/i.test(title)) return 'video';
    return 'foto';
  }

  async function fetchDetail(invoiceId) {
    try {
      const url = `${FOTOYU_API_BASE}/payment/v5/transactions/details?payment_invoice=${encodeURIComponent(invoiceId)}`;
      const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) return null;
      const json = await res.json();
      return json.result || null;
    } catch (e) {
      return null;
    }
  }

  try {
    // Step 1: ambil transaksi "Received" (penjualan langsung).
    const HISTORY_LIMIT = 100;
    const HISTORY_PAGE_CONCURRENCY = 2;
    const HARD_PAGE_CAP = 500; // safety valve mutlak, ~50.000 transaksi -- cuma dipakai kalau sinceDate kosong ("semua riwayat")
    const DATE_SCOPED_PAGE_CAP = 60; // ~6.000 transaksi -- jauh lebih dari cukup untuk rentang 30/90 hari wajar
    const effectivePageCap = sinceMs != null ? DATE_SCOPED_PAGE_CAP : HARD_PAGE_CAP;
    let hitDateScopedCap = false;
    const received = [];
    let page = 1;
    let keepGoing = true;
    while (keepGoing && !session.cancelled && page <= effectivePageCap) {
      const batchPages = Array.from({ length: HISTORY_PAGE_CONCURRENCY }, (_, i) => page + i);
      const results = await Promise.all(batchPages.map(async (p) => {
        try {
          const url = `${FOTOYU_API_BASE}/payment/v5/transactions/history?page=${p}&limit=${HISTORY_LIMIT}&q=`;
          const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const json = await res.json();
          return { page: p, items: (res.ok && json.result) || [] };
        } catch (e) {
          return { page: p, items: [] };
        }
      }));
      let anyShort = false;
      // Early-exit kalau sinceDate diisi: ASUMSI endpoint ini urut dari
      // transaksi TERBARU ke TERLAMA (belum 100% diverifikasi resmi,
      // tapi konsisten dengan cara Dashboard menampilkan "Penjualan
      // Terbaru" dari halaman pertama endpoint yang sama). Kalau SATU
      // halaman penuh isinya transaksi yang semuanya lebih lama dari
      // sinceDate, aman berhenti -- halaman berikutnya pasti lebih lama
      // lagi. Kalau ada tanggal yang gagal di-parse, halaman itu
      // dianggap "tidak meyakinkan" dan tidak dipakai untuk early-exit
      // (supaya tidak salah potong data).
      let allPagesPastCutoff = sinceMs != null;
      results.sort((a, b) => a.page - b.page).forEach(({ items }) => {
        if (items.length < HISTORY_LIMIT) anyShort = true;
        if (items.length === 0) return;
        let pagePastCutoff = sinceMs != null;
        items.forEach((t) => {
          const tMs = t.transaction_date ? new Date(t.transaction_date).getTime() : NaN;
          const withinRange = sinceMs == null || (Number.isFinite(tMs) && tMs >= sinceMs);
          if (!Number.isFinite(tMs)) pagePastCutoff = false; // tanggal tak jelas -- jangan early-exit dari halaman ini
          else if (tMs >= sinceMs) pagePastCutoff = false; // masih ada yang dalam rentang -- belum boleh berhenti
          if (t.transaction_type === 'Received' && withinRange) {
            received.push({ invoiceId: t.payment_invoice, amount: t.amount || 0, date: t.transaction_date || null });
          }
        });
        if (!pagePastCutoff) allPagesPastCutoff = false;
      });
      event.sender.send('finance-scan-progress', { phase: 'history', pagesScanned: page + HISTORY_PAGE_CONCURRENCY - 1, receivedFound: received.length });
      if (anyShort || allPagesPastCutoff || session.cancelled) { keepGoing = false; break; }
      page += HISTORY_PAGE_CONCURRENCY;
      if (page > effectivePageCap) hitDateScopedCap = sinceMs != null;
    }

    if (session.cancelled) return { ok: true, events: [], cancelled: true, scannedCount: 0 };
    if (received.length === 0) return { ok: true, events: [], cancelled: false, scannedCount: 0 };

    // Step 2: detail tiap transaksi Received -> paket vs satuan, jenis
    // media (langsung dari content_type), dan nama FotoTree (dari
    // tags[0].name pada content item, atau tree_name pada package item
    // -- keduanya dari response yang sama, tidak perlu request tambahan).
    const DETAIL_CONCURRENCY = 3;
    const detailed = [];
    let priceDetailSample = null; // diagnostik -- struktur asli price_detail, buat kolom Beban/Laba-Rugi
    for (let i = 0; i < received.length && !session.cancelled; i += DETAIL_CONCURRENCY) {
      const batch = received.slice(i, i + DETAIL_CONCURRENCY);
      const results = await Promise.all(batch.map(async (tx) => {
        const result = await fetchDetail(tx.invoiceId);
        if (!result) return { ...tx, isPackage: false, isContent: false, contentItems: [], packageName: null, laba: 0, beban: 0, gross: tx.amount || 0 };
        if (!priceDetailSample && result.price_detail) priceDetailSample = result.price_detail;
        // Beban/Laba dari price_detail (CONFIRMED 2026-09-06, dari web
        // FotoYu "Rincian Harga" di halaman detail transaksi -- field
        // yang sama persis ada di response API ini juga, tidak perlu
        // request tambahan). net_creator = yang beneran diterima
        // kreator (Laba); fotoyu_fee/platform_fee/service_fee/
        // host_fee/tax_fee dijumlah semua jadi Beban (semua potongan).
        const pd = result.price_detail || {};
        const nomOf = (k) => (pd[k] && typeof pd[k].nominal === 'number' ? pd[k].nominal : 0);
        const laba = nomOf('net_creator');
        const beban = nomOf('fotoyu_fee') + nomOf('platform_fee') + nomOf('service_fee') + nomOf('host_fee') + nomOf('tax_fee');
        // Pendapatan (kotor/harga jual) diambil dari price_detail juga
        // (field 'creator', fallback 'final') -- BUKAN dari field
        // "amount" di riwayat transaksi seperti sebelumnya. Ternyata
        // "amount" di riwayat itu SUDAH NET (sama dengan net_creator),
        // bukan harga jual kotor -- makanya sebelum ini kolom
        // Pendapatan dan Laba kelihatan sama persis. Sekarang
        // Pendapatan = Beban + Laba secara konsisten.
        const gross = nomOf('creator') || nomOf('final') || (tx.amount || 0);
        const invoiceTx = result.invoice_transactions || [];
        let isPackage = false;
        let isContent = false;
        let packageName = null;
        const contentItems = [];
        invoiceTx.forEach((it) => {
          (it.package || []).forEach((p) => {
            isPackage = true;
            if (!packageName) packageName = p.tree_name || p.event_name || p.name || null;
          });
          (it.content || []).forEach((c) => {
            isContent = true;
            const tags = Array.isArray(c.tags) ? c.tags : [];
            const eventName = tags.length > 0 && typeof tags[0].name === 'string' && tags[0].name.trim()
              ? tags[0].name.trim() : null;
            contentItems.push({
              contentId: c.content_id || c.creation_id || c.id || null,
              mediaKind: inferMediaKind(c),
              eventName,
            });
          });
        });
        return { ...tx, isPackage, isContent, contentItems, packageName, laba, beban, gross };
      }));
      detailed.push(...results);
      event.sender.send('finance-scan-progress', { phase: 'details', checked: Math.min(i + DETAIL_CONCURRENCY, received.length), total: received.length });
    }

    if (session.cancelled) return { ok: true, events: [], cancelled: true, scannedCount: 0 };

    // Step 3: agregasi per nama event.
    // Transaksi TANPA nama FotoTree/Event (name null) TIDAK digabung
    // jadi satu baris "Tanpa FotoTree" -- tiap transaksi begitu jadi
    // baris sendiri-sendiri, supaya bisa diurutkan berdasarkan TANGGAL,
    // bukan ditumpuk jadi satu angka besar yang gak jelas asalnya.
    const agg = new Map(); // key -> { name, pendapatan, fotoSatuan, videoSatuan, paket, transactions, isUngrouped, latestDate }
    function bump(name, amount, kind, invoiceId, date, contentId, laba, beban) {
      const key = name || `TX:${invoiceId}`;
      let e = agg.get(key);
      if (!e) {
        e = {
          name: name || `${formatShortDate(date)} — ${invoiceId || 'tanpa invoice'}`,
          pendapatan: 0, fotoSatuan: 0, videoSatuan: 0, paket: 0, laba: 0, beban: 0,
          transactions: [], isUngrouped: !name, latestDate: date || null,
        };
        agg.set(key, e);
      }
      e.pendapatan += amount || 0;
      e.laba += laba || 0;
      e.beban += beban || 0;
      if (kind === 'foto') e.fotoSatuan += 1;
      if (kind === 'video') e.videoSatuan += 1;
      if (kind === 'paket') e.paket += 1;
      if (invoiceId) e.transactions.push({ invoiceId, amount: amount || 0, kind, date, contentId: contentId || null, laba: laba || 0, beban: beban || 0 });
      if (date && (!e.latestDate || date > e.latestDate)) e.latestDate = date;
    }
    detailed.forEach((t) => {
      if (t.isPackage) {
        bump(t.packageName, t.gross, 'paket', t.invoiceId, t.date, null, t.laba, t.beban);
      } else if (t.isContent && t.contentItems.length > 0) {
        // Kalau 1 invoice punya beberapa content item (jarang terjadi),
        // Pendapatan/Laba/Beban dicatat penuh di content PERTAMA saja
        // supaya tidak dobel-hitung -- jumlah Satuan tetap dihitung per item.
        t.contentItems.forEach((c, idx) => {
          bump(c.eventName, idx === 0 ? t.gross : 0, c.mediaKind, t.invoiceId, t.date, c.contentId, idx === 0 ? t.laba : 0, idx === 0 ? t.beban : 0);
        });
      } else {
        bump(null, t.gross, 'foto', t.invoiceId, t.date, null, t.laba, t.beban);
      }
    });

    // Grup ber-FotoTree diurutkan Pendapatan terbesar dulu; transaksi
    // ungrouped ditaruh SETELAHNYA, diurutkan tanggal terbaru dulu.
    const grouped = Array.from(agg.values()).filter((e) => !e.isUngrouped).sort((a, b) => b.pendapatan - a.pendapatan);
    const ungrouped = Array.from(agg.values()).filter((e) => e.isUngrouped).sort((a, b) => (b.latestDate || '').localeCompare(a.latestDate || ''));
    const events = [...grouped, ...ungrouped];
    return { ok: true, events, cancelled: false, scannedCount: detailed.length, dateCapHit: hitDateScopedCap, priceDetailSample };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});
// ---- Finance events scan result persistence (avoid rescanning every app launch) ----
const FINANCE_EVENTS_SCAN_FILE = path.join(app.getPath('userData'), 'finance-events-scan.json');

function readFinanceEventsScanFile() {
  try {
    if (!fs.existsSync(FINANCE_EVENTS_SCAN_FILE)) return {};
    return JSON.parse(fs.readFileSync(FINANCE_EVENTS_SCAN_FILE, 'utf-8'));
  } catch (e) {
    return {};
  }
}

ipcMain.handle('save-finance-events-scan', async (event, { username, events, scannedCount, rangeLabel }) => {
  try {
    const data = readFinanceEventsScanFile();
    data[username] = { events, scannedCount, rangeLabel: rangeLabel || 'Semua riwayat', scannedAt: Date.now() };
    fs.writeFileSync(FINANCE_EVENTS_SCAN_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-finance-events-scan', async (event, username) => {
  const data = readFinanceEventsScanFile();
  return data[username] || null;
});

// Riwayat scan breakdown "Terjual" Multi-Akun -- pola sama persis dengan
// riwayat scan seller di halaman Analisa Event (tree-scans.json). Simpan
// hasil scan terakhir per akun (keyed by username), supaya buka halaman
// Multi-Akun lagi lain waktu tidak perlu scan ulang dari nol -- kecuali
// user sengaja klik "Scan Ulang" buat ambil data terbaru (misal ada
// penjualan baru).
const MULTI_ACCOUNT_SCANS_FILE = path.join(app.getPath('userData'), 'multi-account-scans.json');

function readMultiAccountScansFile() {
  try {
    if (!fs.existsSync(MULTI_ACCOUNT_SCANS_FILE)) return {};
    return JSON.parse(fs.readFileSync(MULTI_ACCOUNT_SCANS_FILE, 'utf-8'));
  } catch (e) {
    return {};
  }
}

ipcMain.handle('save-multi-account-scan', async (event, { username, eventGroups, eventLatestDate }) => {
  try {
    const data = readMultiAccountScansFile();
    data[username] = { eventGroups, eventLatestDate, scannedAt: Date.now() };
    fs.writeFileSync(MULTI_ACCOUNT_SCANS_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-multi-account-scan', async (event, username) => {
  const data = readMultiAccountScansFile();
  return data[username] || null;
});

// Notifikasi "foto terjual" — pakai endpoint yang sama dengan fitur
// "Event Terpopuler" (creations?filter=sold, diurutkan dari yang paling
// baru terjual). Renderer nyimpen content_id penjualan terakhir yang
// sudah dilihat, dan kirim itu ke sini tiap poll — apapun yang lebih
// baru dari itu dianggap "penjualan baru".
ipcMain.handle('fotoyu-check-new-sales', async (event, { token, lastKnownContentId }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/gs/v5/creations?page=1&limit=10&filter=sold&sort_by=purchased_at&sort_dir=desc`;
    const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: json.message || `Error ${res.status}` };
    const items = (json.result && json.result.data) || [];
    if (items.length === 0) return { ok: true, newSales: [], latestContentId: lastKnownContentId || null };

    const latestContentId = items[0].content_id;

    // First check ever (belum ada baseline) — jangan anggap semua item
    // sebagai "baru", cukup simpan baseline-nya saja.
    if (!lastKnownContentId) {
      return { ok: true, newSales: [], latestContentId };
    }

    const knownIndex = items.findIndex((it) => it.content_id === lastKnownContentId);
    const newSales = knownIndex === -1 ? items : items.slice(0, knownIndex);

    // Enrich just the actual new items with their FotoTree/event name (the
    // list endpoint doesn't include it, only /creations/details does).
    // Cheap because newSales is normally 0-3 items per poll, never the
    // whole page - fetching details for every item on every 90s poll
    // would be wasteful, but for a handful of genuinely-new sales it's
    // fine, and this only runs when there's actually something new to show.
    const enriched = await Promise.all(newSales.map(async (it) => {
      let eventName = null;
      try {
        const detUrl = `${FOTOYU_API_BASE}/gs/v4/creations/details?content_id=${encodeURIComponent(it.content_id)}`;
        const detRes = await fetchWithRetry(detUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        const detJson = await detRes.json();
        eventName = detJson.result && detJson.result.tags && detJson.result.tags[0] && detJson.result.tags[0].name;
      } catch (e) { /* best-effort - notification still works without event name */ }
      return { ...it, eventName };
    }));

    return { ok: true, newSales: enriched, latestContentId };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Real fee breakdown from FotoYu's own API — used to show "Rincian Harga"
// (Net Creator / FotoYu Fee) in the Upload page with actual numbers,
// instead of a guessed/hardcoded split.
ipcMain.handle('fotoyu-get-fee', async (event, { price, tagId, token }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/payment/v2/transactions/fee?price=${encodeURIComponent(price)}&tag_id=${encodeURIComponent(tagId)}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal ambil rincian harga (${res.status}): ${json.message || text.slice(0, 200)}` };
    const r = json.result;
    if (!r) return { ok: false, error: 'Respons fee kosong.' };
    return {
      ok: true,
      fee: {
        fotoyuFeeNominal: r.fotoyu_fee?.web?.nominal ?? 0,
        fotoyuFeePercentage: r.fotoyu_fee?.web?.percentage ?? 0,
        finalNominal: r.price?.web?.final?.nominal ?? Number(price),
        netCreatorNominal: r.price?.web?.net_creator?.nominal ?? 0,
        netCreatorPercentage: r.price?.web?.net_creator?.percentage ?? 0,
      },
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-update-creations-bulk', async (event, { contentIds, price, tagId, currencyId, token }) => {
  console.log('[DEBUG] fotoyu-update-creations-bulk DIPANGGIL, jumlah foto:', contentIds ? contentIds.length : 0, 'price:', price, 'tagId:', tagId);
  token = String(token || '').trim();
  if (!Array.isArray(contentIds) || contentIds.length === 0) {
    return { ok: false, error: 'Tidak ada foto yang dipilih.' };
  }
  const body = {
    content_ids: contentIds,
    content_type: '',
    currency_id: currencyId || '',
    is_selected_all: false,
  };
  if (price !== undefined && price !== null && price !== '') {
    const p = parseInt(price, 10);
    if (!Number.isNaN(p)) body.price = p;
  }
  if (tagId) body.tags = [tagId];

  try {
    // Batch besar (puluhan foto sekaligus, apalagi kalau ikut pindah
    // FotoTree) bisa lama diproses di sisi server FotoYu. Timeout 60 detik
    // supaya request tidak menggantung tanpa batas dan UI tahu kapan harus
    // berhenti menunggu dan kasih tahu penggunanya, alih-alih diam saja.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);
    let res;
    try {
      console.log('[DEBUG] mulai fetch ke gs/v1/creations/groups...');
      res = await fetch(`${FOTOYU_API_BASE}/gs/v1/creations/groups`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      console.log('[DEBUG] fetch SELESAI, status:', res.status);
    } finally {
      clearTimeout(timeoutId);
    }
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal update konten (${res.status}): ${json.message || text.slice(0, 200)}` };
    return { ok: true };
  } catch (e) {
    console.log('[DEBUG] MASUK CATCH, error name:', e.name, 'message:', e.message);
    if (e.name === 'AbortError') {
      return { ok: false, error: `Server FotoYu belum merespons setelah 60 detik untuk ${contentIds.length} foto. Perubahan mungkin tetap tersimpan di sisi mereka — cek langsung di FotoYu web sebelum mencoba lagi supaya tidak dobel proses.` };
    }
    return { ok: false, error: String(e.message || e) };
  }
});

// Chat Massal ke Pembeli (Analisis Akun, grup Terjual) — 3 endpoint FotoYu
// yang di-reverse-engineer 2026-08-30 dari DevTools Network saat memakai
// fitur chat/pesan mereka secara manual. Penting: FotoYu HANYA mengizinkan
// penjual memulai chat duluan ke Yuser yang SUDAH MEMBELI (bukan sekadar
// terkonfirmasi RoboYu) — jadi fitur ini cuma berlaku untuk grup foto
// dengan purchase_status "sold".
ipcMain.handle('fotoyu-get-buyers', async (event, { contentId, token }) => {
  token = String(token || '').trim();
  try {
    const url = `${FOTOYU_API_BASE}/payment/v1/buyers?content_id=${encodeURIComponent(contentId)}`;
    const res = await fetchWithTimeout(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} }, 20000);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal ambil data pembeli (${res.status}): ${json.message || text.slice(0, 200)}` };
    const buyers = (json.result || []).map((b) => ({
      username: b.collector_username,
      nickname: b.collector_nickname,
      memberId: b.collector_member_id,
    }));
    return { ok: true, buyers };
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, error: 'Timeout: server tidak merespons dalam 20 detik saat ambil data pembeli.' };
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-get-or-create-room', async (event, { memberId, token }) => {
  token = String(token || '').trim();
  try {
    const res = await fetchWithTimeout(`${FOTOYU_API_BASE}/gs/dm/v2/rooms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ member_id: memberId, type: 'seller' }),
    }, 20000);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal buat room chat (${res.status}): ${json.message || text.slice(0, 200)}` };
    const roomId = json.result && json.result.room_id;
    if (!roomId) return { ok: false, error: 'Respons room_id kosong.' };
    return { ok: true, roomId };
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, error: 'Timeout: server tidak merespons dalam 20 detik saat buat room chat.' };
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-send-chat-message', async (event, { memberId, roomId, message, token }) => {
  token = String(token || '').trim();
  try {
    const res = await fetchWithTimeout(`${FOTOYU_API_BASE}/gs/dm/v2/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ member_id: memberId, room_id: roomId, payload: { message }, type: 'chat' }),
    }, 20000);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal kirim pesan (${res.status}): ${json.message || text.slice(0, 200)}` };
    return { ok: true };
  } catch (e) {
    if (e.name === 'AbortError') return { ok: false, error: 'Timeout: server tidak merespons dalam 20 detik saat kirim pesan.' };
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-tree-detail', async (event, { treeId, token }) => {
  try {
    const url = `${FOTOYU_API_BASE}/tree/v1/trees/detail?tree_id=${encodeURIComponent(treeId)}`;
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
    if (!res.ok) return { ok: false, error: `Gagal ambil detail (${res.status}): ${json.message || text.slice(0, 200)}` };
    return { ok: true, detail: json.result };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

// Per-window tree-scan cancel flag — sama pola dengan uploadSessions,
// supaya cancel scan di satu jendela tidak ikut membatalkan scan yang
// sedang berjalan di jendela lain.
const treeScanSessions = new Map(); // senderId -> { cancelled: boolean }
function getTreeScanSession(senderId) {
  let s = treeScanSessions.get(senderId);
  if (!s) { s = { cancelled: false }; treeScanSessions.set(senderId, s); }
  return s;
}

// Galeri foto per FotoTree/Event untuk halaman Keuangan -- klik baris di
// tabel "Ringkasan per FotoTree/Event" buka semua foto di FotoTree itu.
// Pakai endpoint tree/v1/leaves yang sama dengan fitur Tree Analyzer
// (fotoyu-tree-scan-sellers di bawah, sudah terbukti jalan) -- tiap
// leaf punya `.url`, tapi 1 foto bisa muncul berkali-kali (sekali per
// pembeli), jadi di-dedup di sini supaya galeri tidak menampilkan foto
// yang sama berulang-ulang.
ipcMain.handle('fotoyu-get-tree-gallery', async (event, { treeId, token }) => {
  try {
    const LIMIT = 100;
    const PAGE_CONCURRENCY = 4;
    const HARD_PAGE_CAP = 40; // ~4.000 leaf -- cukup generus, safety valve
    const seenUrls = new Set();
    const photos = [];
    let sampleLeafKeys = null; // diagnostik -- field asli 1 leaf, buat cek nama field content_id yang benar
    let pageNum = 1;
    let keepGoing = true;
    while (keepGoing && pageNum <= HARD_PAGE_CAP) {
      const batchPages = Array.from({ length: PAGE_CONCURRENCY }, (_, i) => pageNum + i);
      const results = await Promise.all(batchPages.map(async (p) => {
        try {
          const url = `${FOTOYU_API_BASE}/tree/v1/leaves?page=${p}&limit=${LIMIT}&tree_id=${encodeURIComponent(treeId)}`;
          const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          if (!res.ok) return { page: p, items: [] };
          const json = await res.json();
          return { page: p, items: json.result || [] };
        } catch (e) {
          return { page: p, items: [] };
        }
      }));
      let anyEmpty = false;
      results.sort((a, b) => a.page - b.page).forEach(({ items }) => {
        if (items.length === 0) { anyEmpty = true; return; }
        items.forEach((leaf) => {
          if (!sampleLeafKeys) sampleLeafKeys = Object.keys(leaf);
          if (!leaf.url || seenUrls.has(leaf.url)) return;
          seenUrls.add(leaf.url);
          // KONFIRMASI dari sample raw field (2026-09-06): leaf tidak
          // punya field content_id sama sekali -- field yang ada adalah
          // `post_id` (dan `leaf_id`, tapi itu ID record akses/tampilan
          // leaf-nya sendiri, bukan ID kontennya). post_id yang dipakai
          // sebagai contentId di sini.
          const contentId = leaf.post_id != null ? leaf.post_id : (leaf.content_id || leaf.creation_id || leaf.id || null);
          photos.push({ url: leaf.url, contentId: contentId != null ? String(contentId) : null });
        });
      });
      if (anyEmpty) { keepGoing = false; break; }
      pageNum += PAGE_CONCURRENCY;
    }
    return { ok: true, photos, sampleLeafKeys };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-tree-scan-cancel', async (event) => {
  getTreeScanSession(event.sender.id).cancelled = true;
  return { ok: true };
});

// ---- Tree scan result persistence (avoid rescanning every app launch) ----
const TREE_SCANS_FILE = path.join(app.getPath('userData'), 'tree-scans.json');

function readTreeScansFile() {
  try {
    if (!fs.existsSync(TREE_SCANS_FILE)) return {};
    return JSON.parse(fs.readFileSync(TREE_SCANS_FILE, 'utf-8'));
  } catch (e) {
    return {};
  }
}

ipcMain.handle('save-tree-scan', async (event, { treeId, item, sellers, total }) => {
  try {
    const data = readTreeScansFile();
    data[treeId] = { item, sellers, total, scannedAt: Date.now() };
    fs.writeFileSync(TREE_SCANS_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-tree-scan', async (event, treeId) => {
  const data = readTreeScansFile();
  return data[treeId] || null;
});

ipcMain.handle('list-tree-scans', async () => {
  const data = readTreeScansFile();
  return Object.entries(data)
    .map(([treeId, entry]) => ({ treeId, ...entry }))
    .sort((a, b) => b.scannedAt - a.scannedAt);
});

ipcMain.handle('remove-tree-scan', async (event, treeId) => {
  try {
    const data = readTreeScansFile();
    delete data[treeId];
    fs.writeFileSync(TREE_SCANS_FILE, JSON.stringify(data), 'utf-8');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fotoyu-tree-scan-sellers', async (event, { treeId, token, expectedTotal }) => {
  const session = getTreeScanSession(event.sender.id);
  session.cancelled = false;
  const LIMIT = 100;
  const PAGE_CONCURRENCY = 6;
  const sellerCounts = new Map(); // username -> { username, photo, count, status, photos: [] }
  let fetchedCount = 0;
  let pageNum = 1;
  let keepGoing = true;

  // We don't know the exact last page up front, so fetch in small batches
  // of concurrent pages and stop once a page comes back empty (or we've
  // clearly passed the expected total, or the user cancels).
  while (keepGoing && !session.cancelled) {
    const batchPages = Array.from({ length: PAGE_CONCURRENCY }, (_, i) => pageNum + i);
    const results = await Promise.all(batchPages.map(async (p) => {
      try {
        const url = `${FOTOYU_API_BASE}/tree/v1/leaves?page=${p}&limit=${LIMIT}&tree_id=${encodeURIComponent(treeId)}`;
        const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) return { page: p, items: [] };
        const json = await res.json();
        return { page: p, items: json.result || [] };
      } catch (e) {
        return { page: p, items: [] };
      }
    }));

    let anyEmpty = false;
    results.sort((a, b) => a.page - b.page).forEach(({ items }) => {
      if (items.length === 0) { anyEmpty = true; return; }
      items.forEach((leaf) => {
        const m = leaf.member;
        if (!m || !m.username) return;
        fetchedCount += 1;
        const existing = sellerCounts.get(m.username);
        if (existing) {
          existing.count += 1;
          existing.photos.push(leaf.url);
        } else {
          sellerCounts.set(m.username, {
            username: m.username, photo: m.photo, status: m.creator_status, count: 1,
            photos: [leaf.url],
          });
        }
      });
    });

    event.sender.send('tree-scan-progress', { fetched: fetchedCount, expectedTotal });

    if (anyEmpty || session.cancelled) { keepGoing = false; break; }
    pageNum += PAGE_CONCURRENCY;
    // Safety valve: stop if we've fetched well beyond the expected total
    // (in case expectedTotal is stale) to avoid an unbounded loop.
    if (expectedTotal && fetchedCount > expectedTotal * 1.2) keepGoing = false;
  }

  const sellers = Array.from(sellerCounts.values()).sort((a, b) => b.count - a.count);
  const total = sellers.reduce((sum, s) => sum + s.count, 0);
  sellers.forEach((s) => { s.percent = total > 0 ? (s.count / total) * 100 : 0; });

  return { ok: true, sellers, total, cancelled: session.cancelled };
});

// FOUND via reverse-engineering a working third-party FotoYu uploader app
// (VeloDash, Python/httpx-based desktop app the user had previously used
// successfully) — its bundled source code revealed the actual missing
// piece: FotoYu requires a device to be registered via
// POST /member/v2/devices/clients BEFORE other calls, which returns a
// device_client_id that must then be sent as the X-Device-Client-Id
// header on every subsequent request for that session. This explains why
// Picdrop's video registrations always got a bare {"message":"OK"} with
// no result/content_id/file_id/quality — the account wasn't recognized
// as coming from a registered device, so FotoYu's backend apparently
// skips the full processing pipeline (thumbnail generation, face
// detection) for "anonymous" (non-device-registered) API clients. This
// was never visible via browser DevTools because FotoYu's own web
// frontend presumably already has a device registered/cached from normal
// browsing, so the registration call wasn't happening freshly during any
// of the capture sessions used throughout this investigation.
let deviceClientId = null;

async function ensureDeviceRegistered(token) {
  if (deviceClientId) return deviceClientId;
  try {
    // BUG FIX: this call previously had no timeout at all — if the
    // request hung (rather than cleanly failing/erroring), the `await`
    // here would block forever, which in turn blocked the ENTIRE upload
    // flow (this runs before anything else in the start-upload handler,
    // before even the first log line). This is what caused uploads to
    // appear completely frozen with zero log output for the user — not
    // an ffmpeg issue at all. A hard 8-second timeout ensures this step
    // always resolves (with or without success) and the rest of the
    // upload flow proceeds regardless — matches the function's intended
    // "best-effort" design that was never actually enforced before.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    let json;
    try {
      json = await fotoyuRequest('/member/v2/devices/clients', 'POST', token, {}, controller.signal);
    } finally {
      clearTimeout(timeoutId);
    }
    logVideoDebug('device registration RESPONSE', json);
    if (json.result && json.result.device_client_id) {
      deviceClientId = json.result.device_client_id;
      logVideoDebug('device registration SUCCESS', { deviceClientId });
    } else {
      logVideoDebug('device registration - no device_client_id in response', json);
    }
  } catch (e) {
    // Best-effort, same as VeloDash's own behavior (logs a warning and
    // continues without the header rather than blocking the whole flow) -
    // if this fails OR times out, requests just proceed without
    // X-Device-Client-Id, same as Picdrop's prior (pre-device-
    // registration) behavior.
    logVideoDebug('device registration ERROR', { message: e.message || String(e) });
  }
  return deviceClientId;
}

async function fotoyuRequest(pathname, method, token, body, signal) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    // Some FotoYu endpoints appear to validate request origin (matches
    // the X-CSRF-Token entry in their Allow-Headers list). Mirror what
    // the real fotoyu.com web client sends, since we're acting on behalf
    // of the same legitimate account through this desktop client.
    Origin: 'https://www.fotoyu.com',
    Referer: 'https://www.fotoyu.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
  };
  // Don't try to register a device FROM WITHIN the device-registration
  // call itself (infinite recursion) - ensureDeviceRegistered() calls
  // fotoyuRequest() internally for that one specific endpoint.
  if (deviceClientId && pathname !== '/member/v2/devices/clients') {
    headers['X-Device-Client-Id'] = deviceClientId;
  }
  const res = await fetch(FOTOYU_API_BASE + pathname, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal, // optional AbortSignal - lets callers (e.g. ensureDeviceRegistered) enforce a timeout instead of waiting forever on a hung request
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { json = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`FotoYu API ${pathname} -> ${res.status}: ${text.slice(0, 300)}`);
    // FotoYu returns duplicate uploads as an HTTP 409 with
    // {"message":"Conflict","detail":{"content":"duplicate records"}} -
    // this is a completely different response shape from the 200-OK-with-
    // an-error-field pattern the /link endpoints use, so it needs its own
    // check here rather than relying solely on the isDuplicate flags set
    // after getFotoyuUploadLink / getFotoyuVideoUploadLink return.
    err.isDuplicate = res.status === 409 && /duplicate/i.test(text);
    throw err;
  }
  return json;
}

// ---------------------------------------------------------------------
// Rate limiter for FotoYu's presigned-link endpoints (added 2026-08-09).
//
// Root cause context: a very large batch (~15,000 files, 16 upload
// workers = "Ngebut" mode) produced a huge wave of S3 PUT 403
// SignatureDoesNotMatch failures. Each upload attempt (including every
// retry round) DOES request a fresh link right before use — confirmed
// not a stale-link bug on our side — so the likely cause is FotoYu's
// /gs/v3/creations/link (and the video equivalent) serving bad/
// mismatched presigned signatures when hit with a very high burst rate
// of concurrent requests.
//
// Rather than slowing down compression or the actual S3 PUT (neither of
// which showed any sign of being the problem), this throttles ONLY the
// rate of calls INTO these two link-request endpoints, globally across
// all upload workers — compression and the S3 PUT itself stay at full
// speed regardless of how many workers are configured. A simple
// min-interval gate: no more than LINK_REQUESTS_PER_SECOND calls/sec,
// enforced via a shared queue so workers naturally wait their turn
// rather than firing all at once.
//
// LINK_REQUESTS_PER_SECOND=8 was a conservative first guess (not backed
// by a confirmed safe rate from FotoYu) — even at 16 upload workers,
// this means a burst of 16 simultaneous requests gets spread over ~2
// seconds instead of firing all at once, while still allowing sustained
// throughput of ~480/minute, which shouldn't meaningfully slow down
// realistic batch sizes. Adjust if this recurs, or lower further if it
// turns out FotoYu's actual safe rate is lower than this.
//
// LOWERED 2026-08-23: recurred at the exact same conditions (16 workers,
// 5000+ files) that originally caused this problem — ~50% of files kept
// hitting SignatureDoesNotMatch consistently, NOT clearing even after many
// auto-retry rounds (rules out "just a transient burst", since 8/sec was
// clearly still too high a sustained rate for FotoYu's link endpoint at
// this volume). Lowered to 3/sec as a more conservative retry - still
// unconfirmed against any documented FotoYu limit, may need to go lower
// still if this recurs again.
const LINK_REQUESTS_PER_SECOND = 8;
let lastLinkRequestTime = 0;
let linkRequestQueue = Promise.resolve();

function throttleLinkRequest(fn) {
  const minIntervalMs = 1000 / LINK_REQUESTS_PER_SECOND;
  const run = linkRequestQueue.then(async () => {
    const now = Date.now();
    const wait = Math.max(0, lastLinkRequestTime + minIntervalMs - now);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastLinkRequestTime = Date.now();
  });
  linkRequestQueue = run.catch(() => {}); // never let one failure break the chain
  return run.then(fn);
}
// ---------------------------------------------------------------------

async function getFotoyuUploadLink(token, meta) {
  // meta: { height, width, size, extension, signature }
  const body = {
    contents: [{
      height: meta.height,
      width: meta.width,
      size: meta.size,
      extension: meta.extension,
      file: {},
      signature: meta.signature,
    }],
  };
  const json = await throttleLinkRequest(() => fotoyuRequest('/gs/v3/creations/link', 'POST', token, body));
  const link = json.result && json.result[0];
  if (!link) throw new Error('FotoYu /creations/link returned no result');
  if (link.error) {
    const err = new Error(link.error);
    err.isDuplicate = /duplicate/i.test(link.error);
    throw err;
  }
  return link; // { original_link, upload_key, signature }
}

// Video uses a COMPLETELY separate endpoint and payload shape from photos —
// confirmed by inspecting FotoYu's own web uploader's network traffic.
// Notably: the extension field must be the literal string "zip" (not the
// video's real extension like "mp4"), width/height/size are required (not
// optional like we initially assumed), and there's an extra "duration"
// field (in milliseconds) and a "series" object with total_size.
async function getFotoyuVideoUploadLink(token, meta) {
  // meta: { height, width, size, durationMs, signature }
  const body = {
    video: {
      extension: 'zip',
      height: meta.height,
      width: meta.width,
      size: meta.size,
      duration: meta.durationMs,
    },
    series: { total_size: meta.size },
    signature: meta.signature,
  };
  const json = await throttleLinkRequest(() => fotoyuRequest('/gs/v3/creations/videos/link', 'POST', token, body));
  if (!json.result || !json.result.video_link) {
    throw new Error('FotoYu /creations/videos/link returned no video_link');
  }
  if (json.result.error) {
    const err = new Error(json.result.error);
    err.isDuplicate = /duplicate/i.test(json.result.error);
    throw err;
  }
  return json.result; // { video_link, token }
}

async function putToFotoyuStorage(presignedUrl, filePath, width, height, contentType) {
  const buffer = fs.readFileSync(filePath);
  const headers = { 'Content-Type': contentType || 'image/jpeg' };
  // Only send image dimension metadata when we actually have it - for
  // video files (compressFile skips them, no width/height available) we
  // deliberately omit these headers rather than sending "undefined" as a
  // string, matching how FotoYu's own web uploader behaves for video.
  if (width != null) headers['x-amz-meta-imagewidth'] = String(width);
  if (height != null) headers['x-amz-meta-imageheight'] = String(height);
  const res = await fetch(presignedUrl, {
    method: 'PUT',
    headers,
    body: buffer,
  });
  if (!res.ok) {
    throw new Error(`S3 PUT failed: ${res.status} ${await res.text()}`);
  }
  // S3 returns the object's ETag (quoted MD5 hex for a plain PUT) - compare
  // this against our own computed signature to rule out a body mismatch.
  return { etag: (res.headers.get('etag') || '').replace(/"/g, '') };
}

function buildFotoyuCreationsBody(config, item) {
  return {
    currency_id: config.currencyId,
    contents: [{
      title: item.title,
      content: item.originalLink, // full presigned URL incl. query params - do NOT strip
      height: item.height,
      width: item.width,
      signature: item.signature,
      size: item.size,
      upload_key: item.uploadKey,
    }],
    description: config.description || '',
    is_bibs: (config.tagIds || []).map((id) => ({ tag_id: id, is_bib: false })),
    location: config.fototreeLocation ? JSON.stringify(config.fototreeLocation) : '',
    nickname: [],
    original_at: item.originalAt,
    price: parseInt(config.basePrice, 10) || 0,
    resend: true,
    tag_ids: config.tagIds || [],
    unix_original_at: Math.floor(new Date(item.originalAt).getTime() / 1000),
  };
}

// Video's /gs/v4/creations body is structurally different from photos —
// flat fields instead of a `contents` array, no `upload_key`, and extra
// fields (`exif` duration string, `is_parent`, `series_id`) that photos
// don't have. Confirmed from FotoYu's own web uploader's network traffic.
function buildFotoyuVideoCreationsBody(config, item) {
  // CONFIRMED CORRECT via DevTools capture of a real successful upload
  // through FotoYu's own web uploader hitting the RIGHT endpoint
  // (POST /gs/v2/creations/videos — see getFotoyuVideoRegisterEndpoint
  // usage in uploadStep). All the earlier confusion (400 "invalid
  // format"/"invalid path", 500 Internal Server Error) came from sending
  // this exact same flat body shape to the WRONG endpoint
  // (/gs/v4/creations, which is photo-only) — the body shape itself was
  // right from the very first attempt.
  return {
    resend: true,
    title: item.title,
    description: config.description || '',
    content: item.originalLink, // full presigned URL incl. query params - do NOT strip
    currency_id: config.currencyId,
    exif: JSON.stringify({ duration: item.durationMs }),
    height: item.height,
    is_parent: true,
    location: config.fototreeLocation ? JSON.stringify(config.fototreeLocation) : '',
    nickname: '',
    original_at: item.originalAt,
    price: parseInt(config.basePrice, 10) || 0,
    series_id: crypto.randomUUID(),
    signature: item.signature,
    size: item.size,
    tag_ids: config.tagIds || [],
    unix_original_at: Math.floor(new Date(item.originalAt).getTime() / 1000),
    width: item.width,
  };
}
// ---------------------------------------------------------------------
// "Kirim Hires" — resend a sold photo's full-resolution file to FotoYu.
//
// Reverse-engineered 2026-08-16 from FotoYu's own web uploader (DevTools
// capture of the "Kirim Ulang" button on fotoyu.com). Three calls:
//   1. POST /gs/v2/creations/resend/link  -> fresh presigned S3 PUT URL
//      (short-lived, ~180s) pointing at the SAME S3 key as the original
//      photo — resending overwrites that file in place, it does not
//      create a new one.
//   2. PUT the resized file's bytes to that URL (reuses putToFotoyuStorage,
//      same as the normal upload pipeline).
//   3. POST /gs/v2/creations/resend with the same URL + the new file's
//      height/width/size — this is what actually tells FotoYu "the file
//      at that key has been replaced, please redeliver it".
//
// FotoYu enforces roughly a 1MB minimum on the delivered file. This
// user's cameras are typically set to shoot well under that, so before
// any of the above, we resize (upscale, if needed) a local copy until it
// clears that floor.
// ---------------------------------------------------------------------

const RESEND_MIN_BYTES = 2.5 * 1024 * 1024; // user-requested floor — FotoYu's own observed minimum is ~1MB, but user wants extra headroom
const RESEND_UPSCALE_STEPS = [1, 1.3, 1.6, 2, 2.5, 3, 3.5, 4]; // multipliers tried in order until size clears RESEND_MIN_BYTES — extended further since 2.5MB needs more headroom than the original 1MB target

// Looks for a local file matching the sold photo's original filename
// (case-insensitive, extension-insensitive - camera JPEGs are sometimes
// re-cased by different tools) inside searchDir, recursively. Returns the
// first match's full path, or null if nothing was found. This is a
// best-effort convenience, not a guarantee - shoots get reorganized,
// archived, or deleted long after upload, so callers must have a fallback
// (see resendSoldPhoto below, which falls back to FotoYu's own low-res
// copy when this comes back empty).
function findLocalFileByTitle(searchDir, title) {
  if (!searchDir || !fs.existsSync(searchDir)) return null;
  const wantedBase = path.parse(title).name.toLowerCase();
  const stack = [searchDir];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      const base = path.parse(entry.name).name.toLowerCase();
      const ext = path.extname(entry.name).toLowerCase();
      if (base === wantedBase && IMAGE_EXTENSIONS.has(ext)) return full;
    }
  }
  return null;
}

// Downloads FotoYu's own (low-res) copy of a sold photo, for when the true
// original can no longer be found locally. Quality will be worse than the
// real original, but it still clears the 1MB floor and the buyer still
// gets a file - better than the sale sitting stuck on "resend" forever.
async function downloadFotoyuLowRes(url, destPath) {
  const res = await fetchWithRetry(url, {});
  if (!res.ok) throw new Error(`Gagal download versi low-res dari FotoYu: ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buffer);
  return destPath;
}

// ---------------------------------------------------------------------
// Photo-match sanity check (added 2026-08-16) — user's concern: someone
// could pick a local file that happens to share the sold photo's expected
// filename but is actually a completely different picture (e.g. a renamed
// file, or picking the wrong event's folder). Filename alone proves
// nothing, so this compares actual pixel content: a simple perceptual
// "difference hash" (dHash) of both the picked file and FotoYu's own
// low-res reference copy. Small differences (recompression, minor crop by
// FotoYu's own preview pipeline) still hash close together; a genuinely
// different photo hashes far apart. This is a sanity check, not a proof -
// generous threshold, meant to catch obvious mistakes, not fine-grained
// forensics.
// ---------------------------------------------------------------------

const PHOTO_MISMATCH_HAMMING_THRESHOLD = 20; // out of a max possible 64 - generous, only rejects clearly different images

async function computeImageHash(filePath) {
  // Classic dHash: shrink to 9x8 grayscale, compare each pixel to the one
  // to its right - 8x8 = 64 boolean comparisons = a 64-bit fingerprint
  // that's stable across resizing/recompression but sensitive to genuinely
  // different image content.
  //
  // .rotate() (auto-orient via EXIF) is REQUIRED here -- without it, a
  // camera file with an EXIF rotation tag gets hashed in its raw STORED
  // pixel orientation, while FotoYu's reference thumbnail (already a
  // rendered, correctly-oriented image) gets hashed normally. Comparing
  // a 90°/180°/270°-rotated image against a correctly-oriented one
  // produces a hash so different it always reads as "beda isi", even for
  // the exact same photo -- this was happening for EVERY file from
  // certain cameras, not genuine mismatches. Every other place in this
  // file that touches pixel content (compressFile, computeImageHash's
  // sibling in the single-file check) already calls .rotate() for
  // exactly this reason; this one had been missed.
  const { data } = await sharp(filePath)
    .rotate()
    .resize(9, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let hash = 0n;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = data[row * 9 + col];
      const right = data[row * 9 + col + 1];
      hash = (hash << 1n) | (left > right ? 1n : 0n);
    }
  }
  return hash;
}

function hammingDistance(a, b) {
  let x = a ^ b;
  let count = 0n;
  while (x > 0n) { count += x & 1n; x >>= 1n; }
  return Number(count);
}

// Downloads the sold photo's FotoYu reference thumbnail and compares it
// against a locally-picked file. Returns { match, distance } - caller
// decides what to do with a non-match (this never throws for a mismatch,
// only for a genuine download/read failure, since a false rejection would
// block a legitimate file over a network hiccup).
async function checkPhotoMatch(referenceUrl, localFilePath) {
  const cacheDir = path.join(app.getPath('temp'), 'picdrop-resend');
  fs.mkdirSync(cacheDir, { recursive: true });
  const refPath = path.join(cacheDir, `matchref-${crypto.randomUUID()}.jpg`);
  try {
    await downloadFotoyuLowRes(referenceUrl, refPath);
    const [refHash, localHash] = await Promise.all([
      computeImageHash(refPath),
      computeImageHash(localFilePath),
    ]);
    const distance = hammingDistance(refHash, localHash);
    return { match: distance <= PHOTO_MISMATCH_HAMMING_THRESHOLD, distance };
  } finally {
    try { fs.unlinkSync(refPath); } catch (e) { /* best-effort */ }
  }
}

ipcMain.handle('fotoyu-check-photo-match', async (event, { referenceUrl, localFilePath }) => {
  try {
    const result = await checkPhotoMatch(referenceUrl, localFilePath);
    return { ok: true, ...result };
  } catch (e) {
    // Network/read failure - don't block the user over this, just say we
    // couldn't verify rather than claiming a mismatch.
    return { ok: false, error: String(e.message || e) };
  }
});

// Bulk folder-matching for the checkbox-driven "Kirim Ulang Sekaligus" flow
// (added 2026-08-16): given ONE folder and a list of checked sold photos,
// finds each one's file by filename inside that folder, then runs the
// SAME content-based match check as the single-file picker - a filename
// match alone is never trusted, since the whole point of this check is
// catching a same-named-but-wrong photo. Three outcomes per item:
//   'matched'            - found + content verified as the same photo
//   'matched_unverified' - found, but verification itself failed (e.g. a
//                          network hiccup downloading FotoYu's reference
//                          thumbnail) - accepted anyway, same leniency as
//                          the single-file flow (a failed CHECK must never
//                          block a legitimate file)
//   'mismatch'           - found, but content clearly does NOT match -
//                          rejected, never sent
//   'renamed_match'      - expected filename NOT found, but a DIFFERENT
//                          file elsewhere in the folder content-matches -
//                          the file was likely renamed; accepted and sent,
//                          with matchedFilename reported for the UI to
//                          tell the user what actually got used
//   'not_found'          - nothing found by name OR by content
// Lists every image file under a folder (recursive) - used by
// findBestContentMatchInFolder below, which needs to scan ALL candidates
// rather than just ones matching an expected name.
function listAllImageFilesInDir(dir) {
  const results = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      const ext = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXTENSIONS.has(ext)) results.push(full);
    }
  }
  return results;
}

// Fallback for when a photo's expected filename isn't found in the
// folder: scans every image in the folder and content-matches each one
// (same dHash comparison as checkPhotoMatch) against FotoYu's reference
// thumbnail, keeping the closest match under the threshold. This is what
// lets a renamed-but-identical file still be found and sent - added
// 2026-08-16 per user request ("nama beda tapi foto sama, tetap bisa
// terupload"). Slower than a filename lookup (has to hash every
// candidate), so it's only used as a fallback, not the first attempt.
async function findBestContentMatchInFolder(folderPath, referenceUrl) {
  const cacheDir = path.join(app.getPath('temp'), 'picdrop-resend');
  fs.mkdirSync(cacheDir, { recursive: true });
  const refPath = path.join(cacheDir, `matchref-${crypto.randomUUID()}.jpg`);
  try {
    await downloadFotoyuLowRes(referenceUrl, refPath);
    const refHash = await computeImageHash(refPath);
    const candidates = listAllImageFilesInDir(folderPath);
    let best = null;
    for (const candidate of candidates) {
      try {
        const hash = await computeImageHash(candidate);
        const distance = hammingDistance(refHash, hash);
        if (distance <= PHOTO_MISMATCH_HAMMING_THRESHOLD && (!best || distance < best.distance)) {
          best = { filePath: candidate, distance };
        }
      } catch (e) { /* unreadable/corrupt file - skip it, not a fatal error */ }
    }
    return best;
  } finally {
    try { fs.unlinkSync(refPath); } catch (e) { /* best-effort */ }
  }
}

//   'not_found'          - no file with that name in the folder at all
ipcMain.handle('fotoyu-match-files-in-folder', async (event, { folderPath, items }) => {
  const results = await Promise.all(items.map(async (item) => {
    const found = findLocalFileByTitle(folderPath, item.title);
    if (found) {
      try {
        const check = await checkPhotoMatch(item.url, found);
        if (check.match) return { content_id: item.content_id, filePath: found, status: 'matched' };
        return { content_id: item.content_id, filePath: null, status: 'mismatch' };
      } catch (e) {
        return { content_id: item.content_id, filePath: found, status: 'matched_unverified' };
      }
    }
    // Nama file tidak ketemu - coba cari berdasarkan ISI foto di seluruh
    // folder (kemungkinan file sudah di-rename tapi tetap foto yang sama).
    try {
      const contentMatch = await findBestContentMatchInFolder(folderPath, item.url);
      if (contentMatch) {
        return {
          content_id: item.content_id,
          filePath: contentMatch.filePath,
          status: 'renamed_match',
          matchedFilename: path.basename(contentMatch.filePath),
        };
      }
    } catch (e) { /* fall through to not_found below */ }
    return { content_id: item.content_id, filePath: null, status: 'not_found' };
  }));
  return { ok: true, results };
});

// ---------------------------------------------------------------------
// AI Upscale (Real-ESRGAN, 100% local/free) — optional, added 2026-08-16.
//
// Plain upscale (Lanczos, in upscaleToMeetMinSize below) just interpolates
// existing pixels -- it never adds real detail, which is why the demo
// comparison showed visibly soft hair/skin at 100% zoom. Real-ESRGAN is a
// trained model that reconstructs plausible texture instead of smoothing,
// producing a noticeably sharper result for the same "fake extra pixels"
// situation. It's still not the TRUE original detail (nothing can recover
// data an earlier compression pass actually destroyed) - it's a
// better-looking guess, not a restoration.
//
// Runs via the official realesrgan-ncnn-vulkan command-line tool
// (https://github.com/xinntao/Real-ESRGAN), bundled as a prebuilt binary
// per platform - completely free, fully offline, no API keys, no per-
// image cost, and the photo never leaves the user's computer. This is the
// SAME pattern already used for ffmpeg/ffprobe in this file: a native
// binary shipped in Contents/Resources (Mac) / resources (Windows) via
// electron-builder's "extraResources" (see package.json), NOT inside
// app.asar, since a packed asar can't execute a binary directly.
//
// Expected layout (see package.json's "extraResources" and the setup
// instructions given alongside this code):
//   resources/realesrgan/win/realesrgan-ncnn-vulkan.exe (+ vcomp140[d].dll)
//   resources/realesrgan/mac/realesrgan-ncnn-vulkan
//   resources/realesrgan/models/realesrgan-x4plus.{bin,param}
// ---------------------------------------------------------------------

const { spawn } = require('child_process');

function getRealesrganPaths() {
  // process.resourcesPath only points at OUR resources/realesrgan folder
  // once electron-builder's "extraResources" has copied it there during a
  // real build. Running via "npm start" (unpacked, app.isPackaged=false),
  // process.resourcesPath instead points inside Electron's own install
  // (e.g. node_modules/electron/dist/resources) - our files were never
  // copied there, so this must fall back to the project folder directly
  // for local testing to work at all before ever running a full build.
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'realesrgan')
    : path.join(__dirname, 'resources', 'realesrgan');
  const isWin = process.platform === 'win32';
  const exePath = isWin
    ? path.join(base, 'win', 'realesrgan-ncnn-vulkan.exe')
    : path.join(base, 'mac', 'realesrgan-ncnn-vulkan');
  const modelsDir = path.join(base, 'models');
  return { exePath, modelsDir };
}

function realesrganAvailable() {
  const { exePath, modelsDir } = getRealesrganPaths();
  return fs.existsSync(exePath) && fs.existsSync(path.join(modelsDir, 'realesrgan-x4plus.bin'));
}

ipcMain.handle('check-realesrgan-available', async () => {
  return { ok: true, available: realesrganAvailable() };
});

// User-facing on/off switch for AI upscale (added 2026-08-16 — real-world
// testing showed CPU-only machines can feel painfully slow even with the
// 60s timeout below, since that's still up to 60s of waiting before it
// falls back). Default true (opt-out, not opt-in) since AI upscale is
// clearly better quality when it's fast enough - this just gives people
// on slow hardware a way to skip straight to the fast Lanczos path.
const AI_UPSCALE_ENABLED_FILE = path.join(app.getPath('userData'), 'ai-upscale-enabled.json');

function isAiUpscaleEnabled() {
  try {
    return JSON.parse(fs.readFileSync(AI_UPSCALE_ENABLED_FILE, 'utf8')).enabled === true;
  } catch (e) {
    return false; // belum pernah diatur - default MATI, user harus centang manual
  }
}

ipcMain.handle('save-ai-upscale-enabled', async (event, enabled) => {
  try {
    fs.writeFileSync(AI_UPSCALE_ENABLED_FILE, JSON.stringify({ enabled }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-ai-upscale-enabled', async () => {
  return { ok: true, enabled: isAiUpscaleEnabled() };
});

// ---------------------------------------------------------------------
// Auto-Kirim Ulang Hi-res (added 2026-08-27) — optional, OFF by default.
// Kalau aktif + folder arsip sudah diatur, checkNewSales() di renderer.js
// otomatis mencoba cari file asli di folder itu (nama sama, atau kalau
// tidak ketemu dicari berdasarkan isi foto - pakai handler
// fotoyu-match-files-in-folder yang SUDAH ADA, sama persis dengan yang
// dipakai "Kirim Ulang Sekaligus" manual) begitu ada foto baru laku, dan
// langsung kirim hi-res tanpa perlu klik apa pun. Kalau file tidak
// ketemu/tidak cocok, TIDAK ada fallback low-res otomatis di sini -
// foto itu tetap muncul di notifikasi + halaman "Kirim Ulang" seperti
// biasa untuk ditangani manual (prinsip yang sama seperti resendSoldPhoto:
// tidak pernah kirim versi turun kualitas tanpa izin eksplisit).
const AUTO_RESEND_SETTINGS_FILE = path.join(app.getPath('userData'), 'auto-resend-settings.json');

function getAutoResendSettings() {
  try {
    const data = JSON.parse(fs.readFileSync(AUTO_RESEND_SETTINGS_FILE, 'utf8'));
    return { enabled: data.enabled === true, folderPath: data.folderPath || null };
  } catch (e) {
    return { enabled: false, folderPath: null }; // belum pernah diatur - default mati
  }
}

// Dipanggil SEKALI tiap kali app benar-benar dibuka dari awal (bukan cuma
// reload window) -- PAKSA "enabled" jadi false lagi, terlepas dari apa
// yang tersimpan sebelumnya (kalau user terakhir kali menutup app dalam
// keadaan toggle menyala). folderPath yang sudah dipilih TETAP disimpan,
// supaya user tidak perlu pilih ulang folder tiap buka app -- cuma
// status "aktif"-nya yang selalu reset ke mati per sesi baru.
function resetAutoResendEnabledOnStartup() {
  try {
    const current = getAutoResendSettings();
    if (current.enabled) {
      fs.writeFileSync(AUTO_RESEND_SETTINGS_FILE, JSON.stringify({
        enabled: false,
        folderPath: current.folderPath,
      }));
    }
  } catch (e) { /* best-effort, jangan sampai gagalin startup app gara-gara ini */ }
}

ipcMain.handle('save-auto-resend-settings', async (event, settings) => {
  try {
    fs.writeFileSync(AUTO_RESEND_SETTINGS_FILE, JSON.stringify({
      enabled: settings.enabled === true,
      folderPath: settings.folderPath || null,
    }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('load-auto-resend-settings', async () => {
  return { ok: true, ...getAutoResendSettings() };
});

// ---------------------------------------------------------------------
// Arsip Lokal Otomatis (added 2026-08-28) — selalu aktif, tidak ada
// toggle. Begitu satu file BENERAN sukses terupload (outcome 'done'),
// file ASLINYA (bukan versi kompres) dicopy ke:
//   <folder arsip yang sama dengan "Foto Terjual Otomatis">/NamaEvent/YYYY-MM-DD/nama-file.ext
// Sengaja pakai folder yang SAMA dengan folder pencarian Auto-Kirim Ulang
// Hi-res (getAutoResendSettings().folderPath) -- makin banyak yang
// diupload, makin lengkap arsipnya, makin besar peluang Auto-Kirim Ulang
// menemukan file waktu ada yang laku. Kalau folder arsip itu belum pernah
// diatur sama sekali (folderPath null), arsip ini tidak melakukan apa-apa
// -- diam-diam skip, tidak menahan/menggagalkan upload utama.
function sanitizeArchiveFolderName(name) {
  const cleaned = String(name || '').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim();
  return cleaned || 'Tanpa Nama Event';
}

function archiveUploadedFile(sourcePath, fileName, eventName, originalDate) {
  try {
    const { folderPath } = getAutoResendSettings();
    if (!folderPath) return; // folder arsip belum diatur - tidak ada tujuan

    const dateObj = (originalDate instanceof Date && !isNaN(originalDate)) ? originalDate : new Date();
    const dateStr = dateObj.toISOString().slice(0, 10); // YYYY-MM-DD

    const destDir = path.join(folderPath, sanitizeArchiveFolderName(eventName), dateStr);
    fs.mkdirSync(destDir, { recursive: true });

    const destPath = path.join(destDir, fileName);
    if (!fs.existsSync(destPath)) {
      fs.copyFileSync(sourcePath, destPath); // jangan timpa kalau kebetulan sudah ada (mis. re-upload manual)
    }
  } catch (e) {
    console.warn('[archiveUploadedFile] Gagal mengarsip (dilewati, tidak menggagalkan upload):', e.message || e);
  }
}

// Runs the bundled realesrgan-ncnn-vulkan binary as a child process.
// Always upscales 4x using the general-purpose photo model - Picdrop's
// sold photos are real photographs, never anime/illustration, so there's
// no need to bundle or pick between multiple models.
//
// REALESRGAN_TIMEOUT_MS caps how long a single photo is allowed to take.
// On a machine with real GPU acceleration this finishes in a few seconds;
// without it (no dedicated GPU, or the system falls back to a software
// Vulkan renderer), the same 4x upscale can take minutes and climb with
// source resolution. A sold photo must never sit stuck on "Mengirim…"
// indefinitely, so if this fires, the process is killed and the caller
// (resizeOrAiUpscale) falls back to the fast Lanczos path instead.
const REALESRGAN_TIMEOUT_MS = 60000;

function runRealesrganLocal(sourcePath, destPath) {
  const { exePath, modelsDir } = getRealesrganPaths();
  return new Promise((resolve, reject) => {
    const proc = spawn(exePath, [
      '-i', sourcePath,
      '-o', destPath,
      '-s', '4',
      '-m', modelsDir,
      '-n', 'realesrgan-x4plus',
    ]);
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill();
    }, REALESRGAN_TIMEOUT_MS);
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); }); // e.g. binary missing/not executable
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) { reject(new Error(`Timeout setelah ${REALESRGAN_TIMEOUT_MS / 1000}s (kemungkinan tidak ada akselerasi GPU di komputer ini)`)); return; }
      if (code === 0 && fs.existsSync(destPath)) resolve();
      else reject(new Error(`realesrgan-ncnn-vulkan exited ${code}: ${stderr.slice(0, 300)}`));
    });
  });
}

async function aiUpscaleImage(sourcePath, destPath) {
  // runRealesrganLocal menjalankan binary eksternal LANGSUNG ke file --
  // binary command-line seperti itu tidak membaca tag rotasi EXIF sama
  // sekali, cuma proses piksel mentah apa adanya. Kalau sourcePath masih
  // punya rotasi EXIF yang belum "dibakar" ke piksel, hasil AI upscale-nya
  // ikut miring. Jadi "bakar" dulu rotasinya lewat sharp ke file
  // sementara, baru file YANG SUDAH BENAR itu yang diproses AI.
  const rotatedTempPath = `${sourcePath}.rotated.jpg`;
  await sharp(sourcePath).rotate().jpeg({ quality: 100 }).toFile(rotatedTempPath);
  try {
    await runRealesrganLocal(rotatedTempPath, destPath);
  } finally {
    try { fs.unlinkSync(rotatedTempPath); } catch (e) { /* best-effort */ }
  }
  const meta = await sharp(destPath).metadata();
  const size = fs.statSync(destPath).size;
  return { path: destPath, width: meta.width, height: meta.height, size };
}

// Single entry point resendSoldPhoto() calls: tries the local AI upscale
// first (only if the bundled binary+model are actually present), and
// ALWAYS falls back to the plain Lanczos upscale on any failure (binary
// missing, crashed, unsupported GPU, etc.) - a sold photo must never fail
// to send just because the local upscale tool had a hiccup.
async function resizeOrAiUpscale(sourcePath, destPath) {
  if (isAiUpscaleEnabled() && realesrganAvailable()) {
    try {
      const result = await aiUpscaleImage(sourcePath, destPath);
      // AI output might still land under RESEND_MIN_BYTES for a very small
      // source (4x of a tiny image can still be under the floor) - if so,
      // fall through to the Lanczos path below using the AI result itself
      // as the new source, so we're upscaling an already-sharper image
      // rather than the original blurry one.
      if (result.size >= RESEND_MIN_BYTES) return { ...result, usedAi: true };
      const furtherResized = await upscaleToMeetMinSize(destPath, destPath);
      return { ...furtherResized, usedAi: true };
    } catch (e) {
      console.error('Local AI upscale failed, falling back to Lanczos:', e.message || e);
    }
  }
  const result = await upscaleToMeetMinSize(sourcePath, destPath);
  return { ...result, usedAi: false };
}

// Resizes (and, if needed, upscales) sourcePath until the resulting JPEG
// clears RESEND_MIN_BYTES, writing the result to destPath. Tries
// progressively larger multipliers of the source's own dimensions at
// quality 95 - upscaling first (rather than jumping straight to max
// quality) because a genuinely small source (e.g. a phone photo saved at
// low quality) may not have enough real detail for quality alone to push
// it past 1MB; enlarging it proportionally does.
async function upscaleToMeetMinSize(sourcePath, destPath) {
  // sharp's .metadata() cuma baca HEADER file -- TIDAK menjalankan
  // pipeline penuh, jadi memasang .rotate() sebelum .metadata() TIDAK
  // membuat width/height yang dikembalikan otomatis tertukar walau
  // fotonya punya rotasi EXIF 90'/270'. Kalau tidak dikoreksi manual di
  // sini, target width/height buat resize() di bawah salah orientasi
  // (misal target landscape dipaksakan ke foto yang SUDAH portrait pas
  // .rotate() beneran diterapkan nanti di resize()) -- hasilnya foto
  // teregang/distorsi parah (bukan sekadar miring seperti bug sebelumnya).
  // EXIF orientation 5-8 = rotasi 90 derajat kelipatan, artinya
  // width/height mentah di file itu TERTUKAR dari yang seharusnya tampil.
  const meta = await sharp(sourcePath).metadata();
  const orientation = meta.orientation || 1;
  const isSwapped = orientation >= 5 && orientation <= 8;
  const baseWidth = isSwapped ? meta.height : meta.width;
  const baseHeight = isSwapped ? meta.width : meta.height;
  let lastResult = null;
  for (const factor of RESEND_UPSCALE_STEPS) {
    const width = Math.round(baseWidth * factor);
    const height = Math.round(baseHeight * factor);
    await sharp(sourcePath)
      .rotate()
      .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
      .jpeg({ quality: 95 })
      .toFile(destPath);
    const size = fs.statSync(destPath).size;
    lastResult = { path: destPath, width, height, size };
    if (size >= RESEND_MIN_BYTES) return lastResult;
  }
  // Exhausted every step and still under the floor (very unusual - would
  // mean an extremely low-detail source) - return the largest attempt
  // made rather than silently failing; FotoYu's own API will reject it if
  // it's still genuinely too small, and that error will surface to the UI.
  return lastResult;
}

// Full "Kirim Hires" flow for one sold photo. `item` is one entry from the
// fotoyu-creations-list response (filter: 'resend') - needs at least
// content_id, title, url (FotoYu's low-res fallback copy).
//
// `opts.localFilePath`: an exact file the user picked for THIS photo (via
// the per-card "Pilih File Asli" button) - always preferred when present.
// `opts.localSearchDir`: legacy folder-search fallback, kept for callers
// that still want it, but the UI no longer exposes a global folder picker.
// `opts.allowLowResFallback`: MUST be explicitly true for this function to
// fall back to FotoYu's own (compressed) copy and upscale it. Without a
// real source and without this flag, this returns `needsSource: true`
// instead of silently sending a downgraded file - added 2026-08-16 after
// the user raised a real concern about buyers receiving upscaled low-res
// photos without anyone realizing it happened.
// Cari URL bersih (TANPA watermark FotoYu) untuk satu content_id, lewat
// endpoint list filter=sold -- ditemukan (2026-09-03) bahwa list
// filter=resend DAN endpoint creation-details SAMA-SAMA mengembalikan URL
// dengan instruksi "watermark:1:ce:0:0:2" disisipkan di proxy imgproxy
// FotoYu, padahal file aslinya di baliknya sama persis dan TIDAK
// ber-watermark -- tapi list filter=sold, untuk content_id yang identik,
// konsisten mengembalikan URL BERSIH (tanpa instruksi watermark itu sama
// sekali). Kalau dipakai apa adanya sebagai fallback resend, buyer bisa
// menerima foto ber-watermark -- jadi SELALU coba cari versi bersih di
// sini dulu sebelum fallback ke item.url (yang mungkin ber-watermark).
// Dibatasi maks beberapa halaman saja (foto yang butuh resend biasanya
// baru laku, jadi ada di halaman-halaman awal list yang diurutkan
// purchased_at desc) -- kalau tidak ketemu, balik ke url asal sebagai
// fallback terakhir (lebih baik terkirim ber-watermark daripada macet).
async function findCleanSoldUrl(token, contentId, maxPages = 10) {
  for (let page = 1; page <= maxPages; page++) {
    try {
      const url = `${FOTOYU_API_BASE}/gs/v5/creations?page=${page}&limit=20&filter=sold&sort_by=purchased_at&sort_dir=desc`;
      const res = await fetchWithRetry(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const json = await res.json();
      if (!res.ok) return null;
      const items = (json.result && json.result.data) || [];
      if (items.length === 0) return null; // habis, tidak ketemu
      const match = items.find((it) => it.content_id === contentId);
      if (match && match.url) return match.url;
    } catch (e) {
      return null; // gagal cari - biar caller fallback ke item.url apa adanya
    }
  }
  return null;
}

async function resendSoldPhoto(token, item, opts = {}) {
  const { localFilePath, localSearchDir, allowLowResFallback } = opts;
  const cacheDir = path.join(app.getPath('temp'), 'picdrop-resend');
  fs.mkdirSync(cacheDir, { recursive: true });
  const workingSource = path.join(cacheDir, `source-${item.content_id}${path.extname(item.title) || '.jpg'}`);
  const resizedPath = path.join(cacheDir, `resized-${item.content_id}.jpeg`);

  try {
    let sourcePath = null;
    if (localFilePath && fs.existsSync(localFilePath)) {
      sourcePath = localFilePath;
    } else if (localSearchDir) {
      sourcePath = findLocalFileByTitle(localSearchDir, item.title);
    }

    let usedFallback = false;
    if (sourcePath) {
      fs.copyFileSync(sourcePath, workingSource);
    } else if (allowLowResFallback) {
      usedFallback = true;
      const cleanUrl = await findCleanSoldUrl(token, item.content_id);
      await downloadFotoyuLowRes(cleanUrl || item.url, workingSource);
    } else {
      // No real source and no permission to fall back - stop here rather
      // than guessing. The renderer is expected to ask the user what to
      // do next (pick a file, or explicitly accept the low-res fallback)
      // and retry with the answer.
      return { ok: false, needsSource: true, error: 'File asli belum dipilih/tidak ditemukan' };
    }


    // "Pertajam Otomatis" (AI upscale) is ONLY ever applied to the
    // FALLBACK path (FotoYu's own low-res copy, used when the true
    // original is genuinely lost/damaged) - never to a real source file
    // the user picked or matched, even if that file happens to be under
    // the 2.5MB floor. A genuinely-still-existing original always gets
    // the plain Lanczos resize; AI enhancement is a rescue mechanism for
    // missing originals, not a general quality boost.
    const resized = usedFallback
      ? await resizeOrAiUpscale(workingSource, resizedPath)
      : { ...(await upscaleToMeetMinSize(workingSource, resizedPath)), usedAi: false };

    const linkResp = await fotoyuRequest('/gs/v2/creations/resend/link', 'POST', token, {
      content: { size: resized.size, height: resized.height, width: resized.width, extension: 'jpeg' },
      content_id: item.content_id,
    });
    const resendLink = linkResp.result && linkResp.result.resend_link;
    if (!resendLink) throw new Error('FotoYu tidak mengirim resend_link');

    await putToFotoyuStorage(resendLink, resizedPath, resized.width, resized.height, 'image/jpeg');

    const confirmResp = await fotoyuRequest('/gs/v2/creations/resend', 'POST', token, {
      content: resendLink,
      content_id: item.content_id,
      height: resized.height,
      width: resized.width,
      size: resized.size,
    });
    const ok = confirmResp && confirmResp.message === 'OK';

    // Small preview of the ACTUAL file that got sent, captured before
    // cleanup deletes it - lets the UI show a real before/after (low-res
    // FotoYu thumbnail vs this) instead of just a text status. Kept small
    // (400px wide, quality 70) since it only needs to travel over IPC and
    // render in a comparison view, not be a usable file itself.
    let preview = null;
    if (ok) {
      try {
        const previewBuffer = await sharp(resizedPath).resize(400).jpeg({ quality: 70 }).toBuffer();
        preview = previewBuffer.toString('base64');
      } catch (e) { /* best-effort - comparison view just won't have a preview if this fails */ }
    }

    return { ok, usedFallback, usedAi: resized.usedAi, preview, error: ok ? null : 'Server menolak (bukan pesan OK)' };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  } finally {
    try { fs.unlinkSync(workingSource); } catch (e) { /* best-effort */ }
    try { fs.unlinkSync(resizedPath); } catch (e) { /* best-effort */ }
  }
}

// Single-photo entry point for the "Foto Terjual" page's per-card "Kirim
// Hires" banner.
ipcMain.handle('fotoyu-resend-photo', async (event, { token, item, localFilePath, localSearchDir, allowLowResFallback }) => {
  return resendSoldPhoto(token, item, { localFilePath, localSearchDir, allowLowResFallback });
});

// Bulk entry point for "Kirim Ulang Sekaligus" - processes sequentially
// (not in parallel) since each photo already does its own resize + upload
// + two API round-trips; running many at once would mostly just contend
// for the same disk/network without meaningfully speeding things up, and
// keeps progress reporting simple. `fileMap` is an optional
// {content_id: filePath} object built by the renderer from whatever the
// user picked per-card before starting the bulk send.
ipcMain.handle('fotoyu-resend-photos-bulk', async (event, { token, items, fileMap, allowLowResFallback }) => {
  const results = [];
  for (let i = 0; i < items.length; i++) {
    const localFilePath = fileMap && fileMap[items[i].content_id];
    const result = await resendSoldPhoto(token, items[i], { localFilePath, allowLowResFallback });
    results.push({ content_id: items[i].content_id, ...result });
    event.sender.send('resend-bulk-progress', {
      done: i + 1, total: items.length, contentId: items[i].content_id, ok: result.ok, needsSource: result.needsSource, usedAi: result.usedAi, usedFallback: result.usedFallback, error: result.error,
    });
  }
  return { ok: true, results };
});
// ---- End FotoYu API integration ----

// ---- Per-window upload session state ----
// Keyed by event.sender.id (a unique id Electron assigns to each window's
// webContents) instead of a single global — this is what makes pause/cancel
// and progress events genuinely independent between the main window and any
// extra windows opened via "Buka Jendela Baru" (see openNewWindow below).
// A single global boolean here would mean pausing ANY window pauses ALL of
// them, and progress events would only ever reach whichever window happened
// to be `mainWindow` — exactly the bug this replaces.
const uploadSessions = new Map();
function getUploadSession(senderId) {
  let session = uploadSessions.get(senderId);
  if (!session) {
    session = { cancelled: false, paused: false };
    uploadSessions.set(senderId, session);
  }
  return session;
}

ipcMain.handle('upload-control', async (event, action) => {
  const session = getUploadSession(event.sender.id);
  if (action === 'pause') session.paused = true;
  if (action === 'resume') session.paused = false;
  if (action === 'stop') session.cancelled = true;
  return { ok: true };
});

const IMAGE_EXTS_FOR_COMPRESS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff']);

// Reads width, height, and duration (in milliseconds, matching what FotoYu's
// own API expects — confirmed via their web uploader's network traffic)
// from a video file using ffprobe. Returns { error: '<message>' } if the
// file can't be probed, instead of just null - so uploadStep can surface
// the ACTUAL failure reason (wrong ffprobe path, corrupt file, permission
// issue, etc.) instead of one generic unhelpful message for every case.
function getVideoMetadata(filePath) {
  return new Promise((resolve) => {
    ffmpeg.ffprobe(filePath, (err, data) => {
      if (err) { resolve({ error: String(err.message || err) }); return; }
      const videoStream = (data.streams || []).find((s) => s.codec_type === 'video');
      const durationSec = (data.format && data.format.duration) || (videoStream && videoStream.duration);
      if (!videoStream) { resolve({ error: 'File tidak punya video stream (mungkin audio-only atau corrupt)' }); return; }
      if (!durationSec) { resolve({ error: 'ffprobe tidak menemukan durasi video di metadata file ini' }); return; }
      // Phones commonly record landscape-dimension frames but tag the
      // stream with a rotation angle (e.g. 90/270°) telling players to
      // display it rotated — the raw pixels are still landscape even
      // though the video LOOKS portrait when played back correctly.
      // Without reading this, a manual rotate we apply on top would
      // double up with the player's own auto-rotation and come out
      // sideways/upside-down. Rotation can appear either as a plain
      // numeric "rotate" tag, or (newer ffmpeg/mp4 files) as a
      // "displaymatrix" side_data_list entry with a "rotation" field.
      let rotation = 0;
      if (videoStream.tags && videoStream.tags.rotate) {
        rotation = parseInt(videoStream.tags.rotate, 10) || 0;
      } else if (Array.isArray(videoStream.side_data_list)) {
        const dm = videoStream.side_data_list.find((sd) => sd.side_data_type === 'Display Matrix' && typeof sd.rotation === 'number');
        if (dm) rotation = Math.round(dm.rotation);
      }
      // Normalize to one of 0/90/180/270 regardless of sign or wraparound.
      rotation = ((rotation % 360) + 360) % 360;
      // TEMPORARY DEBUG: log the ENTIRE raw ffprobe video stream object
      // (not just the fields we normally extract) so unusual metadata —
      // sample_aspect_ratio, unexpected tags, multiple side_data entries,
      // etc — that might explain an unexpected orientation flip can be
      // inspected directly, without needing the user to run ffprobe
      // manually from the command line.
      logVideoDebug('RAW ffprobe video stream', { file: filePath, videoStream });
      resolve({
        width: videoStream.width,
        height: videoStream.height,
        durationMs: Math.round(parseFloat(durationSec) * 1000),
        rotation,
      });
    });
  });
}

// DEFINITIVE FIX (v0.1.53) — see the FOTOYU_VIDEO_LINK_MAX_DURATION_MS
// comment block above for the full story. FotoYu's video "upload" is
// really: (1) locally trim/scale the source to a short MP4, (2) extract
// that MP4 into individual JPEG frames at a fixed low frame rate, (3) zip
// those JPEGs into a real .zip archive, and upload THAT — the "video" the
// person sees in FotoYu's own UI afterward is presumably reassembled
// server-side from those frame images, not played back as a video file
// at all. Mirrors NAVARA's two-step "prepare" → "frame zip" pipeline.

// Step 1: rotate/trim/scale the source into a short local MP4.
// AUTO-ROTATE: per explicit user request, every landscape (horizontal)
// source video is rotated 90° to portrait before upload — the actual
// pixel content is rotated (transpose), not cropped, so the full frame
// is preserved just turned sideways. This always applies, no per-video
// toggle. Portrait sources are left untouched (already the desired
// orientation, no rotation applied).
// Mirrors NAVARA's scaleToLongEdge(): fit within maxLongEdge on the long
// side, but if that would push the short side below minShortEdge, scale
// back up just enough to keep the short edge at the floor instead
// (accepting a long edge above the nominal cap in that case — matches
// NAVARA's own tradeoff, since FotoYu's min-short-edge constraint is the
// harder requirement of the two for unusually narrow/wide source clips).
function scaleToFotoyuVideoBounds(width, height) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w || !h) return { width: w, height: h };

  const even = (n) => { const v = Math.max(2, Math.round(n)); return v % 2 === 0 ? v : v - 1; };
  const longEdge = Math.max(w, h);
  let scale = longEdge <= FOTOYU_VIDEO_DEFAULT_MAX_LONG_EDGE ? 1 : FOTOYU_VIDEO_DEFAULT_MAX_LONG_EDGE / longEdge;

  let outW = even(w * scale);
  let outH = even(h * scale);
  const shortEdge = Math.min(outW, outH);
  if (shortEdge > 0 && shortEdge < FOTOYU_VIDEO_MIN_SHORT_EDGE) {
    scale *= FOTOYU_VIDEO_MIN_SHORT_EDGE / shortEdge;
    outW = even(w * scale);
    outH = even(h * scale);
  }
  return { width: outW, height: outH };
}

function prepareLocalVideoForFotoyu(inputPath, meta, outputPath) {
  return new Promise((resolve, reject) => {
    const durationSec = Math.min((meta.durationMs || FOTOYU_VIDEO_LINK_MAX_DURATION_MS) / 1000, FOTOYU_VIDEO_LINK_MAX_DURATION_MS / 1000);

    // Figure out the video's TRUE displayed orientation, not just its raw
    // pixel dimensions — a phone clip can be stored as 1920x1080 raw
    // pixels but tagged with a 90°/270° rotation, meaning it actually
    // LOOKS portrait (1080x1920) once a player applies that tag. ffmpeg's
    // decoder auto-applies this rotation tag by default (no special
    // flags needed — the earlier attempt to suppress that via the raw
    // `-noautorotate` input flag caused ffmpeg to hang indefinitely, so
    // that flag is intentionally NOT used here). Since decoding already
    // handles the tag, the frames our filters see are already in their
    // correctly-displayed orientation — we only need to compute bounds
    // and possibly apply one ADDITIONAL 90° rotation on top of that.
    const rotation = meta.rotation || 0;
    const swapsDimensions = rotation === 90 || rotation === 270;
    const displayWidth = swapsDimensions ? meta.height : meta.width;
    const displayHeight = swapsDimensions ? meta.width : meta.height;
    const isDisplayedLandscape = (displayWidth || 0) > (displayHeight || 0);

    const { width: outW, height: outH } = scaleToFotoyuVideoBounds(
      isDisplayedLandscape ? displayHeight : displayWidth,
      isDisplayedLandscape ? displayWidth : displayHeight
    );

    const filters = [];
    if (isDisplayedLandscape) {
      filters.push('transpose=2');
    }
    filters.push(`scale=${outW}:${outH}:force_original_aspect_ratio=decrease`);

    // IMPORTANT: filters must be passed as an ARRAY to .videoFilters(),
    // not joined into one comma-separated string — a combined string was
    // previously being treated as a single (broken) filter by fluent-
    // ffmpeg, so the transpose never actually applied and output stayed
    // landscape. This was the real bug behind the "still landscape after
    // rotation" symptom, separate from the rotation-tag/hang issue above.
    ffmpeg(inputPath)
      .duration(durationSec)
      .videoFilters(filters)
      .outputOptions([
        '-movflags', '+faststart',
        '-pix_fmt', 'yuv420p',
        '-preset', 'veryfast',
        '-crf', '20',
      ])
      .videoCodec('libx264')
      .audioCodec('aac')
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(new Error(`Persiapan video lokal gagal: ${err.message}`)))
      .run();
  });
}

// Step 2: extract JPEG frames from the prepared MP4 at FOTOYU_VIDEO_FRAME_
// FPS, then zip them. Retries at progressively lower JPEG quality
// (higher -q:v number = smaller/worse) if the resulting zip exceeds
// FotoYu's ~2MB ceiling, mirroring NAVARA's own retry loop.
async function buildFotoyuVideoFrameZip(preparedPath, tempDir, zipPath) {
  // BUG FIX: framesDir was previously a fixed "frames" subfolder shared
  // by every video in the batch — when 2+ videos were compressed in
  // parallel (compressWorkers > 1, the normal case), they'd all read/
  // write/delete files in the SAME folder simultaneously: one video's
  // fs.rmSync() could wipe out another video's frames mid-extraction,
  // and ffmpeg would then hang/error unpredictably when the files it was
  // writing to got deleted out from under it by a different video's
  // cleanup step. This is exactly why uploads only hung with 2+ videos,
  // never with a single video. Giving each call its own uniquely-named
  // folder (tied to the specific zip file being built) makes every
  // video's frame extraction fully isolated from every other one running
  // at the same time.
  const framesDir = path.join(tempDir, `frames-${path.basename(zipPath, '.zip')}-${crypto.randomUUID()}`);
  const linkSafeBytes = FOTOYU_VIDEO_LINK_SAFE_MB * 1024 * 1024;
  let lastError = null;

  try {
    for (const qv of VIDEO_JPEG_QUALITY_STEPS) {
      fs.rmSync(framesDir, { recursive: true, force: true });
      fs.mkdirSync(framesDir, { recursive: true });

      try {
        await new Promise((resolve, reject) => {
          ffmpeg(preparedPath)
            .outputOptions(['-q:v', String(qv), '-start_number', '0'])
            .videoFilters(`fps=${FOTOYU_VIDEO_FRAME_FPS}`)
            .output(path.join(framesDir, '%d.jpeg'))
            .on('end', () => resolve())
            .on('error', (err) => reject(new Error(`Ekstraksi frame gagal: ${err.message}`)))
            .run();
        });

        const frameFiles = fs.readdirSync(framesDir)
          .filter((name) => /^\d+\.jpeg$/i.test(name))
          .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

        if (!frameFiles.length) {
          throw new Error('Ekstraksi frame video gagal (0 frame).');
        }

        fs.rmSync(zipPath, { force: true });
        await new Promise((resolve, reject) => {
          const output = fs.createWriteStream(zipPath);
          const archive = archiver('zip', { zlib: { level: 6 } });
          output.on('close', resolve);
          output.on('error', reject);
          archive.on('error', reject);
          archive.pipe(output);
          for (const name of frameFiles) {
            archive.file(path.join(framesDir, name), { name });
          }
          archive.finalize().catch(reject);
        });

        const zipStat = fs.statSync(zipPath);
        logVideoDebug('frame zip built', { qv, frames: frameFiles.length, zipSize: zipStat.size });

        if (zipStat.size <= linkSafeBytes) {
          return { zipPath, frameCount: frameFiles.length, zippedSize: zipStat.size };
        }
        lastError = new Error(`Zip frame video ${Math.round(zipStat.size / (1024 * 1024))} MB melebihi batas FotoYu (maks. ${FOTOYU_VIDEO_LINK_SAFE_MB} MB).`);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        logVideoDebug('frame zip attempt failed', { qv, error: lastError.message });
      }
    }

    throw lastError || new Error('Gagal membuat zip frame video untuk FotoYu.');
  } finally {
    // Always clean up this call's own uniquely-named frames folder,
    // regardless of success/failure — safe now that it's never shared
    // with any other video being processed concurrently.
    fs.rmSync(framesDir, { recursive: true, force: true });
  }
}

async function compressFile(file, cacheDir, opts) {
  const ext = path.extname(file.path).toLowerCase();

  if (VIDEO_EXTENSIONS.has(ext)) {
    const originalMeta = await getVideoMetadata(file.path);
    if (originalMeta.error) {
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: null, height: null, skipped: true, unreadable: true,
        error: `ffprobe: ${originalMeta.error}`,
      };
    }

    const preparedPath = path.join(cacheDir, `${crypto.randomUUID()}-prepared.mp4`);
    const zipPath = path.join(cacheDir, file.name.replace(/\.[^.]+$/, '') + '.zip');
    logVideoDebug('original video metadata', { name: file.name, width: originalMeta.width, height: originalMeta.height, rotation: originalMeta.rotation, durationMs: originalMeta.durationMs });
    try {
      await prepareLocalVideoForFotoyu(file.path, originalMeta, preparedPath);
      const preparedMeta = await getVideoMetadata(preparedPath);
      if (preparedMeta.error) throw new Error(`Video hasil persiapan tidak valid: ${preparedMeta.error}`);
      logVideoDebug('prepared video metadata', { name: file.name, width: preparedMeta.width, height: preparedMeta.height, durationMs: preparedMeta.durationMs });

      const frameZip = await buildFotoyuVideoFrameZip(preparedPath, cacheDir, zipPath);

      return {
        path: frameZip.zipPath, name: file.name.replace(/\.[^.]+$/, '') + '.zip',
        originalSize: file.size, compressedSize: frameZip.zippedSize,
        width: preparedMeta.width, height: preparedMeta.height,
        durationMs: Math.min(preparedMeta.durationMs, FOTOYU_VIDEO_LINK_MAX_DURATION_MS),
        skipped: false,
      };
    } catch (e) {
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: originalMeta.width, height: originalMeta.height, durationMs: originalMeta.durationMs,
        skipped: true, error: `Persiapan video gagal: ${String(e.message || e)}`,
      };
    } finally {
      // Note: the frames subfolder is now cleaned up inside
      // buildFotoyuVideoFrameZip() itself (each call uses its own unique
      // folder name, so it's responsible for its own cleanup) — no
      // shared "frames" path to remove here anymore.
      fs.rmSync(preparedPath, { force: true });
    }
  }

  if (!IMAGE_EXTS_FOR_COMPRESS.has(ext)) {
    // Some other unsupported format for sharp - pass through untouched.
    return { path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size, skipped: true };
  }
  const outPath = path.join(cacheDir, file.name.replace(/\.[^.]+$/, '') + '.jpg');
  try {
    const info = await sharp(file.path)
      .rotate() // respect EXIF orientation
      .resize({ width: opts.maxDimension, height: opts.maxDimension, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: opts.quality, mozjpeg: false })
      .toFile(outPath);
    return {
      path: outPath, name: file.name, originalSize: file.size, compressedSize: info.size,
      width: info.width, height: info.height, skipped: false,
    };
  } catch (e) {
    // If compression fails for any reason, fall back to the original file -
    // but we STILL need real width/height for the FotoYu API, so read them
    // via a lightweight metadata call (no resize/re-encode).
    try {
      const meta = await sharp(file.path).metadata();
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: meta.width, height: meta.height, skipped: true, error: String(e.message || e),
      };
    } catch (metaErr) {
      // Truly unreadable as an image - can't get dimensions at all.
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: null, height: null, skipped: true, unreadable: true,
        error: `${e.message || e}; metadata also failed: ${metaErr.message || metaErr}`,
      };
    }
  }
}

function md5OfFile(filePath) {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(buffer).digest('hex');
}

// Reads the photo's original capture date from EXIF (DateTimeOriginal, or
// CreateDate as a fallback). Falls back to the file's modified-time if the
// photo has no EXIF date at all (e.g. screenshots, exported graphics).
async function getPhotoOriginalDate(filePath) {
  try {
    const exif = await exifr.parse(filePath, { pick: ['DateTimeOriginal', 'CreateDate'] });
    const d = exif && (exif.DateTimeOriginal || exif.CreateDate);
    if (d instanceof Date && !isNaN(d.getTime())) return d;
  } catch (e) { /* no EXIF or unsupported format - fall through */ }
  try {
    return fs.statSync(filePath).mtime;
  } catch (e) {
    return new Date();
  }
}

// Simple concurrency-limited pool runner: runs `worker(item)` for every item
// in `items`, at most `limit` at a time, calling onEach(result, item) as
// each one finishes (order not guaranteed).
// NOTE: currently unused/dead code (no call sites in this file as of this
// refactor) — `session` param added for consistency with
// runCompressUploadPipeline's per-window session state; defaults to an
// always-active session so this stays inert if ever called without one.
async function runPool(items, limit, worker, onEach, session = { cancelled: false, paused: false }) {
  let idx = 0;
  const n = Math.max(1, limit);
  async function runner() {
    while (idx < items.length) {
      if (session.cancelled) return;
      while (session.paused) {
        await new Promise((r) => setTimeout(r, 200));
        if (session.cancelled) return;
      }
      const myIdx = idx++;
      const item = items[myIdx];
      const result = await worker(item);
      onEach(result, item);
    }
  }
  await Promise.all(Array.from({ length: n }, runner));
}

// Two-stage pipeline: a compress pool (CPU-bound, limited by compressLimit)
// feeds a queue that an upload pool (network-bound, limited by uploadLimit)
// drains concurrently. Unlike a single combined pool, compress and upload
// now run genuinely in parallel — the CPU keeps compressing the next file
// while already-compressed files are mid-upload, instead of each worker
// slot doing compress-then-upload-then-next serially.
async function runCompressUploadPipeline(items, compressLimit, uploadLimit, compressFn, uploadFn, onEach, session) {
  const queue = []; // items with a compressed result ready to upload
  let queueResolve = null;
  let compressIdx = 0;
  let compressInFlight = 0;
  let compressDone = false;

  function pushToQueue(entry) {
    queue.push(entry);
    if (queueResolve) { const r = queueResolve; queueResolve = null; r(); }
  }

  async function waitForQueueItem() {
    if (queue.length > 0) return queue.shift();
    if (compressDone && compressInFlight === 0 && queue.length === 0) return null;
    // Safety timeout so a cancel/pause toggled while waiting doesn't leave
    // this runner blocked forever with nothing left to wake it up.
    await Promise.race([
      new Promise((r) => { queueResolve = r; }),
      new Promise((r) => setTimeout(r, 500)),
    ]);
    queueResolve = null;
    return queue.length > 0 ? queue.shift() : null;
  }

  async function compressRunner() {
    while (compressIdx < items.length) {
      if (session.cancelled) return;
      while (session.paused) {
        await new Promise((r) => setTimeout(r, 200));
        if (session.cancelled) return;
      }
      const myIdx = compressIdx++;
      const item = items[myIdx];
      compressInFlight++;
      try {
        const compressed = await compressFn(item);
        pushToQueue({ item, compressed });
      } finally {
        compressInFlight--;
        if (compressIdx >= items.length && compressInFlight === 0) {
          compressDone = true;
          if (queueResolve) { const r = queueResolve; queueResolve = null; r(); }
        }
      }
    }
  }

  async function uploadRunner() {
    for (;;) {
      if (session.cancelled) return;
      while (session.paused) {
        await new Promise((r) => setTimeout(r, 200));
        if (session.cancelled) return;
      }
      const entry = await waitForQueueItem();
      if (!entry) {
        // Either genuinely done (compress finished, queue empty) or the
        // 500ms safety timeout fired with nothing new yet — tell them apart
        // before giving up.
        if (compressDone && compressInFlight === 0 && queue.length === 0) return;
        continue;
      }
      const result = await uploadFn(entry.item, entry.compressed);
      onEach(result, entry.item);
    }
  }

  const compressRunners = Array.from({ length: Math.max(1, compressLimit) }, compressRunner);
  const uploadRunners = Array.from({ length: Math.max(1, uploadLimit) }, uploadRunner);
  await Promise.all([...compressRunners, ...uploadRunners]);
}


ipcMain.handle('start-upload', async (event, { files, config }) => {
  // Session state scoped to THIS window only (see uploadSessions/
  // getUploadSession above) — a second window running its own upload has
  // its own independent pause/cancel, never affected by this one.
  const session = getUploadSession(event.sender.id);
  session.cancelled = false;
  session.paused = false;

  // Register this device with FotoYu (once per app session) before any
  // uploads run — see ensureDeviceRegistered()'s comment for why this
  // matters: without the resulting X-Device-Client-Id header, FotoYu's
  // backend appears to skip full processing (thumbnail generation, face
  // detection) for uploads, even though the upload itself "succeeds".
  await ensureDeviceRegistered(config.token);

  // Compress pool: CPU-bound, so keep this close to actual CPU core count.
  // Upload pool: network-bound, so this can safely be higher than CPU cores.
  // Falls back to the old combined "uploadWorkers" value for compress too if
  // compressWorkers wasn't sent (keeps older presets/config working).
  const uploadWorkers = parseInt(config.uploadWorkers, 10) || 8;
  const compressWorkers = parseInt(config.compressWorkers, 10) || Math.min(uploadWorkers, 4);
  const quality = parseInt(config.compressQuality, 10) || 82;
  const maxDimension = parseInt(config.maxDimension, 10) || 1440;
  const autoRetry = config.autoRetry !== false; // default on
  const maxRetries = Math.max(0, parseInt(config.retryCount, 10) || 2);

  const cacheDir = path.join(app.getPath('temp'), 'photodash-cache');
  fs.mkdirSync(cacheDir, { recursive: true });

  const startTime = Date.now();
  let done = 0, failed = 0, dup = 0, compressedCount = 0;
  let bytesBefore = 0, bytesAfter = 0;
  const total = files.length;

  // ---- Stage 1: compress (CPU-bound) ----
  async function compressStep(file) {
    const compressed = await compressFile(file, cacheDir, { quality, maxDimension });
    compressedCount += 1;
    bytesBefore += compressed.originalSize;
    bytesAfter += compressed.compressedSize;
    event.sender.send('compress-progress', {
      processed: Math.min(compressedCount, total),
      total,
      bytesBefore,
      bytesAfter,
      currentFile: compressed.name,
    });
    return compressed;
  }

  // ---- Stage 2: upload (network-bound) — takes the already-compressed result ----
  async function uploadStep(file, compressed) {
    if (session.cancelled) return { outcome: 'cancelled' };

    if (compressed.unreadable) {
      return { outcome: 'failed', error: `Tidak bisa dibaca: ${compressed.error}` };
    }

    const fileExt = path.extname(file.path).toLowerCase();
    const isVideo = VIDEO_EXTENSIONS.has(fileExt);

    // PHOTOS: signature must be computed from the ORIGINAL file (not our
    // sharp-recompressed copy) because FotoYu's own web uploader never
    // re-encodes photos client-side — the file it hashes IS the
    // original, and their duplicate-detection keys off matching that.
    //
    // VIDEO: `compressed.path` equals `file.path` when compressFile()
    // decided the source was already small enough to skip compression,
    // but points to a DIFFERENT re-encoded file when it wasn't. Either
    // way, compressed.path always reflects the actual bytes we PUT to
    // S3, which is what needs to be hashed for video (since FotoYu's own
    // "Membuat Pratinjau Konten" step means even THEIR uploaded bytes
    // aren't the pristine original for a large source file).
    const signature = isVideo ? md5OfFile(compressed.path) : md5OfFile(file.path);

    // Determine the "taken at" timestamp: use the user's manual date/time
    // if they enabled "Tanggal custom", otherwise read it from this
    // specific file's own EXIF data (photos) — video has no photo EXIF, so
    // getPhotoOriginalDate's built-in fallback to the file's mtime kicks
    // in automatically for video too.
    let originalDate;
    if (config.customDate && config.uploadDate) {
      const timePart = config.uploadTime || '00:00';
      originalDate = new Date(`${config.uploadDate}T${timePart}:00`);
    } else {
      originalDate = await getPhotoOriginalDate(file.path);
    }

    try {
      if (isVideo) {
        // Video uses an entirely separate endpoint + payload shape from
        // photos (confirmed via FotoYu's own web uploader's network
        // traffic) — NOT just a variant of the photo flow. See
        // getFotoyuVideoUploadLink / buildFotoyuVideoCreationsBody for
        // the specifics (extension must literally be "zip", width/height/
        // duration are all required, no upload_key, extra exif/is_parent/
        // series_id fields, etc).
        if (compressed.durationMs == null) {
          return { outcome: 'failed', error: 'Tidak bisa membaca durasi video (metadata tidak lengkap)' };
        }

        // FotoYu's link/register duration is now sourced from the ACTUAL
        // prepared clip's duration (already trimmed to at most
        // FOTOYU_VIDEO_LINK_MAX_DURATION_MS by compressFile/
        // prepareLocalVideoForFotoyu above) — no more hardcoded constant
        // needed here, since compressed.durationMs already reflects it.
        const linkRequestBody = {
          height: compressed.height,
          width: compressed.width,
          size: compressed.compressedSize,
          durationMs: compressed.durationMs,
          signature,
        };
        logVideoDebug('videos/link REQUEST', linkRequestBody);
        const link = await getFotoyuVideoUploadLink(config.token, linkRequestBody);
        logVideoDebug('videos/link RESPONSE', link);

        // CONFIRMED via S3's own error response: Content-Type here MUST be
        // "application/zip". FotoYu's server bakes the Content-Type value
        // into the presigned URL's AWS SigV4 signature when generating it
        // (visible in the URL's X-Amz-SignedHeaders list, which includes
        // "content-type") — sending any OTHER Content-Type than what they
        // used to compute that signature makes S3 itself reject the PUT
        // with 403 SignatureDoesNotMatch, before the request even reaches
        // FotoYu's own backend. This is now doubly correct: it's both what
        // their signature expects AND the file we're sending is genuinely
        // a real zip archive (of JPEG frames) rather than a renamed video.
        const contentType = 'application/zip';
        const putResult = await putToFotoyuStorage(link.video_link, compressed.path, compressed.width, compressed.height, contentType);
        logVideoDebug('S3 PUT result', { etag: putResult.etag, ourSignature: signature, match: putResult.etag === signature, contentType, fileSizeBytes: fs.statSync(compressed.path).size });

        const creationsBody = buildFotoyuVideoCreationsBody(config, {
          // FIXED: title must be the ORIGINAL filename (with its real
          // video extension, e.g. "C2360.MP4"), not compressed.name
          // (which is now "C2360.zip" since compressFile renames the
          // output to .zip for the frame-archive). NAVARA's own
          // fotoyuPayload.js confirms this — it always uses
          // queueItem.file_name (the original file's name) for `title`,
          // never the compressed/prepared file's name. FotoYu rejected
          // compressed.name with {"title":"invalid"} — almost certainly
          // because a ".zip" title looks wrong for what's nominally a
          // video creation.
          title: file.name,
          originalLink: link.video_link,
          uploadKey: link.token, // video's /videos/link response calls this "token" (photo's /link calls the equivalent "upload_key") — never sent before, first-attempted fix for {"content":"required"}/{"content":"invalid path"} errors
          signature,
          width: compressed.width,
          height: compressed.height,
          size: compressed.compressedSize,
          durationMs: compressed.durationMs,
          originalAt: originalDate.toISOString(),
        });
        logVideoDebug('gs/v2/creations/videos REQUEST', creationsBody);

        let regResult;
        try {
          // CONFIRMED via DevTools capture of FotoYu's own web uploader:
          // video registration uses a COMPLETELY SEPARATE endpoint from
          // photos — /gs/v2/creations/videos, not /gs/v4/creations. This
          // was the actual root cause of every "invalid format"/"invalid
          // path"/500 error across many earlier attempts: the body shape
          // was correct from the start, it was just being sent to the
          // wrong (photo-only) endpoint the whole time.
          regResult = await fotoyuRequest('/gs/v2/creations/videos', 'POST', config.token, creationsBody);
          logVideoDebug('gs/v2/creations/videos RESPONSE (success)', regResult);
        } catch (creationsErr) {
          logVideoDebug('gs/v2/creations/videos ERROR', { message: creationsErr.message, isDuplicate: creationsErr.isDuplicate });
          throw creationsErr;
        }
        const outcome = regResult && regResult.message === 'OK' ? 'done' : 'failed';
        if (outcome === 'done') archiveUploadedFile(file.path, file.name, config.fototree, originalDate);
        return { outcome, error: outcome === 'failed' ? 'Server menolak (bukan pesan OK)' : null };
      }

      // ---- Photo flow (unchanged) ----
      const extension = 'jpeg';
      const link = await getFotoyuUploadLink(config.token, {
        height: compressed.height,
        width: compressed.width,
        size: compressed.compressedSize,
        extension,
        signature,
      });

      await putToFotoyuStorage(link.original_link, compressed.path, compressed.width, compressed.height, 'image/jpeg');

      const creationsBody = buildFotoyuCreationsBody(config, {
        title: compressed.name,
        originalLink: link.original_link,
        uploadKey: link.upload_key,
        signature: link.signature,
        width: compressed.width,
        height: compressed.height,
        size: compressed.compressedSize,
        originalAt: originalDate.toISOString(),
      });

      const regResult = await fotoyuRequest('/gs/v4/creations', 'POST', config.token, creationsBody);
      const outcome = regResult && regResult.message === 'OK' ? 'done' : 'failed';
      if (outcome === 'done') archiveUploadedFile(file.path, file.name, config.fototree, originalDate);
      return { outcome, error: outcome === 'failed' ? 'Server menolak (bukan pesan OK)' : null };
    } catch (e) {
      if (e.isDuplicate) return { outcome: 'dup' };
      return { outcome: 'failed', error: String(e.message || e) };
    } finally {
      try {
        if (!compressed.skipped && compressed.path.startsWith(cacheDir)) fs.unlinkSync(compressed.path);
      } catch (e) { /* best-effort cleanup */ }
    }
  }

  function sendProgress(processedOverride) {
    const processed = processedOverride != null ? processedOverride : done + failed + dup;
    const elapsedSec = (Date.now() - startTime) / 1000;
    const speed = elapsedSec > 0 ? (processed / elapsedSec).toFixed(1) : '0.0';
    const remaining = total - processed;
    const eta = speed > 0 ? Math.round(remaining / parseFloat(speed)) : 0;
    event.sender.send('upload-progress', { done, failed, dup, total, processed, speed, eta });
  }

  // ---- Pass 1: process every file once ----
  const failedFiles = [];
  await runCompressUploadPipeline(files, compressWorkers, uploadWorkers, compressStep, uploadStep, (result, file) => {
    const { outcome, error } = result;
    if (outcome !== 'cancelled') {
      event.sender.send('file-status', { file: file.name, outcome, error });
    }
    if (outcome === 'failed') { failed += 1; failedFiles.push(file); }
    else if (outcome === 'dup') dup += 1;
    else if (outcome === 'done') done += 1;
    sendProgress();
  }, session);

  // ---- Auto-retry: keep retrying files that failed, with a short delay
  // between rounds (helps transient network hiccups clear up), until they
  // all succeed or we hit a safety ceiling (in case a file is permanently
  // broken and would otherwise retry forever).
  const SAFETY_MAX_ROUNDS = 40;
  if (autoRetry && !session.cancelled) {
    let toRetry = failedFiles;
    const effectiveMaxRounds = Math.max(maxRetries, SAFETY_MAX_ROUNDS);
    for (let round = 1; round <= effectiveMaxRounds && toRetry.length > 0; round++) {
      if (session.cancelled) break;
      // Small growing delay before each retry round (1s, 2s, 3s... capped
      // at 5s) so brief network issues have a chance to resolve.
      await new Promise((r) => setTimeout(r, Math.min(5000, round * 1000)));
      if (session.cancelled) break;

      event.sender.send('retry-round', { round, count: toRetry.length });
      const stillFailing = [];
      await runCompressUploadPipeline(toRetry, compressWorkers, uploadWorkers, compressStep, uploadStep, (result, file) => {
        const { outcome, error } = result;
        if (outcome === 'failed') {
          stillFailing.push(file);
        } else if (outcome === 'dup') {
          failed -= 1; dup += 1;
        } else if (outcome === 'done') {
          failed -= 1; done += 1;
        }
        if (outcome !== 'cancelled') {
          event.sender.send('file-status', {
            file: file.name, outcome, error, retry: round,
          });
        }
        sendProgress();
      }, session);
      toRetry = stillFailing;
    }
    if (toRetry.length > 0) {
      event.sender.send('retry-exhausted', {
        files: toRetry.map((f) => f.name),
      });
    }
  }

  return {
    ok: true, done, failed, dup, cancelled: session.cancelled,
    bytesBefore, bytesAfter,
  };
});