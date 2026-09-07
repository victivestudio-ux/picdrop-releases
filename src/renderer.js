function updateLicenseStatusBox({ planLabel, expiresAt, daysLeft, computerName }) {
  const statusBox = document.getElementById('licenseStatusBox');
  if (!statusBox) return;
  const computerLine = computerName ? ` · Komputer: <strong>${escapeHtml(computerName)}</strong>` : '';
  if (expiresAt) {
    const expiryText = new Date(expiresAt).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
    statusBox.innerHTML = `Paket <strong>${planLabel || '—'}</strong> · Berlaku sampai <strong>${expiryText}</strong> (${daysLeft ?? '—'} hari lagi)${computerLine}`;
  } else {
    statusBox.innerHTML = `Paket <strong>${planLabel || '—'}</strong> · Berlaku selamanya ✓${computerLine}`;
  }
}

// ---------- App version label (bottom-left of sidebar) ----------
(async () => {
  const el = document.getElementById('appVersionLabel');
  if (!el) return;
  try {
    const version = await window.api.getAppVersion();
    el.textContent = `Picdrop version ${version}`;
  } catch (e) {
    el.textContent = '';
  }
})();

// ---------- Update popup (custom design, bukan native dialog) ----------
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

window.api.onUpdateDownloaded?.((data) => {
  const overlay = document.getElementById('updateOverlay');
  if (!overlay) return;

  const versionTag = document.getElementById('updateTagVersion');
  const sizeTag = document.getElementById('updateTagSize');
  const notesList = document.getElementById('updateNotesList');

  if (versionTag) versionTag.textContent = `v${data.version}`;
  if (sizeTag) sizeTag.textContent = data.sizeMb ? `${data.sizeMb} MB` : '';

  if (notesList) {
    if (data.notes && data.notes.length > 0) {
      notesList.innerHTML = data.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
    } else {
      notesList.innerHTML = '<li>Peningkatan performa dan perbaikan bug</li>';
    }
  }

  overlay.classList.add('open');
});

document.getElementById('updateNowBtn')?.addEventListener('click', () => {
  window.api.sendUpdateChoice('install-now');
});

// Tombol "Nanti Saja" sengaja dihapus — update overlay ini sekarang wajib,
// tidak bisa di-skip/ditutup. Satu-satunya aksi yang tersedia adalah
// "Update Sekarang".

// Notifikasi update Mac -- banner non-blocking (BUKAN overlay wajib
// seperti Windows di atas), karena Mac tidak bisa auto-install. Cuma
// ngarahin ke picdrop.cloud buat download manual.
window.api.onMacUpdateAvailable?.((data) => {
  const banner = document.getElementById('macUpdateBanner');
  if (!banner) return;
  const versionEl = document.getElementById('macUpdateVersion');
  const notesEl = document.getElementById('macUpdateNotesPreview');
  if (versionEl) versionEl.textContent = `Versi ${data.version} tersedia`;
  if (notesEl) {
    notesEl.textContent = (data.notes && data.notes.length > 0)
      ? data.notes.slice(0, 2).join(' · ')
      : 'Update terbaru sudah siap diunduh.';
  }
  banner.dataset.downloadUrl = data.downloadUrl || 'https://picdrop.cloud';
  banner.style.display = 'flex';
});

document.getElementById('macUpdateDownloadBtn')?.addEventListener('click', () => {
  const banner = document.getElementById('macUpdateBanner');
  const url = banner?.dataset.downloadUrl || 'https://picdrop.cloud';
  window.api.openExternal?.(url);
});

document.getElementById('macUpdateDismissBtn')?.addEventListener('click', () => {
  const banner = document.getElementById('macUpdateBanner');
  if (banner) banner.style.display = 'none';
});

document.getElementById('tetheringSoftwareLink')?.addEventListener('click', (e) => {
  e.preventDefault();
  // Ngarah ke section khusus di picdrop.cloud yang bakal nampung link
  // download semua software tethering (Canon/Nikon/Sony/dst) -- section
  // itu perlu ditambahin ke landing page secara terpisah.
  window.api.openExternal?.('https://picdrop.cloud/#tethering-software');
});

// ---------- License activation (checked before anything else) ----------
(async () => {
  const overlay = document.getElementById('licenseOverlay');
  const res = await window.api.checkLicense();
  if (res.activated) {
    overlay.classList.remove('open');
    updateLicenseStatusBox(res);
    if (res.daysLeft != null && res.daysLeft <= 7) {
      log(`⚠️ Lisensi (${res.planLabel}) akan habis dalam ${res.daysLeft} hari.`);
    }
    return;
  }
  const noteEl = document.getElementById('licenseNote');
  if (res.error) noteEl.textContent = res.error;
  overlay.classList.add('open');
})();

document.getElementById('licenseSubmitBtn')?.addEventListener('click', async () => {
  const input = document.getElementById('licenseKeyInput');
  const noteEl = document.getElementById('licenseNote');
  const btn = document.getElementById('licenseSubmitBtn');
  const key = input.value.trim();
  if (!key) return;
  btn.disabled = true;
  btn.textContent = 'Memeriksa…';
  const res = await window.api.activateLicense(key);
  btn.disabled = false;
  btn.textContent = 'Aktifkan';
  if (!res.ok) {
    noteEl.textContent = res.error || 'Kode lisensi tidak valid.';
    noteEl.style.color = 'var(--red)';
    return;
  }
  document.getElementById('licenseOverlay').classList.remove('open');
  const checkRes = await window.api.checkLicense();
  if (checkRes.activated) updateLicenseStatusBox(checkRes);
});
document.getElementById('licenseKeyInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('licenseSubmitBtn').click();
});

// "Update Lisensi" button in Settings — reopens the same activation
// overlay even when a license is already active (e.g. upgrading from a
// trial key to a paid plan). Normally the overlay only auto-opens when
// checkLicense() reports not-activated, so without this button there'd be
// no way to enter a new key once a trial/plan is already active.
document.getElementById('changeLicenseBtn')?.addEventListener('click', () => {
  const overlay = document.getElementById('licenseOverlay');
  const noteEl = document.getElementById('licenseNote');
  const input = document.getElementById('licenseKeyInput');
  const closeBtn = document.getElementById('licenseCloseBtn');
  if (input) input.value = '';
  if (noteEl) {
    noteEl.textContent = 'Masukkan kode lisensi baru untuk mengganti paket yang sedang aktif.';
    noteEl.style.color = '';
  }
  if (closeBtn) closeBtn.style.display = '';
  overlay?.classList.add('open');
});

document.getElementById('licenseCloseBtn')?.addEventListener('click', () => {
  document.getElementById('licenseOverlay')?.classList.remove('open');
});

// ---------- Navigation ----------
const navItems = document.querySelectorAll('.nav-item');
const pages = document.querySelectorAll('.page');

navItems.forEach((btn) => {
  btn.addEventListener('click', () => {
    navItems.forEach((b) => b.classList.remove('active'));
    pages.forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('page-' + btn.dataset.page).classList.add('active');
    if (btn.dataset.page === 'tree') {
      const searchInput = document.getElementById('treeSearchInput');
      if (searchInput && !searchInput.value.trim()) showTreeHistory();
    }
    if (btn.dataset.page === 'tethering') {
      refreshTetheringSummary();
    }
    if (btn.dataset.page === 'analytics') {
      renderAccountProfileCard();
    }
    if (btn.dataset.page === 'dashboard') {
      loadDashboardSales();
    }
    if (btn.dataset.page === 'resend') {
      loadResendList();
    }
    if (btn.dataset.page === 'multiaccount') {
      loadMultiAccountDashboard();
    }
    if (btn.dataset.page === 'finance') {
      loadFinanceBalance();
      loadFinanceEventsScanCached();
    }
  });
});

// =====================================================================
// MULTI-AKUN DASHBOARD (added 2026-08-28)
// =====================================================================
// Ringkasan semua akun tersimpan sekaligus, tanpa perlu ganti-ganti akun
// aktif satu-satu. load-sessions sudah balikin token yang masih valid
// untuk SEMUA akun tersimpan (bukan cuma yang aktif) -- jadi tidak perlu
// login ulang.
//
// CATATAN (2026-08-28): fotoyuCreationsCounts(null, token).total_sold
// awalnya dipakai untuk angka "Terjual", tapi ternyata selalu balik 0
// untuk permintaan tanpa filter tanggal (field ini kelihatannya cuma
// dihitung server untuk query per-tanggal). Diganti dengan cara yang
// SAMA seperti fotoyuTopEventsBySales: fetch filter=sold TANPA tanggal
// (dipaginasi), lalu hitung dari jumlah item asli -- akurat, dan hasil
// fetch-nya di-cache per akun supaya bisa dipakai lagi kalau angkanya
// diklik (breakdown per Event > per awalan nama file), tanpa fetch ulang.
const MULTI_ACCOUNT_SAFETY_MAX_PAGES = 1000; // 1000 x 20 = 20.000 foto -- jaring pengaman scan LENGKAP (dipicu klik Event), bukan buat loading awal
const MULTI_ACCOUNT_QUICK_LOAD_PAGE_CAP = 50; // 50 x 20 = maks 1000 foto -- dipakai loading awal, biar halaman Multi-Akun kebuka cepat

let multiAccountSaldoRevealedSet = new Set(); // username-username yang lagi ditampilkan saldonya
const multiAccountSoldItemsCache = {}; // username -> array item foto terjual (dibatasi cepat, dari loading awal halaman)

// Dipakai waktu halaman Multi-Akun PERTAMA kali dimuat -- DIBATASI biar
// cepat (bukan tempatnya scan lengkap tanpa batas). Buat angka "Terjual"
// di kartu (dengan tanda "+" kalau kena batas) dan buat sample 500 foto
// tahap 1 breakdown (lihat openMultiAccountSoldBreakdown). Scan LENGKAP
// tanpa batas (buat akurasi per-Event) ada di fungsi terpisah
// fetchAllSoldItemsForAccountFull, cuma dipicu waktu Event benar-benar
// diklik -- lihat openMultiAccountEventDetailPopup.
// Fetch N halaman SEKALIGUS secara paralel per putaran (bukan satu-satu
// berurutan) -- jauh lebih cepat untuk akun dengan riwayat sangat banyak.
// Berhenti begitu ada halaman yang kosong/kurang dari 20 item (tandanya
// sudah sampai akhir data).
async function fetchSoldPagesInParallel(token, maxPage, batchSize) {
  const items = [];
  let page = 1;
  let reachedEnd = false;
  while (!reachedEnd && page <= maxPage) {
    const pageNumbers = [];
    for (let i = 0; i < batchSize && (page + i) <= maxPage; i++) pageNumbers.push(page + i);
    const results = await Promise.all(pageNumbers.map((p) => window.api.fotoyuCreationsList('', p, token, 'sold').catch(() => null)));
    for (const res of results) {
      if (!res || !res.ok || res.items.length === 0) { reachedEnd = true; break; }
      items.push(...res.items);
      if (res.items.length < 20) { reachedEnd = true; break; }
    }
    page += batchSize;
  }
  return { items, capped: !reachedEnd && page > maxPage };
}

async function fetchAllSoldItemsForAccount(token) {
  return fetchSoldPagesInParallel(token, MULTI_ACCOUNT_QUICK_LOAD_PAGE_CAP, 10);
}

// Scan LENGKAP tanpa batas (sampai jaring pengaman 20.000 foto) -- HANYA
// dipicu waktu user benar-benar klik masuk ke rincian per-Event, supaya
// loading awal halaman Multi-Akun tetap cepat.
async function fetchAllSoldItemsForAccountFull(token) {
  const { items } = await fetchSoldPagesInParallel(token, MULTI_ACCOUNT_SAFETY_MAX_PAGES, 10);
  return items;
}

function extractFilenamePrefix(title) {
  const base = String(title || '').replace(/\.[^.]+$/, '');
  const m = base.match(/^([A-Za-z_]+)/);
  const prefix = m ? m[1].replace(/_+$/, '') : '';
  return prefix || 'Lainnya';
}

