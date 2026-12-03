/* Evento calendario, frase recupero, nome file Drive. Nessuna rete, nessun foglio. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function grab(html, name) {
  const start = html.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  let i = html.indexOf('{', start);
  let depth = 0;
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error('unclosed ' + name);
}

const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const pageFns = [
  'parseIsoDate', 'isoFromDate', 'addDaysIso', 'isoWeekKey',
  'calendarEventFromSession', 'recoveryWeeks', 'recoverySentence'
].map(function (name) { return grab(html, name); }).join('\n');
const page = {};
vm.createContext(page);
vm.runInContext(pageFns + '\nthis.calendarEventFromSession = calendarEventFromSession; this.recoveryWeeks = recoveryWeeks; this.recoverySentence = recoverySentence;', page);

const gas = fs.readFileSync(path.join(__dirname, '../../gas/CalendarAndBackup.gs'), 'utf8');
const gasCtx = {};
vm.createContext(gasCtx);
vm.runInContext(gas, gasCtx);

let failed = 0;
function check(name, ok) {
  if (!ok) { failed++; console.log('FAIL ' + name); }
  else console.log('PASS ' + name);
}

const ev = page.calendarEventFromSession('A', '2026-12-03', [
  { name: 'Panca piana', sets: [{ done: true }] },
  { name: 'Rematore', sets: [{ done: true }] },
  { name: 'Curl', sets: [{}] }
], { sets: 6, tonnage: 4200 }, 1000, 2000, false);
check('event id is stable', ev.id === 'palestra-2026-12-03-A' && ev.description.indexOf('id:palestra-2026-12-03-A') !== -1);
check('title keeps done exercises', ev.title.indexOf('Panca piana') !== -1 && ev.title.indexOf('Rematore') !== -1 && ev.title.indexOf('Curl') === -1);
check('known times are kept', ev.start === 1000 && ev.end === 2000);
const again = page.calendarEventFromSession('A', '2026-12-03', [{ name: 'Panca piana', sets: [{ saved: true }] }], { sets: 4, tonnage: 1000 }, 0, 0, false);
check('second save keeps the same id', again.id === ev.id);

const today = '2026-12-03';
const weeks = page.recoveryWeeks(
  [{ date: '2026-12-03', tonnage: 1000 }, { date: '2026-12-01', tonnage: 500 }],
  [{ date: '2026-12-03', kcal: 2000, planKcal: 2200 }],
  [{ date: '2026-12-03', minutes: 420 }, { date: '2026-11-20', minutes: 300 }],
  today
);
check('eight weeks', weeks.length === 8);
const thisWeek = weeks.filter(function (w) { return w.week === '2026-11-30'; })[0];
check('volume and sleep land on the same week', thisWeek && thisWeek.volume === 1500 && thisWeek.sessions === 2 && thisWeek.avgSleep === 420 && thisWeek.avgKcal === 2000);

function wk(sleep, volume, sessions, kcal, plan) {
  return { avgSleep: sleep, volume: volume, sessions: sessions, avgKcal: kcal, avgPlan: plan };
}
check('not enough weeks stays honest', page.recoverySentence([wk(400, 1000, 1)]).indexOf('almeno tre settimane') !== -1);
check('flat sleep does not invent a pattern', page.recoverySentence([
  wk(420, 1000, 1), wk(425, 1100, 1), wk(415, 900, 1), wk(420, 1000, 1)
]).indexOf('vicino alla tua media') !== -1);
const more = page.recoverySentence([
  wk(500, 8000, 2), wk(490, 7800, 2), wk(360, 3000, 1), wk(350, 2800, 1)
]);
check('more sleep with more volume', more.indexOf('dormito di più') !== -1 && more.indexOf('sollevato di più') !== -1 && more.indexOf('non un consiglio medico') !== -1);
const less = page.recoverySentence([
  wk(500, 2000, 1), wk(490, 2200, 1), wk(360, 8000, 2), wk(350, 7900, 2)
]);
check('less sleep with more volume does not claim sleep caused it', less.indexOf('dormito di meno') !== -1);
const flatVol = page.recoverySentence([
  wk(500, 4000, 1), wk(490, 4100, 1), wk(360, 4000, 1), wk(350, 4050, 1)
]);
check('similar volume is not a link', flatVol.indexOf('non vedo un legame chiaro') !== -1);

const same = gasCtx.palestraBackupFileName_(new Date(2026, 11, 3));
const same2 = gasCtx.palestraBackupFileName_(new Date(2026, 11, 6));
const next = gasCtx.palestraBackupFileName_(new Date(2026, 11, 7));
check('one file name per week', same === same2 && same !== next && /^palestra-storico-2026-W\d\d\.csv$/.test(same));
const csv = gasCtx.palestraHistoryCsv_([{ date: '2026-12-03', code: 'A', exercise: 'Panca', serie: 1, reps: 8, kg: 60, rir: '2', note: '', volume: 480 }]);
check('csv matches the export header', csv.indexOf('Data;Scheda;Esercizio;Serie;Ripetizioni;Kg;RIR;Nota;Volume (kg)') === 1 && csv.indexOf('03/12/2026;A;Panca;1;8;60;2;;480') !== -1);
const plan1 = gasCtx.palestraEventPlan_([], { id: 'palestra-2026-12-03-A', title: 'Palestra · scheda A', removed: false });
const plan2 = gasCtx.palestraEventPlan_([{ description: 'id:palestra-2026-12-03-A', title: 'vecchio' }], { id: 'palestra-2026-12-03-A', title: 'Palestra · scheda A', removed: false });
const plan3 = gasCtx.palestraEventPlan_([{ description: 'id:palestra-2026-12-03-A', title: 'x' }], { id: 'palestra-2026-12-03-A', removed: true });
const plan4 = gasCtx.palestraEventPlan_([{ description: '', title: 'Palestra · scheda A' }], { id: 'palestra-2026-12-03-A', title: 'Palestra · scheda A', removed: false });
check('calendar plan creates then updates then deletes', plan1.action === 'create' && plan2.action === 'update' && plan3.action === 'delete' && plan4.action === 'update');

if (failed) process.exit(1);
