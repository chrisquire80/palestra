const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').resolve(__dirname,'../../index.html'),'utf8');
const date='2026-12-11', id='s-1';
const base={date,code:'A',rowIds:[id],items:[{name:'Synthetic',sets:[{id,reps:2,kg:10,rir:'',note:''}]}]};
const requested={id,reps:'3',kg:'12,5',rir:'1',note:'new'};
const current={id,reps:3,kg:12.5,rir:'1',note:'new'};
function setup(res,read,online=true) {
 let calls=[],queued=[],calendar=0,local=0;
 const ctx={saving:false,editSession:base,editDraft:[{name:'Synthetic',sets:[requested]}],errorText:'',navigator:{onLine:online},
  render:()=>{},parseNum:v=>v==null||v===''?null:Number(String(v).replace(',','.')),newRequestId:()=> 'edit-1',
  rpc:async (action,payload)=>{calls.push(action);return action==='updateSession'?res:read;},
  sessionResponseAmbiguous:r=>!r||r.ok===false&&r.retryable,mergeState:()=>{},queueCalendarSession:()=>calendar++,
  calendarEventFromSession:()=>({}),enqueue:async item=>{queued.push(item);return true;},applyLocalSessionUpdate:()=>local++,view:'session-edit'};
 const begin=html.indexOf('    function sessionUpdateMatches('),start=begin<0?html.indexOf('    async function saveSessionEdit('):begin;
 vm.createContext(ctx);vm.runInContext(html.slice(start,html.indexOf('    async function deleteSessionByIndex(',start)),ctx);
 return {ctx,calls,queued,calendar:()=>calendar,local:()=>local};
}
const state=set=>({recent:[{...base,items:[{name:'Synthetic',sets:[set]}]}]});
(async()=>{
 let t=setup({ok:true,state:state(base.items[0].sets[0])},{ok:true,...state(base.items[0].sets[0])});
 await t.ctx.saveSessionEdit();
 assert.equal(t.calendar(),0,'contradictory ack must not create calendar update');
 assert.equal(t.queued.length,1,'unconfirmed request retained');
 assert.equal(t.queued[0].updateOutcome,'verify');
 assert.doesNotMatch(t.ctx.errorText,/Sessione aggiornata/);
 t=setup({ok:true},{ok:true,...state(current)});
 await t.ctx.saveSessionEdit();
 assert.deepEqual(t.calls,['updateSession','getState']);
 assert.equal(t.calendar(),1);assert.equal(t.queued.length,0);
 t=setup({ok:true,state:state(current)},null);
 await t.ctx.saveSessionEdit();
 assert.equal(t.calendar(),1);
 assert.deepEqual(t.calls,['updateSession']);
 t=setup({ok:false,error:'Sessione cambiata'},null);
 await t.ctx.saveSessionEdit();
 assert.equal(t.ctx.view,'session-edit');assert.equal(t.queued.length,0);assert.equal(t.calendar(),0);
 t=setup(null,null,false);
 await t.ctx.saveSessionEdit();
 assert.equal(t.queued.length,1);assert.equal(t.queued[0].updateOutcome,undefined);assert.equal(t.calendar(),0);
 console.log('PASS edit entry point requires authoritative exact sets, preserves pending and rejection');
})().catch(err=>{console.error(err);process.exitCode=1;});