async function loadMultiAccountDashboard() {
  const grid = document.getElementById('multiAccountGrid');
  const inlineArea = document.getElementById('multiAccountEventListInline');
  if (!grid) return;
  grid.innerHTML = '<div class="hint-text" style="padding:16px 0;">Memuat…</div>';
  if (inlineArea) inlineArea.innerHTML = '';

  const sessionsRes = await window.api.loadSessions();
  const accounts = sessionsRes.accounts || [];
  if (accounts.length === 0) {
    grid.innerHTML = '<div class="hint-text" style="padding:16px 0;">Belum ada akun tersimpan. Tambahkan akun lewat halaman Accounts dulu.</div>';
    return;
  }

  // Tiap akun: counts (buat Total Foto) + saldo + daftar foto terjual (buat
  // Terjual yang akurat + breakdown nanti kalau diklik), semua akun juga
  // diproses paralel -- total waktu tunggu kira-kira sama seperti memuat 1
  // akun saja, bukan N kali lebih lama.
  const results = await Promise.all(accounts.map(async (acc) => {
    const [countsRes, balanceRes, soldRes] = await Promise.all([
      window.api.fotoyuCreationsCounts(null, acc.token).catch(() => null),
      window.api.fotoyuGetBalance(acc.token).catch(() => null),
      fetchAllSoldItemsForAccount(acc.token).catch(() => ({ items: [], capped: false })),
    ]);
    multiAccountSoldItemsCache[acc.username] = soldRes.items;
    const totalFoto = countsRes && countsRes.ok && countsRes.counts ? (countsRes.counts.total_data || 0) : null;
    const terjual = soldRes.items.length;
    const terjualCapped = soldRes.capped;
    const saldo = balanceRes && balanceRes.ok
      ? (balanceRes.balance || 0) + (balanceRes.pendingBalance || 0) + (balanceRes.excessBalance || 0)
      : null;
    return { acc, totalFoto, terjual, terjualCapped, saldo };
  }));

  grid.innerHTML = results.map(({ acc, totalFoto, terjual, terjualCapped, saldo }) => {
    const initial = (acc.fullName || acc.username || '?').trim().charAt(0).toUpperCase();
    const avatarStyle = acc.photo ? `background-image:url('${acc.photo}');` : '';
    const terjualLabel = terjualCapped ? `${terjual}+` : terjual.toLocaleString('id-ID');
    const saldoText = saldo != null ? saldo.toLocaleString('id-ID') : '—';
    const revealed = multiAccountSaldoRevealedSet.has(acc.username);
    return `
      <div class="multi-account-card">
        <div class="multi-account-header">
          <div class="multi-account-avatar" style="${avatarStyle}">${acc.photo ? '' : initial}</div>
          <div>
            <div class="multi-account-name">${acc.fullName || acc.username}</div>
            <div class="multi-account-username">@${acc.username}</div>
          </div>
        </div>
        <div class="multi-account-stats">
          <div>
            <div class="multi-account-stat-value">${totalFoto != null ? totalFoto.toLocaleString('id-ID') : '—'}</div>
            <div class="multi-account-stat-label">Total Foto</div>
          </div>
          <div class="multi-account-stat-clickable" data-username="${acc.username}" title="Klik untuk lihat rincian per Event">
            <div class="multi-account-stat-value" style="cursor:pointer; text-decoration:underline dotted;">${terjualLabel}</div>
            <div class="multi-account-stat-label">Terjual</div>
          </div>
          <div>
            <div class="multi-account-stat-value multi-account-saldo" data-value="${saldoText}" data-username="${acc.username}">${revealed ? saldoText : '••••••'}</div>
            <div class="multi-account-stat-label">
              Saldo Aktif
              <span class="multi-account-eye-btn" data-username="${acc.username}" title="${revealed ? 'Sembunyikan saldo' : 'Tampilkan saldo'}">${revealed ? '🙈' : '👁'}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.multi-account-stat-clickable').forEach((el) => {
    el.addEventListener('click', () => openMultiAccountSoldBreakdown(el.dataset.username));
  });

  // Tombol mata PER-AKUN -- klik di satu kartu tidak mempengaruhi kartu
  // lain, beda dari versi awal yang 1 tombol global di header.
  grid.querySelectorAll('.multi-account-eye-btn').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const username = el.dataset.username;
      const saldoEl = grid.querySelector(`.multi-account-saldo[data-username="${username}"]`);
      if (!saldoEl) return;
      if (multiAccountSaldoRevealedSet.has(username)) {
        multiAccountSaldoRevealedSet.delete(username);
        saldoEl.textContent = '••••••';
        el.textContent = '👁';
        el.title = 'Tampilkan saldo';
      } else {
        multiAccountSaldoRevealedSet.add(username);
        saldoEl.textContent = saldoEl.dataset.value;
        el.textContent = '🙈';
        el.title = 'Sembunyikan saldo';
      }
    });
  });
}

document.getElementById('multiAccountRefreshBtn')?.addEventListener('click', loadMultiAccountDashboard);

const MULTI_ACCOUNT_CHART_COLORS = ['#22d3ee', '#a78bfa', '#f59e0b', '#34d399', '#f472b6', '#60a5fa', '#fb923c', '#4ade80', '#c084fc', '#facc15'];
let multiAccountBreakdownState = null; // { acc, eventGroups } -- dicache selama tampilan breakdown ini terbuka

// Breakdown "Terjual", SATU KALI SCAN LANGSUNG (bukan sample dulu baru
// akurat belakangan -- itu terasa membingungkan). Klik angka Terjual ->
// langsung scan SEMUA riwayat foto terjual (tanpa batas) + fetch detail
// tiap foto (buat tahu nama Event-nya, karena data mentah tidak bawa info
// itu) -> hasilnya akurat 100% dan langsung dikelompokkan per Event,
// tampil LANGSUNG di bawah kartu (bukan popup). Baru waktu klik salah
// satu Event, popup muncul (data sudah ada di cache, tidak scan ulang).
// Map <-> plain object, buat serialisasi ke JSON waktu disimpan
// (window.storage/IPC tidak bisa simpan Map langsung).
function serializeEventGroups(eventGroups) {
  const obj = {};
  for (const [eventName, prefixMap] of eventGroups.entries()) {
    obj[eventName] = Object.fromEntries(prefixMap);
  }
  return obj;
}
function deserializeEventGroups(obj) {
  const eventGroups = new Map();
  for (const eventName of Object.keys(obj || {})) {
    eventGroups.set(eventName, new Map(Object.entries(obj[eventName])));
  }
  return eventGroups;
}

// Riwayat scan disimpan per akun (mirip fitur "Scan Ulang" di Analisa
// Event) -- kalau sudah pernah scan sebelumnya, buka halaman lagi lain
// waktu langsung tampil dari cache TANPA scan ulang. Tombol "Scan Ulang"
// di daftar Event buat ambil data terbaru kalau ada penjualan baru.
// forceRescan=true melewati cache dan scan dari nol.
async function openMultiAccountSoldBreakdown(username, forceRescan) {
  const inlineArea = document.getElementById('multiAccountEventListInline');
  try {
    const accounts = (await window.api.loadSessions()).accounts || [];
    const acc = accounts.find((a) => a.username === username);
    if (!acc) return;
    if (!inlineArea) return;

    if (!forceRescan) {
    let loadErrorMsg = '';
    const hasLoadFn = typeof window.api.loadMultiAccountScan === 'function';
    if (!hasLoadFn) loadErrorMsg = 'window.api.loadMultiAccountScan tidak ditemukan';
    const cached = hasLoadFn
      ? await window.api.loadMultiAccountScan(username).catch((e) => { loadErrorMsg = String(e.message || e); return null; })
      : null;
    if (cached) {
      multiAccountBreakdownState = {
        acc,
        eventGroups: deserializeEventGroups(cached.eventGroups),
        eventLatestDate: new Map(Object.entries(cached.eventLatestDate || {})),
        scannedAt: cached.scannedAt,
      };
      renderMultiAccountEventList();
      return;
    }
    if (inlineArea && (hasLoadFn ? loadErrorMsg : true)) {
      // Belum ada cache tersimpan ATAU gagal load -- tampilkan status
      // sebentar sebelum lanjut scan, biar kelihatan kenapa scan ulang.
      inlineArea.innerHTML = `<div class="panel" style="text-align:center; padding:16px;"><p style="color:#f59e0b; font-size:13px; margin:0;">${loadErrorMsg ? ('⚠️ ' + loadErrorMsg) : 'Belum ada riwayat scan tersimpan untuk akun ini, memulai scan baru…'}</p></div>`;
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  inlineArea.innerHTML = `
    <div class="panel" style="text-align:center; padding:32px 16px;">
      <div style="margin-bottom:14px; font-weight:600;">Mengambil semua riwayat foto terjual…</div>
      <div style="max-width:360px; margin:0 auto; height:10px; border-radius:5px; background:var(--panel-2); overflow:hidden; position:relative;">
        <div class="multi-account-loading-bar"></div>
      </div>
    </div>
  `;

  const items = await fetchAllSoldItemsForAccountFull(acc.token);

  inlineArea.innerHTML = `
    <div class="panel" style="text-align:center; padding:32px 16px;">
      <div style="margin-bottom:14px; font-weight:600;">Mengelompokkan per Event… (<span id="multiAccountProgressText">0/${items.length}</span>)</div>
      <div style="max-width:360px; margin:0 auto; height:10px; border-radius:5px; background:var(--panel-2); overflow:hidden; position:relative;">
        <div class="multi-account-loading-bar"></div>
      </div>
    </div>
  `;

  const DETAIL_CONCURRENCY = 20;
  const eventGroups = new Map(); // eventName -> Map(prefix -> array item)
  const eventLatestDate = new Map(); // eventName -> tanggal foto TERBARU (original_at), proxy tanggal acara

  for (let i = 0; i < items.length; i += DETAIL_CONCURRENCY) {
    const batch = items.slice(i, i + DETAIL_CONCURRENCY);
    const details = await Promise.all(batch.map((item) => window.api.fotoyuCreationDetails(item.content_id, acc.token).catch(() => null)));
    details.forEach((detRes, batchIdx) => {
      const item = batch[batchIdx];
      const eventName = (detRes && detRes.ok && detRes.detail && detRes.detail.tags && detRes.detail.tags[0] && detRes.detail.tags[0].name) || 'Event tidak diketahui';
      const prefix = extractFilenamePrefix(item.title);
      if (!eventGroups.has(eventName)) eventGroups.set(eventName, new Map());
      const prefixMap = eventGroups.get(eventName);
      if (!prefixMap.has(prefix)) prefixMap.set(prefix, []);
      prefixMap.get(prefix).push(item);

      const dateStr = item.original_at;
      if (dateStr && (!eventLatestDate.has(eventName) || dateStr > eventLatestDate.get(eventName))) {
        eventLatestDate.set(eventName, dateStr);
      }
    });
    const checked = Math.min(i + DETAIL_CONCURRENCY, items.length);
    const progressText = document.getElementById('multiAccountProgressText');
    if (progressText) progressText.textContent = `${checked}/${items.length}`;
  }

  const scannedAt = Date.now();
  multiAccountBreakdownState = { acc, eventGroups, eventLatestDate, scannedAt };
  let saveDebugMsg = '';
  if (typeof window.api.saveMultiAccountScan === 'function') {
    const saveRes = await window.api.saveMultiAccountScan(username, serializeEventGroups(eventGroups), Object.fromEntries(eventLatestDate)).catch((e) => ({ ok: false, error: String(e.message || e) }));
    saveDebugMsg = saveRes && saveRes.ok ? '' : `⚠️ Gagal menyimpan riwayat scan: ${saveRes ? saveRes.error : 'tidak diketahui'}`;
  } else {
    saveDebugMsg = '⚠️ window.api.saveMultiAccountScan tidak ditemukan (preload.js belum ter-update dengan benar)';
  }
  renderMultiAccountEventList(saveDebugMsg);
  } catch (e) {
    // Kalau ada error apapun di dalam proses ini, tampilkan pesannya
    // di layar (bukan diam-diam gagal tanpa reaksi apapun) -- supaya
    // gampang dilaporkan/diagnosa.
    if (inlineArea) {
      inlineArea.innerHTML = `<div class="panel"><p class="hint-text">Gagal memuat rincian: ${String(e.message || e)}</p></div>`;
    }
  }
}

// Tingkat 1: daftar Event LANGSUNG di bawah kartu (bukan popup), urut
// berdasar tanggal acara terbaru (proxy dari original_at foto), jumlah
// foto sudah AKURAT 100% (bukan perkiraan lagi, karena sudah scan semua).
function renderMultiAccountEventList(debugMsg) {
  const inlineArea = document.getElementById('multiAccountEventListInline');
  if (!inlineArea || !multiAccountBreakdownState) return;
  const { acc, eventGroups, eventLatestDate, scannedAt } = multiAccountBreakdownState;

  const eventTotalOf = (prefixMap) => Array.from(prefixMap.values()).reduce((s, arr) => s + arr.length, 0);

  const sortedEvents = Array.from(eventGroups.entries()).sort((a, b) => {
    const dateA = eventLatestDate.get(a[0]) || '';
    const dateB = eventLatestDate.get(b[0]) || '';
    return dateB.localeCompare(dateA); // terbaru duluan
  });

  const rowsHtml = sortedEvents.map(([eventName, prefixMap], idx) => {
    const eventTotal = eventTotalOf(prefixMap);
    const color = MULTI_ACCOUNT_CHART_COLORS[idx % MULTI_ACCOUNT_CHART_COLORS.length];
    return `
      <div class="multi-account-event-row" data-event="${encodeURIComponent(eventName)}">
        <span style="font-weight:600; display:flex; align-items:center; gap:8px;">
          <span style="width:10px; height:10px; border-radius:3px; background:${color}; flex-shrink:0;"></span>
          ${eventName}
        </span>
        <span class="hint-text">${eventTotal} foto ›</span>
      </div>
    `;
  }).join('') || '<div class="hint-text">Tidak ada foto terjual.</div>';

  const scannedAtText = scannedAt
    ? new Date(scannedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';

  const debugHtml = debugMsg ? `<p style="margin:0 0 10px; color:#f59e0b; font-size:13px;">${debugMsg}</p>` : '';

  inlineArea.innerHTML = `
    <div class="panel">
      <div class="panel-title-row" style="display:flex; justify-content:space-between; align-items:center;">
        <div class="panel-title">Rincian Terjual — ${acc.fullName || acc.username}</div>
        <button class="btn btn-outline btn-sm" id="multiAccountRescanBtn">🔄 Scan Ulang</button>
      </div>
      ${debugHtml}
      <p class="hint-text" style="margin:4px 0 14px;">Terakhir di-scan: ${scannedAtText} — kalau ada penjualan baru sejak itu, klik "Scan Ulang". Klik salah satu Event untuk lihat rincian per fotografer/kamera.</p>
      ${rowsHtml}
    </div>
  `;
  document.getElementById('multiAccountRescanBtn')?.addEventListener('click', () => openMultiAccountSoldBreakdown(acc.username, true));
  inlineArea.querySelectorAll('.multi-account-event-row').forEach((el) => {
    el.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:8px; cursor:pointer; margin-bottom:6px; transition:background .15s;';
    el.addEventListener('mouseenter', () => { el.style.background = 'var(--panel-2)'; });
    el.addEventListener('mouseleave', () => { el.style.background = ''; });
    el.addEventListener('click', () => openMultiAccountEventDetailPopup(decodeURIComponent(el.dataset.event)));
  });
}

// Tingkat 2 (POPUP): data sudah lengkap dari scan tunggal di atas, jadi
// di sini TIDAK ADA scan tambahan lagi -- langsung render.
function openMultiAccountEventDetailPopup(eventName) {
  let overlay = document.getElementById('multiAccountBreakdownOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'multiAccountBreakdownOverlay';
    overlay.className = 'gallery-overlay';
    // Inline eksplisit sebagai jaring pengaman -- pastikan overlay ini
    // SELALU center penuh layar, terlepas dari aturan CSS lain manapun.
    overlay.style.cssText = 'display:none; position:fixed; inset:0; background:rgba(15,23,42,.55); z-index:200;';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.remove('open'); });
  }
  overlay.classList.add('open');
  overlay.style.display = 'block';
  renderMultiAccountEventDetail(eventName);
}

function renderMultiAccountEventDetail(eventName) {
  const overlay = document.getElementById('multiAccountBreakdownOverlay');
  if (!overlay || !multiAccountBreakdownState) return;
  const { eventGroups } = multiAccountBreakdownState;
  const prefixMap = eventGroups.get(eventName);
  if (!prefixMap) return;

  const entries = Array.from(prefixMap.entries())
    .map(([prefix, arr]) => [prefix, arr, arr.length])
    .sort((a, b) => b[2] - a[2]);
  const eventTotal = entries.reduce((s, [, , total]) => s + total, 0);
  const maxCount = Math.max(...entries.map(([, , total]) => total), 1);

  // Cuma nama awalan file (fotografer/kamera) + jumlah foto -- label
  // Satuan/Paket dihapus (dulu cuma estimasi pola, bukan data pasti).
  const rowsHtml = entries.map(([prefix, arr, total], idx) => {
    const widthPct = (total / maxCount) * 100; // lebar bar dibanding awalan nama file paling laku
    const color = MULTI_ACCOUNT_CHART_COLORS[idx % MULTI_ACCOUNT_CHART_COLORS.length];
    return `
      <div class="multi-account-event-row" data-prefix="${encodeURIComponent(prefix)}" style="margin-bottom:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; margin-bottom:4px;">
          <span style="font-weight:600;">${prefix}</span>
          <span class="hint-text">${total} foto ›</span>
        </div>
        <div style="width:${widthPct}%; height:14px; border-radius:5px; background:${color}; transition:width .4s;"></div>
      </div>
    `;
  }).join('');

  const noteHtml = `<p class="hint-text" style="margin:0 0 14px;">Klik salah satu baris untuk lihat daftar fotonya.</p>`;

  overlay.innerHTML = `
    <div class="gallery-card photo-detail-card" style="position:fixed; top:50%; left:calc(50% + 130px); transform:translate(-50%,-50%); width:90%;">
      <div class="gallery-header">
        <button class="btn btn-outline btn-sm" id="multiAccountBackBtn" style="margin-right:8px;">← Kembali</button>
        <h3 style="flex:1;">${eventName} <span class="hint-text">(${eventTotal} foto)</span></h3>
        <button class="gallery-close" id="multiAccountBreakdownCloseBtn">✕</button>
      </div>
      <div style="padding:16px; max-height:65vh; overflow-y:auto;">${noteHtml}${rowsHtml}</div>
    </div>
  `;
  document.getElementById('multiAccountBreakdownCloseBtn').addEventListener('click', () => { overlay.classList.remove('open'); overlay.style.display = 'none'; });
  document.getElementById('multiAccountBackBtn').addEventListener('click', () => { overlay.classList.remove('open'); overlay.style.display = 'none'; });
  overlay.querySelectorAll('.multi-account-event-row').forEach((el) => {
    el.addEventListener('click', () => renderMultiAccountPrefixPhotos(eventName, decodeURIComponent(el.dataset.prefix)));
  });
}

// Tingkat 3: daftar foto ASLI (thumbnail) dari 1 awalan nama file di 1
// Event -- item.url sudah ada dari data yang sudah difetch sebelumnya,
// tidak perlu fetch tambahan lagi.
function renderMultiAccountPrefixPhotos(eventName, prefix) {
  const overlay = document.getElementById('multiAccountBreakdownOverlay');
  if (!overlay || !multiAccountBreakdownState) return;
  const { eventGroups } = multiAccountBreakdownState;
  const items = (eventGroups.get(eventName) || new Map()).get(prefix) || [];

  const gridHtml = items.map((item, idx) => `
    <div class="multi-account-photo-thumb" data-idx="${idx}" style="border-radius:8px; overflow:hidden; background:var(--panel-2); aspect-ratio:1; cursor:zoom-in;">
      <img src="${item.url || ''}" style="width:100%; height:100%; object-fit:cover; display:block;" alt="" onerror="this.style.visibility='hidden'" />
    </div>
  `).join('') || '<div class="hint-text">Tidak ada foto.</div>';

  overlay.innerHTML = `
    <div class="gallery-card photo-detail-card" style="position:fixed; top:50%; left:calc(50% + 130px); transform:translate(-50%,-50%); width:90%;">
      <div class="gallery-header">
        <button class="btn btn-outline btn-sm" id="multiAccountBackBtn" style="margin-right:8px;">← Kembali</button>
        <h3 style="flex:1;">${prefix} — ${eventName} <span class="hint-text">(${items.length} foto)</span></h3>
        <button class="gallery-close" id="multiAccountBreakdownCloseBtn">✕</button>
      </div>
      <div style="padding:16px; max-height:65vh; overflow-y:auto; display:grid; grid-template-columns:repeat(auto-fill, minmax(110px, 1fr)); gap:8px;">${gridHtml}</div>
    </div>
  `;
  overlay.querySelectorAll('.multi-account-photo-thumb').forEach((el) => {
    el.addEventListener('click', () => openMultiAccountPhotoLightbox(items, parseInt(el.dataset.idx, 10)));
  });
  document.getElementById('multiAccountBreakdownCloseBtn').addEventListener('click', () => { overlay.classList.remove('open'); overlay.style.display = 'none'; });
  document.getElementById('multiAccountBackBtn').addEventListener('click', () => renderMultiAccountEventDetail(eventName));
}

// "Buka Panduan Lengkap" button inside Settings — jumps straight to the
// Panduan page, same as clicking the sidebar nav item.
document.getElementById('openGuideFromSettingsBtn')?.addEventListener('click', () => {
  document.querySelector('.nav-item[data-page="guide"]')?.click();
});

// ---------- System stats ----------
let cachedCpuCores = 4; // fallback sampai stats pertama datang
async function refreshStats() {
  const stats = await window.api.systemStats();
  document.getElementById('cpuBar').style.width = stats.cpu + '%';
  document.getElementById('cpuVal').textContent = stats.cpu + '%';
  document.getElementById('ramBar').style.width = stats.ram + '%';
  document.getElementById('ramVal').textContent = stats.ram + '%';
  if (stats.cpuCores) cachedCpuCores = stats.cpuCores;
}
setInterval(refreshStats, 1500);
refreshStats();

// Estimasi kecepatan (foto/detik) berdasarkan performa ASLI yang pernah
// tercatat di komputer & koneksi ini (rata-rata dari beberapa batch upload
// terakhir — otomatis mencerminkan spek CPU + kecepatan internet yang
// sesungguhnya, bukan angka tetap). Kalau belum ada riwayat sama sekali
// (baru pertama kali pakai), pakai perkiraan kasar dari jumlah core CPU.
function estimateSpeedPerSecond() {
  if (speedSamples.length > 0) {
    const recent = speedSamples.slice(-10);
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  }
  return Math.max(2, Math.round(cachedCpuCores * 0.8));
}

function formatDurationEstimate(fileCount) {
  const speed = estimateSpeedPerSecond();
  const estSeconds = Math.ceil(fileCount / speed);
  const mins = Math.floor(estSeconds / 60);
  const secs = estSeconds % 60;
  const speedLabel = speed.toFixed(1);
  return mins > 0
    ? `~${mins}m ${secs}s (±${speedLabel} foto/detik)`
    : `~${secs}s (±${speedLabel} foto/detik)`;
}

// ---------- FotoTree search autocomplete (live from FotoYu) ----------
let selectedFototreeTagId = null;
let selectedFototreeLocation = null;
let fototreeSearchTimer = null;

const fototreeInput = document.getElementById('fototree');
const suggestionsBox = document.getElementById('fototreeSuggestions');

fototreeInput?.addEventListener('input', () => {
  selectedFototreeTagId = null; // typing invalidates the previous selection
  selectedFototreeLocation = null;
  const q = fototreeInput.value.trim();
  clearTimeout(fototreeSearchTimer);

  if (q.length < 3) {
    suggestionsBox.classList.remove('open');
    suggestionsBox.innerHTML = '';
    return;
  }

  suggestionsBox.innerHTML = '<div class="suggestions-empty">Mencari…</div>';
  suggestionsBox.classList.add('open');

  fototreeSearchTimer = setTimeout(async () => {
    const token = document.getElementById('apiToken')?.value || '';
    const res = await window.api.fotoyuSearchFototree(q, token);
    suggestionsBox.innerHTML = '';

    if (!res.ok) {
      const err = document.createElement('div');
      err.className = 'suggestions-empty';
      err.textContent = res.error;
      suggestionsBox.appendChild(err);
      return;
    }
    if (res.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'suggestions-empty';
      empty.textContent = 'Tidak ada FotoTree yang cocok.';
      suggestionsBox.appendChild(empty);
      return;
    }
    res.items.forEach((item) => {
      const el = document.createElement('div');
      el.className = 'suggestion-item';
      el.innerHTML = `<span>${item.name}</span><span class="sug-count">${(item.location && item.location.name) || ''}</span>`;
      el.addEventListener('click', () => {
        fototreeInput.value = item.name;
        selectedFototreeTagId = item.tagId;
        selectedFototreeLocation = item.location || null;
        suggestionsBox.classList.remove('open');
        refreshFeeBreakdown();
      });
      suggestionsBox.appendChild(el);
    });
  }, 350); // debounce so we don't fire a request on every keystroke
});

document.addEventListener('click', (e) => {
  if (fototreeInput && !fototreeInput.contains(e.target) && !suggestionsBox.contains(e.target)) {
    suggestionsBox.classList.remove('open');
  }
});

// ---------- Source folder / mode tabs ----------
let currentMode = 'foto';
let currentFolder = null;
let scannedFiles = [];
let pickedFilesOverride = null; // array of {path,name,size,mtime} when "Pilih Media" is used instead of a folder

// Dipakai baik dari mode folder maupun mode pilih-media-satuan, supaya
// label tombol "Mulai Upload" selalu nunjukin jumlah file yang benar,
// dan tombolnya balik aktif/bertuliskan "Mulai Upload" tiap kali user
// pilih folder/media baru.
function updateFilesReadyUI(count) {
  const readyEl = document.getElementById('filesReadyCount');
  if (readyEl) readyEl.textContent = count.toLocaleString('id-ID');
  const btn = document.getElementById('startUploadBtn');
  if (btn) {
    btn.textContent = `↑ Mulai Upload (${count.toLocaleString('id-ID')} File)`;
    btn.disabled = count === 0;
  }
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    currentMode = tab.dataset.mode;
    if (currentFolder) scanCurrentFolder();
  });
});

document.getElementById('changeFolderBtn').addEventListener('click', async () => {
  const folder = await window.api.pickFolder();
  if (!folder) return;
  pickedFilesOverride = null; // pilih folder baru membatalkan pilihan media manual sebelumnya
  currentFolder = folder;
  document.getElementById('folderPath').value = folder;
  const display = document.getElementById('folderPathDisplay');
  const dropzone = document.getElementById('folderDropzone');
  if (display) display.textContent = folder;
  if (dropzone) dropzone.classList.add('has-folder');
  const startBtn0 = document.getElementById('startUploadBtn');
  if (startBtn0) startBtn0.textContent = '↑ Mulai Upload'; // teks sementara, jumlah file diisi setelah scan selesai
  await scanCurrentFolder();
});

document.getElementById('pickMediaBtn')?.addEventListener('click', async () => {
  const files = await window.api.pickFiles(currentMode);
  if (!files || files.length === 0) return;
  pickedFilesOverride = files;
  currentFolder = null; // tidak ada satu folder tunggal — sumbernya file-file terpilih manual
  scannedFiles = files;

  const display = document.getElementById('folderPathDisplay');
  const dropzone = document.getElementById('folderDropzone');
  if (display) display.textContent = `${files.length} file dipilih manual`;
  if (dropzone) dropzone.classList.add('has-folder');
  document.getElementById('scanMeta').textContent = formatDurationEstimate(files.length);  updateFilesReadyUI(files.length);

  // Preview EXIF date dari file pertama, sama seperti mode folder.
  if (!document.getElementById('customDate')?.checked) {
    const exifRes = await window.api.getExifDate(files[0].path);
    if (exifRes.ok) {
      const d = new Date(exifRes.iso);
      document.getElementById('uploadDate').value = d.toISOString().slice(0, 10);
      document.getElementById('uploadTime').value = d.toTimeString().slice(0, 5);
    }
  }
});

// Buka jendela Picdrop kedua — upload/tethering/tree-scan 2+ folder sekaligus
// secara paralel, jendela baru adalah instance app penuh dengan state
// sendiri untuk fitur-fitur itu (lihat uploadSessions/tetheringSessions/
// treeScanSessions per-window di main.js). Dibatasi maksimal 2 jendela
// tambahan (total maksimal 3 jendela) — main.js yang menegakkan batas ini
// dan mengembalikan { ok:false, error } kalau sudah penuh.
document.getElementById('openNewWindowBtn')?.addEventListener('click', async () => {
  const res = await window.api.openNewWindow();
  if (res && res.ok === false) {
    alert(res.error || 'Tidak bisa membuka jendela baru.');
  }
});

async function scanCurrentFolder() {
  document.getElementById('scanMeta').textContent = 'Memindai…';
  const recursive = document.getElementById('subfolderToggle')?.checked ?? true;
  const result = await window.api.scanFolder(currentFolder, currentMode, recursive);
  if (!result.ok) {
    document.getElementById('scanMeta').textContent = result.error;
    return;
  }
  document.getElementById('filesReadyCount').textContent = result.count.toLocaleString('id-ID');
  updateFilesReadyUI(result.count);
  document.getElementById('scanMeta').textContent = result.count > 0
    ? formatDurationEstimate(result.count)
    : 'Pilih folder untuk lihat estimasi';

  // Preview the auto-detected date/time (from the first matching file's
  // EXIF) in the disabled Tanggal/Waktu fields, so it's clear what will be
  // used per-photo unless "Tanggal custom" is turned on.
  if (result.count > 0 && !document.getElementById('customDate')?.checked) {
    const firstFiles = await window.api.listFiles(currentFolder, currentMode, recursive);
    if (firstFiles.length > 0) {
      const exifRes = await window.api.getExifDate(firstFiles[0].path);
      if (exifRes.ok) {
        const d = new Date(exifRes.iso);
        document.getElementById('uploadDate').value = d.toISOString().slice(0, 10);
        document.getElementById('uploadTime').value = d.toTimeString().slice(0, 5);
      }
    }
  }
}

document.getElementById('subfolderToggle')?.addEventListener('change', () => {
  if (currentFolder) scanCurrentFolder();
});

// ---------- Preview toggle ----------
document.getElementById('previewToggle').addEventListener('change', async (e) => {
  const box = document.getElementById('allContentBox');
  if (!e.target.checked) {
    box.textContent = 'Preview mati — nyalakan toggle "Tampilkan thumbnail" untuk lihat foto';
    return;
  }
  if (!currentFolder && !pickedFilesOverride) {
    box.textContent = 'Pilih folder atau media dulu untuk melihat isi.';
    e.target.checked = false;
    return;
  }
  box.textContent = 'Memuat daftar file…';
  const files = pickedFilesOverride || await window.api.listFiles(currentFolder, currentMode);
  scannedFiles = files;
  box.innerHTML = '';
  const toShow = files.slice(0, 60);
  toShow.forEach((f) => {
    const div = document.createElement('div');
    div.className = 'thumb thumb-loading';
    div.textContent = f.name.length > 14 ? f.name.slice(0, 12) + '…' : f.name;
    div.dataset.path = f.path;
    box.appendChild(div);
  });
  if (files.length > 60) {
    const more = document.createElement('div');
    more.className = 'thumb';
    more.textContent = `+${files.length - 60} lagi`;
    box.appendChild(more);
  }

  // Load real image thumbnails asynchronously, a few at a time, so the UI
  // doesn't block while sharp processes potentially dozens of files.
  const thumbDivs = Array.from(box.querySelectorAll('.thumb-loading'));
  const CONCURRENCY = 4;
  let idx = 0;
  async function loadNext() {
    while (idx < thumbDivs.length) {
      const div = thumbDivs[idx++];
      const res = await window.api.getThumbnail(div.dataset.path);
      if (res.ok) {
        div.style.backgroundImage = `url(${res.dataUrl})`;
        div.textContent = '';
        div.classList.add('thumb-image');
      }
      div.classList.remove('thumb-loading');
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, loadNext));
});

document.getElementById('customDate')?.addEventListener('change', (e) => {
  document.getElementById('uploadDate').disabled = !e.target.checked;
  document.getElementById('uploadTime').disabled = !e.target.checked;
});

// ---------- Presets (price + FotoTree, persisted to disk) ----------
let presets = {};
const presetSelect = document.getElementById('presetSelect');

async function loadPresetsFromDisk() {
  presets = await window.api.loadPresets();
  Object.keys(presets).forEach((name) => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    presetSelect.appendChild(opt);
  });
}
loadPresetsFromDisk();

document.getElementById('savePresetBtn')?.addEventListener('click', () => {
  document.getElementById('presetNameRow').style.display = 'flex';
  document.getElementById('presetNameInput').value = '';
  document.getElementById('presetNameInput').focus();
});

document.getElementById('presetNameCancelBtn')?.addEventListener('click', () => {
  document.getElementById('presetNameRow').style.display = 'none';
});

document.getElementById('presetNameConfirmBtn')?.addEventListener('click', () => {
  const name = document.getElementById('presetNameInput').value.trim();
  if (!name) return;
  presets[name] = {
    basePrice: document.getElementById('basePrice').value,
    fototree: document.getElementById('fototree').value,
    tagId: selectedFototreeTagId,
    location: selectedFototreeLocation,
    autoChunkEnabled: document.getElementById('autoChunkEnabled')?.checked ?? true,
    autoChunkSize: document.getElementById('autoChunkSize')?.value || '15000',
  };
  if (![...presetSelect.options].some((o) => o.value === name)) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    presetSelect.appendChild(opt);
  }
  presetSelect.value = name;
  document.getElementById('presetNameRow').style.display = 'none';
  window.api.savePresets(presets);
});

document.getElementById('presetNameInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('presetNameConfirmBtn').click();
  if (e.key === 'Escape') document.getElementById('presetNameCancelBtn').click();
});

document.getElementById('deletePresetBtn')?.addEventListener('click', () => {
  const name = presetSelect.value;
  if (!name || !presets[name]) return;
  delete presets[name];
  [...presetSelect.options].forEach((o) => { if (o.value === name) o.remove(); });
  presetSelect.value = '';
  window.api.savePresets(presets);
});

presetSelect?.addEventListener('change', () => {
  const p = presets[presetSelect.value];
  if (!p) return;
  document.getElementById('basePrice').value = p.basePrice;
  document.getElementById('fototree').value = p.fototree;
  selectedFototreeTagId = p.tagId;
  selectedFototreeLocation = p.location;
  const autoChunkEl = document.getElementById('autoChunkEnabled');
  const autoChunkSizeEl = document.getElementById('autoChunkSize');
  if (autoChunkEl) autoChunkEl.checked = p.autoChunkEnabled ?? true;
  if (autoChunkSizeEl) autoChunkSizeEl.value = p.autoChunkSize || '15000';
  refreshFeeBreakdown();
});

// ---------- Tree Analyzer ----------
let treeListIsHistory = false;

function selectTreeCard(item, row) {
  const listPanel = document.getElementById('treeListPanel');
  document.querySelectorAll('.tree-card-row.active').forEach((r) => r.classList.remove('active'));
  if (!treeListIsHistory) {
    // For fresh search results, drop the other recommendations once one is picked.
    Array.from(listPanel.children).forEach((child) => {
      if (child !== row) child.remove();
    });
  }
  row.classList.add('active');
  renderTreeDetail(item);
}

function buildTreeCardRow(item, metaText) {
  const row = document.createElement('div');
  row.className = 'tree-card-row';
  row.innerHTML = `
    <img class="tree-card-thumb" src="${item.url || ''}" alt="" onerror="this.style.visibility='hidden'" />
    <div class="tree-card-info">
      <div class="tree-card-name">${item.name}${item.status === 'VERIFIED' ? ' <span class="verified-check" title="Verified">✓</span>' : ''}</div>
      <div class="tree-card-meta">${metaText}</div>
    </div>
    <button class="btn btn-danger-outline btn-sm tree-card-delete-btn">Hapus</button>
  `;
  row.addEventListener('click', (e) => {
    if (e.target.closest('.tree-card-delete-btn')) return; // let the delete button handle its own click
    selectTreeCard(item, row);
  });
  row.querySelector('.tree-card-delete-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    await window.api.removeTreeScan(item.id);
    row.remove();
  });
  return row;
}

async function runTreeSearch() {
  const q = document.getElementById('treeSearchInput').value.trim();
  const listPanel = document.getElementById('treeListPanel');
  if (q.length < 3) {
    listPanel.innerHTML = '<div class="empty-hint">Ketik minimal 3 huruf untuk mencari event.</div>';
    return;
  }
  treeListIsHistory = false;
  listPanel.innerHTML = '<div class="empty-hint">Mencari…</div>';
  const token = document.getElementById('apiToken')?.value || '';
  const res = await window.api.fotoyuSearchFototree(q, token);
  if (!res.ok) {
    listPanel.innerHTML = `<div class="empty-hint">${res.error}</div>`;
    return;
  }
  if (res.items.length === 0) {
    listPanel.innerHTML = '<div class="empty-hint">Tidak ada event yang cocok.</div>';
    return;
  }
  listPanel.innerHTML = '';
  res.items.forEach((item) => {
    const metaText = (item.location && item.location.name) || '';
    listPanel.appendChild(buildTreeCardRow(item, metaText));
  });
}

async function showTreeHistory() {
  const listPanel = document.getElementById('treeListPanel');
  treeListIsHistory = true;
  listPanel.innerHTML = '<div class="empty-hint">Memuat riwayat…</div>';
  const history = await window.api.listTreeScans();
  if (!history || history.length === 0) {
    listPanel.innerHTML = '<div class="empty-hint">Belum ada riwayat scan.<br/>Cari event di atas untuk mulai.</div>';
    return;
  }
  listPanel.innerHTML = '';
  history.forEach((entry) => {
    const item = entry.item || { name: entry.treeId, id: entry.treeId };
    const scannedAtText = new Date(entry.scannedAt).toLocaleDateString('id-ID');
    const metaText = `${entry.sellers.length} sellers · di-scan ${scannedAtText}`;
    listPanel.appendChild(buildTreeCardRow(item, metaText));
  });
}

function renderTreeDetail(item) {
  const panel = document.getElementById('treeDetailPanel');
  panel.innerHTML = `
    <div class="tree-detail-content">
      <div class="tree-detail-header">
        <img class="tree-detail-thumb" src="${item.url || ''}" alt="" onerror="this.style.visibility='hidden'" />
        <div class="tree-detail-header-info">
          <h3>${item.name}${item.status === 'VERIFIED' ? ' <span class="verified-check" title="Verified">✓</span>' : ''}</h3>
          <div class="tree-detail-badges">
            <span>📍 ${(item.location && item.location.name) || '—'}</span>
            <span id="treeSellerCountBadge">👥 —</span>
          </div>
        </div>
        <div class="tree-detail-header-actions">
          <button class="btn btn-primary btn-sm" id="scanSellersBtn">Scan Seller</button>
          <button class="btn btn-outline btn-sm" id="exportSellersBtn" style="display:none;">Export CSV</button>
        </div>
      </div>

      <div class="tree-detail-meta-row">
        <span>Status: ${item.status === 'VERIFIED' ? 'Terverifikasi' : item.status === 'NON_PUBLIC' ? 'Tidak Publik' : item.status === 'PUBLIC' ? 'Publik' : (item.status || '—')}</span>
        <span id="treeTotalPhotosBadge">Total foto: Memuat…</span>
        <span id="sellerScanStatus" class="hint-text"></span>
      </div>

      <input type="text" id="sellerFilterInput" class="seller-filter-input" placeholder="Filter nama atau username…" style="display:none;" />
      <div id="sellerTableWrap"></div>
    </div>
  `;

  let lastScanTotal = null;
  let currentSellers = [];

  // Fetch full detail (for count_memory / total photo count)
  (async () => {
    const token = document.getElementById('apiToken')?.value || '';
    const res = await window.api.fotoyuTreeDetail(item.id, token);
    const badge = document.getElementById('treeTotalPhotosBadge');
    if (!badge) return; // user navigated away
    if (res.ok && res.detail) {
      lastScanTotal = res.detail.count_memory;
      badge.textContent = `Total foto: ${(res.detail.count_memory || 0).toLocaleString('id-ID')}`;
    } else {
      badge.textContent = 'Total foto: —';
    }
  })();

  function renderSellerTable(sellers, total, extraStatus) {
    currentSellers = sellers;
    const statusEl = document.getElementById('sellerScanStatus');
    const wrap = document.getElementById('sellerTableWrap');
    const filterInput = document.getElementById('sellerFilterInput');
    if (!statusEl || !wrap) return;
    statusEl.textContent = `${sellers.length} seller · ${total.toLocaleString('id-ID')} foto terindeks${extraStatus || ''}`;
    document.getElementById('treeSellerCountBadge').textContent = `👥 ${sellers.length} sellers`;
    filterInput.style.display = 'block';
    filterInput.value = '';
    drawSellerRows(sellers);

    const exportBtn = document.getElementById('exportSellersBtn');
    exportBtn.style.display = 'inline-block';
    exportBtn.onclick = () => {
      const csvRows = [['#', 'Username', 'Leaves', '%'].join(',')];
      sellers.forEach((s, i) => csvRows.push([i + 1, s.username, s.count, s.percent.toFixed(1)].join(',')));
      const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${item.alias || item.name}-sellers.csv`;
      a.click();
      URL.revokeObjectURL(url);
    };
  }

  function drawSellerRows(sellers) {
    const wrap = document.getElementById('sellerTableWrap');
    if (!wrap) return;
    const rowsHtml = sellers.map((s, i) => `
      <tr class="seller-row-clickable" data-username="${s.username}">
        <td>#${i + 1}</td>
        <td><img class="seller-avatar" src="${s.photo || ''}" alt="" onerror="this.style.visibility='hidden'" /></td>
        <td>${s.username}</td>
        <td>${s.count.toLocaleString('id-ID')}</td>
        <td>${s.percent.toFixed(1)}%</td>
      </tr>
    `).join('');
    wrap.innerHTML = `
      <table class="table seller-table">
        <thead><tr><th>#</th><th></th><th>Username</th><th>Leaves</th><th>%</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="5" class="empty-hint">Tidak ada yang cocok.</td></tr>'}</tbody>
      </table>
    `;
    wrap.querySelectorAll('.seller-row-clickable').forEach((tr) => {
      tr.addEventListener('click', () => {
        const seller = sellers.find((s) => s.username === tr.dataset.username);
        if (seller) openSellerGallery(seller);
      });
    });
  }

  function openSellerGallery(seller) {
    let overlay = document.getElementById('sellerGalleryOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'sellerGalleryOverlay';
      overlay.className = 'gallery-overlay';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.remove('open');
      });
    }
    const photos = seller.photos || [];
    let gridHtml;
    if (photos.length === 0 && seller.count > 0) {
      gridHtml = `<p class="empty-hint" style="grid-column:1/-1;">Data foto belum tersimpan untuk hasil scan ini (dibuat sebelum fitur galeri ada). Klik "Scan Ulang" di atas untuk memuat galerinya.</p>`;
    } else {
      // Show ALL photos (scrollable grid); lazy-loading keeps this light
      // since the browser only fetches images as they scroll into view.
      gridHtml = photos.map((url) => `<img class="gallery-thumb" src="${url}" loading="lazy" alt="" />`).join('');
    }
    overlay.innerHTML = `
      <div class="gallery-card">
        <div class="gallery-header">
          <h3>${seller.username} · ${seller.count.toLocaleString('id-ID')} leaves</h3>
          <button class="gallery-close" id="sellerGalleryCloseBtn">✕</button>
        </div>
        <div class="gallery-grid" id="sellerGalleryGrid">${gridHtml}</div>
      </div>
    `;
    document.getElementById('sellerGalleryCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));
    document.getElementById('sellerGalleryGrid')?.querySelectorAll('.gallery-thumb').forEach((img) => {
      img.addEventListener('click', () => openLightbox(img.src));
    });
    overlay.classList.add('open');
  }

  function openLightbox(src) {
    let lightbox = document.getElementById('photoLightbox');
    if (!lightbox) {
      lightbox = document.createElement('div');
      lightbox.id = 'photoLightbox';
      lightbox.className = 'lightbox-overlay';
      lightbox.innerHTML = `
        <button class="lightbox-close" id="lightboxCloseBtn">✕</button>
        <img id="lightboxImg" class="lightbox-img" src="" alt="" />
      `;
      document.body.appendChild(lightbox);
      lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) lightbox.classList.remove('open');
      });
      document.getElementById('lightboxCloseBtn').addEventListener('click', () => lightbox.classList.remove('open'));
    }
    document.getElementById('lightboxImg').src = src;
    lightbox.classList.add('open');
  }

  document.getElementById('sellerFilterInput')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    const filtered = q ? currentSellers.filter((s) => s.username.toLowerCase().includes(q)) : currentSellers;
    drawSellerRows(filtered);
  });

  // Load a previously-saved scan for this tree, if any, so we don't force a
  // rescan every time the app is reopened.
  (async () => {
    const cached = await window.api.loadTreeScan(item.id);
    if (!cached) return;
    const scannedAtText = new Date(cached.scannedAt).toLocaleString('id-ID');
    renderSellerTable(cached.sellers, cached.total, ` · terakhir di-scan ${scannedAtText}`);
    const btn = document.getElementById('scanSellersBtn');
    if (btn) btn.textContent = 'Scan Ulang';
  })();

  document.getElementById('scanSellersBtn')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('sellerScanStatus');
    const wrap = document.getElementById('sellerTableWrap');
    const btn = document.getElementById('scanSellersBtn');
    btn.disabled = true;
    statusEl.textContent = '';
    wrap.innerHTML = `
      <div class="scan-progress-circle-wrap">
        <svg class="scan-progress-ring" viewBox="0 0 120 120">
          <circle class="scan-ring-track" cx="60" cy="60" r="52"></circle>
          <circle id="scanRingFill" class="scan-ring-fill" cx="60" cy="60" r="52"></circle>
        </svg>
        <div class="scan-ring-label">
          <div id="scanRingCount">0</div>
          <div class="scan-ring-sub">foto dipindai</div>
        </div>
      </div>
    `;

    const token = document.getElementById('apiToken')?.value || '';
    const res = await window.api.fotoyuTreeScanSellers(item.id, token, lastScanTotal);
    btn.disabled = false;

    if (!res.ok) {
      statusEl.textContent = `Gagal memindai: ${res.error || ''}`;
      wrap.innerHTML = '';
      return;
    }
    renderSellerTable(res.sellers, res.total, res.cancelled ? ' (dihentikan)' : '');
    btn.textContent = 'Scan Ulang';

    // Auto-save (with item metadata) so this shows up in Riwayat and doesn't
    // need rescanning next time the app opens.
    if (!res.cancelled) window.api.saveTreeScan(item.id, item, res.sellers, res.total);
  });
}

const SCAN_RING_CIRCUMFERENCE = 326.7256;

