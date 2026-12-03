/**
 * Funzioni da INCOLLARE nel progetto Apps Script già collegato al foglio
 * «Allenamento Christian - schede e pesi». Non sostituiscono doPost.
 * Non è stato fatto nessun deployment, nessun trigger e nessun file su Drive.
 *
 * Calendario (stesso calendario secondario «Palestra» della sincronizzazione già in app)
 * 1. Trova la funzione che gestisce action "syncCalendar".
 * 2. Prima del return, aggiungi:
 *      var sessionSync = palestraUpsertSavedSession_(payload && payload.session, false);
 *      if (sessionSync) { result.sessionSync = sessionSync; }
 *    (usa il nome dell’oggetto che quella funzione sta già restituendo).
 * 3. Nell’editor: Deploy → Gestisci deployment → la deployment dell’app web →
 *    Modifica → Nuova versione → Deploy. L’URL resta quello già nell’app.
 *    Se la deployment attuale, a ogni syncCalendar, aggiorna già gli allenamenti
 *    (la risposta ha sessions.created / sessions.updated), questo passo serve
 *    solo per rispettare l’id stabile della singola sessione appena salvata.
 * 4. Autorizza Google Calendar se lo script lo chiede. Non creare un secondo calendario:
 *    si usa quello che si chiama già «Palestra».
 *
 * L’id dell’evento è palestra-AAAA-MM-GG-SCHEDA, scritto anche come riga
 * «id:palestra-…» nella descrizione. Un secondo salvataggio o una modifica
 * aggiornano quell’evento. Se removed è true, l’evento con quell’id si toglie.
 * Per provare senza scrivere nulla, dall’editor esegui:
 *   palestraUpsertSavedSession_({ id: 'palestra-2026-12-03-A', date: '2026-12-03', code: 'A', title: 'Prova', description: 'id:palestra-2026-12-03-A', start: 0, end: 0, removed: false }, true)
 *
 * Drive, ogni settimana, anche a app chiusa
 * 1. Incolla anche weeklyHistoryBackup e le funzioni sotto.
 * 2. Imposta il fuso dello script su Europe/Rome (Impostazioni progetto).
 * 3. Trigger → Aggiungi trigger → weeklyHistoryBackup → In base a orario →
 *    Timer settimanale → un giorno e un’ora fissi (per esempio lunedì, 7–8).
 * 4. Autorizza Google Drive quando richiesto.
 * 5. Il file è palestra-storico-AAAA-Wss.csv nella cartella «Palestra».
 *    La stessa settimana aggiorna lo stesso file, non ne crea un altro.
 * 6. Controlla che il foglio «Log» abbia in prima riga almeno Data, Scheda, Esercizio.
 *    Se i nomi sono diversi, adatta solo palestraHistoryRows_.
 * Per vedere il CSV senza crearlo: palestraWriteHistoryBackup_(true)
 * Non eseguire weeklyHistoryBackup se non vuoi il file vero.
 */

function palestraSessionId_(date, code) {
  return 'palestra-' + date + '-' + code;
}

function palestraEventPlan_(events, session) {
  var id = session && session.id ? String(session.id) : '';
  var marker = 'id:' + id;
  var title = session && session.title ? String(session.title) : '';
  var match = -1;
  var i;
  var list = events || [];
  for (i = 0; i < list.length; i++) {
    var desc = String(list[i].description || '');
    var evTitle = String(list[i].title || '');
    if (id && desc.indexOf(marker) !== -1) { match = i; break; }
    if (match < 0 && title && evTitle === title) match = i;
  }
  if (session && session.removed) return { action: match >= 0 ? 'delete' : 'skip', index: match };
  return { action: match >= 0 ? 'update' : 'create', index: match };
}

function palestraBackupFileName_(date) {
  var utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  var day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  var yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  var week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  var y = utc.getUTCFullYear();
  var w = week < 10 ? '0' + week : String(week);
  return 'palestra-storico-' + y + '-W' + w + '.csv';
}

function palestraCsvCell_(value) {
  var s = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  if (/[";\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function palestraCsvNum_(n) {
  if (n == null || n === '' || !isFinite(Number(n))) return '';
  var x = Math.round(Number(n) * 100) / 100;
  return String(x).replace('.', ',');
}

function palestraItDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    var d = value.getDate();
    var m = value.getMonth() + 1;
    return (d < 10 ? '0' : '') + d + '/' + (m < 10 ? '0' : '') + m + '/' + value.getFullYear();
  }
  var s = String(value || '');
  var p = s.split('-');
  if (p.length === 3 && p[0].length === 4) return p[2] + '/' + p[1] + '/' + p[0];
  return s;
}

