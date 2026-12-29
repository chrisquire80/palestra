const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').resolve(__dirname,'../../index.html'),'utf8');
const dataJs=fs.readFileSync(require('node:path').resolve(__dirname,'../../assets/data.js'),'utf8');
const cut=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const clone=x=>JSON.parse(JSON.stringify(x));
const date='2026-12-14', meal='Pasto test';
function setup() {
 let ram=[],disk=[],calls=[],native=[],counter=0,flush=null,finish;
 const ctx={data:{today:date,mealChecks:[]},navigator:{onLine:true},queueHydrated:true,cacheState:()=>true,invalidateViews:()=>{},render:()=>{},showErrorToast:()=>{},newRequestId:()=>String(++counter),mealIsDone:(m,d)=>ctx.data.mealChecks.some(c=>c.meal===m&&c.date===d&&c.done),esc:s=>s,console,
 nativeV3:()=>({writeNutrition:json=>native.push(['write',JSON.parse(json)]),deleteNutrition:id=>native.push(['delete',id])}),
 selectedPlanDay:()=>({name:'Lunedì',meals:[{name:meal,macros:{kcal:400,prot:20,carb:40,fat:10}}]}),sameWeekday:(a,b)=>a===b,weekdayNameIt:()=> 'Lunedì',nowPartsRome:()=>({date}),
 ask:async()=>false,loadQueue:()=>ram.slice(),enqueue:async item=>{ram.push(item);disk=clone(ram);return item;},persistQueueChanges:async()=>{disk=clone(ram);return true;},rpc:(action,p)=>{calls.push(p===undefined?{action}:clone(p));return new Promise((resolve,reject)=>{finish={resolve,reject};});},
 flushQueue:(manual)=>{if(flush)return flush;flush=(async()=>{for(const item of ram.slice())if((manual||!item.needsManualRetry)&&await ctx.flushMealCheck(item,manual))ram=ram.filter(x=>x!==item);disk=clone(ram);})().finally(()=>flush=null);return flush;}
 };
 vm.createContext(ctx);
 vm.runInContext(dataJs.slice(dataJs.indexOf('function queueFailureKind('),dataJs.indexOf('function updateQueueUi(')),ctx);
 vm.runInContext(cut('    function mealNutritionRecordId(', '    function nativeHealthKick(')+cut('    function mealCheckId(', '    async function saveWeight('),ctx);
 return {ctx,calls,native,ram:()=>clone(ram),disk:()=>clone(disk),wait:async()=>{for(let i=0;i<100&&!finish;i++)await new Promise(r=>setImmediate(r));assert.ok(finish);const f=finish;finish=null;return f;},reload:()=>{ram=clone(disk);},legacy:()=>{delete ram[0].payload.operationId;disk=clone(ram);},done:()=>ctx.mealIsDone(meal,date)};
}
(async()=>{
 // Explicit rejection must not change confirmed state or Health Connect.
 let t=setup(), p=t.ctx.saveMealCheck(meal,true), f=await t.wait();
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk().length,1);
 assert.match(t.ctx.mealCheckControl(meal,date),/In attesa di conferma/);
 await t.ctx.saveMealCheck(meal,false);assert.equal(t.calls.length,1);
 f.resolve({ok:false,error:'fake secret'});await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.ram().length,1);
 assert.match(t.ctx.mealCheckControl(meal,date),/rifiutata dal server/);
 await t.ctx.flushQueue();assert.equal(t.calls.length,1,'Definitive failure does not auto-retry');
 console.log('PASS explicit rejection and pending click guard');
 // Successful check, then rejected uncheck, then successful uncheck/recheck.
 p=t.ctx.flushQueue(true);f=await t.wait();f.resolve({ok:true,checks:[{date:date+'T00:00:00.000Z',meal,done:'TRUE'}]});await p;
 assert.equal(t.done(),true);assert.equal(t.native.length,1);assert.equal(t.native[0][1].kcal,400);
 p=t.ctx.saveMealCheck(meal,false);f=await t.wait();assert.equal(t.done(),true);assert.equal(t.native.length,1);
 f.resolve({ok:false});await p;assert.equal(t.done(),true);assert.equal(t.native.length,1);
 p=t.ctx.flushQueue(true);f=await t.wait();f.resolve({ok:true,mealChecks:[{date:date+'T00:00:00Z',meal,done:'FALSE'}]});await p;
 assert.equal(t.done(),false);assert.equal(t.native[1][0],'delete');
 p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:true,checks:[{date,meal,done:true}]});await p;
 assert.deepEqual(t.native.map(x=>x[0]),['write','delete','write']);
 console.log('PASS confirmed check/uncheck order and rejected uncheck');
 // Offline then network ambiguity, reload and eventual confirmation.
 t=setup();t.ctx.navigator.onLine=false;await t.ctx.saveMealCheck(meal,true);
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.calls.length,0);
 const snapshot=t.disk()[0].mealNutrition;t.reload();t.ctx.navigator.onLine=true;
 p=t.ctx.flushQueue();f=await t.wait();f.reject(new Error('timeout'));await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk().length,1);
 t.reload();t.ctx.selectedPlanDay=()=>({name:'Martedì',meals:[{name:meal,macros:{kcal:999}}]});
 p=t.ctx.flushQueue();f=await t.wait();assert.deepEqual(t.calls[0],t.calls[1]);f.resolve({ok:true,mealChecks:[{date,meal,done:true}]});await p;
 assert.equal(t.done(),true);assert.deepEqual(t.native[0][1],snapshot);assert.equal(t.disk().length,0);
 console.log('PASS durable offline replay preserves original macros and timestamp');
 // Contradictory acknowledgement remains pending; no invented confirmation.
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:true,mealChecks:[]});await p;
 assert.equal(t.done(),false);assert.equal(t.disk().length,1);assert.equal(t.native.length,0);
 assert.equal(t.disk()[0].mealOutcome,'verify');
 const savedWriteCount=t.calls.length;await t.ctx.flushQueue();assert.equal(t.calls.length,savedWriteCount);
 p=t.ctx.flushQueue(true);f=await t.wait();assert.deepEqual(t.calls[t.calls.length-1],{action:"getState"});f.resolve({ok:true,mealChecks:[{date,meal,done:1}]});await p;
 assert.equal(t.done(),true);assert.equal(t.native.length,1);
 // Two choices share row identity, but operation identity is unique and stable.
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();
 const first=t.calls[0];assert.equal(first.operationId,t.disk()[0].requestId);assert.ok(first.operationId);
 f.resolve({ok:true,checks:[{date,meal,done:true}]});await p;
 p=t.ctx.saveMealCheck(meal,false);f=await t.wait();
 assert.equal(t.calls[1].requestId,first.requestId);assert.notEqual(t.calls[1].operationId,first.operationId);
 f.resolve({ok:true,checks:[{date,meal,done:false}]});await p;
 // Replay with explicit opposite authoritative row is superseded, not a pending re-write.
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();
 f.resolve({ok:true,replayed:true,checks:[{date,meal,done:false}]});await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk().length,0);
 assert.match(t.ctx.mealCheckControl(meal,date),/superata/i);
 await t.ctx.flushQueue(true);assert.equal(t.calls.length,1);
 console.log('PASS operation identity and superseded replay without Health Connect');
 // Old queue records are read first; ambiguous old operations never auto-write.
 t=setup();t.ctx.navigator.onLine=false;await t.ctx.saveMealCheck(meal,true);t.legacy();t.reload();t.ctx.navigator.onLine=true;
 p=t.ctx.flushQueue();f=await t.wait();assert.deepEqual(t.calls[0],{action:'getState'});
 f.resolve({ok:true,today:date,mealChecks:[{date,meal,done:false}]});await p;
 assert.equal(t.disk()[0].mealOutcome,'verify');assert.equal(t.calls.length,1);assert.equal(t.native.length,0);
 // Transient backend error must retain exact operation id (not definitive rejection).
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:false,retryable:true});await p;
 assert.equal(t.disk()[0].mealOutcome,undefined);p=t.ctx.flushQueue();f=await t.wait();
 assert.deepEqual(t.calls[0],t.calls[1]);f.resolve({ok:true,checks:[{date,meal,done:true}]});await p;
 assert.equal(t.native.length,1);
 console.log('PASS legacy read-before-write and transient exact retry');
 // A backend echo is optional for legacy, but a different echoed operation is not confirmation.
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();
 f.resolve({ok:true,operationId:'different',checks:[{date,meal,done:true}]});await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk()[0].mealOutcome,'verify');
 // An acknowledgement without authoritative meal rows cannot trigger local or HC state.
 t=setup();p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:true});await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk()[0].mealOutcome,'verify');
 p=t.ctx.flushQueue(true);f=await t.wait();assert.deepEqual(t.calls[1],{action:'getState'});
 f.resolve({ok:true,today:date,mealChecks:[{date,meal,done:true}]});await p;
 assert.equal(t.done(),true);assert.equal(t.native.length,1);assert.equal(t.disk().length,0);
 // Durable outcome but failed cache write: retry local receipt without sending RPC again.
 t=setup();t.ctx.cacheState=()=>false;
 p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:true,checks:[{date,meal,done:true}]});await p;
 assert.equal(t.done(),false);assert.equal(t.native.length,0);assert.equal(t.disk()[0].mealOutcome,'accepted');
 t.reload();t.ctx.cacheState=()=>true;p=t.ctx.flushQueue(true);f=await t.wait();
 assert.deepEqual(t.calls[1],{action:'getState'});f.resolve({ok:true,today:date,mealChecks:[{date,meal,done:true}]});await p;
 assert.equal(t.calls.length,2);assert.equal(t.done(),true);assert.equal(t.native.length,1);
 // A recovered acceptance superseded by a later opposite state must never export its old nutrition.
 t=setup();t.ctx.cacheState=()=>false;
 p=t.ctx.saveMealCheck(meal,true);f=await t.wait();f.resolve({ok:true,checks:[{date,meal,done:true}]});await p;
 t.reload();t.ctx.cacheState=()=>true;p=t.ctx.flushQueue(true);f=await t.wait();
 f.resolve({ok:true,today:date,mealChecks:[{date,meal,done:false}]});await p;
 assert.equal(t.native.length,0);assert.equal(t.done(),false);assert.equal(t.disk().length,0);
 assert.match(t.ctx.mealCheckControl(meal,date),/superata/i);
 console.log('PASS contradictory response and recovered receipt verified against current state');
})().catch(err=>{console.error(err);process.exitCode=1;});