window.api.onTreeScanProgress((data) => {
  const ring = document.getElementById('scanRingFill');
  const countEl = document.getElementById('scanRingCount');
  if (!ring || !countEl) return;
  const pct = data.expectedTotal ? Math.min(100, (data.fetched / data.expectedTotal) * 100) : 0;
  ring.style.strokeDashoffset = SCAN_RING_CIRCUMFERENCE - (pct / 100) * SCAN_RING_CIRCUMFERENCE;
  countEl.textContent = data.expectedTotal
    ? `${data.fetched.toLocaleString('id-ID')} / ${data.expectedTotal.toLocaleString('id-ID')}`
    : data.fetched.toLocaleString('id-ID');
});

document.getElementById('treeHistoryBtn')?.addEventListener('click', showTreeHistory);

document.getElementById('treeSearchBtn')?.addEventListener('click', runTreeSearch);
document.getElementById('treeSearchInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runTreeSearch();
});
let treeSearchDebounce = null;
document.getElementById('treeSearchInput')?.addEventListener('input', () => {
  clearTimeout(treeSearchDebounce);
  treeSearchDebounce = setTimeout(runTreeSearch, 350);
});

// ---------- Analytics ----------
// ---------- Dashboard: Event Terpopuler (top events by recent sales) ----------
async function loadTopEvents() {
  const box = document.getElementById('eventTerpopulerBox');
  const statusEl = document.getElementById('topEventsStatus');
  const btn = document.getElementById('loadTopEventsBtn');
  const token = document.getElementById('apiToken')?.value || '';
  btn.disabled = true;
  box.textContent = '';
  box.style.display = 'block';
  statusEl.textContent = 'Mengambil sampel penjualan terbaru…';

  const res = await window.api.fotoyuTopEventsBySales(token);
  btn.disabled = false;

  if (!res.ok) {
    statusEl.textContent = '';
    box.style.display = 'flex';
    box.textContent = `Gagal memuat: ${res.error || ''}`;
    return;
  }
  if (res.events.length === 0) {
    statusEl.textContent = '';
    box.style.display = 'flex';
    box.textContent = 'Belum ada penjualan yang tercatat.';
    return;
  }
  statusEl.textContent = `Berdasarkan ${res.sampledCount.toLocaleString('id-ID')} penjualan terbaru`;
  box.style.display = 'block';
  box.innerHTML = res.events.map((ev, i) => `
    <div class="top-event-row">
      <span class="top-event-rank">#${i + 1}</span>
      <span class="top-event-name">${ev.name}</span>
      <span class="top-event-count">${ev.count.toLocaleString('id-ID')} terjual</span>
    </div>
  `).join('');
}

document.getElementById('loadTopEventsBtn')?.addEventListener('click', loadTopEvents);

window.api.onTopEventsProgress((data) => {
  const statusEl = document.getElementById('topEventsStatus');
  if (statusEl) statusEl.textContent = `Memeriksa detail… ${data.checked}/${data.total}`;
});

async function renderAnalytics() {
  const active = accounts.find((a) => a.active);
  const badge = document.getElementById('analyticsAccountBadge');
  if (!badge) return;
  if (!active) {
    badge.innerHTML = '<span class="hint-text">Belum login</span>';
    return;
  }
  badge.innerHTML = `
    <span class="dot"></span>
    <span class="analytics-account-name">${active.name}</span>
    <span class="analytics-account-sold">Total terjual: …</span>
  `;

  const token = document.getElementById('apiToken')?.value || '';
  const res = await window.api.fotoyuCreationsCounts(null, token);
  const soldEl = badge.querySelector('.analytics-account-sold');
  if (soldEl) {
    soldEl.textContent = res.ok && res.counts ? `Total terjual: ${res.counts.total_sold.toLocaleString('id-ID')}` : 'Total terjual: —';
  }
}

function resetAnalyticsPhotoState() {
  analyticsCurrentDate = null;
  const grid = document.getElementById('analyticsPhotoGrid');
  const statsRow = document.getElementById('analyticsStatsRow');
  const roboyuRow = document.getElementById('analyticsRoboyuRow');
  const summaryGrid = document.getElementById('analyticsSummaryGrid');
  const summaryStatus = document.getElementById('analyticsSummaryStatus');
  if (grid) grid.innerHTML = 'Pilih tanggal lalu klik "Muat" untuk melihat foto kamu di tanggal itu.';
  if (statsRow) { statsRow.style.display = 'none'; statsRow.innerHTML = ''; }
  if (roboyuRow) { roboyuRow.style.display = 'none'; roboyuRow.innerHTML = ''; }
  if (summaryGrid) summaryGrid.innerHTML = '';
  if (summaryStatus) summaryStatus.textContent = '';
}

// ---------- Analisa Fotomu (own creations browser) ----------
let analyticsCurrentPage = 1;
let analyticsCurrentDate = null;

function todayISODate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const analyticsDateInput = document.getElementById('analyticsDateInput');
if (analyticsDateInput) analyticsDateInput.value = todayISODate();

async function loadAnalyticsDate() {
  const date = document.getElementById('analyticsDateInput').value;
  if (!date) return;
  analyticsCurrentDate = date;
  analyticsCurrentPage = 1;
  const token = document.getElementById('apiToken')?.value || '';
  const statsRow = document.getElementById('analyticsStatsRow');
  const grid = document.getElementById('analyticsPhotoGrid');
  grid.textContent = 'Memuat…';
  statsRow.style.display = 'none';

  const countsRes = await window.api.fotoyuCreationsCounts(date, token);
  if (countsRes.ok && countsRes.counts) {
    const c = countsRes.counts;
    statsRow.style.display = 'grid';
    statsRow.innerHTML = `
      <div class="stat-card-v2"><div class="sc-icon sc-icon-cyan">↑</div><div><div class="sc-value">${(c.total_data || 0).toLocaleString('id-ID')}</div><div class="sc-label">Total foto</div></div></div>
      <div class="stat-card-v2"><div class="sc-icon sc-icon-green">✓</div><div><div class="sc-value">${(c.total_available || 0).toLocaleString('id-ID')}</div><div class="sc-label">Tersedia</div></div></div>
      <div class="stat-card-v2"><div class="sc-icon sc-icon-yellow">✔</div><div><div class="sc-value">…</div><div class="sc-label">Terkonfirmasi</div></div></div>
      <div class="stat-card-v2"><div class="sc-icon sc-icon-neutral">₨</div><div><div class="sc-value">${(c.total_sold || 0).toLocaleString('id-ID')}</div><div class="sc-label">Terjual</div></div></div>
    `;
  }

  await loadAnalyticsPage();
}

async function fetchAllCreationsForDate(date, token, filter, onBatch) {
  const PAGE_CONCURRENCY = 8;
  let page = 1;
  let keepGoing = true;
  const items = [];

  while (keepGoing) {
    const batchPages = Array.from({ length: PAGE_CONCURRENCY }, (_, i) => page + i);
    const results = await Promise.all(batchPages.map(async (p) => {
      const res = await window.api.fotoyuCreationsList(date, p, token, filter);
      return { page: p, res };
    }));
    results.sort((a, b) => a.page - b.page);

    // IMPORTANT: only decide "no more pages" based on whether the LAST
    // (highest-numbered) page in this batch was short/empty. With pages
    // fetched in parallel, an earlier page in the batch can occasionally
    // come back short/empty on its own (server-side hiccup, or the data
    // for a page you just uploaded still settling) even though later
    // pages in the same batch have real items. Stopping at that first
    // short page — instead of checking the batch's actual last page —
    // silently drops everything after it, which is how freshly-uploaded
    // photos on a busy day (>20 photos, so more than one page) could go
    // missing from "Analisa Fotomu" even though they uploaded fine.
    let anyError = null;
    for (const { res } of results) {
      if (!res.ok) { anyError = res.error; break; }
      items.push(...res.items);
      if (onBatch && res.items.length > 0) onBatch(res.items);
    }
    if (anyError) return { ok: false, error: anyError, items };

    const lastPageResult = results[results.length - 1];
    const lastPageWasShort = lastPageResult.res.items.length < 20;
    if (lastPageWasShort) {
      keepGoing = false;
    } else {
      page += PAGE_CONCURRENCY;
    }
  }
  return { ok: true, items };
}

let analyticsLoadedPhotos = [];
let analyticsEditSelectedTagId = null;
let analyticsEditFototreeSearchTimer = null;

async function loadAnalyticsPage() {
  const token = document.getElementById('apiToken')?.value || '';
  const grid = document.getElementById('analyticsPhotoGrid');
  const roboyuRow = document.getElementById('analyticsRoboyuRow');
  const statsRow = document.getElementById('analyticsStatsRow');
  const statusEl = document.getElementById('analyticsLoadStatus');
  grid.innerHTML = 'Menghitung statistik…';
  if (roboyuRow) roboyuRow.style.display = 'none';
  analyticsLoadedPhotos = [];

  let loadedCount = 0;
  const updateStatus = () => {
    if (statusEl) statusEl.textContent = `Menghitung… ${loadedCount.toLocaleString('id-ID')} foto sejauh ini`;
  };
  updateStatus();

  // We only need the data to compute stats here - thumbnails are rendered
  // on demand when the person clicks a stat card, so this stays light even
  // for dates with thousands of photos.
  const onBatch = (items) => {
    loadedCount += items.length;
    updateStatus();
  };

  // Fetch "available" and "sold" separately (accurate purchase_status per
  // item), since the counts endpoint's total_sold isn't reliable per-date.
  const [availableRes, soldRes] = await Promise.all([
    fetchAllCreationsForDate(analyticsCurrentDate, token, 'available', onBatch),
    fetchAllCreationsForDate(analyticsCurrentDate, token, 'sold', onBatch),
  ]);
  if (!availableRes.ok) {
    grid.textContent = `Gagal memuat: ${availableRes.error || ''}`;
    return;
  }

  const allPhotos = [...availableRes.items, ...(soldRes.ok ? soldRes.items : [])];
  analyticsLoadedPhotos = allPhotos;

  if (allPhotos.length === 0) {
    grid.textContent = 'Tidak ada foto di tanggal ini.';
    return;
  }
  grid.innerHTML = 'Klik salah satu kartu statistik di atas untuk melihat fotonya.';

  // Update the 4-card summary row with accurate, self-computed numbers -
  // each card is clickable and filters the grid below to just that group.
  if (statsRow) {
    const soldCount = allPhotos.filter((p) => p.purchase_status === 'sold').length;
    const availableCount = allPhotos.filter((p) => p.purchase_status === 'available').length;
    const confirmedCount = allPhotos.filter((p) => (p.confirmed_count || 0) > 0).length;
    statsRow.innerHTML = `
      <button class="stat-card-v2 stat-card-clickable" data-filter="all"><div class="sc-icon sc-icon-cyan">↑</div><div><div class="sc-value">${allPhotos.length.toLocaleString('id-ID')}</div><div class="sc-label">Total foto</div></div></button>
      <button class="stat-card-v2 stat-card-clickable" data-filter="available"><div class="sc-icon sc-icon-green">✓</div><div><div class="sc-value">${availableCount.toLocaleString('id-ID')}</div><div class="sc-label">Tersedia</div></div></button>
      <button class="stat-card-v2 stat-card-clickable" data-filter="confirmed"><div class="sc-icon sc-icon-yellow">✔</div><div><div class="sc-value">${confirmedCount.toLocaleString('id-ID')}</div><div class="sc-label">Terkonfirmasi</div></div></button>
      <button class="stat-card-v2 stat-card-clickable" data-filter="sold"><div class="sc-icon sc-icon-neutral">₨</div><div><div class="sc-value">${soldCount.toLocaleString('id-ID')}</div><div class="sc-label">Terjual</div></div></button>
    `;
    wireStatCardClicks(statsRow);
  }

  if (statusEl) statusEl.textContent = '';
  if (allPhotos.length > 0) renderRoboyuStats(allPhotos);
}

const ANALYTICS_FILTERS = {
  all: () => true,
  available: (p) => p.purchase_status === 'available',
  sold: (p) => p.purchase_status === 'sold',
  confirmed: (p) => (p.confirmed_count || 0) > 0,
  unconfirmed: (p) => (p.confirmed_count || 0) === 0,
  accHigh: (p) => (p.found_count || 0) > 0,
  accLow: (p) => (p.found_count_low || 0) > 0,
  undetected: (p) => (p.face_count || 0) === 0,
  pending: (p) => !p.is_robofind_done,
};

function wireStatCardClicks(container) {
  container.querySelectorAll('.stat-card-clickable').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.stat-card-clickable').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const filterFn = ANALYTICS_FILTERS[btn.dataset.filter] || ANALYTICS_FILTERS.all;
      renderFilteredAnalyticsPhotos(analyticsLoadedPhotos.filter(filterFn));
    });
  });
}

function renderFilteredAnalyticsPhotos(photos) {
  const grid = document.getElementById('analyticsPhotoGrid');
  if (!grid) return;
  analyticsSelectedIds = new Set();
  analyticsCurrentFilteredPhotos = photos;
  updateAnalyticsEditBar();
  if (photos.length === 0) {
    grid.innerHTML = 'Tidak ada foto yang cocok dengan kategori ini.';
    return;
  }
  grid.innerHTML = '';
  photos.forEach((photo) => {
    const div = document.createElement('div');
    div.className = 'thumb analytics-thumb';
    div.style.cssText = 'position:relative;';
    div.style.backgroundImage = `url(${photo.url || ''})`;
    div.title = photo.title || '';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'analytics-thumb-select';
    checkbox.style.cssText = 'position:absolute; top:6px; left:6px; width:18px; height:18px; cursor:pointer; z-index:2;';
    checkbox.addEventListener('click', (e) => e.stopPropagation());
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) analyticsSelectedIds.add(photo.content_id);
      else analyticsSelectedIds.delete(photo.content_id);
      updateAnalyticsEditBar();
    });
    div.appendChild(checkbox);

    div.addEventListener('click', () => openPhotoDetail(photo.content_id));
    grid.appendChild(div);
  });
}

// Toolbar "Edit Konten" — muncul di atas grid begitu ada minimal 1 foto
// dipilih. Dibuat sekali, lalu isi/tampil-sembunyi diperbarui setiap
// seleksi berubah (bukan dibuat ulang tiap saat, supaya tidak kedip).
function ensureAnalyticsEditBar() {
  let bar = document.getElementById('analyticsEditBar');
  if (bar) return bar;
  const grid = document.getElementById('analyticsPhotoGrid');
  if (!grid || !grid.parentNode) return null;
  bar = document.createElement('div');
  bar.id = 'analyticsEditBar';
  bar.style.cssText = 'display:none; align-items:center; gap:12px; padding:10px 14px; margin-bottom:10px; background:var(--card-bg, #1a1a22); border:1px solid var(--border, #2a2a35); border-radius:10px;';
  bar.innerHTML = `
    <span id="analyticsEditBarCount" style="font-size:13px; color:var(--text-secondary, #9aa0ac);"></span>
    <button id="analyticsEditBarSelectAll" class="btn btn-outline btn-sm" style="margin-left:auto;">Pilih Semua</button>
    <button id="analyticsEditBarClear" class="btn btn-outline btn-sm">Batal Pilih</button>
    <button id="analyticsEditBarBtn" class="btn btn-primary btn-sm">✏️ Edit Konten</button>
    <button id="analyticsChatBarBtn" class="btn btn-primary btn-sm" style="display:none;">💬 Chat Massal</button>
  `;
  grid.parentNode.insertBefore(bar, grid);

  bar.querySelector('#analyticsEditBarSelectAll').addEventListener('click', () => {
    analyticsCurrentFilteredPhotos.forEach((p) => analyticsSelectedIds.add(p.content_id));
    document.querySelectorAll('.analytics-thumb-select').forEach((cb) => { cb.checked = true; });
    updateAnalyticsEditBar();
  });
  bar.querySelector('#analyticsEditBarClear').addEventListener('click', () => {
    analyticsSelectedIds.clear();
    document.querySelectorAll('.analytics-thumb-select').forEach((cb) => { cb.checked = false; });
    updateAnalyticsEditBar();
  });
  bar.querySelector('#analyticsEditBarBtn').addEventListener('click', openAnalyticsEditModal);
  bar.querySelector('#analyticsChatBarBtn').addEventListener('click', openAnalyticsChatModal);

  return bar;
}

function updateAnalyticsEditBar() {
  const bar = ensureAnalyticsEditBar();
  if (!bar) return;
  const n = analyticsSelectedIds.size;
  // Toolbar tampil begitu grup difilter (ada foto di grid), tidak perlu
  // nunggu ada yang dicentang dulu — supaya "Pilih Semua"/"Edit Konten"
  // langsung kelihatan begitu klik salah satu kartu statistik di atas.
  bar.style.display = analyticsCurrentFilteredPhotos.length > 0 ? 'flex' : 'none';
  const countEl = bar.querySelector('#analyticsEditBarCount');
  if (countEl) countEl.textContent = `${n.toLocaleString('id-ID')} foto dipilih`;
  const editBtn = bar.querySelector('#analyticsEditBarBtn');
  if (editBtn) {
    editBtn.disabled = n === 0;
    editBtn.style.opacity = n === 0 ? '0.5' : '1';
    editBtn.style.cursor = n === 0 ? 'not-allowed' : 'pointer';
  }
  // Chat Massal hanya untuk foto yang SUDAH TERJUAL (FotoYu cuma izinkan
  // penjual mulai chat duluan ke pembeli, bukan sekadar yang terkonfirmasi
  // RoboYu) — tombol ini disembunyikan total di luar grup itu, bukan
  // sekadar di-disable, supaya tidak menyesatkan.
  const chatBtn = bar.querySelector('#analyticsChatBarBtn');
  if (chatBtn) {
    const soldSelectedCount = analyticsCurrentFilteredPhotos.filter((p) => analyticsSelectedIds.has(p.content_id) && p.purchase_status === 'sold').length;
    const allFilteredAreSold = analyticsCurrentFilteredPhotos.length > 0 && analyticsCurrentFilteredPhotos.every((p) => p.purchase_status === 'sold');
    chatBtn.style.display = allFilteredAreSold ? 'inline-flex' : 'none';
    chatBtn.disabled = soldSelectedCount === 0;
    chatBtn.style.opacity = soldSelectedCount === 0 ? '0.5' : '1';
    chatBtn.style.cursor = soldSelectedCount === 0 ? 'not-allowed' : 'pointer';
  }
}

// Modal Edit Konten massal — ubah harga dan/atau pindah FotoTree untuk
// beberapa foto terpilih sekaligus. FUNGSI INI SEMPAT HILANG dari build
// general (masih ada di build pribadi, yang basisnya general v0.1.85) —
// diporting balik 2026-09-02. Hilangnya fungsi ini yang sebelumnya bikin
// baris addEventListener('click', openAnalyticsEditModal) di
// ensureAnalyticsEditBar() throw ReferenceError begitu bar itu dibuat,
// yang otomatis membatalkan baris SETELAHNYA juga (listener Chat Massal) —
// makanya dua tombol itu sama-sama tidak merespons klik sebelum fix ini.
function openAnalyticsEditModal() {
  const ids = Array.from(analyticsSelectedIds);
  if (ids.length === 0) return;
  analyticsEditSelectedTagId = null;

  let overlay = document.getElementById('analyticsEditOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'analyticsEditOverlay';
    overlay.className = 'gallery-overlay';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('open');
    });
  }
  overlay.innerHTML = `
    <div class="gallery-card photo-detail-card" style="max-width:440px;">
      <div class="gallery-header">
        <h3>Edit ${ids.length.toLocaleString('id-ID')} Foto</h3>
        <button class="gallery-close" id="analyticsEditCloseBtn">✕</button>
      </div>
      <div style="padding:16px; display:flex; flex-direction:column; gap:16px;">
        <div>
          <label style="display:block; font-size:12.5px; margin-bottom:6px; color:var(--text-secondary, #9aa0ac);">Harga baru (kosongkan jika tidak diubah)</label>
          <input type="number" id="analyticsEditPriceInput" placeholder="cth. 25000" style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--border, #2a2a35); background:var(--bg-soft, #12121a); color:inherit;" />
        </div>
        <div style="position:relative;">
          <label style="display:block; font-size:12.5px; margin-bottom:6px; color:var(--text-secondary, #9aa0ac);">Pindah ke FotoTree (kosongkan jika tidak diubah)</label>
          <input type="text" id="analyticsEditFototreeInput" placeholder="Ketik nama event/FotoTree..." style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--border, #2a2a35); background:var(--bg-soft, #12121a); color:inherit;" />
          <div id="analyticsEditFototreeSuggestions" class="suggestions-box" style="position:absolute; top:100%; left:0; right:0; z-index:20; max-height:220px; overflow-y:auto;"></div>
        </div>
        <div id="analyticsEditStatus" style="font-size:12.5px; color:var(--text-secondary, #9aa0ac);"></div>
        <button id="analyticsEditApplyBtn" class="btn btn-primary" style="width:100%;">Terapkan ke ${ids.length.toLocaleString('id-ID')} Foto</button>
      </div>
    </div>
  `;
  overlay.classList.add('open');
  document.getElementById('analyticsEditCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  const fototreeInput = document.getElementById('analyticsEditFototreeInput');
  const suggestionsBox = document.getElementById('analyticsEditFototreeSuggestions');

  // Jalankan pencarian dengan query apa pun (termasuk kosong — backend
  // FotoYu mengembalikan daftar FotoTree milik akun ini kalau name= kosong,
  // jadi begitu field difokus langsung muncul semua rekomendasi, sama
  // seperti live dari web FotoYu, bukan nunggu ketik dulu).
  function runFototreeSearch(q) {
    clearTimeout(analyticsEditFototreeSearchTimer);
    suggestionsBox.innerHTML = '<div class="suggestions-empty">Mencari…</div>';
    suggestionsBox.classList.add('open');
    analyticsEditFototreeSearchTimer = setTimeout(async () => {
      const token = document.getElementById('apiToken')?.value || '';
      const res = await window.api.fotoyuSearchFototree(q, token);
      suggestionsBox.innerHTML = '';
      if (!res.ok) {
        const err = document.createElement('div');
        err.className = 'suggestions-empty';
        err.textContent = res.error;
        suggestionsBox.appendChild(err);
        return;
      }
      if (res.items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'suggestions-empty';
        empty.textContent = 'Tidak ada FotoTree yang cocok.';
        suggestionsBox.appendChild(empty);
        return;
      }
      res.items.forEach((item) => {
        const el = document.createElement('div');
        el.className = 'suggestion-item';
        el.textContent = `${item.name}${item.location ? ` — ${item.location.name}` : ''}`;
        el.addEventListener('click', () => {
          analyticsEditSelectedTagId = item.tag_id || item.id;
          fototreeInput.value = item.name;
          suggestionsBox.classList.remove('open');
          suggestionsBox.innerHTML = '';
        });
        suggestionsBox.appendChild(el);
      });
    }, 300);
  }

  fototreeInput.addEventListener('focus', () => {
    if (suggestionsBox.classList.contains('open')) return; // sudah terbuka, jangan re-fetch
    runFototreeSearch(fototreeInput.value.trim());
  });
  fototreeInput.addEventListener('input', () => {
    analyticsEditSelectedTagId = null;
    runFototreeSearch(fototreeInput.value.trim());
  });

  document.getElementById('analyticsEditApplyBtn').addEventListener('click', async () => {
    const statusEl = document.getElementById('analyticsEditStatus');
    const priceVal = document.getElementById('analyticsEditPriceInput').value.trim();
    const applyBtn = document.getElementById('analyticsEditApplyBtn');

    if (!priceVal && !analyticsEditSelectedTagId) {
      statusEl.textContent = 'Isi harga baru dan/atau pilih FotoTree tujuan dulu.';
      statusEl.style.color = 'var(--red, #ef4444)';
      return;
    }
    if (fototreeInput.value.trim() && !analyticsEditSelectedTagId) {
      statusEl.textContent = 'Pilih salah satu FotoTree dari daftar saran, bukan cuma ketik nama.';
      statusEl.style.color = 'var(--red, #ef4444)';
      return;
    }

    applyBtn.disabled = true;
    statusEl.textContent = '';

    let elapsedSec = 0;
    applyBtn.textContent = `Menerapkan… (${elapsedSec}dtk)`;
    const tickTimer = setInterval(() => {
      elapsedSec++;
      applyBtn.textContent = `Menerapkan… (${elapsedSec}dtk)`;
      if (elapsedSec === 10) {
        statusEl.textContent = `Masih diproses server FotoYu untuk ${ids.length.toLocaleString('id-ID')} foto${analyticsEditSelectedTagId ? ' (termasuk pindah FotoTree, biasanya lebih lama)' : ''}. Mohon tunggu, jangan tutup jendela ini.`;
        statusEl.style.color = 'var(--text-secondary, #9aa0ac)';
      }
    }, 1000);

    const token = document.getElementById('apiToken')?.value || '';
    const currencyId = document.getElementById('currencyId')?.value || '';
    const res = await window.api.fotoyuUpdateCreationsBulk(ids, {
      price: priceVal || undefined,
      tagId: analyticsEditSelectedTagId || undefined,
      currencyId,
    }, token);
    clearInterval(tickTimer);

    if (!res.ok) {
      statusEl.textContent = `Gagal: ${res.error || 'error tidak diketahui'}`;
      statusEl.style.color = 'var(--red, #ef4444)';
      applyBtn.disabled = false;
      applyBtn.textContent = `Terapkan ke ${ids.length.toLocaleString('id-ID')} Foto`;
      return;
    }

    // Update data lokal supaya grid & kartu statistik langsung mencerminkan
    // perubahan tanpa perlu reload tanggal dari server.
    const idSet = new Set(ids);
    analyticsLoadedPhotos.forEach((p) => {
      if (!idSet.has(p.content_id)) return;
      if (priceVal) p.price = parseInt(priceVal, 10);
    });

    statusEl.textContent = 'Berhasil diterapkan.';
    statusEl.style.color = 'var(--green, #22c55e)';
    setTimeout(() => {
      overlay.classList.remove('open');
      analyticsSelectedIds.clear();
      renderFilteredAnalyticsPhotos(analyticsCurrentFilteredPhotos);
    }, 700);
  });
}

// Modal Chat Massal — kirim pesan template yang sama ke semua pembeli dari
// foto-foto terjual yang dipilih. Alur per foto: content_id -> GET buyers
// (dapat member_id pembeli) -> POST rooms (dapat/buat room_id) -> POST
// messages (kirim). Di-dedupe per member_id supaya pembeli yang beli lebih
// dari satu foto di grup ini cuma dapat satu pesan, bukan berkali-kali.
async function openAnalyticsChatModal() {
  const selectedSold = analyticsCurrentFilteredPhotos.filter((p) => analyticsSelectedIds.has(p.content_id) && p.purchase_status === 'sold');
  if (selectedSold.length === 0) return;

  let overlay = document.getElementById('analyticsChatOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'analyticsChatOverlay';
    overlay.className = 'gallery-overlay';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('open');
    });
  }
  overlay.innerHTML = `
    <div class="gallery-card photo-detail-card" style="max-width:440px;">
      <div class="gallery-header">
        <h3>Chat ke Pembeli (${selectedSold.length.toLocaleString('id-ID')} foto)</h3>
        <button class="gallery-close" id="analyticsChatCloseBtn">✕</button>
      </div>
      <div style="padding:16px; display:flex; flex-direction:column; gap:14px;">
        <div>
          <label style="display:block; font-size:12.5px; margin-bottom:6px; color:var(--text-secondary, #9aa0ac);">Pesan (dikirim sama persis ke setiap pembeli)</label>
          <textarea id="analyticsChatMessageInput" rows="4" placeholder="cth. Terima kasih sudah membeli foto..." style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid var(--border, #2a2a35); background:var(--bg-soft, #12121a); color:inherit; font-family:inherit; resize:vertical;"></textarea>
        </div>
        <div id="analyticsChatStatus" style="font-size:12.5px; color:var(--text-secondary, #9aa0ac); white-space:pre-line;"></div>
        <button id="analyticsChatSendBtn" class="btn btn-primary" style="width:100%;">Kirim ke Pembeli</button>
      </div>
    </div>
  `;
  overlay.classList.add('open');
  document.getElementById('analyticsChatCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  document.getElementById('analyticsChatSendBtn').addEventListener('click', async () => {
    const sendBtn = document.getElementById('analyticsChatSendBtn');
    const statusEl = document.getElementById('analyticsChatStatus');
    const message = document.getElementById('analyticsChatMessageInput').value.trim();
    if (!message) {
      statusEl.textContent = 'Tulis pesan dulu.';
      statusEl.style.color = 'var(--red, #ef4444)';
      return;
    }

    sendBtn.disabled = true;
    const token = document.getElementById('apiToken')?.value || '';

    // Kumpulkan member_id unik dari semua foto terpilih dulu (lookup
    // buyers per content_id), baru kirim satu pesan per pembeli unik.
    statusEl.textContent = 'Mengambil data pembeli...';
    const memberIdSet = new Map(); // member_id -> nickname (buat ditampilkan di status)
    for (let i = 0; i < selectedSold.length; i++) {
      const photo = selectedSold[i];
      statusEl.textContent = `Mengambil data pembeli... (${i + 1}/${selectedSold.length})`;
      const res = await window.api.fotoyuGetBuyers(photo.content_id, token);
      if (res.ok) {
        res.buyers.forEach((b) => { if (b.memberId) memberIdSet.set(b.memberId, b.nickname || b.username || b.memberId); });
      }
    }

    if (memberIdSet.size === 0) {
      statusEl.textContent = 'Tidak ada data pembeli yang berhasil diambil.';
      statusEl.style.color = 'var(--red, #ef4444)';
      sendBtn.disabled = false;
      return;
    }

    const entries = Array.from(memberIdSet.entries());
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < entries.length; i++) {
      const [memberId, nickname] = entries[i];
      statusEl.textContent = `Mengirim ke ${nickname}... (${i + 1}/${entries.length})\nBerhasil: ${sent} · Gagal: ${failed}`;
      const roomRes = await window.api.fotoyuGetOrCreateRoom(memberId, token);
      if (!roomRes.ok) { failed++; continue; }
      const sendRes = await window.api.fotoyuSendChatMessage(memberId, roomRes.roomId, message, token);
      if (sendRes.ok) sent++; else failed++;
      // Jeda kecil antar-kirim biar tidak terlihat seperti spam ke server.
      await new Promise((r) => setTimeout(r, 600));
    }

    statusEl.textContent = `Selesai. Berhasil: ${sent} · Gagal: ${failed} · Total pembeli unik: ${entries.length}`;
    statusEl.style.color = failed === 0 ? 'var(--green, #22c55e)' : 'var(--yellow, #eab308)';
    sendBtn.disabled = false;
    sendBtn.textContent = 'Kirim Lagi';
  });
}

