/**
 * Picdrop Upload Assistant — license claim server.
 *
 * What this does:
 * Keeps a simple record of "this license key was first activated by this
 * machine ID" in a Google Sheet. When the app tries to activate a key, it
 * calls this Web App. If the key has never been claimed, it gets claimed
 * for that machine and activation succeeds. If it's already claimed by a
 * DIFFERENT machine, activation is rejected. If it's claimed by the SAME
 * machine again (reinstall, etc), it's allowed through.
 *
 * Setup (see SETUP-LISENSI-ONLINE.md for the full click-by-click guide):
 *   1. Create a new Google Sheet.
 *   2. Rename its first tab (bottom-left) to exactly: Claims
 *   3. In row 1, add headers: Kode Lisensi | Machine ID | Waktu Klaim
 *   4. Extensions → Apps Script, delete the default code, paste this whole
 *      file in, save.
 *   5. Deploy → New deployment → type "Web app" → Execute as: Me →
 *      Who has access: Anyone → Deploy. Copy the Web app URL.
 *   6. Paste that URL into PICDROP_CLAIM_URL in license.js, then rebuild
 *      the app.
 */

function doPost(e) {
  var lock = LockService.getScriptLock();
  var gotLock = lock.tryLock(15000);
  if (!gotLock) {
    return jsonResponse({ ok: false, error: 'Server sedang sibuk, coba lagi sebentar lagi.' });
  }

  try {
    var body = JSON.parse(e.postData.contents);
    var key = String(body.key || '').trim().toUpperCase();
    var machineId = String(body.machineId || '').trim();

    if (!key || !machineId) {
      return jsonResponse({ ok: false, error: 'Data tidak lengkap.' });
    }

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Claims');
    if (!sheet) {
      return jsonResponse({ ok: false, error: 'Sheet "Claims" tidak ditemukan. Cek nama tab-nya.' });
    }

    var lastRow = sheet.getLastRow();
    var data = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 2).getValues() : [];

    for (var i = 0; i < data.length; i++) {
      var existingKey = String(data[i][0] || '').trim().toUpperCase();
      var existingMachine = String(data[i][1] || '').trim();
      if (existingKey === key) {
        if (existingMachine === machineId) {
          // Same device re-activating (reinstall, etc) — allow it.
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ ok: false, error: 'Kode ini sudah diaktivasi di perangkat lain.' });
      }
    }

    // Not claimed yet — claim it for this machine.
    sheet.appendRow([key, machineId, new Date().toISOString()]);
    return jsonResponse({ ok: true });

  } catch (err) {
    return jsonResponse({ ok: false, error: 'Server error: ' + err.message });
  } finally {
    lock.releaseLock();
  }
}

// Lets you open the Web App URL directly in a browser to confirm it's
// alive (should show a small JSON message, not an error page).
function doGet(e) {
  return jsonResponse({ ok: true, info: 'Picdrop license claim server is running.' });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
