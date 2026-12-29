const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync(__dirname + '/../../gas/MealReceiptV2.gs', 'utf8');
let passed=0;
function test(name, fn) { try { fn(); passed++; console.log('PASS', name); } catch(e) { console.error('FAIL',name,e); process.exitCode=1; } }
const serialDate=x=>(Date.parse(x+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000;
const isoDate=x=>typeof x==='number'?new Date(Date.UTC(1899,11,30)+x*86400000).toISOString().slice(0,10):x;
function init({header='RicevuteOperazioni',rows=[]}={}) {
  let state=[['Data','Pasto','Fatto','Id',header],...rows.map(x=>[...x])];
  let fault={}, locked=false, writes=0, reads=0;
  let formulas=new Map();
  function get(r,c) { return state[r-1]?.[c-1] ?? '' }
  const sheet={
    getLastRow:()=>state.length,
    getRange(r,c,n=1,m=1) {
      return {
       getValue:()=>get(r,c),getFormula:()=>formulas.get(r+':'+c)||'',
       getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>get(r+i,c+j))),
       getFormulas:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>formulas.get((r+i)+':'+(c+j))||'')),
       setValues(v) {
         assert.ok(locked); if(fault.beforeWrite){fault.beforeWrite=false;throw Error('KABOOM before write')}
         writes++;
         for(let i=0;i<n;i++) for(let j=0;j<m;j++) { state[r+i-1]??=[]; state[r+i-1][c+j-1]=v[i][j]; }
         if(fault.afterWrite){fault.afterWrite=false;throw Error('KABOOM after write')}
       }
      }
    }
  };
  const ctx=vm.createContext({
    mealsDoneSheet_:()=>sheet, LockService:{getScriptLock:()=>({waitLock:()=>{assert.equal(locked,false);if(fault.lock){fault.lock=false;throw Error('lock timeout')}locked=true},releaseLock:()=>{assert.equal(locked,true);locked=false}})},
    readMealChecks_:()=>{reads++; if(fault.readAfterWrite && writes){fault.readAfterWrite=false;throw Error('readback unavailable')} return state.slice(1).map((row,i)=>({row:i+2,date:isoDate(row[0]),meal:row[1],done:row[2],id:row[3]})).filter(x=>x.date&&x.meal)},
    SpreadsheetApp:{flush(){if(fault.flush){fault.flush=false;throw Error('flush failed')}}},
    Utilities:{DigestAlgorithm:{SHA_256:'SHA_256'},Charset:{UTF_8:'UTF-8'},computeDigest:(_,s)=>Array.from(crypto.createHash('sha256').update(s).digest())},
    dateToSerial:serialDate,isValidIsoDate:x=>{try{return new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x}catch{return false}},asSafeText:x=>x.trim()
  });
  vm.runInContext(source,ctx);
  return {state,formulas,fault,save:req=>ctx.saveMealCheckV2_(req),writes:()=>writes,locked:()=>locked};
}
function bad(r, pattern) { assert.equal(r.ok,false); assert.equal(r.retryable,false); assert.equal(r.uncertain,false); if(pattern)assert.match(r.error,pattern); }
function uncertain(r){assert.equal(r.ok,false);assert.equal(r.retryable,true);assert.equal(r.uncertain,true);assert.match(r.error,/stessa operazione/)}
const p=(over={})=>({requestId:'meal-2026-12-29-colazione',operationId:'op-1',date:'2026-12-29',meal:'Colazione',done:true,...over});
function legacy(env, req) {
  // Minimal model of original logic: deterministic row identity updates current flag on every request.
  let row=env.state.find(x=>x[3]===req.requestId || (x[0]===req.date&&x[1]===req.meal));
  if(!row) env.state.push([req.date,req.meal,req.done,req.requestId,'']);
  else {row[2]=req.done;row[3]=req.requestId}
}
test('RED baseline demonstrates old retry overwrites newer toggle',()=>{let e=init();legacy(e,p());legacy(e,p({operationId:'op-2',done:false}));legacy(e,p());assert.equal(e.state[1][2],true)});
test('GREEN same operation retry after later opposite never restores stale state',()=>{let e=init();e.save(p());e.save(p({operationId:'op-2',done:false}));let r=e.save(p());assert.equal(r.replayed,true);assert.equal(r.entry.done,false);assert.equal(e.state[1][2],false);assert.equal(e.writes(),2);assert.equal(r.operationId,'op-1')});
test('multiple toggles including third, long retry',()=>{let e=init();e.save(p());e.save(p({operationId:'op-2',done:false}));e.save(p({operationId:'op-3'}));let r=e.save(p({operationId:'op-2',done:false}));assert.equal(r.entry.done,true);assert.equal(e.writes(),3)});
test('same op different done/date/meal/id rejected, no mutation',()=>{let e=init();e.save(p());for(let v of [{done:false},{date:'2026-12-30'},{meal:'Cena'},{requestId:'different'}])bad(e.save(p(v)));assert.equal(e.writes(),1);assert.equal(e.locked(),false)});
test('legacy row only flag updates preserve new receipts',()=>{let e=init();e.save(p());let q=p({done:false});delete q.operationId;e.save(q);assert.equal(e.state[1][2],false);assert.equal(e.save(p()).entry.done,false);assert.equal(e.writes(),2)});
test('legacy old id on same meal safely adopted, old receipt still replays',()=>{let e=init({rows:[['2026-12-29','Colazione',false,'historical-id','']]});e.save(p());let q=p({requestId:'new-row-key',operationId:'op-later',done:false});e.save(q);assert.equal(e.save(p()).entry.done,false);assert.equal(e.state[1][3],'new-row-key')});
test('requestId belongs to other date meal rejected',()=>{let e=init({rows:[['2026-12-29','Cena',false,p().requestId,'']]});bad(e.save(p()),/altro pasto/);assert.equal(e.writes(),0)});
test('duplicate date meal rejected even with other id',()=>{let e=init({rows:[['2026-12-29','Colazione',false,'id1',''],['2026-12-29','Colazione',true,'id2','']]});bad(e.save(p()),/Righe duplicate/);assert.equal(e.writes(),0)});
test('duplicate row id rejected',()=>{let e=init({rows:[['2026-12-29','Cena',false,'same',''],['2026-12-30','Cena',true,'same','']]});bad(e.save(p()),/riga duplicato/);assert.equal(e.writes(),0)});
test('cross-row operation collision rejected even if target never seen',()=>{let e=init();e.save(p());bad(e.save(p({requestId:'another',date:'2026-12-30'})),/dati differenti/);assert.equal(e.state.length,2)});
test('duplicate operation receipts in separate rows fail closed',()=>{let e=init();e.save(p());e.state.push(['2026-12-30','Cena',true,'new',e.state[1][4]]);bad(e.save(p({operationId:'op-new'})),/Ricevuta operazione duplicata/);assert.equal(e.writes(),1)});
test('missing or wrong header fails closed',()=>{for(const header of ['','preexisting column']){let e=init({header});bad(e.save(p()),/non inizializzata/);assert.equal(e.writes(),0)}});
test('formula or unrelated malformed E cell fails closed',()=>{let e=init({rows:[['2026-12-29','Colazione',false,'old','non JSON']]});bad(e.save(p()),/non leggibile/);e.state[1][4]='';e.formulas.set('2:5','=1');bad(e.save(p()),/Formula inattesa/);assert.equal(e.writes(),0)});
test('malformed structured ledger fails closed',()=>{let e=init({rows:[['2026-12-29','Colazione',false,'old','{"v":1,"entries":[["x","bad"]]}']]});bad(e.save(p()),/Ricevuta non valida/);assert.equal(e.writes(),0)});
test('capacity reached fails without pruning',()=>{let e=init();let entries=[];for(let i=0;i<193;i++)entries.push([String(i).padStart(160,'x'),'a'.repeat(64)]);let data=JSON.stringify({v:1,entries});assert.ok(data.length<45000);while(data.length<44800){entries.push(['y'+entries.length,'a'.repeat(64)]);data=JSON.stringify({v:1,entries})}e.state.push(['2026-12-29','Colazione',false,p().requestId,data]);bad(e.save(p({operationId:'w'.repeat(160)})),/registro ricevute pieno/i);assert.equal(e.writes(),0);assert.equal(e.state[1][4],data)});
test('strict date/meal/done/op',()=>{let e=init();for(let x of [{date:'2026-02-31'},{date:'today'},{meal:''},{meal:'=SUM(A1)'},{done:'maybe'},{done:undefined},{operationId:''},{operationId:null}])bad(e.save(p(x)));assert.equal(e.writes(),0)});
test('dryRun returns checks without writes or receipts',()=>{let e=init();let r=e.save(p({dryRun:true}));assert.equal(r.dryRun,true);assert.equal(e.writes(),0);assert.equal(e.state.length,1)});
test('failed write before mutation can retry once',()=>{let e=init();e.fault.beforeWrite=true;uncertain(e.save(p()));assert.equal(e.writes(),0);assert.equal(e.locked(),false);assert.equal(e.save(p()).replayed,false);assert.equal(e.writes(),1)});
test('failed response after actual write can retry without mutation',()=>{let e=init();e.fault.afterWrite=true;uncertain(e.save(p()));assert.equal(e.locked(),false);assert.equal(e.save(p()).replayed,true);assert.equal(e.writes(),1)});
test('failed flush after actual mutation can retry without mutation',()=>{let e=init();e.fault.flush=true;uncertain(e.save(p()));assert.equal(e.save(p()).replayed,true);assert.equal(e.writes(),1)});
test('failed readback after actual mutation can retry without mutation',()=>{let e=init();e.fault.readAfterWrite=true;uncertain(e.save(p()));assert.equal(e.save(p()).replayed,true);assert.equal(e.writes(),1)});
test('legacy no id preserves blank for new row then updates by meal',()=>{let e=init();let q=p();delete q.requestId;delete q.operationId;let a=e.save(q);assert.equal(a.ok,true);assert.equal(a.entry.id,'');assert.equal(e.state[1][0],serialDate(q.date));assert.equal(e.state[1][3],'');let b=e.save({...q,done:false});assert.equal(b.entry.done,false);assert.equal(e.state.length,2)});
test('legacy no id preserves matched historical id/receipt',()=>{let e=init();e.save(p());let q=p({done:false});delete q.requestId;delete q.operationId;assert.equal(e.save(q).entry.id,p().requestId);assert.equal(e.save(p()).entry.done,false)});
test('op without id derives browser-equivalent row key and digest',()=>{let e=init();let q=p({meal:'Spuntino mattina'});delete q.requestId;let a=e.save(q);assert.equal(a.entry.id,'mealcheck-2026-12-29-Spuntino-mattina');assert.equal(a.operationId,q.operationId);let b=e.save({...q,requestId:a.entry.id});assert.equal(b.replayed,true);assert.equal(e.writes(),1)});
test('dryRun predicted entry checks alias and no writes',()=>{let e=init({rows:[['2026-12-29','Colazione',false,'old','']]});let q=p({dryRun:true});delete q.requestId;delete q.operationId;let r=e.save(q);assert.equal(r.ok,true);assert.equal(r.entry.id,'old');assert.equal(r.entry.done,true);assert.equal(r.checks[0].done,false);assert.equal(r.mealChecks,r.checks);assert.equal(e.writes(),0)});
test('replay checks alias and current state',()=>{let e=init();e.save(p());e.save(p({operationId:'op-2',done:false}));let r=e.save(p());assert.equal(r.checks,r.mealChecks);assert.equal(r.entry.done,false)});
test('lock unavailable returns retryable without mutation',()=>{let e=init();e.fault.lock=true;let r=e.save(p());assert.equal(r.ok,false);assert.equal(r.retryable,true);assert.equal(r.uncertain,false);assert.equal(e.locked(),false);assert.equal(e.writes(),0)});
console.log('Passed',passed,'synthetic tests; no Google service called');
