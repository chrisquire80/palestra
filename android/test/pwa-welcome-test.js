const puppeteer = require('/workspace/palestra-v310/node/node_modules/puppeteer-core');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8771/index.html';
const OUT = '/workspace/palestra-v3121/shots';
const STATE = JSON.parse(fs.readFileSync('/workspace/palestra-v310/state.json', 'utf8'));
const GOOD = 'fake' + 'a1b2c3d4'.repeat(8);   // finto, 36 car.
const BAD = 'fake' + 'ffffffff'.repeat(8);
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(n, ok, i) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (i !== undefined ? ' ' + JSON.stringify(i) : '')); }
const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

async function open(browser, theme, o) {
  o = o || {};
  const page = await browser.newPage();
  const logs = [];
  page.on('console', m => logs.push(m.text()));
  page.on('pageerror', e => logs.push('ERR ' + e.message));
  page.logs = logs;
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (u.startsWith('http://localhost')) return r.continue();
    if (/script\.google(usercontent)?\.com/.test(u)) {
      let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
      const body = b.token === GOOD && b.action === 'getState' ? Object.assign({ ok: true }, STATE) : { ok: false, error: 'Non autorizzato.' };
      return r.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    }
    r.abort();
  });
  await page.evaluateOnNewDocument((th, o) => {
    sessionStorage.setItem('palestra-test', '1');
    if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); localStorage.clear(); }
    localStorage.setItem('palestra-theme', th);
    if (o.clip !== undefined) window.PalestraNative = { version: () => 1, readClipboard: () => o.clip, startRest() {}, adjustRest() {}, stopRest() {}, getRest: () => '{}', playSound() {}, setTheme() {} };
  }, theme, o);
  await page.goto(BASE + (o.hash || ''), { waitUntil: 'load' });
  await sleep(900);
  return page;
}
const txt = p => p.evaluate(() => document.body.innerText);
const tok = p => p.evaluate(() => localStorage.getItem('palestra-token'));
const view = p => p.evaluate(() => { const r = [...document.querySelectorAll('[data-view-root]')].find(e => !e.hidden); return r ? r.getAttribute('data-view-root') : null; });
const leaks = p => p.logs.some(l => l.includes(GOOD) || l.includes(BAD));

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox'] });
  for (const theme of ['dark', 'light']) {
    console.log('--- ' + theme);
    // 1 welcome senza token
    let p = await open(browser, theme, { clip: 'x' });
    let t = await txt(p);
    check(theme + ' welcome visibile', (await view(p)) === 'welcome' && /Benvenuto in Palestra/.test(t));
    check(theme + ' niente "Qualcosa non ha risposto"', !/Qualcosa non ha risposto/.test(t));
    const ui = await p.evaluate(() => {
      const q = s => document.querySelector(s);
      const cs = (e, k) => getComputedStyle(e)[k];
      const a = q('a.cfg-btn'), b = q('[data-action="cfg-paste"]');
      const parse = c => c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
      return {
        tabbar: cs(q('.tabbar'), 'display'), href: a.getAttribute('href').startsWith('https://docs.google.com/spreadsheets/d/'), target: a.target,
        aH: a.getBoundingClientRect().height, bH: b.getBoundingClientRect().height,
        aFg: parse(cs(a, 'color')), aBg: parse(cs(document.body, 'backgroundColor')), bFg: parse(cs(b, 'color')), bBg: parse(cs(b, 'backgroundColor')),
        font: cs(document.body, 'fontFamily').slice(0, 20), scrollW: document.documentElement.scrollWidth
      };
    });
    check(theme + ' tabbar nascosta, link foglio, bottoni >=44px, no overflow', ui.tabbar === 'none' && ui.href && ui.target === '_blank' && ui.aH >= 44 && ui.bH >= 44 && ui.scrollW <= 390, ui);
    const r1 = ratio(ui.bFg, ui.bBg), r2 = ratio(ui.aFg, ui.aBg);
    check(theme + ' contrasto AA bottoni', r1 >= 4.5 && r2 >= 4.5, { primary: r1.toFixed(2), secondary: r2.toFixed(2) });
    await p.screenshot({ path: `${OUT}/welcome-${theme}.png` });
    await p.close();

    // 2 incolla dagli appunti (ponte nativo) con link valido
    p = await open(browser, theme, { clip: 'https://chrisquire80.github.io/palestra/#t=' + GOOD });
    await p.click('[data-action="cfg-paste"]'); await sleep(900);
    check(theme + ' clipboard link valido -> scheda', (await view(p)) === 'editor' && (await tok(p)) === GOOD);
    check(theme + ' nessun token nei log', !leaks(p));
    await p.screenshot({ path: `${OUT}/after-paste-${theme}.png` });
    await p.close();

    // 3 clipboard con testo sbagliato
    p = await open(browser, theme, { clip: 'ciao, non e un link' });
    await p.click('[data-action="cfg-paste"]'); await sleep(500);
    t = await txt(p);
    check(theme + ' clipboard sbagliata -> messaggio, nessun token', (await view(p)) === 'welcome' && /non sembra il link/.test(t) && !(await tok(p)));
    await p.screenshot({ path: `${OUT}/msg-bad-${theme}.png` });
    await p.close();

    // 3b clipboard vuota
    p = await open(browser, theme, { clip: '' });
    await p.click('[data-action="cfg-paste"]'); await sleep(400);
    check(theme + ' clipboard vuota -> messaggio', /appunti sono vuoti/.test(await txt(p)));
    await p.close();

    // 3c ponte: appunti con altro contenuto
    p = await open(browser, theme, { clip: '@nomatch' });
    await p.click('[data-action="cfg-paste"]'); await sleep(400);
    check(theme + ' appunti con altro contenuto -> messaggio', /qualcos’altro/.test(await txt(p)) && !(await tok(p)));
    await p.close();

    // 4 token rifiutato dal server
    p = await open(browser, theme, { clip: 'https://chrisquire80.github.io/palestra/#t=' + BAD });
    await p.click('[data-action="cfg-paste"]'); await sleep(1000);
    t = await txt(p);
    check(theme + ' token rifiutato -> welcome + messaggio + token rimosso', (await view(p)) === 'welcome' && /non è valido/.test(t) && !(await tok(p)), { v: await view(p) });
    check(theme + ' nessun token nei log (rifiutato)', !leaks(p));
    await p.close();

    // 5 campo incolla a mano (senza ponte)
    p = await open(browser, theme, {});
    await p.evaluate(() => { document.querySelector('.welcome details').open = true; });
    await p.type('#cfgLink', 'Apri: https://chrisquire80.github.io/palestra/#t=' + GOOD + ' grazie');
    await p.click('[data-action="cfg-use"]'); await sleep(900);
    check(theme + ' campo manuale -> scheda', (await view(p)) === 'editor' && (await tok(p)) === GOOD);
    await p.close();

    // 6 codice nudo
    p = await open(browser, theme, {});
    await p.evaluate(() => { document.querySelector('.welcome details').open = true; });
    await p.type('#cfgLink', GOOD);
    await p.click('[data-action="cfg-use"]'); await sleep(900);
    check(theme + ' codice nudo accettato', (await view(p)) === 'editor');
    await p.close();

    // 7 hashchange con app gia aperta (Condividi / link mentre e aperta)
    p = await open(browser, theme, {});
    await p.evaluate(g => { location.hash = '#t=' + g; }, GOOD); await sleep(1000);
    check(theme + ' hashchange -> configura senza ricaricare', (await view(p)) === 'editor' && (await tok(p)) === GOOD && !(await p.evaluate(() => location.hash)));
    await p.close();

    // 8 apertura diretta con #t= (regressione)
    p = await open(browser, theme, { hash: '#t=' + GOOD });
    check(theme + ' apertura diretta con #t=', (await view(p)) === 'editor' && (await tok(p)) === GOOD);
    check(theme + ' nessun errore JS', !p.logs.some(l => /^ERR /.test(l)), p.logs.filter(l => /^ERR /.test(l)));
    await p.close();
  }
  await browser.close();
  const bad = results.filter(r => !r.ok);
  console.log(bad.length ? 'FAILED ' + bad.length : 'ALL PASS ' + results.length);
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
