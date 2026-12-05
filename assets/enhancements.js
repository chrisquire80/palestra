/* Palestra v3.17.0 — Modular Functional & UI/UX Enhancements (UMD: Browser + Node tests) */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PalestraEnhancements = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toNum(v) {
    if (v == null || v === "") return null;
    var n = Number(String(v).replace(",", ".").trim());
    return isFinite(n) ? n : null;
  }

  function fmtNum(n) {
    if (n == null || !isFinite(n)) return "";
    var r = Math.round(n * 10) / 10;
    return String(r).replace(".", ",");
  }

  // ---------- 1. Superset / Circuiti ----------
  var SUPERSET_GROUPS = ["", "A", "B", "C"];

  function cycleSupersetGroup(current) {
    var idx = SUPERSET_GROUPS.indexOf(current || "");
    return SUPERSET_GROUPS[(idx + 1) % SUPERSET_GROUPS.length];
  }

  function supersetMeta(list) {
    var counts = {};
    var seen = {};
    var i;
    for (i = 0; i < (list || []).length; i++) {
      var ex = list[i];
      if (!ex || ex.skipped || !ex.superset) continue;
      counts[ex.superset] = (counts[ex.superset] || 0) + 1;
    }
    var meta = [];
    for (i = 0; i < (list || []).length; i++) {
      var item = list[i];
      var grp = (item && !item.skipped && item.superset) ? item.superset : "";
      if (grp) {
        seen[grp] = (seen[grp] || 0) + 1;
        meta.push({ group: grp, label: grp + seen[grp], size: counts[grp] || 1, pos: seen[grp] });
      } else {
        meta.push({ group: "", label: "", size: 0, pos: 0 });
      }
    }
    return meta;
  }

  /**
   * Quando completi una serie di un esercizio in superset:
   * - se c'e' un esercizio successivo nello stesso gruppo con quella serie ancora da fare,
   *   ritorna { nextExIdx, isRoundEnd: false } (salta al prossimo esercizio senza avviare il recupero).
   * - se sei all'ultimo esercizio del giro (o non in superset), ritorna { nextExIdx: -1, isRoundEnd: true }.
   */
  function nextSupersetTarget(list, exIdx, setIdx) {
    if (!list || !list[exIdx] || !list[exIdx].superset) {
      return { nextExIdx: -1, isRoundEnd: true };
    }
    var grp = list[exIdx].superset;
    var members = [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && !list[i].skipped && list[i].superset === grp) members.push(i);
    }
    if (members.length < 2) return { nextExIdx: -1, isRoundEnd: true };
    var pos = members.indexOf(exIdx);
    for (var step = 1; step < members.length; step++) {
      var candIdx = members[(pos + step) % members.length];
      var cand = list[candIdx];
      var candSet = cand && cand.sets && cand.sets[setIdx];
      if (candSet && !candSet.done && !candSet.saved && !candSet.queued) {
        return { nextExIdx: candIdx, isRoundEnd: false, group: grp };
      }
    }
    return { nextExIdx: -1, isRoundEnd: true, group: grp };
  }

  // ---------- 2. Readiness (Semaforo Prontezza) & Modalita' Scarico (Deload) ----------
  function daysBetweenIso(a, b) {
    if (!a || !b) return null;
    var ta = Date.parse(a + "T12:00:00Z");
    var tb = Date.parse(b + "T12:00:00Z");
    if (!isFinite(ta) || !isFinite(tb)) return null;
    return Math.round((tb - ta) / 86400000);
  }

  function computeReadiness(healthCache, historyList, todayIso) {
    var score = 0;
    var reasons = [];
    var hasSignals = false;

    // 1. Sleep from Health Connect
    var sleep = healthCache && healthCache.sleep;
    if (sleep && typeof sleep.minutes === "number" && sleep.minutes > 0) {
      hasSignals = true;
      var h = Math.floor(sleep.minutes / 60);
      var m = sleep.minutes % 60;
      var dur = h + "h " + (m < 10 ? "0" : "") + m + "m";
      if (sleep.minutes >= 435) {
        score += 2;
        reasons.push("Sonno ottimo (" + dur + ")");
      } else if (sleep.minutes >= 360) {
        score += 0;
        reasons.push("Sonno nella norma (" + dur + ")");
      } else {
        score -= 2;
        reasons.push("Sonno corto (" + dur + ")");
      }
    }

    // 2. Sleep advice tone if computed by native SleepAdvice
    if (sleep && sleep.tone) {
      hasSignals = true;
      if (sleep.tone === "low" || sleep.tone === "caution") score -= 1;
      else if (sleep.tone === "high" || sleep.tone === "good") score += 1;
    }

    // 3. HRV / Resting HR if available
    if (healthCache && typeof healthCache.hrv === "number" && healthCache.hrv > 0) {
      hasSignals = true;
      reasons.push("HRV " + Math.round(healthCache.hrv) + " ms");
    }
    if (healthCache && typeof healthCache.restingHr === "number" && healthCache.restingHr > 0) {
      hasSignals = true;
      reasons.push("FC riposo " + Math.round(healthCache.restingHr) + " bpm");
    }

    // 4. Training load / consecutive days from history
    var sessions = Array.isArray(historyList) ? historyList : [];
    var last7 = 0;
    var lastDate = "";
    var i;
    for (i = 0; i < sessions.length; i++) {
      var d = sessions[i] && sessions[i].date;
      if (!d) continue;
      if (!lastDate || d > lastDate) lastDate = d;
      var diff = daysBetweenIso(d, todayIso);
      if (diff != null && diff >= 0 && diff < 7) last7++;
    }
    if (lastDate) {
      hasSignals = true;
      var restDays = daysBetweenIso(lastDate, todayIso);
      if (restDays === 0) {
        score -= 1;
        reasons.push("già allenato oggi");
      } else if (restDays === 1 && last7 >= 4) {
        score -= 1;
        reasons.push(last7 + " sessioni negli ultimi 7 gg");
      } else if (restDays != null && restDays >= 2) {
        score += 1;
        reasons.push(restDays + " gg di recupero");
      }
    }

    var level = "normal";
    var label = "Prontezza: Normale";
    if (!hasSignals) {
      level = "normal";
      label = "Prontezza: Normale";
      reasons.push("Collega Health Connect o registra una sessione per il semaforo automatico.");
    } else if (score >= 2) {
      level = "go";
      label = "Prontezza: Spinta";
    } else if (score <= -2) {
      level = "deload";
      label = "Prontezza: Scarico consigliato";
    }

    return {
      level: level,
      label: label,
      score: score,
      reason: reasons.join(" · ")
    };
  }

  function roundHalfKg(kg) {
    if (kg <= 0) return 0;
    return Math.max(0.5, Math.round(kg * 2) / 2);
  }

  function applyDeloadToDraft(list) {
    if (!Array.isArray(list)) return false;
    var changed = false;
    for (var i = 0; i < list.length; i++) {
      var ex = list[i];
      if (!ex || ex.skipped || ex.kind === "cardio" || !Array.isArray(ex.sets)) continue;
      if (ex._deloadOrig) continue; // already deloaded
      var origSets = ex.sets.map(function (s) {
        return { clientId: s.clientId, reps: s.reps, kg: s.kg, rir: s.rir, note: s.note, done: !!s.done, saved: !!s.saved, savedId: s.savedId || "", queued: !!s.queued };
      });
      ex._deloadOrig = origSets;
      // Reduce kg by 15% on undone/unsaved sets
      for (var j = 0; j < ex.sets.length; j++) {
        var s = ex.sets[j];
        if (s.done || s.saved || s.queued) continue;
        var k = toNum(s.kg);
        if (k != null && k > 0) {
          s.kg = fmtNum(roundHalfKg(k * 0.85));
          changed = true;
        }
      }
      // Drop 1 trailing undone set if exercise has >= 3 sets
      if (ex.sets.length >= 3) {
        var last = ex.sets[ex.sets.length - 1];
        if (last && !last.done && !last.saved && !last.queued) {
          ex.sets.pop();
          changed = true;
        }
      }
    }
    return changed;
  }

  function revertDeloadFromDraft(list) {
    if (!Array.isArray(list)) return false;
    var changed = false;
    for (var i = 0; i < list.length; i++) {
      var ex = list[i];
      if (!ex || !ex._deloadOrig) continue;
      var hasLocked = (ex.sets || []).some(function (s) { return s.saved || s.queued; });
      if (!hasLocked) {
        ex.sets = ex._deloadOrig;
        changed = true;
      }
      delete ex._deloadOrig;
    }
    return changed;
  }

  function isDraftInDeload(list) {
    return Array.isArray(list) && list.some(function (ex) { return ex && !!ex._deloadOrig; });
  }

  // ---------- 3. Bilancio Volume Settimanale per Gruppo Muscolare ----------
  var MUSCLE_GROUPS = [
    { key: "Petto", min: 10, max: 20, re: /pett|chest|panca|bench|croci|fly|dip|push[\s-]?up|piegament/i },
    { key: "Dorso", min: 10, max: 20, re: /dors|schien|back|lat|remat|row|trazion|pull[\s-]?up|pulley|stacco|deadlift|face[\s-]?pull|pullover/i },
    { key: "Gambe", min: 10, max: 20, re: /gamb|quad|femor|glute|polpacc|leg|squat|affond|lunge|pressa|hip[\s-]?thrust|calf|rdl|bulgar/i },
    { key: "Spalle", min: 10, max: 20, re: /spall|delt|shoulder|military|lento|alzate|lateral|arnold|ohp|press\s+in\s+alto/i },
    { key: "Braccia", min: 8, max: 18, re: /bracc|bicip|tricip|curl|french|push[\s-]?down|hammer|scott|estension|arm/i },
    { key: "Core", min: 6, max: 14, re: /core|addom|abs|plank|crunch|hollow|pallof|obliqu|leg[\s-]?raise/i }
  ];

  function classifyMuscleGroup(muscle, exerciseName) {
    var hay = (String(muscle || "") + " " + String(exerciseName || "")).trim();
    for (var i = 0; i < MUSCLE_GROUPS.length; i++) {
      if (MUSCLE_GROUPS[i].re.test(hay)) return MUSCLE_GROUPS[i].key;
    }
    return null;
  }

  function computeWeeklyMuscleVolume(historyList, todayIso, muscleLookupFn) {
    var counts = {};
    var i;
    for (i = 0; i < MUSCLE_GROUPS.length; i++) counts[MUSCLE_GROUPS[i].key] = 0;

    var sessions = Array.isArray(historyList) ? historyList : [];
    for (i = 0; i < sessions.length; i++) {
      var sess = sessions[i];
      if (!sess || !sess.date) continue;
      var diff = daysBetweenIso(sess.date, todayIso);
      if (diff == null || diff < 0 || diff >= 7) continue;
      var exList = sess.exercises || sess.items || [];
      for (var j = 0; j < exList.length; j++) {
        var ex = exList[j];
        if (!ex || ex.kind === "cardio") continue;
        var looked = (typeof muscleLookupFn === "function" && ex.name) ? muscleLookupFn(ex.name) : "";
        if (String(looked || "").toLowerCase() === "cardio") continue;
        var grp = classifyMuscleGroup(looked || ex.muscle, ex.name);
        if (!grp) continue;
        var setsCount = Array.isArray(ex.sets) ? ex.sets.length : (Number(ex.sets) || 0);
        counts[grp] += setsCount;
      }
    }

    return MUSCLE_GROUPS.map(function (g) {
      var sets = counts[g.key] || 0;
      var status = sets < g.min ? "low" : (sets <= g.max ? "ok" : "high");
      return { key: g.key, sets: sets, min: g.min, max: g.max, status: status };
    });
  }

  // ---------- 3b. Generatore serie di riscaldamento (Warm-up Ramp) ----------
  function hasWarmupSets(ex) {
    return !!(ex && Array.isArray(ex.sets) && ex.sets.some(function (s) {
      return s && /riscaldamento|warm/i.test(String(s.note || ""));
    }));
  }

  function roundWarmupKg(kg, heavy) {
    if (kg <= 0) return 0;
    if (heavy) return Math.max(2.5, Math.round(kg / 2.5) * 2.5);
    return Math.max(0.5, Math.round(kg * 2) / 2);
  }

  function generateWarmupSets(ex, newIdFn) {
    if (!ex || ex.kind === "cardio" || !Array.isArray(ex.sets) || !ex.sets.length) return [];
    if (hasWarmupSets(ex)) return [];
    var firstKg = null;
    for (var i = 0; i < ex.sets.length; i++) {
      var k = toNum(ex.sets[i] && ex.sets[i].kg);
      if (k != null && k > 0) { firstKg = k; break; }
    }
    if (firstKg == null || firstKg <= 0) return [];
    var heavy = firstKg >= 20;
    var plan = heavy
      ? [{ pct: 0.50, reps: "8" }, { pct: 0.70, reps: "5" }, { pct: 0.85, reps: "2" }]
      : [{ pct: 0.55, reps: "8" }, { pct: 0.75, reps: "4" }];
    var makeId = typeof newIdFn === "function" ? newIdFn : function () { return "wu-" + Math.random().toString(36).slice(2, 9); };
    return plan.map(function (step) {
      return {
        clientId: makeId(),
        reps: step.reps,
        kg: fmtNum(roundWarmupKg(firstKg * step.pct, heavy)),
        rir: "",
        note: "Riscaldamento",
        done: false,
        saved: false,
        savedId: "",
        queued: false
      };
    });
  }

  // ---------- 4. Live Set Comparison & PR Indicator ----------
  function liveSetComparison(ex, set, setIndex) {
    if (!ex || ex.kind === "cardio" || !set) return null;
    var kg = toNum(set.kg);
    var reps = toNum(set.reps);
    if (kg == null || reps == null || kg <= 0 || reps <= 0) return null;
    var lastSet = (ex.lastSets || [])[setIndex];
    if (!lastSet) return null;
    var lastKg = toNum(lastSet.kg);
    var lastReps = toNum(lastSet.reps);
    if (lastKg == null || lastReps == null) return null;

    var e1rm = kg * (1 + reps / 30);
    var lastE1rm = lastKg * (1 + lastReps / 30);
    // Check if beats best e1rm across all lastSets
    var bestPrev = lastE1rm;
    for (var i = 0; i < (ex.lastSets || []).length; i++) {
      var ls = ex.lastSets[i];
      var lk = toNum(ls && ls.kg);
      var lr = toNum(ls && ls.reps);
      if (lk != null && lr != null) {
        var est = lk * (1 + lr / 30);
        if (est > bestPrev) bestPrev = est;
      }
    }

    if (e1rm > bestPrev + 0.5 && (kg > lastKg || reps > lastReps)) {
      return { cls: "is-pr", text: "🏆 PR" };
    }
    var dKg = Math.round((kg - lastKg) * 10) / 10;
    var dRep = Math.round(reps - lastReps);
    if (dKg > 0) return { cls: "is-up", text: "↑ +" + fmtNum(dKg) + " kg" };
    if (dKg === 0 && dRep > 0) return { cls: "is-up", text: "↑ +" + dRep + " rip" };
    if (dKg === 0 && dRep === 0) return { cls: "is-eq", text: "=" };
    if (dKg < 0) return { cls: "is-down", text: "↓ " + fmtNum(dKg) + " kg" };
    return { cls: "is-down", text: "↓ " + dRep + " rip" };
  }

  // ---------- 5. HTML Renderers ----------
  function renderUpdateBannerHtml(info, progress) {
    if (!info || !info.update || !info.url) return "";
    var p = progress || null;
    var busy = !!(p && (p.stage === "downloading" || p.stage === "installing"));
    var sub = "Versione installata: " + (info.current || "");
    var btnText = "Aggiorna";
    if (p && p.stage === "downloading") {
      btnText = p.pct > 0 ? ("Scarico " + p.pct + "%") : "Scarico…";
      sub = "Download dell’APK in corso…";
    } else if (p && p.stage === "installing") {
      btnText = "Installo…";
      sub = "Apro l’installer di Android…";
    } else if (p && (p.stage === "permission" || p.stage === "error") && p.message) {
      sub = p.message;
      btnText = "Riprova";
    }
    return '<div class="apk-update-banner" role="status">' +
      '<div class="apk-upd-text"><b>Aggiornamento Android ' + escHtml(info.latest) + ' disponibile</b>' +
      '<span class="muted">' + escHtml(sub) + '</span></div>' +
      '<div class="apk-upd-actions">' +
      '<button class="apk-upd-btn" type="button" data-action="apk-download"' + (busy ? ' disabled' : '') + '>' + escHtml(btnText) + '</button>' +
      (busy ? '' : '<button class="ghost" type="button" data-action="apk-dismiss" aria-label="Chiudi">×</button>') +
      '</div></div>';
  }

  function renderReadinessCardHtml(readiness, deloadActive, recoveryNoteHtml) {
    if (!readiness) return "";
    var cls = "readiness-card is-" + (readiness.level || "normal");
    var btnLabel = deloadActive
      ? "Modalità Scarico attiva (−15% kg / −1 serie) · Ripristina"
      : "Attiva Modalità Scarico (−15% kg / −1 serie)";
    var noteBlock = recoveryNoteHtml
      ? '<div class="readiness-sleep-note">' + recoveryNoteHtml + '</div>'
      : "";
    return '<article class="card ' + cls + '">' +
      '<div class="readiness-head"><span class="readiness-pill"><span class="readiness-dot"></span>' +
      escHtml(readiness.label) + '</span></div>' +
      '<p class="readiness-reason">' + escHtml(readiness.reason) + '</p>' +
      noteBlock +
      '<button class="deload-toggle' + (deloadActive ? " is-active" : "") + '" type="button" data-action="toggle-deload">' +
      escHtml(btnLabel) + '</button></article>';
  }

  function renderMuscleVolumeHtml(groups) {
    if (!Array.isArray(groups) || !groups.length) return "";
    var rows = groups.map(function (g) {
      var cap = Math.max(g.max + 4, g.sets, 24);
      var pct = Math.min(100, Math.round((g.sets / cap) * 100));
      var minPct = Math.round((g.min / cap) * 100);
      var bandWidth = Math.round(((g.max - g.min) / cap) * 100);
      var tag = g.status === "ok" ? "in target" : (g.status === "low" ? "sotto target" : "alto");
      return '<div class="vol-row">' +
        '<div class="vol-row-head"><b>' + escHtml(g.key) + '</b><span>' + g.sets + ' serie (target ' + g.min + '–' + g.max + ' · ' + tag + ')</span></div>' +
        '<div class="vol-track"><div class="vol-target-band" style="left:' + minPct + '%;width:' + bandWidth + '%"></div>' +
        '<div class="vol-fill is-' + g.status + '" style="width:' + pct + '%"></div></div></div>';
    }).join("");
    return '<article class="card chart-card vol-balance-card" data-chart="muscle-balance">' +
      '<h3>Bilancio volume settimanale (7 gg)</h3>' +
      '<p class="muted" style="margin:0;font-size:0.84rem">Serie allenanti per gruppo muscolare rispetto alla fascia ottimale.</p>' +
      '<div class="vol-balance-list">' + rows + '</div></article>';
  }

  function renderSessionSummaryGridHtml(summary, prs, durationMin, syncFlags) {
    var durText = durationMin && durationMin > 0 ? (durationMin + " min") : "—";
    var prCount = Array.isArray(prs) ? prs.length : 0;
    var deltaText = summary && summary.delta > 0 ? ("+" + Math.round(summary.delta) + "%") : (summary && summary.delta < 0 ? (Math.round(summary.delta) + "%") : "=");
    var flags = syncFlags || {};
    var chips = '<div class="sync-chips">' +
      '<span class="sync-chip' + (flags.queued ? ' is-pending' : '') + '">' + (flags.queued ? 'Foglio in coda' : 'Foglio Log ✓') + '</span>' +
      (flags.calendar ? '<span class="sync-chip">Calendar ✓</span>' : '') +
      (flags.health ? '<span class="sync-chip">Health Connect ✓</span>' : '') +
      '</div>';
    return '<div class="session-summary-grid">' +
      '<div class="session-kpi"><span>Durata</span><b>' + escHtml(durText) + '</b></div>' +
      '<div class="session-kpi"><span>Tonnellaggio</span><b>' + escHtml(String(Math.round((summary && summary.tonnage) || 0))) + ' kg (' + escHtml(deltaText) + ')</b></div>' +
      '<div class="session-kpi"><span>Serie completate</span><b>' + escHtml(String((summary && summary.sets) || 0)) + '</b></div>' +
      '<div class="session-kpi"><span>Nuovi PR</span><b>' + (prCount > 0 ? ('🏆 ' + prCount) : '0') + '</b></div>' +
      '</div>' + chips;
  }

  return {
    cycleSupersetGroup: cycleSupersetGroup,
    supersetMeta: supersetMeta,
    nextSupersetTarget: nextSupersetTarget,
    computeReadiness: computeReadiness,
    applyDeloadToDraft: applyDeloadToDraft,
    revertDeloadFromDraft: revertDeloadFromDraft,
    isDraftInDeload: isDraftInDeload,
    classifyMuscleGroup: classifyMuscleGroup,
    computeWeeklyMuscleVolume: computeWeeklyMuscleVolume,
    hasWarmupSets: hasWarmupSets,
    generateWarmupSets: generateWarmupSets,
    liveSetComparison: liveSetComparison,
    renderUpdateBannerHtml: renderUpdateBannerHtml,
    renderReadinessCardHtml: renderReadinessCardHtml,
    renderMuscleVolumeHtml: renderMuscleVolumeHtml,
    renderSessionSummaryGridHtml: renderSessionSummaryGridHtml
  };
}));
