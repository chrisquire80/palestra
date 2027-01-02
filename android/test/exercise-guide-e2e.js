const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),puppeteer=require('puppeteer-core');
const root=path.resolve(__dirname,'../..');
const state={ok:true,today:'2026-12-19',suggested:'A',workouts:[{code:'A',name:'Fixture',focus:'Fixture',exercises:[{name:'Chest Press (Converging)',kind:'strength',muscle:'Petto',sets:[{kg:40,reps:10},{kg:40,reps:10}]},{name:'Leg extension',kind:'strength',muscle:'Gambe',sets:[{kg:20,reps:10}]},{name:'Fixture non nota',kind:'strength',muscle:'Extra',sets:[{kg:5,reps:10}]}]}],recent:[],weights:[],records:[],exerciseMedia:[]};
async function run(){
 const server=http.createServer((req,res)=>{const rel=new URL(req.url,'http://localhost').pathname.replace(/^\//,'')||'index.html',file=path.resolve(root,rel);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome-stable',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const mode of ['dark','light','reduced']){
   const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[],writes=[];
   await page.setViewport({width:mode==='dark'?320:390,height:mode==='dark'?640:844,isMobile:true,hasTouch:true,deviceScaleFactor:1});
   if(mode==='reduced')await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
   page.on('pageerror',e=>errors.push(String(e.message||e)));
   await page.setRequestInterception(true);page.on('request',r=>{if(r.url().startsWith('http://127.0.0.1:'))return r.continue();if(/script\.google/.test(r.url())){const post=r.postData();if(post){try{let a=JSON.parse(post).action;if(a&&/^save|^delete|^update/i.test(a))writes.push(a);}catch{}}return r.respond({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(state)});}return r.abort();});
   await page.evaluateOnNewDocument(theme=>{Date.now=()=>Date.parse('2026-12-19T08:00:00Z');sessionStorage.setItem('palestra-test','1');localStorage.setItem('palestra-token','fake0123456789abcdef0123456789ab');localStorage.setItem('palestra-seen-version','v3.53.22');localStorage.setItem('palestra-theme',theme==='light'?'light':'dark');localStorage.setItem('palestra-text-scale',theme==='dark'?'xl':'normal');},mode);
   await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'networkidle0'});
   await page.waitForFunction(()=>window.queueHydrated&&document.querySelector('.today-screen'));
   await page.$eval('[data-action="start-workout"]',e=>e.click());
   const snapshot=()=>page.evaluate(()=>JSON.stringify(ensureDraft(selected).map(e=>({name:e.name,sets:e.sets.map(s=>({kg:s.kg,reps:s.reps,done:s.done,saved:s.saved,queued:s.queued,clientId:s.clientId}))}))));
   const before=await snapshot();
   await page.$eval('[data-ex-card="0"] [data-action="howto"]',e=>e.click());
   await page.waitForSelector('[data-view-root="howto"] .eg-guide',{visible:true});
   assert.match(await page.$eval('.eg-guide',e=>e.textContent),/Principali.*petto.*Secondari.*tricipiti/s);
   assert.equal(await page.$eval('.eg-guide [data-guide-scrub]',el=>el.value),'0');
   const initial=await page.$eval('.eg-stage',el=>el.innerHTML);
   assert.equal(await page.$eval('.tabbar',el=>getComputedStyle(el).display),'none');
   assert.equal(await page.$eval('.eg-guide',el=>el.scrollWidth<=el.clientWidth+1),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(mode==='reduced'){assert.equal(await page.$eval('[data-guide-action="play"]',e=>e.disabled),true);await page.$eval('[data-guide-action="end"]',e=>e.click());assert.notEqual(initial,await page.$eval('.eg-stage',e=>e.innerHTML));}
   else {await page.$eval('[data-guide-action="play"]',e=>e.click());await page.waitForFunction(()=>Number(document.querySelector('[data-guide-scrub]').value)>2);assert.notEqual(initial,await page.$eval('.eg-stage',e=>e.innerHTML));await page.$eval('[data-guide-action="play"]',e=>e.click());const paused=await page.$eval('.eg-stage',e=>e.innerHTML);await new Promise(r=>setTimeout(r,250));assert.equal(paused,await page.$eval('.eg-stage',e=>e.innerHTML));}
   await page.$eval('[data-guide-action="start"]',e=>e.click());assert.equal(initial,await page.$eval('.eg-stage',e=>e.innerHTML));
   assert.ok(await page.$('[data-action="howto-save-video"]'));assert.ok(await page.$('#howtoGallery'));
   await page.$eval('.eg-media-details summary',el=>el.click());
   await page.waitForSelector('#howtoVideo',{visible:true});
   await page.$eval('.eg-media-details summary',el=>el.click());
   if(process.env.SCREEN_DIR){await page.screenshot({path:process.env.SCREEN_DIR+'/guide-'+mode+'.png',fullPage:true});await page.screenshot({path:process.env.SCREEN_DIR+'/guide-viewport-'+mode+'.png'});}
   if(mode==='dark'){
     // A user-selected photo belongs to the originating exercise even if decoding
     // finishes after they have left the guide. Synthetic bytes, no network.
     await page.evaluate(()=>{window.__guideResize=resizeImageBlob;resizeImageBlob=()=>new Promise(resolve=>{window.__guideResolvePhoto=()=>resolve(new Blob(['fixture-photo'],{type:'image/png'}));}); const oldInput=document.getElementById('howtoGallery');const transfer=new DataTransfer();transfer.items.add(new File(['fixture-photo'],'fixture.png',{type:'image/png'}));oldInput.files=transfer.files;oldInput.dispatchEvent(new Event('change',{bubbles:true}));});
     await page.waitForFunction(()=>typeof window.__guideResolvePhoto==='function');
     await page.$eval('[data-view-root="howto"] [data-action="back"]',e=>e.click());
     await page.$eval('[data-ex-card="1"] [data-action="howto"]',e=>e.click());await page.waitForSelector('[data-exercise-guide="leg-extension"]',{visible:true});
     await page.evaluate(()=>{window.__guideResolvePhoto();resizeImageBlob=window.__guideResize;});
     await page.waitForFunction(async()=>!!(await loadHowtoPhoto('Chest Press (Converging)'))||!!(await loadHowtoPhoto('Leg extension')),{timeout:5000,polling:100});
     assert.equal(await page.evaluate(async()=>!!(await loadHowtoPhoto('Chest Press (Converging)'))),true,'Photo must be stored under originating exercise');
     assert.equal(await page.evaluate(async()=>!!(await loadHowtoPhoto('Leg extension'))),false,'Photo must never be stored under another exercise');
     assert.equal(await page.$('[data-view-root="howto"] .howto-photo'),null,'Photo must not appear on another exercise');
   }
   await page.$eval('[data-view-root="howto"] [data-action="back"]',e=>e.click());await page.waitForFunction(()=>view==='editor');assert.equal(await snapshot(),before);
   // Unknown exercise keeps original media workflow and never gets a misleading animation.
   await page.$eval('[data-ex-card="2"] [data-action="howto"]',e=>e.click());await page.waitForFunction(()=>view==='howto');await page.waitForSelector('[data-view-root="howto"] #howtoVideo',{visible:true});assert.equal(await page.$('[data-view-root="howto"] .eg-guide'),null);await page.$eval('[data-view-root="howto"] [data-action="back"]',e=>e.click());
   await page.$eval('[data-action="focus-open"]',e=>e.click());await page.waitForSelector('.focus-overlay .eg-preview',{visible:true});
   if(process.env.SCREEN_DIR)await page.screenshot({path:process.env.SCREEN_DIR+'/focus-'+mode+'.png'});
   await page.$eval('.focus-overlay .eg-preview',e=>e.click());await page.waitForSelector('[data-view-root="howto"] .eg-guide',{visible:true});
   await page.setOfflineMode(true);await page.$eval('[data-guide-action="end"]',el=>el.click());assert.notEqual(initial,await page.$eval('.eg-stage',e=>e.innerHTML));
   await page.evaluate(()=>window.palestraBack());await page.waitForSelector('.focus-overlay .eg-preview',{visible:true});assert.equal(await snapshot(),before);
   if(mode!=='reduced')assert.ok(await page.evaluate(()=>document.activeElement?.classList.contains('eg-preview')),'Focus restored to guide launcher');
   await page.setOfflineMode(false);await page.$eval('.focus-overlay [data-action="focus-confirm"]',e=>e.click());await page.waitForSelector('.focus-overlay.is-resting .focus-rest-ring',{visible:true});
   assert.ok(await page.evaluate(()=>ensureDraft(selected)[0].sets[0].done));assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await context.close();console.log('PASS offline original guide, pause/reduced motion, draft intact, Focus return, manual series and REST',mode);
  }
 }finally{if(browser)await browser.close();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
