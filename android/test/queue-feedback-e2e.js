const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../..');
const state = {ok:true,today:'2026-12-14',suggested:'A',workouts:[{code:'A',focus:'Test',exercises:[{name:'Test',sets:[{kg:10,reps:5}]}]}],recent:[],weights:[],records:[],mealChecks:[],mealPlan:{days:[{name:'Lunedì',totals:{kcal:400,prot:20,carb:40,fat:10},meals:[{name:'Pasto test',macros:{kcal:400,prot:20,carb:40,fat:10}}]}]}};
async function run(){
 const server=http.createServer((req,res)=>{
  const rel=new URL(req.url,'http://localhost').pathname.replace(/^\//,'')||'index.html';
  const file=path.resolve(root,rel);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;try{
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:1});
  await page.setRequestInterception(true);
  page.on('request',req=>{
   if(req.url().startsWith('http://127.0.0.1:'))return req.continue();
   if(/script\.google/.test(req.url()))return req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(state)});
   return req.abort();
  });
  const errors=[];page.on('pageerror',e=>errors.push(String(e.message||e)));
  await page.evaluateOnNewDocument(()=>{
   sessionStorage.setItem('palestra-test','1');localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');localStorage.setItem('palestra-seen-version','v3.53.21');
   window.hcCalls=[];window.PalestraNative={version:()=>16,startRest:()=>{},writeNutrition:json=>window.hcCalls.push(['write',JSON.parse(json)]),deleteNutrition:id=>window.hcCalls.push(['delete',id])};
  });
  const url='http://127.0.0.1:'+server.address().port+'/index.html';await page.goto(url,{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>window.queueHydrated&&document.querySelector('.today-screen'));
  const sel='[data-action="flush"]';
  await page.evaluate(async()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
    await enqueue({action:'saveWeight',requestId:'synthetic-weight',queuedAt:Date.now(),payload:{requestId:'synthetic-weight'},lastError:'timeout'});
  });
  await page.waitForSelector(sel);
  await page.click(sel);
  assert.match(await page.$eval('#pendingBanner',el=>el.textContent),/offline|connessione/i);
  assert.equal(await page.evaluate(()=>loadQueue().length),1);
  // Online refusal while automatic flush is already in flight; manual click
  // waits for that operation and then retries remaining item once.
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});
    window.calls=[];rpc=(a,p)=>{window.calls.push({a,p});return new Promise((resolve,reject)=>window.pendingRpc={resolve,reject});};
    window.autoFlush=flushQueue();
  });
  await page.waitForFunction(()=>window.calls.length===1);
  await page.click(sel);
  await page.waitForFunction(()=>document.querySelector('#pendingSend').disabled);
  assert.match(await page.$eval('#pendingStatus',el=>el.textContent),/Sincronizzazione in corso/);
  await page.evaluate(()=>window.pendingRpc.resolve({ok:false,error:'fake secret'}));
  await page.waitForFunction(()=>window.calls.length===2);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),await page.evaluate(()=>window.calls[1]));
  await page.evaluate(()=>window.pendingRpc.reject(new Error('Failed to fetch secret')));
  await page.waitForFunction(()=>!document.querySelector('#pendingSend').disabled);
  assert.match(await page.$eval('#pendingStatus',el=>el.textContent),/Peso: Connessione/);
  assert.ok(!(await page.$eval('#pendingStatus',el=>el.textContent)).includes('secret'));
  assert.equal(await page.evaluate(()=>loadQueue().length),1);
  assert.equal(await page.evaluate(async()=>(await readQueueIdb()).length),1);
  await page.click(sel);await page.waitForFunction(()=>calls.length===3);
  await page.evaluate(()=>window.pendingRpc.resolve({ok:true,weights:[]}));
  await page.waitForFunction(()=>document.querySelector('#pendingStatus').textContent.includes('completata'));
  assert.equal(await page.evaluate(()=>loadQueue().length),0);
  assert.equal(await page.evaluate(async()=>(await readQueueIdb()).length),0);
  // Legacy meal queue: ISO date with timezone and FALSE string from Sheet.
  await page.evaluate(async()=>{
    await enqueue({action:'saveMealCheck',requestId:'mealcheck-2026-12-14-Pasto-test',queuedAt:Date.now(),payload:{requestId:'mealcheck-2026-12-14-Pasto-test',date:'2026-12-14',meal:'Pasto test',done:false},lastError:'sync failed'});
  });
  await page.click(sel);await page.waitForFunction(()=>calls.length===4);
  assert.equal(await page.evaluate(()=>calls[3].a),'getState','legacy pending operation must be reconciled read-only');
  await page.evaluate(()=>window.pendingRpc.resolve({ok:true,today:'2026-12-14',mealChecks:[{date:'2026-12-13T23:00:00.000Z',meal:'Pasto test',done:'FALSE'}]}));
  await page.waitForFunction(()=>loadQueue().length===0);
  assert.equal(await page.evaluate(()=>mealIsDone('Pasto test','2026-12-14')),false);
  assert.equal(await page.evaluate(()=>hcCalls.length),0,'Legacy replay does not invent native export');
  assert.deepEqual(errors,[]);
  console.log('PASS queue manual retry visible and durable');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
