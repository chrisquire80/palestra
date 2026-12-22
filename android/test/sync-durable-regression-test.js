const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname,"../../assets/data.js"),"utf8");
const html = fs.readFileSync(path.join(__dirname,"../../index.html"),"utf8");

function harness(mode, seed) {
  let seq=0, toast=0, journal=seed?.journal || null, stored=seed?.stored || [];
  const ctx=vm.createContext({
    window:{}, navigator:{onLine:false}, document:{getElementById:()=>null}, pendingCount:0,
    QUEUE_KEY:"q", newRequestId:()=>String(++seq), showErrorToast:()=>toast++,
    localStorage:{
      getItem:()=>journal,
      setItem:(_k,v)=>{if(mode==="both-fail" || mode==="idb-only") throw new Error("quota");journal=v;},
      removeItem:()=>{journal=null;}
    },
    setTimeout, clearTimeout
  });
  vm.runInContext(source,ctx);
  ctx.readQueueIdb=async()=>stored;
  ctx.writeQueueChanges=async(puts,removes)=>{
    if(mode==="both-fail" || mode==="journal-only") throw new Error("idb failed");
    stored=ctx.settleQueueItems(stored,removes,[]);stored=ctx.mergeQueueItems(stored,puts);
  };
  return {ctx,stored:()=>stored,journal:()=>journal,toast:()=>toast,setMode:(next)=>{mode=next;}};
}

function nativeOkHarness(seed, options = {}) {
  const H = JSON.parse(JSON.stringify(seed));
  let storage = JSON.stringify({version:2,byDate:H}), ack=0, toast=0, mode=options.mode || "ok";
  let cached = options.cached || null;
  let packet={done:[{status:"ok",clientId:"c1",requestId:"req-1",date:"2026-12-19",workout:"A"}]};
  const n = {getSetLog:()=>JSON.stringify(packet),ackSetLog:()=>{ack++;packet.done=[];}};
  const ctx=vm.createContext({
    Object, localStorage:{getItem:()=>storage,setItem:(_k,v)=>{
      if(mode==="fail")throw Error("quota");
      if(mode!=="no-write")storage=v;
    }}, DRAFTS_KEY:"d", dateValue:options.date || "", drafts:options.live || {},
    readCachedState:()=>cached, nativeV3:()=>n, showErrorToast:()=>toast++,
    view:"today", render:()=>{}, nativeSyncSession:()=>{}, enqueueSetLog:()=>Promise.resolve(false)
  });
  const extract = (name,next) => html.slice(html.indexOf("    function "+name+"("),html.indexOf("    function "+next+"("));
  vm.runInContext(extract("draftsByDate","persistDrafts") +
    html.slice(html.indexOf("    function receiptDraftSets("),html.indexOf("    async function enqueueSetLog(")) +
    extract("nativeInflightIds","receiptDraftSets").split("    // A native OK")[0] +
    html.slice(html.indexOf("    var nativeHandoffPending"),html.indexOf("    function latestBodyWeightKg(")),ctx);
  return {ctx, ack:()=>ack, toast:()=>toast, stored:()=>JSON.parse(storage).byDate, mode:m=>{mode=m;}};
}

function nativeOkCases(){
  const date="2026-12-19", other="2026-12-18", fixture={
    [date]:{A:[{sets:[{clientId:"c1",queued:true},{clientId:"c2",done:false}]}],
      B:[{sets:[{clientId:"c1",done:false}]}]},
    [other]:{A:[{sets:[{clientId:"c1",done:false}]}]}
  };
  const boot=nativeOkHarness(fixture);
  boot.ctx.nativeConsumeSetLog();
  assert.equal(boot.ack(),1,"early boot retains exact persisted confirmation before ack");
  const persisted=boot.stored();
  assert.equal(persisted[date].A[0].sets[0].saved,true);
  assert.equal(persisted[date].A[0].sets[0].queued,false);
  assert.equal(persisted[date].A[0].sets[1].saved,undefined);
  assert.equal(persisted[date].B[0].sets[0].saved,undefined);
  assert.equal(persisted[other].A[0].sets[0].saved,undefined);
  for(const mode of ["fail","no-write"]){
    const live=JSON.parse(JSON.stringify(fixture[date]));
    live.A[0].sets[1].kg="42";
    const h=nativeOkHarness(fixture,{mode,date,live});
    h.ctx.nativeConsumeSetLog();
    assert.equal(h.ack(),0,"retain native receipt when storage fails");
    assert.equal(h.ctx.nativeInflightIds().c1,true,"do not resubmit held receipt");
    assert.equal(live.A[0].sets[0].saved,undefined);
    h.mode("ok");h.ctx.nativeConsumeSetLog();
    assert.equal(h.ack(),1);assert.equal(live.A[0].sets[0].saved,true);
    assert.equal(h.stored()[date].A[0].sets[1].kg,"42","preserve current edits");
  }
  const savedAlready=nativeOkHarness(persisted,{date,live:JSON.parse(JSON.stringify(persisted[date]))});
  savedAlready.ctx.nativeConsumeSetLog();assert.equal(savedAlready.ack(),1);
  const missing=nativeOkHarness({[other]:fixture[other]});
  missing.ctx.nativeConsumeSetLog();assert.equal(missing.ack(),0,"wrong date cannot consume receipt");
  const wrongServer=nativeOkHarness({}, {cached:{today:date,workouts:[{code:"B",exercises:[{sets:[{saved:true,clientId:"c1"}]}]}]}});
  wrongServer.ctx.nativeConsumeSetLog();assert.equal(wrongServer.ack(),0);
  const confirmed=nativeOkHarness({}, {cached:{today:date,workouts:[{code:"A",exercises:[{sets:[{saved:true,clientId:"c1"}]}]}]}});
  confirmed.ctx.nativeConsumeSetLog();assert.equal(confirmed.ack(),1);
  console.log("PASS native OK: early boot, exact date/workout, failed or silent writes, retry, cached server identity");
}

