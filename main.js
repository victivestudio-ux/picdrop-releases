const { app, BrowserWindow, ipcMain, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const sharp = require('sharp');
const exifr = require('exifr');
const ffmpeg = require('fluent-ffmpeg');
const ffprobeStatic = require('ffprobe-static');
const ffmpegStatic = require('ffmpeg-static');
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

// FotoYu's /creations/videos/link endpoint rejects videos whose width,
// height, size, or duration exceed some server-side maximum ("lte" errors
// in their response) — but doesn't tell us what those maximums actually
// are. These are reasonable guessed limits (1080p, 60 seconds) to compress
// down to as a starting point; may need adjusting if uploads still get
// rejected as too large after this.
// FotoYu's /creations/videos/link endpoint rejects videos whose width,
// height, size, or duration exceed some server-side maximum ("lte" errors
// in their response) — but doesn't tell us what those maximums actually
// are. Started at 1080p but a portrait/vertical video (tall height) still
// got rejected with height:"lte" even after scaling down to 1080 on its
// long side, so this is now more conservative (720p) as a next guess; may
// still need adjusting further if uploads keep getting rejected as too
// large.
const VIDEO_MAX_DIMENSION = 720; // longest side, in pixels
// User reported FotoYu's actual duration limit is 30 seconds (not confirmed
// via their docs, but based on their own knowledge of the platform) —
// lowered from the earlier 60s guess after C2360.MP4/C2359.MP4 both got
// rejected with duration:"lte" even at 60s.
const VIDEO_MAX_DURATION_SEC = 30;
const VIDEO_TARGET_BITRATE_KBPS = 2500; // lowered to match the smaller resolution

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

autoUpdater.setFeedURL({
  provider: 'github',
  owner: 'victivestudio-ux',
  repo: 'picdrop-releases',
  private: true,
  token: UPDATE_FEED_TOKEN,
});

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

function setupAutoUpdater() {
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
        ? [info.releaseNotes.trim()]
        : [];
    const sizeMb = info.files && info.files[0] && info.files[0].size
      ? Math.round(info.files[0].size / (1024 * 1024))
      : null;
    mainWindow.webContents.send('update-downloaded', {
      version: info.version,
      notes,
      sizeMb,
    });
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
  mainWindow = new BrowserWindow({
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

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  // Anti-screenshot / anti screen-recording: excludes this window from
  // screen captures (Snipping Tool, OBS, Zoom/Meet screen share, etc).
  // On Windows this uses the same OS-level mechanism as DRM-protected video
  // apps — the window shows normally on the user's own screen but renders
  // as black/blank in any capture. NOTE: this is an OS/graphics-driver
  // feature, not something JavaScript can guarantee 100% of the time on
  // every machine, and it can never stop someone photographing the screen
  // with a separate camera/phone.
  mainWindow.setContentProtection(true);
}

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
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

async function loginToFotoyu(identifier, password) {
  const res = await fetch(`${FOTOYU_API_BASE}/gs/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
const { isValidKeyFormat, parseKey, getMachineId } = require('./license.js');
const { readLicenseBackup, writeLicenseBackup } = require('./winRegistry.js');
const LICENSE_FILE = path.join(app.getPath('userData'), 'license.json');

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
  if (data.machineId !== getMachineId()) return { activated: false, error: 'Lisensi ini terdaftar untuk perangkat lain.' };
  if (data.expiresAt && Date.now() > data.expiresAt) {
    return { activated: false, error: 'Lisensi sudah kedaluwarsa. Masukkan kode lisensi baru untuk melanjutkan.' };
  }
  const daysLeft = data.expiresAt ? Math.ceil((data.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)) : null;
  return { activated: true, key: data.key, planLabel: data.planLabel, expiresAt: data.expiresAt || null, daysLeft };
});

ipcMain.handle('activate-license', async (event, key) => {
  const parsed = parseKey(key);
  if (!parsed) {
    return { ok: false, error: 'Kode lisensi tidak valid.' };
  }
  try {
    const expiresAt = parsed.days != null ? Date.now() + parsed.days * 24 * 60 * 60 * 1000 : null;
    const data = {
      key: String(key).trim().toUpperCase(),
      machineId: getMachineId(),
      activatedAt: Date.now(),
      plan: parsed.plan,
      planLabel: parsed.planLabel,
      expiresAt,
    };
    fs.writeFileSync(LICENSE_FILE, JSON.stringify(data), 'utf-8');
    writeLicenseBackup(data); // best-effort backup, see winRegistry.js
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

async function fetchWithRetry(url, options, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, options);
    } catch (e) {
      lastError = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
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
    const url = `${FOTOYU_API_BASE}/gs/v5/creations?page=${page}&limit=20&filter=${filterParam}&sort_by=created_at&sort_dir=desc&date=${encodeURIComponent(date)}`;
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
      mainWindow.webContents.send('top-events-progress', { checked: Math.min(i + DETAIL_CONCURRENCY, soldItems.length), total: soldItems.length });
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

let treeScanCancelled = false;

ipcMain.handle('fotoyu-tree-scan-cancel', async () => {
  treeScanCancelled = true;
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
  treeScanCancelled = false;
  const LIMIT = 100;
  const PAGE_CONCURRENCY = 6;
  const sellerCounts = new Map(); // username -> { username, photo, count, status, photos: [] }
  let fetchedCount = 0;
  let pageNum = 1;
  let keepGoing = true;

  // We don't know the exact last page up front, so fetch in small batches
  // of concurrent pages and stop once a page comes back empty (or we've
  // clearly passed the expected total, or the user cancels).
  while (keepGoing && !treeScanCancelled) {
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

    mainWindow.webContents.send('tree-scan-progress', { fetched: fetchedCount, expectedTotal });

    if (anyEmpty || treeScanCancelled) { keepGoing = false; break; }
    pageNum += PAGE_CONCURRENCY;
    // Safety valve: stop if we've fetched well beyond the expected total
    // (in case expectedTotal is stale) to avoid an unbounded loop.
    if (expectedTotal && fetchedCount > expectedTotal * 1.2) keepGoing = false;
  }

  const sellers = Array.from(sellerCounts.values()).sort((a, b) => b.count - a.count);
  const total = sellers.reduce((sum, s) => sum + s.count, 0);
  sellers.forEach((s) => { s.percent = total > 0 ? (s.count / total) * 100 : 0; });

  return { ok: true, sellers, total, cancelled: treeScanCancelled };
});

async function fotoyuRequest(pathname, method, token, body) {
  const res = await fetch(FOTOYU_API_BASE + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      // Some FotoYu endpoints appear to validate request origin (matches
      // the X-CSRF-Token entry in their Allow-Headers list). Mirror what
      // the real fotoyu.com web client sends, since we're acting on behalf
      // of the same legitimate account through this desktop client.
      Origin: 'https://www.fotoyu.com',
      Referer: 'https://www.fotoyu.com/',
    },
    body: body ? JSON.stringify(body) : undefined,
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
  const json = await fotoyuRequest('/gs/v3/creations/link', 'POST', token, body);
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
  const json = await fotoyuRequest('/gs/v3/creations/videos/link', 'POST', token, body);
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
// ---- End FotoYu API integration ----

let uploadCancelled = false;
let uploadPaused = false;

ipcMain.handle('upload-control', async (event, action) => {
  if (action === 'pause') uploadPaused = true;
  if (action === 'resume') uploadPaused = false;
  if (action === 'stop') uploadCancelled = true;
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
      resolve({
        width: videoStream.width,
        height: videoStream.height,
        durationMs: Math.round(parseFloat(durationSec) * 1000),
      });
    });
  });
}

// Re-encodes a video down to VIDEO_MAX_DIMENSION on its longest side, caps
// its duration at VIDEO_MAX_DURATION_SEC (trims from the start, doesn't
// speed it up), and re-encodes at a moderate bitrate — FotoYu rejects
// videos whose width/height/size/duration exceed some undocumented
// server-side maximum ("lte" validation errors), so this brings large
// phone/camera videos down to a size that has a much better chance of
// clearing those limits, mirroring what compressFile already does for
// oversized photos via sharp.
function compressVideo(inputPath, outputPath, meta) {
  return new Promise((resolve, reject) => {
    const scaleFilter = meta.width >= meta.height
      ? `scale='min(${VIDEO_MAX_DIMENSION},iw)':-2`
      : `scale=-2:'min(${VIDEO_MAX_DIMENSION},ih)'`;
    const durationSec = Math.min(meta.durationMs / 1000, VIDEO_MAX_DURATION_SEC);

    ffmpeg(inputPath)
      .videoFilters(scaleFilter)
      .duration(durationSec)
      .videoBitrate(VIDEO_TARGET_BITRATE_KBPS)
      .outputOptions(['-preset', 'fast', '-movflags', '+faststart'])
      .noAudio() // FotoYu's own web preview strips/ignores audio for the gift-shop video product — dropping it here also helps keep size down
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
}

async function compressFile(file, cacheDir, opts) {
  const ext = path.extname(file.path).toLowerCase();

  if (VIDEO_EXTENSIONS.has(ext)) {
    // First read the ORIGINAL file's metadata just to know its dimensions
    // (needed to decide the scale filter direction) and whether it's
    // even readable at all.
    const originalMeta = await getVideoMetadata(file.path);
    if (originalMeta.error) {
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: null, height: null, skipped: true, unreadable: true,
        error: `ffprobe: ${originalMeta.error}`,
      };
    }

    // FotoYu's /creations/videos/link endpoint rejects videos whose width,
    // height, size, or duration exceed some undocumented server-side
    // maximum. Re-encode down to VIDEO_MAX_DIMENSION/VIDEO_MAX_DURATION_SEC
    // to have a realistic chance of clearing those limits, mirroring what
    // this function already does for oversized photos via sharp.
    const outPath = path.join(cacheDir, file.name.replace(/\.[^.]+$/, '') + '.mp4');
    try {
      await compressVideo(file.path, outPath, originalMeta);
    } catch (e) {
      // Compression itself failed (unsupported codec, ffmpeg crash, etc) -
      // fall back to the untouched original rather than losing the file
      // entirely, using the metadata we already have.
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: originalMeta.width, height: originalMeta.height, durationMs: originalMeta.durationMs,
        skipped: true, error: `Kompresi video gagal, upload file asli: ${String(e.message || e)}`,
      };
    }

    // Re-probe the COMPRESSED output, not the original — its real
    // width/height/duration/size are what we actually upload, and are
    // what must be reported to FotoYu's API.
    const compressedMeta = await getVideoMetadata(outPath);
    const compressedStat = fs.statSync(outPath);
    if (compressedMeta.error) {
      // Compression produced a file ffprobe itself can't read back -
      // something went wrong; fall back to the original rather than
      // uploading a possibly-broken re-encode.
      try { fs.unlinkSync(outPath); } catch (e) { /* best effort */ }
      return {
        path: file.path, name: file.name, originalSize: file.size, compressedSize: file.size,
        width: originalMeta.width, height: originalMeta.height, durationMs: originalMeta.durationMs,
        skipped: true, error: `Hasil kompresi video tidak valid, upload file asli: ${compressedMeta.error}`,
      };
    }

    return {
      path: outPath, name: file.name.replace(/\.[^.]+$/, '') + '.mp4',
      originalSize: file.size, compressedSize: compressedStat.size,
      width: compressedMeta.width, height: compressedMeta.height, durationMs: compressedMeta.durationMs,
      skipped: false,
    };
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
async function runPool(items, limit, worker, onEach) {
  let idx = 0;
  const n = Math.max(1, limit);
  async function runner() {
    while (idx < items.length) {
      if (uploadCancelled) return;
      while (uploadPaused) {
        await new Promise((r) => setTimeout(r, 200));
        if (uploadCancelled) return;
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
async function runCompressUploadPipeline(items, compressLimit, uploadLimit, compressFn, uploadFn, onEach) {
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
      if (uploadCancelled) return;
      while (uploadPaused) {
        await new Promise((r) => setTimeout(r, 200));
        if (uploadCancelled) return;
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
      if (uploadCancelled) return;
      while (uploadPaused) {
        await new Promise((r) => setTimeout(r, 200));
        if (uploadCancelled) return;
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
  uploadCancelled = false;
  uploadPaused = false;

  // Compress pool: CPU-bound, so keep this close to actual CPU core count.
  // Upload pool: network-bound, so this can safely be higher than CPU cores.
  // Falls back to the old combined "uploadWorkers" value for compress too if
  // compressWorkers wasn't sent (keeps older presets/config working).
  const uploadWorkers = parseInt(config.uploadWorkers, 10) || 8;
  const compressWorkers = parseInt(config.compressWorkers, 10) || Math.min(uploadWorkers, 4);
  const quality = parseInt(config.compressQuality, 10) || 82;
  const maxDimension = parseInt(config.maxDimension, 10) || 2500;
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
    mainWindow.webContents.send('compress-progress', {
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
    if (uploadCancelled) return { outcome: 'cancelled' };

    if (compressed.unreadable) {
      return { outcome: 'failed', error: `Tidak bisa dibaca: ${compressed.error}` };
    }

    const fileExt = path.extname(file.path).toLowerCase();
    const isVideo = VIDEO_EXTENSIONS.has(fileExt);

    // IMPORTANT: for PHOTOS, signature must be computed from the ORIGINAL
    // file (see below) because FotoYu's own web uploader never re-encodes
    // photos client-side — the file it hashes IS the original.
    //
    // VIDEO IS DIFFERENT: Picdrop actually re-encodes/compresses video
    // (resize, trim, strip audio — see compressVideo()) before uploading,
    // so the bytes we PUT to S3 are NOT the same as the original file on
    // disk. FotoYu appears to validate `signature` against the actual
    // uploaded bytes (not just use it for duplicate detection) — using the
    // original file's hash for video was producing a signature that didn't
    // match what we actually PUT to S3, which is the likely cause of the
    // persistent "invalid format" error at the /gs/v4/creations step even
    // though the same body worked when copy-pasted manually. Compute the
    // video signature from the COMPRESSED file (what's actually uploaded)
    // instead.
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

        // IMPORTANT: FotoYu's server always trims the uploaded video down to
        // a fixed ~4-second highlight reel (sampling frames from the start,
        // middle, and end) regardless of how long the source video is — the
        // user confirmed this happens on their own official web uploader
        // too, it's not something Picdrop needs to replicate client-side.
        // Given that, "duration" in the videos/link request is very likely
        // meant to describe THAT fixed output, not the source video we're
        // sending — even short (~6s) videos were getting duration:"lte"
        // rejected, which a source-length limit wouldn't explain. Trying a
        // fixed 4000ms here instead of the real (possibly-trimmed) source
        // duration.
        const FOTOYU_PREVIEW_DURATION_MS = 4000;

        const linkRequestBody = {
          height: compressed.height,
          width: compressed.width,
          size: compressed.compressedSize,
          durationMs: FOTOYU_PREVIEW_DURATION_MS,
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
        // FotoYu's own backend. Confirmed by testing "video/mp4" here,
        // which produced exactly that S3-level signature rejection.
        // "application/zip" was correct all along — the earlier 500
        // Internal Server Error at /gs/v4/creations (which motivated this
        // detour) has a different root cause, still unresolved.
        const contentType = 'application/zip';
        const putResult = await putToFotoyuStorage(link.video_link, compressed.path, compressed.width, compressed.height, contentType);
        logVideoDebug('S3 PUT result', { etag: putResult.etag, ourSignature: signature, match: putResult.etag === signature, contentType, fileSizeBytes: fs.statSync(compressed.path).size });

        const creationsBody = buildFotoyuVideoCreationsBody(config, {
          title: compressed.name,
          originalLink: link.video_link,
          uploadKey: link.token, // video's /videos/link response calls this "token" (photo's /link calls the equivalent "upload_key") — never sent before, first-attempted fix for {"content":"required"}/{"content":"invalid path"} errors
          signature,
          width: compressed.width,
          height: compressed.height,
          size: compressed.compressedSize,
          durationMs: FOTOYU_PREVIEW_DURATION_MS,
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
    mainWindow.webContents.send('upload-progress', { done, failed, dup, total, processed, speed, eta });
  }

  // ---- Pass 1: process every file once ----
  const failedFiles = [];
  await runCompressUploadPipeline(files, compressWorkers, uploadWorkers, compressStep, uploadStep, (result, file) => {
    const { outcome, error } = result;
    if (outcome !== 'cancelled') {
      mainWindow.webContents.send('file-status', { file: file.name, outcome, error });
    }
    if (outcome === 'failed') { failed += 1; failedFiles.push(file); }
    else if (outcome === 'dup') dup += 1;
    else if (outcome === 'done') done += 1;
    sendProgress();
  });

  // ---- Auto-retry: keep retrying files that failed, with a short delay
  // between rounds (helps transient network hiccups clear up), until they
  // all succeed or we hit a safety ceiling (in case a file is permanently
  // broken and would otherwise retry forever).
  const SAFETY_MAX_ROUNDS = 40;
  if (autoRetry && !uploadCancelled) {
    let toRetry = failedFiles;
    const effectiveMaxRounds = Math.max(maxRetries, SAFETY_MAX_ROUNDS);
    for (let round = 1; round <= effectiveMaxRounds && toRetry.length > 0; round++) {
      if (uploadCancelled) break;
      // Small growing delay before each retry round (1s, 2s, 3s... capped
      // at 5s) so brief network issues have a chance to resolve.
      await new Promise((r) => setTimeout(r, Math.min(5000, round * 1000)));
      if (uploadCancelled) break;

      mainWindow.webContents.send('retry-round', { round, count: toRetry.length });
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
          mainWindow.webContents.send('file-status', {
            file: file.name, outcome, error, retry: round,
          });
        }
        sendProgress();
      });
      toRetry = stillFailing;
    }
    if (toRetry.length > 0) {
      mainWindow.webContents.send('retry-exhausted', {
        files: toRetry.map((f) => f.name),
      });
    }
  }

  return {
    ok: true, done, failed, dup, cancelled: uploadCancelled,
    bytesBefore, bytesAfter,
  };
});
