const assert = require("node:assert/strict");
const api = require("../../assets/calorie-balance.js");
const today = "2030-01-10", date = "2030-01-09";
const profile = { age: 40, heightCm: 175, sex: "male", bmrSource: "mifflin" };
const o = { mode: "on", today, date, profile, weights: [{date, kg: 75}], health: {
  energyDays: [{date, totalWatch: 2300, totalCoverageMin: 1440, basal: 1800, basalSource: "Example source", basalAt: 1894147200000}],
  stepsByDay: [{date, steps: 1000}]
}};
const d = api.dailyBalance(o);
assert.equal(d.restComparison.watch, 1800);
assert.equal(d.restComparison.basalSource, "Example source");
assert.equal(d.burned, d.resting + 500);
const view = api.buildView(o);
const html = api.renderBalanceHtml({main:view,today:d});
assert.ok(html.includes('data-cal-date'));
assert.ok(html.includes('data-cal-nav="yesterday"'));
assert.ok(html.includes('Example source'));
assert.equal(api.rollingStats(o, 7).count, 0); // absent meal plan
console.log("PASS historical date controls and independent imported basal");
