const assert = require("node:assert/strict");
const api = require("../../assets/calorie-balance.js");
const date = "2020-04-04";
const ms = (time) => Date.parse(date+"T"+time+":00");
const clock = api.parseClockWindow(date,"17:00","18:00",10);
assert.ok(clock);
assert.equal(api.parseClockWindow(date,"18:00","17:00",10),null);
assert.equal(api.parseClockWindow(date,"17:00","17:02",10),null);
const session = {date,code:"TEST",sets:15,durationMin:60};
const o = {date,today:"2020-04-05",mode:"on",sessions:[session],weights:[{date,kg:70}],health:{
  energyDays:[{date,activeWatch:220,activeSources:["Zepp","com.android.healthconnect.phone.example"],active:[
    {s:ms("08:00"),e:ms("09:00"),k:120},
    {s:ms("17:00"),e:ms("18:00"),k:40},
    {s:ms("20:00"),e:ms("21:00"),k:60}
  ]}]
}};
let d = api.dailyBalance(o);
assert.ok(d.attribution.uncertain>0);
const corrected={...o,clockOverrides:{[date+"|TEST"]:clock}};
d=api.dailyBalance(corrected);
assert.equal(d.clocks[0].manual,true);
assert.equal(d.attribution.used,180);
assert.equal(d.attribution.replaced,40);
assert.equal(d.attribution.uncertain,0);
assert.equal(d.attribution.unassigned,0);
assert.equal(d.attribution.budget,220);
assert.ok(d.lines.some(l=>l.source==="other"&&l.kcal===180));
const html=api.renderBalanceHtml({main:api.buildView({scope:"day",...corrected}),today:d});
assert.ok(html.includes("Telefono (Health Connect)"));
assert.ok(!html.includes("com.android.healthconnect.phone.example"));
assert.ok(html.includes("Orari degli allenamenti"));
const automatic=api.dailyBalance({...o,health:{...o.health,localSessionWindows:[{id:"palestra-"+date+"-TEST",date,source:"palestra",...clock}]}});
assert.equal(automatic.clocks[0].start,clock.start);
assert.equal(automatic.attribution.used,180);
console.log("PASS manual/automatic clocks, overlapping calories and source names");
