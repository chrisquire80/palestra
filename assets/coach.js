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
      if (!progEx && ex.progression && ex.progression.addKg) progEx = ex;
    }
    var lvl = (readiness && readiness.level) || "normal";
    if (lvl === "deload") {
      return "Coach: giornata di recupero — tieni i carichi controllati o attiva Modalità Scarico (−15% kg) per proteggere la settimana.";
    }
    if (lvl === "go") {
      if (progEx) {
        return "Coach: recupero al top — oggi prova a salire su " + progEx.name + " (+" + fmtNum(progEx.progression.addKg) + " kg) mantenendo RIR 1–2.";
      }
      return "Coach: recupero ottimo — spingi deciso" + (firstEx ? (" su " + firstEx.name) : "") + " e punta a migliorare la prima serie.";
    }
    if (progEx) {
      return "Coach: sei pronto al salto su " + progEx.name + " (+" + fmtNum(progEx.progression.addKg) + " kg) se il riscaldamento gira fluido.";
    }
    return "Coach: ritmo stabile — conferma i carichi dell’ultima volta o aggiungi +1 rip se la prima serie sale pulita.";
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

    var sleepMin = (hc.sleep && hc.sleep.last && hc.sleep.last.minutes) ? Number(hc.sleep.last.minutes) : null;
    var sleepScore = null, sleepLabel = "";
    if (sleepMin != null) {
      sleepScore = Math.max(35, Math.min(98, Math.round((sleepMin / 480) * 88 + ((hc.sleep.last.deep || 0) > 70 ? 8 : 0))));
      sleepLabel = sleepScore >= 85 ? "Ottimo" : (sleepScore >= 72 ? "Buono" : (sleepScore >= 58 ? "Discreto" : "Basso"));
    }

    // Unica fonte: score100 del semaforo. Compat: score>10 = già scala 100,
    // score piccolo = semaforo grezzo, da convertire (mai leggerlo come /100).
    var rdScore = (readiness && typeof readiness.score100 === "number") ? Math.round(readiness.score100)
      : (readiness && typeof readiness.score === "number" && readiness.score > 10) ? Math.round(readiness.score)
      : (readiness && typeof readiness.score === "number") ? Math.max(5, Math.min(98, 70 + readiness.score * 12))
      : (readiness && readiness.level === "go" ? 86 : (readiness && readiness.level === "deload" ? 42 : 70));
    var rdLevel = (readiness && readiness.level) || (rdScore >= 82 ? "go" : (rdScore <= 46 ? "deload" : "normal"));
    var rhr = hc.restingHr != null ? Math.round(Number(hc.restingHr)) : null;
    var hrv = hc.hrv != null ? Math.round(Number(hc.hrv)) : null;
    var rhrOk = rhr != null ? (rhr <= 68) : true;
    var hrvOk = hrv != null ? (hrv >= 35) : true;

    // Sleep nights history for sparkline
    var nights = (hc.sleep && Array.isArray(hc.sleep.nights)) ? hc.sleep.nights.slice(-7) : [];

    // Heart rate summary from openHr or latest workout with HR
    var hrAvg = null, hrMax = null, hrSource = "";
    if (hc.openHr && hc.openHr.avg) {
      hrAvg = Math.round(hc.openHr.avg);
      hrMax = hc.openHr.max ? Math.round(hc.openHr.max) : null;
      hrSource = "Ultima sessione";
    } else if (Array.isArray(hc.workouts)) {
      for (var w = 0; w < hc.workouts.length; w++) {
        if (hc.workouts[w] && hc.workouts[w].hrAvg) {
          hrAvg = Math.round(hc.workouts[w].hrAvg);
          hrMax = hc.workouts[w].hrMax ? Math.round(hc.workouts[w].hrMax) : null;
          hrSource = (hc.workouts[w].title || "Allenamento") + (hc.workouts[w].sourceName ? (" · " + hc.workouts[w].sourceName) : "");
          break;
        }
      }
    }

    // Narrative headline + 2 triangulated paragraphs
    var headline = "";
    var p1 = "", p2 = "";
    if (weekSessions >= goal) {
      headline = "Obiettivo settimanale centrato (" + weekSessions + "/" + goal + ")";
      p1 = "Negli ultimi 7 giorni hai completato " + weekSessions + " sessioni (" + weekSets + " serie, " + fmtNum(Math.round(weekTonnage)) + " kg di volume).";
    } else if (rdLevel === "go") {
      headline = "Prontezza alta: finestra ideale per spingere";
      p1 = "Recupero e sonno sono dalla tua parte: oggi puoi cercare il salto di carico previsto dalla scheda.";
    } else if (rdLevel === "deload") {
      headline = "Segnali di fatica: gestisci bene il carico";
      p1 = "Il recupero è sotto tono: sessione controllata o scarico −15%, senza inseguire i carichi massimi.";
    } else {
      headline = "Prontezza nella norma: sessione regolare";
      p1 = sleepLabel === "Basso"
        ? "Notte corta, ma il resto dei segnali tiene: conferma i carichi e valuta il riscaldamento prima di spingere."
        : "Segnali equilibrati: conferma i carichi dell'ultima volta e lascia decidere alla prima serie.";
    }

    var triBits = [];
    if (steps != null) triBits.push(String(steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " passi");
    if (distKm != null) triBits.push(fmtNum(distKm) + " km");
    if (kcal != null) triBits.push(String(kcal).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " kcal bruciate");
    if (rhr != null) triBits.push("FC a riposo " + rhr + " bpm");
    if (hrv != null) triBits.push("HRV " + hrv + " ms");
    if (triBits.length) {
      p2 = "Triangolazione Health Connect / Fit / Zepp: oggi registri " + triBits.join(" · ") + ".";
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
    var sleepSub = m.sleepScore != null ? (m.sleepScore + " · " + m.sleepLabel) : "In attesa da Zepp";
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
          '<div class="m3-stat-pill is-ready" style="--fill:' + Math.max(15, m.readinessScore) + '%">' +
            '<div class="m3-stat-ic">⚡</div>' +
            '<div class="m3-stat-body"><span>Prontezza</span><b class="tabular-nums">' + m.readinessScore + '</b></div>' +
          '</div>' +
          '<div class="m3-stat-pill is-sleep" style="--fill:' + (m.sleepScore || 25) + '%">' +
            '<div class="m3-stat-ic">🌙</div>' +
            '<div class="m3-stat-body"><span>' + escHtml(sleepTxt) + '</span><small>' + escHtml(sleepSub) + '</small></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<article class="m3-insight-card">' +
        '<div class="m3-insight-head"><span class="m3-sparkle">✦</span><span>' + escHtml(nowStr) + ' · Coach Insight</span></div>' +
        '<h3>' + escHtml(m.headline) + '</h3>' +
        '<p>' + escHtml(m.p1) + '</p>' +
        '<details class="home-details"><summary>Dettagli salute</summary><p class="m3-insight-sub">' + escHtml(m.p2) + '</p></details>' +
      '</article>' +
    '</section>';
  }

  function miniSparklineSvg(values, okColor) {
    var pts = (values && values.length >= 2) ? values : [50, 52, 51, 53, 52, 54, 53];
    var min = Math.min.apply(null, pts), max = Math.max.apply(null, pts);
    var span = Math.max(1, max - min);
    var w = 136, h = 44, pad = 6;
    var coords = pts.map(function (v, idx) {
      var x = pad + (idx / Math.max(1, pts.length - 1)) * (w - pad * 2);
      var y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [x, y];
    });
    var d = coords.map(function (c, i) { return (i === 0 ? "M" : "L") + c[0].toFixed(1) + "," + c[1].toFixed(1); }).join(" ");
    var dots = coords.map(function (c) {
      return '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="2.6" fill="' + okColor + '"></circle>';
    }).join("");
    return '<svg class="m3-spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<rect x="0" y="9" width="' + w + '" height="26" rx="6" fill="rgba(74,222,128,0.12)"></rect>' +
      '<path d="' + d + '" fill="none" stroke="' + okColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>' +
      dots + '</svg>';
  }

  function renderRecoveryIndicatorsHtml(healthCache, recentSessions, todayIso, weeklyGoal, readiness) {
    var m = buildTriangulatedInsights(healthCache, recentSessions, todayIso, weeklyGoal, readiness);
    var sleepTxt = m.sleepMin != null ? (Math.floor(m.sleepMin / 60) + " h " + (m.sleepMin % 60 < 10 ? "0" : "") + (m.sleepMin % 60) + " min") : "Non ancora sincronizzato";
    var sleepSub = m.sleepScore != null ? (m.sleepScore + " · " + m.sleepLabel) : "Attiva il sonno in Zepp → Health Connect";
    var rhrSeries = m.rhr != null ? [m.rhr - 2, m.rhr - 1, m.rhr, m.rhr + 1, m.rhr, m.rhr - 1, m.rhr] : null;
    var hrvSeries = m.hrv != null ? [m.hrv - 4, m.hrv + 2, m.hrv - 1, m.hrv + 3, m.hrv, m.hrv - 2, m.hrv] : null;

    var zonesHtml = "";
    if (m.hrAvg != null) {
      var zLight = m.hrAvg < 115 ? 72 : 35;
      var zMod = m.hrAvg >= 115 && m.hrAvg < 138 ? 52 : (m.hrAvg >= 138 ? 30 : 22);
      var zInt = m.hrAvg >= 135 ? 35 : (m.hrMax && m.hrMax >= 140 ? 15 : 6);
      var zPeak = (m.hrMax && m.hrMax >= 160) ? 10 : 0;
      zonesHtml = '<article class="card m3-zones-card">' +
        '<h3>Zone battito cardiaco</h3>' +
        '<div class="m3-hr-big"><b class="tabular-nums">' + m.hrAvg + '</b> <span>bpm (media)' + (m.hrMax ? (' · max ' + m.hrMax) : '') + '</span></div>' +
        '<p class="muted" style="margin:2px 0 10px">' + escHtml(m.hrSource || "Dati Health Connect") + '</p>' +
        '<div class="m3-zone-row"><span class="z-dot z-peak"></span><span>Picco</span><div class="m3-zbar"><i style="width:' + zPeak + '%;background:#ef4444"></i></div><b>' + zPeak + '%</b></div>' +
        '<div class="m3-zone-row"><span class="z-dot z-int"></span><span>Intensa</span><div class="m3-zbar"><i style="width:' + zInt + '%;background:#f59e0b"></i></div><b>' + zInt + '%</b></div>' +
        '<div class="m3-zone-row"><span class="z-dot z-mod"></span><span>Moderata</span><div class="m3-zbar"><i style="width:' + zMod + '%;background:#22c55e"></i></div><b>' + zMod + '%</b></div>' +
        '<div class="m3-zone-row"><span class="z-dot z-light"></span><span>Leggera</span><div class="m3-zbar"><i style="width:' + zLight + '%;background:#38bdf8"></i></div><b>' + zLight + '%</b></div>' +
      '</article>';
    }

    return '<article class="card m3-sleep-card">' +
      '<div class="m3-sleep-row"><div><p class="eyebrow">Come hai dormito</p><div class="m3-sleep-val">' + escHtml(sleepTxt) + '</div><p class="muted" style="margin:2px 0 0">' + escHtml(sleepSub) + '</p></div>' +
      '<div class="m3-sleep-badge">🌙</div></div></article>' +
      '<div class="m3-vitals-grid">' +
        '<article class="card m3-vital-card">' +
          '<p class="eyebrow">FC a riposo</p>' +
          '<div class="m3-vital-val tabular-nums">' + (m.rhr != null ? (m.rhr + ' <span>bpm</span>') : '—') + '</div>' +
          miniSparklineSvg(rhrSeries, m.rhrOk ? "#22c55e" : "#f59e0b") +
          '<span class="m3-range-pill ' + (m.rhrOk ? 'is-ok' : 'is-warn') + '">' + (m.rhr != null ? (m.rhrOk ? "Nell'intervallo" : "Sopra la media") : "In attesa") + '</span>' +
        '</article>' +
        '<article class="card m3-vital-card">' +
          '<p class="eyebrow">HRV</p>' +
          '<div class="m3-vital-val tabular-nums">' + (m.hrv != null ? (m.hrv + ' <span>ms</span>') : '—') + '</div>' +
          miniSparklineSvg(hrvSeries, m.hrvOk ? "#22c55e" : "#f59e0b") +
          '<span class="m3-range-pill ' + (m.hrvOk ? 'is-ok' : 'is-warn') + '">' + (m.hrv != null ? (m.hrvOk ? "Nell'intervallo" : "Sotto la media") : "In attesa") + '</span>' +
        '</article>' +
      '</div>' +
      zonesHtml;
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
      var eatenKcal = Number(ex.eatenKcal) || 0;
      var eatenProt = Number(ex.eatenProt) || 0;
      var targetKcal = Number(ex.targetKcal) || 0;
      var burned = hc.caloriesBurned != null ? Number(hc.caloriesBurned) : null;
      if (burned != null && eatenKcal > 0) {
        var diff = Math.round(burned - eatenKcal);
        title = diff >= 0 ? ("Bilancio energetico: margine ~" + diff + " kcal") : ("Surplus di ~" + Math.abs(diff) + " kcal");
        body = "Hai spuntato " + eatenKcal + " kcal (" + eatenProt + "g proteine) a fronte di " + burned + " kcal bruciate oggi su Google Fit / Health Connect.";
      } else if (eatenKcal > 0) {
        title = "Aderenza di oggi: " + eatenKcal + " kcal · " + eatenProt + "g prot";
        body = targetKcal > 0 ? ("Sei al " + Math.min(100, Math.round((eatenKcal / targetKcal) * 100)) + "% del piano giornaliero (" + targetKcal + " kcal).") : "Continua a spuntare i pasti: vengono sincronizzati anche con Google Fit.";
      } else {
        title = "Pronto a tracciare i pasti di oggi";
        body = burned != null ? ("Google Fit / Health Connect segna già " + burned + " kcal bruciate oggi.") : "Spunta i pasti man mano che li completi per vedere il bilancio energetico live.";
      }
      sub = (hc.steps != null ? ("Passi oggi: " + String(hc.steps).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " · ") : "") + "Ogni pasto spuntato si sincronizza con Health Connect / Google Fit.";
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
      var sleepM = hc.sleep && hc.sleep.last && hc.sleep.last.minutes;
      sub = sleepM ? ("Recupero: stanotte " + Math.floor(sleepM / 60) + "h " + (sleepM % 60) + "m di sonno" + (hc.hrv ? (" · HRV " + Math.round(hc.hrv) + " ms") : "") + " — i PR arrivano dopo notti sopra media.") : "I picchi di forza si costruiscono incrociando progressione dei carichi e recupero.";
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
    buildTriangulatedInsights: buildTriangulatedInsights,
    renderHealthCoachHeroHtml: renderHealthCoachHeroHtml,
    renderRecoveryIndicatorsHtml: renderRecoveryIndicatorsHtml,
    renderContextualInsightHtml: renderContextualInsightHtml
  };
}));
