const assert=require('assert');
const {build,comparison,week}=require('../../assets/progress');
// Synthetic fixture: arbitrary volumes, dates and session identifiers.
const rows=[
['2009-11-23','A',10,1000],['2009-11-25','B',12,2000],['2009-11-26','C',14,3000],
['2009-11-30','A',10,1100],['2009-12-02','B',12,2200],['2009-12-03','C',14,3300],
['2009-12-07','A',10,1200],['2009-12-09','B',12,2400],['2009-12-10','C',13,3600],
['2009-12-14','A',10,1300],['2009-12-16','B',12,2600]
].map(([date,code,sets,tonnage],i)=>({session:{date,code,sets,tonnage},prs:[],recentIdx:i})).reverse();
const m=build(rows,'2009-12-17');
assert.equal(m.complete.volume,7200);
assert.equal(m.complete.sets,35);
assert.equal(m.current.volume,3900);
assert.equal(m.current.sessions,2);
assert.equal(m.complete.sessions,3);
assert(Math.abs(m.weekDelta-(7200-6600)/6600*100)<0.001);
assert.equal(m.routines.find(x=>x.code==='A').comparison.deltaKg,100);
assert.equal(m.routines.find(x=>x.code==='C').latest.date,'2009-12-10');
assert.equal(week('2009-12-20'),'2009-12-14');
assert.equal(build([], '2009-12-17').sessionCount,0);
assert.equal(build(rows,'2009-12-15').current.sessions,1);
assert.equal(comparison({sets:10,tonnage:1000.5},{sets:10,tonnage:1000}).status,'stable');
assert.equal(comparison({sets:10,tonnage:100},{sets:11,tonnage:90}).comparable,false);
assert.equal(comparison({sets:10,tonnage:100,items:[{name:'a'}]},{sets:10,tonnage:90,items:[{name:'b'}]}).comparable,false);
assert.equal(comparison({sets:1,tonnage:10},{sets:1,tonnage:0}).deltaPct,null);
console.log('PASS progress overview aggregation and comparisons');
const {coachSummary}=require('../../assets/progress');
const coachRows=[
 {code:'A',date:'2009-12-14',previousDate:'2009-12-07',name:'Exercise 1',sets:2,previous:100,current:110,percent:10,reps:[5,5]},
 {code:'A',date:'2009-12-14',previousDate:'2009-12-07',name:'Exercise 2',sets:2,previous:100,current:100,percent:0,reps:[5,5]},
 {code:'A',date:'2009-12-14',previousDate:'2009-12-07',name:'Exercise 3',sets:2,previous:100,current:90,percent:-10,reps:[5,5]},
 {code:'A',date:'2009-12-07',previousDate:'2009-11-30',name:'Old',sets:2,previous:100,current:150,percent:50,reps:[5,5]},
 {code:'B',date:'2009-12-16',previousDate:'2009-12-02',name:'Skipped previous',sets:2,previous:100,current:130,percent:30,reps:[5,5]}
];
const results=coachSummary(m,{comparisons:coachRows});
const a=results.find(x=>x.code==='A'),b=results.find(x=>x.code==='B');
assert.equal(a.rows.length,3); assert.equal(a.up,1); assert.equal(a.down,1); assert.equal(a.stable,1);
assert.equal(b.rows.length,0);
assert.equal(coachSummary(m,null).every(x=>x.rows.length===0),true);
assert.equal(coachSummary(null,null).length,0);
console.log('PASS Smart Coach ignores stale and nonmatching routine comparisons');
