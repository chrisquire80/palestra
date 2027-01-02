/* Palestra coach: Coach Insights (briefing pre-sessione, insight triangolati
   salute/sessioni, insight contestuali). Estratto da assets/enhancements.js
   nello split passo 3 (v3.37.0), comportamento invariato.
   UMD: Browser (window.PalestraCoach) + Node tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PalestraCoach = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;");
  }

  function fmtNum(n) {
    if (n == null || !isFinite(n)) return "";
    var r = Math.round(n * 10) / 10;
    return String(r).replace(".", ",");
  }

  // ---------- 3e. AI Coach Pre-Session Briefing (Offline, 0ms) ----------
  function buildCoachBriefing(readiness, list) {
    var firstEx = null;
    var progEx = null;
    var i;
    for (i = 0; i < (list || []).length; i++) {
      var ex = list[i];
      if (!ex || ex.skipped || ex.kind === "cardio") continue;
      if (!firstEx) firstEx = ex;
      if (!progEx && ex.progression && ex.progression.direction === "up" && ex.progression.addKg > 0) progEx = ex;
    }
    var lvl = (readiness && readiness.level) || "unknown";
    if (lvl === "unknown" || lvl === "partial") return "Coach: dati di recupero incompleti. Il piano e i carichi rimangono da valutare senza un giudizio automatico sul recupero.";
    if (progEx) return "Coach: lo storico di "+progEx.name+" propone +"+fmtNum(progEx.progression.addKg)+" kg. Il confronto salute non certifica la prontezza a salire.";
    return "Coach: consulta i dati di recupero disponibili e lo storico delle serie. Nessun aumento o scarico automatico.";

  }


  // Dated observations, not a medical assessment or an invented readiness score.
  function positive(v) {
    if (v == null || String(v).trim() === "") return null;
    var n = Number(String(v).replace(",", "."));
    return isFinite(n) && n > 0 ? n : null;
  }
  function dayOf(at) {
    var d = new Date(Number(at));
    if (!positive(at) || !isFinite(d.getTime())) return "";
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  }
  function validDay(date, today) {
    return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      isFinite(Date.parse(date+"T12:00:00Z")) && new Date(date+"T12:00:00Z").toISOString().slice(0,10) === date && date <= today;
  }
  function ageDays(date,today) {
    return (Date.parse(today+"T12:00:00Z")-Date.parse(date+"T12:00:00Z"))/86400000;
  }
  function median(values) {
    var v = values.slice().sort(function(a,b){return a-b;});
    var n = v.length;
    return n ? (v[Math.floor((n-1)/2)]+v[Math.floor(n/2)])/2 : null;
  }
  function observedSeries(rows, today, field, latest) {
    var byDate = Object.create(null);
    (Array.isArray(rows) ? rows : []).concat(latest ? [latest] : []).forEach(function(r) {
      if (!r) return;
      var date = r.date || dayOf(r.at), value = positive(r[field]);
      if (!validDay(date,today) || value == null || ageDays(date,today)>14) return;
      var at = positive(r.at) || 0;
      var old = byDate[date];
      if (!old || at >= old.at) byDate[date] = { date:date, value:value, at:at, source:r.sourceName||r.source||"" };
    });
    return Object.keys(byDate).sort().map(function(d){return byDate[d];});
  }
  function summarizeSeries(series,today) {
    var latest = series.length ? series[series.length-1] : null;
    var prev = latest ? series.filter(function(r){return r.date<latest.date && ageDays(r.date,latest.date)<=14;}) : [];
    var baseline = prev.length >= 5 ? median(prev.map(function(r){return r.value;})) : null;
    return { latest:latest, points:series, baseline:baseline, baselineDays:prev.length,
      delta:baseline!=null ? latest.value-baseline : null, current:!!(latest && latest.date===today),
      age:latest ? ageDays(latest.date,today) : null };
  }
  function buildRecoverySignals(healthCache,todayIso,entries) {
    var hc = healthCache && !healthCache.error ? healthCache : {};
    var today = todayIso || "";
    var sleep = hc.sleep || {};
    var sleepSeries = observedSeries(sleep.nights,today,"minutes",sleep.last);
    var sl = summarizeSeries(sleepSeries,today);
    var rhr = summarizeSeries(observedSeries(hc.restingHrHistory,today,"value",{at:hc.restingHrAt,value:hc.restingHr}),today);
    var hrv = summarizeSeries(observedSeries(hc.hrvHistory,today,"value",{at:hc.hrvAt,value:hc.hrv}),today);
    var week = {sets:0,previous:0,rirCount:0,lowRirCount:0,days:0,lastDate:null};
    var days = Object.create(null);
    (entries||[]).forEach(function(e){
      if (e.daysAgo>=0 && e.daysAgo<7) {
        week.sets += e.sets; week.rirCount += e.rirCount||0; week.lowRirCount += e.lowRirCount||0;
        days[e.date]=true;
        if(!week.lastDate||e.date>week.lastDate)week.lastDate=e.date;
      } else if(e.daysAgo>=7 && e.daysAgo<14) week.previous+=e.sets;
    });
    week.days=Object.keys(days).length;
    var fresh=[sl,rhr,hrv].filter(function(v){return v.current;}).length;
    var comparable=[sl,rhr,hrv].filter(function(v){return v.current && v.baseline!=null;}).length;
    var level=fresh===0?"unknown":(comparable===0?"partial":"normal");
    var label=fresh===0?"Dati salute non aggiornati":(comparable===0?"Dati parziali":"Confronto personale disponibile");
    var reasons=[];
    [[sl,"Sonno"," min"],[rhr,"FC a riposo"," bpm"],[hrv,"HRV"," ms"]].forEach(function(pair){
      var v=pair[0]; if(!v.latest)return;
      var text=pair[1]+": "+fmtNum(v.latest.value)+pair[2]+" ("+fmtDay(v.latest.date)+")";
      if(v.baseline!=null)text+=" · mediana precedente "+fmtNum(v.baseline)+pair[2]+" ("+v.baselineDays+" giorni)";
      else text+=" · storico insufficiente per confronto";
      reasons.push(text);
    });
    reasons.push("Serie principali registrate: "+week.sets+" negli ultimi 7 gg, "+week.previous+" nei 7 precedenti");
    if(week.rirCount) reasons.push("RIR 0–1 dichiarato in "+week.lowRirCount+" di "+week.rirCount+" serie con RIR registrato");
    else reasons.push("RIR non disponibile nello storico recente");
    reasons.push("Non misura il recupero fisiologico e non determina automaticamente i carichi.");
    return {level:level,label:label,score:null,score100:null,reason:reasons.join(" · "),sleep:sl,rhr:rhr,hrv:hrv,training:week,fresh:fresh,comparable:comparable};
  }

  // Coaching facts are deliberately separable from the recommendations in the
  // exercise editor. No guessed loads, recovery scores or dietary prescriptions.
  function finite(v) {
    if(v==null || String(v).trim()==="")return null;
    var n=Number(String(v).replace(",","."));
    return isFinite(n)?n:null;
  }
  function signed(n) { return (n>0?"+":"")+fmtNum(n); }
  function compareExerciseEntries(entries) {
    var byExercise=Object.create(null), result=[];
    (entries||[]).forEach(function(e){
      if(!e.code || !e.name)return;
      var key=JSON.stringify([e.code,String(e.name).trim().toLowerCase()]);
      (byExercise[key]||(byExercise[key]=[])).push(e);
    });
    Object.keys(byExercise).forEach(function(key){
      var rows=byExercise[key].slice().sort(function(a,b){return b.date.localeCompare(a.date);});
      if(rows.length<2)return;
      var latest=rows[0],prev=rows[1];
      if(latest.date===prev.date || rows.filter(function(r){return r.date===prev.date;}).length!==1)return;
      if(!latest.comparable||!prev.comparable||!latest.performed.length||latest.performed.length!==prev.performed.length)return;
      if(!latest.performed.every(function(st,i){return st.reps===prev.performed[i].reps;}))return;
      var vol=function(r){return r.performed.reduce(function(sum,st){return sum+st.kg*st.reps;},0);};
      var a=vol(latest),b=vol(prev);
      if(!(b>0))return;
      result.push({name:latest.name,code:latest.code,date:latest.date,previousDate:prev.date,
        sets:latest.performed.length,reps:latest.performed.map(function(st){return st.reps;}),
        current:a,previous:b,delta:a-b,percent:(a-b)*100/b,loads:latest.performed.map(function(st,i){return {from:prev.performed[i].kg,to:st.kg,reps:st.reps};}),recent:rows.slice(0,5).filter(function(r){return r.comparable&&r.performed.length===latest.performed.length&&r.performed.every(function(st,i){return st.reps===latest.performed[i].reps;});}).reverse().map(function(r){return {date:r.date,value:vol(r)};})});
    });
    return result.sort(function(a,b){return b.date.localeCompare(a.date)||a.name.localeCompare(b.name);});
  }
  function observedRecords(entries) {
    var map=Object.create(null);
    (entries||[]).forEach(function(e){
      if(!e.name)return;
      var key=String(e.name).trim().toLowerCase();
      (e.performed||[]).forEach(function(st){
        if(!positive(st.kg))return;
        if(!map[key]||st.kg>map[key].kg||(st.kg===map[key].kg&&e.date>map[key].date))
          map[key]={name:e.name,kg:st.kg,reps:st.reps,date:e.date,code:e.code};
      });
    });
    return Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return b.date.localeCompare(a.date)||a.name.localeCompare(b.name);});
  }
  function summarizeEnergy(day) {
    if(!day||day.future)return {available:false,future:!!(day&&day.future),text:day&&day.future?"Giorno futuro: solo il piano può essere disponibile.":"Bilancio non disponibile."};
    var plan=finite(day.intake), burned=finite(day.burned), confirmed=day.confirmed||{}, count=finite(confirmed.count), planned=finite(confirmed.planned), kcal=finite(confirmed.kcal);
    if(day.intakeMissing)plan=null;
    var text="Piano stimato"+(plan!=null?": "+fmtNum(plan)+" kcal":" non disponibile")+
      " · consumo giornaliero stimato"+(burned!=null?": "+fmtNum(burned)+" kcal":" non disponibile")+".";
    if(plan!=null&&burned!=null&&finite(day.balance)!=null)text+=" Saldo dello scenario: "+signed(day.balance)+" kcal"+(finite(day.margin)!=null?" (±"+fmtNum(day.margin)+")":"")+".";
    if(planned>0&&count!=null)text+=" Pasti confermati: "+count+"/"+planned+(kcal!=null?" ("+fmtNum(kcal)+" kcal del piano)":"")+".";
    else text+=" Pasti effettivi non verificati.";
    text+=" Non è un consuntivo del cibo realmente assunto.";
    if(day.healthMissing)text+=" Dati attività incompleti.";
    return {available:plan!=null||burned!=null,date:day.date,text:text};
  }
  // Weekly recap: last 7 calendar days (including today), latest consecutive
  // comparable records from the preceding 28 days. Keep load observations,
  // not forecasts or physiological readiness claims. Multiple same-day
  // sessions cannot be ordered reliably in this history, so skip that group.
  function buildWeeklyCoach(entries,today,suggestions,suggestionCode) {
    var groups=Object.create(null), improved=[], stalled=[], other=[], insufficient=0;
    (entries||[]).forEach(function(e){
      if(!e||!e.code||!e.name||!validDay(e.date,today)||ageDays(e.date,today)>=28)return;
      var key=JSON.stringify([e.code,String(e.name).trim().toLowerCase()]);
      (groups[key]||(groups[key]=[])).push(e);
    });
    function comparable(a,b){
      return a.comparable&&b.comparable&&Array.isArray(a.performed)&&Array.isArray(b.performed)&&
        a.performed.length>0&&a.performed.length===a.sets&&b.performed.length===b.sets&&
        a.performed.length===b.performed.length&&a.performed.every(function(p,i){
          var q=b.performed[i];return p&&q&&positive(p.kg)!=null&&positive(q.kg)!=null&&
            Number.isInteger(p.reps)&&p.reps>0&&p.reps===q.reps;
        });
    }
    function equalLoads(a,b) { return a.performed.every(function(p,i){return Math.abs(p.kg-b.performed[i].kg)<0.000001;}); }
    function volume(e){return e.performed.reduce(function(sum,p){return sum+p.kg*p.reps;},0);}
    Object.keys(groups).forEach(function(key){
      var rows=groups[key].slice().sort(function(a,b){return b.date.localeCompare(a.date);});
      var latest=rows[0],prev=rows[1],third=rows[2];
      if(ageDays(latest.date,today)>=7)return;
      function uniqueDate(e){return e&&rows.filter(function(r){return r.date===e.date;}).length===1;}
      if(!uniqueDate(latest)||!uniqueDate(prev)||!comparable(latest,prev)){insufficient++;return;}
      var rirCount=Number(latest.rirCount)||0,low=Number(latest.lowRirCount)||0;
      var row={name:latest.name,code:latest.code,date:latest.date,previousDate:prev.date,
        reps:latest.performed.map(function(p){return p.reps;}),
        loads:latest.performed.map(function(p){return p.kg;}),
        previousLoads:prev.performed.map(function(p){return p.kg;}),
        previous:volume(prev),current:volume(latest),
        rirCount:rirCount,lowRirCount:low,sets:latest.performed.length};
      row.percent=(row.current-row.previous)*100/row.previous;
      var matches=(suggestions||[]).filter(function(p){return p&&suggestionCode===latest.code&&
        String(p.name||"").trim().toLowerCase()===String(latest.name).trim().toLowerCase();});
      if(matches.length===1&&rirCount===row.sets&&low===0){
        row.suggestion=matches[0].text||matches[0].chip||"";
      }
      if(latest.performed.every(function(p,i){return p.kg>=prev.performed[i].kg;})&&
        latest.performed.some(function(p,i){return p.kg-prev.performed[i].kg>0.000001;})){
        improved.push(row);
      }else if(uniqueDate(third)&&comparable(prev,third)&&equalLoads(latest,prev)&&equalLoads(prev,third)){
        row.thirdDate=third.date;stalled.push(row);
      }else{
        other.push(row);
      }
    });
    function byRecent(a,b){return b.date.localeCompare(a.date)||a.name.localeCompare(b.name)||a.code.localeCompare(b.code);}
    return {improved:improved.sort(byRecent),stalled:stalled.sort(byRecent),other:other.sort(byRecent),
      insufficient:insufficient,considered:improved.length+stalled.length+other.length+insufficient};
  }
  function renderWeeklyCoachHtml(weekly){
    if(!weekly)return "";
    function loads(a){return a.map(fmtNum).join(" / ");}
    function rowHtml(r,isStall){
      var evidence="Scheda "+r.code+" · "+fmtDay(r.previousDate)+" → "+fmtDay(r.date)+" · ripetizioni "+r.reps.join("/")+
        " · carichi "+loads(r.previousLoads)+" → "+loads(r.loads)+" kg";
      if(isStall)evidence="Scheda "+r.code+" · "+[r.thirdDate,r.previousDate,r.date].map(fmtDay).join(", ")+
        " · stessi carichi "+loads(r.loads)+" kg × "+r.reps.join("/")+" rip.";
      var rir=r.rirCount>0?"RIR 0–1 in "+r.lowRirCount+"/"+r.rirCount+" serie con RIR registrato nell’ultima sessione."+
        (r.rirCount<r.sets?" Alcune serie senza RIR.":""):"RIR non disponibile nell’ultima sessione.";
      var consider=isStall?"Valuta lo storico e le sensazioni prima di decidere se mantenere o modificare i carichi.":
        "Valuta la proposta di carico in Allenati, se disponibile.";
      if(r.suggestion)consider="Proposta già disponibile in Allenati: "+r.suggestion+" Valutala prima di applicarla.";
      if(r.lowRirCount>0)consider="Considera lo sforzo registrato prima di valutare qualsiasi aumento.";
      return '<div class="pc-line"><b>'+escHtml(r.name)+(isStall?'':' · '+escHtml(signed(r.percent))+'% volume')+
        '</b><p>'+escHtml(evidence)+'</p><p class="muted pc-note">'+escHtml(rir+" "+consider)+'</p></div>';
    }
    function group(label,rows,isStall,empty,key){
      if(!rows.length)return '<p class="muted pc-note"><b>'+label+':</b> '+empty+'</p>';
      return '<div class="progress-coach-group"><h4>'+label+'</h4>'+rows.slice(0,3).map(function(r){return rowHtml(r,isStall);}).join("")+
        (rows.length>3?'<details data-keep-open="weekly-coach-'+key+'"><summary>Altri '+(rows.length-3)+'</summary>'+rows.slice(3).map(function(r){return rowHtml(r,isStall);}).join("")+'</details>':"")+'</div>';
    }
    return '<section class="pc-week" data-coach="weekly"><h4>Coach settimanale · ultimi 7 giorni</h4><p class="muted pc-note">Tutte le schede · confronto tra sessioni registrate negli ultimi 28 giorni.</p>'+
      '<div class="progress-coach-metrics"><div><b class="up">'+weekly.improved.length+'</b><span>Carichi cresciuti</span></div><div><b>'+weekly.stalled.length+'</b><span>Stalli osservati</span></div><div><b>'+weekly.insufficient+'</b><span>Dati insufficienti</span></div></div>'+
      (weekly.considered?group("Miglioramenti",weekly.improved,false,"Nessun aumento uniforme dei carichi osservato.","improved")+
        group("Stalli osservati",weekly.stalled,true,"Nessun caso con tre sessioni consecutive a carichi invariati.","stall")+
        (weekly.other.length?'<p class="muted pc-note">'+weekly.other.length+' altri confronti senza chiaro aumento o tre carichi invariati.</p>':""):
        '<p class="muted pc-note">Nessun esercizio registrato negli ultimi 7 giorni con scheda identificata.</p>')+
      '<p class="muted pc-note">Servono serie complete, stessa scheda, stesse ripetizioni e date distinte; per uno stallo servono 3 sessioni consecutive comparabili. Carichi invariati non dimostrano un mancato progresso. Nessun aumento automatico.</p></section>';
  }
  function buildPersonalCoach(o) {
    o=o||{};
    var today=o.today||"", entries=(o.entries||[]).filter(function(e){return e&&validDay(e.date,today);});
    var days=Object.create(null), priorDays=Object.create(null), sessions=Object.create(null), primary=0,previous=0;
    entries.forEach(function(e){
      var age=ageDays(e.date,today);
      if(age<7){days[e.date]=true;primary+=e.sets;if(e.code)sessions[e.date+"|"+e.code]=true;}
      else if(age<14){priorDays[e.date]=true;previous+=e.sets;}
    });
    var groupRows=(o.groups||[]).filter(function(g){return g.sets>0||g.previous>0;}).map(function(g){
      return {key:g.key,sets:g.sets||0,previous:g.previous||0,secondary:g.secondary||0};
    }).sort(function(a,b){return b.sets-a.sets||a.key.localeCompare(b.key);});
    var suggestions=eligibleSuggestions(o.list);
    var compared=compareExerciseEntries(entries), records=observedRecords(entries);
    return {today:today,activeDays:Object.keys(days).length,previousDays:Object.keys(priorDays).length,
      sessionCount:Object.keys(sessions).length,primary:primary,previous:previous,groups:groupRows,
      comparisons:compared,records:records,weekly:buildWeeklyCoach(entries,today,suggestions,o.weeklyCode),suggestions:suggestions,recovery:o.recovery||null,energy:summarizeEnergy(o.balance)};
  }
  function eligibleSuggestions(list) {
    return (list||[]).filter(function(e){
      return e&&!e.skipped&&!e._deloadOrig&&e.progression&&e.progression.chip&&Array.isArray(e.sets)&&
        Array.isArray(e.progression.suggests)&&e.sets.length===e.progression.suggests.length&&e.sets.some(function(st){return !st.done&&!st.saved&&!st.queued;});
    }).map(function(e){return {name:e.name,direction:e.progression.direction,text:e.progression.text,chip:e.progression.chip};});
  }
  function fmtDay(date) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date||"") ? date.split("-").reverse().join("/") : "—";
  }
  function fmtSleep(n) { var min=Math.round(n); return Math.floor(min/60)+" h "+String(min%60).padStart(2,"0")+" min"; }
  function fmtCount(n) { return finite(n)==null?"—":String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,"."); }
  function comparisonText(c) {
    return "Scheda "+c.code+" · "+fmtDay(c.date)+" vs "+fmtDay(c.previousDate)+" · "+c.sets+" serie ("+c.reps.join("/")+" rip): "+
      fmtNum(c.previous)+" → "+fmtNum(c.current)+" kg di volume ("+signed(c.percent)+"%).";
  }
  function rankedComparisons(rows) {
    return (rows||[]).slice().sort(function(a,b){
      return Number(/circuit/i.test(a.name))-Number(/circuit/i.test(b.name))||Math.abs(b.percent)-Math.abs(a.percent)||b.date.localeCompare(a.date)||a.name.localeCompare(b.name);
    });
  }
  function weekSummary(m) {
    var a=m.activeDays?m.primary/m.activeDays:null,b=m.previousDays?m.previous/m.previousDays:null;
    var parts=[];
    if(a!=null&&b!=null){
      var perDay=a-b;
      if(Math.abs(perDay)<Math.max(.5,b*.05))parts.push("Serie per giornata pressoché invariate.");
      else parts.push("Serie per giornata "+(perDay>0?"in aumento":"in diminuzione")+" ("+signed(perDay)+").");
      if(m.activeDays!==m.previousDays)parts.push("I giorni registrati sono "+(m.activeDays>m.previousDays?"più numerosi":"meno numerosi")+"; il totale risente anche della frequenza.");
    } else parts.push("Non ci sono giornate registrate in entrambi i periodi per un confronto della media.");
    return {average:a,previousAverage:b,text:parts.join(" ")};
  }
  function coachLine(title,body){return '<div class="pc-line"><b>'+escHtml(title)+'</b><p>'+escHtml(body)+'</p></div>';}
  function recoveryRows(r) {
    var specs=[["Sonno","sleep",fmtSleep,"min"],["FC a riposo","rhr",function(n){return fmtNum(n)+" bpm";},"bpm"],["HRV","hrv",function(n){return fmtNum(n)+" ms";},"ms"]];
    return specs.map(function(s){
      var v=r&&r[s[1]],l=v&&v.latest;
      var status=!l?"Non disponibile":v.current?"Oggi":"Ultima: "+fmtDay(l.date);
      var desc=v&&v.current&&v.baseline!=null?"Mediana personale "+s[2](v.baseline)+" · Δ "+signed(v.delta)+" "+s[3]+" ("+v.baselineDays+" gg)":v&&v.current?"Storico insufficiente per confronto":"Nessun confronto odierno";
      return {label:s[0],value:l?s[2](l.value):"—",status:status,desc:desc,source:l&&l.source,points:v&&v.points||[]};
    });
  }
  function healthStrip(r,hc) {
    var rows=recoveryRows(r), steps=hc&&finite(hc.steps);
    function cell(label,value,sub){
      return '<div class="pc-metric"><span>'+escHtml(label)+'</span><b>'+escHtml(value)+'</b><small>'+escHtml(sub)+'</small></div>';
    }
    return '<div class="pc-health-grid" role="group" aria-label="Dati salute">'+cell("Passi",fmtCount(steps),steps==null?"Non disponibili":"Oggi")+
       rows.map(function(row){return cell(row.label,row.value,row.status);}).join("")+'</div>';
  }
  function healthDetails(r,hc) {
    return (hc&&hc.readAt?'<p class="muted pc-note">Ultima sincronizzazione: '+escHtml(new Date(hc.readAt).toLocaleString("it-IT"))+' · Health Connect</p>':'')+recoveryRows(r).map(function(v){return '<details><summary>'+escHtml(v.label+' · '+v.value)+'</summary>'+coachLine(v.label,v.status+". "+v.desc+". Fonte: "+(v.source||"Health Connect (app origine non disponibile)")+".")+miniSparklineSvg(v.points.filter(function(p){return ageDays(p.date,v.points[v.points.length-1].date)<7;}))+'</details>';}).join("")+
      '<p class="muted pc-note">Disponibilità dei dati: '+(r?r.fresh:0)+'/3 odierni, '+(r?r.comparable:0)+'/3 confrontabili. Non è un punteggio di recupero.</p>'+
      (r&&r.training&&r.training.rirCount?coachLine("Sforzo percepito","RIR 0–1 in "+r.training.lowRirCount+"/"+r.training.rirCount+" serie con RIR registrato negli ultimi 7 giorni."):'<p class="muted pc-note">RIR non disponibile nello storico recente.</p>');
  }
  function comparisonCard(c) {
    var max=Math.max(1,c.current,c.previous);
    var bars='<div class="pc-compare-bars" aria-hidden="true"><div class="pc-track"><i class="pc-prior" style="width:'+100*c.previous/max+'%"></i></div><div class="pc-track"><i class="pc-current" style="width:'+100*c.current/max+'%"></i></div></div>';
    return '<details class="pc-comparison" data-keep-open="compare-'+escHtml(c.code+'-'+c.name)+'"><summary><span class="pc-compare-top"><b>'+escHtml(c.name)+'</b><span>'+escHtml(signed(c.percent))+'%</span></span><span class="pc-compare-meta">'+escHtml(fmtNum(c.previous)+' → '+fmtNum(c.current)+' kg · '+c.code)+'</span>'+bars+'</summary><p>'+escHtml(comparisonText(c))+'</p>'+ (c.loads||[]).map(function(x,i){return '<p class="pc-note">Serie '+(i+1)+' · '+escHtml(fmtNum(x.from)+' → '+fmtNum(x.to)+' kg × '+x.reps)+'</p>';}).join("")+miniSparklineSvg(c.recent||[])+'</details>';
  }
  function renderPersonalCoachHtml(m, compact, hc) {
    if(!m)return "";
    var w=weekSummary(m),ranked=rankedComparisons(m.comparisons),max=Math.max(1,m.primary,m.previous);
    function bar(label,n,cls){
      return '<div class="pc-volume-row"><span>'+label+'</span><div class="pc-track" aria-hidden="true"><i class="'+cls+'" style="width:'+Math.min(100,Math.max(0,n/max*100))+'%"></i></div><b>'+n+'</b></div>';
    }
    var recap='<div class="pc-week"><h4>Allenamenti · ultimi 7 giorni</h4><div class="pc-kpis"><div><strong>'+m.activeDays+'</strong><span>giorni registrati</span><small>Prima: '+m.previousDays+'</small></div><div><strong>'+ (w.average==null?"—":fmtNum(w.average))+'</strong><span>serie / giorno attivo</span><small>Prima: '+(w.previousAverage==null?"—":fmtNum(w.previousAverage))+'</small></div></div>'+
      '<div class="pc-volume-chart" role="group" aria-label="Serie principali: '+m.primary+' attuali, '+m.previous+' precedenti">'+bar("Attuali",m.primary,"pc-current")+bar("Precedenti",m.previous,"pc-prior")+'</div><p class="pc-insight">'+escHtml(w.text)+'</p></div>';
    var performance='<h4>Confronti tra esercizi</h4>'+
      (ranked.length?ranked.slice(0,3).map(function(c){return comparisonCard(c);}).join(""):coachLine("Storico insufficiente","Servono due sessioni della stessa scheda, con serie e ripetizioni comparabili."))+
      (ranked.length>3?'<details data-keep-open="comparisons"><summary>'+ (ranked.length===4?'Altro confronto':'Altri '+(ranked.length-3)+' confronti') +'</summary>'+ranked.slice(3).map(function(c){return comparisonCard(c);}).join("")+'</details>':"")+
      '<p class="muted pc-note">Grigio: precedente · Blu: ultimo. Volume = carico × ripetizioni; non misura da solo intensità o forza.</p>';
    var group=m.groups.map(function(g){return coachLine(g.key,g.sets+" serie principali vs "+g.previous+" · "+g.secondary+" secondarie stimate.");}).join("");
    var proposals=m.suggestions.length?m.suggestions.map(function(s){return coachLine(s.name,s.text||s.chip);}).join(""):'<p class="muted">Apri Allenati per verificare le proposte di carico della scheda e le motivazioni.</p>';
    var energy=coachLine("Bilancio energetico",m.energy.text);
    var record=m.records.length?'<details data-keep-open="records-today"><summary>Record di carico · '+m.records.length+' esercizi</summary>'+m.records.map(function(x){return coachLine(x.name,fmtNum(x.kg)+" kg × "+x.reps+" · "+fmtDay(x.date));}).join("")+'</details>':"";
    var hasHealth = (hc && finite(hc.steps) != null) || ["sleep","rhr","hrv"].some(function(key){
      return m.recovery && m.recovery[key] && m.recovery[key].latest;
    });
    var hasHistory = m.activeDays > 0 || m.previousDays > 0 || ranked.length > 0;
    var healthGrid = healthStrip(m.recovery,hc);
    var healthSummary = compact && !hasHealth ? "Dettagli salute · Dati non disponibili"
      : "Dettagli salute · "+(m.recovery?m.recovery.fresh:0)+"/3 odierni";
    var stats = recap+performance;
    if (compact && !hasHistory) {
      stats = '<details class="pc-history-details" data-keep-open="week-history"><summary>Riepilogo · Nessuno storico recente</summary>'+stats+'</details>';
    }
    return '<article class="card pc-card pc-dashboard" data-coach="personal"><h3>Coach personale</h3>'+
      (compact && !hasHealth ? "" : healthGrid)+
      '<details class="pc-health-details" data-keep-open="health"><summary>'+healthSummary+'</summary>'+
        (compact && !hasHealth ? healthGrid : "")+healthDetails(m.recovery,hc)+'</details>'+
      stats+
      '<details class="pc-volume-details" data-keep-open="volume"><summary>Volume, carichi e bilancio</summary>'+group+record+proposals+energy+'</details>'+
      '<p class="muted pc-note">Nessuna modifica automatica del piano.</p></article>';
  }
  function renderEditorCoachHtml(r,list,deloadActive,hc) {
    var proposals=eligibleSuggestions(list);
    var proposalText=proposals.length?proposals.length+" "+(proposals.length===1?"proposta":"proposte")+" di carico":"Nessuna proposta di variazione";
    var proposalList=proposals.length?proposals.map(function(s){return coachLine(s.name,s.text||s.chip);}).join(""):'<p class="muted">Le proposte compaiono solo quando lo storico e i dati delle serie soddisfano i criteri. I dettagli sono nei singoli esercizi.</p>';
    return '<div class="pc-editor-tools" data-coach="session"><div class="pc-editor-top"><details class="pc-editor-details" data-keep-open="session-coach"><summary>Coach · '+escHtml(proposalText)+'</summary>'+proposalList+
      '<p class="muted pc-note">Nessun carico viene cambiato automaticamente. Valuta le proposte nei singoli esercizi.</p>'+
      healthStrip(r,hc)+'<details data-keep-open="session-health"><summary>Dettagli salute</summary>'+healthDetails(r,hc)+'</details>'+
      '<button class="deload-toggle'+(deloadActive?' is-active':'')+'" type="button" data-action="toggle-deload">'+(deloadActive?"Scarico attivo · Ripristina":"Attiva scarico manuale (−15% kg / −1 serie)")+'</button></details>'+
      '<button class="secondary pc-focus" type="button" data-action="focus-open">Focus</button></div>'+
      (deloadActive?'<p class="muted pc-note">Scarico manuale attivo · apri Coach per ripristinare.</p>':'')+'</div>';
  }

  // ---------- 13. Material 3 Expressive Health Coach Dashboard & Triangulated Insights (v3.27.0) ----------
  // Completeness describes the API read, not continuous watch measurement.
  function heartReadLabel(status) {
    if (status === "partial") return "Lettura parziale";
    if (status === "unavailable") return "Lettura non disponibile";
    if (status === "complete") return "";
    return "Copertura non verificata";
  }

  function heartObservation(snapshot, workout) {
    var hc = snapshot || {};
    var status = hc.heartHistoryStatus;
    if (hc.error || status === "unavailable") return null;
    var row;
    if (status === "partial") row = workout ? workout.partialHr : hc.partialOpenHr;
    else if (workout) row = {avg: workout.hrAvg, max: workout.hrMax, n: workout.hrN};
    else row = hc.openHr;
    if (!row || row.avg == null || !Number.isFinite(Number(row.avg)) || Number(row.avg) < 30 || Number(row.avg) > 230) return null;
    var max = Number(row.max);
    var n = Number(row.n);
    if ((status === "complete" || status === "partial") && (!Number.isSafeInteger(n) || n < 1)) return null;
    return {avg: Math.round(Number(row.avg)), max: Number.isFinite(max) && max >= Number(row.avg) && max <= 230 ? Math.round(max) : null,
      n: Number.isSafeInteger(n) && n > 0 ? n : null, status: status === "complete" || status === "partial" ? status : "unknown"};
  }

  function buildTriangulatedInsights(healthCache, recentSessions, todayIso, weeklyGoal, readiness) {
    var hc = (healthCache && !healthCache.error) ? healthCache : {};
    var rec = Array.isArray(recentSessions) ? recentSessions : [];
    var goal = Math.max(1, Number(weeklyGoal) || 3);
    var today = todayIso ? new Date(todayIso + "T12:00:00") : new Date();
    var weekSessions = 0, weekTonnage = 0, weekSets = 0;
    for (var i = 0; i < rec.length; i++) {
      var s = rec[i];
      if (!s || !s.date) continue;
      var sd = new Date(s.date + "T12:00:00");
      var diffDays = Math.floor((today - sd) / 86400000);
      if (diffDays >= 0 && diffDays < 7) {
        weekSessions++;
        weekTonnage += Number(s.tonnage) || 0;
        weekSets += Number(s.sets) || 0;
      }
    }
    var weekPct = Math.min(100, Math.round((weekSessions / goal) * 100));
    var steps = hc.steps != null ? Number(hc.steps) : null;
    var stepsPct = steps != null ? Math.min(100, Math.round((steps / 10000) * 100)) : 0;
    var kcal = hc.caloriesBurned != null ? Number(hc.caloriesBurned) : null;
    var distKm = hc.distanceKm != null ? Number(hc.distanceKm) : null;

    var signals = readiness && readiness.sleep && readiness.rhr && readiness.hrv ? readiness : buildRecoverySignals(hc,todayIso,[]);
    var sleepMin = signals.sleep.latest ? signals.sleep.latest.value : null;
    var sleepLabel = signals.sleep.latest ? (signals.sleep.current ? "Notte registrata" : "Ultima notte registrata") : "Non disponibile";
    var sleepScore = null, rdScore = null, rdLevel = signals.level;
    var rhr = signals.rhr.latest ? signals.rhr.latest.value : null;
    var hrv = signals.hrv.latest ? signals.hrv.latest.value : null;
    var rhrOk = null, hrvOk = null;
    var nights = signals.sleep.points;

    // Keep partial samples visible only with their explicit read status.
    var observedHeart = heartObservation(hc), hrSource = "";
    if (observedHeart) hrSource = "Sessione letta da Health Connect";
    else if (Array.isArray(hc.workouts)) {
      for (var w = 0; w < hc.workouts.length; w++) {
        if (!hc.workouts[w]) continue;
        observedHeart = heartObservation(hc, hc.workouts[w]);
        if (observedHeart) {
          hrSource = (hc.workouts[w].title || "Allenamento") + (hc.workouts[w].date ? (" · " + hc.workouts[w].date) : "") + (hc.workouts[w].sourceName ? (" · " + hc.workouts[w].sourceName) : "");
          break;
        }
      }
    }
    var hrAvg = observedHeart ? observedHeart.avg : null;
    var hrMax = observedHeart ? observedHeart.max : null;
    var hrStatus = observedHeart ? observedHeart.status : hc.heartHistoryStatus;
    var hrLabel = hrAvg != null || hrStatus === "partial" || hrStatus === "unavailable" ? heartReadLabel(hrStatus) : "";

    var headline = signals.label;
    var p1 = "Dati osservati, non una misura del recupero. Valuta insieme sonno, carico registrato e sensazioni.";
    if (signals.training && signals.training.rirCount) {
      p1 += " RIR 0–1 in "+signals.training.lowRirCount+"/"+signals.training.rirCount+" serie con RIR registrato negli ultimi 7 giorni.";
    }
    var triBits = [], p2 = "";
    if (steps != null) triBits.push(String(steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " passi");
    if (distKm != null) triBits.push(fmtNum(distKm) + " km");
    if (kcal != null) triBits.push(String(kcal).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " kcal bruciate");
    if (rhr != null) triBits.push("FC a riposo " + rhr + " bpm ("+signals.rhr.latest.date+")");
    if (hrv != null) triBits.push("HRV " + hrv + " ms ("+signals.hrv.latest.date+")");
    if (triBits.length) {
      p2 = "Triangolazione Health Connect / Fit / Zepp: dati disponibili " + triBits.join(" · ") + ".";
    } else {
      p2 = "Collega Health Connect, Google Fit e Zepp in Impostazioni per incrociare passi, sonno, HRV e battito con le tue schede.";
    }

    return {
      weekSessions: weekSessions,
      weekGoal: goal,
      weekPct: weekPct,
      weekTonnage: Math.round(weekTonnage),
      steps: steps,
      stepsPct: stepsPct,
      kcal: kcal,
      distKm: distKm,
      readinessScore: rdScore,
      recovery: signals,
      sleepMin: sleepMin,
      sleepScore: sleepScore,
      sleepLabel: sleepLabel,
      rhr: rhr,
      rhrOk: rhrOk,
      hrv: hrv,
      hrvOk: hrvOk,
      nights: nights,
      hrAvg: hrAvg,
      hrMax: hrMax,
      hrSource: hrSource,
      hrLabel: hrLabel,
      headline: headline,
      p1: p1,
      p2: p2
    };
  }

  function renderHealthCoachHeroHtml(healthCache, recentSessions, todayIso, weeklyGoal, readiness, personal) {
    var m = buildTriangulatedInsights(healthCache, recentSessions, todayIso, weeklyGoal, readiness);
    var circ = 2 * Math.PI * 52;
    var dashOff = circ * (1 - (personal ? Math.min(7,personal.activeDays)/7 : 0));
    var sleepTxt = m.sleepMin != null ? (Math.floor(m.sleepMin / 60) + " h " + (m.sleepMin % 60 < 10 ? "0" : "") + (m.sleepMin % 60) + " min") : "—";
    var sleepSub = m.recovery.sleep.latest ? fmtDay(m.recovery.sleep.latest.date) : "Non disponibile";
    var stepsTxt = m.steps != null ? String(m.steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "—";
    var nowStr = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

    return '<section class="m3-coach-wrap">' +
      '<div class="m3-hero-grid">' +
        '<div class="m3-ring-card">' +
          '<svg class="m3-ring-svg" viewBox="0 0 128 128" aria-hidden="true">' +
            '<circle class="m3-ring-bg" cx="64" cy="64" r="52"></circle>' +
            '<circle class="m3-ring-fg" cx="64" cy="64" r="52" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + dashOff.toFixed(1) + '"></circle>' +
          '</svg>' +
          '<div class="m3-ring-center">' +
            '<span class="m3-ring-lbl">Ultimi 7 gg</span>' +
            '<b class="tabular-nums">' + (personal ? personal.activeDays : "—") + '</b>' +
            '<small>giorni registrati</small>' +
          '</div>' +
        '</div>' +
        '<div class="m3-pills-col">' +
          '<div class="m3-stat-pill is-steps" style="--fill:' + (m.steps == null ? 0 : m.stepsPct) + '%">' +
            '<div class="m3-stat-ic">👟</div>' +
            '<div class="m3-stat-body"><span>Passi</span><b class="tabular-nums">' + escHtml(stepsTxt) + '</b></div>' +
          '</div>' +
          '<div class="m3-stat-pill is-ready" style="--fill:' + 0 + '%">' +
            '<div class="m3-stat-ic">⚡</div>' +
            '<div class="m3-stat-body"><span>Recupero</span><small>' + escHtml(m.recovery.fresh + " / 3 dati di oggi") + '</small></div>' +
          '</div>' +
          '<div class="m3-stat-pill is-sleep" style="--fill:' + 0 + '%">' +
            '<div class="m3-stat-ic">🌙</div>' +
            '<div class="m3-stat-body"><span>' + escHtml(sleepTxt) + '</span><small>' + escHtml(sleepSub) + '</small></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<article class="m3-insight-card">' +
        '<div class="m3-insight-head"><span class="m3-sparkle">✦</span><span>' + escHtml(nowStr) + ' · Coach Insight</span></div>' +
        '<h3>' + escHtml(m.headline) + '</h3>' +
        '<p>' + escHtml(m.p1) + '</p>' +
        '<details class="home-details"><summary>Dettagli salute</summary><p class="m3-insight-sub">' + escHtml(m.p2) + '</p><p class="m3-insight-sub">' + escHtml(m.recovery.reason) + '</p></details>' +
      '</article>' +
    '</section>';
  }

  function miniSparklineSvg(points) {
    if (!points || points.length < 2) return '<p class="muted">Storico insufficiente per il grafico.</p>';
    var vals=points.map(function(p){return p.value;});
    var min=Math.min.apply(null,vals),max=Math.max.apply(null,vals),span=Math.max(1,max-min);
    var first=points[0].date,last=points[points.length-1].date,days=Math.max(1,ageDays(first,last));
    // Dated points only; gaps are not interpolated.
    var dots=points.map(function(p){
      var x=6+124*ageDays(first,p.date)/days,y=38-32*(p.value-min)/span;
      return '<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="3" fill="currentColor"><title>'+escHtml(fmtDay(p.date)+" · "+fmtNum(p.value))+'</title></circle>';
    }).join("");
    return '<svg class="m3-spark" viewBox="0 0 136 44" role="img" aria-label="Valori giornalieri registrati">'+dots+'</svg><p class="muted">'+escHtml(fmtDay(first)+" – "+fmtDay(last))+'</p>';
  }
  function signalDetails(v,unit) {
    if(!v.latest)return '<p class="muted">Nessun dato con data disponibile.</p>';
    var text="Ultima lettura: "+fmtDay(v.latest.date)+(v.current?" (oggi)":" (non odierna)");
    if(v.baseline!=null)text+=" · mediana "+fmtNum(v.baseline)+" "+unit+" ("+v.baselineDays+" giorni precedenti) · differenza "+(v.delta>0?"+":"")+fmtNum(v.delta)+" "+unit;
    else text+=" · servono almeno 5 giorni precedenti per il confronto.";
    return '<p class="muted">'+escHtml(text)+'</p>';
  }
  function renderRecoveryIndicatorsHtml(healthCache,recentSessions,todayIso,weeklyGoal,readiness) {
    var m=buildTriangulatedInsights(healthCache,recentSessions,todayIso,weeklyGoal,readiness),r=m.recovery;
    function card(title,v,unit,display) {
      return '<article class="card m3-vital-card"><p class="eyebrow">'+escHtml(title)+'</p><div class="m3-vital-val tabular-nums">'+
        (v.latest?escHtml(display(v.latest.value)):'—')+'</div>'+signalDetails(v,unit)+miniSparklineSvg(v.points)+'</article>';
    }
    var sleep=card("Sonno",r.sleep,"min",function(n){return Math.floor(n/60)+" h "+Math.round(n%60)+" min";});
    var hr=card("FC a riposo",r.rhr,"bpm",function(n){return fmtNum(n)+" bpm";});
    var hrv=card("HRV",r.hrv,"ms",function(n){return fmtNum(n)+" ms";});
    var sessionHr=m.hrAvg!=null?'<article class="card m3-zones-card"><h3>Battito allenamento</h3><div class="m3-hr-big">'+m.hrAvg+' bpm media'+(m.hrMax?' · '+m.hrMax+' max':'')+'</div><p class="muted">'+escHtml(m.hrSource)+(m.hrLabel?' · '+escHtml(m.hrLabel):'')+' · Le zone non sono disponibili senza la distribuzione temporale delle misurazioni.</p></article>':(m.hrLabel?'<article class="card"><h3>Battito allenamento</h3><p class="muted">'+escHtml(m.hrLabel)+' · Nessuna misura verificata.</p></article>':'');
    return '<article class="card"><h3>Recupero: dati osservati</h3><p class="muted">'+escHtml(r.label)+'. Nessun punteggio fisiologico calcolato.</p><p>'+escHtml(r.reason)+'</p></article>'+sleep+'<div class="m3-vitals-grid">'+hr+hrv+'</div>'+sessionHr;
  }

  function renderContextualInsightHtml(tab, healthCache, data, extra) {
    var d=data||{}, ex=extra||{}, model=ex.personal, title="",body="",sub="";
    if(tab==="history"){
      title="Confronti tra sessioni";
      body=model&&model.comparisons.length?model.comparisons[0].name+" · "+comparisonText(model.comparisons[0]):"Non ci sono ancora sessioni comparabili per stesso esercizio, scheda e ripetizioni.";
      sub="Il volume è carico × ripetizioni, non una misura diretta della forza.";
    }else if(tab==="diet"){
      title="Piano alimentare e dati registrati";
      body=summarizeEnergy(ex.balance).text;
      sub="Il coach non modifica le calorie del piano né propone compensazioni.";
    }else if(tab==="weight"){
      var byDay=Object.create(null),today=d.today||"";
      (d.weights||[]).forEach(function(w){
        if(w&&validDay(w.date,today)&&positive(w.kg)!=null&&!byDay[w.date])byDay[w.date]=positive(w.kg);
      });
      var dates=Object.keys(byDay).sort().reverse();
      title="Pesate registrate";
      body=dates.length?fmtNum(byDay[dates[0]])+" kg · "+fmtDay(dates[0]):"Nessuna pesata datata disponibile.";
      if(dates.length>=2)body+=" · precedente "+fmtNum(byDay[dates[1]])+" kg del "+fmtDay(dates[1])+" (differenza "+signed(byDay[dates[0]]-byDay[dates[1]])+" kg).";
      sub="Due pesate non definiscono da sole un trend o una modifica del piano.";
    }else if(tab==="records"){
      title="Carichi registrati per esercizio";
      var record=model&&model.records[0];
      body=record?record.name+" · "+fmtNum(record.kg)+" kg × "+record.reps+" · "+fmtDay(record.date)+".":"Consulta i record per esercizio nello storico.";
      sub="Nessuna previsione di massimale futuro: i record valgono per il singolo esercizio e lo storico disponibile.";
    }else return "";
    return '<article class="m3-insight-card" style="margin-bottom:12px"><h3>'+escHtml(title)+'</h3><p>'+escHtml(body)+'</p><p class="m3-insight-sub">'+escHtml(sub)+'</p></article>';
  }


  return {
    buildCoachBriefing: buildCoachBriefing,
    buildRecoverySignals: buildRecoverySignals,
    buildPersonalCoach: buildPersonalCoach,
    buildWeeklyCoach: buildWeeklyCoach,
    renderWeeklyCoachHtml: renderWeeklyCoachHtml,
    renderPersonalCoachHtml: renderPersonalCoachHtml,
    renderEditorCoachHtml: renderEditorCoachHtml,
    weekSummary: weekSummary,
    heartObservation: heartObservation,
    heartReadLabel: heartReadLabel,
    buildTriangulatedInsights: buildTriangulatedInsights,
    renderHealthCoachHeroHtml: renderHealthCoachHeroHtml,
    renderRecoveryIndicatorsHtml: renderRecoveryIndicatorsHtml,
    renderContextualInsightHtml: renderContextualInsightHtml
  };
}));
