const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../..');
const A = 'Chest Press (Converging)', B = 'Leg extension';
const aUrl = 'https://youtu.be/aaaaaaaaaaa', bUrl = 'https://youtu.be/bbbbbbbbbbb', edited = 'https://youtu.be/ccccccccccc';
const state = {ok:true,today:'2026-12-19',suggested:'A',workouts:[{code:'A',name:'Fixture',focus:'Fixture',exercises:[{name:A,kind:'strength',muscle:'Petto',sets:[{kg:40,reps:10}]},{name:B,kind:'strength',muscle:'Gambe',sets:[{kg:20,reps:10}]}]}],recent:[],weights:[],records:[],exerciseMedia:[{name:A,videoUrl:''},{name:B,videoUrl:bUrl}]};
const server = http.createServer((req,res)=>{
  const rel = new URL(req.url,'http://localhost').pathname.replace(/^\//,'') || 'index.html';
  const file = path.resolve(root,rel);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
async function waitFor(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out waiting for synthetic RPC');}
async function reply(req,result){await req.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(result)});}
async function fixture(browser,execute){
  const context=await browser.createBrowserContext(),page=await context.newPage(),pending=[],errors=[],unexpected=[];
  try {
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:1});
    page.on('pageerror',e=>errors.push(String(e.message||e)));
    await page.setRequestInterception(true);
    page.on('request',req=>{
      if(req.url().startsWith('http://127.0.0.1:'))return req.continue();
      if(/script\.google/.test(req.url())){
        let body={};try{body=JSON.parse(req.postData()||'{}');}catch{}
        if(body.action==='saveExerciseMedia'){pending.push({req,payload:body.payload});return;}
        if(/^save|^delete|^update/i.test(body.action||''))unexpected.push(body.action);
        return reply(req,state);
      }
      return req.abort();
    });
    await page.evaluateOnNewDocument(()=>{if(window.top!==window)return;Date.now=()=>Date.parse('2026-12-19T08:00:00Z');sessionStorage.setItem('palestra-test','1');localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');localStorage.setItem('palestra-seen-version','v3.53.22');});
    await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated&&document.querySelector('.today-screen'));
    await page.$eval('[data-action="start-workout"]',e=>e.click());
    const draft=()=>page.evaluate(()=>JSON.stringify(ensureDraft(selected)));
    const before=await draft();
    const open=async index=>{
      if(await page.evaluate(()=>view==='howto'))await page.$eval('[data-view-root="howto"] [data-action="back"]',e=>e.click());
      await page.$eval(`[data-ex-card="${index}"] [data-action="howto"]`,e=>e.click());
      await page.waitForSelector('[data-view-root="howto"] .eg-guide',{visible:true});
      await page.$eval('.eg-media-details',el=>{if(!el.open)el.querySelector('summary').click();});
      await page.waitForSelector('#howtoVideo',{visible:true});
    };
    const input=async value=>page.$eval('#howtoVideo',(el,val)=>{el.value=val;el.dispatchEvent(new Event('input',{bubbles:true}));},value);
    const save=async ()=>page.$eval('[data-action="howto-save-video"]',e=>e.click());
    const videoValue=()=>page.$eval('#howtoVideo',e=>e.value);
    const seed=async ()=>page.evaluate(async names=>{const c=document.createElement('canvas');c.width=c.height=2;const blob=await new Promise(r=>c.toBlob(r,'image/png'));for(const name of names)await storeHowtoPhoto(name,blob);},[A,B]);
    const hasPhoto=name=>page.evaluate(async n=>!!await loadHowtoPhoto(n),name);
    await execute({page,pending,open,input,save,videoValue,seed,hasPhoto});
    assert.equal(await draft(),before,'workout draft unchanged');assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  } finally {await context.close();}
}
const cases={
  async 'delete request succeeds but transaction aborts'({page,open,seed,hasPhoto}){
    await seed();await open(0);await page.waitForSelector('.howto-photo');
    await page.evaluate(()=>{const original=IDBObjectStore.prototype.delete;IDBObjectStore.prototype.delete=function(k){const tx=this.transaction,req=original.call(this,k);if(this.name==='photos')req.addEventListener('success',()=>tx.abort(),{once:true});return req;};});
    await page.$eval('[data-action="howto-photo-remove"]',e=>e.click());
    await page.waitForFunction(()=>!!document.querySelector('[data-view-root="howto"] .alert'));
    assert.equal(await hasPhoto(A),true,'aborted deletion preserves stored photo');
    assert.ok(await page.$('.howto-photo'),'photo stays visible on failure');
    assert.match(await page.$eval('[data-view-root="howto"] .alert',e=>e.textContent),/non.*(tolto|rimuov|elimin)/i);
  },
  async 'delayed deletion never clears another guide'({page,open,seed,hasPhoto}){
    await seed();await open(0);await page.waitForSelector('.howto-photo');
    await page.evaluate(()=>{const original=deleteHowtoPhoto;deleteHowtoPhoto=name=>new Promise((resolve,reject)=>{window.finishDelete=()=>original(name).then(resolve,reject);});});
    await page.$eval('[data-action="howto-photo-remove"]',e=>e.click());await page.waitForFunction(()=>typeof finishDelete==='function');
    await open(1);await page.waitForSelector('.howto-photo');const bSrc=await page.$eval('.howto-photo img',e=>e.src);
    await page.evaluate(()=>window.finishDelete());await page.waitForFunction(async name=>!(await loadHowtoPhoto(name)),{},A);
    assert.equal(await hasPhoto(B),true);assert.ok(await page.$('.howto-photo img'),'B preview must remain');assert.equal(await page.$eval('.howto-photo img',e=>e.src),bSrc,'B preview unchanged');
    assert.equal(await page.$('[data-view-root="howto"] .alert'),null);
  },
  async 'aborted photo replacement leaves previous photo'({page,open,seed,hasPhoto}){
    await seed();await open(0);await page.waitForSelector('.howto-photo');const oldSrc=await page.$eval('.howto-photo img',e=>e.src);
    await page.evaluate(()=>{const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){const tx=this.transaction,req=original.apply(this,args);if(this.name==='photos')req.addEventListener('success',()=>tx.abort(),{once:true});return req;};resizeImageBlob=async()=>new Blob(['synthetic replacement'],{type:'image/png'});const dt=new DataTransfer();dt.items.add(new File(['fixture'],'new.png',{type:'image/png'}));const el=document.getElementById('howtoGallery');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.waitForFunction(()=>!!document.querySelector('[data-view-root="howto"] .alert'));
    assert.equal(await hasPhoto(A),true);assert.equal(await page.$eval('.howto-photo img',e=>e.src),oldSrc,'old photo stays visible');assert.match(await page.$eval('[data-view-root="howto"] .alert',e=>e.textContent),/non.*salv/i);
  },
  async 'successful deletion reflects a committed transaction'({page,open,seed,hasPhoto}){
    await seed();await open(0);await page.waitForSelector('.howto-photo');await page.$eval('[data-action="howto-photo-remove"]',e=>e.click());
    await page.waitForFunction(()=>document.querySelector('[data-view-root="howto"] .alert')?.textContent.includes('Ho tolto'));
    assert.equal(await hasPhoto(A),false);assert.equal(await hasPhoto(B),true);assert.equal(await page.$('.howto-photo'),null);
  },
  async 'delayed save success updates origin only'({page,pending,open,input,save,videoValue}){
    await open(0);await input(aUrl);await save();await waitFor(()=>pending.length===1);
    assert.equal(pending[0].payload.name,A);assert.equal(pending[0].payload.videoUrl,aUrl);
    await open(1);await input(edited);await reply(pending[0].req,{ok:true,exerciseMedia:[{name:A,videoUrl:aUrl},{name:B,videoUrl:bUrl}]});
    await page.waitForFunction(()=>!saving);assert.equal(await page.evaluate(()=>howtoVideoDraft),edited,'another exercise draft untouched');assert.equal(await videoValue(),edited);
    assert.equal(await page.$('[data-view-root="howto"] .alert'),null,'no stale success');
    assert.equal(await page.evaluate(name=>exerciseMediaOf(name).videoUrl,A),aUrl,'confirmed origin media updated');
    assert.equal(await page.$eval('[data-action="howto-save-video"]',e=>e.disabled),false);
  },
  async 'delayed rejected save does not display on different exercise'({page,pending,open,input,save,videoValue}){
    await open(0);await input(aUrl);await save();await waitFor(()=>pending.length===1);await open(1);
    await reply(pending[0].req,{ok:false,error:'Rifiuto sintetico A'});await page.waitForFunction(()=>!saving);
    assert.equal(await videoValue(),bUrl);assert.equal(await page.$('[data-view-root="howto"] .alert'),null);assert.match(await page.$eval('#errorToastText',e=>e.textContent),/Chest Press.*Rifiuto sintetico A/);
    assert.equal(await page.$eval('[data-action="howto-save-video"]',e=>e.disabled),false);
  },
  async 'offline video is not called saved when both queue stores fail'({page,open,input,save}){
    await open(0);await input(aUrl);await page.evaluate(()=>{rpc=async()=>{throw Error('offline sintetico');};enqueue=async item=>{window.failedItem=item;return null;};});await save();
    await page.waitForFunction(()=>!saving&&!!document.querySelector('[data-view-root="howto"] .alert'));
    assert.equal(await page.evaluate(()=>failedItem.payload.name),A);assert.match(await page.$eval('[data-view-root="howto"] .alert',e=>e.textContent),/non.*salvat/i);assert.equal(await page.$eval('#howtoVideo',e=>e.value),aUrl);
  },
  async 'offline video is queued with the originating name'({page,open,input,save}){
    await open(0);await input(aUrl);await page.setOfflineMode(true);await save();
    await page.waitForFunction(()=>!saving&&!!document.querySelector('[data-view-root="howto"] .alert'));
    assert.match(await page.$eval('[data-view-root="howto"] .alert',e=>e.textContent),/attesa di connessione/);
    const queued=await page.evaluate(async()=>await readQueueIdb());
    assert.ok(queued.some(x=>x.action==='saveExerciseMedia'&&x.payload.name=== 'Chest Press (Converging)'&&x.payload.videoUrl==='https://youtu.be/aaaaaaaaaaa'));
    await open(1);assert.equal(await page.$eval('#howtoVideo',e=>e.value),bUrl);
  },
  async 'typing during save keeps the newer draft'({page,pending,open,input,save,videoValue}){
    await open(0);await input(aUrl);await save();await waitFor(()=>pending.length===1);await input(edited);
    await reply(pending[0].req,{ok:true,exerciseMedia:[{name:A,videoUrl:aUrl},{name:B,videoUrl:bUrl}]});await page.waitForFunction(()=>!saving);
    assert.equal(await page.evaluate(()=>howtoVideoDraft),edited,'newer draft not overwritten');await page.evaluate(()=>render(true));assert.equal(await videoValue(),edited);assert.equal(await page.evaluate(name=>exerciseMediaOf(name).videoUrl,A),aUrl);
  }
};
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;let failures=0;try{browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});for(const [name,fn] of Object.entries(cases)){if(process.env.MEDIA_CASE&&!name.includes(process.env.MEDIA_CASE))continue;try{await fixture(browser,fn);console.log('PASS',name);}catch(e){failures++;console.error('FAIL',name,e.message);}}}finally{if(browser)await browser.close();server.close();}if(failures)process.exitCode=1;})().catch(err=>{console.error(err);process.exitCode=1;});
