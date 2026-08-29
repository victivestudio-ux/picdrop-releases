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
    var computerName = String(body.computerName || '').trim();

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
          // Key yang sama, device yang sama juga — kemungkinan besar
          // cuma re-check status (mis. app dibuka ulang), bukan aktivasi
          // baru. Tetap update kolom Nama Komputer di baris yang sudah
          // ada (kalau berubah/baru terisi), tapi tidak nambah baris baru.
          if (computerName) {
            sheet.getRange(i + 2, 4).setValue(computerName);
          }
          return jsonResponse({ ok: true });
        }
        return jsonResponse({ ok: false, error: 'Kode ini sudah diaktivasi di perangkat lain.' });
      }
    }

    sheet.appendRow([key, machineId, new Date().toISOString(), computerName]);
    return jsonResponse({ ok: true });

  } catch (err) {
    return jsonResponse({ ok: false, error: 'Server error: ' + err.message });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  return jsonResponse({ ok: true, info: 'Picdrop license claim server is running.' });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
