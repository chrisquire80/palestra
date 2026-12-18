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
 assert.equal((html.match(/<circle cx=/g)||[]).length,3);assert.ok(html.includes("11/12/2026 · 40"));assert.ok(html.includes("13/12/2026 · 39"));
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

const weeklySession=(n,kg,opts={})=>({id:"s"+n,date:day(n),code:"A",complete:true,items:[{name:"Panca",sets:[
 set("a"+n,opts.rir==null?2:opts.rir,{kg,reps:8}),
 set("b"+n,opts.rir==null?2:opts.rir,{kg,reps:8})
]}],...opts});
const weekly=(recent)=>pe.buildPersonalCoach({data:{today,recent}}).weekly;
test("weekly recap sees actual increased loads with comparable series and RIR",()=>{
 const w=weekly([weeklySession(17,55,{rir:1}),weeklySession(10,50)]);
 assert.equal(w.improved.length,1);assert.equal(w.improved[0].percent,10);assert.equal(w.improved[0].date,today);
 assert.equal(w.improved[0].rirCount,2);assert.equal(w.improved[0].lowRirCount,2);assert.equal(w.stalled.length,0);
});
test("weekly stalls require three consecutive distinct comparable dates",()=>{
 const a=weeklySession(17,50),b=weeklySession(10,50),c=weeklySession(3,50);
 assert.equal(weekly([a,b]).stalled.length,0);
 assert.equal(weekly([a,b,c]).stalled.length,1);
 assert.equal(weekly([a,b,weeklySession(6,50,{partial:true}),c]).stalled.length,0);
 const duplicate=weeklySession(10,50,{id:"duplicate"});duplicate.items[0].sets.forEach(s=>s.id+="copy");
 assert.equal(weekly([a,b,duplicate,c]).insufficient,1);
 assert.equal(weekly([a,b,weeklySession(3,55)]).stalled.length,0);
});
test("weekly comparison rejects unavailable, future, stale, mixed or mismatching records",()=>{
 const a=weeklySession(17,50),b=weeklySession(10,50);
 assert.equal(weekly([weeklySession(8,50),weeklySession(3,50)]).considered,0);
 assert.equal(weekly([weeklySession(18,55),b]).considered,0);
 assert.equal(weekly([a]).insufficient,1);
 const mixed=weeklySession(17,55);mixed.items[0].sets[1].kg=45;
 assert.equal(weekly([mixed,b]).improved.length,0);assert.equal(weekly([mixed,b]).other.length,1);
 const different=weeklySession(17,55);different.items[0].sets[1].reps=9;
 assert.equal(weekly([different,b]).insufficient,1);
 assert.equal(weekly([a,{...b,code:"B"}]).insufficient,1);
});
test("weekly recap renders dated evidence, incomplete RIR and safe escaped names",()=>{
 const a=weeklySession(17,55),b=weeklySession(10,50);
 a.items[0].name="<Panca>";b.items[0].name="<Panca>";a.items[0].sets[1].rir="";
 const m=weekly([a,b]);assert.equal(m.improved.length,1);
 const c=require("../../assets/coach.js"),html=c.renderWeeklyCoachHtml(m);
 assert.ok(html.includes('data-coach="weekly"'));assert.ok(html.includes("&lt;Panca&gt;"));assert.ok(!html.includes("<Panca>"));
 assert.ok(html.includes("17/12/2026"));assert.ok(html.includes("Alcune serie senza RIR"));assert.ok(html.includes("Nessun aumento automatico"));
 assert.ok(c.renderWeeklyCoachHtml(weekly([])).includes("Nessun esercizio registrato"));
});

test("weekly recap uses only a matching existing editor proposal with complete non-low RIR",()=>{
 const a=weeklySession(17,55),b=weeklySession(10,50);
 const suggest=[{name:"Panca",sets:[{},{}],progression:{direction:"up",chip:"+2.5",text:"+2,5 kg da valutare",suggests:[57.5,57.5]}}];
 const build=(recent,code)=>pe.buildPersonalCoach({data:{today,recent},weeklyCode:code,list:suggest}).weekly;
 assert.equal(build([a,b],"A").improved[0].suggestion,"+2,5 kg da valutare");
 assert.equal(build([a,b],"B").improved[0].suggestion,undefined);
 a.items[0].sets[0].rir=0;
 assert.equal(build([a,b],"A").improved[0].suggestion,undefined);
 a.items[0].sets[0].rir="";
 assert.equal(build([a,b],"A").improved[0].suggestion,undefined);
});

test("Progressi Smart Coach shows weekly recap without hiding the routine analysis",()=>{
 const fs=require("node:fs"),path=require("node:path"),source=fs.readFileSync(path.join(__dirname,"../../index.html"),"utf8");
 const start=source.indexOf("    function paintProgressCoach(model)"),end=source.indexOf("    function paintProgressOverview()",start);
 assert.ok(start>=0&&end>start);
 const personal=pe.buildPersonalCoach({data:{today,recent:[weeklySession(17,55),weeklySession(10,50)]}});
 const page=new Function("window","personalCoachContext","selected","data","workoutOf","todayCoachDraft","esc","itDateShort","itNum","progressPct","progressCoachCode",
   source.slice(start,end)+"\nreturn paintProgressCoach({sessionCount:2,routines:[{code:'A',latest:{date:'2026-12-17'},previous:{date:'2026-12-10'}}]});");
 const html=page({PalestraProgress:require("../../assets/progress.js"),PalestraCoach:require("../../assets/coach.js")},()=>personal,"A",{},()=>null,()=>[],String,String,String,String,"all");
 assert.ok(html.includes('data-coach="weekly"'));assert.ok(html.includes("Miglioramenti"));assert.ok(html.includes("Panca"));
 assert.ok(html.includes("Volume ↑"));assert.ok(html.includes("Vedi diario"));
});