function renderRoboyuStats(photos) {
  const roboyuRow = document.getElementById('analyticsRoboyuRow');
  if (!roboyuRow) return;

  const total = photos.length;
  const totalConfirmSum = photos.reduce((sum, p) => sum + (p.confirmed_count || 0), 0);
  const fotoTerkonfirm = photos.filter((p) => (p.confirmed_count || 0) > 0).length;
  const belumKonfirm = total - fotoTerkonfirm;
  const akurasiTinggi = photos.filter((p) => (p.found_count || 0) > 0).length;
  const akurasiRendah = photos.filter((p) => (p.found_count_low || 0) > 0).length;
  const tidakTerdeteksi = photos.filter((p) => (p.face_count || 0) === 0).length;
  const roboyuPending = photos.filter((p) => !p.is_robofind_done).length;
  const totalSold = photos.filter((p) => p.purchase_status === 'sold').length;

  const pct = (n) => total > 0 ? ((n / total) * 100).toFixed(1) : '0.0';

  roboyuRow.style.display = 'grid';
  roboyuRow.innerHTML = `
    <button class="stat-card-v2 stat-card-clickable" data-filter="all"><div><div class="sc-value">${total.toLocaleString('id-ID')}</div><div class="sc-label">Total Foto</div><div class="sc-sub">${totalSold} terjual</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="confirmed"><div><div class="sc-value" style="color:var(--green);">${fotoTerkonfirm.toLocaleString('id-ID')}</div><div class="sc-label">Foto Terkonfirm</div><div class="sc-sub">${pct(fotoTerkonfirm)}% foto</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="confirmed"><div><div class="sc-value" style="color:var(--green);">${totalConfirmSum.toLocaleString('id-ID')}</div><div class="sc-label">Total Konfirm</div><div class="sc-sub">jumlah semua konfirmasi</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="unconfirmed"><div><div class="sc-value" style="color:var(--yellow, #eab308);">${belumKonfirm.toLocaleString('id-ID')}</div><div class="sc-label">Belum Konfirm</div><div class="sc-sub">belum ada konfirmasi</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="accHigh"><div><div class="sc-value" style="color:var(--cyan);">${akurasiTinggi.toLocaleString('id-ID')}</div><div class="sc-label">Akurasi &gt; 5</div><div class="sc-sub">jumlah foto akurasi &gt; 5</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="accLow"><div><div class="sc-value" style="color:var(--yellow, #eab308);">${akurasiRendah.toLocaleString('id-ID')}</div><div class="sc-label">Akurasi &lt; 5</div><div class="sc-sub">jumlah foto akurasi &lt; 5</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="undetected"><div><div class="sc-value" style="color:var(--red);">${tidakTerdeteksi.toLocaleString('id-ID')}</div><div class="sc-label">Foto Tidak Terdeteksi</div><div class="sc-sub">${pct(tidakTerdeteksi)}% dari total foto</div></div></button>
    <button class="stat-card-v2 stat-card-clickable" data-filter="pending"><div><div class="sc-value">${roboyuPending.toLocaleString('id-ID')}</div><div class="sc-label">RoboYu Tertunda</div><div class="sc-sub">RoboYu belum selesai memproses</div></div></button>
  `;
  wireStatCardClicks(roboyuRow);
}

document.getElementById('analyticsLoadBtn')?.addEventListener('click', loadAnalyticsDate);

document.getElementById('analyticsSummaryLoadBtn')?.addEventListener('click', async () => {
  const days = parseInt(document.getElementById('analyticsRangeSelect').value, 10) || 30;
  const token = document.getElementById('apiToken')?.value || '';
  const statusEl = document.getElementById('analyticsSummaryStatus');
  const grid = document.getElementById('analyticsSummaryGrid');
  const btn = document.getElementById('analyticsSummaryLoadBtn');
  btn.disabled = true;
  grid.innerHTML = '';

  // Build the list of dates to check, then fetch counts for each - a few
  // at a time in parallel so it doesn't take forever for a 90-day range.
  const dates = [];
  const today = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }

  const BATCH = 6;
  let checked = 0;
  const results = [];
  for (let i = 0; i < dates.length; i += BATCH) {
    const batch = dates.slice(i, i + BATCH);
    const batchResults = await Promise.all(batch.map(async (date) => {
      const res = await window.api.fotoyuCreationsCounts(date, token);
      return { date, counts: res.ok ? res.counts : null };
    }));
    results.push(...batchResults);
    checked += batch.length;
    statusEl.textContent = `Memeriksa… ${checked}/${dates.length} tanggal`;
  }

  const withPhotos = results.filter((r) => r.counts && r.counts.total_data > 0);
  btn.disabled = false;
  statusEl.textContent = `${withPhotos.length} tanggal ada foto (dari ${days} hari terakhir)`;

  if (withPhotos.length === 0) {
    grid.innerHTML = '<div class="empty-hint">Tidak ada foto di rentang tanggal ini.</div>';
    return;
  }
  withPhotos.forEach(({ date, counts }) => {
    const tile = document.createElement('button');
    tile.className = 'date-tile';
    const dateLabel = new Date(date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    tile.innerHTML = `
      <div class="date-tile-count">${counts.total_data.toLocaleString('id-ID')}</div>
      <div class="date-tile-date">${dateLabel}</div>
      <div class="date-tile-sub">${counts.total_available.toLocaleString('id-ID')} tersedia</div>
    `;
    tile.addEventListener('click', () => {
      document.getElementById('analyticsDateInput').value = date;
      loadAnalyticsDate();
    });
    grid.appendChild(tile);
  });
});

async function openPhotoDetail(contentId) {
  const token = document.getElementById('apiToken')?.value || '';
  let overlay = document.getElementById('photoDetailOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'photoDetailOverlay';
    overlay.className = 'gallery-overlay';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('open');
    });
  }
  overlay.innerHTML = `<div class="gallery-card photo-detail-card"><div class="gallery-header"><h3>Memuat…</h3></div></div>`;
  overlay.classList.add('open');

  const res = await window.api.fotoyuCreationDetails(contentId, token);
  if (!res.ok) {
    overlay.querySelector('.gallery-header h3').textContent = `Gagal memuat: ${res.error || ''}`;
    return;
  }
  const d = res.detail;
  const originalAt = d.original_at ? new Date(d.original_at).toLocaleString('id-ID') : '—';
  const fototreeName = (d.tags && d.tags[0] && d.tags[0].name) || '—';
  overlay.innerHTML = `
    <div class="gallery-card photo-detail-card">
      <div class="gallery-header">
        <h3>${d.title || '—'}</h3>
        <button class="gallery-close" id="photoDetailCloseBtn">✕</button>
      </div>
      <div class="photo-detail-body">
        <img class="photo-detail-img" id="photoDetailMainImg" src="${d.url || ''}" alt="" style="cursor:zoom-in;" title="Klik untuk perbesar" />
        <div class="photo-detail-info">
          <div class="tree-detail-row"><span>FotoTree</span><span>${fototreeName}</span></div>
          <div class="tree-detail-row"><span>Lokasi</span><span>${(d.location && d.location.name) || '—'}</span></div>
          <div class="tree-detail-row"><span>Diambil</span><span>${originalAt}</span></div>
          <div class="tree-detail-row"><span>Harga</span><span>${d.currency ? d.currency.symbol : ''} ${(d.price || 0).toLocaleString('id-ID')}</span></div>
          <div class="tree-detail-row"><span>Resolusi</span><span>${d.resolution ? `${d.resolution.width} x ${d.resolution.height}` : '—'}, ${((d.size || 0) / 1024).toFixed(1)} KB</span></div>
          <div class="tree-detail-row"><span>Status jual</span><span>${d.purchase_status === 'sold' ? 'Terjual' : d.purchase_status === 'available' ? 'Tersedia' : (d.purchase_status || '—')}</span></div>
          <div class="tree-detail-row"><span>Status RoboYu</span><span>${d.robofind_status === 'processed' ? 'Selesai diproses' : (d.robofind_status || '—')} ${d.is_robofind_done ? '✅' : '⏳'}</span></div>
          <div class="tree-detail-row"><span>Wajah terdeteksi</span><span>${d.face_count != null ? d.face_count : '—'}</span></div>

          <div class="roboyu-found-row">
            <div class="roboyu-found-stat">
              <div class="roboyu-found-value">${d.found_count != null ? d.found_count : '—'}</div>
              <div class="roboyu-found-label">Akurasi 5+</div>
            </div>
            <div class="roboyu-found-stat">
              <div class="roboyu-found-value">${d.found_count_low != null ? d.found_count_low : '—'}</div>
              <div class="roboyu-found-label">Akurasi 5-</div>
            </div>
            <div class="roboyu-found-stat">
              <div class="roboyu-found-value">${d.confirmed_count != null ? d.confirmed_count : '—'}</div>
              <div class="roboyu-found-label">Konfirm</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  document.getElementById('photoDetailCloseBtn').addEventListener('click', () => overlay.classList.remove('open'));

  // Klik foto utama -> perbesar dalam lightbox terpisah (di atas modal
  // detail ini). Klik lagi di mana saja pada lightbox, atau tombol X-nya,
  // untuk menutup dan kembali ke modal detail.
  document.getElementById('photoDetailMainImg')?.addEventListener('click', () => {
    let lightbox = document.getElementById('photoZoomLightbox');
    if (!lightbox) {
      lightbox = document.createElement('div');
      lightbox.id = 'photoZoomLightbox';
      lightbox.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.9); z-index:1002; display:flex; align-items:center; justify-content:center; padding:24px; cursor:zoom-out;';
      document.body.appendChild(lightbox);
      lightbox.addEventListener('click', () => { lightbox.style.display = 'none'; });
    }
    lightbox.innerHTML = `
      <img src="${d.url || ''}" alt="" style="max-width:100%; max-height:100%; object-fit:contain; border-radius:8px;" />
      <button id="photoZoomCloseBtn" style="position:fixed; top:20px; right:24px; background:none; border:none; color:#fff; font-size:28px; cursor:pointer; line-height:1;">✕</button>
    `;
    lightbox.style.display = 'flex';
    document.getElementById('photoZoomCloseBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      lightbox.style.display = 'none';
    });
  });
}

const loginOverlay = document.getElementById('loginOverlay');

function updateLoginButtonLabel() {
  const active = accounts.find((a) => a.active);
  const btn = document.getElementById('openLoginBtn');
  renderAnalytics();
  resetAnalyticsPhotoState();
  if (!btn) return;
  if (active) {
    // Nama akun sudah tampil di bar atas — nggak perlu diulang di sini.
    btn.style.display = 'none';
  } else {
    btn.style.display = '';
    btn.textContent = 'Login akun';
    btn.disabled = false;
    btn.classList.remove('btn-account-label');
  }
}

async function saveFotoyuSession(account) {
  await window.api.saveSession(account);
}

async function tryAutoLogin() {
  const sessions = await window.api.loadSessions();
  if (!sessions.accounts || sessions.accounts.length === 0) return;

  accounts = sessions.accounts.map((s) => ({
    id: 'acc-' + s.username,
    name: s.username,
    fullName: s.fullName || null,
    status: 'tersimpan',
    active: s.username === sessions.activeUsername,
    avatarUrl: s.photo || null,
    token: s.token,
    currencyId: s.currencyId,
    creatorRating: s.creatorRating ?? null,
    creatorRatingCount: s.creatorRatingCount ?? null,
  }));
  // If nothing was marked active (edge case), default to the first one.
  if (!accounts.some((a) => a.active) && accounts.length > 0) accounts[0].active = true;

  applyActiveAccountToFields();
  renderAccounts();
  renderSidebarAccountChip();
  updateLoginButtonLabel();
  renderAccountProfileCard();
  loadDashboardSales();
}
tryAutoLogin();

function applyActiveAccountToFields() {
  const active = accounts.find((a) => a.active);
  if (!active) return;
  const tokenField = document.getElementById('apiToken');
  const currencyField = document.getElementById('currencyId');
  if (tokenField) tokenField.value = active.token || '';
  if (currencyField) currencyField.value = active.currencyId || '';
}

document.getElementById('openLoginBtn')?.addEventListener('click', () => {
  loginOverlay.classList.add('open');
});
document.getElementById('loginCloseBtn')?.addEventListener('click', () => {
  loginOverlay.classList.remove('open');
});

document.getElementById('loginSubmitBtn')?.addEventListener('click', async () => {
  const identifier = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const note = document.getElementById('loginNote');
  const btn = document.getElementById('loginSubmitBtn');

  if (!identifier || !password) {
    note.textContent = 'Isi username/email dan password dulu.';
    note.style.color = 'var(--red)';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Memproses…';
  note.textContent = '';

  const res = await window.api.fotoyuLogin(identifier, password);

  btn.disabled = false;
  btn.textContent = 'Login';

  if (!res.ok) {
    note.textContent = res.error;
    note.style.color = 'var(--red)';
    return;
  }

  // Auto-fill Settings with the token + currency_id from the login response.
  const tokenField = document.getElementById('apiToken');
  const currencyField = document.getElementById('currencyId');
  if (tokenField) tokenField.value = res.account.token;
  if (currencyField) currencyField.value = res.account.currencyId;

  // Reflect the logged-in account in Accounts + sidebar chip.
  const username = res.account.username || identifier;
  accounts = accounts.filter((a) => a.name !== username); // replace if re-logging in
  accounts.forEach((a) => (a.active = false));
  accounts.push({
    id: 'acc-' + username,
    name: username,
    fullName: res.account.fullName || null,
    status: 'Aktif',
    active: true,
    avatarUrl: res.account.photo || null,
    token: res.account.token,
    currencyId: res.account.currencyId,
    creatorRating: res.account.creatorRating ?? null,
    creatorRatingCount: res.account.creatorRatingCount ?? null,
  });
  renderAccounts();
  renderSidebarAccountChip();
  renderAccountProfileCard();
  loadDashboardSales();

  document.getElementById('loginPassword').value = '';
  loginOverlay.classList.remove('open');
  updateLoginButtonLabel();
  saveFotoyuSession(res.account);
});

// ---------- Presets (kept in-memory; no preset UI in this layout, but the
// FotoTree/date/price fields can still be saved/restored later if needed) ----------
function collectConfig() {
  return {
    currency: 'IDR',
    basePrice: document.getElementById('basePrice').value,
    fototree: document.getElementById('fototree').value,
    tagIds: selectedFototreeTagId ? [selectedFototreeTagId] : [],
    fototreeLocation: selectedFototreeLocation,
    uploadDate: document.getElementById('uploadDate')?.value || '',
    uploadTime: document.getElementById('uploadTime')?.value || '',
    customDate: document.getElementById('customDate')?.checked || false,
    description: document.getElementById('description').value,
    // Performance settings (from the Settings page):
    compressWorkers: document.getElementById('compressWorkers')?.value || '4',
    uploadWorkers: document.getElementById('uploadWorkers')?.value || '8',
    compressQuality: document.getElementById('compressQuality')?.value || '82',
    maxDimension: document.getElementById('maxDimension')?.value || '2500',
    autoRetry: document.getElementById('autoRetry')?.checked ?? true,
    retryCount: document.getElementById('retryCount')?.value || '2',
    // FotoYu connection (from Settings):
    token: document.getElementById('apiToken')?.value || '',
    currencyId: document.getElementById('currencyId')?.value || '',
  };
}

// ---------- Upload flow ----------
const startBtn = document.getElementById('startUploadBtn');
const pauseBtn = document.getElementById('pauseUploadBtn');
const stopBtn = document.getElementById('stopUploadBtn');
const logBox = document.getElementById('logBox');

function log(msg) {
  const line = document.createElement('div');
  line.textContent = `[${new Date().toLocaleTimeString('id-ID')}] ${msg}`;
  logBox.prepend(line);
}

// Menjalankan satu batch upload — inti logika yang dulu langsung ada di
// dalam click handler, dipisah jadi fungsi sendiri biar bisa dipanggil
// berkali-kali oleh Auto-Batch (lihat runAutoChunkedUpload di bawah) tanpa
// duplikasi kode.
async function runUploadBatch(files, config, sourceLabel) {
  startBtn.disabled = true;
  document.getElementById('progressStatusText').textContent = `Kompres + upload 0 / ${files.length}`;
  setProgressRing(0);
  log(`Mulai batch: ${files.length} file dari ${sourceLabel}`);

  const result = await window.api.startUpload(files, config);

  // Tombol berubah jadi "Selesai Upload" dan tetap nonaktif sampai user
  // pilih folder/media baru lagi — bukan langsung balik aktif seolah bisa
  // diklik ulang untuk batch yang sama.
  startBtn.textContent = result.cancelled ? '⏹ Dihentikan' : '✓ Selesai Upload';
  document.getElementById('progressStatusText').textContent = result.cancelled
    ? 'Dihentikan pengguna'
    : 'Selesai';

  if (result.bytesBefore) {
    const savedPct = Math.round((1 - result.bytesAfter / result.bytesBefore) * 100);
    const mbBefore = (result.bytesBefore / 1024 / 1024).toFixed(1);
    const mbAfter = (result.bytesAfter / 1024 / 1024).toFixed(1);
    log(`Kompres: ${mbBefore} MB → ${mbAfter} MB (hemat ${savedPct}%)`);
  }
  log(`Selesai: ${result.done} sukses, ${result.failed} gagal, ${result.dup} duplikat`);

  const avgSpeed = parseFloat(document.getElementById('psKecepatan').textContent) || 0;
  addSessionRow(sourceLabel, files.length, result.done, result.failed, result.dup, avgSpeed);
  return result;
}

// Auto-Batch — kalau total file melebihi batas yang diatur (default
// 15.000), pecah otomatis jadi beberapa batch berurutan; batch berikutnya
// baru mulai SETELAH batch sebelumnya beneran selesai, tidak numpuk. Ini
// mencegah kegagalan upload S3 (SignatureDoesNotMatch) yang terbukti
// muncul pada upload dalam jumlah sangat besar dalam satu sesi/batch.
//
// Jumlah batch dihitung dari chunkSize (misal 20.000 file dengan batas
// 15.000 -> butuh minimal 2 batch), TAPI ukuran tiap batch dibagi RATA,
// bukan batch pertama dipenuhkan ke chunkSize lalu sisanya nyangkut di
// batch terakhir. Contoh: 20.000 file -> 10.000 + 10.000 (bukan 15.000 +
// 5.000). 23.000 file -> 11.500 + 11.500. Kalau tidak habis rata, sisanya
// disebar +1 ke batch-batch pertama (mis. 40.001 file / 3 batch -> 13.334
// + 13.334 + 13.333), supaya selisih antar batch maksimal cuma 1 file.
async function runAutoChunkedUpload(files, config, sourceLabel, chunkSize) {
  const total = files.length;
  const numBatches = Math.max(1, Math.ceil(total / chunkSize));
  const baseSize = Math.floor(total / numBatches);
  const remainder = total % numBatches;

  const chunks = [];
  let idx = 0;
  for (let b = 0; b < numBatches; b++) {
    const size = baseSize + (b < remainder ? 1 : 0);
    chunks.push(files.slice(idx, idx + size));
    idx += size;
  }

  const sizeLabel = remainder > 0 ? `~${baseSize}-${baseSize + 1}` : `${baseSize}`;
  log(`📦 Auto-Batch aktif: ${total} file dibagi rata jadi ${chunks.length} batch (${sizeLabel} file/batch).`);

  // Jumlah sukses/gagal/duplikat digabung dari semua batch, supaya di
  // akhir ada SATU baris ringkasan TOTAL yang mewakili keseluruhan upload
  // -- bukan cuma baris per-batch yang masing-masing cuma sebagian.
  let totalDone = 0;
  let totalFailed = 0;
  let totalDup = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunkLabel = `${sourceLabel} [Batch ${i + 1}/${chunks.length}]`;
    log(`--- Mulai Batch ${i + 1} dari ${chunks.length} (${chunks[i].length} file) ---`);
    const result = await runUploadBatch(chunks[i], config, chunkLabel);
    totalDone += result.done || 0;
    totalFailed += result.failed || 0;
    totalDup += result.dup || 0;
    log(`--- Batch ${i + 1} dari ${chunks.length} selesai ---`);
  }

  log(`✓ Auto-Batch selesai — ${chunks.length} batch sudah diproses semua.`);
  log(`📊 Total keseluruhan: ${total} file — ${totalDone} sukses, ${totalFailed} gagal, ${totalDup} duplikat`);

  const avgSpeed = parseFloat(document.getElementById('psKecepatan').textContent) || 0;
  addSessionRow(`${sourceLabel} — TOTAL (${chunks.length} batch)`, total, totalDone, totalFailed, totalDup, avgSpeed);
}

startBtn.addEventListener('click', async () => {
  if (!currentFolder && !pickedFilesOverride) {
    alert('Pilih source folder atau media dulu.');
    return;
  }
  const files = pickedFilesOverride
    || await window.api.listFiles(currentFolder, currentMode, document.getElementById('subfolderToggle')?.checked ?? true);
  if (files.length === 0) {
    alert('Tidak ada file yang cocok.');
    return;
  }

  const config = collectConfig();
  const sourceLabel = currentFolder || `${files.length} file terpilih manual`;
  const autoChunkOn = document.getElementById('autoChunkEnabled')?.checked;
  const chunkSize = Math.max(1000, parseInt(document.getElementById('autoChunkSize')?.value, 10) || 15000);

  if (autoChunkOn && files.length > chunkSize) {
    await runAutoChunkedUpload(files, config, sourceLabel, chunkSize);
    return;
  }

  await runUploadBatch(files, config, sourceLabel);
});

pauseBtn.addEventListener('click', () => {
  const paused = pauseBtn.textContent === 'Pause';
  window.api.uploadControl(paused ? 'pause' : 'resume');
  pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  log(paused ? 'Upload dijeda' : 'Upload dilanjutkan');
});

stopBtn.addEventListener('click', () => {
  window.api.uploadControl('stop');
  log('Menghentikan upload…');
});

function setProgressRing(pct) {
  const clamped = Math.max(0, Math.min(100, pct));
  document.getElementById('progressBarFill').style.width = clamped + '%';
  document.getElementById('progressRingPct').textContent = clamped;
}

window.api.onCompressProgress((data) => {
  // Compression now happens per-file right before its upload, so this is
  // just used to track cumulative size savings for the end-of-run log.
  window._lastCompressStats = data;
});

window.api.onFileStatus((data) => {
  const icon = data.outcome === 'done' ? '✅' : data.outcome === 'dup' ? '♻️' : '❌';
  const label = data.outcome === 'done' ? 'berhasil' : data.outcome === 'dup' ? 'duplikat' : 'gagal';
  const retryTag = data.retry ? ` (percobaan ulang ke-${data.retry})` : '';
  const reason = data.outcome === 'failed' && data.error ? ` — ${data.error}` : '';
  log(`${icon} ${data.file} — ${label}${retryTag}${reason}`);
});

window.api.onRetryRound((data) => {
  log(`🔁 Mencoba ulang ${data.count} file yang gagal (percobaan ke-${data.round})…`);
});

window.api.onRetryExhausted((data) => {
  log(`⚠️ ${data.files.length} file TETAP gagal setelah semua percobaan ulang: ${data.files.join(', ')}`);
});

window.api.onUploadProgress((data) => {
  const pct = Math.round((data.processed / data.total) * 100);
  setProgressRing(pct);
  document.getElementById('progressStatusText').textContent = `Kompres + upload ${data.processed} / ${data.total}`;
  document.getElementById('psSelesai').textContent = data.done;
  document.getElementById('psUpload').textContent = data.total - data.processed;
  document.getElementById('psDup').textContent = data.dup;
  document.getElementById('psGagal').textContent = data.failed;
  document.getElementById('psKecepatan').textContent = data.speed + '/s';
  document.getElementById('psEta').textContent = data.eta + 's';
  // Event ini juga kepakai buat upload yang jalan dari Tethering (sama
  // persis startUpload-nya) -- kalau lagi ada file yang diproses lewat
  // watch-folder, seluruh panel statistik diikutkan update juga, persis
  // sama dengan halaman Upload.
  if (currentWatchFileName) {
    setTetheringProgress(true, `Kompres + upload ${data.processed} / ${data.total}`, pct);
    document.getElementById('tetheringPsSelesai').textContent = data.done;
    document.getElementById('tetheringPsUpload').textContent = data.total - data.processed;
    document.getElementById('tetheringPsDup').textContent = data.dup;
    document.getElementById('tetheringPsGagal').textContent = data.failed;
    document.getElementById('tetheringPsKecepatan').textContent = data.speed + '/s';
    document.getElementById('tetheringPsEta').textContent = data.eta + 's';
  }
});

// ---------- Accounts (local, in-memory demo data) ----------
// NOTE: these are placeholder accounts for UI purposes only — no real login
// or token exchange happens here. Wire this up to your own auth flow once
// you have API details.
let accounts = [];

function renderAccounts() {
  const list = document.getElementById('accountsList');
  if (!list) return;
  list.innerHTML = '';
  if (accounts.length === 0) {
    list.innerHTML = '<div class="empty-hint" style="padding:30px;">Belum ada akun tersambung. Klik "+ Tambah akun" untuk menambahkan.</div>';
    return;
  }
  accounts.forEach((acc) => {
    const row = document.createElement('div');
    row.className = 'account-row' + (acc.active ? ' active' : '');
    const avatarHtml = acc.avatarUrl
      ? `<img src="${acc.avatarUrl}" class="account-avatar-img" alt="${acc.name}" />`
      : `<div class="account-avatar">${acc.name.slice(0, 1).toUpperCase()}</div>`;
    row.innerHTML = `
      <div class="account-left">
        ${avatarHtml}
        <div>
          <div class="account-uname">${acc.name}</div>
          <div class="account-meta ${acc.active ? 'active-meta' : ''}">
            ${acc.active ? '<span class="dot"></span> Aktif' : acc.status}
          </div>
        </div>
      </div>
      <div class="account-actions">
        ${!acc.active ? `<button class="btn btn-outline btn-sm" data-use="${acc.id}">Pakai</button>` : ''}
        <button class="btn btn-danger-outline btn-sm" data-del="${acc.id}">Hapus</button>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll('[data-use]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.use;
      accounts.forEach((a) => (a.active = a.id === id));
      applyActiveAccountToFields();
      const active = accounts.find((a) => a.id === id);
      if (active) await window.api.setActiveSession(active.name);
      renderAccounts();
      renderSidebarAccountChip();
      updateLoginButtonLabel();
      // Ganti akun -> data Keuangan akun SEBELUMNYA yang masih nempel di
      // memori (financeEventsData) harus dibuang, supaya kalau user lagi
      // buka halaman Keuangan atau balik ke situ, tidak salah nampilin
      // punya akun lain. Cache per-akun sendiri sudah aman disimpan
      // (finance-events-scan.json keyed per username) -- ini cuma
      // ngosongin TAMPILAN di memori, bukan hapus cache.
      financeEventsData = [];
      financeEventsPage = 1;
      financeEventsFilterText = '';
      const filterInput = document.getElementById('financeEventsFilterInput');
      if (filterInput) filterInput.value = '';
      const status = document.getElementById('financeEventsStatus');
      if (status) status.textContent = '';
      renderFinanceEventsTable();
      if (document.getElementById('page-finance')?.classList.contains('active')) {
        loadFinanceBalance();
        loadFinanceEventsScanCached();
      }
    });
  });
  list.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.del;
      const target = accounts.find((a) => a.id === id);
      const wasActive = target?.active;
      accounts = accounts.filter((a) => a.id !== id);
      if (target) await window.api.removeSession(target.name);
      if (wasActive) {
        const tokenField = document.getElementById('apiToken');
        const currencyField = document.getElementById('currencyId');
        if (tokenField) tokenField.value = '';
        if (currencyField) currencyField.value = '';
        if (accounts.length > 0) {
          accounts[0].active = true;
          applyActiveAccountToFields();
          await window.api.setActiveSession(accounts[0].name);
        }
      }
      renderAccounts();
      renderSidebarAccountChip();
      updateLoginButtonLabel();
    });
  });
}

function renderSidebarAccountChip() {
  const chip = document.getElementById('sidebarAccountChip');
  const topbarChip = document.getElementById('topbarAccountChip');
  const active = accounts.find((a) => a.active);

  if (!active) {
    if (chip) chip.innerHTML = `<div class="avatar">?</div><div><div class="account-name">Belum ada akun</div></div>`;
    if (topbarChip) topbarChip.innerHTML = `<div class="avatar">?</div><div><div class="topbar-account-name">Belum ada akun</div></div>`;
    return;
  }

  const avatarHtml = active.avatarUrl
    ? `<img src="${active.avatarUrl}" class="avatar-img" alt="${active.name}" />`
    : `<div class="avatar">${active.name.slice(0, 1).toUpperCase()}</div>`;

  if (chip) {
    chip.innerHTML = `
      ${avatarHtml}
      <div>
        <div class="account-name">${active.name}</div>
        <div class="account-status"><span class="dot"></span> Aktif</div>
      </div>
    `;
  }
  if (topbarChip) {
    topbarChip.innerHTML = `
      <div class="topbar-avatar-wrap">${avatarHtml}<span class="topbar-active-dot"></span></div>
      <div>
        <div class="topbar-account-name">${active.name}</div>
        <div class="topbar-account-role">FotoYu Creator</div>
      </div>
    `;
  }
}

