/* Progressi 3.52 — aggregazioni dello storico disponibile, senza modifiche ai dati. */
(function(root,factory){var api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.PalestraProgress=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  function num(v){var n=Number(v);return Number.isFinite(n)&&n>=0?n:0;}
  function round(v){return Math.round(v*10)/10;}
  function iso(s){return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+"T12:00:00Z"));}
  function addDays(s,n){var d=new Date(s+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
  function week(s){var d=new Date(s+"T12:00:00Z");return addDays(s,-((d.getUTCDay()+6)%7));}
  function signature(s){var items=(s.items||[]).map(function(x){return String(x&&x.name||"").trim().toLowerCase();}).filter(Boolean).sort();return items.length?items.join("|"):null;}
  function comparison(now,prev){
    if(!now||!prev)return null;
    var a=num(now.tonnage),b=num(prev.tonnage),diff=round(a-b),pct=b>0?(a-b)/b*100:null;
    var sa=signature(now),sb=signature(prev);
    var comparable=num(now.sets)===num(prev.sets)&&(!sa||!sb||sa===sb);
    var status=pct===null?"unknown":Math.abs(pct)<0.1?"stable":pct>0?"up":"down";
    return {deltaKg:diff,deltaPct:pct,deltaSets:num(now.sets)-num(prev.sets),comparable:comparable,status:status,exerciseMatch:sa&&sb?sa===sb:null};
  }
  function build(entries,today,span){
    if(!iso(today))return null;
    span=Math.max(2,Math.min(12,Number(span)||5));
    var rows=(entries||[]).filter(function(x){return x&&x.session&&iso(x.session.date)&&x.session.date<=today;}).slice().sort(function(a,b){return a.session.date.localeCompare(b.session.date)||Number(b.recentIdx||0)-Number(a.recentIdx||0);});
    var current=week(today),buckets={},weeks=[],codes={},earliest=rows.length?rows[0].session.date:null;
    for(var i=span-1;i>=0;i--){var key=addDays(current,-i*7);var bucket={start:key,end:addDays(key,6),current:i===0,sessions:0,sets:0,volume:0,prs:0,entries:[]};buckets[key]=bucket;weeks.push(bucket);}
    rows.forEach(function(entry){
      var s=entry.session,k=week(s.date),b=buckets[k];
      if(b){b.sessions++;b.sets+=num(s.sets);b.volume+=num(s.tonnage);b.prs+=(entry.prs||[]).length;b.entries.push(entry);}
      var code=String(s.code||"");if(!code)return;
      if(!codes[code])codes[code]=[];codes[code].push(entry);
    });
    weeks.forEach(function(b){b.volume=round(b.volume);b.coverageKnown=!!earliest&&earliest<=b.start;});
    var complete=weeks[weeks.length-2],previous=weeks.length>2?weeks[weeks.length-3]:null;
    var comparable=complete.sessions>0&&previous&&previous.sessions>0;
    var weekDelta=comparable&&previous.volume>0?(complete.volume-previous.volume)/previous.volume*100:null;
    var routines=Object.keys(codes).sort().map(function(code){
      var list=codes[code],last=list[list.length-1],prev=list.length>1?list[list.length-2]:null;
      return {code:code,latest:last.session,previous:prev&&prev.session,comparison:comparison(last.session,prev&&prev.session),points:list.slice(-6).map(function(e){return {date:e.session.date,volume:num(e.session.tonnage),sets:num(e.session.sets)};})};
    });
    return {weeks:weeks,current:weeks[weeks.length-1],complete:complete,previous:previous,weekDelta:weekDelta,routines:routines,sessionCount:rows.length};
  }
  // Reuse strict personal coach exercise comparisons, requiring the last two routine dates.
  function coachSummary(model,personal){
    var routines=(model&&model.routines)||[], comparisons=(personal&&personal.comparisons)||[];
    return routines.map(function(r){
      var last=r.latest,prev=r.previous;
      var rows=last&&prev&&last.date!==prev.date?comparisons.filter(function(c){
        return c.code===r.code&&c.date===last.date&&c.previousDate===prev.date&&Number.isFinite(c.percent)&&c.previous>0&&c.sets>0;
      }):[];
      rows=rows.slice().sort(function(a,b){return Math.abs(b.percent)-Math.abs(a.percent)||a.name.localeCompare(b.name);});
      var up=rows.filter(function(c){return c.percent>=0.1;}).length;
      var down=rows.filter(function(c){return c.percent<=-0.1;}).length;
      return {code:r.code,date:last&&last.date,previousDate:prev&&prev.date,rows:rows,up:up,down:down,stable:rows.length-up-down,hasPrevious:!!prev};
    });
  }
  return {build:build,comparison:comparison,week:week,coachSummary:coachSummary};
});
