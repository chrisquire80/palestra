/* Dashboard metrics, independent of DOM and backend. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PalestraDashboard = factory();
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  function dayOffset(iso, offset) {
    var d = new Date(iso + "T12:00:00Z");
    if (!isFinite(d.getTime())) return "";
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  }
  function metrics(state, days) {
    state = state || {};
    var today = state.today || "";
    var since = dayOffset(today, -6);
    var byDate = Object.create(null), byName = Object.create(null), muscle = Object.create(null);
    (state.workouts || []).forEach(function (w) {
      (w.exercises || []).forEach(function (e) { if (e.name && e.muscle) byName[e.name] = e.muscle; });
    });
    (state.recent || []).forEach(function (s) {
      if (!s || !s.date || s.date > today) return;
      var completed = 0;
      (s.items || []).forEach(function (ex) {
        if (!ex || ex.skipped) return;
        var count = (ex.sets || []).filter(function (st) { return st && st.done !== false; }).length;
        completed += count;
        if (count && since && s.date >= since) {
          var name = byName[ex.name] || ex.muscle || "Non classificato";
          muscle[name] = (muscle[name] || 0) + count;
        }
      });
      if (!s.items || !s.items.length) completed = Math.max(0, Number(s.sets) || 0);
      if (completed) byDate[s.date] = (byDate[s.date] || 0) + completed;
    });
    var calendar = [];
    for (var i = Math.max(1, days || 28) - 1; i >= 0; i--) {
      var date = dayOffset(today, -i);
      if (date) calendar.push({ date: date, sets: byDate[date] || 0 });
    }
    return {
      calendar: calendar,
      muscles: Object.keys(muscle).map(function (name) { return { name: name, sets: muscle[name] }; })
        .sort(function (a,b) { return b.sets-a.sets || a.name.localeCompare(b.name); }),
      weekDays: calendar.slice(-7).filter(function (d) { return d.sets > 0; }).length
    };
  }
  function yearCalendar(state, year) {
    var today=state.today||"", byDate=Object.create(null), activeDays=0,totalSets=0;
    (state.recent||[]).forEach(function(s){
      if(!s || !s.date || s.date>today || s.date.slice(0,4)!==String(year))return;
      var n=Array.isArray(s.items)&&s.items.length?s.items.reduce(function(sum,e){
        if(!e||e.skipped)return sum;
        return sum+(e.sets||[]).filter(function(st){return st&&st.done!==false;}).length;
      },0):Math.max(0,Number(s.sets)||0);
      if(!n)return;
      if(!byDate[s.date])byDate[s.date]={sets:0,sessions:0};
      byDate[s.date].sets+=n;byDate[s.date].sessions++;
    });
    var months=[];
    for(var m=1;m<=12;m++){
      var days=[],nDays=new Date(Date.UTC(year,m,0)).getUTCDate();
      for(var d=1;d<=nDays;d++){
        var iso=year+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");
        var entry=byDate[iso]||{sets:0,sessions:0};
        if(entry.sets){activeDays++;totalSets+=entry.sets;}
        days.push({date:iso,sets:entry.sets,sessions:entry.sessions,future:iso>today});
      }
      months.push({month:m,days:days});
    }
    return {months:months,activeDays:activeDays,sets:totalSets};
  }
  return { metrics: metrics, dayOffset: dayOffset, yearCalendar:yearCalendar };
}));
