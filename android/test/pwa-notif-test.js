const puppeteer = require('/workspace/palestra-v310/node/node_modules/puppeteer-core');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8771/index.html';
const OUT = '/workspace/palestra-v3121/shots';
const STATE = JSON.parse(fs.readFileSync('/workspace/palestra-v310/state.json', 'utf8'));
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(n, ok, i) { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (i !== undefined ? ' ' + JSON.stringify(i) : '')); }
async function open(browser, theme, info) {
  const page = await browser.newPage(); const errs = []; page.errs = errs;
  page.on('pageerror', e => errs.push(e.message));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on('request', r => {
    const u = r.url();
    if (u.startsWith('http://localhost')) return r.continue();
    if (/script\.google/.test(u)) return r.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.assign({ ok: true }, STATE)) });
    r.abort();
  });
  await page.evaluateOnNewDocument((th, info) => {
    sessionStorage.setItem('palestra-test', '1'); localStorage.setItem('palestra-token', 'fake0123456789abcdef0123456789ab'); localStorage.setItem('palestra-theme', th);
    window.__c = [];
    const nat = { running: false, endAt: 0, total: 0, label: '', updatedAt: 0, done: false };
    window.PalestraNative = {
      version: () => 2, startRest: (e, t, l) => { window.__c.push(['start', l]); Object.assign(nat, { running: true, endAt: e, total: t, label: l, updatedAt: Date.now() }); },
      adjustRest() {}, stopRest() { window.__c.push(['stop']); nat.running = false; }, getRest: () => JSON.stringify(nat), playSound() {}, setTheme() {},
      notifStatus: () => JSON.stringify(window.__info), fixNotifications: () => window.__c.push(['fix']),
      testCountdown: () => { window.__c.push(['test']); Object.assign(nat, { running: true, endAt: Date.now() + 20000, total: 20, label: 'Prova', updatedAt: Date.now() }); }
    };
    window.__info = info;
  }, theme, info);
  await page.goto(BASE, { waitUntil: 'load' }); await sleep(1200);
  return page;
}
const vis = (p, id) => p.evaluate(i => { const e = document.getElementById(i); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; }, id);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
  for (const theme of ['dark', 'light']) {
    const T = theme + ': ';
    let p = await open(browser, theme, { enabled: true, perm: 'granted', channel: true, lock: 'on' });
    check(T + 'tutto ok -> nessun avviso', !(await vis(p, 'nativeNotifBanner')));
    await p.evaluate(() => window.__palestraTest.startRest({ ex: 'Panca', set: 1 })); await sleep(300);
    check(T + 'startRest chiama il ponte', await p.evaluate(() => window.__c.some(c => c[0] === 'start')));
    check(T + 'ancora nessun avviso', !(await vis(p, 'nativeNotifBanner')));
    await p.evaluate(() => document.querySelector('[data-action="settings"]').click()); await sleep(400);
    const t = await p.evaluate(() => document.body.innerText);
    check(T + 'impostazioni: stato + prova', /Notifiche del conto alla rovescia: attive/.test(t) && /Prova sul blocco schermo/.test(t));
    await p.screenshot({ path: `${OUT}/notif-settings-${theme}.png` });
    await p.evaluate(() => document.querySelector('[data-action="native-test-countdown"]').click()); await sleep(600);
    check(T + 'prova -> testCountdown nativo', await p.evaluate(() => window.__c.some(c => c[0] === 'test')));
    check(T + 'nessun errore JS', p.errs.length === 0, p.errs);
    await p.close();
    for (const [name, info, re] of [['notifiche spente', { enabled: false, perm: 'denied', channel: true, lock: 'on' }, /notifiche di Palestra sono spente/], ['canale spento', { enabled: true, perm: 'granted', channel: false, lock: 'on' }, /canale/], ['blocco schermo spento', { enabled: true, perm: 'granted', channel: true, lock: 'off' }, /blocco schermo/]]) {
      p = await open(browser, theme, info);
      await p.evaluate(() => window.__palestraTest.startRest({ ex: 'Panca', set: 1 })); await sleep(300);
      const shown = await vis(p, 'nativeNotifBanner');
      const txt = await p.evaluate(() => document.getElementById('nativeNotifText').textContent);
      check(T + name + ' -> avviso', shown && re.test(txt), txt);
      if (name === 'canale spento') await p.screenshot({ path: `${OUT}/notif-banner-${theme}.png` });
      await p.click('[data-action="native-notif-fix"]'); await sleep(200);
      check(T + name + ' -> Sistema apre le impostazioni', await p.evaluate(() => window.__c.some(c => c[0] === 'fix')));
      await p.close();
    }
  }
  await browser.close();
  console.log(results.every(Boolean) ? 'ALL PASS ' + results.length : 'FAILED');
})();