function palestraHistoryCsv_(rows) {
  var lines = ['Data;Scheda;Esercizio;Serie;Ripetizioni;Kg;RIR;Nota;Volume (kg)'];
  var i;
  for (i = 0; i < (rows || []).length; i++) {
    var r = rows[i];
    lines.push([
      palestraCsvCell_(palestraItDate_(r.date)),
      palestraCsvCell_(r.code),
      palestraCsvCell_(r.exercise),
      palestraCsvCell_(r.serie === '' || r.serie == null ? '' : String(r.serie)),
      palestraCsvCell_(palestraCsvNum_(r.reps)),
      palestraCsvCell_(palestraCsvNum_(r.kg)),
      palestraCsvCell_(r.rir),
      palestraCsvCell_(r.note),
      palestraCsvCell_(palestraCsvNum_(r.volume))
    ].join(';'));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function palestraFindCalendar_() {
  var list = CalendarApp.getCalendarsByName('Palestra');
  return list && list.length ? list[0] : null;
}

function palestraParseDay_(iso) {
  var p = String(iso || '').split('-');
  if (p.length !== 3) return null;
  var y = Number(p[0]), m = Number(p[1]), d = Number(p[2]);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function palestraUpsertSavedSession_(session, dryRun) {
  if (!session || !session.id) return { ok: false, error: 'Sessione senza id.' };
  var cal = palestraFindCalendar_();
  if (!cal) {
    return { ok: false, needsAuth: true, error: 'Calendario «Palestra» non trovato. Attivalo dall’app, poi riprova.' };
  }
  var day = palestraParseDay_(session.date);
  if (!day) return { ok: false, error: 'Data non valida.' };
  var found = cal.getEventsForDay(day);
  var brief = [];
  var i;
  for (i = 0; i < found.length; i++) {
    brief.push({ description: found[i].getDescription(), title: found[i].getTitle() });
  }
  var plan = palestraEventPlan_(brief, session);
  if (dryRun) {
    return { ok: true, dryRun: true, action: plan.action, id: session.id, title: session.title || '' };
  }
  if (plan.action === 'skip') return { ok: true, action: 'skip', id: session.id };
  if (plan.action === 'delete') {
    found[plan.index].deleteEvent();
    return { ok: true, action: 'delete', id: session.id };
  }
  var start = Number(session.start) || 0;
  var end = Number(session.end) || 0;
  var title = session.title || ('Palestra · scheda ' + (session.code || ''));
  var description = session.description || ('id:' + session.id);
  if (plan.action === 'update') {
    var ev = found[plan.index];
    if (end > start) {
      ev.setTime(new Date(start), new Date(end));
    }
    ev.setTitle(title);
    ev.setDescription(description);
    return { ok: true, action: 'update', id: session.id };
  }
  if (end > start) {
    cal.createEvent(title, new Date(start), new Date(end), { description: description });
  } else {
    cal.createAllDayEvent(title, day, { description: description });
  }
  return { ok: true, action: 'create', id: session.id };
}

function palestraHistoryRows_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Log');
  if (!sh) throw new Error('Manca il foglio «Log».');
  var values = sh.getDataRange().getValues();
  if (!values || values.length < 2) return [];
  var header = values[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
  function col(names) {
    var i, j;
    for (i = 0; i < names.length; i++) {
      j = header.indexOf(names[i]);
      if (j >= 0) return j;
    }
    return -1;
  }
  var cDate = col(['data', 'date', 'giorno']);
  var cCode = col(['scheda', 'workout', 'code']);
  var cEx = col(['esercizio', 'nome', 'exercise']);
  var cSerie = col(['serie', 'set']);
  var cReps = col(['ripetizioni', 'reps', 'rip']);
  var cKg = col(['kg', 'carico']);
  var cRir = col(['rir']);
  var cNote = col(['nota', 'note']);
  if (cDate < 0 || cCode < 0 || cEx < 0) {
    throw new Error('Intestazioni del Log non riconosciute. Servono almeno Data, Scheda, Esercizio.');
  }
  var rows = [];
  var r;
  for (r = 1; r < values.length; r++) {
    var line = values[r];
    if (!line[cDate] && !line[cEx]) continue;
    var reps = cReps >= 0 ? line[cReps] : '';
    var kg = cKg >= 0 ? line[cKg] : '';
    var volume = '';
    if (isFinite(Number(reps)) && isFinite(Number(kg)) && Number(reps) > 0 && Number(kg) > 0) {
      volume = Math.round(Number(reps) * Number(kg) * 10) / 10;
    }
    rows.push({
      date: line[cDate],
      code: cCode >= 0 ? line[cCode] : '',
      exercise: line[cEx],
      serie: cSerie >= 0 ? line[cSerie] : '',
      reps: reps,
      kg: kg,
      rir: cRir >= 0 ? line[cRir] : '',
      note: cNote >= 0 ? line[cNote] : '',
      volume: volume
    });
  }
  return rows;
}

function palestraBackupFolder_() {
  var it = DriveApp.getFoldersByName('Palestra');
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder('Palestra');
}

function palestraWriteHistoryBackup_(dryRun) {
  var rows = palestraHistoryRows_();
  var csv = palestraHistoryCsv_(rows);
  var name = palestraBackupFileName_(new Date());
  if (dryRun) return { ok: true, dryRun: true, name: name, rows: rows.length, bytes: csv.length };
  var folder = palestraBackupFolder_();
  var files = folder.getFilesByName(name);
  if (files.hasNext()) {
    files.next().setContent(csv);
    return { ok: true, updated: true, name: name, rows: rows.length };
  }
  folder.createFile(name, csv, 'text/csv');
  return { ok: true, created: true, name: name, rows: rows.length };
}

function weeklyHistoryBackup() {
  return palestraWriteHistoryBackup_(false);
}
