const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const SW_UPDATE_ERROR = "Failed to update a ServiceWorker for scope ('https://chrisquire80.github.io/palestra/') with script ('https://chrisquire80.github.io/palestra/sw.js'): An unknown error occurred when fetching the script.";

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function assertSource() {
  const html = read('index.html');
  const sw = read('sw.js');
  const ver = (sw.match(/APP_VERSION\s*=\s*['"](v[\d.]+)['"]/) || [])[1];
  assert.ok(ver, 'sw.js must declare APP_VERSION');
  assert.ok(sw.includes("const CACHE = 'palestra-shell-" + ver + "'"), 'CACHE must follow APP_VERSION');
  assert.ok(html.includes('<span class="ver">' + ver + '</span>'), 'header version must match sw.js');
  assert.ok(html.includes('?v=' + ver.slice(1)), 'asset query params must match the patch');
  assert.strictEqual((html.match(/\?v=3\.42\.0/g) || []).length, 0, 'stale ?v=3.42.0 left in index.html');

  const updateCalls = html.match(/\.update\(\)/g) || [];
  assert.strictEqual(updateCalls.length, 1, 'only safeSwUpdate may call registration.update(), found ' + updateCalls.length);
  assert.ok(html.includes('function safeSwUpdate(reg)'), 'safeSwUpdate helper missing');
  assert.ok(html.indexOf('pending = reg.update()') !== -1, 'safeSwUpdate must call reg.update()');
  assert.ok(html.includes('navigator.onLine === false'), 'safeSwUpdate must skip while offline');
  const uses = html.match(/safeSwUpdate\(reg\)/g) || [];
  assert.ok(uses.length >= 2, 'register callback and the 15-minute interval must both use safeSwUpdate');
  assert.ok(!/reg\.update\(\)/.test(html.replace(/function safeSwUpdate\(reg\) \{[\s\S]*?\n    \}/, '')), 'bare reg.update() left outside safeSwUpdate');

  const handler = html.slice(html.indexOf('unhandledrejection'), html.indexOf('unhandledrejection') + 700);
  assert.ok(/\/ServiceWorker\|sw\\\.js\//.test(handler), 'unhandledrejection must ignore ServiceWorker and sw.js');
  assert.ok(handler.includes('showErrorToast(reason)'), 'other unhandled rejections must still toast');

  const assetDir = path.join(ROOT, 'assets');
  fs.readdirSync(assetDir).filter((name) => name.endsWith('.js')).forEach((name) => {
    const src = fs.readFileSync(path.join(assetDir, name), 'utf8');
    assert.ok(!/\.update\(\)/.test(src), name + ' must not call registration.update()');
  });
  console.log('PASS source: safeSwUpdate, handler filter, version ' + ver);
  return ver;
}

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
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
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
    workouts: [{
      code: 'A',
      name: 'Spinta',
      focus: 'Petto',
      exercises: [{ name: 'Panca piana', muscle: 'Petto', kind: 'strength', sets: [{ kg: '80', reps: '8', rir: '2', note: '' }] }]
    }],
    recent: [],
    weights: [],
    records: [],
    meals: {},
    reminders: {}
  };
}

async function run() {
  const ver = assertSource();
  const { srv, port } = await startServer();
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  const pageErrors = [];
  const debugLogs = [];
  const debugReads = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err)));
    page.on('console', (msg) => {
      if (msg.type() !== 'debug' && msg.type() !== 'verbose') return;
      debugLogs.push(msg.text());
      debugReads.push(Promise.all(msg.args().map(arg =>
        arg.evaluate(value => value && typeof value.message === 'string' ? value.message : String(value))
          .catch(() => '')
      )).then(parts => debugLogs.push(parts.join(' '))));
    });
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

    await page.evaluateOnNewDocument((swMsg, seenVer) => {
      window.__swUpdateCalls = 0;
      sessionStorage.setItem('palestra-test', '1');
      localStorage.setItem('palestra-token', 'fake0123456789abcdef0123456789ab');
      localStorage.setItem('palestra-theme', 'light');
      localStorage.setItem('palestra-seen-version', seenVer);
      const reg = {
        scope: location.origin + '/',
        installing: null,
        waiting: null,
        active: null,
        update: function () {
          window.__swUpdateCalls++;
          return Promise.reject(new Error(swMsg));
        },
        addEventListener: function () {},
        removeEventListener: function () {}
      };
      const container = {
        controller: null,
        ready: Promise.resolve(reg),
        register: function () { return Promise.resolve(reg); },
        getRegistration: function () { return Promise.resolve(reg); },
        addEventListener: function () {},
        removeEventListener: function () {}
      };
      Object.defineProperty(Navigator.prototype, 'serviceWorker', {
        configurable: true,
        get: function () { return container; }
      });
    }, SW_UPDATE_ERROR, ver);

    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'load', timeout: 25000 });
    await page.waitForFunction(() => window.__swUpdateCalls >= 1, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));

    const afterRegister = await page.evaluate(() => ({
      calls: window.__swUpdateCalls,
      hidden: document.getElementById('errorToast').hidden,
      text: document.getElementById('errorToastText').textContent,
      ver: (document.querySelector('h1 .ver') || {}).textContent || ''
    }));
    assert.ok(afterRegister.calls >= 1, 'registration must call reg.update()');
    assert.strictEqual(afterRegister.hidden, true, 'rejected reg.update() must not show the toast: ' + afterRegister.text);
    assert.ok(!/ServiceWorker|sw\.js/.test(afterRegister.text), afterRegister.text);
    assert.strictEqual(afterRegister.ver, ver, 'banner');
    await Promise.all(debugReads);
    assert.ok(debugLogs.some((line) => /ServiceWorker/.test(line)), 'caught update() must be console.debug only, got: ' + debugLogs.join(' | '));
    assert.ok(!pageErrors.some((msg) => /ServiceWorker|sw\.js/.test(msg)), 'update() rejection leaked as uncaught: ' + pageErrors.join(' | '));
    console.log('PASS rejected reg.update() during register does not show the error toast');
    // The Settings button uses the same safe update path, with visible feedback.
    await page.evaluate(() => document.querySelector('.tab-btn[data-action="settings"]').click());
    await page.waitForSelector('.update-card [data-action="web-check-now"]');
    await page.evaluate(() => document.querySelector('.update-card [data-action="web-check-now"]').click());
    await page.waitForFunction(() => document.querySelector('.update-status.is-error'));
    assert.strictEqual(await page.$eval('#errorToast', el => el.hidden), true, 'manual update error must not toast');
    assert.ok(await page.$eval('.update-status', el => el.textContent.includes('Impossibile controllare')));
    await page.evaluate(() => {
      const reg = swReg;
      const previousUpdate = reg.update;
      reg.update = () => Promise.resolve();
      document.querySelector('.update-card [data-action="web-check-now"]').click();
      reg.update = previousUpdate;
    });
    await page.waitForFunction(() => document.querySelector('.update-status').textContent.includes('Nessun aggiornamento web in attesa'));
    console.log('PASS manual update feedback for rejected and successful checks without error toast');

    const cases = await page.evaluate((swMsg) => {
      const toast = document.getElementById('errorToast');
      const label = document.getElementById('errorToastText');
      function reset() { toast.hidden = true; label.textContent = ''; }
      function fire(reason) {
        window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', {
          promise: Promise.resolve(),
          reason: reason
        }));
        const snap = { hidden: toast.hidden, text: label.textContent };
        reset();
        return snap;
      }

      let offlineCalls = 0;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return false; } });
      safeSwUpdate({
        update: function () {
          offlineCalls++;
          return Promise.reject(new Error(swMsg));
        }
      });
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return true; } });

      let directCalls = 0;
      safeSwUpdate({
        update: function () {
          directCalls++;
          return Promise.reject(new Error(swMsg));
        }
      });
      const afterDirect = { hidden: toast.hidden, text: label.textContent };

      return {
        offlineCalls: offlineCalls,
        directCalls: directCalls,
        afterDirect: afterDirect,
        afterSw: fire(new Error(swMsg)),
        afterString: fire('network blip fetching sw.js'),
        afterOther: fire(new Error('Salvataggio scheda fallito'))
      };
    }, SW_UPDATE_ERROR);

    assert.strictEqual(cases.offlineCalls, 0, 'safeSwUpdate must not call update() while offline');
    assert.strictEqual(cases.directCalls, 1, 'safeSwUpdate must call update() while online');
    assert.strictEqual(cases.afterDirect.hidden, true, 'caught update rejection must not toast: ' + cases.afterDirect.text);
    assert.strictEqual(cases.afterSw.hidden, true, 'safety net must ignore ServiceWorker rejections: ' + cases.afterSw.text);
    assert.strictEqual(cases.afterString.hidden, true, 'safety net must ignore sw.js string rejections: ' + cases.afterString.text);
    assert.strictEqual(cases.afterOther.hidden, false, 'other unhandled rejections must still show the toast');
    assert.ok(cases.afterOther.text.indexOf('Salvataggio scheda fallito') !== -1, cases.afterOther.text);
    console.log('PASS offline skip, safety net, and other errors still toast');

    const unexpected = pageErrors.filter((msg) => !/ServiceWorker|sw\.js/.test(msg));
    assert.deepStrictEqual(unexpected, [], 'unexpected page errors');
  } finally {
    await browser.close();
    srv.close();
  }
}

run().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
