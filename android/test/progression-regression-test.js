const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const html = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
const ctx = vm.createContext({ selected: "B", dateValue: "2026-12-17", data: { today: "2026-12-17", recent: [] }, formatEditable: String });
const extract = (start, end) => html.slice(html.indexOf("    function " + start + "("), html.indexOf("    function " + end + "("));
vm.runInContext(extract("cloneSets", "formatLastTime") + extract("applyProgression", "ensureDraft"), ctx);
const target = [{ reps: 10 }, { reps: 10 }];
const sets = (kg = 50, rir = 2, reps = 10) => [{ kg, rir, reps }, { kg, rir, reps }];
const decision = (a, b, t = target) => ctx.progressionForExercise("Squat", "weights", a, b, t);
const test = (label, fn) => { fn(); console.log("PASS", label); };
test("two complete comparable sessions with all RIR >=2", () => assert.equal(decision(sets(),sets()).suggestKg,52.5));
test("missing RIR and zero RIR never increase", () => { for(const r of ["", null, 0, 1, "2–3"]) assert.equal(decision(sets(50,r),sets()).addKg,0); });
test("comma decimals supported and numeric zero retained", () => { assert.equal(decision(sets("50,0","2,5"),sets()).addKg,2.5); assert.equal(ctx.cloneSets(sets(50,0))[0].rir,0); });
test("one session, partial, extra sets and missing targets do not qualify", () => { for(const d of [decision(sets(),[]),decision(sets().slice(0,1),sets()),decision([...sets(),sets()[0]],sets()),decision(sets(),sets(),[]),decision(sets(),sets(),[{reps:0},{reps:10}])]) assert.equal(d.addKg,0); });
test("different loads are not comparable", () => assert.equal(decision(sets(55),sets(50)).addKg,0));
test("one bad day does not recommend reduction", () => assert.equal(decision(sets(50,0,6),sets()).direction,"keep"));
test("repeated large misses may propose reduction, not a negative increase", () => { const p=decision(sets(50,0,6),sets(50,1,7)); assert.equal(p.direction,"down");assert.equal(p.addKg,0);assert.equal(p.suggestKg,47.5); });
test("small misses do not propose reduction", () => { const a=sets();a[1].reps=9;assert.equal(decision(a,a).direction,"keep"); });
test("series-specific load preserved and increment capped at 5 percent", () => { const a=sets(20); a[1].kg=50; let p=decision(a,a);assert.equal(p.addKg,1);assert.deepEqual(Array.from(p.suggests),[21,51]);assert.equal(p.suggestKg,null);assert.equal(decision(sets(5),sets(5)).addKg,0); });
test("current day, future dates, other routines and duplicates excluded", () => {
  const entry=(date,code="B",kg=50)=>({date,code,items:[{name:"Squat",sets:sets(kg)}]});
  ctx.data.recent=[entry("2026-12-17"),entry("2026-12-20"),entry("2026-12-16","A"),entry("2026-12-15"),entry("2026-12-15"),entry("2026-12-12")];
  assert.deepEqual(Array.from(ctx.historySessionsForExercise("Squat"),x=>x.date),["2026-12-15","2026-12-12"]);
});
test("stale suggestion recalculated, saved queued and completed sets protected", () => {
  const ex={name:"Squat",kind:"weights",targetSets:target,sets:[{kg:"50",saved:true},{kg:"50"}],progression:{addKg:1000}};
  assert.equal(ctx.applyProgression(ex),true);assert.equal(ex.sets[0].kg,"50");assert.equal(ex.sets[1].kg,"52.5");
  for(const flag of ["queued","done"]) { ex.sets[1]={kg:"50",[flag]:true};ctx.applyProgression(ex);assert.equal(ex.sets[1].kg,"50"); }
  ex.sets.push({kg:"50"});assert.equal(ctx.applyProgression(ex),false);
  ctx.data.recent=[];ex.sets.pop();assert.equal(ctx.applyProgression(ex),false);
});
