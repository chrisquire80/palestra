const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../..');
const state = {ok:true,today:'2026-12-16',suggested:'A',workouts:[{code:'A',focus:'Petto',exercises:[{name:'Panca',muscle:'Petto',sets:[{reps:8,kg:40}]}]}],recent:[],weights:[],records:[]};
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
      sessionStorage.setItem('palestra-test','1');
      localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');
      localStorage.setItem('palestra-seen-version','v3.53.15');
    });
    const url='http://127.0.0.1:'+server.address().port+'/index.html';
    await page.goto(url,{waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    assert.equal(await page.$$eval('.today-heat-cell',els=>els.length),28);
    // Pause a request, enqueue a new operation while it is in flight, then acknowledge only the older one.
    const queued=await page.evaluate(async()=>{
      await persistQueue([]);
      rpc=()=>new Promise(resolve=>{window.finishRpc=resolve;});
      enqueue({action:'saveWeight',requestId:'old',queuedAt:1,payload:{requestId:'old'}});
      await queuePersist;
      const flush=flushQueue();
      while(!window.finishRpc) await new Promise(r=>setTimeout(r,5));
      enqueue({action:'saveWeight',requestId:'new',queuedAt:2,payload:{requestId:'new'}});
      window.finishRpc({ok:true});
      await flush; await queuePersist;
      return {ram:loadQueue().map(x=>x.requestId),disk:(await readQueueIdb()).map(x=>x.requestId)};
    });
    assert.deepEqual(queued.ram,['new']);assert.deepEqual(queued.disk,['new']);
    // Explicitly block network during reload so the persisted operation cannot auto-flush.
    await page.evaluateOnNewDocument(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});});
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    assert.deepEqual(await page.evaluate(()=>loadQueue().map(x=>x.requestId)),['new']);
    console.log('PASS queue keeps concurrent addition and restores it after reload');
    const draftsTest=await page.evaluate(()=>{
      dateValue='2026-12-16';
      drafts={A:[{name:'Panca',sets:[{clientId:'localB',reps:'7',kg:'50',saved:false},{clientId:'match',saved:false}]}]};
      reconcileDraftsWithState({today:dateValue,workouts:[{code:'A',exercises:[{name:'Panca',todaySavedCount:2,sets:[{saved:true,savedId:'other',reps:12,kg:90},{saved:true,savedId:'match',reps:8,kg:45}]}]}]});
      const result=drafts.A[0].sets.map(st=>({saved:st.saved,kg:st.kg}));
      persistDrafts();
      dateValue='2026-12-15';drafts={B:[{name:'Curl',sets:[{reps:'8'}]}]};persistDrafts();
      return {result,first:loadPersistedDrafts('2026-12-16').A[0].sets[0].kg,second:loadPersistedDrafts('2026-12-15').B[0].name};
    });
    assert.deepEqual(draftsTest.result,[{saved:false,kg:'50'},{saved:true,kg:'45'}]);
    assert.equal(draftsTest.first,'50');assert.equal(draftsTest.second,'Curl');
    console.log('PASS stable series identity and independent drafts by date');
    await page.waitForFunction(()=>navigator.serviceWorker.controller !== null,{timeout:15000});
    page.removeAllListeners("request");
    await page.setRequestInterception(false);
    await page.setOfflineMode(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    assert.equal(await page.$$eval('.today-heat-cell',els=>els.length),28);
    assert.deepEqual(await page.evaluate(()=>loadQueue().map(x=>x.requestId)),['new']);
    console.log('PASS real offline reload serves versioned assets and restores queued data');
    await page.setOfflineMode(false);
    const other=await browser.newPage();
    await other.evaluateOnNewDocument(()=>{
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
      localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');
    });
    await other.setRequestInterception(true);
    other.on('request',req=>{
      if(req.url().startsWith('http://127.0.0.1:')) return req.continue();
      if(/script\.google/.test(req.url())) return req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(state)});
      return req.abort();
    });
    await other.goto(url,{waitUntil:'domcontentloaded'});
    await other.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'),{polling:100,timeout:15000});
    console.log('Second tab hydrated');
    await page.bringToFront();
    assert.deepEqual(await other.evaluate(()=>loadQueue().map(x=>x.requestId)),['new']);
    await page.evaluate(()=>{
      window.manualFlush=flushQueue; flushQueue=()=>Promise.resolve();
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});
      window.firstCalls=0;
      rpc=()=>{window.firstCalls++;return new Promise(resolve=>{window.finishFirst=resolve;});};
    });
    await other.evaluate(()=>{
      window.manualFlush=flushQueue; flushQueue=()=>Promise.resolve();
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});
      window.secondCalls=0;
      rpc=()=>{window.secondCalls++;return Promise.resolve({ok:true});};
    });
    await page.bringToFront();
    // Start the async call without a pending CDP evaluation, then poll with a
    // timer rather than requestAnimationFrame in potentially hidden tabs.
    await page.evaluate(()=>{window.firstFlush=manualFlush();});
    await page.waitForFunction(()=>typeof window.finishFirst==='function',{polling:100,timeout:15000});
    await other.evaluate(()=>{window.secondFlush=manualFlush();});
    await other.waitForFunction(()=>!!window.flushPromise,{polling:100,timeout:15000});
    assert.equal(await other.evaluate(()=>window.secondCalls),0);
    await page.evaluate(()=>window.finishFirst({ok:true}));
    await page.evaluate(()=>window.firstFlush);
    await other.evaluate(()=>window.secondFlush);
    assert.equal(await page.evaluate(()=>window.firstCalls),1);
    assert.equal(await other.evaluate(()=>window.secondCalls),0);
    assert.deepEqual(await other.evaluate(()=>loadQueue()),[]);
    assert.deepEqual(await other.evaluate(()=>readQueueIdb()),[]);
    console.log('PASS two tabs share one flush lock and the second never resends acknowledged data');
    await other.close();
    assert.deepEqual(errors,[]);
  } finally { if(browser) await browser.close(); await new Promise(r=>server.close(r)); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