async function run(){
  nativeOkCases();
  const item={action:"saveSession",requestId:"req-1",queuedAt:123,
    payload:{requestId:"req-1",date:"2026-12-11",workout:"A",
      exercises:[{name:"Bench",sets:[{clientId:"c1",kg:30,reps:8}]}]}};
  for(const mode of ["idb-only","journal-only","both-fail","both-ok"]){
    const h=harness(mode);
    const receipt=await h.ctx.enqueue(item);
    assert.equal(!!receipt,mode!=="both-fail",mode);
    assert.equal(h.ctx.loadQueue().length,1,"RAM retained even if stores fail");
    if(mode==="idb-only"||mode==="both-ok") assert.equal(h.stored()[0].requestId,"req-1");
    if(mode==="journal-only") assert.equal(JSON.parse(h.journal())[0].requestId,"req-1");
    if(mode==="both-fail") {
      assert.ok(h.toast()>0);
      assert.equal(Object.keys(h.ctx.queueLocalWrites).length,1,"keep unpersisted entry for retry");
    }
  }
  // A journal-only request must survive a later, unrelated successful IDB delta.
  const mixed=harness("journal-only");
  assert.ok(await mixed.ctx.enqueue(item));
  assert.equal(mixed.stored().length,0);
  mixed.setMode("both-ok");
  assert.ok(await mixed.ctx.enqueue({...item,requestId:"req-2",queuedAt:124,payload:{...item.payload,requestId:"req-2"}}));
  assert.deepEqual(Array.from(mixed.stored(),x=>x.requestId),["req-2"]);
  assert.deepEqual(JSON.parse(mixed.journal()).map(x=>x.requestId),["req-1","req-2"]);
  const reopened=harness("both-ok",{stored:mixed.stored(),journal:mixed.journal()});
  await reopened.ctx.initQueue();
  assert.deepEqual(Array.from(reopened.ctx.loadQueue(),x=>x.requestId),["req-1","req-2"]);
  assert.deepEqual(Array.from(reopened.stored(),x=>x.requestId),["req-1","req-2"]);
  assert.equal(reopened.journal(),null,"clear the journal only when all entries are durable in IDB");

  const h=harness("both-ok");
  assert.equal(h.ctx.sessionResponseAmbiguous(null),true);
  assert.equal(h.ctx.sessionResponseAmbiguous({}),true);
  assert.equal(h.ctx.sessionResponseAmbiguous({ok:false,error:"Errore interno: read failed"}),true);
  assert.equal(h.ctx.sessionResponseAmbiguous({ok:false,retryable:true,error:"Transient"}),true);
  assert.equal(h.ctx.sessionResponseAmbiguous({ok:false,error:"Manca la scheda."}),false);
  assert.equal(h.ctx.sessionResponseAmbiguous({ok:false,needsConfirm:true,message:"Confermi?"}),false);
  assert.equal(h.ctx.sessionResponseAmbiguous({ok:true}),false);
  const receipt=await h.ctx.enqueue(item);
  const draft={A:[{name:"Bench",sets:[{clientId:"c1"},{clientId:"c2",kg:30,reps:8},{clientId:"c3",saved:true}]}],
    B:[{name:"Bench",sets:[{clientId:"c1"}]}]};
  assert.equal(h.ctx.restoreQueuedDraftMarks(h.ctx.loadQueue(),"2026-12-12",draft),false);
  assert.equal(h.ctx.restoreQueuedDraftMarks(h.ctx.loadQueue(),"2026-12-11",draft),true);
  assert.equal(draft.A[0].sets[0].queuedRequestId,"req-1");
  assert.equal(draft.A[0].sets[1].queued,undefined,"do not match by identical exercise/load");
  assert.equal(draft.B[0].sets[0].queued,undefined,"do not mark different workout");
  assert.equal(h.ctx.restoreQueuedDraftMarks(h.ctx.loadQueue(),"2026-12-11",draft),false);
  await h.ctx.enqueue({...item,queuedAt:124,payload:{...item.payload,complete:true}});
  await h.ctx.settleQueue([receipt],[]);
  assert.equal(h.ctx.loadQueue().length,1,"older receipt cannot delete newer revision");
  assert.equal(h.ctx.loadQueue()[0].payload.complete,true);

  // Native journal handoff waits for durable web receipt before acknowledging.
  const begin=html.indexOf("    function nativeConsumeSetLog("),end=html.indexOf("\n    }",begin);
  assert.ok(begin>=0&&end>begin);
  let acknowledged=0, complete;
  const n={getSetLog:()=>JSON.stringify({done:[{status:"error",clientId:"c1",requestId:"req-1"}]}),ackSetLog:()=>acknowledged++};
  let calls=0;
  const consume=new Function("nativeV3","enqueueSetLog","markClientSaved","view","render","nativeSyncSession",
    "var nativeHandoffPending=Object.create(null);"+html.slice(begin,end+6)+"; return nativeConsumeSetLog;")(
    ()=>n,()=>{calls++;return new Promise(r=>complete=r)},()=>false,"editor",()=>{},()=>{});
  consume();consume();assert.equal(calls,1);assert.equal(acknowledged,0);
  complete(false);await new Promise(r=>setImmediate(r));assert.equal(acknowledged,0);
  consume();assert.equal(calls,2);complete(true);await new Promise(r=>setImmediate(r));assert.equal(acknowledged,1);
  console.log("PASS durable queue journal/IDB fallback, exact client ID recovery, stale receipt revision and native handoff");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
