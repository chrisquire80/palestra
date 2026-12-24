const assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),path=require("node:path"),puppeteer=require("puppeteer-core");
const root=path.resolve(__dirname,"../..");
const state={ok:true,today:"2026-12-19",suggested:"A",workouts:[{code:"A",name:"Spinta",focus:"Petto",exercises:[{name:"Panca piana bilanciere",kind:"strength",muscle:"Petto",sets:[{kg:60,reps:10}]}]}],recent:[{date:"2026-12-15",code:"A",sets:1,tonnage:575,items:[{name:"Panca piana bilanciere",kind:"strength",sets:[{kg:57.5,reps:10}]}]}],weights:[],records:[{name:"Panca piana bilanciere",maxLoad:57.5}]};
async function run(){
 const server=http.createServer((req,res)=>{
   const rel=new URL(req.url,"http://localhost").pathname.replace(/^\//,"")||"index.html", file=path.resolve(root,rel);
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
   const mime={".html":"text/html",".js":"application/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".woff2":"font/woff2",".webmanifest":"application/manifest+json"};
   res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"});fs.createReadStream(file).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
 try {
   browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||"/usr/bin/google-chrome-stable",headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
   for(const mode of ["confirmed","replay","offline"]){
     const page=await browser.newPage(),errors=[];
     await page.setViewport({width:320,height:640,isMobile:true,hasTouch:true,deviceScaleFactor:1});
     page.on("pageerror",e=>errors.push(String(e.message||e)));
     await page.setRequestInterception(true);
     page.on("request",r=>{if(r.url().startsWith("http://127.0.0.1:"))return r.continue();if(/script\.google/.test(r.url()))return r.respond({status:200,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify(state)});return r.abort();});
     await page.evaluateOnNewDocument(()=>{
       Date.now=()=>Date.parse("2026-12-19T08:00:00Z");
       sessionStorage.setItem("palestra-test","1");
       localStorage.setItem("palestra-token","fake0123456789abcdef0123456789ab");
       localStorage.setItem("palestra-seen-version","v3.53.15");
       localStorage.setItem("palestra-theme","dark");
       localStorage.setItem("palestra-text-scale","xl");
     });
     await page.goto("http://127.0.0.1:"+server.address().port+"/index.html",{waitUntil:"networkidle0"});
     await page.waitForFunction(()=>window.queueHydrated&&document.querySelector(".today-screen"));
     await page.evaluate(mode=>{
       const base=rpc;rpc=async(action,payload)=>{
         if(action!=="saveSession")return base(action,payload);
         if(mode==="offline")throw Error("fixture offline");
         const savedMap=Object.fromEntries(payload.exercises.flatMap(ex=>ex.sets.map(st=>[st.clientId,"row-"+st.clientId])));
         return {ok:true,savedMap,replayed:mode==="replay",prs:[{name:"Panca piana bilanciere",items:[{type:"load",value:60,previous:57.5}]}],state:Object.assign({},data,{recent:[{date:payload.date,code:payload.workout,sets:1,tonnage:600,rowIds:Object.values(savedMap),items:[{name:"Panca piana bilanciere",kind:"strength",sets:[{kg:60,reps:10}]}]},...data.recent]})};
       };
     },mode);
     await page.$eval('[data-action="start-workout"]',e=>e.click());
     await page.$eval('[data-action="focus-open"]',e=>e.click());
     await page.waitForSelector('.focus-overlay [data-action="focus-confirm"]');
     assert.equal(await page.$('.focus-record-card'),null);
     if(process.env.SCREEN_DIR&&mode==="confirmed")await page.screenshot({path:process.env.SCREEN_DIR+"/focus-series.png"});
     await page.$eval('.focus-overlay [data-action="focus-confirm"]',e=>e.click());
     await page.waitForSelector('.focus-overlay.is-resting .focus-rest-ring',{visible:true});
     assert.equal(await page.$('.focus-record-card'),null);
     if(process.env.SCREEN_DIR&&mode==="confirmed")await page.screenshot({path:process.env.SCREEN_DIR+"/focus-recovery.png"});
     await page.$eval('.focus-overlay [data-action="rest-skip"]',e=>e.click());
     await page.$eval('.focus-overlay [data-action="focus-close"]',e=>e.click());
     await page.$eval('#saveBtn',e=>e.click());
     await page.waitForFunction(()=>view==="confirm"&&summary&&summary.complete);
     if(mode==="confirmed"){
       await page.waitForSelector(".focus-record-card",{visible:true});
       assert.match(await page.$eval(".focus-record-card",e=>e.textContent),/Record confermato.*60 kg.*\+2,5 kg.*57,5 kg × 10/s);
       assert.ok(await page.$eval(".focus-record-card",e=>e.scrollWidth<=e.clientWidth));
       if(process.env.SCREEN_DIR){await page.$eval(".focus-record-card",e=>e.scrollIntoView({block:"start"}));await page.screenshot({path:process.env.SCREEN_DIR+"/focus-record.png"});}
       await page.$eval('.focus-record-card [data-action="record-detail"]',e=>e.click());
       assert.equal(await page.evaluate(()=>recordDetailName),"Panca piana bilanciere");
       await page.waitForSelector(".records-detail");

     }else assert.equal(await page.$(".focus-record-card"),null);
     assert.deepEqual(errors,[]);await page.close();console.log("PASS Focus final response",mode);
   }
 }finally{if(browser)await browser.close();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