document.getElementById('addAccountBtn')?.addEventListener('click', () => {
  loginOverlay.classList.add('open');
});

function renderAccountProfileCard() {
  const avatarEl = document.getElementById('accountProfileAvatar');
  const nameEl = document.getElementById('accountProfileName');
  const handleEl = document.getElementById('accountProfileHandle');
  const ratingEl = document.getElementById('accountProfileRating');
  if (!avatarEl || !nameEl) return;

  const active = accounts.find((a) => a.active);
  if (!active) {
    avatarEl.innerHTML = '?';
    nameEl.textContent = 'Belum ada akun';
    handleEl.textContent = '—';
    ratingEl.textContent = '—';
    return;
  }

  avatarEl.innerHTML = active.avatarUrl
    ? `<img src="${active.avatarUrl}" alt="${active.name}" />`
    : (active.fullName || active.name).slice(0, 1).toUpperCase();
  nameEl.textContent = active.fullName || active.name;
  handleEl.textContent = `@${active.name}`;
  ratingEl.textContent = active.creatorRating != null
    ? `${active.creatorRating}${active.creatorRatingCount != null ? ` (${active.creatorRatingCount})` : ''}`
    : '—';

  window.api.fotoyuGetAccountInfo(active.token).then((infoRes) => {
    const badge = document.getElementById('accountVerifiedBadge');
    if (badge) badge.style.display = (infoRes.ok && infoRes.status === 'verified') ? 'inline-flex' : 'none';

    // /gs/v2/creators kasih rating yang lebih akurat daripada yang
    // tersimpan di sesi login — pakai ini kalau ada.
    if (infoRes.ok && infoRes.creatorRating != null) {
      ratingEl.textContent = `${infoRes.creatorRating}${infoRes.creatorRatingCount != null ? ` (${infoRes.creatorRatingCount})` : ''}`;
    }

    const followersEl = document.getElementById('accountProfileFollowers');
    const followingEl = document.getElementById('accountProfileFollowing');
    if (!infoRes.ok || !infoRes.memberId) {
      if (followersEl) followersEl.textContent = '—';
      if (followingEl) followingEl.textContent = '—';
      return;
    }
    window.api.fotoyuGetSocialCounts(active.token, infoRes.memberId).then((socialRes) => {
      if (!socialRes.ok) {
        if (followersEl) followersEl.textContent = '—';
        if (followingEl) followingEl.textContent = '—';
        return;
      }
      if (followersEl) followersEl.textContent = socialRes.followerCount.toLocaleString('id-ID');
      if (followingEl) followingEl.textContent = socialRes.followingCount.toLocaleString('id-ID');
    });
  });
  // Saldo dipindah ke halaman Keuangan (lihat loadFinanceBalance) --
  // dulu di sini juga ditampilkan tapi sekarang jadi duplikat, jadi
  // dihapus dari Analisis Akun.
}

renderAccounts();
renderSidebarAccountChip();

// ---------- Settings: performance mode ----------
document.querySelectorAll('.perf-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.perf-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    document.getElementById('compressWorkers').value = card.dataset.compress;
    document.getElementById('uploadWorkers').value = card.dataset.upload;
  });
});

document.getElementById('savePerfBtn')?.addEventListener('click', () => {
  const compress = document.getElementById('compressWorkers').value;
  const upload = document.getElementById('uploadWorkers').value;
  document.querySelectorAll('.perf-card').forEach((c) => c.classList.remove('active'));
  log(`Pengaturan performa disimpan: ${compress} compress worker, ${upload} upload worker`);
  alert('Pengaturan performa disimpan.');
});

// Fill in detected core count + local data path
(async () => {
  const cores = navigator.hardwareConcurrency || 8;
  const coreEl = document.getElementById('cpuCoreCount');
  if (coreEl) coreEl.textContent = cores;
  const maxCoreEl = document.getElementById('maxCoreLabel');
  if (maxCoreEl) maxCoreEl.textContent = cores;
  const pathEl = document.getElementById('localDataPath');
  if (pathEl) pathEl.textContent = '(diisi otomatis oleh app.getPath("userData") saat dijalankan)';
})();

// ---------- Dashboard: chart + gauge ----------
let dailyUploads = {}; // { 'YYYY-MM-DD': count }
let batchCount = 0;
let speedSamples = [];
let statDupTotal = 0;
let recentBatches = []; // [{ folder, total, done, failed, dup, timestamp }], newest first, capped at 50

function renderUploadChart() {
  const svg = document.getElementById('uploadChart');
  if (!svg) return;
  const W = 560, H = 260, padL = 50, padR = 10, padT = 10, padB = 30;
  const days = [];
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }
  const values = days.map((k) => dailyUploads[k] || 0);
  const maxVal = Math.max(18, ...values);
  const stepY = maxVal / 3;

  let svgContent = '';
  for (let i = 0; i <= 3; i++) {
    const val = Math.round(stepY * i);
    const y = padT + (H - padT - padB) * (1 - i / 3);
    svgContent += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="chart-grid-line" />`;
    svgContent += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" class="chart-axis-label">${val} photo</text>`;
  }
  for (let i = 0; i < 6; i++) {
    const dayIdx = Math.round((i / 5) * (days.length - 1));
    const x = padL + ((W - padL - padR) * dayIdx) / (days.length - 1);
    const d = new Date(days[dayIdx]);
    const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
    svgContent += `<text x="${x}" y="${H - 8}" text-anchor="middle" class="chart-axis-label">${label}</text>`;
  }
  const points = values.map((v, i) => {
    const x = padL + ((W - padL - padR) * i) / (days.length - 1);
    const y = padT + (H - padT - padB) * (1 - v / maxVal);
    return `${x},${y}`;
  }).join(' ');
  svgContent += `<polyline points="${points}" class="chart-line" />`;

  svg.innerHTML = svgContent;

  const totalThisMonth = Object.entries(dailyUploads)
    .filter(([k]) => k.slice(0, 7) === now.toISOString().slice(0, 7))
    .reduce((sum, [, v]) => sum + v, 0);
  document.getElementById('statTotalUploaded').innerHTML = `${totalThisMonth.toLocaleString('id-ID')} <span class="sc-unit">foto</span>`;

  const avgPerDay = values.reduce((a, b) => a + b, 0) / values.length;
  const avgHint = document.getElementById('avgPerDayHint');
  if (avgHint) avgHint.textContent = `Avg ${avgPerDay.toFixed(1)} foto/hari`;
}

function renderGauge() {
  const avg = speedSamples.length ? speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length : 0;
  const maxSpeed = Math.max(18, Math.ceil(avg * 1.3));
  const pct = Math.min(1, avg / maxSpeed);
  const circumference = 251.3; // approx half-circle path length for r=80
  const offset = circumference - pct * circumference;
  document.getElementById('gaugeFill').style.strokeDashoffset = offset;
  document.getElementById('gaugeValue').textContent = avg.toFixed(1);
  document.getElementById('gaugeMax').textContent = maxSpeed;
}

// Persist current dashboard state to disk so it survives closing the app.
// Called after every batch instead of only on app-quit, so a crash or
// force-close doesn't lose data either.
function saveDashboardStats() {
  window.api.saveDashboardStats?.({
    dailyUploads, batchCount, speedSamples, statDupTotal, recentBatches,
  });
}

// Turns one batch's summary into a "Batch Terbaru" row element — used both
// for a fresh live batch and for replaying saved history on startup.
function renderBatchRow(entry) {
  const row = document.createElement('div');
  row.className = 'batch-row';
  row.innerHTML = `
    <div>
      <div class="batch-row-title">${entry.folder}</div>
      <div class="batch-row-meta">${new Date(entry.timestamp).toLocaleString('id-ID')} · ${entry.total} file</div>
    </div>
    <div class="batch-row-stats">
      <span class="brs-done">${entry.done} ok</span>
      <span class="brs-dup">${entry.dup} dup</span>
      <span class="brs-failed">${entry.failed} gagal</span>
    </div>
  `;
  return row;
}

// Batch Terbaru sekarang dipaginasi maksimal 5 per halaman (sebelumnya
// semua sampai 50 batch ditumpuk sekaligus dalam 1 kotak scroll) --
// permintaan user supaya kotaknya tidak terus memanjang.
const BATCH_TERBARU_PAGE_SIZE = 5;
let batchTerbaruPage = 1;

function renderBatchTerbaruList() {
  const box = document.getElementById('batchTerbaruBox');
  const pager = document.getElementById('batchTerbaruPager');
  const pageLabel = document.getElementById('batchTerbaruPageLabel');
  const prevBtn = document.getElementById('batchTerbaruPrevBtn');
  const nextBtn = document.getElementById('batchTerbaruNextBtn');
  if (!box) return;

  if (recentBatches.length === 0) {
    box.style.display = 'flex';
    box.innerHTML = 'Belum ada batch.';
    box.dataset.hasRows = '0';
    if (pager) pager.style.display = 'none';
    return;
  }

  const totalPages = Math.max(1, Math.ceil(recentBatches.length / BATCH_TERBARU_PAGE_SIZE));
  if (batchTerbaruPage > totalPages) batchTerbaruPage = totalPages;
  if (batchTerbaruPage < 1) batchTerbaruPage = 1;

  const start = (batchTerbaruPage - 1) * BATCH_TERBARU_PAGE_SIZE;
  const pageItems = recentBatches.slice(start, start + BATCH_TERBARU_PAGE_SIZE);

  box.style.display = 'block';
  box.innerHTML = '';
  box.dataset.hasRows = '1';
  pageItems.forEach((entry) => box.appendChild(renderBatchRow(entry)));

  if (pager) pager.style.display = recentBatches.length > BATCH_TERBARU_PAGE_SIZE ? 'flex' : 'none';
  if (pageLabel) pageLabel.textContent = `Halaman ${batchTerbaruPage}/${totalPages}`;
  if (prevBtn) prevBtn.disabled = batchTerbaruPage <= 1;
  if (nextBtn) nextBtn.disabled = batchTerbaruPage >= totalPages;
}

document.getElementById('batchTerbaruPrevBtn')?.addEventListener('click', () => {
  batchTerbaruPage -= 1;
  renderBatchTerbaruList();
});

document.getElementById('batchTerbaruNextBtn')?.addEventListener('click', () => {
  batchTerbaruPage += 1;
  renderBatchTerbaruList();
});

function addSessionRow(folder, total, done, failed, dup, avgSpeed) {
  batchCount += 1;
  document.getElementById('statBatchDone').textContent = batchCount;
  statDupTotal += dup;
  document.getElementById('statDup').textContent = statDupTotal;

  const key = new Date().toISOString().slice(0, 10);
  dailyUploads[key] = (dailyUploads[key] || 0) + done;
  renderUploadChart();

  if (avgSpeed) {
    speedSamples.push(avgSpeed);
    renderGauge();
  }

  const entry = { folder, total, done, failed, dup, timestamp: Date.now() };
  recentBatches.unshift(entry);
  if (recentBatches.length > 50) recentBatches = recentBatches.slice(0, 50);

  // Batch baru selalu dilihat dari halaman 1 (paling atas/terbaru).
  batchTerbaruPage = 1;
  renderBatchTerbaruList();

  saveDashboardStats();
}

// Restore everything saved from a previous session before the first render,
// so the dashboard shows real history instead of starting back at zero.
(async () => {
  try {
    const saved = await window.api.loadDashboardStats?.();
    if (saved) {
      dailyUploads = saved.dailyUploads || {};
      batchCount = saved.batchCount || 0;
      speedSamples = Array.isArray(saved.speedSamples) ? saved.speedSamples : [];
      statDupTotal = saved.statDupTotal || 0;
      recentBatches = Array.isArray(saved.recentBatches) ? saved.recentBatches : [];

      document.getElementById('statBatchDone').textContent = batchCount;
      document.getElementById('statDup').textContent = statDupTotal;

      renderBatchTerbaruList();
    }
  } catch (e) {
    // If the saved file is missing/corrupt, just start fresh — never block
    // the dashboard from rendering because of this.
  }
  renderUploadChart();
  renderGauge();
})();

// =====================================================================
// WATCH FOLDER — "jepret langsung upload" mode.
//
// Ini fitur terpisah dari flow manual (Scan Folder -> Mulai Upload) dan
// TIDAK mengubah logika compress/upload sama sekali — begitu file baru
// terdeteksi stabil di folder yang di-watch, kita panggil
// window.api.startUpload() persis seperti tombol manual, dengan array
// berisi 1 file. Jadi seluruh pipeline (kompresi, upload paralel,
// retry, dedup, dsb) tetap sama persis dengan yang sudah teruji.
//
// UI-nya sekarang halaman tersendiri di sidebar ("Tethering"), bukan
// panel ngambang lagi.
// =====================================================================

let watchFolderPath = null;
let watchFolderActive = false;
let watchQueue = [];
let watchProcessing = false;
const WATCH_RETRY_MAX = 3; // percobaan ulang kalau upload gagal (bukan duplikat)
const WATCH_RETRY_DELAY_MS = 3000;

// Statistik AKUMULASI sepanjang sesi watching (bukan per-file, karena
// tethering proses 1 file demi 1 file -- kalau ikut pola halaman Upload
// yang reset tiap batch selesai, angkanya bakal balik ke 0/"—" tiap
// abis 1 file, gak sempat kebaca user). Di-reset cuma pas "Mulai
// Watching" baru diklik (sesi baru).
let tetheringStats = { selesai: 0, dup: 0, gagal: 0, sessionStartMs: null };
let tetheringWaktuTimer = null;

function resetTetheringStats() {
  tetheringStats = { selesai: 0, dup: 0, gagal: 0, sessionStartMs: Date.now() };
  renderTetheringStatCards();
  clearInterval(tetheringWaktuTimer);
  tetheringWaktuTimer = setInterval(renderTetheringWaktu, 1000);
}

function stopTetheringStatsTimer() {
  clearInterval(tetheringWaktuTimer);
  tetheringWaktuTimer = null;
}

function renderTetheringWaktu() {
  const el = document.getElementById('tetheringPsWaktu');
  if (!el || !tetheringStats.sessionStartMs) return;
  const secs = Math.floor((Date.now() - tetheringStats.sessionStartMs) / 1000);
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  el.textContent = `${mm}:${ss}`;
}

function renderTetheringStatCards() {
  const selesaiEl = document.getElementById('tetheringPsSelesai');
  const dupEl = document.getElementById('tetheringPsDup');
  const gagalEl = document.getElementById('tetheringPsGagal');
  const uploadEl = document.getElementById('tetheringPsUpload');
  if (selesaiEl) selesaiEl.textContent = tetheringStats.selesai;
  if (dupEl) dupEl.textContent = tetheringStats.dup;
  if (gagalEl) gagalEl.textContent = tetheringStats.gagal;
  // "UPLOAD" di sini artinya sisa antrean (file yang terdeteksi tapi
  // belum sempat diproses), beda dari halaman Upload yang punya total
  // batch tetap dari awal -- tethering gak punya "total" karena file
  // baru bisa terus masuk kapan aja.
  if (uploadEl) uploadEl.textContent = watchQueue.length + (watchProcessing ? 1 : 0);
}

function watchLog(msg) {
  const box = document.getElementById('watchLogBox');
  if (!box) return;
  // Teks placeholder awal ("Belum ada aktivitas...") ditulis langsung
  // sebagai teks di dalam box (bukan child <div>), jadi tidak ikut
  // kehapus otomatis waktu baris log pertama di-prepend -- dibersihkan
  // manual sekali di sini kalau box belum pernah diisi log beneran.
  if (box.dataset.hasLog !== '1') {
    box.textContent = '';
    box.dataset.hasLog = '1';
  }
  const line = document.createElement('div');
  line.className = 'watch-log-line';
  line.textContent = `[${new Date().toLocaleTimeString('id-ID')}] ${msg}`;
  box.prepend(line);
  // keep the log short so it doesn't grow forever
  while (box.children.length > 50) box.removeChild(box.lastChild);
}

function setTetheringProgress(visible, label, pct) {
  // Panel-nya selalu kelihatan (berdiri sendiri, persis kayak panel
  // progress di halaman Upload) -- "visible" nentuin status "Mengupload"
  // vs "Menunggu" + bar-nya, BUKAN kartu SELESAI/DUP/GAGAL (itu diurus
  // renderTetheringStatCards, akumulasi sepanjang sesi, lihat komentar
  // tetheringStats di atas).
  const labelEl = document.getElementById('tetheringProgressStatusText');
  const pctEl = document.getElementById('tetheringProgressPct');
  const barEl = document.getElementById('tetheringProgressBarFill');
  if (labelEl) labelEl.textContent = visible ? (label || 'Mengupload…') : 'Menunggu…';
  const clamped = typeof pct === 'number' ? Math.max(0, Math.min(100, pct)) : 0;
  if (pctEl) pctEl.textContent = visible ? clamped : 0;
  if (barEl) barEl.style.width = visible ? `${clamped}%` : '0%';
  renderTetheringStatCards();
}

// Progress upload per-file khusus Tethering -- startUpload's
// onUploadProgress event ini SAMA dengan yang dipakai halaman Upload
// (lihat listener global di bawah), jadi progress upload tethering juga
// ikut ke-broadcast lewat sini. currentWatchFileName dipakai supaya
// label progress bisa nunjukin nama file yang lagi diproses.
let currentWatchFileName = null;

// Files detected while one is still uploading get queued and processed
// one at a time — start-upload's internal state (pause/cancel/progress)
// is shared per-call, so running two batches at once would conflict.
async function processWatchQueue() {
  if (watchProcessing) return;
  watchProcessing = true;
  while (watchQueue.length > 0) {
    const fileEntry = watchQueue.shift();
    currentWatchFileName = fileEntry.name;
    let attempt = 0;
    let result = null;
    let lastError = null;
    while (attempt <= WATCH_RETRY_MAX) {
      attempt += 1;
      const attemptLabel = attempt > 1 ? ` (percobaan ke-${attempt})` : '';
      watchLog(`Mengupload: ${fileEntry.name}${attemptLabel}...`);
      setTetheringProgress(true, `Mengupload ${fileEntry.name}${attemptLabel}...`, 0);
      try {
        const config = collectConfig();
        if (!config.token || !config.fototree) {
          watchLog(`Dilewati (${fileEntry.name}): akun/FotoTree belum dipilih.`);
          result = { done: 0, dup: 0, failed: 1, skip: true };
          break;
        }
        result = await window.api.startUpload([fileEntry], config);
        if (result.done > 0 || result.dup > 0) break; // sukses atau memang duplikat -- tidak perlu diulang
        lastError = null;
      } catch (e) {
        lastError = e;
        result = null;
      }
      // Sampai sini berarti upload gagal (bukan duplikat) -- coba lagi
      // kalau masih ada jatah percobaan.
      if (attempt <= WATCH_RETRY_MAX) {
        watchLog(`✗ Gagal (percobaan ke-${attempt}): ${fileEntry.name}${lastError ? ` — ${lastError.message || lastError}` : ''}. Mengulang dalam ${WATCH_RETRY_DELAY_MS / 1000} detik...`);
        await new Promise((r) => setTimeout(r, WATCH_RETRY_DELAY_MS));
      }
    }
    if (result?.skip) {
      // sudah di-log di atas -- dilewati (belum login/FotoTree), tidak dihitung ke statistik.
    } else if (result && result.done > 0) {
      watchLog(`✓ Selesai: ${fileEntry.name}`);
      tetheringStats.selesai += 1;
    } else if (result && result.dup > 0) {
      watchLog(`= Duplikat, dilewati: ${fileEntry.name}`);
      tetheringStats.dup += 1;
    } else {
      watchLog(`✗ Gagal total setelah ${WATCH_RETRY_MAX + 1}x percobaan: ${fileEntry.name}${lastError ? ` — ${lastError.message || lastError}` : ''}`);
      tetheringStats.gagal += 1;
    }
    setTetheringProgress(false, null, 0);
    currentWatchFileName = null;
  }
  watchProcessing = false;
  renderTetheringStatCards(); // update kolom UPLOAD (antrean) begitu benar-benar kosong
}

window.api.onWatchNewFile?.((fileEntry) => {
  watchLog(`Terdeteksi file baru: ${fileEntry.name}`);
  watchQueue.push(fileEntry);
  renderTetheringStatCards();
  processWatchQueue();
});

// Nunjukin ringkasan (read-only) dari setting yang lagi aktif di halaman
// Upload — FotoTree, harga, breakdown fee, lokasi. Auto-upload dari
// Tethering memang pakai konfigurasi yang sama dengan halaman Upload
// (lihat collectConfig() di processWatchQueue), jadi ini cuma cerminan
// dari situ, bukan sumber data terpisah.
function refreshTetheringSummary() {
  const fototreeEl = document.getElementById('fototree');
  const priceEl = document.getElementById('basePrice');

  const fototreeVal = document.getElementById('tetheringSummaryFototree');
  if (fototreeVal) {
    fototreeVal.textContent = (selectedFototreeTagId && fototreeEl?.value)
      ? fototreeEl.value
      : 'Belum dipilih';
  }

  const priceVal = document.getElementById('tetheringSummaryPrice');
  if (priceVal) priceVal.textContent = priceEl?.value ? formatRupiah(priceEl.value) : '—';

  const locVal = document.getElementById('tetheringSummaryLocation');
  if (locVal) locVal.textContent = selectedFototreeLocation?.name || '—';

  // Tarik langsung dari breakdown yang sudah dihitung di halaman Upload
  // (kalau sudah pernah dimuat), tidak nembak API lagi supaya tidak dobel.
  const feeBox = document.getElementById('tetheringSummaryFeeBox');
  const sourceFeeBox = document.getElementById('feeBreakdownBox');
  if (feeBox && sourceFeeBox && sourceFeeBox.style.display !== 'none') {
    document.getElementById('tetheringSummaryNetCreator').textContent = document.getElementById('pbNetCreator')?.textContent || '—';
    document.getElementById('tetheringSummaryFotoyuFee').textContent = document.getElementById('pbFotoyuFee')?.textContent || '—';
    document.getElementById('tetheringSummaryFinal').textContent = document.getElementById('pbFinal')?.textContent || '—';
    feeBox.style.display = 'block';
  } else if (feeBox) {
    feeBox.style.display = 'none';
  }
}

document.getElementById('tetheringGoToUploadBtn')?.addEventListener('click', () => {
  document.querySelector('.nav-item[data-page="upload"]')?.click();
});

document.getElementById('tetheringPickFolderBtn')?.addEventListener('click', async () => {
  const folder = await window.api.pickFolder();
  if (!folder) return;
  watchFolderPath = folder;
  const input = document.getElementById('tetheringFolderPathInput');
  if (input) input.value = folder;
});

document.getElementById('tetheringToggleBtn')?.addEventListener('click', async () => {
  const btn = document.getElementById('tetheringToggleBtn');
  const dot = document.getElementById('tetheringStatusDot');
  const statusText = document.getElementById('tetheringStatusText');
  if (!watchFolderActive) {
    if (!watchFolderPath) {
      alert('Pilih folder yang mau di-watch dulu.');
      return;
    }
    const config = collectConfig();
    if (!config.token || !config.fototree) {
      alert('Login akun & pilih FotoTree dulu sebelum mulai watching.');
      return;
    }
    await window.api.startWatchFolder(watchFolderPath, currentMode, false);
    watchFolderActive = true;
    btn.textContent = 'Berhenti Watching';
    btn.classList.add('btn-danger-outline');
    btn.classList.remove('btn-primary');
    if (dot) dot.classList.add('tethering-dot-active');
    if (statusText) {
      statusText.textContent = 'Aktif';
      statusText.classList.remove('status-pill-off');
      statusText.classList.add('status-pill-on');
    }
    watchLog(`Mulai memantau: ${watchFolderPath}`);
    resetTetheringStats();
  } else {
    await window.api.stopWatchFolder();
    watchFolderActive = false;
    btn.textContent = 'Mulai Watching';
    btn.classList.remove('btn-danger-outline');
    btn.classList.add('btn-primary');
    if (dot) dot.classList.remove('tethering-dot-active');
    if (statusText) {
      statusText.textContent = 'Tidak Aktif';
      statusText.classList.remove('status-pill-on');
      statusText.classList.add('status-pill-off');
    }
    watchLog('Berhenti memantau.');
    stopTetheringStatsTimer();
  }
});

// =====================================================================
// THEME SWITCHER (Terang / Gelap / Ikuti Sistem)
// Preferensi disimpan di localStorage (aman dipakai di sini — ini app
// desktop Electron sungguhan, bukan artifact browser sandbox).
// =====================================================================
const THEME_STORAGE_KEY = 'picdrop-theme-choice';
const osDarkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function resolveTheme(choice) {
  if (choice === 'system') return osDarkMediaQuery.matches ? 'dark' : 'light';
  return choice; // 'light' or 'dark' directly
}

function applyTheme(choice) {
  const resolved = resolveTheme(choice);
  document.documentElement.setAttribute('data-theme', resolved);

  const label = document.getElementById('currentThemeLabel');
  if (label) {
    const names = { system: 'SISTEM', light: 'TERANG', dark: 'GELAP' };
    label.textContent = `SAAT INI: ${names[choice] || choice.toUpperCase()}`;
  }

  document.querySelectorAll('.theme-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.themeChoice === choice);
  });
}

function setTheme(choice) {
  localStorage.setItem(THEME_STORAGE_KEY, choice);
  applyTheme(choice);
}

// Kalau lagi mode "system" dan OS-nya berubah tema (misal laptop otomatis
// pindah ke dark mode pas malam), ikut berubah tanpa perlu restart app.
osDarkMediaQuery.addEventListener('change', () => {
  const current = localStorage.getItem(THEME_STORAGE_KEY) || 'system';
  if (current === 'system') applyTheme('system');
});

document.querySelectorAll('.theme-card').forEach((card) => {
  card.addEventListener('click', () => setTheme(card.dataset.themeChoice));
});

// Terapkan tema begitu app dibuka (default: ikut sistem kalau belum
// pernah pilih sebelumnya).
setTheme(localStorage.getItem(THEME_STORAGE_KEY) || 'system');

// Shortcut ganti tema dari bar atas — klik langsung toggle terang<->gelap
// (tidak lewat "Ikuti Sistem", itu tetap diatur dari halaman Settings).
document.getElementById('topbarThemeBtn')?.addEventListener('click', () => {
  const resolved = document.documentElement.getAttribute('data-theme');
  setTheme(resolved === 'dark' ? 'light' : 'dark');
  const btn = document.getElementById('topbarThemeBtn');
  if (btn) btn.textContent = resolved === 'dark' ? '☀️' : '🌙';
});

// =====================================================================
// RINCIAN HARGA (fee breakdown) — pakai data ASLI dari API FotoYu
// (GET /payment/v2/transactions/fee?price=...&tag_id=...), bukan
// perkiraan. Butuh harga & FotoTree yang sudah dipilih; kalau salah
// satu belum ada, box breakdown disembunyikan dan diganti hint.
// =====================================================================
let feeBreakdownDebounce = null;

function formatRupiah(n) {
  return `Rp ${Number(n || 0).toLocaleString('id-ID')}`;
}

async function fetchAndRenderFeeBreakdown() {
  const box = document.getElementById('feeBreakdownBox');
  const hint = document.getElementById('feeBreakdownHint');
  if (!box || !hint) return;

  const price = document.getElementById('basePrice')?.value;
  const tagId = selectedFototreeTagId;
  const token = document.getElementById('apiToken')?.value || '';

  if (!price || !tagId || !token) {
    box.style.display = 'none';
    hint.style.display = 'block';
    hint.textContent = !tagId
      ? 'Pilih FotoTree dulu untuk lihat rincian harga.'
      : (!token ? 'Login akun dulu untuk lihat rincian harga.' : 'Isi harga per foto untuk lihat rincian harga.');
    return;
  }

  try {
    const res = await window.api.fotoyuGetFee(price, tagId, token);
    if (!res.ok) {
      box.style.display = 'none';
      hint.style.display = 'block';
      hint.textContent = res.error || 'Gagal memuat rincian harga.';
      return;
    }
    const f = res.fee;
    document.getElementById('pbNetCreator').textContent =
      `${formatRupiah(f.netCreatorNominal)} (${f.netCreatorPercentage}%)`;
    document.getElementById('pbFotoyuFee').textContent =
      `${formatRupiah(f.fotoyuFeeNominal)} (${f.fotoyuFeePercentage}%)`;
    document.getElementById('pbFinal').textContent = formatRupiah(f.finalNominal);
    box.style.display = 'block';
    hint.style.display = 'none';
  } catch (e) {
    box.style.display = 'none';
    hint.style.display = 'block';
    hint.textContent = 'Gagal memuat rincian harga.';
  }
}

// Dipanggil dari luar (pilih FotoTree, load preset) — langsung tanpa
// nunggu, karena itu bukan hasil ketikan cepat.
function refreshFeeBreakdown() {
  clearTimeout(feeBreakdownDebounce);
  fetchAndRenderFeeBreakdown();
}

// Perubahan di kolom harga didebounce dulu (500ms) supaya nggak nembak
// API tiap satu huruf/angka diketik.
document.getElementById('basePrice')?.addEventListener('input', () => {
  clearTimeout(feeBreakdownDebounce);
  feeBreakdownDebounce = setTimeout(fetchAndRenderFeeBreakdown, 500);
});

