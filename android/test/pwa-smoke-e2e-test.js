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
      localStorage.setItem('palestra-seen-version', 'v3.53.22');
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

    await page.click('.tab-btn[data-action="today"]');
    await page.waitForSelector('[data-coach="personal"]');
    assert.ok(await page.$eval('[data-coach="personal"]', el=>el.textContent.includes('Nessuna modifica automatica')));
    assert.strictEqual(await page.$$('[data-coach="personal"]').then(x=>x.length),1);
    assert.strictEqual(await page.$$('.m3-insight-card').then(x=>x.length),0);
    assert.match(await page.$eval('.today-next', el => el.textContent), /Primo esercizio: Panca piana/);
    assert.ok(await page.$eval('.today-start', el => el.dataset.action === 'start-workout' && el.textContent.includes('Inizia allenamento')));
    assert.strictEqual(await page.$eval('.pc-health-details', el => el.contains(document.querySelector('.pc-health-grid'))), true);
    for (const width of [320, 390]) {
      await page.setViewport({ width, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const mobile = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        ctaBottom: document.querySelector('.today-start').getBoundingClientRect().bottom,
        barTop: document.querySelector('.tabbar').getBoundingClientRect().top,
        tabFits: [...document.querySelectorAll('.tab-btn > span')].every(label =>
          parseFloat(getComputedStyle(label).fontSize) >= 12 && label.scrollWidth <= label.clientWidth)
      }));
      assert.ok(mobile.width <= width && mobile.ctaBottom <= mobile.barTop && mobile.tabFits,
        'Today keeps its main action and nav labels usable on a narrow phone');
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.click('[data-coach="personal"] .pc-volume-details summary');
    assert.ok(await page.$eval('[data-coach="personal"] .pc-volume-details', el=>el.open));
    await page.click('[data-coach="personal"] .pc-health-details summary');
    assert.ok(await page.$eval('[data-coach="personal"] .pc-health-details', el=>el.open));
    const calendarDay = '.today-heat-cell[data-date="2009-12-06"]';
    assert.ok(await page.$eval(calendarDay, el => el.getAttribute('aria-label').startsWith('6 A · ') &&
      el.getAttribute('aria-label').includes('2 serie')), 'Heat-map name includes the visible day and routine plus activity');
    assert.ok(await page.$eval('.gm-card', el => !el.hasAttribute('aria-label') &&
      el.getAttribute('aria-description') === 'Apri Progressi' &&
      el.querySelector('.gm-bar').getAttribute('aria-hidden') === 'true'), 'Progress card uses visible text and a decorative bar');
    await page.focus(calendarDay);
    await page.keyboard.press('Enter');
    assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.date), '2009-12-06');
    assert.ok(await page.$eval('.today-calendar-detail',el=>el.textContent.includes('Scheda A')));
    await page.click('[data-action="today-calendar-history"]');
    await page.waitForSelector('.history-meta-bar');
    assert.ok(await page.$eval('.history-meta-bar',el=>el.textContent.includes('1 sessione trovata')));
    await page.click('.tab-btn[data-action="progress-overview"]');
    await page.waitForSelector('[data-coach="weekly"]');
    assert.ok(await page.$eval('[data-coach="weekly"]', card => card.textContent.includes('Coach settimanale')));
    console.log("PASS weekly Smart Coach in Progressi");
    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector('.editor-operational [data-ex-card]');
    const editorLayout = await page.evaluate(()=>{
      const root=document.querySelector('.editor-operational');
      return {first:root.querySelector('[data-ex-card]').getBoundingClientRect().top,
        height:innerHeight,coaches:root.querySelectorAll('[data-coach="session"]').length,
        duplicate:root.querySelectorAll('[data-coach="personal"],.m3-coach-wrap,.gm-card').length,
        overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(editorLayout.first < editorLayout.height*.8, JSON.stringify(editorLayout));
    assert.strictEqual(editorLayout.coaches,1);
    assert.strictEqual(editorLayout.duplicate,0);
    assert.strictEqual(editorLayout.overflow,false);
    assert.ok(await page.$eval('.editor-operational .bar p',el=>el.textContent.includes('0/2 serie confermate')));
    assert.ok(await page.$eval('.progress-track', el =>
      el.getAttribute('aria-label') === 'Completamento scheda' &&
      el.getAttribute('aria-valuetext').includes('0 di 2 serie fatte')));
    assert.ok(await page.$eval('.editor-operational .last-time', el => el.offsetHeight >= 44 && el.offsetWidth >= 44));
    assert.ok(await page.$eval('.editor-operational .set', el =>
      Array.from(el.querySelectorAll('button[data-action="step"]')).every(btn =>
        btn.getAttribute('aria-label').startsWith(btn.textContent.trim()))));
    assert.ok(await page.$eval('.set-extra',el=>!el.open));
    await page.click('.set-extra summary');
    assert.ok(await page.$eval('.set-extra',el=>el.open));
    await page.click('.set-extra summary');
    await page.click('.session-jump summary');
    assert.equal(await page.$$('.session-jump [data-action="jump-exercise"]').then(x=>x.length),2);
    await page.click('.session-jump summary');
    await page.click('.pc-editor-details summary');
    assert.ok(await page.$eval('.pc-editor-details',el=>el.open));
    assert.ok(await page.$eval('.pc-editor-details [data-action="toggle-deload"]',el=>!el.disabled));
    await page.click('.pc-editor-details summary');
    await page.click('.editor-options summary');
    assert.ok(await page.$eval('.editor-options',el=>el.open));
    assert.ok(await page.$eval('#sessionDate',el=>!!el.value));
    const restBefore=await page.$eval('#restDefaultLabel',el=>el.textContent);
    await page.click('.editor-options [data-action="rest-default-plus"]');
    assert.ok(await page.$eval('.editor-options',el=>el.open));
    assert.notStrictEqual(await page.$eval('#restDefaultLabel',el=>el.textContent),restBefore);
    await page.click('.editor-options [data-action="rest-default-minus"]');
    assert.ok(await page.$eval('.editor-options',el=>el.open));
    assert.strictEqual(await page.$eval('#restDefaultLabel',el=>el.textContent),restBefore);
    await page.click('.editor-options summary');
    await page.click('[data-ex-card="0"] .exercise-rest summary');
    const beforeEx=await page.$eval('[data-ex-card="0"] .exercise-rest summary',el=>el.textContent);
    await page.click('[data-ex-card="0"] [data-action="exercise-rest-plus"]');
    assert.notEqual(await page.$eval('[data-ex-card="0"] .exercise-rest summary',el=>el.textContent),beforeEx);
    await page.click('[data-ex-card="0"] [data-action="exercise-rest-minus"]');
    await page.click('[data-ex-card="0"] .exercise-rest summary');
    const doneButton = '[data-ex-card="0"] [data-action="done"]';
    const clickUnobscured = async selector => {
      await page.$eval(selector, el => el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'}));
      await page.waitForFunction(selector => {
        const el = document.querySelector(selector);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }, {timeout: 3000}, selector);
      await page.click(selector);
    };
    await clickUnobscured(doneButton);
    await page.waitForFunction(() => document.querySelector('.editor-operational .bar p')?.textContent.includes('1/2 serie confermate'));
    assert.ok(await page.$eval('#timerBar',el=>!el.hidden));
    assert.ok(await page.$eval('.editor-operational .bar',el=>el.classList.contains('training-progress-pulse')));
    await page.click('#timerBar [data-action="rest-skip"]');
    await clickUnobscured(doneButton);
    await page.waitForFunction(() => document.querySelector('.editor-operational .bar p')?.textContent.includes('0/2 serie confermate'));
    assert.ok(!(await page.$('.training-progress-pulse')));
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.setViewport({width:320,height:640,deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await page.focus('[data-action="focus-open"]');
    await page.keyboard.press('Enter');
    const guideAction = '.focus-overlay [data-action="focus-confirm"]';
    await page.waitForSelector(guideAction);
    assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)),'Keyboard opening transfers focus into dialog');
    const modalAudit=await page.$eval('.focus-overlay',el=>({overflow:el.scrollWidth>el.clientWidth,navInert:document.querySelector('.tabbar').inert,touch:Array.from(el.querySelectorAll('button:not([disabled])')).filter(b=>b.getClientRects().length).every(b=>b.getBoundingClientRect().height>=44&&b.getBoundingClientRect().width>=44)}));
    console.log('GUIDED 320px audit',JSON.stringify(modalAudit));
    assert.ok(!modalAudit.overflow&&modalAudit.navInert&&modalAudit.touch,JSON.stringify(modalAudit));
    assert.ok(await page.$eval('.focus-overlay', el =>
      Array.from(el.querySelectorAll('.focus-step')).every(btn =>
        btn.getAttribute('aria-label').startsWith(btn.textContent.trim()))), 'Guided step names begin with visible deltas');
    for(let i=0;i<20;i++){await page.keyboard.press('Tab');assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)));}
    for(let i=0;i<20;i++){await page.keyboard.down('Shift');await page.keyboard.press('Tab');await page.keyboard.up('Shift');assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)));}
    await page.evaluate(()=>{window.__palestraTest.ask('Conferma sintetica');});
    assert.strictEqual(await page.evaluate(()=>document.activeElement.id),'modalNo');
    assert.strictEqual(await page.$eval('.focus-overlay',el=>el.inert),true);
    await page.keyboard.press('Escape');
    assert.ok(await page.$eval('#modal',el=>el.hidden));
    assert.ok(await page.$eval('.focus-overlay',el=>!el.inert&&el.contains(document.activeElement)));
    await page.evaluate(()=>{window.__palestraTest.ask('Conferma Android sintetica');});
    assert.strictEqual(await page.evaluate(()=>window.palestraBack()),true);
    assert.ok(await page.$eval('#modal',el=>el.hidden));
    assert.ok(await page.$eval('.focus-overlay',el=>!el.inert&&el.contains(document.activeElement)));
    const target = await page.$eval(guideAction, el => ({ex:el.dataset.ex, set:el.dataset.set, id:el.dataset.clientId, disabled:el.disabled}));
    assert.ok(target.id && !target.disabled);
    await page.focus(guideAction);
    await page.keyboard.press('Enter');
    assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)), 'Focus remains in dialog after confirmation redraw');
    const advanced = await page.$eval(guideAction, el => el.dataset.clientId);
    assert.notEqual(advanced, target.id, 'Guided confirmation must advance to the next set');
    await page.waitForSelector('.focus-rest-clock [data-focus-rest-value]');
    assert.match(await page.$eval('.focus-rest-next',el=>el.textContent), /Prossima serie:/);
    assert.ok(await page.$eval('.focus-overlay',el=>el.classList.contains('is-resting')));
    assert.equal(await page.$eval('.focus-overlay .focus-set-content',el=>getComputedStyle(el).display),'none');
    const beforeRest=await page.evaluate(()=>window.__palestraTest.restState());
    await page.$eval('.focus-rest-pill [data-action="rest-plus"]',el=>el.click());
    const afterRest=await page.evaluate(()=>window.__palestraTest.restState());
    assert.ok(afterRest.endAt>beforeRest.endAt);
    assert.ok(await page.$eval('.focus-rest-ring',el=>parseFloat(el.style.getPropertyValue('--rest-percent'))>0));
    assert.ok(await page.$eval('.focus-rest-clock [data-focus-rest-value]',el=>parseFloat(getComputedStyle(el).fontSize)>=40),
      'Rest countdown remains visually dominant');
    await page.$eval('.focus-rest-skip',el=>el.click());
    assert.equal(await page.$eval('.focus-overlay',el=>el.classList.contains('is-resting')),false);
    assert.equal(await page.$eval('.focus-rest-pill',el=>el.hidden),true);
    assert.notEqual(await page.$eval('.focus-overlay .focus-set-content',el=>getComputedStyle(el).display),'none');
    assert.equal(await page.$eval(guideAction,el=>el.dataset.clientId),advanced);
    assert.ok(await page.$eval('.focus-overlay',el=>el.contains(document.activeElement)));

    assert.ok(await page.$eval('.focus-overlay',el=>el.scrollWidth<=el.clientWidth),
      'Rest view must fit a 320px screen');

    assert.ok(!(await page.$('.training-progress-pulse')), 'Reduced motion must suppress feedback');
    await page.evaluate(()=>window.__palestraTest.startRest({ex:"Panca",set:1,of:2}));
    assert.ok(await page.$eval('.focus-overlay',el=>el.classList.contains('is-resting')));

    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
    await page.keyboard.press('Escape');
    assert.ok(!(await page.$('.focus-overlay')));
    assert.strictEqual(await page.evaluate(()=>document.activeElement.dataset.action),'focus-open');
    assert.strictEqual(await page.$eval('.tabbar',el=>el.inert),false);
    await page.setViewport({ width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true });
    assert.ok(await page.$eval('.editor-operational .bar p',el=>el.textContent.includes('1/2 serie confermate')));
    await page.click('#timerBar [data-action="rest-skip"]');
    // Exercise the same delegated undo action after closing the full-screen overlay.
    const undoSelector = '[data-ex-card="'+target.ex+'"] [data-action="done"][data-set="'+target.set+'"]';
    await page.$eval(undoSelector, el => el.click());
    const afterUndo = await page.$eval('.editor-operational .bar p',el=>el.textContent);
    assert.ok(afterUndo.includes('0/2 serie confermate'), JSON.stringify({target, afterUndo}));
    console.log('PASS one-tap guided confirmation, next set and undo');
    // A replacement is an independent exercise: never carry its old load or confirmed sets.
    const snapshot=await page.evaluate(()=>JSON.stringify(drafts));
    await page.evaluate(()=>{const ex=ensureDraft(selected)[0];ex.sets[0].kg="77";persistDrafts();render(true);});
    await page.$eval('[data-ex-card="0"] [data-action="toggle-sub-picker"]',el=>el.click());
    const candidate=await page.$eval('[data-ex-card="0"] [data-action="apply-sub"]',el=>el.dataset.name);
    await page.$eval('[data-ex-card="0"] [data-action="apply-sub"]',el=>el.click());
    const substitution=await page.evaluate(()=>({name:drafts[selected][0].name,kg:drafts[selected][0].sets[0].kg,history:drafts[selected][0].lastSets.length}));
    assert.equal(substitution.name,candidate);assert.equal(substitution.kg,"");assert.equal(substitution.history,0);
    await page.evaluate(raw=>{drafts=JSON.parse(raw);persistDrafts();render(true);},snapshot);
    // A genuine race: a notification is submitting the original set. The
    // bridge double refuses release, as native SetLog does during SENDING.
    await page.evaluate(()=>{
      window.oldTestV3=nativeV3;
      const id=ensureDraft(selected)[0].sets[0].clientId;
      window.testSendingBridge={version:()=>6,getSetLog:()=>JSON.stringify({pending:{clientId:id,status:"sending"},done:[]}),
        releaseSet(){},clearReadySet(){},armReadySet(){return false;},setSession(){}};
      nativeV3=()=>window.testSendingBridge;
    });
    await page.$eval('[data-ex-card="0"] [data-action="toggle-sub-picker"]',el=>el.click());
    await page.$eval('[data-ex-card="0"] [data-action="apply-sub"]',el=>el.click());
    assert.match(await page.$eval('.editor-notice',el=>el.textContent),/registrazione dal blocco schermo ancora in corso/);
    assert.equal(await page.evaluate(()=>drafts[selected][0].name),"Panca piana");
    await page.evaluate(raw=>{nativeV3=window.oldTestV3;drafts=JSON.parse(raw);editorNotice="";persistDrafts();render(true);},snapshot);

    await page.evaluate(()=>{ensureDraft(selected)[0].sets[0].done=true;render(true);});
    assert.equal(await page.$('[data-ex-card="0"] [data-action="toggle-sub-picker"]'),null);
    await page.evaluate(raw=>{drafts=JSON.parse(raw);persistDrafts();render(true);},snapshot);
    await page.$eval('[data-ex-card="0"] [data-action="exercise-history"]',el=>el.click());
    await page.waitForSelector('.exercise-series-comparison');
    assert.match(await page.$eval('.exercise-series-comparison',el=>el.textContent),/Confronto serie per serie/);
    const recentSnapshot=await page.evaluate(()=>JSON.stringify(data.recent));
    await page.evaluate(()=>{
      data.recent=[
        {date:"2009-12-06",code:"A",items:[{name:"Panca piana",sets:[{kg:25,reps:8}]}]},
        {date:"2009-12-05",code:"A",items:[{name:"Panca piana manubri",sets:[{kg:12,reps:8}]}]},
        {date:"2009-12-01",code:"A",items:[{name:"Panca piana",sets:[{kg:20,reps:8}]}]}
      ];
      recordModel=null;render(true);
    });
    assert.match(await page.$eval('.exercise-series-comparison',el=>el.textContent),/20 → 25 kg.*\+5 kg/);
    await page.setViewport({width:320,height:640,deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await page.evaluate(()=>document.documentElement.setAttribute('data-text-scale','xl'));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    assert.ok(await page.$eval('.exercise-series-comparison',el=>el.scrollWidth<=el.clientWidth));
    await page.evaluate(raw=>{data.recent=JSON.parse(raw);recordModel=null;document.documentElement.removeAttribute('data-text-scale');render(true);},recentSnapshot);
    await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
    await page.$eval('[data-view-root="record-detail"] [data-action="back"]',el=>el.click());
    assert.equal(await page.evaluate(()=>view),"editor");
    console.log("PASS safe exercise variant replacement, confirmed-set protection and direct exercise history");
    console.log("PASS operational editor, first exercise visible, single expandable coach, timer and confirmed volume");
    await page.click('.tab-btn[data-action="today"]');
    await page.waitForSelector('[data-chart="muscle-balance"]');
    const volumeText = await page.$eval('[data-chart="muscle-balance"]', el=>el.textContent);
    assert.ok(volumeText.includes('1 serie principali'), volumeText);
    assert.ok(volumeText.includes('Precedenti: 1'), volumeText);
    await page.click('[data-chart="muscle-balance"] [data-action="charts"]');
    await page.waitForSelector('[data-view-root="charts"] [data-chart="muscle-balance"] details summary');
    const chartText = await page.$eval('[data-view-root="charts"] [data-chart="muscle-balance"]', el=>el.textContent);
    assert.ok(chartText.includes('1 serie principali') && chartText.includes('Precedenti: 1'), chartText);
    await page.click('[data-view-root="charts"] [data-chart="muscle-balance"] details summary');
    assert.ok(await page.$eval('[data-view-root="charts"] [data-chart="muscle-balance"] details', el=>el.open));
    assert.ok(await page.$eval('[data-view-root="charts"] [data-chart="muscle-balance"] details', el=>el.textContent.includes('Panca piana')));
    console.log('PASS matching Today and Progress charts volume, previous week and expandable exercise detail');
    const recoveryUi = await page.evaluate(()=>({text:document.body.textContent,dots:document.querySelectorAll(".m3-vital-card .m3-spark circle").length,zones:document.querySelectorAll(".m3-zone-row").length}));
    assert.ok(recoveryUi.text.includes("Nessun punteggio fisiologico calcolato"),recoveryUi.text.slice(0,200));
    assert.strictEqual(recoveryUi.dots,0);
    assert.strictEqual(recoveryUi.zones,0);
    console.log("PASS missing Health Connect data does not produce invented charts or scores");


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
    assert.ok(balanceText.includes('Piano stimato') && balanceText.includes('Consumo stimato'), balanceText.slice(0, 240));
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

    // Brand consistency across both themes and small screens with large text.
    // These are static layout checks, not animation tests: finish font/layout
    // and disable motion just for this matrix rather than sample a transient view.
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    for (const theme of ['dark','light']) {
      await page.evaluate(t=>{document.documentElement.setAttribute('data-theme',t);},theme);
      for (const width of [390,320]) {
        await page.setViewport({width,height:844,deviceScaleFactor:1,isMobile:true,hasTouch:true});
        await page.evaluate(w=>{document.documentElement.setAttribute('data-text-scale',w===320?'xl':'normal');},width);
        for (const action of ['today','view-editor','progress-overview','weight','settings']) {
          await page.$eval('.tab-btn[data-action="'+action+'"]',el=>el.click());
          await page.waitForFunction(a=>document.querySelector('.tab-btn[aria-current="page"]')?.dataset.action===a,{},action);
          await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
          const info=await page.evaluate(()=>{
            const tab=document.querySelector('.tab-btn[aria-current="page"]');
            const rgb=c=>c.match(/\d+/g).slice(0,3).map(Number);
            const l=c=>rgb(c).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
            const css=getComputedStyle(tab), ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
            const expected=getComputedStyle(document.documentElement).getPropertyValue('--brand-soft-ink').trim();
            const probe=document.createElement('span');probe.style.color=expected;document.body.appendChild(probe);
            const expectedColor=getComputedStyle(probe).color;probe.remove();
            const overflow=[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&e.getBoundingClientRect().width>0).slice(0,8).map(e=>({tag:e.tagName,cls:String(e.className),right:Math.round(e.getBoundingClientRect().right)}));
            return {width:document.documentElement.scrollWidth,
              active:css.color,expectedColor,contrast:ratio(l(css.color),l(css.backgroundColor)),overflow,
              progressFits:[...document.querySelectorAll('.progress-tab')].filter(e=>e.getBoundingClientRect().width>0).every(e=>e.scrollWidth<=e.clientWidth),
              navFits:[...document.querySelectorAll('.tab-btn > span')].every(e=>e.scrollWidth<=e.clientWidth)};
          });
          assert.ok(info.width<=width&&info.navFits&&info.progressFits&&info.active===info.expectedColor&&info.contrast>=4.5,JSON.stringify({theme,width,action,info}));
        }
      }
    }
    await page.evaluate(()=>document.documentElement.removeAttribute('data-text-scale'));
    await page.emulateMediaFeatures([]);
    await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
    console.log('PASS consistent selected navigation, all five views at 390/320px and large text');


    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.click('[data-action="settings"]');
    await page.waitForFunction(() => document.body.textContent.includes('Corpo e bilancio'), { timeout: 4000 });

    // Unified update card: PWA/native states and changelog through the actual Settings view.
    await page.waitForSelector('.update-card');
    const card = await page.$eval('.update-card', el => ({
      heading: el.querySelector('h3').textContent,
      version: el.querySelector('.update-version').textContent,
      actions: [...el.querySelectorAll('.update-actions button')].map(b => b.textContent)
    }));
    assert.strictEqual(card.heading, 'Aggiornamento app');
    assert.ok(card.version.includes('Web v3.53.22'));
    assert.deepStrictEqual(card.actions, ['Controlla aggiornamenti', 'Novità']);
    await page.evaluate(() => document.querySelector('.update-card [data-action="show-changelog"]').click());
    await page.waitForSelector('#palChangelogModal');
    assert.ok(await page.$eval('#palChangelogModal .m3-cl-block:first-child', el => el.textContent.includes('v3.53.22')));
    await page.evaluate(() => document.querySelector('#palChangelogModal .m3-cl-close').click());
    const nativeStates = await page.evaluate(() => {
      const originalNative = nativeV6;
      try {
        nativeV6 = () => ({ appVersion: () => '1.0.63', checkUpdateNow: () => {} });
        const reads = [];
        const now = Date.now();
        // Fixtures reproduce the Android bridge, including disabled/migrated
        // cache emitted by 1.0.63 and timestamp-less successful legacy responses.
        for (const info of [
          {current:'1.0.63',latest:'1.0.63',update:false,url:'',lastCheck:0},
          {current:'1.0.62',latest:'1.0.62',update:false,url:'',lastCheck:0},
          {current:'1.0.63',latest:'1.0.64',update:true,url:'test',lastCheck:0},
          {current:'1.0.63',latest:'1.0.63',update:false,lastCheck:now},
          {current:'1.0.63',latest:'1.0.64',update:true,url:'test',lastCheck:now},
          {current:'1.0.63',latest:'1.0.64',update:false,url:'test',lastCheck:now,error:'offline'},
          {current:'1.0.63',latest:'1.0.63',update:false,lastCheck:now+60000},
          {current:'1.0.63',latest:'1.0.63',update:false},
          {current:'1.0.63',latest:'1.0.64',update:true,url:'test'}
        ]) {
          window.palestraUpdateResult(JSON.stringify(info));
          const root = document.querySelector('.update-card');
          reads.push({status:root.querySelector('[role="status"]').textContent, hasInstall:!!root.querySelector('[data-action="apk-download"]'), version:root.querySelector('.update-version').textContent});
        }
        return reads;
      } finally {
        nativeV6 = originalNative;
        apkUpdateInfo = null;
        render(true);
      }
    });
    for (const i of [0,1,2,6]) {
      assert.match(nativeStates[i].status, /da verificare/i, 'Unverified native catalog must be neutral, case ' + i);
      assert.strictEqual(nativeStates[i].hasInstall,false);
    }
    assert.ok(nativeStates[3].status.includes('Sei già all’ultima versione'));
    assert.ok(nativeStates[3].version.includes('Android 1.0.63 · Web v3.53.22'));
    assert.strictEqual(nativeStates[3].hasInstall,false);
    assert.ok(nativeStates[4].status.includes('Nuova versione 1.0.64 disponibile'));
    assert.strictEqual(nativeStates[4].hasInstall,true);
    assert.ok(nativeStates[5].status.includes('Impossibile controllare'));
    assert.strictEqual(nativeStates[5].hasInstall,false);
    assert.ok(nativeStates[7].status.includes('Sei già all’ultima versione'),'Legacy bridge only emits successful result or error');
    assert.strictEqual(nativeStates[8].hasInstall,true, 'Existing Android versions can still discover the next APK');
    console.log('PASS unified update card: new/migrated unchecked, confirmed, offline, clock rollback and legacy bridge');

    // Health Connect daily aggregates expire at midnight Rome, even if the
    // server fixture's today is still from a different day. No production reads.
    const dailyHealth = await page.evaluate(() => {
      const originalNative = nativeV3, originalNow = Date.now;
      const previousCache = healthCache, previousReadAt = healthReadAt;
      const previousRequestDay = healthRequestDay, previousDailyDay = healthDailyDay;
      const previousReading = healthReading;
      const fixture = {steps:1234,caloriesBurned:567,distanceKm:1.75,weightKg:72.4,hr:60,
        workouts:[{title:'Corsa sintetica',date:'2026-12-29',min:20,source:'fake'}]};
      nativeV3 = () => ({
        version:()=>16,
        healthStatus:()=>JSON.stringify({available:true,steps:true,calories:true,distance:true,weight:true,heart:true,workouts:true}),
        healthRead:()=>{}
      });
      const readCard = () => [...document.querySelectorAll('.settings-flow article.card')].find(el=>el.querySelector('h3')?.textContent.startsWith('Health Connect')).textContent;
      try {
        Date.now = () => Date.parse('2026-12-29T22:59:30Z');
        healthReading = false;
        nativeHealthKick();
        window.palestraHealthResult(JSON.stringify(fixture));
        const fresh = readCard();
        const todaySessionSteps = healthForSession('2026-12-29','A').steps;
        Date.now = () => Date.parse('2026-12-29T23:00:15Z');
        tickSessionClock();
        const midnight = readCard();
        const midnightBalance = balanceContext('2026-12-30').health;
        // A request started yesterday but completed today still cannot prove
        // today's aggregates; even a successful callback must be neutral.
        Date.now = () => Date.parse('2026-12-29T22:59:59Z');
        nativeHealthKick();
        Date.now = () => Date.parse('2026-12-29T23:00:15Z');
        window.palestraHealthResult(JSON.stringify(fixture));
        const crossing = readCard();
        nativeHealthKick();
        window.palestraHealthResult(JSON.stringify({...fixture,steps:0,stepsByDay:[{date:'2026-12-30',steps:5000}],caloriesBurned:20,distanceKm:0}));
        const refreshed = readCard();
        const zeroSessionSteps = healthForSession('2026-12-30','A').steps;
        nativeHealthKick();
        window.palestraHealthResult(JSON.stringify({stepsHistoryStatus:'partial',stepsUnavailableDates:['2026-12-30'],stepsByDay:[{date:'2026-12-29',steps:1000}]}));
        const partial = readCard();
        nativeHealthKick();
        window.palestraHealthResult(JSON.stringify({stepsHistoryStatus:'complete',stepsUnavailableDates:[],stepsByDay:[]}));
        const missing = readCard();
        return {fresh,midnight,crossing,refreshed,midnightBalance,todaySessionSteps,zeroSessionSteps,partial,missing};
      } finally {
        Date.now = originalNow; nativeV3=originalNative;
        healthCache=previousCache;healthReadAt=previousReadAt;healthReading=previousReading;
        healthRequestDay=previousRequestDay;healthDailyDay=previousDailyDay;
        render(true);
      }
    });
    // Real page functions: synthetic native payloads only; build Telegram text
    // without calling any send method. Old Android has unverified coverage.
    const heart = await page.evaluate(() => {
      const previous = healthCache, previousWindow = lastHealthWindow, originalNative = nativeV3, previousReading = healthReading;
      const date = data.today, code = 'A', hr = {avg:120,max:155,n:4};
      const readCard = () => [...document.querySelectorAll('.settings-flow article.card')].find(el=>el.querySelector('h3')?.textContent.startsWith('Health Connect')).textContent;
      const result = () => ({
        summary:paintHealthBits(date,code), export:verifiedSessionHeart(date,code),
        telegram:buildTelegramSessionMsg(code,date,{},[],0,[]),
        settings:readCard()
      });
      try {
        nativeV3 = () => ({
          version:()=>16,
          healthStatus:()=>JSON.stringify({available:true,heart:true,workouts:true}),
          healthRead:()=>{}
        });
        healthReading=false;
        lastHealthWindow = {date,code,start:100,end:200};
        healthCache = {heartHistoryStatus:'partial',partialOpenHr:hr,
          workouts:[{date,source:'zepp',title:'Test sintetico',partialHr:hr}]};
        render(true);
        const partial = result();
        healthCache = {heartHistoryStatus:'unavailable'};
        render(true);
        const unavailable = result();
        healthCache = {openHr:hr};
        render(true);
        const legacy = result();
        healthCache = {heartHistoryStatus:'complete',openHr:hr};
        render(true);
        const complete = result();
        const mismatched = verifiedSessionHeart(date,'B');
        return {partial,unavailable,legacy,complete,mismatched};
      } finally {nativeV3=originalNative;healthCache=previous;lastHealthWindow=previousWindow;healthReading=previousReading;render(true);}
    });
    assert.match(heart.partial.summary,/media 120 bpm.*Lettura parziale/);
    assert.match(heart.partial.settings,/Lettura parziale/);
    assert.strictEqual(heart.partial.export,null);
    assert.doesNotMatch(heart.partial.telegram,/Cuore:/);
    assert.match(heart.unavailable.summary,/Lettura non disponibile/);
    assert.strictEqual(heart.unavailable.export,null);
    assert.match(heart.legacy.summary,/Copertura non verificata/);
    assert.strictEqual(heart.legacy.export,null);
    assert.strictEqual(heart.complete.export.avg,120);
    assert.match(heart.complete.telegram,/Cuore: media 120 bpm/);
    assert.strictEqual(heart.mismatched,null);
    assert.strictEqual(dailyHealth.todaySessionSteps,1234);
    assert.strictEqual(dailyHealth.zeroSessionSteps,0);
    assert.ok(dailyHealth.partial.includes('Storico passi parziale'));
    assert.ok(!dailyHealth.partial.includes('Passi oggi'));
    assert.ok(dailyHealth.missing.includes('Nessun dato passi disponibile per oggi'));
    assert.ok(!dailyHealth.missing.includes('Passi oggi'));
    for (const label of ['Passi oggi','Calorie bruciate oggi','Distanza oggi']) {
      assert.ok(dailyHealth.fresh.includes(label), label + ' must be shown for a current-day read');
      for (const key of ['midnight','crossing'])
        assert.ok(!dailyHealth[key].includes(label), label+' must not mislabel stale daily values in '+key);
      assert.ok(dailyHealth.refreshed.includes(label), label+' must return after a fresh read');
    }
    assert.match(dailyHealth.refreshed,/Passi oggi · 0/);
    for (const key of ['steps','caloriesBurned','distanceKm']) assert.ok(!(key in dailyHealth.midnightBalance));
    assert.equal(dailyHealth.midnightBalance.weightKg,72.4);
    for(const key of ['midnight','crossing']) {
      assert.match(dailyHealth[key],/dati di oggi.*aggiorna/i, 'Explain stale data and offer refresh');
      assert.ok(dailyHealth[key].includes('Peso') && dailyHealth[key].includes('Frequenza cardiaca') && dailyHealth[key].includes('Corsa sintetica'));
    }
    console.log('PASS Health Connect settings Rome midnight, crossing request, current zero and retained historical values');

    async function tapText(label) {
      const handle = await page.evaluateHandle((text) => {
        const el = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text);
        if (el) el.scrollIntoView({ block: 'center' });
        return el || null;
      }, label);
      const el = handle.asElement();
      if (!el) throw new Error('missing button ' + label);
      await el.click();
    }
    async function selectedLook(label) {
      return page.evaluate((text) => {
        const on = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === text && el.classList.contains('is-on'));
        const group = on && on.parentElement;
        const off = group && [...group.querySelectorAll('button')].find((el) => el !== on);
        const bg = (node) => node ? getComputedStyle(node).backgroundColor : '';
        return {
          pressed: on ? on.getAttribute('aria-pressed') : '',
          onBg: bg(on),
          offBg: bg(off),
          distinct: !!(on && off && bg(on) !== bg(off))
        };
      }, label);
    }

    const bodySection = '[data-keep-open="settings-body"]';
    assert.equal(await page.$eval(bodySection,el=>el.open),false);
    await page.click(bodySection+' summary');
    assert.equal(await page.$eval(bodySection,el=>el.open),true);
    await tapText('Uomo');
    let look = await selectedLook('Uomo');
    assert.strictEqual(look.pressed, 'true', 'Uomo must be aria-pressed');
    assert.equal(await page.$eval(bodySection,el=>el.open),true,'Section stays open on re-render');
    assert.strictEqual(look.distinct, true, 'Uomo selection must be visible, got ' + JSON.stringify(look));
    await tapText('Donna');
    look = await selectedLook('Donna');
    assert.strictEqual(look.pressed, 'true');
    assert.strictEqual(look.distinct, true, 'Donna selection must be visible');
    await tapText('Formula');
    look = await selectedLook('Formula');
    assert.strictEqual(look.pressed, 'true');
    assert.strictEqual(look.distinct, true, 'Formula selection must be visible');
    await tapText('Watch');
    look = await selectedLook('Watch');
    assert.strictEqual(look.pressed, 'true');
    assert.strictEqual(look.distinct, true, 'Watch selection must be visible');
    await tapText('Massa');
    look = await selectedLook('Massa');
    assert.strictEqual(look.pressed, 'true');
    assert.strictEqual(look.distinct, true, 'Massa selection must be visible');
    assert.strictEqual(await page.$eval('#goalTarget', (el) => el.value), '300');
    await tapText('Definizione');
    await page.$eval('#bodyAge', (el) => { el.value = '42'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.$eval('#bodyHeight', (el) => { el.value = '160'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.$eval('#goalTarget', (el) => { el.value = '-350'; el.dispatchEvent(new Event('change', { bubbles: true })); });

    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('[data-action="back"]')].find((el) => el.getClientRects().length);
      if (btn) btn.click();
    });
    await page.click('[data-action="settings"]');
    await page.waitForFunction(() => document.body.textContent.includes('Corpo e bilancio'));
    const reopened = await page.evaluate(() => ({
      sex: [...document.querySelectorAll('[data-action="body-sex"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      bmr: [...document.querySelectorAll('[data-action="body-bmr"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      goal: [...document.querySelectorAll('[data-action="goal-mode"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      age: document.getElementById('bodyAge').value,
      height: document.getElementById('bodyHeight').value,
      target: document.getElementById('goalTarget').value
    }));
    assert.deepStrictEqual(reopened, { sex: 'Donna', bmr: 'Watch', goal: 'Definizione', age: '42', height: '160', target: '-350' });

    await page.reload({ waitUntil: 'networkidle0', timeout: 25000 });
    await page.evaluate(() => { const m = document.getElementById('palChangelogModal'); if (m) m.remove(); });
    await page.click('[data-action="settings"]');
    await page.waitForFunction(() => document.body.textContent.includes('Corpo e bilancio'));
    const reloaded = await page.evaluate(() => ({
      sex: [...document.querySelectorAll('[data-action="body-sex"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      bmr: [...document.querySelectorAll('[data-action="body-bmr"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      goal: [...document.querySelectorAll('[data-action="goal-mode"]')].find((el) => el.classList.contains('is-on')).textContent.trim(),
      age: document.getElementById('bodyAge').value,
      height: document.getElementById('bodyHeight').value,
      target: document.getElementById('goalTarget').value,
      profile: JSON.parse(localStorage.getItem('palestra-body-profile') || '{}'),
      storedGoal: JSON.parse(localStorage.getItem('palestra-calorie-goal') || '{}')
    }));
    assert.strictEqual(reloaded.sex, 'Donna');
    assert.strictEqual(reloaded.bmr, 'Watch');
    assert.strictEqual(reloaded.goal, 'Definizione');
    assert.strictEqual(reloaded.age, '42');
    assert.strictEqual(reloaded.height, '160');
    assert.strictEqual(reloaded.target, '-350');
    assert.strictEqual(reloaded.profile.sex, 'f');
    assert.strictEqual(reloaded.profile.bmrSource, 'watch');
    assert.strictEqual(reloaded.storedGoal.mode, 'cut');
    assert.strictEqual(reloaded.storedGoal.target, -350);
    const donna = await selectedLook('Donna');
    assert.strictEqual(donna.distinct, true, 'selection still visible after reload');
    console.log('PASS body and goal settings persist and show the selection');

    // Explicit consent, minimised payload, temporary session ID and opt-out.
    assert.equal(analyticsEvents.length,0,"analytics must never run by default");
    assert.equal(await page.$eval('[data-action="usage-toggle"]',el=>el.getAttribute("aria-pressed")),"false");
    await page.$eval('[data-action="usage-toggle"]',el=>el.click());
    await page.waitForNetworkIdle({idleTime:100});
    assert.equal(await page.$eval('[data-action="usage-toggle"]',el=>el.getAttribute("aria-pressed")),"true");
    for(const action of ["today","view-editor","progress-overview"]){
      await page.$eval('.tab-btn[data-action="'+action+'"]',el=>el.click());
      await page.waitForNetworkIdle({idleTime:100});
    }
    assert.ok(analyticsEvents.length>=3);
    const firstId=analyticsEvents[0].properties.distinct_id;
    for(const event of analyticsEvents){
      assert.ok(["palestra_opened","palestra_screen_viewed"].includes(event.event));
      assert.ok(event.properties.distinct_id===firstId&&firstId);
      assert.equal(event.properties.$process_person_profile,false);
      assert.equal(event.properties.$geoip_disable,true);
      assert.equal(event.properties.$ip,null);
      assert.ok(!event.headers.referer,"no referrer is transmitted");
      assert.ok(!event.headers.cookie,"no cookie is transmitted");
      assert.deepEqual(Object.keys(event.properties).sort(),
        ["$geoip_disable","$ip","$process_person_profile","app","distinct_id",...(event.event==="palestra_screen_viewed"?["screen"]:[])].sort());
      if(event.properties.screen)assert.ok(["today","overview","settings","history","charts","progress","records","report"].includes(event.properties.screen));
    }
    const beforeReload=analyticsEvents.length;
    await page.reload({waitUntil:"networkidle0"});
    assert.ok(analyticsEvents.slice(beforeReload).some(e=>e.event==="palestra_opened"&&e.properties.distinct_id!==firstId));
    await page.$eval('.tab-btn[data-action="settings"]',el=>el.click());
    await page.waitForNetworkIdle({idleTime:200});
    await page.$eval('[data-action="usage-toggle"]',el=>el.click());
    assert.equal(await page.$eval('[data-action="usage-toggle"]',el=>el.getAttribute("aria-pressed")),"false");
    await page.waitForNetworkIdle({idleTime:200});
    const afterDisable=analyticsEvents.length;
    await page.$eval('.tab-btn[data-action="today"]',el=>el.click());
    await page.reload({waitUntil:"networkidle0"});
    assert.equal(analyticsEvents.length,afterDisable,"no further events after disabling or reopening");
    console.log("PASS PostHog off by default, opt-in, minimal payload, session rotation, and opt-out");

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
