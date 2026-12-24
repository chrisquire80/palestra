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
      localStorage.setItem('palestra-seen-version', 'v3.53.15');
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


    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector('[data-ex-card="0"]');
    const card='[data-ex-card="0"]';
    await page.waitForSelector(card+' .exercise-tools',{timeout:3000});
    assert.equal(await page.$eval(card+' .exercise-tools',el=>el.open),false);
    assert.ok(await page.$eval(card+' .exercise-tools summary',el=>el.offsetHeight>=44));
    await page.focus(card+' .exercise-tools summary');
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval(card+' .exercise-tools',el=>el.open),true);
    assert.ok(await page.$eval(card+' .exercise-tools [data-action="superset-cycle"]',el=>el.offsetHeight>=44));
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval(card+' .exercise-tools',el=>el.open),false);
    const panel=card+' .plate-calculator';
    await page.waitForSelector(panel,{timeout:3000});
    assert.equal(await page.$('[data-ex-card="1"] .plate-calculator'),null,'no plate calculator on machine');
    const ambiguous='[data-ex-card="2"] .plate-calculator';
    await page.waitForSelector(ambiguous,{timeout:3000});
    await page.$eval(ambiguous+' summary',el=>el.click());
    assert.match(await page.$eval(ambiguous+' summary',el=>el.textContent),/bilanciere libero/i);
    assert.equal(await page.$eval(ambiguous+' [data-plate-confirm]',el=>el.checked),false);
    assert.equal(await page.$eval(ambiguous+' [data-action="calculate-plates"]',el=>el.disabled),true);
    await page.$eval('[data-ex-card="2"] input[data-field="kg"]',el=>{el.value="60";el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.$eval(ambiguous+' [data-plate-value="bar"]',el=>{el.value="20";el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.$eval(ambiguous+' [data-plate-value="stock"]',el=>{el.value="20";el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.$eval(ambiguous+' [data-plate-confirm]',el=>el.click());
    assert.equal(await page.$eval(ambiguous+' [data-action="calculate-plates"]',el=>el.disabled),false);
    await page.$eval(ambiguous+' [data-action="calculate-plates"]',el=>el.click());
    assert.match(await page.$eval(ambiguous+' .plate-result',el=>el.textContent),/60 kg totali/);
    assert.equal(await page.evaluate(()=>ensureDraft(selected)[2].name),"Panca piana");
    await page.$eval(ambiguous+' [data-plate-confirm]',el=>el.click());
    assert.equal(await page.$eval(ambiguous+' .plate-result',el=>el.textContent),"");
    assert.equal(await page.$eval(ambiguous+' [data-action="calculate-plates"]',el=>el.disabled),true);
    await page.$eval(ambiguous+' summary',el=>el.click());

    await page.$eval(panel+' summary',el=>el.click());
    await page.$eval(panel+' [data-plate-value="bar"]',el=>{el.value="20";el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.$eval(panel+' [data-plate-value="stock"]',el=>{el.value="20; 10; 5; 1,25";el.dispatchEvent(new Event('input',{bubbles:true}));});
    const oldSet=await page.evaluate(()=>JSON.stringify(ensureDraft(selected)[0].sets[0]));
    await page.$eval(panel+' [data-action="calculate-plates"]',el=>el.click());
    assert.match(await page.$eval(panel+' .plate-result',el=>el.textContent),/62,5 kg totali.*20 kg.*21,25 kg per lato/s);
    assert.equal(await page.evaluate(()=>JSON.stringify(ensureDraft(selected)[0].sets[0])),oldSet,'only a calculation');
    await page.$eval(panel+' [data-plate-value="stock"]',el=>{el.value="20;5";el.dispatchEvent(new Event('input',{bubbles:true}));});
    assert.equal(await page.$eval(panel+' .plate-result',el=>el.textContent),"");
    await page.$eval(panel+' [data-action="calculate-plates"]',el=>el.click());
    assert.match(await page.$eval(panel+' .plate-result',el=>el.textContent),/più vicino.*60 kg totali/is);
    await page.setViewport({width:320,height:640,deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await page.evaluate(()=>{localStorage.setItem('palestra-text-scale','xl');PalestraEnhancements.applyA11yPrefs();});
    assert.ok(await page.$eval(panel,el=>el.scrollWidth<=el.clientWidth));
    assert.ok(await page.$eval(panel+' [data-action="calculate-plates"]',el=>el.offsetHeight>=44));
    await page.$eval(panel,el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    if(process.env.SCREEN_DIR) await page.screenshot({path:process.env.SCREEN_DIR+'/plate-light.png'});
    await page.$eval(card+' [data-action="toggle-sub-picker"]',el=>el.click());
    const reserve=await page.$eval(card+' [data-action="save-backup"]',el=>el.dataset.name);
    await page.$eval(card+' [data-action="save-backup"]',el=>el.click());
    assert.equal(await page.evaluate(()=>ensureDraft(selected)[0].name),"Panca piana bilanciere");
    assert.equal(await page.$eval(card+' [data-action="apply-backup"]',el=>el.dataset.name),reserve);
    assert.equal(await page.$eval(card+' [data-action="apply-backup"]',el=>el.offsetHeight>=44),true);
    if(process.env.SCREEN_DIR) {await page.$eval(card,el=>el.scrollIntoView({block:'start',behavior:'instant'}));await page.screenshot({path:process.env.SCREEN_DIR+'/backup-light.png'});}
    // Persisted local preference survives reload but does not silently replace the exercise.
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForSelector('.tab-btn[data-action="view-editor"]');
    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector(card+' [data-action="apply-backup"]');
    assert.equal(await page.$eval(ambiguous+' [data-plate-confirm]',el=>el.checked),false,'confirmation is never persisted');
    assert.equal(await page.$eval(ambiguous+' [data-action="calculate-plates"]',el=>el.disabled),true);

    assert.equal(await page.evaluate(()=>ensureDraft(selected)[0].name),"Panca piana bilanciere");
    assert.equal(await page.$eval(card+' [data-action="apply-backup"]',el=>el.dataset.name),reserve);
    // Guided view exposes the same local option and calculator without altering locked sets.
    await page.$eval('[data-action="focus-open"]',el=>el.click());
    await page.waitForSelector('.focus-overlay [data-action="apply-backup"]');
    assert.equal(await page.$eval('.focus-overlay [data-action="apply-backup"]',el=>el.dataset.name),reserve);
    assert.ok(await page.$('.focus-overlay .plate-calculator'));
    const gpanel='.focus-overlay .plate-calculator';
    await page.focus(gpanel+' summary');
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval(gpanel,el=>el.open),true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.plateValue),"bar");
    await page.$eval(gpanel+' [data-action="calculate-plates"]',el=>el.click());
    assert.match(await page.$eval(gpanel+' .plate-result',el=>el.textContent),/60 kg totali/);
    assert.equal(await page.$eval(gpanel+' .focus-plate-diagram',el=>el.dataset.totalKg),'60');
    assert.ok(await page.$eval(gpanel+' .focus-plate-diagram svg',el=>el.getAttribute('aria-hidden')==='true'));
    await page.$eval(gpanel+' summary',el=>el.click());
    await page.evaluate(()=>applyTheme("dark"));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>setTimeout(r,400));});
    const btnContrast=await page.$eval('.focus-overlay .exercise-backup button',el=>{
      const c=getComputedStyle(el);
      const lum=(v)=>{const a=v.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return a[0]*.2126+a[1]*.7152+a[2]*.0722;};
      const l1=lum(c.color),l2=lum(c.backgroundColor);return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
    });
    assert.ok(btnContrast>=4.5,'secondary backup button contrast '+btnContrast);

    assert.ok(await page.$eval('.focus-overlay',el=>el.scrollWidth<=el.clientWidth));
    if(process.env.SCREEN_DIR)await page.screenshot({path:process.env.SCREEN_DIR+'/guided-dark.png'});

    assert.ok(await page.$eval('.focus-overlay',el=>el.scrollWidth<=el.clientWidth));
    await page.evaluate(()=>{window.oldTestV3=nativeV3;const id=ensureDraft(selected)[0].sets[0].clientId;nativeV3=()=>({version:()=>6,getSetLog:()=>JSON.stringify({pending:{clientId:id,status:"sending"},done:[]}),releaseSet(){},clearReadySet(){},armReadySet(){return false;},setSession(){}});});
    await page.$eval('.focus-overlay [data-action="apply-backup"]',el=>el.click());
    assert.equal(await page.evaluate(()=>ensureDraft(selected)[0].name),"Panca piana bilanciere");
    assert.match(await page.$eval('.focus-overlay .focus-backup-notice',el=>el.textContent),/blocco schermo/);
    await page.evaluate(()=>{nativeV3=window.oldTestV3;});
    const oldId=await page.evaluate(()=>ensureDraft(selected)[0].sets[0].clientId);
    await page.$eval('.focus-overlay [data-action="apply-backup"]',el=>el.click());
    assert.equal(await page.evaluate(()=>ensureDraft(selected)[0].name),reserve);
    assert.equal(await page.evaluate(()=>ensureDraft(selected)[0].sets[0].kg),"");
    assert.notEqual(await page.evaluate(()=>ensureDraft(selected)[0].sets[0].clientId),oldId);
    assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{const ex=ensureDraft(selected)[0];ex.name="Panca piana bilanciere";ex.sets[0].done=true;render(true);});
    assert.equal(await page.$(card+' [data-action="apply-backup"]'),null);
    assert.strictEqual(errors.length,0,'Expected zero browser page errors: '+errors.join(' | '));
    assert.equal(analyticsEvents.length,0,'no production analytics');
    console.log("PASS calcolo dischi, Piano B persistente e protetto, guida, viewport 320px");
  } finally { await browser.close();srv.close(); }
}
run().catch(err=>{console.error('FAIL',err);process.exit(1);});