// =====================================================================
// NOTIFIKASI PENJUALAN — polling berkala ke endpoint yang sama dipakai
// "Event Terpopuler" (creations?filter=sold), bandingkan sama penjualan
// terakhir yang sudah dilihat. content_id terakhir disimpan di
// localStorage supaya nggak notif ulang hal yang sama tiap buka app.
// =====================================================================
const SALES_LAST_SEEN_KEY = 'picdrop-last-seen-sale-id';
let notifUnreadCount = 0;
let notifItems = []; // { contentId, price, purchasedAt }[]

function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

function renderNotifPanel() {
  const list = document.getElementById('topbarNotifList');
  const badge = document.getElementById('topbarNotifBadge');
  if (!list || !badge) return;

  if (notifUnreadCount > 0) {
    badge.textContent = notifUnreadCount > 9 ? '9+' : notifUnreadCount;
    badge.style.display = 'flex';
  } else {
    badge.style.display = 'none';
  }

  if (notifItems.length === 0) {
    list.innerHTML = '<div class="hint-text" style="padding:16px;">Belum ada penjualan baru.</div>';
    return;
  }
  list.innerHTML = notifItems.map((n) => `
    <div class="topbar-notif-item" data-content-id="${n.contentId}" style="cursor:pointer;">
      <div class="topbar-notif-item-icon">💰</div>
      <div>
        <div class="topbar-notif-item-title">${n.title || 'Foto kamu terjual'}${n.price ? ` — ${formatRupiah(n.price)}` : ''}</div>
        <div class="hint-text" style="font-size:12px;">${n.eventName ? `📍 ${n.eventName}` : ''}</div>
        <div class="topbar-notif-item-time">${formatRelativeTime(n.purchasedAt)}</div>
      </div>
    </div>
  `).join('');

  // Klik notifikasi manapun langsung buka halaman "Kirim Ulang" dan tutup
  // panel dropdown-nya - foto yang barusan diklik memang belum tentu jadi
  // baris pertama di sana (halaman itu urut dari yang paling lama), tapi
  // ini tetap jalan tercepat menuju alur kirim ulang tanpa perlu navigasi manual.
  list.querySelectorAll('.topbar-notif-item').forEach((el) => {
    el.addEventListener('click', () => {
      document.getElementById('topbarNotifPanel').style.display = 'none';
      document.querySelector('.nav-item[data-page="resend"]')?.click();
    });
  });
}

// Notifikasi desktop native (Windows Action Center / macOS Notification
// Center) -- Web Notification API bawaan Electron, tidak butuh IPC atau
// izin tambahan. Klik notifikasinya langsung fokus ke jendela app dan
// buka halaman "Kirim Ulang".
function showSaleDesktopNotification(item) {
  try {
    const priceLabel = item.price != null ? `Rp ${Number(item.price).toLocaleString('id-ID')}` : '';
    const notif = new Notification('📸 Foto Laku!', {
      body: [item.title, item.eventName, priceLabel].filter(Boolean).join(' · ') || 'Ada foto baru terjual.',
      icon: 'assets/app-icon.png',
      silent: false,
    });
    notif.onclick = () => {
      window.focus();
      document.querySelector('.nav-item[data-page="resend"]')?.click();
    };
  } catch (e) {
    // Notifikasi gagal (mis. OS tidak izinkan) -- diam-diam saja, jangan
    // ganggu alur utama cek penjualan.
  }
}

async function checkNewSales() {
  const token = document.getElementById('apiToken')?.value || '';
  if (!token) return;
  const lastSeen = localStorage.getItem(SALES_LAST_SEEN_KEY);
  try {
    const res = await window.api.fotoyuCheckNewSales(token, lastSeen);
    if (!res.ok) return;
    if (res.newSales.length > 0) {
      const fresh = res.newSales.map((it) => ({
        contentId: it.content_id,
        title: it.title || null,
        eventName: it.eventName || null,
        price: it.price ?? it.final_price ?? null,
        purchasedAt: it.purchased_at || null,
      }));

      // Notif desktop untuk SETIAP foto laku, langsung waktu terdeteksi --
      // tidak perlu buka app buat tahu. Ditembak sebelum tahu hasil
      // Auto-Kirim Ulang (berhasil atau tidak), supaya user langsung dapat
      // kabar secepat mungkin.
      fresh.forEach(showSaleDesktopNotification);

      // Coba Auto-Kirim Ulang dulu (kalau aktif) -- cuma yang GAGAL/tidak
      // ketemu file-nya yang lanjut masuk ke notifikasi manual di bawah.
      const unresolved = await autoResendFreshSales(token, fresh, res.newSales);

      if (unresolved.length > 0) {
        notifItems = [...unresolved, ...notifItems].slice(0, 20);
        notifUnreadCount += unresolved.length;
        renderNotifPanel();
      }
    }
    if (res.latestContentId) localStorage.setItem(SALES_LAST_SEEN_KEY, res.latestContentId);
  } catch (e) {
    // diam-diam gagal — jangan ganggu user dengan error polling di latar belakang
  }
}

document.getElementById('topbarNotifBtn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const panel = document.getElementById('topbarNotifPanel');
  if (!panel) return;
  const opening = panel.style.display === 'none';
  panel.style.display = opening ? 'block' : 'none';
  if (opening) {
    notifUnreadCount = 0;
    renderNotifPanel();
  }
});
document.addEventListener('click', (e) => {
  const panel = document.getElementById('topbarNotifPanel');
  const wrap = document.querySelector('.topbar-notif-wrap');
  if (panel && wrap && !wrap.contains(e.target)) panel.style.display = 'none';
});

checkNewSales();
setInterval(checkNewSales, 90000); // cek tiap 90 detik

// =====================================================================
// BAHASA (ID / EN) — Tahap 1: sidebar, judul halaman, bar atas.
// Ini BUKAN terjemahan lengkap seluruh app (ratusan field/label/hint
// belum tercakup) — nambah cakupan berikutnya tinggal nambah data-i18n
// di HTML + entry baru di kamus di bawah.
// =====================================================================
const LANG_STORAGE_KEY = 'picdrop-lang-choice';
const TRANSLATIONS = {
  id: {
    nav_upload: 'Upload', nav_tethering: 'Tethering', nav_dashboard: 'Dashboard',
    nav_tree: 'Analisa Event', nav_analytics: 'Analisis Akun', nav_finance: 'Keuangan', nav_accounts: 'Accounts',
    nav_settings: 'Settings', nav_guide: 'Panduan',
    title_dashboard: 'Dashboard', title_upload: 'Upload Karyamu',
    title_tethering: 'Tethering Auto-Upload', title_tree: 'Analisa Event',
    title_analytics: 'Analisis Akun', title_accounts: 'Accounts',
    title_settings: 'Settings', title_guide: 'Panduan',
  },
  en: {
    nav_upload: 'Upload', nav_tethering: 'Tethering', nav_dashboard: 'Dashboard',
    nav_tree: 'Event Analysis', nav_analytics: 'Account Analysis', nav_finance: 'Finance', nav_accounts: 'Accounts',
    nav_settings: 'Settings', nav_guide: 'Guide',
    title_dashboard: 'Dashboard', title_upload: 'Upload Your Work',
    title_tethering: 'Tethering Auto-Upload', title_tree: 'Event Analysis',
    title_analytics: 'Account Analysis', title_accounts: 'Accounts',
    title_settings: 'Settings', title_guide: 'Guide',
  },
};

function applyLanguage(lang) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.id;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (dict[key]) el.textContent = dict[key];
  });
  const label = document.getElementById('topbarLangLabel');
  if (label) label.textContent = lang.toUpperCase();
}

document.getElementById('topbarLangBtn')?.addEventListener('click', () => {
  const current = localStorage.getItem(LANG_STORAGE_KEY) || 'id';
  const next = current === 'id' ? 'en' : 'id';
  localStorage.setItem(LANG_STORAGE_KEY, next);
  applyLanguage(next);
});

applyLanguage(localStorage.getItem(LANG_STORAGE_KEY) || 'id');

// =====================================================================
// DASHBOARD: PENJUALAN TERBARU — pakai endpoint riwayat transaksi asli
// (payment/v5/transactions/history), difilter ke transaction_type
// "Received" saja (penjualan, bukan penarikan saldo).
// =====================================================================
let dashboardSalesData = [];
let dashboardSalesRevealed = false;

function renderDashboardSalesTable() {
  const body = document.getElementById('dashboardSalesTableBody');
  if (!body) return;
  if (dashboardSalesData.length === 0) {
    body.innerHTML = '<tr><td colspan="5" class="hint-text" style="padding:16px;">Belum ada penjualan.</td></tr>';
    return;
  }
  body.innerHTML = dashboardSalesData.map((s) => {
    const priceHtml = dashboardSalesRevealed
      ? formatRupiah(s.amount)
      : `<span class="sales-price-masked">${'•'.repeat(6)}</span>`;
    const statusClass = s.status === 'COMPLETED' ? 'status-badge-completed' : 'status-badge-pending';
    const dateLabel = s.date ? new Date(s.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    return `
      <tr>
        <td style="font-family:'JetBrains Mono',monospace; font-weight:700;">${s.invoiceId}</td>
        <td>${s.username || '—'}</td>
        <td>Rp ${priceHtml}</td>
        <td><span class="status-badge-pill ${statusClass}">${s.status}</span></td>
        <td style="text-align:right; color:var(--text-dim);">${dateLabel}</td>
      </tr>
    `;
  }).join('');
}

async function loadDashboardSales() {
  const token = document.getElementById('apiToken')?.value || '';
  if (!token) return;
  const res = await window.api.fotoyuGetTransactionHistory(token, 1, 20);
  if (!res.ok) {
    const body = document.getElementById('dashboardSalesTableBody');
    if (body) body.innerHTML = `<tr><td colspan="5" class="hint-text" style="padding:16px;">Gagal memuat: ${res.error}</td></tr>`;
    return;
  }
  dashboardSalesData = res.sales;
  renderDashboardSalesTable();
}

document.getElementById('dashboardSalesRevealBtn')?.addEventListener('click', function () {
  dashboardSalesRevealed = !dashboardSalesRevealed;
  this.textContent = dashboardSalesRevealed ? '🙈' : '👁';
  this.title = dashboardSalesRevealed ? 'Sembunyikan harga' : 'Tampilkan harga';
  renderDashboardSalesTable();
});

loadDashboardSales();

// =====================================================================
// KEUANGAN — saldo + riwayat SEMUA transaksi (bukan cuma penjualan).
// Tahap 1: saldo (endpoint sama dengan Analisis Akun) + tabel riwayat
// transaksi dengan pagination. Breakdown per FotoTree/Event (laba-rugi
// per event) BELUM ada di tahap ini -- itu perlu fetch detail per
// transaksi satu-satu (fotoyu-transaction-details) untuk tahu FotoTree
// mana yang terkait, jadi disengaja ditunda ke tahap berikutnya supaya
// tidak kena rate-limit kalau riwayatnya panjang.
// =====================================================================
let financeBalanceRevealed = false;

const FINANCE_TYPE_LABELS = {
  Received: 'Penjualan',
  Withdraw: 'Penarikan',
  Refund_to: 'Refund',
  Purchase: 'Pembelian',
  Incentive: 'Insentif',
  UNKNOWN: 'Lainnya',
};

function financeActiveToken() {
  return document.getElementById('apiToken')?.value || '';
}

function loadFinanceBalance() {
  const token = financeActiveToken();
  if (!token) return;
  window.api.fotoyuGetBalance(token).then((res) => {
    if (!res.ok) return;
    const total = res.balance + res.pendingBalance + res.excessBalance;
    const totalEl = document.getElementById('financeBalanceTotal');
    const activeEl = document.getElementById('financeBalanceActive');
    const pendingEl = document.getElementById('financeBalancePending');
    const excessEl = document.getElementById('financeBalanceExcess');
    if (!totalEl || !activeEl || !pendingEl || !excessEl) return;
    totalEl.dataset.value = formatRupiah(total);
    activeEl.dataset.value = formatRupiah(res.balance);
    pendingEl.dataset.value = formatRupiah(res.pendingBalance);
    excessEl.dataset.value = formatRupiah(res.excessBalance);
    if (financeBalanceRevealed) {
      totalEl.textContent = totalEl.dataset.value;
      activeEl.textContent = activeEl.dataset.value;
      pendingEl.textContent = pendingEl.dataset.value;
      excessEl.textContent = excessEl.dataset.value;
    }
  }).catch((e) => {
    // Pengaman: kalau ada bridge window.api.* yang ternyata tidak ada
    // (misalnya preload.js belum ke-update), ini dulu bikin tampilan
    // diam selamanya tanpa pesan apapun -- sekarang minimal kelihatan
    // di console, tidak menggantung diam-diam.
    console.error('[Keuangan] loadFinanceBalance gagal:', e);
  });
}

document.getElementById('financeBalanceRevealBtn')?.addEventListener('click', function () {
  financeBalanceRevealed = !financeBalanceRevealed;
  this.textContent = financeBalanceRevealed ? '🙈' : '👁';
  this.title = financeBalanceRevealed ? 'Sembunyikan saldo' : 'Tampilkan saldo';
  ['financeBalanceTotal', 'financeBalanceActive', 'financeBalancePending', 'financeBalanceExcess'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = financeBalanceRevealed ? (el.dataset.value || '') : '••••••';
  });
});

// ---------------------------------------------------------------------
// KEUANGAN Tahap 2 — Ringkasan per FotoTree/Event.
// Scan bisa lama (baca komentar main.js), jadi hasil terakhir disimpan
// lokal (finance-events-scan.json, keyed per username) supaya buka
// halaman Keuangan lagi tidak perlu scan ulang -- user klik "Scan Semua
// Riwayat" secara sadar kalau mau data terbaru.
// ---------------------------------------------------------------------
let financeEventsData = [];
let financeEventsRevealed = false;
let financeEventsScanning = false;
let financeEventsFilterText = '';
let financeEventsSortBy = 'pendapatan'; // 'pendapatan' | 'tanggal'

function financeActiveUsername() {
  const active = accounts.find((a) => a.active);
  return active ? active.username : null;
}

const FINANCE_EVENTS_PAGE_SIZE = 10;
let financeEventsPage = 1;

function renderFinanceEventsTable() {
  const body = document.getElementById('financeEventsTableBody');
  if (!body) return;
  const filter = financeEventsFilterText.trim().toLowerCase();
  let filtered = filter
    ? financeEventsData.filter((e) => e.name.toLowerCase().includes(filter))
    : financeEventsData.slice();

  // "Tanggal" mengurutkan berdasarkan transaksi TERAKHIR yang tercatat
  // di event itu (latestDate) -- bukan tanggal event aslinya (FotoYu
  // tidak selalu punya itu di data yang sudah kita kumpulkan), jadi ini
  // lebih tepatnya "kapan terakhir ada penjualan di FotoTree ini".
  if (financeEventsSortBy === 'tanggal') {
    filtered = filtered.slice().sort((a, b) => (b.latestDate || '').localeCompare(a.latestDate || ''));
  } else {
    filtered = filtered.slice().sort((a, b) => b.pendapatan - a.pendapatan);
  }

  const pager = document.getElementById('financeEventsPager');
  const pageLabel = document.getElementById('financeEventsPageLabel');
  const prevBtn = document.getElementById('financeEventsPrevBtn');
  const nextBtn = document.getElementById('financeEventsNextBtn');

  if (financeEventsData.length === 0) {
    body.innerHTML = '<tr><td colspan="8" class="hint-text" style="padding:16px;">Belum pernah di-scan. Klik "Riwayat Lengkap" untuk mulai.</td></tr>';
    if (pager) pager.style.display = 'none';
    return;
  }
  if (filtered.length === 0) {
    body.innerHTML = '<tr><td colspan="8" class="hint-text" style="padding:16px;">Tidak ada FotoTree/Event yang cocok dengan pencarian.</td></tr>';
    if (pager) pager.style.display = 'none';
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / FINANCE_EVENTS_PAGE_SIZE));
  if (financeEventsPage > totalPages) financeEventsPage = totalPages;
  if (financeEventsPage < 1) financeEventsPage = 1;
  const start = (financeEventsPage - 1) * FINANCE_EVENTS_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + FINANCE_EVENTS_PAGE_SIZE);

  body.innerHTML = pageItems.map((e) => {
    const pendapatanHtml = financeEventsRevealed
      ? formatRupiah(e.pendapatan)
      : `<span class="sales-price-masked">${'•'.repeat(6)}</span>`;
    const bebanHtml = financeEventsRevealed
      ? formatRupiah(e.beban || 0)
      : `<span class="sales-price-masked">${'•'.repeat(6)}</span>`;
    const labaHtml = financeEventsRevealed
      ? formatRupiah(e.laba || 0)
      : `<span class="sales-price-masked">${'•'.repeat(6)}</span>`;
    return `
      <tr class="finance-event-row" data-event-name="${e.name.replace(/"/g, '&quot;')}"${e.isUngrouped ? ' style="opacity:0.85;"' : ''}>
        <td>${e.name}</td>
        <td>${pendapatanHtml}</td>
        <td>${bebanHtml}</td>
        <td>${labaHtml}</td>
        <td>${(e.fotoSatuan || 0).toLocaleString('id-ID')}</td>
        <td>${(e.videoSatuan || 0).toLocaleString('id-ID')}</td>
        <td>${(e.paket || 0).toLocaleString('id-ID')}</td>
        <td style="text-align:right;">
          <button class="btn btn-sm finance-export-csv-btn" data-event-name="${e.name.replace(/"/g, '&quot;')}" title="Export CSV">⬇ CSV</button>
        </td>
      </tr>
    `;
  }).join('');

  if (pager) pager.style.display = filtered.length > FINANCE_EVENTS_PAGE_SIZE ? 'flex' : 'none';
  if (pageLabel) pageLabel.textContent = `Halaman ${financeEventsPage}/${totalPages}`;
  if (prevBtn) prevBtn.disabled = financeEventsPage <= 1;
  if (nextBtn) nextBtn.disabled = financeEventsPage >= totalPages;
}

document.getElementById('financeEventsPrevBtn')?.addEventListener('click', () => {
  financeEventsPage -= 1;
  renderFinanceEventsTable();
});

document.getElementById('financeEventsNextBtn')?.addEventListener('click', () => {
  financeEventsPage += 1;
  renderFinanceEventsTable();
});


// Export CSV per baris FotoTree/Event -- isinya daftar transaksi mentah
// (invoice, tanggal, jumlah, jenis) yang jadi dasar angka Pendapatan di
// baris itu, supaya bisa dicocokkan manual dengan riwayat asli di FotoYu
// kalau perlu. Dibuat langsung di renderer (Blob + link download),
// tidak perlu lewat main.js.
function exportFinanceEventCsv(eventName) {
  const ev = financeEventsData.find((e) => e.name === eventName);
  if (!ev) return;
  const rows = [['Invoice ID', 'Jenis', 'Jumlah', 'Tanggal']];
  (ev.transactions || []).forEach((t) => {
    const jenisLabelMap = { video: 'Video Satuan', paket: 'Paket' };
    const jenisLabel = jenisLabelMap[t.kind] || 'Foto Satuan';
    const tanggal = t.date ? new Date(t.date).toISOString() : '';
    rows.push([t.invoiceId || '', jenisLabel, t.amount || 0, tanggal]);
  });
  const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = eventName.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  a.href = url;
  a.download = `keuangan-${safeName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

document.getElementById('financeEventsTableBody')?.addEventListener('click', (e) => {
  const csvBtn = e.target.closest('.finance-export-csv-btn');
  if (csvBtn) {
    exportFinanceEventCsv(csvBtn.dataset.eventName);
  }
  // Galeri foto per FotoTree DIMATIKAN (2026-09-06) -- content_id (dari
  // transaksi) dan post_id (dari tree/v1/leaves) terbukti dua skema ID
  // yang sama sekali berbeda (bukan cuma beda format), jadi tidak ada
  // cara aman mencocokkan foto ke penjualan akun ini. Klik baris
  // sekarang tidak melakukan apa-apa -- fungsi openFinanceEventGallery
  // di bawah dibiarkan ada (tidak dipanggil) untuk referensi kalau
  // suatu saat ketemu field pencocokan yang benar.
});

// ---------------------------------------------------------------------
// Galeri foto per FotoTree/Event -- klik baris di tabel Keuangan.
// Foto yang muncul di sini adalah foto yang PERNAH TERJUAL di FotoTree
// itu (dari endpoint tree/v1/leaves, sama dengan yang dipakai Tree
// Analyzer) -- bukan semua foto yang pernah diupload ke FotoTree
// tersebut, hanya yang sudah ada transaksinya. Ini konsisten dengan
// konteks halaman Keuangan (yang memang berbasis data penjualan).
// ---------------------------------------------------------------------
let financeGalleryPhotos = [];
let financeGalleryIndex = 0;

function financeGalleryKeydownHandler(e) {
  if (e.key === 'Escape') closeFinanceLightbox();
  if (e.key === 'ArrowRight') financeGalleryShow(financeGalleryIndex + 1);
  if (e.key === 'ArrowLeft') financeGalleryShow(financeGalleryIndex - 1);
}

function closeFinanceGalleryOverlay() {
  document.getElementById('financeGalleryOverlay')?.remove();
  document.removeEventListener('keydown', financeGalleryKeydownHandler);
}

function closeFinanceLightbox() {
  document.getElementById('financeLightbox')?.remove();
}

function financeGalleryShow(index) {
  if (financeGalleryPhotos.length === 0) return;
  financeGalleryIndex = ((index % financeGalleryPhotos.length) + financeGalleryPhotos.length) % financeGalleryPhotos.length;
  const photo = financeGalleryPhotos[financeGalleryIndex];

  let lightbox = document.getElementById('financeLightbox');
  if (!lightbox) {
    lightbox = document.createElement('div');
    lightbox.id = 'financeLightbox';
    lightbox.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.92); z-index:1100; display:flex; align-items:center; justify-content:center;';
    document.body.appendChild(lightbox);
  }
  lightbox.innerHTML = `
    <button id="financeLightboxClose" style="position:absolute; top:20px; right:24px; background:none; border:none; color:#fff; font-size:28px; cursor:pointer;">✕</button>
    <button id="financeLightboxPrev" style="position:absolute; left:16px; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.1); border:none; color:#fff; font-size:28px; width:48px; height:48px; border-radius:50%; cursor:pointer;">←</button>
    <img src="${photo.url}" style="max-width:88%; max-height:88%; object-fit:contain; border-radius:6px;" />
    <button id="financeLightboxNext" style="position:absolute; right:16px; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.1); border:none; color:#fff; font-size:28px; width:48px; height:48px; border-radius:50%; cursor:pointer;">→</button>
    <div style="position:absolute; bottom:20px; left:50%; transform:translateX(-50%); color:#ccc; font-size:13px;">${financeGalleryIndex + 1} / ${financeGalleryPhotos.length}</div>
  `;
  document.getElementById('financeLightboxClose').addEventListener('click', closeFinanceLightbox);
  document.getElementById('financeLightboxPrev').addEventListener('click', () => financeGalleryShow(financeGalleryIndex - 1));
  document.getElementById('financeLightboxNext').addEventListener('click', () => financeGalleryShow(financeGalleryIndex + 1));
}

function renderFinanceGalleryGrid(eventName) {
  const overlay = document.getElementById('financeGalleryOverlay');
  if (!overlay) return;
  // Grid pakai grid-auto-rows (tinggi baris FIXED dalam piksel), BUKAN
  // aspect-ratio -- sebelumnya pakai aspect-ratio dan tampilannya rusak
  // (gambar meluber tumpang-tindih), kemungkinan karena tinggi baris
  // grid "auto" belum pasti saat aspect-ratio dihitung. Tinggi baris
  // pasti dari awal menghindari masalah itu sama sekali.
  const gridHtml = financeGalleryPhotos.map((p, idx) => `
    <div class="finance-gallery-thumb" data-index="${idx}" style="cursor:pointer; width:100%; height:100%; border-radius:6px; overflow:hidden; background:#111;">
      <img src="${p.url}" loading="lazy" style="display:block; width:100%; height:100%; object-fit:cover;" />
    </div>
  `).join('');
  overlay.innerHTML = `
    <div style="background:var(--panel-bg, #14141c); border-radius:12px; width:min(920px, 92vw); max-height:86vh; display:flex; flex-direction:column; overflow:hidden;">
      <div style="display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-bottom:1px solid var(--border, #2a2a35); flex-shrink:0;">
        <div>
          <div style="font-weight:700; font-size:16px;">${eventName}</div>
          <div class="hint-text" style="font-size:12px;">${financeGalleryPhotos.length} foto terjual</div>
        </div>
        <button id="financeGalleryCloseBtn" class="btn btn-sm">✕ Tutup</button>
      </div>
      <div style="padding:16px 20px; overflow-y:auto; display:grid; grid-template-columns:repeat(auto-fill, minmax(120px, 1fr)); grid-auto-rows:120px; gap:10px;">
        ${gridHtml || '<div class="hint-text">Belum ada foto tersimpan.</div>'}
      </div>
    </div>
  `;
  overlay.querySelector('#financeGalleryCloseBtn').addEventListener('click', closeFinanceGalleryOverlay);
  overlay.querySelectorAll('.finance-gallery-thumb').forEach((el) => {
    el.addEventListener('click', () => financeGalleryShow(parseInt(el.dataset.index, 10)));
  });
  document.addEventListener('keydown', financeGalleryKeydownHandler);
}

async function openFinanceEventGallery(eventName) {
  const ev = financeEventsData.find((e) => e.name === eventName);
  if (!ev || ev.isUngrouped) return; // baris tanpa FotoTree (per-transaksi) tidak punya galeri

  const token = financeActiveToken();
  if (!token) return;

  const existing = document.getElementById('financeGalleryOverlay');
  if (existing) existing.remove();
  const overlay = document.createElement('div');
  overlay.id = 'financeGalleryOverlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:1000; display:flex; align-items:center; justify-content:center; padding:24px;';
  overlay.innerHTML = `<div class="hint-text" style="color:#fff;">Mencari FotoTree "${eventName}"…</div>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeFinanceGalleryOverlay(); });
  document.body.appendChild(overlay);

  // Pencarian nama lengkap dulu; kalau kosong, coba lagi dengan kata
  // pertama saja -- nama panjang (apalagi ada angka tahun/kata banyak)
  // kadang gagal ketemu di pencarian FotoYu walau FotoTree-nya beneran
  // ada, jadi dicoba dipersempit dulu sebelum benar-benar nyerah.
  let searchRes = await window.api.fotoyuSearchFototree(eventName, token).catch((e) => ({ ok: false, error: String(e.message || e) }));
  if ((!searchRes.ok || !searchRes.items || searchRes.items.length === 0)) {
    const firstWord = eventName.trim().split(/\s+/)[0];
    if (firstWord && firstWord.length >= 3 && firstWord.toLowerCase() !== eventName.toLowerCase()) {
      if (!document.getElementById('financeGalleryOverlay')) return;
      overlay.innerHTML = `<div class="hint-text" style="color:#fff;">Mencari FotoTree "${firstWord}"…</div>`;
      const fallbackRes = await window.api.fotoyuSearchFototree(firstWord, token).catch((e) => ({ ok: false, error: String(e.message || e) }));
      if (fallbackRes.ok && fallbackRes.items && fallbackRes.items.length > 0) searchRes = fallbackRes;
    }
  }
  if (!document.getElementById('financeGalleryOverlay')) return; // ditutup user sebelum selesai
  if (!searchRes.ok || !searchRes.items || searchRes.items.length === 0) {
    overlay.innerHTML = `<div style="color:#fff; text-align:center;">FotoTree "${eventName}" tidak ditemukan di FotoYu (mungkin sudah dihapus/diganti nama).<br /><button id="financeGalleryCloseBtn2" class="btn btn-sm" style="margin-top:12px;">Tutup</button></div>`;
    document.getElementById('financeGalleryCloseBtn2')?.addEventListener('click', closeFinanceGalleryOverlay);
    return;
  }
  const exact = searchRes.items.find((it) => it.name.toLowerCase() === eventName.toLowerCase());
  const tree = exact || searchRes.items[0];

  overlay.innerHTML = `<div class="hint-text" style="color:#fff;">Memuat foto "${eventName}"…</div>`;
  const galleryRes = await window.api.fotoyuGetTreeGallery(tree.id, token).catch((e) => ({ ok: false, error: String(e.message || e) }));
  if (!document.getElementById('financeGalleryOverlay')) return;
  if (!galleryRes.ok) {
    overlay.innerHTML = `<div style="color:#fff; text-align:center;">Gagal memuat foto: ${galleryRes.error}<br /><button id="financeGalleryCloseBtn2" class="btn btn-sm" style="margin-top:12px;">Tutup</button></div>`;
    document.getElementById('financeGalleryCloseBtn2')?.addEventListener('click', closeFinanceGalleryOverlay);
    return;
  }
  // PENTING: tree/v1/leaves mengembalikan foto dari SEMUA fotografer
  // yang kontribusi ke FotoTree ini (event kayak lomba lari biasanya
  // digarap bareng beberapa fotografer), BUKAN cuma yang terjual lewat
  // akun aktif. Wajib disaring ke content_id yang beneran ada di
  // riwayat penjualan akun ini (dikumpulkan pas scan) sebelum
  // ditampilkan -- kalau tidak, bisa nampilin karya fotografer lain.
  const ownContentIds = new Set(
    (ev.transactions || []).map((t) => t.contentId).filter(Boolean)
  );
  const ownPhotos = galleryRes.photos.filter((p) => p.contentId && ownContentIds.has(p.contentId));
  if (ownPhotos.length === 0) {
    // Diagnostik: kalau SEMUA foto di tree ini punya contentId kosong
    // (null) padahal ownContentIds ada isinya, itu tandanya field ID di
    // endpoint tree/v1/leaves namanya beda dari yang ditebak -- bukan
    // berarti benar-benar tidak ada yang cocok punya akun ini.
    const leafContentIdCount = galleryRes.photos.filter((p) => p.contentId).length;
    console.log('[Keuangan] Gallery no-match diagnostics:', {
      totalLeafPhotos: galleryRes.photos.length,
      leafPhotosWithContentId: leafContentIdCount,
      ownContentIdsCount: ownContentIds.size,
      sampleLeafKeys: galleryRes.sampleLeafKeys,
      // Bandingkan NILAI asli (bukan cuma nama field) -- kalau field
      // sama-sama terisi tapi tetap 0 match, kemungkinan formatnya beda
      // (angka vs teks, skema ID beda sama sekali, dsb).
      sampleOwnContentIds: Array.from(ownContentIds).slice(0, 5),
      sampleLeafContentIds: galleryRes.photos.slice(0, 5).map((p) => p.contentId),
    });
    const diagHint = leafContentIdCount === 0 && galleryRes.photos.length > 0
      ? ` (kemungkinan besar bug teknis, bukan beneran tidak ada yang cocok — cek Console/DevTools untuk detail field)`
      : '';
    const sampleOwn = Array.from(ownContentIds).slice(0, 3).join(', ');
    const sampleLeaf = galleryRes.photos.slice(0, 3).map((p) => p.contentId).join(', ');
    overlay.innerHTML = `<div style="color:#fff; text-align:center; max-width:480px; font-size:13px;">Tidak ada foto yang bisa dicocokkan sebagai milik akun ini di FotoTree "${eventName}"${diagHint}.<br /><br />Contoh ID dari transaksi (punya akun ini): ${sampleOwn || '(kosong)'}<br />Contoh ID dari foto FotoTree (leaf): ${sampleLeaf || '(kosong)'}<br /><button id="financeGalleryCloseBtn2" class="btn btn-sm" style="margin-top:12px;">Tutup</button></div>`;
    document.getElementById('financeGalleryCloseBtn2')?.addEventListener('click', closeFinanceGalleryOverlay);
    return;
  }
  financeGalleryPhotos = ownPhotos;
  renderFinanceGalleryGrid(eventName);
}

