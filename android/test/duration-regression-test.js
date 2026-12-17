const assert=require("node:assert/strict");
const bal=require("../../assets/calorie-balance.js");
const test=(name,fn)=>{fn();console.log("PASS",name);};
const dayMs=(iso,h,m)=>Date.parse(iso+"T"+String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")+":00Z");

test("full mixed workout with one-minute save window is reconstructed from completed sets", () => {
  const date="2020-01-01", start=dayMs(date,18,0), end=start+60000;
  // Synthetic exercise log, not a user's actual stored session.
  const items=[6,4,6,3,3].map((n,i)=>({name:"Strength "+i,sets:Array.from({length:n},()=>({reps:10,kg:25}))}));
  items.push({name:"Circuito",sets:Array.from({length:3},()=>({reps:12,kg:10}))});
  items.push({name:"Cardio",sets:[{reps:10}]});
  const session={date,code:"TEST",sets:26,durationMin:1,items,tonnage:6000};
  const d=bal.sessionDuration(session);
  assert.equal(d.forceSets,22);assert.equal(d.circuitSets,3);assert.equal(d.cardioMin,10);
  assert.ok(d.estimatedMin>=50&&d.estimatedMin<=70,JSON.stringify(d));
  const day=bal.dailyBalance({date,today:date,mode:"on",weights:[{date,kg:80}],sessions:[session],health:{stepsByDay:[{date,steps:6000}],workouts:[
    {id:"palestra-"+date+"-TEST",source:"palestra",date,start,end,min:1},
    {source:"other",date,type:"Allenamento",title:"Altri",start:start-3600000,end:start,min:60},
    {source:"other",date,type:"Camminata",title:"Walk",start:dayMs(date,10,0),end:dayMs(date,10,15),min:15}
  ]}});
  const gym=day.lines.filter(l=>l.source==="palestra");
  assert.equal(gym.length,3);assert.ok(gym.every(l=>l.kcal>10&&l.detail.includes("stimata da serie")));
  assert.ok(!day.lines.some(l=>l.label.includes("Altri")));assert.ok(day.note.includes("attività generiche"));
  assert.ok(gym.reduce((sum,l)=>sum+l.kcal,0)>100);
});
test("motion-only calorie interval cannot replace a full strength workout",()=>{
  const date="2020-01-01",start=dayMs(date,18,0),end=dayMs(date,19,0);
  const day=bal.dailyBalance({date,today:date,mode:"on",weights:[{date,kg:80}],sessions:[{date,code:"A",sets:20,durationMin:60}],health:{energyDays:[{date,activeWatch:20,active:[{s:start,e:end,k:20}]}],workouts:[{id:"palestra-"+date+"-A",source:"palestra",date,start,end,min:60},{source:"zepp",type:"Camminata",date,start,end,min:60}]}});
  const gym=day.lines.find(l=>l.source==="palestra");assert.ok(gym.kcal>20);assert.equal(gym.fromWatch,false);assert.equal(day.lines.filter(l=>l.source==="health").length,0);
});
test("cardio minutes are not doubled and skipped sets do not affect reconstruction",()=>{
  const d=bal.sessionDuration({cardioMin:10,items:[{name:"Cardio",sets:[{reps:10}]},{name:"Strength",skipped:true,sets:[{reps:12}]},{name:"Strength",sets:[{reps:8,done:false}]}]});
  assert.equal(d.cardioMin,10);assert.equal(d.forceSets,0);assert.equal(d.estimatedMin,10);
});
test("observed server window wins over legacy duration without watch records",()=>{
  const date="2020-01-01",start=dayMs(date,18,0),end=start+62*60000;
  const session={date,code:"A",sets:20,durationMin:1,startedAt:start,endedAt:end,durationSource:"observed"};
  const day=bal.dailyBalance({date,today:date,mode:"on",weights:[{date,kg:80}],sessions:[session],health:{}});
  const gym=day.lines.find(l=>l.source==="palestra");assert.ok(gym.detail.includes("62")&&gym.detail.includes("registrata"),gym.detail);
});
