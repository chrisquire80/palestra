const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../..');
const state = {ok:true,today:'2026-12-19',suggested:'A',workouts:[{code:'A',focus:'Petto',exercises:[{name:'Panca',muscle:'Petto',sets:[{reps:8,kg:40},{reps:8,kg:40}]}]}],recent:[],weights:[],records:[]};
async function run() {
  const server = http.createServer((req,res)=>{
    const rel=new URL(req.url,'http://localhost').pathname.replace(/^\//,'')||'index.html';
    const file=path.resolve(root,rel);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
    const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2'};
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
    const page=await browser.newPage();
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:1});
    await page.setRequestInterception(true);
    page.on('request',req=>{
      if(req.url().startsWith('http://127.0.0.1:')) return req.continue();
      if(/script\.google/.test(req.url())) return req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(state)});
      return req.abort();
    });
    const errors=[];page.on('pageerror',e=>errors.push(String(e.message||e)));
    await page.evaluateOnNewDocument(()=>{
      Date.now=()=>Date.parse('2026-12-19T08:00:00Z')+Number(sessionStorage.getItem('test-elapsed')||0);
      sessionStorage.setItem('palestra-test','1');
      localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');
      localStorage.setItem('palestra-seen-version','v3.53.3');
    });
    const url='http://127.0.0.1:'+server.address().port+'/index.html';
    await page.goto(url,{waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    assert.equal(await page.$$eval('.today-heat-cell',els=>els.length),28);
    const setTime=async ms=>page.evaluate(ms=>{sessionStorage.setItem('test-elapsed',String(ms));tickSessionClock();},ms);
    const key='palestra-session-start-v2:2026-12-19|A';
    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector('[data-action="start-session"]');
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    await page.click('.tab-btn[data-action="today"]');
    await page.click('[data-action="start-workout"]');
    await page.waitForSelector('.bar [data-session-elapsed]');
    const start=await page.evaluate(k=>Number(localStorage.getItem(k)),key);
    assert.equal(start,Date.parse('2026-12-19T08:00:00Z'));
    await setTime(125000);
    assert.equal(await page.$eval('.bar [data-session-elapsed]',el=>el.textContent),'00:02:05');
    await page.click('[data-action="focus-open"]');
    await page.waitForSelector('.focus-session-clock [data-session-elapsed]');
    assert.equal(await page.$eval('.focus-session-clock [data-session-elapsed]',el=>el.textContent),'00:02:05');
    await page.keyboard.press('Escape');
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector('.bar [data-session-elapsed]');
    assert.equal(await page.$eval('.bar [data-session-elapsed]',el=>el.textContent),'00:02:05');
    await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});});
    await page.click('[data-ex-card="0"] [data-action="done"][data-set="0"]');
    await page.click('#saveBtn');
    await page.waitForSelector('[data-action="continue-session"]');
    await page.click('[data-action="continue-session"]');
    assert.equal(await page.evaluate(k=>Number(localStorage.getItem(k)),key),start);
    await setTime(20*60000);
    await page.waitForSelector('[data-ex-card="0"] [data-action="done"][data-set="1"]');
    await page.click('[data-ex-card="0"] [data-action="done"][data-set="1"]');
    await page.click('#saveBtn');
    await page.waitForSelector('.session-duration-confirm');
    assert.match(await page.$eval('.session-duration-confirm',el=>el.textContent),/00:20:00/);
    const final=await page.evaluate(()=>loadQueue().find(q=>q.payload.complete));
    assert.equal(final.sessionClock.start,start);assert.equal(final.sessionClock.end,start+20*60000);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    await page.evaluate(()=>{view='history';render();});
    assert.match(await page.$eval('.session-duration-pending',el=>el.textContent),/00:20:00.*In attesa/);
    await setTime(60*60000);
    await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});rpc=async(action,payload)=>({ok:true,savedMap:Object.fromEntries((payload.exercises||[]).flatMap(ex=>ex.sets.map(st=>[st.clientId,"row-"+st.clientId])))});});
    await page.evaluate(()=>flushQueue(true));
    assert.equal(await page.evaluate(()=>loadQueue().filter(q=>q.action==='saveSession').length),0);
    const record=await page.evaluate(()=>JSON.parse(localStorage.getItem('palestra-session-duration-v1'))['2026-12-19|A'][0]);
    assert.equal(record.end,start+20*60000);
    await page.evaluate(rows=>{data.recent=[{date:'2026-12-19',code:'A',sets:2,tonnage:640,rowIds:rows,items:[]},{date:'2026-12-19',code:'A',sets:2,tonnage:640,rowIds:['unrelated'],items:[]}];historyModel=null;view='history';render();},record.rows);
    assert.deepEqual(await page.$eval('.session-duration',els=>els.map(el=>el.textContent)),['Durata cronometrata · 00:20:00','Durata non registrata']);
    assert.deepEqual(errors,[]);
    console.log('PASS real entrypoint, no browse start, guide clock, reload, partial offline, final snapshot, delayed replay and diary');
  } finally { if(browser) await browser.close(); await new Promise(r=>server.close(r)); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