document.getElementById('financeEventsRevealBtn')?.addEventListener('click', function () {
  financeEventsRevealed = !financeEventsRevealed;
  this.textContent = financeEventsRevealed ? '🙈' : '👁';
  this.title = financeEventsRevealed ? 'Sembunyikan jumlah' : 'Tampilkan jumlah';
  renderFinanceEventsTable();
});

document.getElementById('financeEventsFilterInput')?.addEventListener('input', function () {
  financeEventsFilterText = this.value;
  financeEventsPage = 1;
  renderFinanceEventsTable();
});

document.getElementById('financeEventsSortSelect')?.addEventListener('change', function () {
  financeEventsSortBy = this.value;
  financeEventsPage = 1;
  renderFinanceEventsTable();
});

async function loadFinanceEventsScanCached() {
  const username = financeActiveUsername();
  if (!username) return;
  const cached = await window.api.loadFinanceEventsScan(username).catch(() => null);
  if (cached && Array.isArray(cached.events)) {
    financeEventsData = cached.events;
    renderFinanceEventsTable();
    const status = document.getElementById('financeEventsStatus');
    if (status) {
      const when = cached.scannedAt ? new Date(cached.scannedAt).toLocaleString('id-ID') : '';
      status.textContent = `Terakhir diperbarui: ${when} — ${cached.scannedCount || 0} transaksi (${cached.rangeLabel || 'Riwayat Lengkap'})`;
    }
  }
}

function setFinanceEventsScanningUi(scanning) {
  financeEventsScanning = scanning;
  const recentBtn = document.getElementById('financeRecentBtn');
  const fullBtn = document.getElementById('financeFullScanBtn');
  const cancelBtn = document.getElementById('financeEventsCancelBtn');
  if (recentBtn) recentBtn.disabled = scanning;
  if (fullBtn) fullBtn.disabled = scanning;
  if (cancelBtn) cancelBtn.style.display = scanning ? '' : 'none';
}

window.api.onFinanceScanProgress?.((data) => {
  const status = document.getElementById('financeEventsStatus');
  if (!status) return;
  if (data.phase === 'history') {
    status.textContent = `Memindai riwayat transaksi... halaman ${data.pagesScanned} (${data.receivedFound} penjualan ditemukan)`;
  } else if (data.phase === 'details') {
    status.textContent = `Membaca detail transaksi... ${data.checked}/${data.total}`;
  } else if (data.phase === 'events') {
    status.textContent = `Mencocokkan FotoTree/Event... ${data.checked}/${data.total}`;
  }
});

// Gabungkan hasil scan BARU (fresh, dari rentang pendek "Riwayat
// Terkini") ke data yang sudah ada di layar -- transaksi yang invoice
// ID-nya sudah pernah tercatat TIDAK dihitung ulang (dedup), supaya
// klik "Riwayat Terkini" berkali-kali aman, tidak dobel-hitung
// Pendapatan. Grup yang kena tambahan dihitung ulang dari daftar
// transaksinya sendiri (bukan ditambah manual) biar selalu konsisten.
function mergeFreshFinanceEvents(existing, fresh) {
  const seenInvoiceIds = new Set();
  existing.forEach((e) => (e.transactions || []).forEach((t) => { if (t.invoiceId) seenInvoiceIds.add(t.invoiceId); }));

  const byName = new Map(existing.map((e) => [e.name, e]));
  // Grup ungrouped (per-transaksi) dikenali lewat isinya, bukan nama,
  // karena namanya bisa beda kalau invoiceId sama tapi label tanggalnya
  // (harusnya tidak akan tabrakan nama karena sudah termasuk invoiceId).

  fresh.forEach((freshEvent) => {
    const newTxs = (freshEvent.transactions || []).filter((t) => t.invoiceId && !seenInvoiceIds.has(t.invoiceId));
    if (newTxs.length === 0) return; // semua transaksi di grup ini sudah pernah tercatat

    newTxs.forEach((t) => seenInvoiceIds.add(t.invoiceId));

    if (freshEvent.isUngrouped) {
      // Transaksi ungrouped selalu jadi entri baru sendiri (1 entri = 1 transaksi)
      existing.push({ ...freshEvent, transactions: newTxs });
      return;
    }

    let target = byName.get(freshEvent.name);
    if (!target) {
      target = { name: freshEvent.name, pendapatan: 0, fotoSatuan: 0, videoSatuan: 0, paket: 0, laba: 0, beban: 0, transactions: [], isUngrouped: false };
      byName.set(freshEvent.name, target);
      existing.push(target);
    }
    target.transactions.push(...newTxs);
    // Hitung ulang dari transactions supaya selalu konsisten (bukan +=
    // manual yang rawan salah kalau fungsi ini kepanggil lebih dari sekali).
    target.pendapatan = 0; target.fotoSatuan = 0; target.videoSatuan = 0; target.paket = 0; target.laba = 0; target.beban = 0;
    target.transactions.forEach((t) => {
      target.pendapatan += t.amount || 0;
      target.laba += t.laba || 0;
      target.beban += t.beban || 0;
      if (t.kind === 'foto') target.fotoSatuan += 1;
      if (t.kind === 'video') target.videoSatuan += 1;
      if (t.kind === 'paket') target.paket += 1;
    });
  });

  const grouped = existing.filter((e) => !e.isUngrouped).sort((a, b) => b.pendapatan - a.pendapatan);
  const ungrouped = existing.filter((e) => e.isUngrouped).sort((a, b) => {
    const ad = (a.transactions[0] && a.transactions[0].date) || '';
    const bd = (b.transactions[0] && b.transactions[0].date) || '';
    return bd.localeCompare(ad);
  });
  return [...grouped, ...ungrouped];
}

// "Riwayat Lengkap" — scan SEMUA riwayat dari awal (sinceDate=null),
// dikelompokkan per FotoTree. MENIMPA data yang ada (ini scan otoritatif
// lengkap), lalu disimpan permanen.
document.getElementById('financeFullScanBtn')?.addEventListener('click', async () => {
  const token = financeActiveToken();
  const username = financeActiveUsername();
  const status = document.getElementById('financeEventsStatus');
  if (!token) {
    if (status) status.textContent = 'Login FotoYu dulu untuk scan Keuangan.';
    return;
  }
  setFinanceEventsScanningUi(true);
  if (status) status.textContent = 'Memulai Riwayat Lengkap (bisa lama)...';
  const res = await window.api.fotoyuScanFinanceEvents(token, null).catch((e) => ({ ok: false, error: String(e.message || e) }));
  setFinanceEventsScanningUi(false);
  if (!res.ok) {
    if (status) status.textContent = `Gagal scan: ${res.error}`;
    return;
  }
  if (res.cancelled) {
    if (status) status.textContent = 'Scan dibatalkan.';
    return;
  }
  // Kalau akun aktif sudah beda dari saat scan ini dimulai (user ganti
  // akun sambil nunggu), hasil ini BUKAN buat akun yang lagi ditampilkan
  // sekarang -- disimpan ke cache akun aslinya saja, tampilan TIDAK ditimpa.
  if (username && financeActiveUsername() !== username) {
    window.api.saveFinanceEventsScan(username, res.events, res.scannedCount, 'Riwayat Lengkap').catch(() => {});
    return;
  }
  financeEventsData = res.events;
  financeEventsPage = 1;
  renderFinanceEventsTable();
  if (status) {
    status.textContent = `Riwayat Lengkap selesai — ${res.scannedCount} transaksi diperiksa.`;
  }
  if (username) {
    window.api.saveFinanceEventsScan(username, res.events, res.scannedCount, 'Riwayat Lengkap').catch(() => {});
  }
});

// "Riwayat Terkini" — scan cepat 14 hari terakhir, DIGABUNG ke data yang
// sudah ada (dedup by invoiceId), bukan menimpa. Aman diklik berkali-kali.
const FINANCE_RECENT_DAYS = 14;
document.getElementById('financeRecentBtn')?.addEventListener('click', async () => {
  const token = financeActiveToken();
  const username = financeActiveUsername();
  const status = document.getElementById('financeEventsStatus');
  if (!token) {
    if (status) status.textContent = 'Login FotoYu dulu untuk scan Keuangan.';
    return;
  }
  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - FINANCE_RECENT_DAYS);
  setFinanceEventsScanningUi(true);
  if (status) status.textContent = `Memulai Riwayat Terkini (${FINANCE_RECENT_DAYS} hari terakhir)...`;
  const res = await window.api.fotoyuScanFinanceEvents(token, sinceDate.toISOString()).catch((e) => ({ ok: false, error: String(e.message || e) }));
  setFinanceEventsScanningUi(false);
  if (!res.ok) {
    if (status) status.textContent = `Gagal scan: ${res.error}`;
    return;
  }
  if (res.cancelled) {
    if (status) status.textContent = 'Scan dibatalkan.';
    return;
  }
  if (username && financeActiveUsername() !== username) {
    // Akun sudah beda -- gabungkan ke cache akun ASLINYA (bukan yang
    // lagi tampil sekarang), baca dulu cache-nya baru gabung & simpan.
    const cached = await window.api.loadFinanceEventsScan(username).catch(() => null);
    const merged = mergeFreshFinanceEvents((cached && cached.events) || [], res.events);
    window.api.saveFinanceEventsScan(username, merged, merged.reduce((n, e) => n + (e.transactions || []).length, 0), 'Riwayat Lengkap').catch(() => {});
    return;
  }
  financeEventsData = mergeFreshFinanceEvents(financeEventsData, res.events);
  renderFinanceEventsTable();
  if (status) status.textContent = `Riwayat Terkini selesai — ${res.scannedCount} transaksi diperiksa (${FINANCE_RECENT_DAYS} hari terakhir).`;
  if (username) {
    window.api.saveFinanceEventsScan(username, financeEventsData, financeEventsData.reduce((n, e) => n + (e.transactions || []).length, 0), 'Riwayat Lengkap').catch(() => {});
  }
});

document.getElementById('financeEventsCancelBtn')?.addEventListener('click', () => {
  window.api.fotoyuScanFinanceEventsCancel().catch(() => {});
  const status = document.getElementById('financeEventsStatus');
  if (status) status.textContent = 'Membatalkan...';
});

// =====================================================================
// FOTO TERJUAL — "Kirim Hires" (auto-resend sold photos, added 2026-08-16)
// =====================================================================
let resendItems = [];
// contentId -> local file path the user explicitly picked for that photo.
// Always preferred over any fallback - nothing here ever gets guessed.
let resendManualFiles = {};
// contentId set - photos checked for the "pick one folder, match many"
// bulk flow. Non-empty selection flips the bulk button into folder-pick
// mode (see updateBulkButtonMode below).
let resendSelected = new Set();
// Checkboxes stay hidden until the user clicks "Kirim Ulang Sekaligus"
// once to enter selection mode — added 2026-08-16 per user request, so
// the grid doesn't show selection UI nobody asked for by default.
let resendSelectMode = false;

function formatResendDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return '';
  }
}

function renderResendList() {
  const list = document.getElementById('resendList');
  const countEl = document.getElementById('resendCount');
  const badge = document.getElementById('resendNavBadge');
  const allBtn = document.getElementById('resendAllBtn');
  if (!list) return;

  if (countEl) countEl.textContent = resendItems.length;
  if (badge) {
    if (resendItems.length > 0) {
      badge.textContent = resendItems.length > 9 ? '9+' : resendItems.length;
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  }
  if (allBtn) allBtn.style.display = resendItems.length > 0 ? 'block' : 'none';

  if (resendItems.length === 0) {
    list.innerHTML = '<div class="hint-text" style="padding:16px 0; grid-column:1/-1;">Tidak ada foto yang perlu dikirim ulang saat ini. 🎉</div>';
    updateBulkButtonMode();
    return;
  }

  // Card layout meniru tampilan grid FotoYu sendiri: thumbnail persegi
  // dengan pita merah "Kirim Ulang Hi-res" di atasnya (klik pita = kirim
  // langsung), checkbox bulat di pojok kiri atas (centang untuk masuk mode
  // "kirim sekaligus dari satu folder"), nama file + tanggal + tombol
  // "Pilih File" per foto di bawah.
  list.innerHTML = resendItems.map((item) => {
    const pickedPath = resendManualFiles[item.content_id];
    const pickedName = pickedPath ? pickedPath.split(/[\\/]/).pop() : null;
    const checked = resendSelected.has(item.content_id) ? 'checked' : '';
    const checkboxHtml = resendSelectMode
      ? `<input type="checkbox" class="resend-card-select" data-content-id="${item.content_id}" ${checked} style="position:absolute; top:8px; left:8px; width:20px; height:20px; cursor:pointer; z-index:2;" />`
      : '';
    return `
    <div class="resend-card" data-content-id="${item.content_id}" style="border-radius:10px; overflow:hidden; background:var(--card-bg, #1a1a22); border:1px solid var(--border, #2a2a35);">
      <div class="resend-card-thumb" style="position:relative; aspect-ratio:1/1;">
        <img src="${item.url}" style="width:100%; height:100%; object-fit:cover; display:block;" />
        ${checkboxHtml}
        <div class="resend-card-banner" style="position:absolute; top:0; left:0; right:0; background:#a4145a; color:#fff; font-size:12px; font-weight:600; padding:6px 8px; display:flex; align-items:center; gap:4px; ${resendSelectMode ? 'padding-left:34px;' : ''}">
          <span>⚠</span><span class="resend-card-banner-text">Kirim Ulang Hi-res</span>
        </div>
      </div>
      <div style="padding:8px 10px; display:flex; flex-direction:column; gap:6px;">
        <div style="font-weight:600; font-size:13px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${item.title}</div>
        <div class="hint-text" style="font-size:12px;">${formatResendDate(item.original_at)}</div>
        <button class="btn btn-outline btn-sm resend-pick-file-btn" data-content-id="${item.content_id}" style="width:100%; font-size:12px; padding:4px 6px;">
          ${pickedName ? `✓ ${pickedName}` : '📁 Pilih File'}
        </button>
        <button class="btn btn-primary btn-sm resend-send-now-btn" data-content-id="${item.content_id}" style="width:100%; font-size:12px; padding:4px 6px;">
          🚀 Kirim Sekarang
        </button>
      </div>
    </div>
  `;
  }).join('');

  // Klik foto sendiri TIDAK lagi memicu kirim — hanya visual. Mengirim
  // sekarang selalu lewat tombol eksplisit "Kirim Sekarang" (atau lewat
  // tombol "Upload" di dalam modal preview setelah "Pilih File").
  list.querySelectorAll('.resend-send-now-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      resendOnePhoto(btn.dataset.contentId);
    });
  });
  list.querySelectorAll('.resend-pick-file-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      pickResendFile(btn.dataset.contentId);
    });
  });
  list.querySelectorAll('.resend-card-select').forEach((cb) => {
    cb.addEventListener('click', (e) => e.stopPropagation()); // jangan sampai trigger kirim satuan
    cb.addEventListener('change', () => {
      const id = cb.dataset.contentId;
      if (cb.checked) resendSelected.add(id); else resendSelected.delete(id);
      updateBulkButtonMode();
    });
  });

  updateBulkButtonMode();
}

async function pickResendFile(contentId) {
  const picked = await window.api.pickFiles('photo');
  if (!picked || picked.length === 0) return;
  const item = resendItems.find((it) => it.content_id === contentId);
  const filePath = picked[0].path;

  if (item && item.url) {
    const check = await window.api.fotoyuCheckPhotoMatch(item.url, filePath);
    // Only block on a CONFIRMED mismatch (check.ok && !check.match). A
    // failed check (network hiccup downloading the reference thumbnail)
    // should never block a legitimate file - just skip verification.
    if (check.ok && !check.match) {
      showStyledAlert(
        'Foto tidak cocok',
        `"${picked[0].name}" bukan foto yang sama dengan "${item.title}" (isinya beda). Pilih file yang benar.`
      );
      return;
    }
  }

  resendManualFiles[contentId] = filePath;
  renderResendList();

  // Preview sebelum kirim, biar bisa dicek dulu hasilnya cocok — bukan
  // hasil upscale final (itu baru muncul setelah beneran dikirim), cuma
  // thumbnail cepat dari file yang baru dipilih.
  if (item) {
    const thumb = await window.api.getThumbnailFull(filePath);
    if (thumb.ok) {
      // Kasih tahu kalau nama file beda dari nama aslinya di FotoYu, tapi
      // isinya tetap lolos verifikasi sebagai foto yang sama — bukan
      // masalah, cuma info netral biar user tahu file mana yang kepakai.
      const filenameDiffers = picked[0].name.toLowerCase() !== item.title.toLowerCase();
      const note = filenameDiffers
        ? `ℹ Nama file beda ("${picked[0].name}" vs "${item.title}"), tapi isi fotonya sama — tetap diterima.`
        : null;
      showComparisonModal(
        [{ title: item.title, lowResUrl: item.url, hiResSrc: thumb.dataUrl, note }],
        { onUpload: () => resendOnePhoto(contentId) }
      );
    }
  }
}

// Updates one card's red banner text/color while a single resend is in
// progress or just finished — kept as a small helper so both the
// single-photo and bulk flows can share it.
function setResendRowStatus(contentId, text) {
  const card = document.querySelector(`.resend-card[data-content-id="${contentId}"]`);
  const banner = card?.querySelector('.resend-card-banner');
  const bannerText = card?.querySelector('.resend-card-banner-text');
  if (!banner || !bannerText) return;
  if (text === 'Mengirim…') {
    bannerText.textContent = 'Mengirim…';
    banner.style.background = '#8a8a94';
  } else if (text && text.startsWith('✓')) {
    bannerText.textContent = text.replace('✓ ', '');
    banner.style.background = '#1a9e5c';
  } else if (text && text.startsWith('✗')) {
    bannerText.textContent = 'Gagal, coba lagi';
    banner.style.background = '#a4145a';
  } else {
    // Reset/cancel — kembali ke tampilan default, bukan dibiarkan
    // nyangkut di status terakhir (mis. "Mengirim…" kalau user batal).
    bannerText.textContent = 'Kirim Ulang Hi-res';
    banner.style.background = '#a4145a';
  }
}

// Builds the success banner text based on which upscale path was used, so
// the user can tell at a glance whether a given send used the (paid) AI
// upscale, the free Lanczos fallback, or neither (a manually-picked file
// at high enough native resolution needed no upscale at all).
function resendStatusLabel(res) {
  if (!res.ok) return `✗ Gagal: ${res.error}`;
  if (res.usedAi) return '✓ Terkirim (Pertajam Otomatis)';
  if (res.usedFallback) return '✓ Terkirim (fallback FotoYu)';
  return '✓ Terkirim';
}

async function loadResendList() {
  const token = document.getElementById('apiToken')?.value || '';
  if (!token) return;
  const list = document.getElementById('resendList');
  if (list) list.innerHTML = '<div class="hint-text" style="padding:16px 0;">Memuat…</div>';

  // BUG lama: cuma fetch halaman 1 (maks 20 foto), jadi kalau backlog
  // "Kirim Ulang" lebih dari 20 foto, sisanya tidak pernah kelihatan --
  // ketahuan waktu dibandingkan langsung dengan angka di web FotoYu.
  // Sekarang loop semua halaman sampai habis.
  const RESEND_LIST_SAFETY_MAX_PAGES = 200; // 200 x 20 = 4000 foto, jaring pengaman
  const items = [];
  for (let page = 1; page <= RESEND_LIST_SAFETY_MAX_PAGES; page++) {
    const res = await window.api.fotoyuCreationsList('', page, token, 'resend');
    if (!res.ok) {
      if (page === 1) {
        if (list) list.innerHTML = `<div class="hint-text" style="padding:16px 0;">Gagal memuat: ${res.error}</div>`;
        return;
      }
      break; // sudah dapat sebagian, halaman berikutnya error -- pakai yang sudah didapat
    }
    if (res.items.length === 0) break;
    items.push(...res.items);
    if (res.items.length < 20) break; // halaman terakhir
  }

  resendItems = items;
  renderResendList();
}

