/**
 * Budget app storage backend. Paste into Extensions > Apps Script of a Google Sheet,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 *
 * Tabs (created automatically):
 *   Data      app state JSON, split across rows (a cell holds max 50,000 chars)
 *   Expenses  readable list of daily expenses, rewritten on every save
 */

var CHUNK = 40000;

function doGet() {
  try {
    var sheet = getSheet_('Data');
    var last = sheet.getLastRow();
    if (last < 1) return json_('null');
    var parts = sheet.getRange(1, 1, last, 1).getValues().map(function (r) { return r[0]; });
    return json_(parts.join('') || 'null');
  } catch (err) {
    return json_(JSON.stringify({ error: String(err) }));
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse(e.postData.contents);
    var state = body.state;
    if (!state || typeof state !== 'object') throw new Error('Missing state');

    var data = getSheet_('Data');
    var storedAt = storedUpdatedAt_(data);
    if (!body.force && storedAt > (Number(body.baseUpdatedAt) || 0)) {
      return json_(JSON.stringify({ ok: false, conflict: true }));
    }

    var text = JSON.stringify(state);
    var rows = [];
    for (var i = 0; i < text.length; i += CHUNK) rows.push([text.substring(i, i + CHUNK)]);
    data.clearContents();
    data.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows);

    writeExpenses_(body.expenseRows || []);
    return json_(JSON.stringify({ ok: true, updatedAt: state.updatedAt || 0 }));
  } catch (err) {
    return json_(JSON.stringify({ ok: false, error: String(err) }));
  } finally {
    lock.releaseLock();
  }
}

function storedUpdatedAt_(sheet) {
  var last = sheet.getLastRow();
  if (last < 1) return 0;
  var text = sheet.getRange(1, 1, last, 1).getValues().map(function (r) { return r[0]; }).join('');
  try {
    return Number(JSON.parse(text).updatedAt) || 0;
  } catch (e) {
    return 0;
  }
}

function writeExpenses_(rows) {
  var sheet = getSheet_('Expenses');
  sheet.clearContents();
  var header = [['Month', 'Date', 'Category', 'Amount', 'Note', 'Paid by']];
  sheet.getRange(1, 1, 1, 6).setValues(header).setFontWeight('bold');
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, 2).setNumberFormat('@'); // keep Month/Date as text
    sheet.getRange(2, 4, rows.length, 1).setNumberFormat('$#,##0.00');
    sheet.getRange(2, 1, rows.length, 6).setValues(rows);
  }
  sheet.setFrozenRows(1);
}

function getSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function json_(text) {
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}
