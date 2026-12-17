const assert = require("node:assert/strict");
const pe = require("../../assets/enhancements.js");
const today = "2026-12-17";
const day = n => "2026-12-" + String(n).padStart(2,"0");
const at = n => Date.parse(day(n)+"T12:00:00Z");
const rows = (nums,field="value") => nums.map((v,i)=>({date:day(11+i),[field]:v,at:at(11+i)}));
const set = (id,rir,extra={})=>({id,reps:10,kg:50,done:true,saved:true,rir,...extra});
const test=(label,fn)=>{fn();console.log("PASS",label);};
test("no readings or undated readings do not fabricate normal recovery",()=>{
 for(const hc of [{},{hrv:55,restingHr:60,sleep:{last:{minutes:480}}},{error:"unavailable",hrvHistory:rows([60,60])}]){
  const r=pe.computeReadiness(hc,[],today);assert.equal(r.level,"unknown");assert.equal(r.score100,null);assert.equal(r.hrv.latest,null);
 }
});
test("dated current reading without baseline is partial",()=>{
 const r=pe.computeReadiness({hrv:51,hrvAt:at(17)},[],today);
 assert.equal(r.level,"partial");assert.equal(r.hrv.latest.value,51);assert.equal(r.hrv.baseline,null);assert.equal(r.fresh,1);
});
test("personal median uses previous distinct days only",()=>{
 const hc={restingHrHistory:rows([60,62,64,66,100,63,70]),hrvHistory:rows([40,41,42,43,44,45,36]),sleep:{nights:rows([420,430,440,450,460,470,390],"minutes")}};
 const r=pe.computeReadiness(hc,[],today);assert.equal(r.fresh,3);assert.equal(r.comparable,3);
 assert.equal(r.rhr.baseline,63.5);assert.equal(r.rhr.delta,6.5);assert.equal(r.hrv.baseline,42.5);assert.equal(r.sleep.baseline,445);
 assert.equal(r.score,null);
});
test("future, invalid, old and duplicate days excluded, newest actual record wins",()=>{
 const r=pe.computeReadiness({hrvHistory:[{date:day(18),value:99},{date:day(1),value:99},{date:day(17),value:-1},{date:day(16),at:at(16)-1,value:44},{date:day(16),at:at(16),value:45},{date:day(16),at:at(16)-2,value:41}]},[],today);
 assert.equal(r.hrv.points.length,1);assert.equal(r.hrv.latest.value,45);assert.equal(r.hrv.current,false);assert.equal(r.level,"unknown");
});
test("previous night remains dated and is not considered current",()=>{
 const r=pe.computeReadiness({sleep:{last:{date:day(16),minutes:450}}},[],today);
 assert.equal(r.sleep.latest.date,day(16));assert.equal(r.fresh,0);
});
test("RIR denominator counts declared RIR only, not warm-up, cardio, queued or duplicates",()=>{
 const list=[{date:today,items:[{name:"Panca",sets:[set("a",0),set("b","1"),set("c",""),set("d",2),set("e","x"),set("f",1,{note:"Riscaldamento"}),set("g",1,{queued:true})]},{name:"Tapis roulant",sets:[set("h",0)]}]},{date:today,items:[{name:"Panca",sets:[set("a",0)]}]},{date:day(10),items:[{name:"Panca",sets:[set("x",2)]}]}];
 const r=pe.computeReadiness({},list,today);assert.equal(r.training.sets,5);assert.equal(r.training.previous,1);assert.equal(r.training.rirCount,3);assert.equal(r.training.lowRirCount,2);assert.equal(r.training.days,1);assert.equal(r.level,"unknown");
 const map=pe.computeMuscleRecoveryMap(list,today);assert.equal(map.Petto.rirCount,3);assert.equal(map.Petto.lowRirCount,2);assert.equal(map.Braccia.secondary7d,5);assert.equal(map.Braccia.state,"unknown");
});
test("single HR value cannot produce fake sparkline or zones",()=>{
 const hc={hrv:50,hrvAt:at(17),openHr:{avg:125,max:160}};
 const html=pe.renderRecoveryIndicatorsHtml(hc,[],today,3,null);
 assert.ok(html.includes("Le zone non sono disponibili"));assert.ok(!html.includes("m3-zone-row"));assert.ok(!html.includes("<circle"));assert.ok(!html.includes("Nell'intervallo"));
});
test("real chart shows exactly actual distinct observed points",()=>{
 const hc={hrvHistory:rows([40,43,39])};
 const html=pe.renderRecoveryIndicatorsHtml(hc,[],today,3,null);
 assert.equal((html.match(/<circle cx=/g)||[]).length,3);assert.ok(html.includes("2026-12-11 · 40"));assert.ok(html.includes("2026-12-13 · 39"));
});
test("hero no generated sleep or readiness scores",()=>{
 const r=pe.computeReadiness({sleep:{last:{date:today,minutes:405}}},[],today);
 const m=pe.buildTriangulatedInsights({},[],today,3,r);
 assert.equal(m.sleepScore,null);assert.equal(m.readinessScore,null);
 const html=pe.renderHealthCoachHeroHtml({},[],today,3,r);assert.ok(html.includes("1 / 3 dati di oggi"));assert.ok(html.includes("Dati parziali"));
});
test("legacy go or deload objects cannot assert a physiological conclusion",()=>{
 for(const level of ["go","deload","normal"]){
   const text=pe.buildCoachBriefing({level},[]);
   assert.ok(!text.includes("recupero ottimo"));assert.ok(!text.includes("Scarico"));
 }
});
test("manual deload revert cannot overwrite completed series",()=>{
 const list=[{name:"Squat",kind:"weights",sets:[{kg:"100",reps:8},{kg:"100",reps:8},{kg:"100",reps:8}]}];
 pe.applyDeloadToDraft(list);list[0].sets[0].done=true;list[0].sets[0].kg="82";
 pe.revertDeloadFromDraft(list);assert.equal(list[0].sets[0].kg,"82");assert.equal(list[0].sets[0].done,true);
});
