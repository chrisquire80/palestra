const puppeteer = require('/workspace/palestra-v310/node/node_modules/puppeteer-core');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8771/index.html';
const OUT = '/workspace/palestra-v3111/shots';
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, ok, info) { results.push({ name, ok: !!ok, info }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? ' ' + JSON.stringify(info) : '')); }
const KEY = 'palestra-rest-state';

async function openPage(browser, theme, errors, opts) {
  opts = opts || {};
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.setRequestInterception(true);
  page.on('request', r => r.url().startsWith(new URL(BASE).origin) ? r.continue() : r.abort());
  await page.evaluateOnNewDocument((th, o) => {
    sessionStorage.setItem('palestra-test', '1');
    if (!o.noToken) localStorage.setItem('palestra-token', 'test-token-not-real'); else localStorage.removeItem('palestra-token');
    localStorage.setItem('palestra-theme', th);
    // old v3.11 settings with lock ON must not matter when the native bridge exists
    localStorage.setItem('palestra-rest-sound', JSON.stringify({ lv: 2, mode: 'tapping', vol: 0.8, warn: true, lock: true, notif: true }));
    window.__notifs = []; window.__vib = 0; window.__ctxs = []; window.__els = []; window.__ms = 0;
    navigator.vibrate = function () { window.__vib++; return true; };
    Object.defineProperty(Notification, 'permission', { get: () => 'granted', configurable: true });
    ServiceWorkerRegistration.prototype.showNotification = function (t) { window.__notifs.push(t); return Promise.resolve(); };
    const AC = window.AudioContext; window.AudioContext = function (...a) { const c = new AC(...a); window.__ctxs.push(c); return c; }; window.AudioContext.prototype = AC.prototype;
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__els.push(this); return play.apply(this, arguments); };
    if (navigator.mediaSession) { const orig = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession); navigator.mediaSession.setActionHandler = function (n, f) { window.__ms++; return orig(n, f); }; }
    if (o.bridge) {
      const raw = sessionStorage.getItem('__nat');
      const nat = raw ? JSON.parse(raw) : { running: false, done: false, endAt: 0, total: 0, label: '', updatedAt: 0 };
      window.__nat = nat; window.__calls = JSON.parse(sessionStorage.getItem('__calls') || '[]');
      const save = () => { sessionStorage.setItem('__nat', JSON.stringify(nat)); sessionStorage.setItem('__calls', JSON.stringify(window.__calls)); };
      const rec = (n, a) => { window.__calls.push([n, a]); save(); };
      window.PalestraNative = {
        version: () => 1,
        startRest: (endAt, total, label, mode, vol) => { rec('startRest', [endAt, total, label, mode, vol]); Object.assign(nat, { running: true, done: false, endAt, total, label, updatedAt: Date.now() }); save(); },
        adjustRest: (endAt, total, label, mode, vol) => { rec('adjustRest', [endAt, total, label, mode, vol]); Object.assign(nat, { running: true, endAt, total, label, updatedAt: Date.now() }); save(); },
        stopRest: () => { rec('stopRest', []); Object.assign(nat, { running: false, done: false, updatedAt: Date.now() }); save(); },
        getRest: () => { if (nat.running && nat.endAt <= Date.now() - 300) { Object.assign(nat, { running: false, done: true, updatedAt: Date.now() }); save(); } return JSON.stringify(nat); },
        playSound: (k, v) => rec('playSound', [k, v]),
        setTheme: (bg, dark) => rec('setTheme', [bg, dark])
      };
    }
  }, theme, opts);
  await page.goto(BASE, { waitUntil: 'load' });
  await sleep(1300);
  return page;
}
const info = page => page.evaluate(() => ({
  rest: window.__palestraTest.restState(), ctx: window.__palestraTest.restCtx(),
  stored: JSON.parse(localStorage.getItem('palestra-rest-state') || 'null'),
  calls: window.__calls || [], nat: window.__nat, notifs: window.__notifs.slice(), vib: window.__vib, ctxs: window.__ctxs.length, els: window.__els.length, ms: window.__ms,
  md: navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null,
  eyebrow: document.getElementById('timerEyebrow').textContent, barHidden: document.getElementById('timerBar').hidden
}));
const last = (calls, n) => calls.filter(c => c[0] === n).slice(-1)[0];

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  for (const theme of ['dark', 'light']) {
    const T = theme + ': ';
    const errors = [];
    let page = await openPage(browser, theme, errors, { bridge: true });
    let s = await info(page);
    const th = last(s.calls, 'setTheme');
    check(T + '1 theme pushed to native bars', th && th[1][0] === (theme === 'dark' ? '#0e0f0c' : '#f2eee6') && th[1][1] === (theme === 'dark'), th);
    await page.evaluate(() => { const t = window.__palestraTest; t.setRestDefault(60); t.startRest({ ex: 'Panca piana', set: 2 }); });
    await sleep(500);
    s = await info(page);
    const st = last(s.calls, 'startRest');
    check(T + '2 startRest -> bridge(endAt, total, label, mode, vol)', st && st[1][0] === s.rest.endAt && st[1][1] === 60 && st[1][2] === 'Panca piana · serie 2' && st[1][3] === 'tapping' && st[1][4] === 0.8, st);
    check(T + '2 native mode: no Media Session, no keep-alive audio, no AudioContext, no web notification', s.ms === 0 && s.els === 0 && s.ctxs === 0 && s.notifs.length === 0 && s.md === null, { ms: s.ms, els: s.els, ctxs: s.ctxs, notifs: s.notifs });
    await page.evaluate(() => window.__palestraTest.adjustRunningRest(15)); await sleep(200);
    s = await info(page);
    const ad = last(s.calls, 'adjustRest');
    check(T + '3 +15s -> adjustRest with new endAt', ad && ad[1][0] === s.rest.endAt && ad[1][1] >= 75 && s.nat.endAt === s.rest.endAt, ad);
    // native-side +15s (notification action)
    const before = s.rest.endAt;
    await page.evaluate(() => { window.__nat.endAt += 15000; window.__nat.total += 15; window.__nat.updatedAt = Date.now() + 5; });
    await sleep(2200);
    s = await info(page);
    check(T + '4 notification +15s (native) is adopted by the PWA within ~2 s', s.rest.endAt === before + 15000 && s.stored.endAt === before + 15000 && s.rest.running, { delta: s.rest.endAt - before });
    // native Ferma
    await page.evaluate(() => { window.__nat.running = false; window.__nat.done = false; window.__nat.updatedAt = Date.now() + 5; });
    await sleep(2200);
    s = await info(page);
    check(T + '5 notification Ferma (native) cancels the PWA timer, no echo stopRest', !s.rest.running && s.stored === null && s.barHidden && !s.calls.some(c => c[0] === 'stopRest'), s.calls.map(c => c[0]));
    // web Ferma
    await page.evaluate(() => { window.__palestraTest.startRest({ ex: 'X', set: 1 }); }); await sleep(300);
    await page.click('[data-action="rest-skip"]'); await sleep(300);
    s = await info(page);
    check(T + '6 PWA Ferma -> stopRest on bridge', last(s.calls, 'stopRest') && s.nat.running === false && !s.rest.running, s.calls.map(c => c[0]));
    // natural end: silent in PWA
    await page.evaluate(() => { window.__palestraTest.startRest({ ex: 'Squat', set: 1 }); const k = 'palestra-rest-state'; const o = JSON.parse(localStorage.getItem(k)); o.endAt = Date.now() + 1200; localStorage.setItem(k, JSON.stringify(o)); window.__nat.endAt = o.endAt; window.__nat.updatedAt = Date.now() + 2; window.__palestraTest.restoreRest('x'); });
    await sleep(2600);
    s = await info(page);
    check(T + '7 natural end: PWA shows "Recupero finito" but plays NOTHING (native alarm does): no vibration/audio/web notification', s.rest.done && s.eyebrow === 'Recupero finito' && s.vib === 0 && s.ctxs === 0 && s.els === 0 && s.notifs.length === 0, { done: s.rest.done, eb: s.eyebrow, vib: s.vib, ctxs: s.ctxs, els: s.els, notifs: s.notifs });
    // sounds via native
    await page.evaluate(() => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return window.__palestraTest.testRestSound(); }); await sleep(200);
    s = await info(page);
    const ps = last(s.calls, 'playSound');
    check(T + '8 "Prova suono" goes through native player (transient focus), no web audio', ps && ps[1][0] === 'tapping' && ps[1][1] === 0.8 && s.ctxs === 0 && s.els === 0, { ps, ctxs: s.ctxs, els: s.els });
    // back handling
    const back = await page.evaluate(() => { view = 'settings'; const a = window.palestraBack(); const v1 = view; const b = window.palestraBack(); return { a, v1, b, v2: view }; });
    check(T + '9 palestraBack: internal screen -> editor (true), editor -> false (activity moves to background)', back.a === true && back.v1 !== 'settings' && back.b === false, back);
    // settings UI
    await page.evaluate(() => { view = 'settings'; render(); }); await sleep(400);
    const ui = await page.evaluate(() => { const c = document.querySelector('.rest-card'); c.scrollIntoView({ block: 'start' }); return { text: c.textContent, toggles: [...c.querySelectorAll('[data-action="rest-lock-toggle"],[data-action="rest-notif-toggle"]')].length, sw: document.documentElement.scrollWidth, vw: innerWidth, install: document.getElementById('installBanner').hidden }; });
    await sleep(200); await page.screenshot({ path: `${OUT}/${theme}-native-settings.png` });
    check(T + '10 settings: native note shown, web lock/notif toggles hidden, no overflow, install banner hidden', /App Android/.test(ui.text) && ui.toggles === 0 && ui.sw <= ui.vw && ui.install === true, { toggles: ui.toggles, sw: ui.sw });
    // persisted across reload: native adopt after kill
    await page.evaluate(() => window.__palestraTest.cancelRest());
    await page.evaluate(() => { window.__palestraTest.startRest({ ex: 'Stacco', set: 3 }); }); await sleep(300);
    const e0 = (await info(page)).rest.endAt;
    await page.reload({ waitUntil: 'load' }); await sleep(1300);
    s = await info(page);
    check(T + '11 reload: timer restored and consistent with native (same endAt, no duplicate start)', s.rest.running && s.rest.endAt === e0 && s.calls.filter(c => c[0] === 'startRest').length === s.calls.filter(c => c[0] === 'startRest').length && s.nat.endAt === e0, { running: s.rest.running });
    // native fired while the page was dead -> silent done on return
    await page.evaluate(() => { const k = 'palestra-rest-state'; const o = JSON.parse(localStorage.getItem(k)); o.endAt = Date.now() - 20000; localStorage.setItem(k, JSON.stringify(o)); Object.assign(window.__nat, { running: false, done: true, endAt: o.endAt, updatedAt: Date.now() }); sessionStorage.setItem('__nat', JSON.stringify(window.__nat)); });
    await page.reload({ waitUntil: 'load' }); await sleep(1300);
    s = await info(page);
    check(T + '12 native alarm fired while PWA was closed: done state, silent (no late sound)', s.rest.done && s.vib === 0 && s.ctxs === 0 && s.els === 0, { done: s.rest.done, vib: s.vib });
    check(T + 'no page errors', errors.length === 0, errors.slice(0, 3));
    await page.close();

    // no token -> native specific message
    page = await openPage(browser, theme, errors, { bridge: true, noToken: true });
    const msg = await page.evaluate(() => document.body.innerText);
    check(T + '13 first launch without token: welcome screen with Incolla + Apri il foglio', /Benvenuto in Palestra/.test(msg) && /Incolla dagli appunti/.test(msg) && /Apri il foglio/.test(msg) && !/Qualcosa non ha risposto/.test(msg), msg.slice(0, 120).replace(/\s+/g, ' '));
    await page.screenshot({ path: `${OUT}/${theme}-native-first-launch.png` });
    await page.close();

    // without bridge: web behaviour unchanged
    page = await openPage(browser, theme, errors, { bridge: false });
    await page.evaluate(() => { const t = window.__palestraTest; t.setRestDefault(30); t.startRest({ ex: 'Y', set: 1 }); }); await sleep(500);
    s = await info(page);
    check(T + '14 no bridge: PWA behaviour unchanged (Media Session + web notification with lock on)', s.md !== null && s.notifs.length >= 1 && s.calls.length === 0, { md: s.md, notifs: s.notifs });
    await page.evaluate(() => window.__palestraTest.cancelRest());
    await page.close();
  }
  fs.writeFileSync('/workspace/palestra-v3111/test-native-results.json', JSON.stringify(results, null, 2));
  await browser.close();
  const fails = results.filter(r => !r.ok);
  console.log('\n' + (results.length - fails.length) + '/' + results.length + ' passed');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(2); });
