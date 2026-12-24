const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '../..');
const state = {ok:true,today:'2026-12-19',suggested:'A',workouts:[{code:'A',focus:'Petto',exercises:[{name:'Panca',muscle:'Petto',sets:[{reps:8,kg:40}]},{name:'Croci',muscle:'Petto',sets:[{reps:8,kg:25}]},{name:'Rematore',muscle:'Dorso',sets:[{reps:8,kg:40}]}]}],recent:[],weights:[],records:[]};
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
      localStorage.setItem('palestra-seen-version','v3.53.16');
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!sessionStorage.getItem('test-offline')});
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
    await page.waitForSelector('[data-action="start-workout"]');
    await page.click('[data-action="start-workout"]');
    const entered=await page.evaluate(k=>({view,selected,dateValue,now:Date.now(),today:todayIso(),start:localStorage.getItem(k),bar:document.querySelector('.bar')?.textContent}),key);
    console.log("SESSION CLOCK ENTER",JSON.stringify(entered),errors);
    assert.equal(entered.view,'editor');assert.ok(entered.start,JSON.stringify(entered));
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
    assert.match(await page.$eval('.today-start', el=>el.textContent), /Riprendi allenamento/);
    await page.click('.tab-btn[data-action="view-editor"]');
    await page.waitForSelector('.bar [data-session-elapsed]');
    assert.equal(await page.$eval('.bar [data-session-elapsed]',el=>el.textContent),'00:02:05');
    await page.evaluate(()=>sessionStorage.setItem('test-offline','1'));
    await page.$eval('[data-ex-card="1"] [data-action="skip"]',el=>el.click());
    await page.$eval('[data-ex-card="0"] [data-action="done"][data-set="0"]',el=>el.click());
    const partialBefore=await page.evaluate(()=>({view,stats:draftSaveStats(ensureDraft(selected)),bar:document.querySelector('.bar')?.textContent}));
    console.log("PARTIAL BEFORE",JSON.stringify(partialBefore),errors);
    assert.equal(partialBefore.stats.unsavedDone,1);assert.equal(partialBefore.stats.unsavedUndone,1);
    await page.$eval('#saveBtn',el=>el.click());
    await page.waitForFunction(()=>view==="confirm" && summary && summary.partial && !summary.complete,{timeout:10000}).catch(async e=>{console.log("PARTIAL ERROR",await page.evaluate(()=>({view,summary,saving,errorText,queue:loadQueue()})),errors);throw e;});
    await page.waitForSelector('[data-action="continue-session"]');
    await page.$eval('[data-action="continue-session"]',el=>el.click());
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Rematore, serie 1 da fare');
    assert.equal(await page.evaluate(k=>Number(localStorage.getItem(k)),key),start);
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated && document.querySelector('.today-screen'));
    assert.match(await page.$eval('.today-next',el=>el.textContent),/Rematore/);
    await page.setViewport({width:320,height:640,isMobile:true,hasTouch:true,deviceScaleFactor:1});
    await page.evaluate(()=>{localStorage.setItem('palestra-text-scale','xl');window.PalestraEnhancements.applyA11yPrefs();});
    await page.$eval('.today-start[data-action="resume-workout"]',el=>el.click());
    const resumed=await page.evaluate(()=>{
      const row=document.activeElement, r=row.getBoundingClientRect();
      return {exercise:row.closest('[data-ex-card]')?.dataset.exCard,label:row.getAttribute('aria-label'),
        y:window.scrollY,top:r.top,bar:document.querySelector('.editor-operational .bar').getBoundingClientRect().top,
        running:document.querySelector('.bar [data-session-elapsed]')?.textContent,
        next:row.querySelector('[data-action="done"]')?.textContent,
        queued:loadQueue().filter(x=>x.action==='saveSession').length};
    });
    assert.equal(resumed.exercise,'2');assert.equal(resumed.label,'Rematore, serie 1 da fare');
    assert.ok(resumed.y>0&&resumed.top>=0&&resumed.top<resumed.bar,JSON.stringify(resumed));
    assert.equal(resumed.running,'00:02:05');assert.equal(resumed.next,'Fatto');assert.equal(resumed.queued,1);
    await page.evaluate(()=>render(true));
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Rematore, serie 1 da fare');
    await setTime(20*60000);
    await page.$eval('[data-ex-card="2"] [data-action="done"][data-set="0"]',el=>el.click());
    const beforeFinal=await page.evaluate(()=>({view,stats:draftSaveStats(ensureDraft(selected)),bar:document.querySelector('.bar')?.textContent,queued:loadQueue().map(q=>({complete:q.payload.complete,date:q.payload.date}))}));
    console.log("SESSION CLOCK FINAL BEFORE",JSON.stringify(beforeFinal),errors);
    assert.equal(beforeFinal.stats.unsavedDone,1);assert.equal(beforeFinal.stats.unsavedUndone,0);
    await page.click('.tab-btn[data-action="today"]');
    assert.match(await page.$eval('.today-start', el=>el.textContent), /Concludi allenamento/);
    await page.$eval('.today-start', el=>el.click());
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'saveBtn');
    await page.$eval('#saveBtn',el=>el.click());
    await page.waitForFunction(()=>view==="confirm" && summary && summary.complete,{timeout:10000}).catch(async e=>{console.log("FINAL ERROR",await page.evaluate(()=>({view,summary,saving,errorText,modal:document.getElementById("modal")?.textContent,queue:loadQueue()})),errors);throw e;});
    console.log("SESSION CLOCK FINAL AFTER",await page.evaluate(()=>({summary,text:document.querySelector('[data-view-root="confirm"]')?.textContent})),errors);
    await page.waitForSelector('.session-duration-confirm');
    assert.match(await page.$eval('.session-duration-confirm',el=>el.textContent),/00:20:00/);
    assert.match(await page.$eval('.session-result-status',el=>el.textContent),/in attesa di sincronizzazione/);
    assert.equal(await page.$('.session-share'),null);
    assert.ok(await page.$eval('.session-primary', el=>el.previousElementSibling.classList.contains('session-result')));
    assert.equal(await page.$eval('.session-primary [data-action="history"]', el=>el.textContent),'Apri Diario');
    await page.click('.tab-btn[data-action="today"]');
    assert.match(await page.$eval('.today-start',el=>el.textContent),/Vedi nel Diario/);
    const final=await page.evaluate(()=>loadQueue().find(q=>q.payload.complete));
    assert.equal(final.sessionClock.start,start);assert.equal(final.sessionClock.end,start+20*60000);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    await page.evaluate(()=>{view='history';render();});
    assert.match(await page.$eval('.session-duration-pending',el=>el.textContent),/00:20:00.*In attesa/);
    await setTime(60*60000);
    await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});rpc=async(action,payload)=>{
      const savedMap=Object.fromEntries((payload.exercises||[]).flatMap(ex=>ex.sets.map(st=>[st.clientId,"row-"+st.clientId])));
      const nextState=payload.complete ? Object.assign({},data,{recent:[{date:'2026-12-19',code:'A',sets:2,tonnage:640,rowIds:Object.values(savedMap),items:[]},{date:'2026-12-19',code:'A',sets:2,tonnage:640,rowIds:['unrelated'],items:[]}]}) : null;
      return {ok:true,savedMap,state:nextState};
    };});
    await page.evaluate(()=>{view='confirm';render();});
    await page.evaluate(()=>flushQueue(true));
    assert.equal(await page.$eval('.session-result-status',el=>el.textContent),'Registrato');
    assert.ok(await page.$('.session-share'));
    await page.$eval('[data-view-root="confirm"] [data-action="history"]',el=>el.click());
    assert.equal(await page.evaluate(()=>loadQueue().filter(q=>q.action==='saveSession').length),0);
    const record=await page.evaluate(()=>JSON.parse(localStorage.getItem('palestra-session-duration-v1'))['2026-12-19|A'][0]);
    assert.equal(record.end,start+20*60000);
    await page.waitForSelector('.session-duration');
    assert.deepEqual(await page.evaluate(()=>Array.from(document.querySelectorAll('.session-duration'),el=>el.textContent).sort()),['Durata cronometrata · 00:20:00','Durata non registrata'].sort());
    await page.evaluate(()=>{
      // Native bridge double: unit tests cover Android notification policy, this tests the actual web call sequence.
      const mock = window.readyProbe = {pending:null, resting:false, actions:[]};
      window.PalestraNative = {
        version:()=>6,
        getSetLog:()=>JSON.stringify({pending:mock.pending,done:[]}),
        startRest(){mock.resting=true;mock.actions.push('rest');},
        stopRest(){mock.resting=false;mock.actions.push('stop-rest');},
        armReadySet(raw){
          mock.pending={...JSON.parse(raw),status:'armed'};
          mock.actions.push('arm:'+mock.pending.clientId);return true;
        },
        clearReadySet(){mock.pending=null;mock.actions.push('clear');},
        releaseSet(id){if(mock.pending?.clientId===id){mock.pending=null;mock.actions.push('release:'+id);}},
        setSession(){}
      };
      selected='A';dateValue=todayIso();drafts={A:[{name:'Panca',muscle:'Petto',sets:[
        {clientId:'ready-first-1',reps:'8',kg:'40',done:false},
        {clientId:'ready-second-2',reps:'8',kg:'40',done:false}
      ]}]};
      view='today';render(true);
    });
    await page.$eval('.today-start[data-action="start-workout"]',el=>el.click());
    const beforeReady=await page.evaluate(()=>({id:readyProbe.pending?.clientId,request:readyProbe.pending?.requestId,resting:readyProbe.resting}));
    assert.equal(beforeReady.id,'ready-first-1');
    assert.ok(beforeReady.request);assert.equal(beforeReady.resting,false);
    await page.$eval('[data-ex-card="0"] [data-action="done"][data-set="0"]',el=>el.click());
    const afterReady=await page.evaluate(()=>({id:readyProbe.pending?.clientId,request:readyProbe.pending?.requestId,resting:readyProbe.resting,actions:readyProbe.actions}));
    assert.equal(afterReady.id,'ready-second-2');
    assert.notEqual(afterReady.request,beforeReady.request);
    assert.equal(afterReady.resting,true);
    assert.ok(afterReady.actions.indexOf('release:ready-first-1') < afterReady.actions.indexOf('rest'));
    await page.$eval('#timerBar [data-action="rest-skip"]',el=>el.click());
    assert.equal(await page.evaluate(()=>readyProbe.resting),false);
    assert.equal(await page.evaluate(()=>readyProbe.pending?.clientId),'ready-second-2');
    await page.$eval('[data-ex-card="0"] [data-action="done"][data-set="1"]',el=>el.click());
    assert.deepEqual(await page.evaluate(()=>({pending:readyProbe.pending,resting:readyProbe.resting})),{pending:null,resting:true});
    // Actual page reload with a successful native receipt arriving before boot.
    // The test double lives outside the reloaded document, as the real Android bridge does.
    await page.evaluate(()=>{
      dateValue='2026-12-19';selected='A';
      drafts={A:[{name:'Panca',muscle:'Petto',sets:[
        {clientId:'receipt-first',reps:'8',kg:'40',logRequestId:'req-receipt-first',done:false},
        {clientId:'receipt-next',reps:'8',kg:'42',done:false}
      ]}]};
      persistDrafts();stopRest();clearSessionStart('A',dateValue);
      localStorage.setItem('palestra-session-start-v2:2026-12-19|A',String(Date.now()-60000));
      sessionStorage.setItem('test-offline','1');
      sessionStorage.setItem('native-ok-receipt',JSON.stringify({status:'ok',requestId:'req-receipt-first',clientId:'receipt-first',date:dateValue,workout:'A'}));
    });
    await page.evaluateOnNewDocument(()=>{
      if(!sessionStorage.getItem('native-ok-receipt'))return;
      window.nativeReceiptArms=[];
      window.PalestraNative={
        version:()=>6, startRest(){}, stopRest(){},
        getSetLog:()=>JSON.stringify({done:JSON.parse(sessionStorage.getItem('native-ok-receipt')||'null')?[JSON.parse(sessionStorage.getItem('native-ok-receipt'))]:[]}),
        ackSetLog(id){
          const stored=JSON.parse(localStorage.getItem('palestra-drafts-v1')).byDate['2026-12-19'].A[0].sets[0];
          if(id==='receipt-first'&&stored.saved&&stored.done&&!stored.queued)sessionStorage.removeItem('native-ok-receipt');
        },
        armReadySet(raw){window.nativeReceiptArms.push(JSON.parse(raw).clientId);return true;},
        setSession(){},clearReadySet(){},releaseSet(){}
      };
    });
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForFunction(()=>window.queueHydrated&&document.querySelector('.today-screen'));
    const recovered=await page.evaluate(()=>({
      receipt:sessionStorage.getItem('native-ok-receipt'),
      first:drafts.A[0].sets[0],next:drafts.A[0].sets[1],
      arms:window.nativeReceiptArms,
      stored:JSON.parse(localStorage.getItem('palestra-drafts-v1')).byDate['2026-12-19'].A[0].sets[0]
    }));
    assert.equal(recovered.receipt,null,"native ack after exact persisted draft");
    assert.equal(recovered.first.saved,true);assert.equal(recovered.stored.saved,true);
    assert.equal(recovered.next.saved,undefined);
    assert.ok(!recovered.arms.includes('receipt-first'),"never re-arm the confirmed series");
    assert.ok(recovered.arms.includes('receipt-next'),"next series can be armed");
    await page.$eval('.today-start[data-action="resume-workout"]',el=>el.click());
    assert.match(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),/Panca, serie 2 da fare/);
    assert.deepEqual(errors,[]);
    console.log('PASS real entrypoint, guide clock, resume offline, delayed replay, ready-series notification and rest');
  } finally { if(browser) await browser.close(); await new Promise(r=>server.close(r)); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
