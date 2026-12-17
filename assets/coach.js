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
      if (!old || at >= old.at) byDate[date] = { date:date, value:value, at:at };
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
      var text=pair[1]+": "+fmtNum(v.latest.value)+pair[2]+" ("+v.latest.date+")";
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

  // ---------- 13. Material 3 Expressive Health Coach Dashboard & Triangulated Insights (v3.27.0) ----------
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

    // Heart rate summary from openHr or latest workout with HR
    var hrAvg = null, hrMax = null, hrSource = "";
    if (hc.openHr && hc.openHr.avg) {
      hrAvg = Math.round(hc.openHr.avg);
      hrMax = hc.openHr.max ? Math.round(hc.openHr.max) : null;
      hrSource = "Sessione letta da Health Connect";
    } else if (Array.isArray(hc.workouts)) {
      for (var w = 0; w < hc.workouts.length; w++) {
        if (hc.workouts[w] && hc.workouts[w].hrAvg) {
          hrAvg = Math.round(hc.workouts[w].hrAvg);
          hrMax = hc.workouts[w].hrMax ? Math.round(hc.workouts[w].hrMax) : null;
          hrSource = (hc.workouts[w].title || "Allenamento") + (hc.workouts[w].date ? (" · " + hc.workouts[w].date) : "") + (hc.workouts[w].sourceName ? (" · " + hc.workouts[w].sourceName) : "");
          break;
        }
      }
    }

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
      headline: headline,
      p1: p1,
      p2: p2
    };
  }

  function renderHealthCoachHeroHtml(healthCache, recentSessions, todayIso, weeklyGoal, readiness) {
    var m = buildTriangulatedInsights(healthCache, recentSessions, todayIso, weeklyGoal, readiness);
    var circ = 2 * Math.PI * 52;
    var dashOff = circ * (1 - Math.max(0.04, m.weekPct / 100));
    var sleepTxt = m.sleepMin != null ? (Math.floor(m.sleepMin / 60) + " h " + (m.sleepMin % 60 < 10 ? "0" : "") + (m.sleepMin % 60) + " min") : "—";
    var sleepSub = m.recovery.sleep.latest ? m.recovery.sleep.latest.date : "Non disponibile";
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
            '<span class="m3-ring-lbl">Settimana</span>' +
            '<b class="tabular-nums">' + m.weekPct + '%</b>' +
            '<small>' + m.weekSessions + ' di ' + m.weekGoal + '</small>' +
            (m.weekTonnage > 0 ? '<span class="m3-ring-pill">+' + Math.round(m.weekTonnage / 1000) + 't</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="m3-pills-col">' +
          '<div class="m3-stat-pill is-steps" style="--fill:' + Math.max(12, m.stepsPct) + '%">' +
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
      return '<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="3" fill="currentColor"><title>'+escHtml(p.date+" · "+fmtNum(p.value))+'</title></circle>';
    }).join("");
    return '<svg class="m3-spark" viewBox="0 0 136 44" role="img" aria-label="Valori giornalieri registrati">'+dots+'</svg><p class="muted">'+escHtml(first+" – "+last)+'</p>';
  }
  function signalDetails(v,unit) {
    if(!v.latest)return '<p class="muted">Nessun dato con data disponibile.</p>';
    var text="Ultima lettura: "+v.latest.date+(v.current?" (oggi)":" (non odierna)");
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
    var sessionHr=m.hrAvg!=null?'<article class="card m3-zones-card"><h3>Battito allenamento</h3><div class="m3-hr-big">'+m.hrAvg+' bpm media'+(m.hrMax?' · '+m.hrMax+' max':'')+'</div><p class="muted">'+escHtml(m.hrSource)+' · Le zone non sono disponibili senza la distribuzione temporale delle misurazioni.</p></article>':'';
    return '<article class="card"><h3>Recupero: dati osservati</h3><p class="muted">'+escHtml(r.label)+'. Nessun punteggio fisiologico calcolato.</p><p>'+escHtml(r.reason)+'</p></article>'+sleep+'<div class="m3-vitals-grid">'+hr+hrv+'</div>'+sessionHr;
  }

  function renderContextualInsightHtml(tab, healthCache, data, extra) {
    var hc = (healthCache && !healthCache.error) ? healthCache : {};
    var d = data || {};
    var ex = extra || {};
    var title = "", body = "", sub = "";

    if (tab === "history") {
      var rec = Array.isArray(d.recent) ? d.recent : [];
      var last3 = rec.slice(0, 3), prev3 = rec.slice(3, 6);
      var avg = function (arr) {
        if (!arr.length) return 0;
        var sum = 0; for (var i = 0; i < arr.length; i++) sum += Number(arr[i].tonnage) || 0;
        return Math.round(sum / arr.length);
      };
      var a1 = avg(last3), a2 = avg(prev3);
      var watchW = (hc.workouts || []).filter(function (w) { return w && w.source !== "palestra"; });
      if (a1 > 0 && a2 > 0) {
        var pct = Math.round(((a1 - a2) / a2) * 100);
        title = pct >= 0 ? ("Volume in crescita (+" + pct + "%)") : ("Volume più leggero (" + pct + "%)");
        body = "Media ultime " + last3.length + " sessioni: " + fmtNum(a1) + " kg (vs " + fmtNum(a2) + " kg precedenti).";
      } else {
        title = rec.length + " sessioni registrate nello storico";
        body = rec.length ? ("Ultima sessione: Scheda " + rec[0].code + " · " + fmtNum(Math.round(rec[0].tonnage || 0)) + " kg.") : "Registra la prima sessione per attivare il trend di carico.";
      }
      sub = "Incrocio Zepp / Fit: " + (watchW.length ? (watchW.length + " attività cardio/esterne negli ultimi 21 gg") : "nessuna attività cardio esterna recente") +
        (hc.steps != null ? (" · " + String(hc.steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " passi oggi.") : ".");
    } else if (tab === "diet") {
      var targetKcal = Number(ex.targetKcal) || 0;
      var targetProt = Number(ex.targetProt) || 0;
      if (targetKcal > 0) {
        title = "Piano del giorno: " + targetKcal + " kcal" + (targetProt > 0 ? " · " + targetProt + "g prot" : "");
        body = "Il bilancio sotto confronta queste calorie con il consumo: allenamenti Palestra, attività del watch e saldo del periodo.";
      } else {
        title = "Piano alimentare da consultare";
        body = "Totale del giorno e bilancio calorico qui sotto; puoi confermare i pasti consumati.";
      }
      sub = (hc.steps != null ? ("Passi oggi: " + String(hc.steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " · ") : "") + "La conferma dei pasti è facoltativa.";
    } else if (tab === "weight") {
      var ws = Array.isArray(d.weights) ? d.weights : [];
      var latest = ws[0] ? Number(String(ws[0].kg).replace(",", ".")) : (hc.weightKg != null ? Number(hc.weightKg) : null);
      var older = ws.length >= 2 ? Number(String(ws[Math.min(ws.length - 1, 6)].kg).replace(",", ".")) : null;
      if (latest != null && older != null && isFinite(latest) && isFinite(older)) {
        var dw = Math.round((latest - older) * 10) / 10;
        title = Math.abs(dw) < 0.2 ? "Peso stabile (" + fmtNum(latest) + " kg)" : ("Trend peso: " + (dw > 0 ? "+" : "") + fmtNum(dw) + " kg");
        body = "Ultimo peso " + fmtNum(latest) + " kg rispetto a " + fmtNum(older) + " kg nelle ultime pesate.";
      } else {
        title = latest != null ? ("Peso attuale: " + fmtNum(latest) + " kg") : "Inizia a registrare il peso";
        body = "Aggiungi almeno 2 pesate per calcolare il trend reale e incrociarlo con dieta e volume.";
      }
      sub = "Ogni pesata salvata viene scritta automaticamente in Health Connect → Google Fit.";
    } else if (tab === "records") {
      var recs = Array.isArray(d.records) ? d.records : [];
      var best = null;
      for (var r = 0; r < recs.length; r++) {
        if (!best || (Number(recs[r].maxLoad) || 0) > (Number(best.maxLoad) || 0)) best = recs[r];
      }
      title = recs.length ? (recs.length + " record personali attivi") : "Costruisci i tuoi primi record";
      body = best ? ("Carico massimo attuale: " + best.name + " (" + fmtNum(best.maxLoad) + " kg" + (best.epley ? (", 1RM stimato " + fmtNum(Math.round(best.epley)) + " kg") : "") + ").") : "Completa una sessione per iniziare a tracciare i PR automatici.";
      var recorded = hc.sleep && hc.sleep.last;
      sub = recorded && recorded.date && positive(recorded.minutes) ? ("Ultimo sonno registrato "+recorded.date+": "+fmtNum(recorded.minutes)+" min. Non dimostra la causa dei record.") : "I dati di recupero registrati sono consultabili nei Grafici.";

    } else {
      return "";
    }

    return '<article class="m3-insight-card" style="margin-bottom:12px">' +
      '<div class="m3-insight-head"><span class="m3-sparkle">✦</span><span>Coach Insight</span></div>' +
      '<h3>' + escHtml(title) + '</h3>' +
      '<p>' + escHtml(body) + '</p>' +
      '<p class="m3-insight-sub">' + escHtml(sub) + '</p>' +
    '</article>';
  }


  return {
    buildCoachBriefing: buildCoachBriefing,
    buildRecoverySignals: buildRecoverySignals,
    buildTriangulatedInsights: buildTriangulatedInsights,
    renderHealthCoachHeroHtml: renderHealthCoachHeroHtml,
    renderRecoveryIndicatorsHtml: renderRecoveryIndicatorsHtml,
    renderContextualInsightHtml: renderContextualInsightHtml
  };
}));