// Single-photo send. If the user hasn't picked a file for this photo yet,
// this NEVER silently falls back to FotoYu's low-res copy — it asks first,
// via a plain confirm() dialog (kept deliberately simple: this only fires
// on an explicit user click, so a native dialog is fine here).
// Custom warning modal (added 2026-08-16, replaces native confirm() which
// can't be colored) — vivid amber banner so this doesn't blend in with a
// plain OS dialog, short text since the long version was hard to skim.
function showFallbackWarningModal(title) {
  return new Promise((resolve) => {
    const existing = document.getElementById('resendFallbackWarnOverlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'resendFallbackWarnOverlay';
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:1001; display:flex; align-items:center; justify-content:center; padding:24px;';
    overlay.innerHTML = `
      <div style="background:var(--card-bg, #1a1a22); border-radius:12px; max-width:420px; width:100%; overflow:hidden;">
        <div style="background:#e6a700; color:#1a1a22; padding:14px 18px; font-weight:700; font-size:15px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <span>⚠ File "${title}" tidak ketemu</span>
          <button id="fallbackCloseXBtn" style="background:none; border:none; font-size:18px; font-weight:700; cursor:pointer; color:#1a1a22; line-height:1;">×</button>
        </div>
        <div style="padding:16px 18px; font-size:14px; line-height:1.5;">
          Cek dulu: ada di SSD/HD eksternal yang belum dicolok?
        </div>
        <div style="display:flex; gap:10px; padding:0 18px 18px;">
          <button id="fallbackPickBtn" class="btn btn-primary btn-sm" style="flex:1;">Pilih File</button>
          <button id="fallbackProceedBtn" class="btn btn-outline btn-sm" style="flex:1; border-color:#a4145a; color:#a4145a;">Kirim dengan Pertajam Otomatis</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const finish = (result) => { overlay.remove(); resolve(result); };
    document.getElementById('fallbackCloseXBtn')?.addEventListener('click', () => finish('cancel'));
    document.getElementById('fallbackPickBtn')?.addEventListener('click', () => finish('pick'));
    document.getElementById('fallbackProceedBtn')?.addEventListener('click', () => finish('proceed'));
  });
}

async function resendOnePhoto(contentId) {
  const token = document.getElementById('apiToken')?.value || '';
  const item = resendItems.find((it) => it.content_id === contentId);
  if (!token || !item) return;

  const localFilePath = resendManualFiles[contentId];
  setResendRowStatus(contentId, 'Mengirim…');
  let res = await window.api.fotoyuResendPhoto(token, item, { localFilePath, allowLowResFallback: false });

  if (res.needsSource) {
    const choice = await showFallbackWarningModal(item.title);
    if (choice === 'cancel') {
      setResendRowStatus(contentId, '');
      return;
    }
    if (choice === 'pick') {
      setResendRowStatus(contentId, '');
      pickResendFile(contentId);
      return;
    }
    setResendRowStatus(contentId, 'Mengirim…');
    res = await window.api.fotoyuResendPhoto(token, item, { allowLowResFallback: true });
  }

  if (res.ok) {
    setResendRowStatus(contentId, resendStatusLabel(res));
    if (res.preview) showComparisonModal([{ title: item.title, lowResUrl: item.url, hiResBase64: res.preview }]);
    resendItems = resendItems.filter((it) => it.content_id !== contentId);
    delete resendManualFiles[contentId];
    setTimeout(renderResendList, 1200); // biar sempat lihat status ✓ dulu sebelum kartu hilang
  } else {
    setResendRowStatus(contentId, `✗ Gagal: ${res.error}`);
  }
}

// Before/after comparison modal (added 2026-08-16, user request) — built
// dynamically instead of static markup in index.html, since it only needs
// to exist while shown. `pairs`: [{ title, lowResUrl, hiResBase64 }, …] -
// one row per successfully-resent photo, low-res FotoYu thumbnail on the
// left, the ACTUAL file that just got sent (small preview) on the right.
function showComparisonModal(pairs, opts = {}) {
  const existing = document.getElementById('resendComparisonOverlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'resendComparisonOverlay';
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:1000; display:flex; align-items:center; justify-content:center; padding:24px;';

  // Kotak gambar kiri & kanan dipaksa SAMA UKURAN (box tetap, object-fit:
  // contain) supaya keduanya tampil di ukuran yang sama persis, terlepas
  // dari rasio aspek aslinya masing-masing — sebelumnya kotak kanan
  // (thumbnail persegi) kelihatan lebih kecil dari kiri (foto penuh).
  const boxStyle = 'width:100%; height:320px; display:flex; align-items:center; justify-content:center; background:#000; border-radius:8px; overflow:hidden;';
  const imgStyle = 'max-width:100%; max-height:100%; object-fit:contain;';

  const rows = pairs.map((p) => {
    const hiSrc = p.hiResSrc || (p.hiResBase64 ? `data:image/jpeg;base64,${p.hiResBase64}` : null);
    const hiLabel = p.hiResSrc !== undefined ? 'File yang dipilih (preview cepat)' : 'Hi-res (yang dikirim)';
    const hiContent = hiSrc ? `<img src="${hiSrc}" style="${imgStyle}" />` : '<span class="hint-text" style="font-size:12px;">Preview tidak tersedia</span>';
    return `
    <div style="display:flex; align-items:center; gap:16px; padding:12px 0; border-bottom:1px solid var(--border, #2a2a35);">
      <div style="flex:1; text-align:center;">
        <div class="hint-text" style="margin-bottom:6px;">Low-res (sebelum)</div>
        <div style="${boxStyle}"><img src="${p.lowResUrl}" style="${imgStyle}" /></div>
      </div>
      <div style="font-size:24px;">→</div>
      <div style="flex:1; text-align:center;">
        <div class="hint-text" style="margin-bottom:6px;">${hiLabel}</div>
        <div style="${boxStyle}">${hiContent}</div>
      </div>
    </div>
    <div style="text-align:center; font-size:12px; margin-bottom:8px;" class="hint-text">${p.title}</div>
    ${p.note ? `<div style="text-align:center; font-size:12px; margin-bottom:8px; color:#4fc3f7;">${p.note}</div>` : ''}
  `;
  }).join('');

  const uploadBtnHtml = opts.onUpload
    ? `<button id="resendComparisonUploadBtn" class="btn btn-primary btn-sm">📤 Upload</button>`
    : '';

  const summaryHtml = opts.summaryText
    ? `<div class="hint-text" style="margin-bottom:12px; font-size:13px;">${opts.summaryText}</div>`
    : '';

  overlay.innerHTML = `
    <div style="background:var(--card-bg, #1a1a22); border-radius:12px; padding:20px; max-width:800px; width:100%; max-height:85vh; overflow-y:auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px; gap:10px;">
        <div style="font-weight:700; font-size:16px;">Perbandingan sebelum &amp; sesudah</div>
        <div style="display:flex; gap:8px;">
          ${uploadBtnHtml}
          <button id="resendComparisonCloseBtn" class="btn btn-outline btn-sm">Tutup</button>
        </div>
      </div>
      ${summaryHtml}
      ${rows}
      <div id="resendComparisonUploadStatus" class="hint-text" style="text-align:center; margin-top:8px;"></div>
    </div>
  `;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  document.getElementById('resendComparisonCloseBtn')?.addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  // Klik "Upload" langsung jalankan pengiriman sebenarnya dari dalam
  // modal ini — popup otomatis tertutup begitu proses kirim selesai
  // (baik sukses maupun gagal, supaya user tidak nyangkut).
  document.getElementById('resendComparisonUploadBtn')?.addEventListener('click', async (e) => {
    const btn = e.target;
    const statusEl = document.getElementById('resendComparisonUploadStatus');
    btn.disabled = true;
    if (statusEl) statusEl.textContent = 'Mengirim…';
    await opts.onUpload();
    close();
  });
}

document.getElementById('resendRefreshBtn')?.addEventListener('click', loadResendList);

// Bulk button has 3 states now (added 2026-08-16, checkboxes hidden by
// default per user request):
//   'enter'  - not in selection mode yet. Click reveals checkboxes on
//              every card (selection mode on) without sending anything.
//   'cancel' - selection mode on, nothing checked yet. Click exits
//              selection mode (hides checkboxes again).
//   'folder' - selection mode on, ≥1 checked. Click opens the folder
//              picker and runs the match+verify+send flow.
function updateBulkButtonMode() {
  const btn = document.getElementById('resendAllBtn');
  const selectAllBtn = document.getElementById('resendSelectAllBtn');
  if (selectAllBtn) {
    selectAllBtn.style.display = resendSelectMode ? 'inline-block' : 'none';
    const allSelected = resendItems.length > 0 && resendItems.every((it) => resendSelected.has(it.content_id));
    selectAllBtn.textContent = allSelected ? '⬜ Batal Pilih Semua' : '☑️ Pilih Semua';
  }
  if (!btn) return;
  if (!resendSelectMode) {
    btn.textContent = '📤 Kirim Ulang Sekaligus';
    btn.dataset.mode = 'enter';
  } else if (resendSelected.size > 0) {
    btn.textContent = `📁 Pilih Folder (${resendSelected.size} dipilih)`;
    btn.dataset.mode = 'folder';
  } else {
    btn.textContent = '❌ Batal Pilih';
    btn.dataset.mode = 'cancel';
  }
}

document.getElementById('resendSelectAllBtn')?.addEventListener('click', () => {
  const allSelected = resendItems.length > 0 && resendItems.every((it) => resendSelected.has(it.content_id));
  if (allSelected) {
    resendSelected.clear();
  } else {
    resendItems.forEach((it) => resendSelected.add(it.content_id));
  }
  renderResendList();
});

async function runBulkSend(itemsToSend, fileMap, allowLowResFallback) {
  const token = document.getElementById('apiToken')?.value || '';
  const btn = document.getElementById('resendAllBtn');
  const statusEl = document.getElementById('resendBulkStatus');
  if (btn) btn.disabled = true;
  if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = `Mengirim 0/${itemsToSend.length}…`; }

  const res = await window.api.fotoyuResendPhotosBulk(token, itemsToSend, { fileMap, allowLowResFallback });

  if (btn) btn.disabled = false;
  if (statusEl) {
    const okCount = (res.results || []).filter((r) => r.ok).length;
    statusEl.textContent = `Selesai: ${okCount}/${res.results.length} berhasil dikirim.`;
    setTimeout(() => { statusEl.style.display = 'none'; }, 5000);
  }

  const pairs = (res.results || [])
    .filter((r) => r.ok && r.preview)
    .map((r) => {
      const item = itemsToSend.find((it) => it.content_id === r.content_id);
      return item ? { title: item.title, lowResUrl: item.url, hiResBase64: r.preview } : null;
    })
    .filter(Boolean);
  if (pairs.length > 0) showComparisonModal(pairs);

  resendSelected.clear();
  resendSelectMode = false;
  loadResendList();
}

// Mode "folder": pick ONE folder, Picdrop finds each checked photo's file
// inside it by name, verifies content (never trusts filename alone - same
// dHash check as the single-file picker), then sends the verified matches
// automatically. Items that don't match or aren't found are skipped and
// reported, never force-sent.
async function bulkPickFolderAndSend() {
  const folder = await window.api.pickFolder();
  if (!folder) return;

  const checkedItems = resendItems.filter((it) => resendSelected.has(it.content_id));
  const statusEl = document.getElementById('resendBulkStatus');
  if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = `Mencocokkan ${checkedItems.length} foto dengan isi folder…`; }

  const matchRes = await window.api.fotoyuMatchFilesInFolder(folder, checkedItems.map((it) => ({ content_id: it.content_id, title: it.title, url: it.url })));
  if (!matchRes.ok) {
    if (statusEl) statusEl.style.display = 'none';
    alert(`Gagal mencocokkan file: ${matchRes.error}`);
    return;
  }

  const fileMap = {};
  const matched = [];
  const notFound = [];
  const mismatched = [];
  const renamedMatches = []; // { content_id, title, matchedFilename }
  matchRes.results.forEach((r) => {
    if (r.status === 'matched' || r.status === 'matched_unverified') {
      fileMap[r.content_id] = r.filePath;
      matched.push(r.content_id);
    } else if (r.status === 'renamed_match') {
      fileMap[r.content_id] = r.filePath;
      matched.push(r.content_id);
      const item = checkedItems.find((it) => it.content_id === r.content_id);
      renamedMatches.push({ content_id: r.content_id, title: item?.title, matchedFilename: r.matchedFilename });
    } else if (r.status === 'not_found') {
      notFound.push(r.content_id);
    } else if (r.status === 'mismatch') {
      mismatched.push(r.content_id);
    }
  });

  if (matched.length === 0) {
    if (statusEl) statusEl.style.display = 'none';
    showStyledAlert(
      'Tidak ada foto yang cocok',
      `Tidak ketemu: ${notFound.length}. Beda isi: ${mismatched.length}.\nCek SSD/HD eksternal yang belum dicolok, lalu coba lagi.`
    );
    return;
  }

  // Bangun pasangan low-res/hi-res untuk SEMUA foto yang cocok, sama
  // seperti preview di alur satuan — biar bisa dicek dulu sebelum
  // beneran kirim, bukan cuma teks ringkasan.
  if (statusEl) statusEl.textContent = `Menyiapkan preview ${matched.length} foto…`;
  const itemsToSend = checkedItems.filter((it) => fileMap[it.content_id]);
  const pairs = [];
  for (const item of itemsToSend) {
    const renamed = renamedMatches.find((r) => r.content_id === item.content_id);
    const thumb = await window.api.getThumbnailFull(fileMap[item.content_id]);
    pairs.push({
      title: item.title,
      lowResUrl: item.url,
      hiResSrc: thumb.ok ? thumb.dataUrl : null,
      note: renamed ? `ℹ Nama file beda ("${renamed.matchedFilename}"), tapi isi fotonya sama — tetap diterima.` : null,
    });
  }
  if (statusEl) statusEl.style.display = 'none';

  const skipped = [];
  if (notFound.length > 0) skipped.push(`${notFound.length} tidak ketemu`);
  if (mismatched.length > 0) skipped.push(`${mismatched.length} beda isi (ditolak)`);

  showComparisonModal(pairs, {
    summaryText: skipped.length > 0 ? `${matched.length} foto siap dikirim. Dilewati: ${skipped.join(', ')}.` : null,
    onUpload: () => runBulkSend(itemsToSend, fileMap, false),
  });
}

// Short, amber-themed alert/confirm pair (same visual language as
// showFallbackWarningModal) used for the bulk folder-match summary.
function showStyledAlert(title, message) {
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:1001; display:flex; align-items:center; justify-content:center; padding:24px;';
  overlay.innerHTML = `
    <div style="background:var(--card-bg, #1a1a22); border-radius:12px; max-width:420px; width:100%; overflow:hidden;">
      <div style="background:#e6a700; color:#1a1a22; padding:14px 18px; font-weight:700; font-size:15px;">⚠ ${title}</div>
      <div style="padding:16px 18px; font-size:14px; line-height:1.5; white-space:pre-line;">${message}</div>
      <div style="padding:0 18px 18px;"><button id="styledAlertOkBtn" class="btn btn-primary btn-sm" style="width:100%;">Oke</button></div>
    </div>
  `;
  document.body.appendChild(overlay);
  document.getElementById('styledAlertOkBtn')?.addEventListener('click', () => overlay.remove());
}

function showStyledConfirm(title, message) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:1001; display:flex; align-items:center; justify-content:center; padding:24px;';
    overlay.innerHTML = `
      <div style="background:var(--card-bg, #1a1a22); border-radius:12px; max-width:420px; width:100%; overflow:hidden;">
        <div style="background:#e6a700; color:#1a1a22; padding:14px 18px; font-weight:700; font-size:15px;">⚠ ${title}</div>
        <div style="padding:16px 18px; font-size:14px; line-height:1.5; white-space:pre-line;">${message}</div>
        <div style="display:flex; gap:10px; padding:0 18px 18px;">
          <button id="styledConfirmYesBtn" class="btn btn-primary btn-sm" style="flex:1;">Lanjut</button>
          <button id="styledConfirmNoBtn" class="btn btn-outline btn-sm" style="flex:1;">Batal</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const finish = (result) => { overlay.remove(); resolve(result); };
    document.getElementById('styledConfirmYesBtn')?.addEventListener('click', () => finish(true));
    document.getElementById('styledConfirmNoBtn')?.addEventListener('click', () => finish(false));
  });
}

document.getElementById('resendAllBtn')?.addEventListener('click', () => {
  const btn = document.getElementById('resendAllBtn');
  const mode = btn?.dataset.mode;
  if (mode === 'folder') {
    bulkPickFolderAndSend();
  } else if (mode === 'cancel') {
    resendSelectMode = false;
    resendSelected.clear();
    renderResendList();
  } else {
    // 'enter' - first click just reveals the checkboxes, doesn't send
    // anything yet.
    resendSelectMode = true;
    renderResendList();
  }
});

window.api.onResendBulkProgress?.((data) => {
  const statusEl = document.getElementById('resendBulkStatus');
  if (statusEl) statusEl.textContent = `Mengirim ${data.done}/${data.total}…`;
  setResendRowStatus(data.contentId, resendStatusLabel(data));
});

loadResendList();

// =====================================================================
// AI UPSCALE STATUS (local Real-ESRGAN, added 2026-08-16)
// =====================================================================
async function updateRealesrganStatusLabel() {
  const label = document.getElementById('realesrganStatusLabel');
  if (!label) return;
  const res = await window.api.checkRealesrganAvailable();
  if (res.ok && res.available) {
    label.textContent = '✓ Aktif';
    label.style.color = '#1a9e5c';
  } else {
    label.textContent = '✗ Belum terpasang';
    label.style.color = '#a4145a';
  }
}

updateRealesrganStatusLabel();

// On/off toggle for "Pertajam Otomatis" (independent of whether the
// binary is actually installed — this just controls whether
// resendSoldPhoto() even tries it). Lives in Settings only (2026-08-17 —
// an earlier version also duplicated this inline on the "Kirim Ulang"
// page, removed per user request: this is a rarely-touched preference,
// not something that needs to sit on the main working page).
async function loadAiUpscaleToggle() {
  const toggle = document.getElementById('aiUpscaleEnabledToggle');
  if (!toggle) return;
  const res = await window.api.loadAiUpscaleEnabled();
  toggle.checked = res.ok ? res.enabled : false;
}

document.getElementById('aiUpscaleEnabledToggle')?.addEventListener('change', (e) => {
  window.api.saveAiUpscaleEnabled(e.target.checked);
});

loadAiUpscaleToggle();

// =====================================================================
// AUTO-KIRIM ULANG HI-RES (added 2026-08-27, OFF by default)
// =====================================================================
let autoResendSettings = { enabled: false, folderPath: null };

function renderAutoResendFolderLabel() {
  const label = document.getElementById('autoResendFolderLabel');
  if (!label) return;
  label.textContent = autoResendSettings.folderPath || 'Belum dipilih';
}

async function loadAutoResendSettingsUI() {
  const toggle = document.getElementById('autoResendEnabledToggle');
  const res = await window.api.loadAutoResendSettings();
  if (res.ok) autoResendSettings = { enabled: res.enabled, folderPath: res.folderPath };
  if (toggle) toggle.checked = autoResendSettings.enabled;
  renderAutoResendFolderLabel();
}

document.getElementById('autoResendEnabledToggle')?.addEventListener('change', async (e) => {
  try {
  autoResendSettings.enabled = e.target.checked;
  window.api.logResendDebug?.('[autoResendToggle] berubah', { enabled: autoResendSettings.enabled, folderPath: autoResendSettings.folderPath });
  if (autoResendSettings.enabled && !autoResendSettings.folderPath) {
    showStyledAlert('Pilih folder dulu', 'Aktifkan setelah memilih folder arsip di bawah — kalau tidak, sistem tidak tahu harus cari file di mana.');
  }
  window.api.saveAutoResendSettings(autoResendSettings);
  window.api.logResendDebug?.('[autoResendToggle] tepat sebelum cek kondisi sweep', { enabled: autoResendSettings.enabled, folderPath: autoResendSettings.folderPath, kondisiTerpenuhi: !!(autoResendSettings.enabled && autoResendSettings.folderPath) });
  if (autoResendSettings.enabled && autoResendSettings.folderPath) {
    window.api.logResendDebug?.('[autoResendToggle] AKAN memanggil sweepResendBacklog SEKARANG', { tipeFungsi: typeof sweepResendBacklog });
    await sweepResendBacklog(); // baru dinyalakan -> langsung sapu backlog "Kirim Ulang" yang sudah ada
    window.api.logResendDebug?.('[autoResendToggle] sweepResendBacklog sudah SELESAI dipanggil', {});
  } else {
    window.api.logResendDebug?.('[autoResendToggle] sweepResendBacklog TIDAK dipanggil', { enabled: autoResendSettings.enabled, folderPath: autoResendSettings.folderPath });
  }
  } catch (err) {
    window.api.logResendDebug?.('[autoResendToggle] EXCEPTION di listener', { message: String(err.message || err), stack: String(err.stack || '') });
    showStyledAlert('Toggle error', `Ada error: ${String(err.message || err)}`);
  }
});

document.getElementById('autoResendFolderBtn')?.addEventListener('click', async () => {
  const folder = await window.api.pickFolder();
  if (!folder) return;
  autoResendSettings.folderPath = folder;
  renderAutoResendFolderLabel();
  window.api.saveAutoResendSettings(autoResendSettings);
});

loadAutoResendSettingsUI().then(async () => {
  // Fitur sudah aktif dari sesi sebelumnya (bukan baru dinyalakan barusan) ->
  // begitu app dibuka lagi, sapu juga backlog "Kirim Ulang" yang mungkin
  // sempat menumpuk waktu app tertutup, jangan cuma nunggu foto laku baru.
  if (autoResendSettings.enabled && autoResendSettings.folderPath) {
    await sweepResendBacklog();
  }
});

// Dipanggil dari checkNewSales() untuk tiap gelombang foto yang baru laku.
// Mengembalikan array item yang TIDAK berhasil dikirim otomatis (baik
// karena fiturnya mati, file tidak ketemu, atau isinya tidak cocok) --
// item-item itu yang lanjut masuk ke notifItems seperti biasa, supaya
// tetap bisa ditangani manual di halaman "Kirim Ulang".
async function autoResendFreshSales(token, freshDisplayItems, rawSaleItems) {
  if (!autoResendSettings.enabled || !autoResendSettings.folderPath) return freshDisplayItems;

  const matchInput = rawSaleItems.map((it) => ({ content_id: it.content_id, title: it.title, url: it.url }));
  let matchResults;
  try {
    const matchRes = await window.api.fotoyuMatchFilesInFolder(autoResendSettings.folderPath, matchInput);
    if (!matchRes.ok) return freshDisplayItems;
    matchResults = matchRes.results; // BUG lama: matchRes itu {ok, results}, bukan array langsung
  } catch (e) {
    return freshDisplayItems; // gagal cek folder - biarkan semua masuk notifikasi manual
  }

  const unresolved = [];
  for (let i = 0; i < rawSaleItems.length; i++) {
    const rawItem = rawSaleItems[i];
    const displayItem = freshDisplayItems[i];
    const match = matchResults.find((m) => m.content_id === rawItem.content_id);
    const isSendable = match && match.filePath && (match.status === 'matched' || match.status === 'matched_unverified' || match.status === 'renamed_match');

    if (!isSendable) {
      unresolved.push(displayItem);
      continue;
    }

    try {
      const sendRes = await window.api.fotoyuResendPhoto(token, rawItem, { localFilePath: match.filePath, allowLowResFallback: false });
      if (!sendRes.ok) unresolved.push(displayItem); // gagal kirim (mis. jaringan) - tetap kasih kesempatan manual
    } catch (e) {
      unresolved.push(displayItem);
    }
  }
  return unresolved;
}

// Dipanggil dari 2 tempat: (1) begitu toggle Foto Terjual Otomatis baru
// dinyalakan, (2) begitu app dibuka dan fiturnya SUDAH aktif dari sesi
// sebelumnya. Menyapu resendItems yang SUDAH ADA di halaman "Kirim Ulang"
// (bukan cuma foto laku baru ke depannya) -- supaya backlog yang sempat
// laku SEBELUM toggle dinyalakan (atau waktu app tertutup) ikut kekirim
// otomatis juga, tidak nyangkut nunggu diklik manual selamanya.
async function sweepResendBacklog() {
  try {
  window.api.logResendDebug?.('[sweepResendBacklog] MULAI dipanggil', {});
  // Kalau ini dipanggil pas app BARU dibuka (bukan dari klik toggle
  // manual), ada kemungkinan race condition: fungsi ini jalan SEBELUM
  // token akun aktif sempat terisi ke field-nya (applyActiveAccountToFields
  // belum selesai). Tunggu sampai 10 detik (cek tiap 500ms) sebelum
  // benar-benar menyerah -- sebelumnya langsung return diam-diam kalau
  // token masih kosong sedikit saja, itu penyebab sweep startup sering
  // tidak jalan sama sekali tanpa tanda apapun.
  let token = document.getElementById('apiToken')?.value || '';
  let waited = 0;
  while (!token && waited < 10000) {
    await new Promise((r) => setTimeout(r, 500));
    waited += 500;
    token = document.getElementById('apiToken')?.value || '';
  }
  if (!token) {
    window.api.logResendDebug?.('[sweepResendBacklog] BERHENTI: token tetap kosong setelah tunggu 10 detik', {});
    showStyledAlert('Sapu backlog dibatalkan', 'Token akun tidak ditemukan setelah menunggu 10 detik. Coba buka halaman Kirim Ulang dulu secara manual, baru nyalakan togglenya.');
    return;
  }
  window.api.logResendDebug?.('[sweepResendBacklog] token OK, lanjut loadResendList', { tokenLength: token.length });

  // Pastikan resendItems yang disapu adalah yang terbaru dari server, bukan
  // sisa render lama (kalau halaman Kirim Ulang belum pernah dibuka sejak
  // app start, resendItems masih kosong).
  await loadResendList();
  const totalBacklog = resendItems.length;
  window.api.logResendDebug?.('[sweepResendBacklog] loadResendList selesai', { totalBacklog });
  if (totalBacklog === 0) {
    showStyledAlert('Sapu backlog', 'Tidak ada foto yang menumpuk di Kirim Ulang saat ini.');
    return;
  }
  if (!autoResendSettings.folderPath) {
    window.api.logResendDebug?.('[sweepResendBacklog] BERHENTI: folderPath kosong', { autoResendSettings });
    showStyledAlert('Sapu backlog dibatalkan', 'Folder arsip belum diatur.');
    return;
  }

  const matchInput = resendItems.map((it) => ({ content_id: it.content_id, title: it.title, url: it.url }));
  window.api.logResendDebug?.('[sweepResendBacklog] mulai fotoyuMatchFilesInFolder', { folderPath: autoResendSettings.folderPath, jumlahItem: matchInput.length });
  let matchResults;
  try {
    const matchRes = await window.api.fotoyuMatchFilesInFolder(autoResendSettings.folderPath, matchInput);
    window.api.logResendDebug?.('[sweepResendBacklog] hasil fotoyuMatchFilesInFolder', { ok: matchRes.ok, error: matchRes.error, jumlahHasil: matchRes.results ? matchRes.results.length : null });
    if (!matchRes.ok) {
      showStyledAlert('Sapu backlog gagal', `Tidak bisa membaca folder arsip: ${matchRes.error || 'tidak diketahui'}`);
      return;
    }
    matchResults = matchRes.results; // BUG lama: matchRes itu {ok, results}, bukan array langsung
  } catch (e) {
    window.api.logResendDebug?.('[sweepResendBacklog] EXCEPTION saat fotoyuMatchFilesInFolder', { message: String(e.message || e) });
    showStyledAlert('Sapu backlog gagal', `Error: ${String(e.message || e)}`);
    return; // gagal cek folder - biarkan backlog seperti biasa, tidak perlu ganggu user dengan error
  }

  let sentCount = 0;
  const stillUnresolved = [];
  for (const item of resendItems) {
    const match = matchResults.find((m) => m.content_id === item.content_id);
    const isSendable = match && match.filePath && (match.status === 'matched' || match.status === 'matched_unverified' || match.status === 'renamed_match');

    if (!isSendable) {
      stillUnresolved.push(item);
      continue;
    }

    try {
      const sendRes = await window.api.fotoyuResendPhoto(token, item, { localFilePath: match.filePath, allowLowResFallback: false });
      if (sendRes.ok) sentCount += 1;
      else stillUnresolved.push(item);
    } catch (e) {
      stillUnresolved.push(item);
    }
  }

  window.api.logResendDebug?.('[sweepResendBacklog] SELESAI', { sentCount, totalBacklog, sisaMenumpuk: stillUnresolved.length });
  resendItems = stillUnresolved;
  renderResendList();

  // Ringkasan hasil selalu ditampilkan (bukan cuma pas gagal) -- supaya
  // kelihatan JELAS foto terkirim otomatis, dan kalau ada yang masih
  // menumpuk, kenapa (nama file tidak ketemu di folder / isi beda).
  showStyledAlert(
    'Kirim Ulang Hi-res Berhasil',
    `${sentCount} dari ${totalBacklog} foto berhasil dikirim otomatis.${stillUnresolved.length > 0 ? `\n${stillUnresolved.length} foto masih menumpuk (file tidak ketemu/beda isi di folder arsip).` : ''}`
  );
  } catch (e) {
    // Error apapun yang belum ketahuan/ke-cover di atas -- tampilkan
    // juga, jangan sampai gagal diam-diam tanpa jejak seperti sebelumnya.
    window.api.logResendDebug?.('[sweepResendBacklog] ERROR tidak tertangkap', { message: String(e.message || e), stack: String(e.stack || '') });
    showStyledAlert('Sapu backlog error', `Ada error yang belum ketahuan: ${String(e.message || e)}`);
  }
}

// "Perbaiki Foto yang Sudah Terkirim" -- beda dari sweepResendBacklog
// (yang cuma sapu foto berstatus "Kirim Ulang" / belum pernah terkirim),
// ini scan SEMUA foto TERJUAL (filter=sold, apapun statusnya sekarang,
// termasuk yang sudah confirmed "Terjual" biasa) -- lalu cocokkan ke
// folder arsip dan kirim ulang PAKSA (menimpa file yang sudah ada di
// FotoYu). Dibuat khusus buat kasus: foto sudah terlanjur terkirim tapi
// hasilnya bermasalah (misal distorsi, dari bug versi lama Picdrop),
// jadi butuh cara kirim ulang walau statusnya sudah tidak "pending" lagi.
document.getElementById('forceResendAllBtn')?.addEventListener('click', async () => {
  const token = document.getElementById('apiToken')?.value || '';
  if (!token) {
    showStyledAlert('Perbaiki foto gagal', 'Token akun tidak ditemukan. Buka halaman lain dulu (misal Kirim Ulang) supaya akun aktif ter-load, baru coba lagi.');
    return;
  }
  if (!autoResendSettings.folderPath) {
    showStyledAlert('Perbaiki foto gagal', 'Folder arsip belum diatur. Pilih folder dulu di atas.');
    return;
  }

  const btn = document.getElementById('forceResendAllBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Mengambil semua foto terjual…';

  const soldItems = await fetchAllSoldItemsForAccountFull(token);
  btn.textContent = `Mencocokkan ${soldItems.length} foto dengan folder arsip…`;

  const matchInput = soldItems.map((it) => ({ content_id: it.content_id, title: it.title, url: it.url }));
  let matchResults;
  try {
    const matchRes = await window.api.fotoyuMatchFilesInFolder(autoResendSettings.folderPath, matchInput);
    if (!matchRes.ok) {
      btn.disabled = false;
      btn.textContent = originalText;
      showStyledAlert('Perbaiki foto gagal', `Tidak bisa membaca folder arsip: ${matchRes.error || 'tidak diketahui'}`);
      return;
    }
    matchResults = matchRes.results;
  } catch (e) {
    btn.disabled = false;
    btn.textContent = originalText;
    showStyledAlert('Perbaiki foto gagal', `Error: ${String(e.message || e)}`);
    return;
  }

  const toResend = soldItems.filter((item) => {
    const match = matchResults.find((m) => m.content_id === item.content_id);
    return match && match.filePath && (match.status === 'matched' || match.status === 'matched_unverified' || match.status === 'renamed_match');
  });

  let sentCount = 0;
  let failCount = 0;
  for (let i = 0; i < toResend.length; i++) {
    const item = toResend[i];
    const match = matchResults.find((m) => m.content_id === item.content_id);
    btn.textContent = `Mengirim ulang… (${i + 1}/${toResend.length})`;
    try {
      const sendRes = await window.api.fotoyuResendPhoto(token, item, { localFilePath: match.filePath, allowLowResFallback: false });
      if (sendRes.ok) sentCount += 1; else failCount += 1;
    } catch (e) {
      failCount += 1;
    }
  }

  btn.disabled = false;
  btn.textContent = originalText;

  showStyledAlert(
    'Perbaiki Foto Selesai',
    `${sentCount} dari ${toResend.length} foto (yang ketemu file-nya di folder arsip) berhasil dikirim ulang.${failCount > 0 ? `\n${failCount} gagal terkirim.` : ''}\n\n${soldItems.length - toResend.length} foto lain tidak ketemu file-nya di folder arsip, dilewati.`
  );
});

// Lightbox untuk grid foto Multi-Akun (tingkat 3) -- perbesar + navigasi
// kiri/kanan (klik tombol, atau panah keyboard) di antara semua foto
// dalam grup yang sedang dilihat.
let multiAccountLightboxItems = [];
let multiAccountLightboxIndex = 0;

function openMultiAccountPhotoLightbox(items, index) {
  multiAccountLightboxItems = items;
  multiAccountLightboxIndex = index;

  let lightbox = document.getElementById('multiAccountPhotoLightbox');
  if (!lightbox) {
    lightbox = document.createElement('div');
    lightbox.id = 'multiAccountPhotoLightbox';
    lightbox.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.92); z-index:1002; display:flex; align-items:center; justify-content:center;';
    document.body.appendChild(lightbox);
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) closeMultiAccountPhotoLightbox();
    });
  }
  lightbox.style.display = 'flex';
  renderMultiAccountLightboxContent();
}

function closeMultiAccountPhotoLightbox() {
  const lightbox = document.getElementById('multiAccountPhotoLightbox');
  if (lightbox) lightbox.style.display = 'none';
}

function renderMultiAccountLightboxContent() {
  const lightbox = document.getElementById('multiAccountPhotoLightbox');
  if (!lightbox) return;
  const item = multiAccountLightboxItems[multiAccountLightboxIndex];
  if (!item) return;

  const hasPrev = multiAccountLightboxIndex > 0;
  const hasNext = multiAccountLightboxIndex < multiAccountLightboxItems.length - 1;
  const navBtnStyle = 'position:absolute; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.12); border:none; color:#fff; font-size:28px; width:52px; height:52px; border-radius:50%; cursor:pointer; display:flex; align-items:center; justify-content:center;';

  lightbox.innerHTML = `
    <button id="multiAccountLightboxClose" style="position:fixed; top:20px; right:24px; background:none; border:none; color:#fff; font-size:28px; cursor:pointer; line-height:1;">✕</button>
    <div style="position:fixed; top:20px; left:24px; color:#fff; font-size:13px; opacity:.8;">${multiAccountLightboxIndex + 1} / ${multiAccountLightboxItems.length}</div>
    ${hasPrev ? `<button id="multiAccountLightboxPrev" style="${navBtnStyle} left:20px;">‹</button>` : ''}
    <img src="${item.url || ''}" style="max-width:85%; max-height:85%; object-fit:contain; border-radius:8px;" alt="" />
    ${hasNext ? `<button id="multiAccountLightboxNext" style="${navBtnStyle} right:20px;">›</button>` : ''}
  `;

  document.getElementById('multiAccountLightboxClose').addEventListener('click', (e) => { e.stopPropagation(); closeMultiAccountPhotoLightbox(); });
  document.getElementById('multiAccountLightboxPrev')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (multiAccountLightboxIndex > 0) { multiAccountLightboxIndex -= 1; renderMultiAccountLightboxContent(); }
  });
  document.getElementById('multiAccountLightboxNext')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (multiAccountLightboxIndex < multiAccountLightboxItems.length - 1) { multiAccountLightboxIndex += 1; renderMultiAccountLightboxContent(); }
  });
}

document.addEventListener('keydown', (e) => {
  const lightbox = document.getElementById('multiAccountPhotoLightbox');
  if (!lightbox || lightbox.style.display !== 'flex') return;
  if (e.key === 'Escape') closeMultiAccountPhotoLightbox();
  if (e.key === 'ArrowLeft' && multiAccountLightboxIndex > 0) { multiAccountLightboxIndex -= 1; renderMultiAccountLightboxContent(); }
  if (e.key === 'ArrowRight' && multiAccountLightboxIndex < multiAccountLightboxItems.length - 1) { multiAccountLightboxIndex += 1; renderMultiAccountLightboxContent(); }
});
