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

// Synthetic fixture only: invented test records in a historical calendar.
function mockState() {
  return {
    ok: true,
    today: '2009-12-08',
    suggested: 'A',
    workouts: [
      {
        code: 'A',
        name: 'Spinta',
        focus: 'Petto e Spalle',
        exercises: [
          { name: 'Panca piana bilanciere', muscle: 'Petto', kind: 'strength', sets: [{ kg: '62.5', reps: '8', rir: '2', note: '' }] },
          { name: 'Shoulder Press', muscle: 'Spalle', kind: 'strength', sets: [{ kg: '10', reps: '10', rir: '2', note: '' }] },
          { name: 'Panca piana', muscle: 'Petto', kind: 'strength', sets: [{ kg: '60', reps: '8', rir: '2', note: '' }] }
        ]
      }
    ],
    recent: [
      { date: '2009-12-06', code: 'A', sets: 12, tonnage: 1200, items: [{ name: 'Panca piana', sets: [{ kg: 20, reps: 8 }, { kg: 10, reps: 8, note: 'Riscaldamento' }, { kg: 20, reps: 8, done: false }] }] },
      { date: '2009-12-01', code: 'A', sets: 12, tonnage: 1000, items: [{ name: 'Panca piana', sets: [{ kg: 17.5, reps: 8 }] }] }
    ],
    weights: [
      { date: '2009-12-08', kg: 120.2, note: '' },
      { date: '2009-12-01', kg: 120.6, note: '' }
    ],
    records: [
      { name: 'Panca piana', maxLoad: 20, epley: 25.3, e1rm: 25.3, sessions: 6 }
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
  const errors = [], analyticsEvents=[];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 320, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith('http://127.0.0.1:' + port)) return req.continue();
      // Intercept all analytics network traffic: never post test events to the real project.
      if(u==="https://eu.i.posthog.com/i/v0/e/"&&req.method()==="POST"){
        const body=JSON.parse(req.postData()||"{}");
        analyticsEvents.push({event:body.event,properties:body.properties,headers:req.headers()});
        return req.respond({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:'{"status":1}'});
      }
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
      localStorage.setItem('palestra-seen-version', 'v3.53.15');
      localStorage.setItem('palestra-reminders',JSON.stringify({version:2,training:{enabled:false,days:[1,3,5],time:'18:30'},weighIn:{enabled:true,time:'07:30',freq:'daily',day:1},stale:{enabled:true,days:4},plan:{enabled:true},calendarSync:false}));
    });

    await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'networkidle0', timeout: 25000 });
    await page.waitForSelector('h1', { timeout: 10000 });

    await page.waitForSelector('[data-view-root="today"]:not([hidden]) .today-start');
    const click=async selector=>{await page.waitForSelector(selector,{visible:true,timeout:5000});await page.$eval(selector,el=>el.click());};
    const scope='[data-view-root="settings"]:not([hidden]) ';
    await click('[data-view-root="today"]:not([hidden]) [data-action="profile-open"]');
    await page.waitForSelector(scope+'#trainingProfileTitle');
    assert.match(await page.$eval(scope+'#trainingProfileTitle',x=>x.textContent),/obiettivo/i);
    assert.ok(await page.$eval(scope+'.profile-choice',x=>x.offsetHeight>=44));
    await page.focus(scope+'[data-profile-value="strength"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval(scope+'[data-profile-value="strength"]',x=>x.getAttribute('aria-pressed')),'true');
    await click(scope+'[data-action="profile-next"]');
    await click(scope+'[data-profile-value="beginner"]');
    await click(scope+'[data-action="profile-next"]');
    await click(scope+'[data-profile-value="3"]');
    await click(scope+'[data-action="profile-next"]');
    await click(scope+'[data-profile-value="Manubri"]');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:process.env.PROFILE_SCREENSHOT||"/tmp/training-profile.png"});
    await page.evaluate(()=>{document.documentElement.setAttribute('data-text-scale','xl');document.documentElement.setAttribute('data-theme','dark');});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.ok(await page.$eval(scope+'.profile-choice',x=>x.offsetHeight>=44));
    await page.screenshot({path:'/tmp/training-profile-dark-xl.png'});
    await click(scope+'[data-action="profile-save"]');
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem("palestra-training-profile-v1")));
    assert.deepEqual(saved,{goal:"strength",experience:"beginner",days:3,equipment:["Manubri"]});
    assert.match(await page.$eval(scope+'.profile-feedback',x=>x.textContent),/salvato/i);
    await click('.tab-btn[data-action="today"]');
    await page.waitForSelector('[data-view-root="today"]:not([hidden]) .training-profile-summary');
    assert.match(await page.$eval('.training-profile-summary',x=>x.textContent),/Forza/);
    const original=await page.evaluate(()=>JSON.stringify(data.workouts));
    const reminders=await page.evaluate(()=>localStorage.getItem('palestra-reminders'));
    const history=await page.evaluate(()=>JSON.stringify(data.recent));
    const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.match(await page.$eval('[data-profile-context="today"]',x=>x.textContent),/giorni registrati|giorni.*registrati/);
    await fits();
    await page.screenshot({path:'/tmp/coach-linked-today.png'});
    await click('.tab-btn[data-action="progress-overview"]');
    assert.match(await page.$eval('[data-view-root="overview"]:not([hidden]) [data-profile-context="progress"]',x=>x.textContent),/Forza/);
    await fits();
    await page.screenshot({path:'/tmp/coach-linked-progress.png'});
    await click('[data-view-root="overview"]:not([hidden]) [data-action="history"]');
    assert.match(await page.$eval('[data-view-root="history"]:not([hidden]) [data-profile-context="diary"]',x=>x.textContent),/giorni impostati/);
    await fits();
    await click('.tab-btn[data-action="weight"]');
    assert.match(await page.$eval('[data-view-root="weight"]:not([hidden]) [data-profile-context="weight"]',x=>x.textContent),/120,6|120.6/);
    await click('.tab-btn[data-action="settings"]');
    assert.match(await page.$eval(scope+'[data-profile-context="calendar"]',x=>x.textContent),/Prossimi giorni/);
    assert.equal(await page.evaluate(()=>localStorage.getItem('palestra-reminders')),reminders);
    assert.equal(await page.evaluate(()=>JSON.stringify(data.recent)),history);
    await fits();
    assert.equal(await page.evaluate(()=>JSON.stringify(data.workouts)),original);
    await click('.tab-btn[data-action="today"]');
    await page.reload({waitUntil:"networkidle0"});
    await page.waitForSelector('[data-view-root="today"]:not([hidden]) .training-profile-summary');
    assert.equal(await page.evaluate(()=>JSON.stringify(data.workouts)),original);
    await click('.tab-btn[data-action="view-editor"]');
    assert.match(await page.$eval('[data-view-root="editor"]:not([hidden]) [data-profile-context="editor"]',x=>x.textContent),/Manubri/);
    await click('[data-view-root="editor"]:not([hidden]) [data-ex-card="0"] [data-action="toggle-sub-picker"]');
    const row=await page.$eval('[data-view-root="editor"]:not([hidden]) [data-ex-card="0"] .sub-picker-row',x=>x.textContent);
    assert.match(row,/manubri/i);assert.match(row,/Attrezzo dichiarato disponibile/i);
    await click('.tab-btn[data-action="settings"]');
    await click(scope+'[data-action="profile-open"]');
    await click(scope+'[data-profile-value="fitness"]');
    await click(scope+'[data-action="profile-cancel"]');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("palestra-training-profile-v1"))),saved);
    await click(scope+'[data-action="profile-reset"]');
    assert.equal(await page.evaluate(()=>localStorage.getItem("palestra-training-profile-v1")),null);
    await click('.tab-btn[data-action="progress-overview"]');
    assert.equal(await page.$('[data-view-root="overview"]:not([hidden]) [data-profile-context="progress"]'),null);
    assert.equal(await page.evaluate(()=>JSON.stringify(data.workouts)),original);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    assert.equal(analyticsEvents.length,0);
    console.log("PASS optional profile onboarding, persistence, cancelled edits, equipment matching and reset at 320px");
  } finally { await browser.close(); await new Promise(resolve=>srv.close(resolve)); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
