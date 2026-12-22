const assert = require("node:assert/strict");
const pe = require("../../assets/enhancements.js");
const today = "2026-12-17";
const set = (id, opts={}) => ({id, reps:10, kg:50, done:true, saved:true, ...opts});
const session = (date, items) => ({date, items});
const ex = (name, sets, opts={}) => ({name, sets, ...opts});
const group = (history, key, lookup) => pe.computeWeeklyMuscleVolume(history,today,lookup).find(g=>g.key===key);
const test = (label, fn) => {fn();console.log("PASS",label);};
test("direct count, secondary groups separate, and no duplicate in total",()=>{
 const h=[session(today,[ex("Panca piana",[set("a"),set("b")])])];
 const g=pe.computeWeeklyMuscleVolume(h,today);
 assert.equal(g.find(x=>x.key==="Petto").sets,2);
 assert.equal(g.find(x=>x.key==="Braccia").secondary,2);
 assert.equal(g.find(x=>x.key==="Spalle").secondary,2);
 assert.equal(g.reduce((n,x)=>n+x.sets,0),2);
});
test("exercise families avoid leg curl, leg raise and bench-supported row misclassification",()=>{
 for(const [name,expected] of [["Leg curl","Gambe"],["Leg raise","Core"],["Rematore su panca inclinata","Dorso"],["Alzate laterali","Spalle"],["Curl manubri","Braccia"],["Shoulder press","Spalle"]])
 assert.equal(pe.muscleAttribution({name}).primary,expected,name);
});
test("explicit catalog and unknown exercise handling",()=>{
 const h=[session(today,[ex("Custom X",[set("a")]),ex("Custom Y",[set("b")])])];
 const lookup=name=>name==="Custom X"?{muscle:"Schiena",kind:"weights"}:null;
 assert.equal(group(h,"Dorso",lookup).sets,1);
 assert.equal(group(h,"Non classificato",lookup).sets,1);
});
test("cardio excluded by kind, catalog and known name",()=>{
 const h=[session(today,[ex("A",[set("a")],{kind:"cardio"}),ex("B",[set("b")]),ex("Tapis roulant",[set("c")])])];
 assert.equal(pe.muscleVolumeEntries(h,today,n=>n==="B"?{kind:"cardio"}:null).length,0);
});
test("only complete historical valid series, including unloaded exercise",()=>{
 const h=[session(today,[ex("Plank",[set("a",{kg:null}),set("b",{done:false}),set("c",{saved:false}),set("d",{queued:true}),set("e",{reps:null}),set("f",{reps:0}),set("g",{note:"Riscaldamento"}),set("h",{warmup:true}),null]),ex("Panca",[set("i")],{skipped:true})])];
 assert.equal(group(h,"Core").sets,1);
 assert.equal(group(h,"Petto").sets,0);
});
test("legacy absent done accepted only with positive reps; aggregate counts not guessed",()=>{
 const h=[session(today,[ex("Panca",[{reps:"8",kg:"40,5"},{}]),ex("Squat",5)])];
 assert.equal(group(h,"Petto").sets,1);assert.equal(group(h,"Gambe").sets,0);
});
test("duplicate set IDs removed across records, identical anonymous sets remain distinct",()=>{
 const h=[session(today,[ex("Panca",[set("a"),{reps:8},{reps:8}])]),session(today,[ex("Panca",[set("a")])])];
 assert.equal(group(h,"Petto").sets,3);
});
test("rolling 7 day bounds, previous 7, older and future excluded",()=>{
 const h=["2026-12-17","2026-12-11","2026-12-10","2026-12-04","2026-12-03","2026-12-18"].map((date,i)=>session(date,[ex("Panca",[set("a"+i)])]));
 const g=group(h,"Petto");assert.equal(g.sets,2);assert.equal(g.previous,2);assert.equal(group(h,"Braccia").previousSecondary,2);
});
test("exercise details retain secondary vs primary and last recorded date",()=>{
 const h=[session("2026-12-15",[ex("Panca",[set("a")]),ex("Curl",[set("b")])])];
 const g=group(h,"Braccia");assert.equal(g.daysSince,2);assert.deepEqual(g.exercises,[{name:"Curl",sets:1,secondary:0},{name:"Panca",sets:0,secondary:1}]);
});
test("heatmap and weekly direct volume agree",()=>{
 const h=[session(today,[ex("Panca",[set("a"),set("b",{note:"Warm-up"}),set("c",{done:false})])])];
 assert.equal(pe.computeMuscleRecoveryMap(h,today).Petto.sets7d,group(h,"Petto").sets);
});
test("HTML makes estimates explicit and escapes exercise names; no universal targets",()=>{
 const h=[session(today,[ex("Custom <img src=x>",[set("a")],{muscle:"Petto"})])];
 const g=pe.computeWeeklyMuscleVolume(h,today);const html=pe.renderMuscleVolumeHtml(g);
 assert.ok(html.includes("secondario è stimato"));assert.ok(html.includes("&lt;img"));assert.ok(!html.includes("<img"));assert.ok(!html.includes("fascia ottimale"));
 assert.ok(pe.renderMuscleVolumeHtml(g,true).includes("Dettaglio nei progressi"));
 assert.ok(!pe.renderMuscleVolumeHtml(g,true).includes("vol-ex-details"));
});
test("incline press and lateral raise distinguish chest and shoulders without a catalog label",()=>{
 assert.equal(pe.muscleAttribution({name:"Incline Press"}).primary,"Petto");
 assert.equal(pe.muscleAttribution({name:"Lateral Raise al cavo"}).primary,"Spalle");
 assert.equal(pe.muscleAttribution({name:"Lat Pulldown"}).primary,"Dorso");
 assert.equal(pe.muscleAttribution({name:"Leg Raise"}).primary,"Core");
});
