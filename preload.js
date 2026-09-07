const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  pickFiles: (mode) => ipcRenderer.invoke('pick-files', { mode }),
  scanFolder: (folderPath, mode, recursive) => ipcRenderer.invoke('scan-folder', { folderPath, mode, recursive }),
  listFiles: (folderPath, mode, recursive) => ipcRenderer.invoke('list-files', { folderPath, mode, recursive }),
  getExifDate: (filePath) => ipcRenderer.invoke('get-exif-date', filePath),
  getThumbnail: (filePath) => ipcRenderer.invoke('get-thumbnail', filePath),
  getThumbnailFull: (filePath) => ipcRenderer.invoke('get-thumbnail-full', filePath),
  systemStats: () => ipcRenderer.invoke('system-stats'),
  startUpload: (files, config) => ipcRenderer.invoke('start-upload', { files, config }),
  uploadControl: (action) => ipcRenderer.invoke('upload-control', action),
  startWatchFolder: (folderPath, mode, recursive) => ipcRenderer.invoke('start-watch-folder', { folderPath, mode, recursive }),
  stopWatchFolder: () => ipcRenderer.invoke('stop-watch-folder'),
  onWatchNewFile: (callback) => {
    ipcRenderer.on('watch-new-file', (event, data) => callback(data));
  },
  fotoyuLogin: (identifier, password) => ipcRenderer.invoke('fotoyu-login', { identifier, password }),
  fotoyuSearchFototree: (query, token) => ipcRenderer.invoke('fotoyu-search-fototree', { query, token }),
  fotoyuTreeDetail: (treeId, token) => ipcRenderer.invoke('fotoyu-tree-detail', { treeId, token }),
  // Chat Massal ke Pembeli (Analisis Akun, grup Terjual)
  fotoyuGetBuyers: (contentId, token) => ipcRenderer.invoke('fotoyu-get-buyers', { contentId, token }),
  fotoyuGetOrCreateRoom: (memberId, token) => ipcRenderer.invoke('fotoyu-get-or-create-room', { memberId, token }),
  fotoyuSendChatMessage: (memberId, roomId, message, token) => ipcRenderer.invoke('fotoyu-send-chat-message', { memberId, roomId, message, token }),
  // Edit Konten massal (Analisis Akun) — ubah harga dan/atau FotoTree untuk
  // beberapa foto terpilih sekaligus. opts: { price, tagId, currencyId }.
  fotoyuUpdateCreationsBulk: (contentIds, opts, token) => ipcRenderer.invoke('fotoyu-update-creations-bulk', {
    contentIds, price: opts?.price, tagId: opts?.tagId, currencyId: opts?.currencyId, token,
  }),
  fotoyuGetFee: (price, tagId, token) => ipcRenderer.invoke('fotoyu-get-fee', { price, tagId, token }),
  fotoyuCheckNewSales: (token, lastKnownContentId) => ipcRenderer.invoke('fotoyu-check-new-sales', { token, lastKnownContentId }),
  fotoyuGetBalance: (token) => ipcRenderer.invoke('fotoyu-get-balance', { token }),
  fotoyuGetAccountInfo: (token) => ipcRenderer.invoke('fotoyu-get-account-info', { token }),
  fotoyuGetSocialCounts: (token, memberId) => ipcRenderer.invoke('fotoyu-get-social-counts', { token, memberId }),
  fotoyuGetTransactionHistory: (token, page, limit) => ipcRenderer.invoke('fotoyu-get-transaction-history', { token, page, limit }),
  // Halaman Keuangan — semua jenis transaksi (bukan cuma penjualan)
  fotoyuGetFinanceHistory: (token, page, limit) => ipcRenderer.invoke('fotoyu-get-finance-history', { token, page, limit }),
  // Keuangan Tahap 2 — scan breakdown per FotoTree/Event (proses lama,
  // dilengkapi progress + cancel seperti fitur Tree Analyzer)
  fotoyuScanFinanceEvents: (token, sinceDate) => ipcRenderer.invoke('fotoyu-scan-finance-events', { token, sinceDate }),
  fotoyuScanFinanceEventsCancel: () => ipcRenderer.invoke('fotoyu-scan-finance-events-cancel'),
  onFinanceScanProgress: (callback) => {
    ipcRenderer.on('finance-scan-progress', (event, data) => callback(data));
  },
  saveFinanceEventsScan: (username, events, scannedCount, rangeLabel) => ipcRenderer.invoke('save-finance-events-scan', { username, events, scannedCount, rangeLabel }),
  loadFinanceEventsScan: (username) => ipcRenderer.invoke('load-finance-events-scan', username),
  // Galeri foto per FotoTree (halaman Keuangan)
  fotoyuGetTreeGallery: (treeId, token) => ipcRenderer.invoke('fotoyu-get-tree-gallery', { treeId, token }),
  fotoyuCreationsCounts: (date, token) => ipcRenderer.invoke('fotoyu-creations-counts', { date, token }),
  fotoyuCreationsList: (date, page, token, filter) => ipcRenderer.invoke('fotoyu-creations-list', { date, page, token, filter }),
  fotoyuCreationDetails: (contentId, token) => ipcRenderer.invoke('fotoyu-creation-details', { contentId, token }),
  fotoyuTopEventsBySales: (token) => ipcRenderer.invoke('fotoyu-top-events-by-sales', { token }),
  onTopEventsProgress: (callback) => {
    ipcRenderer.on('top-events-progress', (event, data) => callback(data));
  },
  fotoyuTreeScanSellers: (treeId, token, expectedTotal) => ipcRenderer.invoke('fotoyu-tree-scan-sellers', { treeId, token, expectedTotal }),
  fotoyuTreeScanCancel: () => ipcRenderer.invoke('fotoyu-tree-scan-cancel'),
  saveTreeScan: (treeId, item, sellers, total) => ipcRenderer.invoke('save-tree-scan', { treeId, item, sellers, total }),
  loadTreeScan: (treeId) => ipcRenderer.invoke('load-tree-scan', treeId),
  listTreeScans: () => ipcRenderer.invoke('list-tree-scans'),
  removeTreeScan: (treeId) => ipcRenderer.invoke('remove-tree-scan', treeId),
  onTreeScanProgress: (callback) => {
    ipcRenderer.on('tree-scan-progress', (event, data) => callback(data));
  },
  saveSession: (account) => ipcRenderer.invoke('save-session', account),
  loadSessions: () => ipcRenderer.invoke('load-sessions'),
  setActiveSession: (username) => ipcRenderer.invoke('set-active-session', username),
  removeSession: (username) => ipcRenderer.invoke('remove-session', username),
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  checkLicense: () => ipcRenderer.invoke('check-license'),
  activateLicense: (key) => ipcRenderer.invoke('activate-license', key),
  savePresets: (presets) => ipcRenderer.invoke('save-presets', presets),
  loadPresets: () => ipcRenderer.invoke('load-presets'),
  saveDashboardStats: (stats) => ipcRenderer.invoke('save-dashboard-stats', stats),
  loadDashboardStats: () => ipcRenderer.invoke('load-dashboard-stats'),
  onUploadProgress: (callback) => {
    ipcRenderer.on('upload-progress', (event, data) => callback(data));
  },
  onCompressProgress: (callback) => {
    ipcRenderer.on('compress-progress', (event, data) => callback(data));
  },
  onUploadError: (callback) => {
    ipcRenderer.on('upload-error', (event, data) => callback(data));
  },
  onFileStatus: (callback) => {
    ipcRenderer.on('file-status', (event, data) => callback(data));
  },
  onRetryRound: (callback) => {
    ipcRenderer.on('retry-round', (event, data) => callback(data));
  },
  onRetryExhausted: (callback) => {
    ipcRenderer.on('retry-exhausted', (event, data) => callback(data));
  },
  onDebugLog: (callback) => {
    ipcRenderer.on('debug-log', (event, data) => callback(data));
  },
  onUpdateDownloaded: (callback) => {
    ipcRenderer.on('update-downloaded', (event, data) => callback(data));
  },
  sendUpdateChoice: (choice) => ipcRenderer.send('update-user-choice', choice),
  // Notifikasi update Mac (bukan auto-update Windows di atas) -- cuma
  // banner info, klik "Download" buka browser via openExternal.
  onMacUpdateAvailable: (callback) => {
    ipcRenderer.on('mac-update-available', (event, data) => callback(data));
  },
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  // --- Kirim Ulang / resend (added: these were missing entirely, which is
  // why "Kirim Sekarang" got permanently stuck on "Mengirim..." -- renderer.js
  // called window.api.fotoyuResendPhoto() etc, which didn't exist, throwing
  // "not a function" right after the status was set to "Mengirim...", with
  // nothing ever running afterward to change it back. ---
  fotoyuResendPhoto: (token, item, opts) => ipcRenderer.invoke('fotoyu-resend-photo', {
    token, item, localFilePath: opts?.localFilePath, localSearchDir: opts?.localSearchDir, allowLowResFallback: opts?.allowLowResFallback,
  }),
  fotoyuResendPhotosBulk: (token, items, opts) => ipcRenderer.invoke('fotoyu-resend-photos-bulk', {
    token, items, fileMap: opts?.fileMap, allowLowResFallback: opts?.allowLowResFallback,
  }),
  fotoyuCheckPhotoMatch: (referenceUrl, localFilePath) => ipcRenderer.invoke('fotoyu-check-photo-match', { referenceUrl, localFilePath }),
  fotoyuMatchFilesInFolder: (folderPath, items) => ipcRenderer.invoke('fotoyu-match-files-in-folder', { folderPath, items }),
  onResendBulkProgress: (callback) => {
    ipcRenderer.on('resend-bulk-progress', (event, data) => callback(data));
  },

  // --- Pertajam Otomatis (AI upscale) settings -- also missing entirely ---
  checkRealesrganAvailable: () => ipcRenderer.invoke('check-realesrgan-available'),
  loadAiUpscaleEnabled: () => ipcRenderer.invoke('load-ai-upscale-enabled'),
  saveAiUpscaleEnabled: (enabled) => ipcRenderer.invoke('save-ai-upscale-enabled', enabled),

  // --- Launch at startup -- NOTE: renderer.js calls these, but main.js has
  // NO matching ipcMain.handle('get-launch-at-startup'/'set-launch-at-startup')
  // in this build. Adding the bridge here alone is not enough to make the
  // Settings toggle actually work -- main.js needs those handlers added too
  // (see the personal build's app.setLoginItemSettings implementation for
  // reference). Left in so the renderer call doesn't throw "not a
  // function", but it will still fail with a "no handler registered"
  // error until main.js is updated separately.
  getLaunchAtStartup: () => ipcRenderer.invoke('get-launch-at-startup'),
  setLaunchAtStartup: (enabled) => ipcRenderer.invoke('set-launch-at-startup', enabled),

  // --- Multi-Akun: satuan vs paket ---
  fotoyuTransactionDetails: (paymentInvoice, token) => ipcRenderer.invoke('fotoyu-transaction-details', { paymentInvoice, token }),
  saveMultiAccountScan: (username, eventGroups, eventLatestDate) => ipcRenderer.invoke('save-multi-account-scan', { username, eventGroups, eventLatestDate }),
  loadMultiAccountScan: (username) => ipcRenderer.invoke('load-multi-account-scan', username),
  logResendDebug: (label, data) => ipcRenderer.invoke('log-resend-debug', { label, data }),
  saveAutoResendSettings: (settings) => ipcRenderer.invoke('save-auto-resend-settings', settings),
  loadAutoResendSettings: () => ipcRenderer.invoke('load-auto-resend-settings'),

  // --- Buka Jendela Baru: upload 2 folder sekaligus secara paralel, tiap
  // jendela independen (lihat comment di main.js's openNewWindow handler) ---
  openNewWindow: () => ipcRenderer.invoke('open-new-window'),
});
