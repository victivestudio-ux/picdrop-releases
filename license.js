// License key generation & validation for Picdrop Upload Assistant.
//
// Keys look like: PICDROP-A1B2-C3D4-1-9F3E
// The 4th segment is a plan code (how long the license lasts once
// activated): 1 = 1 bulan, 2 = 2 bulan, 6 = 6 bulan, Y = 1 tahun,
// L = lifetime, T = trial 2 hari, F = trial 5 hari.
// The last segment is a checksum (HMAC-SHA256 of everything before it,
// truncated) computed with a secret only the developer has. This means:
//   - Any key you (the developer) generate with generate-license.js will
//     validate correctly on any installation, with no internet connection
//     or server needed.
//   - Nobody can forge a working key (or tamper with the plan code) without
//     knowing SECRET below, since the checksum covers the plan code too.
//   - The countdown starts when the customer actually ACTIVATES the key,
//     not when you generate it - so it's fine to generate keys in advance.
//
// IMPORTANT: change SECRET to your own random string before distributing
// this app, and keep it private (never commit the changed value publicly,
// don't share generate-license.js with customers - only share the app).

const crypto = require('crypto');
const os = require('os');

const SECRET = '81122ec60812d9277b3cb38d9e0b5c0fb9289570710a9d4905a8bd442ead2715';

const PLANS = {
  '1': { label: '1 bulan', days: 30 },
  '2': { label: '2 bulan', days: 60 },
  '6': { label: '6 bulan', days: 180 },
  'Y': { label: '1 tahun', days: 365 },
  'L': { label: 'Lifetime (selamanya)', days: null },
  'T': { label: 'Trial 2 hari', days: 2 },
  'F': { label: 'Trial 5 hari', days: 5 },
};

function checksum(part1, part2, plan) {
  const h = crypto.createHmac('sha256', SECRET).update(`${part1}-${part2}-${plan}`).digest('hex');
  return h.substring(0, 4).toUpperCase();
}

function generateKey(planCode) {
  const plan = String(planCode || '1').toUpperCase();
  if (!PLANS[plan]) throw new Error(`Plan tidak dikenal: ${planCode}. Pilih salah satu: 1, 2, 6, Y, L, T`);
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const cs = checksum(part1, part2, plan);
  return `PICDROP-${part1}-${part2}-${plan}-${cs}`;
}

function parseKey(key) {
  const m = /^PICDROP-([0-9A-F]{4})-([0-9A-F]{4})-([126YLTF])-([0-9A-F]{4})$/.exec(String(key || '').trim().toUpperCase());
  if (!m) return null;
  const [, part1, part2, plan, cs] = m;
  if (checksum(part1, part2, plan) !== cs) return null;
  return { plan, planLabel: PLANS[plan].label, days: PLANS[plan].days };
}

function isValidKeyFormat(key) {
  return parseKey(key) !== null;
}

// Best-effort stable machine fingerprint, no extra dependencies needed.
// Not unbreakable (someone could spoof it), but good enough to stop a
// license file from being casually copy-pasted between machines.
//
// IMPORTANT: this intentionally does NOT use network adapter MAC addresses.
// On modern Windows, WiFi MAC randomization, switching between WiFi/LAN, or
// toggling a VPN can all change which MAC address gets picked up, which
// would silently invalidate an already-activated license and force the
// user to re-enter their key for no real reason. Hostname + platform + arch
// + home directory path is reasonably stable on Windows for normal
// day-to-day use -- this is the LEGACY scheme, kept below for Windows and
// for migrating old Mac activations forward (see getMachineId() comment
// below for why Mac needed a different approach).
function computeLegacyMachineId() {
  const raw = `${os.hostname()}|${os.platform()}|${os.arch()}|${os.homedir()}`;
  return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 16);
}

// FIXED 2026-09-07: macOS hostname is NOT stable the way this comment
// above used to assume. When two Macs on the same local network happen
// to share the same Computer Name, macOS silently renames the second one
// by appending "-2", "-3" etc (Bonjour/mDNS name-conflict resolution) --
// this can also get reassigned just by joining a different WiFi network.
// A photographer's Mac moving between event venues/WiFi networks hits
// this constantly, which changes hostname -> changes getMachineId() ->
// the app's own stored machineId (from first activation) no longer
// matches -> looks exactly like "activated on another device" even
// though it's the SAME physical Mac. Confirmed with 3 separate customer
// reports of this exact pattern.
//
// Fix: on macOS, use the Hardware UUID (IOPlatformUUID) instead --
// tied to the physical logic board, does not change with hostname,
// network, or even a clean OS reinstall. Falls back to the old
// hostname-based scheme if the `ioreg` lookup fails for any reason
// (e.g. sandboxing quirk on some future macOS version) so the app
// never hard-fails to compute SOME id.
//
// getLegacyMachineId() is kept and exported separately so
// check-license (main.js) can still recognize licenses activated
// under the OLD scheme (before this fix) and migrate them forward
// instead of forcing every existing Mac customer to re-activate.
function getMachineId() {
  if (os.platform() === 'darwin') {
    try {
      const { execSync } = require('child_process');
      const out = execSync('ioreg -rd1 -c IOPlatformExpertDevice', { timeout: 5000 }).toString();
      const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (match && match[1]) {
        return crypto.createHash('sha256').update(match[1]).digest('hex').substring(0, 16);
      }
    } catch (e) {
      // ioreg gagal (jarang) -- turun ke skema lama di bawah, bukan
      // ke error keras. Lebih baik ID yang kurang stabil daripada app
      // gagal total ngecek lisensi.
    }
  }
  return computeLegacyMachineId();
}

function getLegacyMachineId() {
  return computeLegacyMachineId();
}

// Manually revoked keys — kodenya sendiri masih valid secara checksum
// (jadi tetap dianggap "format benar"), tapi TIDAK BOLEH bisa diaktivasi
// lagi sama sekali di device manapun. Dipakai untuk kode yang sudah
// disebar/bocor tapi mau ditutup aksesnya, terlepas dari histori
// aktivasi trial per-device. Tambahkan key baru ke sini kapan saja (harus
// format PICDROP-XXXX-XXXX-P-XXXX, huruf besar semua).
const REVOKED_KEYS = new Set([
  'PICDROP-EEA6-F7FA-T-77E0',
  'PICDROP-2594-5062-T-4E73',
  'PICDROP-FE5C-F17C-T-C5C1',
  'PICDROP-5685-DFE4-T-67C5',
  'PICDROP-AB8F-2A99-T-1953',
  'PICDROP-CB5E-2740-T-071D',
  'PICDROP-320E-3935-T-E863',
  'PICDROP-67B6-2B33-T-AC69',
]);

function isRevokedKey(key) {
  return REVOKED_KEYS.has(String(key || '').trim().toUpperCase());
}

module.exports = { generateKey, parseKey, isValidKeyFormat, isRevokedKey, getMachineId, getLegacyMachineId, PLANS };
