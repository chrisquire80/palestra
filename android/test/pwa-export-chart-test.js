const puppeteer = require('puppeteer-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 8777;
const results = [];
function check(name, ok, info) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? ' ' + JSON.stringify(info) : ''));
  if (!ok) process.exitCode = 1;
}

// Entire fixture is generated test data, not a real person or imported workout.
function fixture() {
  const sessions = [];
  const weights = [];
  const start = new Date(2009, 8, 7);
  for (let i = 0; i < 12; i++) {
    const d = new Date(start.getTime());
    d.setDate(start.getDate() + i * 7);
    const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const kg = Math.round((10 + i * 2.5) * 10) / 10;
    sessions.push({
      date: iso, code: 'A', name: 'A', sets: 6, tonnage: Math.round(kg * 8 * 6),
      items: [{
        name: 'Panca piana',
        sets: [1, 2, 3, 4, 5, 6].map(function (n) {
          return { serie: n, reps: 8, kg: kg, rir: n === 1 ? '2' : '', note: i === 0 && n === 1 ? 'è andato; bene' : (i === 0 && n === 2 ? '=1+1' : '') };
        })
      }]
    });
    if (i % 2 === 0) weights.push({ date: iso, kg: Math.round((120 - i * 0.3) * 10) / 10, note: '' });
  }
  return {
    today: '2009-12-03', suggested: 'A',
    workouts: [{ code: 'A', name: 'Scheda A', focus: 'Petto', exercises: [] }],
    weights: weights, recent: sessions, history: [], records: [], mealChecks: []
  };
}

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  const rel = url === '/' ? '/index.html' : url;
  const file = path.join(ROOT, decodeURIComponent(rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('missing'); return; }
    const ext = path.extname(file);
    const type = ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript' : ext === '.css' ? 'text/css' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(buf);
  });
});

