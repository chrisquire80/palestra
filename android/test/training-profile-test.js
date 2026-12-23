const assert = require("node:assert/strict");
const P = require("../../assets/training-profile.js");
const pe = require("../../assets/enhancements.js");
const empty = {goal:"",experience:"",days:0,equipment:[]};
assert.deepEqual(P.normalize(null),empty);
assert.deepEqual(P.normalize({goal:"<img>",experience:"invalid",days:9,equipment:["Cavi","Cavi","fake","Manubri"]}),{...empty,equipment:["Manubri","Cavi"]});
const profile=P.normalize({goal:"strength",experience:"beginner",days:3,equipment:["Manubri"]});
assert.equal(profile.days,3);
assert.equal(P.hasProfile(empty),false);
assert.equal(P.hasProfile(profile),true);
assert.equal(P.normalize({days:"3"}).days,0);
const storage={v:null,getItem(){return this.v;},setItem(k,v){this.v=v;},removeItem(){this.v=null;}};
assert.equal(P.save(storage,profile),true);
assert.deepEqual(P.load(storage),profile);
assert.equal(P.save({...storage,setItem(){}}, {...profile,days:2}),false);
assert.equal(P.save({...storage,setItem(){throw Error("disk");}},profile),false);
assert.equal(P.save(storage,empty),true);
assert.deepEqual(P.load(storage),empty);
assert.deepEqual(P.load({...storage,getItem(){return "broken";}}),empty);
const variants=pe.suggestExerciseSubstitutes("Panca piana bilanciere","Petto");
const ordered=P.orderAlternatives(["Chest Press", "Panca piana manubri","Panca piana bilanciere"],profile,n=>pe.exerciseProfile(n));
assert.deepEqual(ordered,["Panca piana manubri","Chest Press","Panca piana bilanciere"]);
assert.deepEqual(P.orderAlternatives(variants,empty,n=>pe.exerciseProfile(n)),variants);
assert.deepEqual(P.orderAlternatives(["Unknown","Known"],profile,n=>n==="Known"?{equipment:"Manubri"}:{equipment:""}),["Known","Unknown"]);
assert.equal(P.compatible("Unknown",profile,()=>({equipment:""})),false);
assert.equal(P.compatible("Known",profile,()=>({equipment:"Manubri"})),true);
assert.equal(P.coachSummary(empty,{}),null);
const unknown=P.coachSummary(profile,{});
assert.match(unknown.frequency,/Storico non disponibile/);
assert.match(unknown.recovery,/non disponibili/);
const s=P.coachSummary(profile,{activeDays:2,recovery:{fresh:1}});
assert.match(s.frequency,/2 di 3/);
assert.match(s.recovery,/parziali/);
assert.match(s.goal,/carich/i);
assert.match(s.experience,/tecnica/i);
assert.match(P.coachSummary(profile,{activeDays:5,recovery:{fresh:3}}).frequency,/5 di 3/);
assert.doesNotMatch(P.coachSummary(profile,{activeDays:5,recovery:{fresh:3}}).recovery,/pronto|aumenta/i);
console.log("PASS training profile validation, local storage, alternative ordering, contextual coach");

// Cross-view model: only registered days, never sum duplicate days as sessions.
const recent=[
 {date:"2026-12-21",code:"A",sets:3},{date:"2026-12-21",code:"B",sets:2},
 {date:"2026-12-23",code:"A",sets:2},{date:"2026-12-22",code:"A",sets:2,queued:true},
 {date:"2026-12-24",code:"A",sets:2},{date:"2026-12-20",code:"A",sets:2},{date:"2026-12-13",code:"B",sets:2},
 {date:"2026-12-22",code:"A",sets:2,partial:true},{date:"2026-12-22",code:"A",sets:0},
 {date:"2026-12-22",code:"A",sets:2,complete:false},{date:"2026-02-31",code:"A",sets:2}];
const input={today:"2026-12-23",recent,trainingDays:[1,3,5,5,9],groups:[{key:"Petto",sets:5,daysSince:0},{key:"Dorso",sets:0,daysSince:null}],charts:[{key:"x",points:[{maxKg:20},{maxKg:22}]}],weights:[{date:"2026-12-22",kg:80},{date:"2026-12-01",kg:82},{date:"2026-12-24",kg:79}]};
const before=JSON.stringify(input);
const link=P.weeklyContext(profile,input);
assert.equal(link.registeredDays,3);
assert.equal(link.previousDays,1);
assert.equal(link.weekDays,2);
assert.equal(link.plannedDays,3);
assert.equal(link.matchedDays,2);
assert.equal(link.offPlanDays,0);
assert.deepEqual(link.nextDates,["2026-12-25","2026-12-28","2026-12-30"]);
assert.equal(link.goalMetric,"carichi");
assert.equal(link.comparableCount,1);
assert.deepEqual(link.recentGroups,[{key:"Petto",sets:5,daysSince:0}]);
assert.deepEqual(link.weight,{first:{date:"2026-12-01",kg:82},latest:{date:"2026-12-22",kg:80},delta:-2});
assert.equal(JSON.stringify(input),before);
assert.equal(P.weeklyContext(empty,input),null);
assert.equal(P.weeklyContext(profile,{...input,recent:undefined}).registeredDays,null);
assert.equal(P.weeklyContext(profile,{...input,recent:[]}).registeredDays,0);
assert.equal(P.weeklyContext(profile,{...input,trainingDays:[]}).matchedDays,null);
assert.equal(P.weeklyContext(profile,{...input,trainingDays:[1]}).mismatch,true);
assert.equal(P.weeklyContext(profile,{...input,trainingDays:[1]}).offPlanDays,1);
assert.equal(P.weeklyContext(profile,{...input,weights:[...input.weights,{date:"2026-12-22",kg:81}]}).weight,null);
assert.equal(P.weeklyContext({...profile,goal:"muscle"},input).goalMetric,"serie");
assert.equal(P.weeklyContext({...profile,goal:"consistency"},input).goalMetric,"giorni");
assert.equal(P.weeklyContext(profile,{...input,today:"2026-02-31"}),null);
console.log("PASS linked profile model: registered days, calendar, measurements and immutable inputs");
