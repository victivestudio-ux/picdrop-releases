// Tiny wrapper around Windows' built-in `reg.exe` command-line tool for
// storing a backup copy of the license data in the registry.
//
// WHY: some users run cleaner/antivirus software (CCleaner, Smadav, etc.)
// that periodically wipes temp/cache-like folders, which can include the
// app's userData folder (where license.json normally lives) — especially
// when scheduled to run on Windows startup/restart. That silently deletes
// the activated license and forces the user to re-enter their key.
//
// The registry is a much less common cleanup target for that kind of
// software, so keeping a second copy there means we can self-heal: if
// license.json goes missing but the registry copy survives, the app
// restores it automatically with no user action needed.
//
// This only does anything on Windows (process.platform === 'win32'). On
// other platforms every function here is a harmless no-op — the app falls
// back to file-only storage exactly like before.

const { execFileSync } = require('child_process');

const REG_KEY = 'HKCU\\Software\\PicdropUploadAssistant';
const REG_VALUE = 'LicenseData';

function isWindows() {
  return process.platform === 'win32';
}

// Reads the backup license JSON from the registry. Returns null if not
// present, not on Windows, or the value can't be parsed.
function readLicenseBackup() {
  if (!isWindows()) return null;
  try {
    const out = execFileSync(
      'reg',
      ['query', REG_KEY, '/v', REG_VALUE],
      { encoding: 'utf-8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    // Typical `reg query` output line looks like:
    //   LicenseData    REG_SZ    {"key":"PICDROP-...","machineId":"..."}
    const match = out.match(/LicenseData\s+REG_SZ\s+(.+)/);
    if (!match) return null;
    return JSON.parse(match[1].trim());
  } catch (e) {
    // Key/value doesn't exist yet, or reg.exe isn't available for some
    // reason — either way, just behave as if there's no backup.
    return null;
  }
}

// Writes (or overwrites) the backup license JSON into the registry.
// Best-effort: failures are swallowed so a registry write issue never
// blocks the primary file-based activation flow.
function writeLicenseBackup(data) {
  if (!isWindows()) return;
  try {
    const json = JSON.stringify(data);
    execFileSync(
      'reg',
      ['add', REG_KEY, '/v', REG_VALUE, '/t', 'REG_SZ', '/d', json, '/f'],
      { windowsHide: true, stdio: 'ignore' }
    );
  } catch (e) {
    // Best-effort only — if this fails, the app still works exactly as
    // before, just without the extra safety net for this activation.
  }
}

module.exports = { readLicenseBackup, writeLicenseBackup };
