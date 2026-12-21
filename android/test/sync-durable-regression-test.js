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

async function run(){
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
