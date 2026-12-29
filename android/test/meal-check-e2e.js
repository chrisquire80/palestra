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
   sessionStorage.setItem('palestra-test','1');localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');localStorage.setItem('palestra-seen-version','v3.53.19');
   window.hcCalls=[];window.PalestraNative={version:()=>16,startRest:()=>{},writeNutrition:json=>window.hcCalls.push(['write',JSON.parse(json)]),deleteNutrition:id=>window.hcCalls.push(['delete',id])};
  });
  const url='http://127.0.0.1:'+server.address().port+'/index.html';await page.goto(url,{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>window.queueHydrated&&document.querySelector('.today-screen'));
  await page.evaluate(()=>{mealDay='Lunedì';nowPartsRome=()=>({date:'2026-12-14',hour:12,minute:0});openWeightSub('piano');});
  const sel='[data-action="meal-confirm"]';
  await page.waitForSelector(sel);
  await page.evaluate(()=>{window.mealPayloads=[];rpc=(action,payload)=>new Promise(r=>{window.mealPayloads.push(payload);window.finishMeal=r;});});
  await page.click(sel);await page.waitForFunction(()=>typeof window.finishMeal==='function');
  const pending=await page.evaluate(()=>({done:mealIsDone('Pasto test','2026-12-14'),hc:hcCalls.length}));
  assert.deepEqual(pending,{done:false,hc:0},'No confirmed or HC state before response');
  await page.evaluate(()=>window.finishMeal({ok:false,error:'Rifiutato'}));
  await page.waitForFunction(()=>document.querySelector('#pendingStatus').textContent.includes('rifiutata'));
  assert.deepEqual(await page.evaluate(()=>({done:mealIsDone('Pasto test','2026-12-14'),hc:hcCalls.length,queued:loadQueue().length})),{done:false,hc:0,queued:1},'Rejected meal must remain queued without local or native confirmation');
  await page.evaluate(()=>{delete window.finishMeal;});
  await page.click('[data-action="flush"]');await page.waitForFunction(()=>typeof window.finishMeal==='function');
  await page.evaluate(()=>window.finishMeal({ok:true,mealChecks:[{date:'2026-12-14',meal:'Pasto test',done:'TRUE'}]}));
  await page.waitForFunction(()=>document.querySelector('[data-action="meal-confirm"]').getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-action="meal-confirm"]').disabled);
  assert.equal(await page.evaluate(()=>hcCalls.length),1);
  await page.evaluate(()=>{delete window.finishMeal;});
  await page.click(sel);await page.waitForFunction(()=>typeof window.finishMeal==='function');
  const ops=await page.evaluate(()=>mealPayloads);
  assert.ok(ops[0].operationId);
  assert.equal(ops[0].operationId,ops[1].operationId,'retry keeps operation id');
  assert.equal(ops[0].requestId,ops[2].requestId,'later choice keeps meal row key');
  assert.notEqual(ops[0].operationId,ops[2].operationId,'later choice has new operation id');
  await page.evaluate(()=>window.finishMeal({ok:true,replayed:true,checks:[{date:'2026-12-14',meal:'Pasto test',done:true}]}));
  await page.waitForFunction(()=>document.querySelector('[data-action="meal-confirm"]').getAttribute('aria-pressed')==='true'&&!document.querySelector('[data-action="meal-confirm"]').disabled&&document.body.textContent.includes('Modifica superata'));
  assert.equal(await page.evaluate(()=>loadQueue().length),0);
  assert.equal(await page.evaluate(()=>hcCalls.length),1,'superseded uncheck must not delete native record');
  assert.deepEqual(errors,[]);
  console.log('PASS meal rejection does not record local or native state');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
