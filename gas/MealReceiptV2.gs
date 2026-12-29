// Candidate v2.0.1. Add this file; initialize verified-empty E1 separately.
// No deployment or migration is performed by this code.
function saveMealCheckV2_(req) {
  req = req || {};
  var writeAttempted = false, lock = null, locked = false;
  function fail(msg) { var e = new Error(msg); e.mealValidation = true; throw e; }
  try {
  function validId(v) { return typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\x00-\x1f\x7f]/.test(v) && v === v.trim(); }
  function bool(v) {
    if (v === true || v === 1 || v === 'true' || v === '1') return true;
    if (v === false || v === 0 || v === 'false' || v === '0') return false;
    fail('Valore fatto non valido.');
  }
  var inputId = req.requestId == null ? '' : req.requestId;
  if (inputId !== '' && !validId(inputId)) fail('Identificativo pasto non valido.');
  if (typeof req.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(req.date) || !isValidIsoDate(req.date)) fail('Data non valida (formato AAAA-MM-GG).');
  var utcDate = new Date(req.date + 'T00:00:00Z');
  if (!Number.isFinite(utcDate.getTime()) || utcDate.toISOString().slice(0, 10) !== req.date) fail('Data non valida (formato AAAA-MM-GG).');
  if (typeof req.meal !== 'string' || !req.meal.trim() || req.meal.length > 80 || /[\x00-\x1f\x7f]/.test(req.meal)) fail('Pasto non valido.');
  var meal = asSafeText(req.meal, 80);
  if (!meal || meal !== req.meal.trim()) fail('Pasto non valido.');
  // Do not write spreadsheet formulas from input. Stored row key is normally deterministic.
  if (/^[=+\-@]/.test(meal) || /^[=+\-@]/.test(inputId)) fail('Pasto o identificativo non valido.');
  var done = bool(req.done);
  var id = inputId;
  var hasOp = Object.prototype.hasOwnProperty.call(req, 'operationId');
  var op = hasOp ? req.operationId : null;
  if (hasOp && !validId(op)) fail('Identificativo operazione non valido.');
  if (hasOp && !id) id = 'mealcheck-' + req.date + '-' + String(meal || '').replace(/\s+/g, '-').slice(0, 60);
  function digest() {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify([req.date, meal, done, id]), Utilities.Charset.UTF_8);
    return bytes.map(function(n) { return ('0' + ((n + 256) % 256).toString(16)).slice(-2); }).join('');
  }
  var wantedDigest = hasOp ? digest() : null;
  lock = LockService.getScriptLock();
  lock.waitLock(20000);
  locked = true;
    var sheet = mealsDoneSheet_();
    if (sheet.getRange(1, 5).getValue() !== 'RicevuteOperazioni' || sheet.getRange(1, 5).getFormula()) fail('Colonna ricevute non inizializzata: contattare assistenza.');
    var checks = readMealChecks_();
    var byRow = new Map(), byKey = new Map(), byId = new Map(), receipts = new Map(), ledgers = new Map();
    function key(date, name) { return JSON.stringify([date, name]); }
    checks.forEach(function(r) {
      if (!Number.isInteger(r.row) || r.row < 2 || byRow.has(r.row)) fail('Riga pasti non valida: contattare assistenza.');
      var k = key(r.date, r.meal);
      if (byKey.has(k)) fail('Righe duplicate per lo stesso pasto e data: contattare assistenza.');
      byKey.set(k, r);
      byRow.set(r.row, r);
      if (r.id) {
        if (typeof r.id !== 'string' || byId.has(r.id)) fail('Identificativo riga duplicato: contattare assistenza.');
        byId.set(r.id, r);
      }
    });
    var last = sheet.getLastRow(), count = Math.max(0, last - 1);
    if (count) {
      var column = sheet.getRange(2, 5, count, 1);
      var values = column.getValues(), formulas = column.getFormulas();
      for (var i = 0; i < count; i++) {
        if (formulas[i][0]) fail('Formula inattesa nella colonna ricevute: contattare assistenza.');
        var cell = values[i][0], row = i + 2;
        if (cell === '' || cell === null) continue;
        if (typeof cell !== 'string' || !byRow.has(row) || cell.length > 45000) fail('Cella ricevute non valida: contattare assistenza.');
        var ledger;
        try { ledger = JSON.parse(cell); } catch (e) { fail('Registro ricevute non leggibile: contattare assistenza.'); }
        if (!ledger || ledger.v !== 1 || !Array.isArray(ledger.entries) || Object.keys(ledger).sort().join(',') !== 'entries,v') fail('Registro ricevute non valido: contattare assistenza.');
        ledger.entries.forEach(function(pair) {
          if (!Array.isArray(pair) || pair.length !== 2 || !validId(pair[0]) || typeof pair[1] !== 'string' || !/^[a-f0-9]{64}$/.test(pair[1])) fail('Ricevuta non valida: contattare assistenza.');
          if (receipts.has(pair[0])) fail('Ricevuta operazione duplicata: contattare assistenza.');
          receipts.set(pair[0], {row: row, digest: pair[1]});
        });
        ledgers.set(row, ledger);
      }
    }
    var wantedKey = key(req.date, meal), matched = byKey.get(wantedKey), identified = id ? byId.get(id) : null;
    if (!hasOp && !inputId) id = matched && matched.id ? matched.id : '';
    if (identified && key(identified.date, identified.meal) !== wantedKey) fail('Identificativo già associato a un altro pasto.');
    // Historical row IDs can be migrated safely if the supplied ID isn't owned by another row.
    var seen = hasOp ? receipts.get(op) : null;
    if (seen) {
      if (!matched || seen.row !== matched.row || seen.digest !== wantedDigest) fail('Operazione già usata con dati differenti: non riprovare.');
      var replay = {ok: true, replayed: true, operationId: op, entry: matched, mealChecks: checks, checks: checks};
      if (req.dryRun) replay.dryRun = true;
      return replay;
    }
    if (req.dryRun) {
      var predicted = {date: req.date, meal: meal, done: done, id: id};
      if (matched) predicted.row = matched.row;
      var preview = {ok: true, dryRun: true, replayed: false, entry: predicted, mealChecks: checks, checks: checks};
      if (hasOp) preview.operationId = op;
      return preview;
    }

    var ledger = matched && ledgers.get(matched.row);
    var serial = ledger ? JSON.stringify(ledger) : '';
    if (hasOp) {
      ledger = ledger || {v: 1, entries: []};
      ledger.entries.push([op, wantedDigest]);
      serial = JSON.stringify(ledger);
      // Sheets cells allow 50,000 characters; leave headroom and fail closed.
      if (serial.length > 45000) fail('Registro ricevute pieno: contattare assistenza.');
    }
    var rowNumber = matched ? matched.row : last + 1;
    var serialDate = matched ? null : dateToSerial(req.date);
    if (!matched && (typeof serialDate !== 'number' || !Number.isFinite(serialDate))) fail('Data non convertibile in formato foglio.');
    writeAttempted = true;
    if (matched) {
      // One range mutation couples row state with its receipt. No separate setValue calls.
      sheet.getRange(rowNumber, 3, 1, 3).setValues([[done, id, serial]]);
    } else {
      sheet.getRange(rowNumber, 1, 1, 5).setValues([[serialDate, meal, done, id, serial]]);
    }
    SpreadsheetApp.flush();
    var current = readMealChecks_();
    var confirmed = current.filter(function(r) { return r.row === rowNumber && r.date === req.date && r.meal === meal && r.done === done && r.id === id; });
    if (confirmed.length !== 1 || sheet.getRange(rowNumber, 5).getValue() !== serial || sheet.getRange(rowNumber, 5).getFormula()) fail('Scrittura non confermata.');
    var result = {ok: true, replayed: false, entry: confirmed[0], mealChecks: current, checks: current};
    if (hasOp) result.operationId = op;
    return result;
  } catch (e) {
    if (writeAttempted) return {ok: false, error: 'Salvataggio non confermato. Riprova con la stessa operazione, senza ricrearla.', retryable: true, uncertain: true};
    if (e && e.mealValidation) return {ok: false, error: e.message, retryable: false, uncertain: false};
    return {ok: false, error: 'Foglio non disponibile o occupato. Riprova tra poco.', retryable: true, uncertain: false};
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (_) {} }
  }
}
