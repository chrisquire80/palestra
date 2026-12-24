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
          { name: 'Panca piana', muscle: 'Petto', kind: 'strength', sets: [{ kg: '20', reps: '8', rir: '2', note: '' }] },
          { name: 'Shoulder Press', muscle: 'Spalle', kind: 'strength', sets: [{ kg: '10', reps: '10', rir: '2', note: '' }] }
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
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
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
      localStorage.setItem('palestra-seen-version', 'v3.53.16');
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

    await page.click('.tab-btn[data-action="progress-overview"]');
    await page.waitForSelector('.progress-focus-card');
    // The existing fixture contains an unconfirmed working set. No load trend may be invented.
    assert.equal(await page.$$('[data-view-root="overview"] [data-action="progress-load-point"]').then(x=>x.length),0);
    const chartSnapshot=await page.evaluate(()=>JSON.stringify(data.recent));
    await page.evaluate(()=>{
      data.recent=[
        {date:"2009-12-06",code:"A",sets:2,tonnage:290,items:[{name:"Panca piana",sets:[{kg:25,reps:8}]},{name:"Shoulder Press",sets:[{kg:9,reps:10}]}]},
        {date:"2009-12-04",code:"A",sets:2,tonnage:260,items:[{name:"Panca piana",sets:[{kg:20,reps:8}]},{name:"Shoulder Press",sets:[{kg:10,reps:10}]}]},
        {date:"2009-12-02",code:"A",sets:2,tonnage:244,items:[{name:"Panca piana",sets:[{kg:18,reps:8}]},{name:"Shoulder Press",sets:[{kg:10,reps:10}]}]},
        {date:"2009-11-30",code:"A",sets:1,tonnage:799,partial:true,items:[{name:"Panca piana",sets:[{kg:999,reps:8}]}]}
      ];historyModel=null;recordModel=null;render(true);
    });
    await page.waitForSelector('[data-action="progress-load-point"][data-date="2009-12-06"]',{timeout:5000});
    assert.equal(await page.$$('[data-view-root="overview"] [data-action="progress-load-point"]').then(x=>x.length),3);
    assert.equal(await page.$eval('[data-progress-load-detail]',el=>getComputedStyle(el).animationName),'none','no animation on data load');
    const shoulder=await page.$$eval('#progressLoadExercise option',els=>els.find(el=>el.textContent.includes('Shoulder Press')).value);
    const bench=await page.$eval('#progressLoadExercise',el=>el.value);
    await page.select('#progressLoadExercise',shoulder);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'progressLoadExercise');
    assert.match(await page.$eval('[data-progress-load-detail]',el=>el.textContent),/9 kg.*10 kg.*-1 kg/);
    await page.select('#progressLoadExercise',bench);
    const selectedPoint='[data-action="progress-load-point"][data-date="2009-12-04"]';
    await page.focus(selectedPoint);
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval(selectedPoint,el=>el.getAttribute('aria-pressed')),'true');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.date),'2009-12-04');
    assert.match(await page.$eval('[data-progress-load-detail]',el=>el.textContent),/20 kg.*18 kg.*\+2 kg/);
    await page.setViewport({width:320,height:640,deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await page.evaluate(()=>document.documentElement.setAttribute('data-text-scale','xl'));
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    assert.ok(await page.$eval('.progress-focus-card',el=>el.scrollWidth<=el.clientWidth));
    assert.ok(await page.$$eval('[data-action="progress-load-point"]',els=>els.every(el=>el.offsetWidth>=44&&el.offsetHeight>=44)));
    assert.ok(await page.$eval('[data-progress-load-detail]',el=>getComputedStyle(el).animationName==='none'));
    await page.$eval('[data-action="progress-load-history"]',el=>el.click());
    assert.equal(await page.evaluate(()=>view),'history');
    assert.ok(await page.$eval('[data-view-root="history"] .history-meta-bar',el=>el.textContent.includes('1 sessione trovata')));
    assert.equal(await page.$eval('[data-view-root="history"] .session',el=>el.open),true);
    assert.match(await page.$eval('[data-view-root="history"] .session .history-ex-main',el=>el.textContent),/Panca piana.*20 kg/);
    await page.evaluate(raw=>{data.recent=JSON.parse(raw);historyModel=null;recordModel=null;historyExactDate='';historyExercise='all';historyCode='all';document.documentElement.removeAttribute('data-text-scale');},chartSnapshot);
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
    await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
    console.log('PASS selectable homogeneous load chart, mobile accessibility, exact diary session');
    assert.strictEqual(errors.length,0,'Expected zero browser page errors: '+errors.join(' | '));
    assert.equal(analyticsEvents.length,0,'no production analytics');
  } finally { await browser.close();srv.close(); }
}
run().catch(err=>{console.error('FAIL',err);process.exit(1);});
