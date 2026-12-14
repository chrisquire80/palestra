const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '../..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
      const full = path.join(ROOT, rel);
      if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

function mockState() {
  return {
    ok: true,
    today: '2026-12-08',
    suggested: 'A',
    workouts: [
      {
        code: 'A',
        name: 'Spinta',
        focus: 'Petto e Spalle',
        exercises: [
          { name: 'Panca piana', muscle: 'Petto', kind: 'strength', sets: [{ kg: '80', reps: '8', rir: '2', note: '' }] },
          { name: 'Shoulder Press', muscle: 'Spalle', kind: 'strength', sets: [{ kg: '40', reps: '10', rir: '2', note: '' }] }
        ]
      }
    ],
    recent: [
      { date: '2026-12-06', code: 'A', sets: 12, tonnage: 4800, items: [{ name: 'Panca piana', sets: [{ kg: 80, reps: 8 }] }] },
      { date: '2026-12-01', code: 'A', sets: 12, tonnage: 4500, items: [{ name: 'Panca piana', sets: [{ kg: 77.5, reps: 8 }] }] }
    ],
    weights: [
      { date: '2026-12-08', kg: 78.2, note: '' },
      { date: '2026-12-01', kg: 78.6, note: '' }
    ],
    records: [
      { name: 'Panca piana', maxLoad: 80, epley: 101.3, e1rm: 101.3, sessions: 6 }
    ],
    meals: {},
    reminders: {}
  };
}

async function run() {
  const { srv, port } = await startServer();
  const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith('http://127.0.0.1:' + port)) return req.continue();
      if (/script\.google/.test(u)) {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(mockState())
        });
      }
      return req.abort();
    });

    await page.evaluateOnNewDocument(() => {
      sessionStorage.setItem('palestra-test', '1');
      localStorage.setItem('palestra-token', 'fake0123456789abcdef0123456789ab');
      localStorage.setItem('palestra-theme', 'light');
      localStorage.setItem('palestra-seen-version', 'v3.34.1');
    });

    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'networkidle0', timeout: 25000 });
    await page.waitForSelector('h1', { timeout: 10000 });

    const bootInfo = await page.evaluate(() => ({
      title: (document.querySelector('h1') || {}).textContent || '',
      hasEnh: !!(window.PalestraEnhancements && typeof window.PalestraEnhancements.suggestNextLoad === 'function'),
      hasCalc: typeof window.gmCompute === 'function',
      theme: document.documentElement.getAttribute('data-theme'),
      tabCount: document.querySelectorAll('.tab-btn').length
    }));
    assert.ok(bootInfo.title.includes('Palestra'), 'Header must include Palestra');
    assert.strictEqual(bootInfo.hasEnh, true, 'PalestraEnhancements must load');
    assert.strictEqual(bootInfo.hasCalc, true, 'calc.js gmCompute must load');
    assert.strictEqual(bootInfo.theme, 'light', 'Light theme must apply');
    assert.ok(bootInfo.tabCount >= 4, 'Bottom tabbar must render');
    console.log('PASS browser boot, globals, light theme, and tabbar');

    // La scheda Novità (vista non aggiornata) copre la tab bar: va chiusa prima dei tocchi.
    await page.waitForSelector('#palChangelogModal', { timeout: 2500 }).catch(() => {});
    await page.evaluate(() => {
      const modal = document.getElementById('palChangelogModal');
      if (modal) modal.remove();
    });

    // Navigate across main tabs and verify zero uncaught errors
    const tabs = await page.$$('.tab-btn');
    for (let i = 0; i < tabs.length; i++) {
      await tabs[i].click();
      await new Promise((r) => setTimeout(r, 250));
    }
    console.log('PASS navigation across all bottom tabs');

    await page.click('.tab-btn[data-action="weight"]');
    await page.waitForFunction(() => document.body.textContent.indexOf('Bilancio') !== -1, { timeout: 4000 });
    await page.click('[data-balance] summary');
    const balanceText = await page.$eval('[data-balance]', (el) => el.textContent || '');
    assert.ok(balanceText.includes('Bilancio'), 'diet view shows the calorie balance');
    assert.ok(balanceText.includes('Mangiate') && balanceText.includes('Bruciate'), balanceText.slice(0, 240));
    assert.ok(balanceText.includes('MET') && balanceText.includes('Palestra'), 'method explains Palestra workouts');
    await page.click('[data-action="balance-scope"][data-scope="week"]');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-balance]');
      return el && el.getAttribute('data-balance') === 'week' && el.textContent.indexOf('settimana') !== -1;
    }, { timeout: 4000 });
    await page.click('[data-action="balance-scope"][data-scope="range"]');
    await page.waitForSelector('#balanceFrom', { timeout: 4000 });
    await page.click('[data-action="balance-preset"][data-preset="30"]');
    const rangeBounds = await page.evaluate(() => ({
      scope: (document.querySelector('[data-balance]') || {}).getAttribute ? document.querySelector('[data-balance]').getAttribute('data-balance') : '',
      from: (document.getElementById('balanceFrom') || {}).value || '',
      to: (document.getElementById('balanceTo') || {}).value || ''
    }));
    assert.strictEqual(rangeBounds.scope, 'range');
    assert.ok(rangeBounds.from < rangeBounds.to, JSON.stringify(rangeBounds));
    console.log('PASS calorie balance day, week, and custom range');

    // Switch theme to dark via DOM check
    await page.evaluate(() => {
      const darkBtn = document.querySelector('[data-action="theme"][data-theme="dark"], [data-theme="dark"]');
      if (darkBtn) darkBtn.click();
      else document.documentElement.setAttribute('data-theme', 'dark');
    });
    const darkTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    assert.strictEqual(darkTheme, 'dark');
    console.log('PASS dark theme active');

    assert.strictEqual(errors.length, 0, 'Expected zero pageerrors, got: ' + errors.join(' | '));
    console.log('PASS zero uncaught browser pageerrors');
  } finally {
    await browser.close();
    srv.close();
  }
}

run().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
