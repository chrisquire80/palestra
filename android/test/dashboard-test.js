const assert = require('node:assert/strict');
const { metrics, dayOffset } = require('../../assets/dashboard.js');
const state = {
  today: '2026-12-16',
  workouts: [{ exercises: [{ name: 'Panca', muscle: 'Petto' }] }],
  recent: [
    { date: '2026-12-16', items: [{name:'Panca',sets:[{done:true},{done:false},{}]}] },
    { date: '2026-12-15', items: [{name:'Rematore',muscle:'Dorso',sets:[{}]}] },
    { date: '2026-12-15', items: [{name:'Rematore',skipped:true,sets:[{}]}] },
    { date: '2026-12-01', items: [{name:'Panca',sets:[{}]}] },
    { date: '2026-12-17', sets:100 }
  ]
};
const model = metrics(state,28);
assert.equal(model.calendar.length,28);
assert.equal(model.calendar.at(-1).date,'2026-12-16');
assert.equal(model.calendar.at(-1).sets,2);
assert.equal(model.weekDays,2);
assert.deepEqual(model.muscles,[{name:'Petto',sets:2},{name:'Dorso',sets:1}]);
assert.equal(dayOffset('2026-01-01',-1),'2025-12-31');
assert.deepEqual(metrics({today:'2026-12-16'},28).muscles,[]);
console.log('PASS dashboard counts completed sets, groups by muscle and excludes future/skipped sets');

const annual=require('../../assets/dashboard.js').yearCalendar(state,2026);
assert.equal(annual.months.length,12);assert.equal(annual.activeDays,3);assert.equal(annual.sets,4);
assert.equal(annual.months[11].days[16].future,true);
assert.equal(require('../../assets/dashboard.js').yearCalendar({today:'2024-12-31'},2024).months[1].days.length,29);
console.log('PASS annual calendar handles leap year, future days and actual recorded sessions');