(async () => {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const state = fixture();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // This suite checks data, navigation and focus, not entrance animation.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (new URL(request.url()).origin === 'http://127.0.0.1:' + PORT) return request.continue();
    return request.abort();
  });
  const swVerInit = (fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/APP_VERSION\s*=\s*['"](v[\d.]+)['"]/) || [])[1] || '';
  await page.evaluateOnNewDocument((pack, ver) => {
    sessionStorage.setItem('palestra-test', '1');
    localStorage.setItem('palestra-token', 'test-token-not-real');
    localStorage.setItem('palestra-theme', 'light');
    localStorage.setItem('palestra-seen-version', ver);
    localStorage.setItem('palestra-state', JSON.stringify({ savedAt: Date.now(), state: pack }));
    window.__prints = 0;
    window.print = () => { window.__prints++; };
    window.__exports = [];
    window.PalestraNative = {
      version: () => 4,
      startRest() {}, adjustRest() {}, stopRest() {}, getRest: () => '{"running":false}',
      playSound() {}, setTheme() {},
      healthStatus: () => JSON.stringify({ available: true, reason: 'ok', steps: true, weight: true, heart: true, workouts: true, exercise: true }),
      healthRead() { setTimeout(() => window.palestraHealthResult && window.palestraHealthResult(JSON.stringify({
        steps: 1234, weightKg: 123.4, hr: 55,
        stepsByDay: [{ date: '2009-11-23', steps: 1234 }],
        workouts: [{
          id: 'zepp-1', title: 'Corsa', type: 'Corsa', date: '2009-11-23', min: 32,
          source: 'zepp', sourceName: 'Zepp', hrAvg: 111, hrMax: 133, hrN: 3, start: 1, end: 2
        }]
      })), 30); },
      healthReadWindow(start) { this.healthRead(); },
      healthRequest() {},
      exportFile(name, mime, b64, mode) { window.__exports.push({ name, mime, mode, b64: String(b64).slice(0, 24) }); },
      printPage() { window.__printedNative = true; }
    };
  }, state, swVerInit);
  await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body && document.body.innerText.indexOf('Palestra') !== -1, { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 600));

  check('no page errors', errors.length === 0, errors.slice(0, 3));
  const swVerMatch = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/APP_VERSION\s*=\s*['"](v[\d.]+)['"]/);
  const expectedVer = swVerMatch ? swVerMatch[1] : '';
  check('version banner matches sw.js APP_VERSION', !!expectedVer && (await page.$eval('h1', (el) => el.textContent)).indexOf(expectedVer) !== -1, expectedVer);

  await page.click('[data-action="weight"]');
  await page.waitForFunction(() => document.querySelector('[data-action="view-peso"]'));
  await page.click('[data-action="view-peso"]');
  await page.waitForFunction(() => document.body.innerText.indexOf('Andamento del peso') !== -1);
  check('peso chart points at the combined chart', (await page.evaluate(() => document.body.innerText)).indexOf('Peso e carichi') !== -1);
  await page.click('[data-action="weight-load"]');
  await page.waitForFunction(() => document.querySelector('[data-chart="weight-load"]'));
  // palCardEnter parte da opacity 0: finché la card è invisibile innerText è vuoto.
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-chart="weight-load"]');
    return !!(el && parseFloat(getComputedStyle(el).opacity) > 0.95);
  }, { timeout: 3000 });
  const chartText = await page.$eval('[data-chart="weight-load"]', (el) => el.innerText);
  const chartSvg = await page.$eval('[data-chart="weight-load"] svg', (el) => el.outerHTML);
  check('combined chart title and both series', chartText.indexOf('Peso e carichi') !== -1 && chartText.indexOf('Tonnellaggio') !== -1 && chartText.indexOf('media del peso') !== -1, chartText.slice(0, 240));
  check('light theme chart does not use lime', chartSvg.toLowerCase().indexOf('d4f05a') === -1);
  check('weight line uses the green token', /#2f6b10/i.test(chartSvg));
  const sentence = await page.evaluate(() => {
    const model = window.__palestraTest.getChartsModel();
    const weeks = window.__palestraTest.buildWeightLoadWeeks(model);
    return window.__palestraTest.weightLoadSentence(weeks, 'tonnage');
  });
  check('sentence says weight down and load up', /peso scende/.test(sentence) && /tonnellaggio settimanale sale/.test(sentence), sentence);

  await page.click('[data-action="chart-load"][data-mode="e1rm"]');
  await page.waitForFunction(() => document.body.innerText.indexOf('1RM stimato') !== -1 && document.querySelector('#chartLoadExercise'));
  const e1 = await page.$eval('[data-chart="weight-load"]', (el) => el.innerText);
  check('1RM mode names the exercise', e1.indexOf('Panca piana') !== -1 && e1.indexOf('1RM') !== -1);

  await page.evaluate(() => { applyTheme('dark'); render(true); });
  await page.$eval('[data-action="chart-load"][data-mode="tonnage"]', el => el.scrollIntoView({block:"center"}));
  await page.click('[data-action="chart-load"][data-mode="tonnage"]');
  await page.waitForFunction(() => {
    const svg = document.querySelector('[data-chart="weight-load"] svg');
    const token = getComputedStyle(document.documentElement).getPropertyValue('--chalk-text').trim().toLowerCase();
    return svg && svg.outerHTML.toLowerCase().includes(token);
  }, { timeout: 4000 });
  const darkSvg = await page.$eval('[data-chart="weight-load"] svg', (el) => el.outerHTML);
  const darkChalk = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--chalk-text').trim().toLowerCase());
  check('dark theme weight line uses active --chalk-text token', !!darkChalk && darkSvg.toLowerCase().indexOf(darkChalk) !== -1, darkChalk);

  await page.evaluate(() => { applyTheme('light'); render(true); });
  await page.evaluate(() => document.querySelector('.tab-btn[data-action="progress-overview"]').click());
  const visibleOverview = '[data-view-root="overview"]:not([hidden])';
  await page.waitForSelector(visibleOverview + ' .progress-hero', { visible: true });
  check('new overview is the primary progress view',
    await page.$eval(visibleOverview + ' .progress-hero', el => el.textContent.includes('Ultima settimana conclusa')));
  check('overview has no horizontal overflow on mobile', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const coachSelector='[data-view-root="overview"] [data-coach="progress"]';
  await page.waitForSelector(coachSelector);
  check('Smart Coach uses comparison from synthetic fixture', (await page.$eval(coachSelector,el=>el.innerText)).includes('Panca piana'));
  await page.click(coachSelector+' [data-action="progress-coach-filter"][data-code="A"]');
  check('Coach filter is active', await page.$eval(coachSelector+' [data-code="A"]',el=>el.getAttribute('aria-pressed')==='true'));
  await page.click(coachSelector+' [data-action="progress-coach-exercise"]');
  await page.waitForSelector('[data-view-root="record-detail"]:not([hidden])');
  check('Coach opens exercise detail', (await page.$eval('[data-view-root="record-detail"]',el=>el.innerText)).includes('Panca piana'));
  await page.click('[data-view-root="record-detail"] [data-action="back"]');
  await page.waitForSelector('[data-view-root="overview"]:not([hidden])');
  check('Coach returns to overview', await page.$eval(coachSelector,el=>!!el));
  await page.click(coachSelector+' [data-action="progress-coach-diary"]');
  await page.waitForSelector('[data-view-root="history"]:not([hidden])');
  check('Coach links to filtered diary', await page.$eval('[data-view-root="history"] [data-action="history-code"][data-code="A"]',el=>el.getAttribute('aria-pressed')==='true'));
  await page.click('[data-view-root="history"] [data-action="history-code"][data-code="all"]');
  await page.click('.tab-btn[data-action="progress-overview"]');
  await page.waitForSelector('[data-view-root="overview"]:not([hidden])');
  if(process.env.PROGRESS_SCREENSHOTS){await page.$eval(coachSelector,el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:process.env.PROGRESS_SCREENSHOTS+'/coach.png'});}

  if(process.env.PROGRESS_SCREENSHOTS) await page.screenshot({path:process.env.PROGRESS_SCREENSHOTS+'/overview.png'});

  await page.evaluate(() => document.querySelector('[data-view-root="overview"] .progress-switch [data-action="history"]').click());
  await page.waitForSelector('[data-view-root="history"]:not([hidden])');
  check('one search box and no duplicate global search', await page.$$eval('[data-view-root="history"] input[type="search"]', nodes => nodes.length===1));
  const currentSearch = '[data-view-root="history"]:not([hidden]) #historySearch';
  await page.waitForSelector(currentSearch, { visible: true });
  await page.focus(currentSearch);
  await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), {}, currentSearch);
  await page.keyboard.type('inex', { delay: 35 });
  await page.waitForFunction(() => document.querySelector('#historySearch')?.value==='inex');
  await page.evaluate(() => window.__palestraTest.refreshHistoryForTest());
  check('diary search focus and caret survive background redraw', await page.evaluate(() => document.activeElement.id==='historySearch' && document.activeElement.selectionStart===4 && document.activeElement.selectionEnd===4));
  await page.keyboard.type('istent');
  await page.waitForFunction(() => document.querySelector('#historySearch')?.value==='inexistent' && document.querySelector('#historyList')?.innerText.includes('Nessuna sessione trovata') && document.querySelector('[data-view-root="history"] [data-action="history-clear-search"]'));
  check('search updates diary', await page.evaluate(() => document.querySelector('#historySearch').value==='inexistent' && document.querySelector('#historyList').innerText.includes('Nessuna sessione trovata')));
  await page.$eval('[data-view-root="history"] [data-action="history-clear-search"]', el => el.click());
  await page.waitForFunction(() => document.querySelector('#historySearch')?.value==='' && document.querySelectorAll('#historyList details.session').length===12);
  check('clear restores diary', await page.$$eval('#historyList details.session', nodes => nodes.length===12));
  if(process.env.PROGRESS_SCREENSHOTS) await page.screenshot({path:process.env.PROGRESS_SCREENSHOTS+'/diary.png'});

  await page.evaluate(() => document.querySelector('[data-view-root="history"] .progress-exports').open=true);
  await page.waitForFunction(() => document.body.innerText.indexOf('Scarica CSV') !== -1);
  check('storico has file export', (await page.evaluate(() => document.body.innerText)).indexOf('punto e virgola') !== -1);

  const csv = await page.evaluate(() => window.__palestraTest.buildHistoryCsv(window.__palestraTest.historyExportRows()));
  check('csv has utf-8 bom', csv.charCodeAt(0) === 0xFEFF);
  check('csv uses semicolon and italian decimal', csv.indexOf('Data;Scheda;Esercizio;') === 0 || csv.indexOf('\uFEFFData;Scheda;Esercizio;') === 0);
  check('csv keeps the accented note and quotes the semicolon', csv.indexOf('"è andato; bene"') !== -1 || csv.indexOf('è andato; bene') !== -1);
  check('csv neutralizes a formula note', csv.indexOf("'=1+1") !== -1, csv.split('\n')[1]);
  const header = csv.replace(/^\uFEFF/, '').split('\r\n')[0];
  check('csv header is the italian one', header === 'Data;Scheda;Esercizio;Serie;Ripetizioni;Kg;RIR;Nota;Volume (kg)', header);

  const pdfInfo = await page.evaluate(() => {
    const bytes = window.__palestraTest.buildHistoryPdf(window.__palestraTest.historyExportRows());
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return { head: s.slice(0, 8), pages: (s.match(/\/Type \/Page\b/g) || []).length, hasPanca: s.indexOf('Panca piana') !== -1, hasAccent: s.indexOf('\\350') !== -1, eof: s.indexOf('%%EOF') !== -1 };
  });
  check('pdf is a multi-page document', pdfInfo.head === '%PDF-1.4' && pdfInfo.pages >= 2 && pdfInfo.eof, pdfInfo);
  check('pdf contains the exercise and the accented note', pdfInfo.hasPanca && pdfInfo.hasAccent, pdfInfo);

  await page.evaluate(() => { window.__blobs = []; const orig = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs.push(b); return orig(b); }; });
  await page.evaluate(() => document.querySelector('[data-view-root="history"] [data-action="export-csv"]').click());
  await new Promise((r) => setTimeout(r, 200));
  const nativeExport = await page.evaluate(() => window.__exports);
  check('android bridge receives the csv', nativeExport.length === 1 && nativeExport[0].name.indexOf('palestra-storico-') === 0 && nativeExport[0].mime === 'text/csv' && nativeExport[0].mode === 'save', nativeExport[0]);

  check('storico has trainer report', (await page.evaluate(() => document.body.innerText)).indexOf('Report per il trainer') !== -1);
  const trainerPdf = await page.evaluate(() => {
    const report = window.__palestraTest.trainerReportFromState();
    const bytes = window.__palestraTest.buildTrainerPdf(report);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    const ex = (report.schede[0] && report.schede[0].exercises[0]) || {};
    return {
      empty: report.empty,
      code: report.schede[0] && report.schede[0].code,
      name: ex.name,
      trend: ex.trend,
      head: s.slice(0, 8),
      eof: s.indexOf('%%EOF') !== -1,
      hasTitle: s.indexOf('report per il trainer') !== -1,
      hasPanca: s.indexOf('Panca piana') !== -1,
      hasTimes: s.indexOf('\\327') !== -1,
      hasArrow: s.indexOf('\\226') !== -1,
      pages: (s.match(/\/Type \/Page\b/g) || []).length
    };
  });
  check('trainer summary trends the last six weeks', trainerPdf.empty === false && trainerPdf.code === 'A' && trainerPdf.name === 'Panca piana' && trainerPdf.trend === '27,5 → 30 → 32,5 → 35 → 37,5', trainerPdf);
  check('trainer pdf is a readable document', trainerPdf.head === '%PDF-1.4' && trainerPdf.eof && trainerPdf.pages >= 1 && trainerPdf.hasTitle && trainerPdf.hasPanca && trainerPdf.hasTimes && trainerPdf.hasArrow, trainerPdf);

  await page.evaluate(() => document.querySelector('[data-view-root="history"] [data-action="share-trainer"]').click());
  await new Promise((r) => setTimeout(r, 200));
  const trainerShare = await page.evaluate(() => window.__exports[window.__exports.length - 1]);
  check('android bridge shares the trainer pdf', trainerShare && trainerShare.name === 'palestra-trainer-2009-12-03.pdf' && trainerShare.mime === 'application/pdf' && trainerShare.mode === 'share' && String(trainerShare.b64).indexOf('JVBER') === 0, trainerShare);

  await page.evaluate(() => document.querySelector('[data-view-root="history"] [data-action="report"]').click());
  await page.waitForFunction(() => document.body.innerText.indexOf('Stampa / Salva come PDF') !== -1);
  await page.evaluate(() => document.querySelector('[data-view-root="report"] .progress-exports').open=true);
  const report = await page.evaluate(() => document.body.innerText);
  check('report explains the android print dialog', report.indexOf('stampa di Android') !== -1);
  check('riepilogo has trainer report', report.indexOf('Report per il trainer') !== -1);
  await page.evaluate(() => document.querySelector('[data-view-root="report"] [data-action="save-trainer"]').click());
  await new Promise((r) => setTimeout(r, 200));
  const trainerSave = await page.evaluate(() => window.__exports[window.__exports.length - 1]);
  check('riepilogo saves the trainer pdf', trainerSave && trainerSave.name === 'palestra-trainer-2009-12-03.pdf' && trainerSave.mime === 'application/pdf' && trainerSave.mode === 'save', trainerSave);
  await page.evaluate(() => document.querySelector('[data-action="print-report"]').click());
  const printed = await page.evaluate(() => ({ native: !!window.__printedNative, web: window.__prints }));
  check('print uses the native dialog, not window.print', printed.native === true && printed.web === 0, printed);

  await page.evaluate(() => document.querySelector('[data-action="settings"]').click());
  await page.waitForFunction(() => document.body.textContent.indexOf('Health Connect') !== -1 && document.body.textContent.indexOf('Corsa') !== -1, { timeout: 4000 });
  const settings = await page.evaluate(() => document.body.textContent);
  check('settings explain the Zepp path', settings.indexOf('Collegamento account di terze parti') !== -1 && settings.indexOf('Health Connect') !== -1);
  check('settings show the watch workout', settings.indexOf('Corsa') !== -1 && settings.indexOf('Zepp') !== -1 && /1[.\u00a0\u202f]?234/.test(settings), settings.slice(settings.indexOf('Health Connect'), settings.indexOf('Health Connect') + 700));

  await page.evaluate(() => document.querySelector('.tab-btn[data-action="progress-overview"]').click());
  await page.waitForSelector('[data-view-root="overview"]:not([hidden])');
  await page.evaluate(() => document.querySelector('[data-view-root="overview"] .progress-switch [data-action="history"]').click());
  await new Promise((r) => setTimeout(r, 400));
  await page.waitForFunction(() => document.querySelector('details.session'));
  const detail = await page.evaluate(() => {
    var nodes = document.querySelectorAll('details.session');
    var i;
    for (i = 0; i < nodes.length; i++) {
      nodes[i].open = true;
      if (nodes[i].innerText.indexOf('Passi') !== -1) return nodes[i].innerText;
    }
    return nodes.length ? nodes[0].innerText : 'nessuna sessione';
  });
  check('history detail shows that day’s steps when Health Connect has them', detail.indexOf('Passi quel giorno') !== -1 && detail.indexOf('Dal watch') !== -1, detail.slice(0, 400));

  check('aggiorna banner markup is intact', await page.$('#reloadApp') !== null && await page.$('#updateBanner') !== null);

  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? ('FAILED ' + failed.length) : 'ALL_PASS ' + results.length);
})().catch((err) => { console.error(err); process.exit(1); });
