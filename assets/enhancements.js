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

  // ---------- 3c. Mappa Corporea Anatomica (Heat-map muscolare SVG) ----------
  function computeMuscleRecoveryMap(historyList, todayIso, muscleLookupFn) {
    var map = {};
    var i;
    for (i = 0; i < MUSCLE_GROUPS.length; i++) {
      var k = MUSCLE_GROUPS[i].key;
      map[k] = { key: k, sets7d: 0, daysSince: null, state: "fresh", stateLabel: "Fresco", lastLabel: "oltre 7 gg" };
    }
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
        if (!grp || !map[grp]) continue;
        var cnt = Array.isArray(ex.sets) ? ex.sets.length : (Number(ex.sets) || 0);
        if (cnt <= 0) continue;
        map[grp].sets7d += cnt;
        if (map[grp].daysSince == null || diff < map[grp].daysSince) {
          map[grp].daysSince = diff;
        }
      }
    }
    for (i = 0; i < MUSCLE_GROUPS.length; i++) {
      var entry = map[MUSCLE_GROUPS[i].key];
      if (entry.daysSince == null) {
        entry.state = "fresh";
        entry.stateLabel = "Fresco";
        entry.lastLabel = "oltre 7 gg";
      } else {
        entry.lastLabel = entry.daysSince === 0 ? "oggi" : (entry.daysSince === 1 ? "ieri" : (entry.daysSince + " gg fa"));
        if (entry.daysSince === 0 || (entry.daysSince === 1 && entry.sets7d >= 8)) {
          entry.state = "fatigued";
          entry.stateLabel = "Affaticato";
        } else if (entry.daysSince <= 2) {
          entry.state = "recovering";
          entry.stateLabel = "In recupero";
        } else {
          entry.state = "fresh";
          entry.stateLabel = "Fresco";
        }
      }
    }
    return map;
  }

  function renderBodyHeatmapHtml(recoveryMap, selectedKey) {
    if (!recoveryMap) return "";
    function stateOf(key) {
      var info = recoveryMap[key] || { state: "fresh" };
      return info.state || "fresh";
    }
    function clsOf(key) {
      return "hm-muscle is-" + stateOf(key) + (selectedKey === key ? " is-selected" : "");
    }
    function attrOf(key) {
      return 'class="' + clsOf(key) + '" data-action="heatmap-pick" data-muscle="' + escHtml(key) + '" role="button" tabindex="0" aria-label="' + escHtml(key) + '"';
    }

    var defs =
      '<defs>' +
        '<linearGradient id="hmGradFresh" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="#6ee7b7"/><stop offset="45%" stop-color="#34d399"/><stop offset="100%" stop-color="#15803d"/>' +
        '</linearGradient>' +
        '<linearGradient id="hmGradRec" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="#fde047"/><stop offset="50%" stop-color="#eab308"/><stop offset="100%" stop-color="#a16207"/>' +
        '</linearGradient>' +
        '<linearGradient id="hmGradFat" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="#fca5a5"/><stop offset="45%" stop-color="#ef4444"/><stop offset="100%" stop-color="#991b1b"/>' +
        '</linearGradient>' +
        '<filter id="hmGlowFresh" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="#4ade80" flood-opacity="0.45"/>' +
        '</filter>' +
        '<filter id="hmGlowRec" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="#facc15" flood-opacity="0.45"/>' +
        '</filter>' +
        '<filter id="hmGlowFat" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="3.0" flood-color="#f87171" flood-opacity="0.55"/>' +
        '</filter>' +
      '</defs>';

    // Anatomical human silhouette (front & back share clean athletic proportions)
    var bodyOutline =
      '<path class="hm-body-sil" d="M90 12 C79 12 73 20 73 30 C73 38 77 45 81 48 L81 55 C70 59 54 63 44 71 C36 78 32 91 29 109 L23 145 L18 176 C17 183 22 187 27 185 L34 162 L40 132 L46 108 L49 124 L51 158 C48 176 46 196 47 216 L51 258 L49 294 L46 318 C46 325 53 328 60 326 L64 316 L67 284 L74 244 L83 196 L90 184 L97 196 L106 244 L113 284 L116 316 L120 326 C127 328 134 325 134 318 L131 294 L129 258 L133 216 C134 196 132 176 129 158 L131 124 L134 108 L140 132 L146 162 L153 185 C158 187 163 183 162 176 L157 145 L151 109 C148 91 144 78 136 71 C126 63 110 59 99 55 L99 48 C103 45 107 38 107 30 C107 20 101 12 90 12 Z"/>';

    var frontSvg =
      '<svg class="hm-svg hm-anat" viewBox="0 0 180 340" aria-label="Mappa muscolare anteriore">' +
      defs + bodyOutline +
      // Collo / Trapezi superiori (Spalle)
      '<path ' + attrOf("Spalle") + ' d="M81 55 Q72 62 59 68 L74 71 L84 61 Z"/>' +
      '<path ' + attrOf("Spalle") + ' d="M99 55 Q108 62 121 68 L106 71 L96 61 Z"/>' +
      // Deltoidi anteriori/laterali (Spalle)
      '<path ' + attrOf("Spalle") + ' d="M58 68 C45 71 37 82 37 97 C44 97 51 92 55 83 Z"/>' +
      '<path ' + attrOf("Spalle") + ' d="M122 68 C135 71 143 82 143 97 C136 97 129 92 125 83 Z"/>' +
      // Pettorali (Petto)
      '<path ' + attrOf("Petto") + ' d="M56 71 C67 67 80 68 88 73 L88 100 C77 104 61 101 55 91 Z"/>' +
      '<path ' + attrOf("Petto") + ' d="M124 71 C113 67 100 68 92 73 L92 100 C103 104 119 101 125 91 Z"/>' +
      // Bicipiti + Avambracci (Braccia)
      '<path ' + attrOf("Braccia") + ' d="M37 99 C33 112 32 125 36 135 C42 133 47 122 49 106 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M143 99 C147 112 148 125 144 135 C138 133 133 122 131 106 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M34 139 C29 151 25 163 25 174 C30 172 35 160 39 144 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M146 139 C151 151 155 163 155 174 C150 172 145 160 141 144 Z"/>' +
      // Addominali 6-pack + Obliqui (Core)
      '<rect ' + attrOf("Core") + ' x="75" y="105" width="13" height="14" rx="4"/>' +
      '<rect ' + attrOf("Core") + ' x="92" y="105" width="13" height="14" rx="4"/>' +
      '<rect ' + attrOf("Core") + ' x="75" y="122" width="13" height="15" rx="4"/>' +
      '<rect ' + attrOf("Core") + ' x="92" y="122" width="13" height="15" rx="4"/>' +
      '<rect ' + attrOf("Core") + ' x="76" y="140" width="12" height="15" rx="4"/>' +
      '<rect ' + attrOf("Core") + ' x="92" y="140" width="12" height="15" rx="4"/>' +
      '<path ' + attrOf("Core") + ' d="M77 158 L88 158 L88 176 L80 171 Z"/>' +
      '<path ' + attrOf("Core") + ' d="M92 158 L103 158 L100 171 L92 176 Z"/>' +
      '<path ' + attrOf("Core") + ' d="M57 104 C62 106 68 108 72 110 L71 154 C64 150 58 138 56 122 Z"/>' +
      '<path ' + attrOf("Core") + ' d="M123 104 C118 106 112 108 108 110 L109 154 C116 150 122 138 124 122 Z"/>' +
      // Quadricipiti (Retto femorale, Vasto laterale, Vasto mediale) + Tibiali (Gambe)
      '<path ' + attrOf("Gambe") + ' d="M54 172 C49 193 50 218 56 239 C62 232 64 206 64 182 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M126 172 C131 193 130 218 124 239 C118 232 116 206 116 182 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M66 178 C64 202 64 226 67 244 C73 240 77 218 78 190 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M114 178 C116 202 116 226 113 244 C107 240 103 218 102 190 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M79 186 C78 206 76 224 73 238 C79 233 84 214 86 192 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M101 186 C102 206 104 224 107 238 C101 233 96 214 94 192 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M54 260 C51 278 52 298 56 312 C62 304 64 284 63 262 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M126 260 C129 278 128 298 124 312 C118 304 116 284 117 262 Z"/>' +
      '</svg>';

    var backSvg =
      '<svg class="hm-svg hm-anat" viewBox="0 0 180 340" aria-label="Mappa muscolare posteriore">' +
      defs + bodyOutline +
      // Trapezio completo (Dorso)
      '<path ' + attrOf("Dorso") + ' d="M84 52 L96 52 L117 70 L90 124 L63 70 Z"/>' +
      // Deltoidi posteriori (Spalle)
      '<path ' + attrOf("Spalle") + ' d="M60 69 C45 72 37 83 37 98 C45 97 53 91 58 82 Z"/>' +
      '<path ' + attrOf("Spalle") + ' d="M120 69 C135 72 143 83 143 98 C135 97 127 91 122 82 Z"/>' +
      // Dorsali / Gran dorsale + Infraspinato + Lombari (Dorso)
      '<path ' + attrOf("Dorso") + ' d="M60 85 L84 118 L76 150 C63 142 56 122 54 102 Z"/>' +
      '<path ' + attrOf("Dorso") + ' d="M120 85 L96 118 L104 150 C117 142 124 122 126 102 Z"/>' +
      '<path ' + attrOf("Dorso") + ' d="M81 126 L89 126 L88 158 L77 156 Z"/>' +
      '<path ' + attrOf("Dorso") + ' d="M99 126 L91 126 L92 158 L103 156 Z"/>' +
      // Tricipiti + Avambracci posteriori (Braccia)
      '<path ' + attrOf("Braccia") + ' d="M37 100 C32 114 33 128 38 137 C45 134 49 121 50 105 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M143 100 C148 114 147 128 142 137 C135 134 131 121 130 105 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M35 140 C29 152 25 164 25 174 C31 171 36 159 40 144 Z"/>' +
      '<path ' + attrOf("Braccia") + ' d="M145 140 C151 152 155 164 155 174 C149 171 144 159 140 144 Z"/>' +
      // Glutei + Femorali + Polpacci (Gambe)
      '<path ' + attrOf("Gambe") + ' d="M56 160 C68 156 82 158 88 166 L88 192 C76 196 58 191 54 176 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M124 160 C112 156 98 158 92 166 L92 192 C104 196 122 191 126 176 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M55 196 C52 216 54 236 60 250 C66 246 70 226 70 198 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M125 196 C128 216 126 236 120 250 C114 246 110 226 110 198 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M72 198 C71 220 71 238 74 249 C80 242 84 220 85 197 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M108 198 C109 220 109 238 106 249 C100 242 96 220 95 197 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M54 260 C50 278 52 298 58 311 C65 303 68 282 66 260 Z"/>' +
      '<path ' + attrOf("Gambe") + ' d="M126 260 C130 278 128 298 122 311 C115 303 112 282 114 260 Z"/>' +
      '</svg>';

    var detail = '<div class="hm-detail hm-hint-box">👆 Tocca un gruppo muscolare per vedere fatica e recupero.</div>';
    if (selectedKey && recoveryMap[selectedKey]) {
      var d = recoveryMap[selectedKey];
      detail = '<div class="hm-detail is-' + d.state + '"><b>' + escHtml(d.key) + '</b> · ' +
        d.sets7d + ' serie (7 gg) · ultimo stimolo: ' + escHtml(d.lastLabel) + ' · <b>' + escHtml(d.stateLabel) + '</b></div>';
    }

    return '<article class="card chart-card hm-card" data-chart="body-heatmap">' +
      '<h3>Mappa recupero muscolare</h3>' +
      '<div class="hm-grid">' +
      '<div class="hm-col"><span>FRONTE</span>' + frontSvg + '</div>' +
      '<div class="hm-col"><span>RETRO</span>' + backSvg + '</div>' +
      '</div>' +
      '<div class="hm-legend">' +
      '<span><i class="hm-dot is-fresh"></i>Fresco</span>' +
      '<span><i class="hm-dot is-recovering"></i>In recupero</span>' +
      '<span><i class="hm-dot is-fatigued"></i>Affaticato</span>' +
      '</div>' + detail + '</article>';
  }

  // ---------- 3d. Italian Voice Set Parser (Input Vocale) ----------
  var IT_NUM_WORDS = {
    "zero": 0, "uno": 1, "una": 1, "due": 2, "tre": 3, "quattro": 4, "cinque": 5,
    "sei": 6, "sette": 7, "otto": 8, "nove": 9, "dieci": 10, "undici": 11, "dodici": 12,
    "tredici": 13, "quattordici": 14, "quindici": 15, "sedici": 16, "diciassette": 17,
    "diciotto": 18, "diciannove": 19, "venti": 20, "venticinque": 25, "trenta": 30,
    "quaranta": 40, "cinquanta": 50, "sessanta": 60, "settanta": 70, "ottanta": 80,
    "novanta": 90, "cento": 100
  };

  function normalizeVoiceNumbers(str) {
    var s = String(str || "").toLowerCase().trim();
    s = s.replace(/\b([a-zàèéìòù]+)\b/g, function (m) {
      return Object.prototype.hasOwnProperty.call(IT_NUM_WORDS, m) ? String(IT_NUM_WORDS[m]) : m;
    });
    // "62 e mezzo" / "62 e mezza" -> "62.5"
    s = s.replace(/(\d+)\s+e\s+mezz[oa]\b/g, "$1.5");
    s = s.replace(/(\d+),(\d+)/g, "$1.$2");
    return s;
  }

  function parseVoiceSet(rawText) {
    var orig = String(rawText || "").trim();
    if (!orig) return null;
    var s = normalizeVoiceNumbers(orig);
    var res = { kg: null, reps: null, rir: null, note: "", done: false, raw: orig };

    if (/^(fatto|fatta|serie\s+fatta|completa|completata|ok\s+fatto)$/i.test(s)) {
      res.done = true;
      return res;
    }

    // Extract RIR / buffer
    var rirM = s.match(/\b(?:rir|buffer)\s*(\d+(?:\.\d+)?)\b/i);
    if (rirM) {
      res.rir = fmtNum(Number(rirM[1]));
      s = s.replace(rirM[0], " ");
    }

    // Pattern A: "<reps> rip/ripetizioni (con/a) <kg> kg/chili"
    var patA = s.match(/(\d+)\s*(?:rip(?:etizioni)?|colpi)\s*(?:con|a|di)?\s*(\d+(?:\.\d+)?)\s*(?:kg|chili|chilo)?/i);
    // Pattern B: "<kg> (kg/chili)? (per|x|×) <reps> (rip/ripetizioni)?"
    var patB = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|chili|chilo)?\s*(?:per|x|×)\s*(\d+)\s*(?:rip(?:etizioni)?|colpi)?/i);
    // Pattern C: "<kg> (kg|chili) <reps>"
    var patC = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|chili|chilo)\s+(\d+)\b/i);
    // Pattern D: just "<kg> kg"
    var patD = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|chili|chilo)\b/i);
    // Pattern E: just "<reps> rip"
    var patE = s.match(/(\d+)\s*(?:rip(?:etizioni)?|colpi)\b/i);

    if (patA) {
      res.reps = String(Math.round(Number(patA[1])));
      res.kg = fmtNum(Number(patA[2]));
      s = s.replace(patA[0], " ");
    } else if (patB) {
      res.kg = fmtNum(Number(patB[1]));
      res.reps = String(Math.round(Number(patB[2])));
      s = s.replace(patB[0], " ");
    } else if (patC) {
      res.kg = fmtNum(Number(patC[1]));
      res.reps = String(Math.round(Number(patC[2])));
      s = s.replace(patC[0], " ");
    } else {
      if (patD) { res.kg = fmtNum(Number(patD[1])); s = s.replace(patD[0], " "); }
      if (patE) { res.reps = String(Math.round(Number(patE[1]))); s = s.replace(patE[0], " "); }
    }

    if (/\b(?:fatto|fatta)\b/i.test(s)) {
      res.done = true;
      s = s.replace(/\b(?:fatto|fatta)\b/gi, " ");
    }

    var note = s.replace(/[,.;:]+/g, " ").replace(/\s+/g, " ").trim();
    if (note.length >= 3) res.note = note.slice(0, 120);
    if (res.kg == null && res.reps == null && res.rir == null && !res.done && !res.note) return null;
    return res;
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

  // ---------- 3f. Full-Screen Focus Mode Overlay ----------
  function activeSetIndexOf(ex) {
    if (!ex || !Array.isArray(ex.sets) || !ex.sets.length) return 0;
    for (var i = 0; i < ex.sets.length; i++) {
      var s = ex.sets[i];
      if (s && !s.done && !s.saved && !s.queued) return i;
    }
    return ex.sets.length - 1;
  }

  function renderFocusOverlayHtml(list, focusExIdx, restInfo, voiceMsg) {
    if (!Array.isArray(list) || !list.length) return "";
    var idx = Math.max(0, Math.min(list.length - 1, Number(focusExIdx) || 0));
    var ex = list[idx];
    if (!ex) return "";
    var cardio = ex.kind === "cardio";
    var setIdx = activeSetIndexOf(ex);
    var set = (ex.sets && ex.sets[setIdx]) || { reps: "", kg: "", rir: "", note: "", done: false };
    var locked = !!(set.saved || set.queued);
    var dis = locked ? " disabled" : "";
    var lastSet = (ex.lastSets || [])[setIdx];
    var lastTxt = lastSet
      ? ("Ultima volta: " + (cardio ? (lastSet.reps + " min") : ((lastSet.kg || "0") + " kg × " + (lastSet.reps || "0") + (lastSet.rir ? (" · RIR " + lastSet.rir) : ""))))
      : "";
    var cmp = liveSetComparison(ex, set, setIdx);
    var cmpHtml = cmp ? ('<span class="set-live-delta ' + cmp.cls + '">' + escHtml(cmp.text) + '</span>') : "";
    var restHtml = "";
    if (restInfo && restInfo.running && restInfo.left > 0) {
      var mm = Math.floor(restInfo.left / 60);
      var ss = restInfo.left % 60;
      var formatted = (mm < 10 ? "0" : "") + mm + ":" + (ss < 10 ? "0" : "") + ss;
      restHtml = '<div class="focus-rest-pill">' +
        '<span>⏱ Recupero <b class="tabular-nums">' + formatted + '</b>' +
        (restInfo.volumeHint ? '<small style="display:block;font-size:0.7rem;opacity:0.75">Tasti Volume ± = ±15s</small>' : '') +
        '</span>' +
        '<div class="focus-rest-acts">' +
        '<button type="button" data-action="rest-minus">−15s</button>' +
        '<button type="button" data-action="rest-plus">+15s</button>' +
        '<button type="button" data-action="rest-stop">Ferma</button>' +
        '</div></div>';
    }
    var kgBlock = cardio ? "" :
      '<div class="focus-metric"><span class="focus-lbl">Chilogrammi</span>' +
      '<div class="focus-ctrl">' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="kg" data-delta="-2.5"' + dis + '>−2,5</button>' +
      '<b class="focus-num tabular-nums">' + escHtml(set.kg || "0") + '</b>' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="kg" data-delta="2.5"' + dis + '>+2,5</button>' +
      '</div></div>';

    var voiceHtml = voiceMsg ? ('<p class="focus-voice-msg">' + escHtml(voiceMsg) + '</p>') : "";
    var doneLabel = locked ? "Serie salvata ✓" : (set.done ? "Annulla serie" : "SERIE FATTA ✓");

    return '<div class="focus-overlay" role="dialog" aria-modal="true" aria-label="Modalità Focus">' +
      '<div class="focus-top">' +
      '<button class="ghost" type="button" data-action="focus-close">‹ Esci</button>' +
      '<span class="focus-pos tabular-nums">Esercizio ' + (idx + 1) + ' / ' + list.length + '</span>' +
      '<button class="focus-mic-btn" type="button" data-action="voice-set" data-ex="' + idx + '" data-set="' + setIdx + '" title="Detta carico e ripetizioni">🎤 Voce</button>' +
      '</div>' +
      '<div class="focus-card" data-focus-swipe="1">' +
      '<p class="muscle">' + escHtml(ex.muscle || "Esercizio") + (ex.superset ? (' · Superset ' + escHtml(ex.superset)) : '') + '</p>' +
      '<h2 class="focus-title">' + escHtml(ex.name) + '</h2>' +
      '<div class="focus-set-row"><span class="focus-set-badge tabular-nums">Serie ' + (setIdx + 1) + ' di ' + (ex.sets ? ex.sets.length : 1) + '</span>' + cmpHtml + '</div>' +
      (lastTxt ? ('<p class="focus-last muted">' + escHtml(lastTxt) + '</p>') : '') +
      restHtml +
      voiceHtml +
      kgBlock +
      '<div class="focus-metric"><span class="focus-lbl">' + (cardio ? 'Minuti' : 'Ripetizioni') + '</span>' +
      '<div class="focus-ctrl">' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="reps" data-delta="-1"' + dis + '>−1</button>' +
      '<b class="focus-num tabular-nums">' + escHtml(set.reps || "0") + '</b>' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="reps" data-delta="1"' + dis + '>+1</button>' +
      '</div></div>' +
      '</div>' +
      '<div class="focus-bottom">' +
      '<button class="secondary focus-nav" type="button" data-action="focus-prev"' + (idx <= 0 ? ' disabled' : '') + '>‹</button>' +
      '<button class="primary focus-done-btn" type="button" data-action="done" data-ex="' + idx + '" data-set="' + setIdx + '"' + dis + '>' + escHtml(doneLabel) + '</button>' +
      '<button class="secondary focus-nav" type="button" data-action="focus-next"' + (idx >= list.length - 1 ? ' disabled' : '') + '>›</button>' +
      '</div></div>';
  }

  // ---------- 3g. Touch Gestures (Swipe-to-Complete + Focus Swipe + Chart Touch Tooltip) ----------
  var gesturesBound = false;
  function bindModernInteractions() {
    if (gesturesBound || typeof document === "undefined") return;
    gesturesBound = true;

    // 1. Swipe right on .set to mark done; swipe left/right on .focus-card to change exercise
    var sx = 0, sy = 0, swipeEl = null, swipeMode = "";
    document.addEventListener("touchstart", function (e) {
      if (!e.touches || e.touches.length !== 1) return;
      var t = e.touches[0];
      sx = t.clientX;
      sy = t.clientY;
      swipeEl = null;
      swipeMode = "";
      var fc = e.target && e.target.closest ? e.target.closest("[data-focus-swipe]") : null;
      if (fc) { swipeEl = fc; swipeMode = "focus"; return; }
      var setRow = e.target && e.target.closest ? e.target.closest(".set:not(.is-done):not(.is-saved)") : null;
      if (setRow && !e.target.closest("input,button")) { swipeEl = setRow; swipeMode = "set"; }
    }, { passive: true });

    document.addEventListener("touchmove", function (e) {
      if (!swipeEl || !e.touches || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - sx;
      var dy = e.touches[0].clientY - sy;
      if (Math.abs(dy) > 45 && Math.abs(dy) > Math.abs(dx)) {
        if (swipeMode === "set") swipeEl.style.transform = "";
        swipeEl = null;
        return;
      }
      if (swipeMode === "set" && dx > 12) {
        var clamped = Math.min(84, dx * 0.7);
        swipeEl.style.transform = "translateX(" + clamped + "px)";
      }
    }, { passive: true });

    document.addEventListener("touchend", function (e) {
      if (!swipeEl || !e.changedTouches || !e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - sx;
      var dy = e.changedTouches[0].clientY - sy;
      var el = swipeEl;
      var mode = swipeMode;
      swipeEl = null;
      swipeMode = "";
      if (mode === "set") {
        el.style.transform = "";
        if (dx >= 68 && Math.abs(dy) < 48) {
          var doneBtn = el.querySelector('[data-action="done"]');
          if (doneBtn) doneBtn.click();
        }
      } else if (mode === "focus" && Math.abs(dx) >= 65 && Math.abs(dy) < 55) {
        var navBtn = document.querySelector(dx < 0 ? '[data-action="focus-next"]' : '[data-action="focus-prev"]');
        if (navBtn && !navBtn.disabled) navBtn.click();
      }
    }, { passive: true });

    // 2. Interactive touch/pointer tooltip on chart SVGs
    var tipEl = null;
    function ensureTip() {
      if (!tipEl) {
        tipEl = document.createElement("div");
        tipEl.className = "chart-touch-tip";
        tipEl.hidden = true;
        document.body.appendChild(tipEl);
      }
      return tipEl;
    }
    function inspectChartPoint(clientX, clientY, svg) {
      var pts = svg.querySelectorAll("circle, rect[data-tip], [data-val]");
      var best = null, bestDist = 42;
      for (var i = 0; i < pts.length; i++) {
        var r = pts[i].getBoundingClientRect();
        var cx = r.left + r.width / 2;
        var cy = r.top + r.height / 2;
        var dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist) {
          var titleNode = pts[i].querySelector("title");
          var txt = pts[i].getAttribute("data-tip") || pts[i].getAttribute("aria-label") || (titleNode ? titleNode.textContent : "");
          if (txt && txt.trim()) {
            bestDist = dist;
            best = { txt: txt.trim(), x: cx, y: r.top };
          }
        }
      }
      var tip = ensureTip();
      if (best) {
        tip.textContent = best.txt;
        tip.style.left = Math.max(12, Math.min(window.innerWidth - 160, best.x - 65)) + "px";
        tip.style.top = Math.max(12, best.y - 38) + "px";
        tip.hidden = false;
      } else {
        tip.hidden = true;
      }
    }
    document.addEventListener("pointermove", function (e) {
      var svg = e.target && e.target.closest ? e.target.closest(".chart-card:not(.hm-card) svg") : null;
      if (svg) inspectChartPoint(e.clientX, e.clientY, svg);
      else if (tipEl) tipEl.hidden = true;
    }, { passive: true });
    document.addEventListener("pointerup", function () {
      if (tipEl) setTimeout(function () { if (tipEl) tipEl.hidden = true; }, 1600);
    }, { passive: true });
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

  function renderReadinessCardHtml(readiness, deloadActive, recoveryNoteHtml, coachBriefing) {
    if (!readiness) return "";
    var cls = "readiness-card is-" + (readiness.level || "normal");
    var btnLabel = deloadActive
      ? "Modalità Scarico attiva (−15% kg / −1 serie) · Ripristina"
      : "Attiva Modalità Scarico (−15% kg / −1 serie)";
    var coachBlock = coachBriefing
      ? '<p class="coach-briefing">' + escHtml(coachBriefing) + '</p>'
      : "";
    var noteBlock = recoveryNoteHtml
      ? '<div class="readiness-sleep-note">' + recoveryNoteHtml + '</div>'
      : "";
    return '<article class="card ' + cls + '">' +
      '<div class="readiness-head"><span class="readiness-pill"><span class="readiness-dot"></span>' +
      escHtml(readiness.label) + '</span>' +
      '<button class="focus-launch-btn" type="button" data-action="focus-open">🎯 Focus</button></div>' +
      '<p class="readiness-reason">' + escHtml(readiness.reason) + '</p>' +
      coachBlock +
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

  // ---------- 12. Strava-style PNG Share Card (1080x1350 Canvas) ----------
  function prepareShareCardData(opts) {
    var o = opts || {};
    var sets = Math.max(0, Number(o.sets) || 0);
    var tonnage = Math.max(0, Math.round(Number(o.tonnage) || 0));
    var durMin = Math.max(0, Math.round(Number(o.durationMin) || 0));
    var kcal = Math.max(0, Math.round(Number(o.kcal) || 0));
    if (!kcal && durMin > 0) {
      var bw = (Number(o.bodyWeightKg) >= 35 && Number(o.bodyWeightKg) <= 200) ? Number(o.bodyWeightKg) : 75;
      var met = 5.0 + Math.min(1.0, Math.max(0, (sets / durMin - 0.25) * 2.0));
      kcal = Math.max(15, Math.min(1800, Math.round(met * bw * (durMin / 60))));
    }
    var exOut = [];
    var rawEx = Array.isArray(o.exercises) ? o.exercises : [];
    for (var i = 0; i < rawEx.length && exOut.length < 6; i++) {
      var ex = rawEx[i];
      if (!ex || !ex.name) continue;
      var doneSets = (ex.sets || []).filter(function (s) { return s && (s.reps || s.kg); });
      if (!doneSets.length) continue;
      var maxKg = 0;
      var repsArr = [];
      for (var j = 0; j < doneSets.length; j++) {
        var k = Number(String(doneSets[j].kg || "").replace(",", ".")) || 0;
        if (k > maxKg) maxKg = k;
        if (doneSets[j].reps != null && String(doneSets[j].reps).trim() !== "") repsArr.push(String(doneSets[j].reps).trim());
      }
      var repLabel = repsArr.length ? (repsArr.every(function (r) { return r === repsArr[0]; }) ? repsArr[0] : repsArr.slice(0, 3).join("/")) : "";
      exOut.push({
        name: String(ex.name).slice(0, 34),
        meta: doneSets.length + (repLabel ? ("×" + repLabel) : " serie") + (maxKg > 0 ? (" · " + fmtNum(maxKg) + " kg") : "")
      });
    }
    var prNames = (Array.isArray(o.prs) ? o.prs : [])
      .map(function (p) { return typeof p === "string" ? p : (p && p.name ? String(p.name) : ""); })
      .filter(Boolean)
      .slice(0, 4);
    var safeDate = String(o.dateIso || "").replace(/[^0-9-]/g, "") || "oggi";
    var safeCode = String(o.code || "A").replace(/[^A-Za-z0-9_-]/g, "") || "A";
    return {
      code: String(o.code || "A"),
      dateLabel: String(o.dateLabel || safeDate).toUpperCase(),
      fileName: "palestra-scheda-" + safeCode + "-" + safeDate + ".png",
      sets: sets,
      tonnage: tonnage,
      tonnageText: String(tonnage).replace(/\B(?=(\d{3})+(?!\d))/g, "."),
      delta: Number(o.delta) || 0,
      durationMin: durMin,
      kcal: kcal,
      hrAvg: Number(o.hrAvg) || 0,
      hrMax: Number(o.hrMax) || 0,
      prs: prNames,
      exercises: exOut,
      version: String(o.version || "v3.25.0")
    };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderShareCardDataUrl(opts) {
    if (typeof document === "undefined") return null;
    var d = prepareShareCardData(opts);
    var W = 1080, H = 1350;
    var canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // 1. OLED background + subtle ambient lime/emerald radial glows
    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#080b07");
    bg.addColorStop(0.5, "#0d130b");
    bg.addColorStop(1, "#070907");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var glow1 = ctx.createRadialGradient(W * 0.88, H * 0.08, 20, W * 0.88, H * 0.08, 520);
    glow1.addColorStop(0, "rgba(212, 240, 90, 0.20)");
    glow1.addColorStop(1, "rgba(212, 240, 90, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    var glow2 = ctx.createRadialGradient(W * 0.12, H * 0.92, 20, W * 0.12, H * 0.92, 460);
    glow2.addColorStop(0, "rgba(74, 222, 128, 0.11)");
    glow2.addColorStop(1, "rgba(74, 222, 128, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    // Subtle outer border
    roundRectPath(ctx, 28, 28, W - 56, H - 56, 40);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();

    var fontStack = "Outfit, 'Segoe UI', system-ui, -apple-system, sans-serif";

    // 2. Header: Brand mark + Date + Scheda pill
    ctx.beginPath();
    ctx.arc(92, 108, 16, 0, Math.PI * 2);
    ctx.fillStyle = "#d4f05a";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(92, 108, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#080b07";
    ctx.fill();

    ctx.fillStyle = "#f4f7f1";
    ctx.font = "800 34px " + fontStack;
    ctx.fillText("PALESTRA", 124, 120);

    ctx.fillStyle = "rgba(244, 247, 241, 0.56)";
    ctx.font = "600 22px " + fontStack;
    ctx.fillText(d.dateLabel, 124, 152);

    // Scheda pill (top right)
    var pillText = "SCHEDA " + d.code.toUpperCase();
    ctx.font = "800 26px " + fontStack;
    var pw = Math.max(190, ctx.measureText(pillText).width + 54);
    roundRectPath(ctx, W - 76 - pw, 84, pw, 56, 28);
    ctx.fillStyle = "#d4f05a";
    ctx.fill();
    ctx.fillStyle = "#11160c";
    ctx.textAlign = "center";
    ctx.fillText(pillText, W - 76 - pw / 2, 121);
    ctx.textAlign = "left";

    // 3. Hero Tonnage (Strava style)
    ctx.fillStyle = "rgba(212, 240, 90, 0.85)";
    ctx.font = "700 22px " + fontStack;
    ctx.fillText("TONNELLAGGIO TOTALE", 76, 244);

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 132px " + fontStack;
    ctx.fillText(d.tonnageText, 72, 366);
    var tonW = ctx.measureText(d.tonnageText).width;
    ctx.fillStyle = "#d4f05a";
    ctx.font = "800 44px " + fontStack;
    ctx.fillText("KG", 72 + tonW + 18, 362);

    if (d.delta !== 0) {
      var sign = d.delta > 0 ? "+" : "";
      var deltaStr = sign + Math.round(d.delta) + "% rispetto all'ultima volta";
      ctx.fillStyle = d.delta > 0 ? "#86efac" : "#fca5a5";
      ctx.font = "700 26px " + fontStack;
      ctx.fillText(deltaStr, 76, 412);
    }

    // 4. 2x2 KPI Grid
    var kpis = [
      { label: "SERIE COMPLETATE", value: String(d.sets), accent: false },
      { label: "DURATA", value: d.durationMin > 0 ? (d.durationMin + " min") : "—", accent: false },
      { label: "CALORIE STIMATE", value: d.kcal > 0 ? ("~" + d.kcal + " kcal") : "—", accent: false },
      d.hrAvg > 0
        ? { label: "CUORE AMAZFIT", value: d.hrAvg + " bpm", sub: d.hrMax > 0 ? ("max " + d.hrMax) : "", accent: true }
        : { label: "ESERCIZI", value: String(d.exercises.length || "—"), accent: false }
    ];
    var gx = 76, gy = 452, gw = (W - 152 - 24) / 2, gh = 148;
    for (var k = 0; k < 4; k++) {
      var col = k % 2, row = Math.floor(k / 2);
      var cx = gx + col * (gw + 24), cy = gy + row * (gh + 22);
      roundRectPath(ctx, cx, cy, gw, gh, 26);
      ctx.fillStyle = "rgba(255,255,255,0.045)";
      ctx.fill();
      ctx.strokeStyle = kpis[k].accent ? "rgba(212,240,90,0.34)" : "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "rgba(244,247,241,0.58)";
      ctx.font = "700 20px " + fontStack;
      ctx.fillText(kpis[k].label, cx + 28, cy + 44);

      ctx.fillStyle = kpis[k].accent ? "#d4f05a" : "#ffffff";
      ctx.font = "800 50px " + fontStack;
      ctx.fillText(kpis[k].value, cx + 28, cy + 108);

      if (kpis[k].sub) {
        ctx.fillStyle = "rgba(244,247,241,0.65)";
        ctx.font = "600 22px " + fontStack;
        ctx.fillText(kpis[k].sub, cx + 250, cy + 105);
      }
    }

    var cursorY = gy + 2 * gh + 52;

    // 5. PR Trophy Banner (if any)
    if (d.prs.length) {
      roundRectPath(ctx, 76, cursorY, W - 152, 86, 22);
      var prGrad = ctx.createLinearGradient(76, cursorY, W - 76, cursorY);
      prGrad.addColorStop(0, "rgba(212, 240, 90, 0.22)");
      prGrad.addColorStop(1, "rgba(250, 204, 21, 0.14)");
      ctx.fillStyle = prGrad;
      ctx.fill();
      ctx.strokeStyle = "rgba(212, 240, 90, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#d4f05a";
      ctx.font = "800 22px " + fontStack;
      ctx.fillText("🏆  NUOVI RECORD", 104, cursorY + 34);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 24px " + fontStack;
      var prLine = d.prs.join(" · ");
      if (prLine.length > 56) prLine = prLine.slice(0, 55) + "…";
      ctx.fillText(prLine, 104, cursorY + 67);
      cursorY += 110;
    }

    // 6. Exercises List
    if (d.exercises.length) {
      ctx.fillStyle = "rgba(244,247,241,0.58)";
      ctx.font = "700 20px " + fontStack;
      ctx.fillText("ESERCIZI PRINCIPALI", 76, cursorY + 12);
      cursorY += 32;
      var maxRows = d.prs.length ? 4 : 5;
      for (var e = 0; e < Math.min(maxRows, d.exercises.length); e++) {
        var rowY = cursorY + e * 68;
        roundRectPath(ctx, 76, rowY, W - 152, 56, 16);
        ctx.fillStyle = "rgba(255,255,255,0.035)";
        ctx.fill();
        // Left lime bar
        roundRectPath(ctx, 76, rowY + 12, 5, 32, 3);
        ctx.fillStyle = "#d4f05a";
        ctx.fill();

        ctx.fillStyle = "#f4f7f1";
        ctx.font = "700 24px " + fontStack;
        ctx.fillText(d.exercises[e].name, 100, rowY + 37);

        ctx.fillStyle = "#d4f05a";
        ctx.font = "700 23px " + fontStack;
        ctx.textAlign = "right";
        ctx.fillText(d.exercises[e].meta, W - 100, rowY + 37);
        ctx.textAlign = "left";
      }
    }

    // 7. Footer
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(76, H - 108);
    ctx.lineTo(W - 76, H - 108);
    ctx.stroke();

    ctx.fillStyle = "rgba(244,247,241,0.55)";
    ctx.font = "600 22px " + fontStack;
    ctx.fillText("Palestra · Allenamento registrato", 76, H - 64);
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(212,240,90,0.8)";
    ctx.font = "700 22px " + fontStack;
    ctx.fillText(d.version, W - 76, H - 64);
    ctx.textAlign = "left";

    return {
      dataUrl: canvas.toDataURL("image/png"),
      fileName: d.fileName
    };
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

    var rdScore = (readiness && typeof readiness.score === "number") ? Math.round(readiness.score)
      : (readiness && readiness.level === "go" ? 86 : (readiness && readiness.level === "deload" ? 42 : 70));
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
    } else if (rdScore >= 75) {
      headline = "Prontezza alta: finestra ideale per spingere";
      p1 = "Sei a " + weekSessions + " di " + goal + " sessioni settimanali" + (sleepMin ? (" dopo " + Math.floor(sleepMin / 60) + "h " + (sleepMin % 60) + "m di sonno (" + sleepLabel.toLowerCase() + ")") : "") + ".";
    } else {
      headline = "Segnali di fatica: gestisci bene il carico";
      p1 = "La prontezza oggi è " + rdScore + "/100" + (sleepMin ? (" con " + Math.floor(sleepMin / 60) + "h " + (sleepMin % 60) + "m di sonno") : "") + ". Considera una sessione controllata o lo scarico −15%.";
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
        '<p class="m3-insight-sub">' + escHtml(m.p2) + '</p>' +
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

  function restCountdownParts(name, set, of) {
    var n = String(name == null ? "" : name).replace(/\s+/g, " ").trim();
    var s = Math.round(Number(set));
    var total = Math.round(Number(of));
    if (!isFinite(s) || s < 1) s = 0;
    if (!isFinite(total) || total < 1) total = 0;
    var count = "";
    if (s > 0 && total > 0) count = s + "/" + total;
    else if (s > 0) count = String(s);
    var label = n && count ? (n + " · " + count) : (n || count);
    return { name: n, count: count, label: label };
  }

  var PALESTRA_CHANGELOG = [
    {
      version: "v3.36.0",
      date: "Oggi",
      items: [
        "Sul blocco schermo il recupero mostra l’esercizio e la serie compatta (Lat pulldown · 3/4): il numero resta visibile anche se il nome è lungo.",
        "La scheda del timer in app ha l’orario più grande, l’anello di progresso e l’esercizio con la serie (3/4)."
      ]
    },
    {
      version: "v3.35.0",
      date: "Oggi",
      items: [
        "Nuova Mappa recupero muscolare anatomica scolpita (Fronte + Retro) con gradienti luminosi per stato di fatica.",
        "Barre del Bilancio volume settimanale rifinite con marcatori dorati sulla fascia target."
      ]
    },
    {
      version: "v3.34.1",
      date: "Oggi",
      items: [
        "Backup e ripristino JSON per le Foto Progressi + avviso prima di sovrascrivere la 18ª foto.",
        "Test automatici JS integrati nella CI di GitHub Actions e versione dinamica nel Report Nutrizionista."
      ]
    },
    {
      version: "v3.34.0",
      date: "Oggi",
      items: [
        "Sostituto esercizio 1-tap (⇄ Sostituisci) quando un attrezzo è occupato in palestra.",
        "Correlazione Sonno/HRV ↔ Prestazione e Confronto con il mese scorso nello Storico.",
        "Previsione 1RM a 12 settimane nei Record personali.",
        "Check-in settimanale guidato (5 indicatori), Ricerca rapida nello Storico e Accessibilità (testo grande + alto contrasto)."
      ]
    },
    {
      version: "v3.33.0",
      date: "Oggi",
      items: [
        "Suggerimento carico smart basato sui RIR dell'ultima sessione (1 tap per applicare il peso consigliato).",
        "Rilevamento automatico stallo (3 settimane senza crescita volume) con proposta Deload (−15%).",
        "Report Nutrizionista esportabile (peso, allenamenti, medie Google Fit/Health Connect).",
        "Galleria Foto Progressi locale collegata al peso attuale (in Peso e dieta → Peso)."
      ]
    },
    {
      version: "v3.32.0",
      date: "Oggi",
      items: [
        "Schermata «Novità» in app: scopri subito cosa cambia dopo ogni aggiornamento (riapribile da Impostazioni).",
        "Suite di test automatici su assets/calc.js per blindare XP, livelli, streak, 1RM Epley e record."
      ]
    },
    {
      version: "v3.30.0 – v3.31.0",
      date: "Recente",
      items: [
        "Refactor modulare: CSS principale estratto in assets/app.css e calcoli gamification in assets/calc.js."
      ]
    },
    {
      version: "v3.27.0 – v3.29.0",
      date: "Recente",
      items: [
        "Nuova grafica Material 3 Expressive su tutta l'app (tema chiaro e scuro).",
        "✦ Coach Insight triangolati (Google Fit, Health Connect, Zepp e sessioni) su Oggi, Storico, Dieta, Peso e Record."
      ]
    }
  ];

  function openChangelogModal(currentVer) {
    if (typeof document === "undefined") return false;
    var existing = document.getElementById("palChangelogModal");
    if (existing) existing.remove();
    var ver = String(currentVer || PALESTRA_CHANGELOG[0].version);
    var bodyHtml = PALESTRA_CHANGELOG.map(function (rel) {
      return '<div class="m3-cl-block">' +
        '<div class="m3-cl-head"><span class="m3-cl-ver">' + escHtml(rel.version) + '</span><span class="m3-cl-date">' + escHtml(rel.date) + '</span></div>' +
        '<ul>' + rel.items.map(function (it) { return '<li>' + escHtml(it) + '</li>'; }).join("") + '</ul>' +
      '</div>';
    }).join("");
    var wrap = document.createElement("div");
    wrap.id = "palChangelogModal";
    wrap.className = "m3-cl-backdrop";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = '<div class="m3-cl-sheet">' +
      '<div class="m3-cl-top"><span class="m3-sparkle">✦</span><h3>Novità di Palestra</h3><span class="m3-cl-pill">' + escHtml(ver) + '</span></div>' +
      '<div class="m3-cl-body">' + bodyHtml + '</div>' +
      '<button type="button" class="primary m3-cl-close">Ho capito</button>' +
    '</div>';
    function close() {
      try { localStorage.setItem("palestra-seen-version", ver); } catch (e) {}
      wrap.remove();
    }
    wrap.addEventListener("click", function (ev) {
      if (ev.target === wrap || ev.target.closest(".m3-cl-close")) close();
    });
    document.body.appendChild(wrap);
    return true;
  }

  function maybeShowChangelog(currentVer) {
    if (typeof document === "undefined" || typeof localStorage === "undefined") return false;
    var ver = String(currentVer || PALESTRA_CHANGELOG[0].version);
    try {
      if (localStorage.getItem("palestra-seen-version") === ver) return false;
    } catch (e) { return false; }
    return openChangelogModal(ver);
  }

  function suggestNextLoad(ex) {
    if (!ex || ex.kind === "cardio") return null;
    var sets = Array.isArray(ex.lastSets) ? ex.lastSets : [];
    var kgs = [], rirs = [];
    for (var i = 0; i < sets.length; i++) {
      var s = sets[i] || {};
      var k = Number(String(s.kg == null ? "" : s.kg).replace(",", "."));
      if (isFinite(k) && k > 0) kgs.push(k);
      var rRaw = String(s.rir == null ? "" : s.rir).trim().replace(",", ".");
      if (rRaw !== "") {
        var rVal = Number(rRaw);
        if (isFinite(rVal) && rVal >= 0 && rVal <= 6) rirs.push(rVal);
      }
    }
    if (!kgs.length || !rirs.length) return null;
    var topKg = Math.max.apply(null, kgs);
    var avgRir = rirs.reduce(function (a, b) { return a + b; }, 0) / rirs.length;
    var step = topKg >= 30 ? 2.5 : (topKg >= 12 ? 1.25 : 1);
    var roundKg = function (v) { return Math.round(v * 4) / 4; };
    if (avgRir >= 2) {
      var nextUp = roundKg(topKg + step);
      return {
        kg: nextUp,
        delta: step,
        kind: "up",
        label: "✦ Smart RIR " + Math.round(avgRir * 10) / 10 + ": prova " + String(nextUp).replace(".", ",") + " kg (+" + String(step).replace(".", ",") + ")"
      };
    }
    if (avgRir >= 0.8) {
      return {
        kg: topKg,
        delta: 0,
        kind: "keep",
        label: "✦ Smart RIR " + Math.round(avgRir * 10) / 10 + ": mantieni " + String(topKg).replace(".", ",") + " kg (+1 rip)"
      };
    }
    var nextDown = Math.max(0, roundKg(topKg - step));
    return {
      kg: nextDown,
      delta: -step,
      kind: "down",
      label: "✦ Smart RIR 0: consolida o scendi a " + String(nextDown).replace(".", ",") + " kg"
    };
  }

  function detectStallForDeload(recentSessions) {
    var rec = Array.isArray(recentSessions) ? recentSessions : [];
    var byWeek = {};
    for (var i = 0; i < rec.length; i++) {
      var s = rec[i];
      if (!s || !s.date) continue;
      var ton = Number(s.tonnage) || 0;
      if (ton <= 0) continue;
      var d = new Date(s.date + "T12:00:00Z");
      if (isNaN(d.getTime())) continue;
      var dow = (d.getUTCDay() + 6) % 7;
      d.setUTCDate(d.getUTCDate() - dow);
      var wk = d.toISOString().slice(0, 10);
      if (!byWeek[wk]) byWeek[wk] = { sum: 0, n: 0 };
      byWeek[wk].sum += ton;
      byWeek[wk].n += 1;
    }
    var keys = Object.keys(byWeek).sort();
    if (keys.length < 3) return { stalled: false, weeks: keys.length };
    var w1 = byWeek[keys[keys.length - 3]];
    var w2 = byWeek[keys[keys.length - 2]];
    var w3 = byWeek[keys[keys.length - 1]];
    var a1 = Math.round(w1.sum / w1.n);
    var a2 = Math.round(w2.sum / w2.n);
    var a3 = Math.round(w3.sum / w3.n);
    var stalled = a2 <= a1 * 1.01 && a3 <= a2 * 1.01;
    return {
      stalled: stalled,
      weeks: 3,
      avgs: [a1, a2, a3],
      message: stalled
        ? ("Stallo rilevato da 3 settimane (media " + fmtNum(a1) + " → " + fmtNum(a2) + " → " + fmtNum(a3) + " kg): consigliata una settimana di Deload (−15%).")
        : ""
    };
  }

  function renderNutritionistReportHtml(data, healthCache) {
    var d = data || {};
    var hc = (healthCache && !healthCache.error) ? healthCache : {};
    var weights = Array.isArray(d.weights) ? d.weights.slice(0, 12) : [];
    var recent = Array.isArray(d.recent) ? d.recent.slice(0, 12) : [];
    var today = d.today || new Date().toISOString().slice(0, 10);
    var wRows = weights.map(function (w) {
      return "<tr><td>" + escHtml(w.date || "") + "</td><td><strong>" + escHtml(String(w.kg || "")) + " kg</strong></td><td>" + escHtml(w.note || "—") + "</td></tr>";
    }).join("") || "<tr><td colspan='3'>Nessuna pesata registrata</td></tr>";
    var sRows = recent.map(function (s) {
      return "<tr><td>" + escHtml(s.date || "") + "</td><td>Scheda " + escHtml(s.code || "") + "</td><td>" + escHtml(String(s.sets || 0)) + " serie</td><td>" + escHtml(fmtNum(Math.round(s.tonnage || 0))) + " kg</td></tr>";
    }).join("") || "<tr><td colspan='4'>Nessuna sessione recente</td></tr>";
    var fitLine = "Passi oggi: " + (hc.steps != null ? hc.steps : "—") +
      " · Kcal bruciate: " + (hc.caloriesBurned != null ? (hc.caloriesBurned + " kcal") : "—") +
      " · Sonno: " + (hc.sleep && hc.sleep.last && hc.sleep.last.minutes ? (Math.floor(hc.sleep.last.minutes / 60) + "h " + (hc.sleep.last.minutes % 60) + "m") : "—") +
      " · RHR: " + (hc.restingHr != null ? (hc.restingHr + " bpm") : "—");
    return "<!DOCTYPE html><html lang='it'><head><meta charset='utf-8'><title>Report Nutrizionista · " + escHtml(today) + "</title>" +
      "<style>body{font-family:'Segoe UI',system-ui,sans-serif;max-width:780px;margin:24px auto;padding:0 16px;color:#1c1c1e;line-height:1.45}h1{margin:0 0 4px}h2{margin:22px 0 8px;border-bottom:2px solid #e5e7eb;padding-bottom:4px;font-size:1.05rem}.meta{color:#555;font-size:.9rem;margin-bottom:16px}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{border:1px solid #e5e7eb;padding:8px 10px;text-align:left}th{background:#f3f6fc}.box{background:#f3f6fc;border-radius:12px;padding:12px 14px;font-size:.92rem}@media print{button{display:none}}</style></head><body>" +
      "<button onclick='window.print()' style='float:right;padding:8px 14px;border-radius:999px;border:0;background:#0b57d0;color:#fff;font-weight:700;cursor:pointer'>Stampa / Salva PDF</button>" +
      "<h1>Report Palestra &amp; Ricomposizione</h1><p class='meta'>Generato il " + escHtml(today) + " · Palestra " + escHtml((PALESTRA_CHANGELOG[0] && PALESTRA_CHANGELOG[0].version) || "v3.34.1") + "</p>" +
      "<div class='box'><strong>Dati Google Fit / Health Connect / Zepp:</strong><br>" + escHtml(fitLine) + "</div>" +
      "<h2>Andamento Peso (ultime 12 pesate)</h2><table><thead><tr><th>Data</th><th>Peso</th><th>Note</th></tr></thead><tbody>" + wRows + "</tbody></table>" +
      "<h2>Allenamenti Recenti (ultime 12 sessioni)</h2><table><thead><tr><th>Data</th><th>Scheda</th><th>Serie</th><th>Volume</th></tr></thead><tbody>" + sRows + "</tbody></table>" +
      "</body></html>";
  }

  function loadProgressPhotos() {
    if (typeof localStorage === "undefined") return [];
    try {
      var arr = JSON.parse(localStorage.getItem("palestra-progress-photos") || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveProgressPhotos(arr) {
    if (typeof localStorage === "undefined") return { ok: false, error: "Archivio locale non disponibile." };
    try {
      localStorage.setItem("palestra-progress-photos", JSON.stringify((arr || []).slice(0, 18)));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: "Spazio locale esaurito: elimina una foto vecchia per salvarne una nuova." };
    }
  }

  function renderProgressPhotosCardHtml(latestKg) {
    var photos = loadProgressPhotos();
    var grid = photos.length
      ? ('<div class="pp-grid">' + photos.map(function (ph) {
          return '<div class="pp-item"><img src="' + escHtml(ph.dataUrl) + '" alt="Progresso ' + escHtml(ph.date) + '">' +
            '<div class="pp-meta"><span>' + escHtml(ph.date) + (ph.kg ? (' · ' + escHtml(ph.kg) + ' kg') : '') + '</span>' +
            '<button type="button" class="ghost pp-del" data-action="del-progress-photo" data-id="' + escHtml(ph.id) + '" aria-label="Elimina foto">×</button></div></div>';
        }).join("") + '</div>')
      : '<p class="muted">Nessuna foto ancora. Restano solo sul tuo telefono (zero upload sul cloud).</p>';
    return '<article class="card"><h3>📸 Foto Progressi (' + photos.length + '/18 · locale)</h3>' +
      '<p class="muted">Collega una foto alla pesata attuale' + (latestKg ? (' (' + escHtml(latestKg) + ' kg)') : '') + '. Usa Esporta JSON per farne un backup sicuro.</p>' +
      '<div class="session-actions" style="margin:10px 0">' +
        '<label class="secondary" style="display:inline-flex;align-items:center;gap:6px;padding:10px 16px;border-radius:999px;cursor:pointer;font-weight:700">+ Aggiungi foto<input type="file" id="progressPhotoInput" accept="image/*" style="display:none"></label>' +
        (photos.length ? '<button class="ghost" type="button" data-action="export-progress-photos">💾 Backup foto</button>' : '') +
        '<label class="ghost" style="display:inline-flex;align-items:center;padding:8px 12px;border-radius:999px;cursor:pointer;font-weight:700">📥 Ripristina<input type="file" id="importProgressPhotosInput" accept="application/json" style="display:none"></label>' +
        '<button class="secondary" type="button" data-action="export-nutritionist">📄 Report Nutrizionista</button>' +
      '</div>' + grid + '</article>';
  }

  var SUBSTITUTE_BANK = {
    Petto: ["Chest Press", "Panca piana manubri", "Panca inclinata manubri", "Croci ai cavi", "Dip alle parallele"],
    Dorso: ["Lat Machine", "Pulley basso", "Rematore manubrio", "Rematore macchina", "Trazioni assistite"],
    Gambe: ["Leg Press", "Hack Squat", "Bulgarian Split Squat", "Leg Extension", "Leg Curl"],
    Spalle: ["Shoulder Press macchina", "Lento avanti manubri", "Alzate laterali cavi", "Alzate laterali manubri", "Face Pull"],
    Bicipiti: ["Curl manubri alternato", "Curl ai cavi bassi", "Curl panca Scott", "Hammer Curl"],
    Tricipiti: ["Pushdown cavi corda", "French Press manubri", "Estensioni sopra la testa", "Dip su panca"],
    Addome: ["Crunch ai cavi", "Leg Raise", "Plank", "Ab Wheel"]
  };

  function suggestExerciseSubstitutes(name, muscle) {
    var m = muscle || classifyMuscleGroup(name);
    var pool = SUBSTITUTE_BANK[m] || SUBSTITUTE_BANK.Petto;
    var low = String(name || "").toLowerCase();
    return pool.filter(function (cand) { return cand.toLowerCase() !== low; }).slice(0, 3);
  }

  function compareWithLastMonth(recentSessions, todayIsoStr) {
    var rec = Array.isArray(recentSessions) ? recentSessions : [];
    var refMs = todayIsoStr ? Date.parse(todayIsoStr + "T12:00:00Z") : Date.now();
    if (!isFinite(refMs)) refMs = Date.now();
    var dayMs = 86400000;
    var cur = { n: 0, vol: 0 }, prev = { n: 0, vol: 0 };
    for (var i = 0; i < rec.length; i++) {
      var s = rec[i];
      if (!s || !s.date) continue;
      var ms = Date.parse(s.date + "T12:00:00Z");
      if (!isFinite(ms)) continue;
      var age = (refMs - ms) / dayMs;
      var ton = Number(s.tonnage) || 0;
      if (age >= 0 && age < 30) { cur.n += 1; cur.vol += ton; }
      else if (age >= 30 && age < 60) { prev.n += 1; prev.vol += ton; }
    }
    var curAvg = cur.n ? Math.round(cur.vol / cur.n) : 0;
    var prevAvg = prev.n ? Math.round(prev.vol / prev.n) : 0;
    var deltaPct = prevAvg > 0 ? Math.round(((curAvg - prevAvg) / prevAvg) * 100) : null;
    return {
      curSessions: cur.n, prevSessions: prev.n,
      curVolume: Math.round(cur.vol), prevVolume: Math.round(prev.vol),
      curAvg: curAvg, prevAvg: prevAvg, deltaPct: deltaPct
    };
  }

  function renderLastMonthCardHtml(recentSessions, todayIsoStr) {
    var c = compareWithLastMonth(recentSessions, todayIsoStr);
    if (!c.curSessions && !c.prevSessions) return "";
    var dBadge = c.deltaPct == null ? "—" : ((c.deltaPct >= 0 ? "+" : "") + c.deltaPct + "%");
    return '<article class="card"><h3>📅 Confronto con il mese scorso</h3>' +
      '<div class="m3-mini-grid">' +
        '<div><span>Ultimi 30 gg</span><b>' + c.curSessions + ' sess.</b><small>' + fmtNum(c.curAvg) + ' kg/sess</small></div>' +
        '<div><span>30–60 gg fa</span><b>' + c.prevSessions + ' sess.</b><small>' + fmtNum(c.prevAvg) + ' kg/sess</small></div>' +
        '<div><span>Delta medio</span><b>' + escHtml(dBadge) + '</b><small>' + fmtNum(c.curVolume) + ' kg tot</small></div>' +
      '</div></article>';
  }

  function computeRecoveryPerformanceCorrelation(recentSessions, healthCache) {
    var rec = Array.isArray(recentSessions) ? recentSessions : [];
    var hc = (healthCache && !healthCache.error) ? healthCache : {};
    var sleepMin = hc.sleep && hc.sleep.last && hc.sleep.last.minutes ? Number(hc.sleep.last.minutes) : null;
    var hrv = hc.hrv != null ? Number(hc.hrv) : null;
    var rhr = hc.restingHr != null ? Number(hc.restingHr) : null;
    var avgTon = 0;
    var slice = rec.slice(0, 6);
    for (var i = 0; i < slice.length; i++) avgTon += Number(slice[i].tonnage) || 0;
    avgTon = slice.length ? Math.round(avgTon / slice.length) : 0;
    var score = 0;
    if (sleepMin != null) score += sleepMin >= 420 ? 1 : -1;
    if (hrv != null) score += hrv >= 35 ? 1 : -1;
    if (rhr != null) score += rhr <= 68 ? 1 : -1;
    var verdict = score >= 2 ? "Recupero ottimale: finestra ideale per spingere sui carichi."
      : (score <= -1 ? "Recupero sotto media: aspettati RPE più alto del solito, valuta carichi conservativi."
      : "Recupero nella norma: segui la progressione standard.");
    return { sleepMin: sleepMin, hrv: hrv, rhr: rhr, avgTonnage: avgTon, score: score, verdict: verdict };
  }

  function renderRecoveryCorrelationCardHtml(recentSessions, healthCache) {
    var r = computeRecoveryPerformanceCorrelation(recentSessions, healthCache);
    if (r.sleepMin == null && r.hrv == null && r.rhr == null) return "";
    var sStr = r.sleepMin != null ? (Math.floor(r.sleepMin / 60) + "h " + (r.sleepMin % 60) + "m") : "—";
    return '<article class="card"><h3>🧬 Correlazione Recupero ↔ Prestazione</h3>' +
      '<p class="muted" style="margin:0 0 8px">' + escHtml(r.verdict) + '</p>' +
      '<div class="m3-mini-grid">' +
        '<div><span>Sonno</span><b>' + escHtml(sStr) + '</b></div>' +
        '<div><span>HRV / RHR</span><b>' + (r.hrv != null ? Math.round(r.hrv) + 'ms' : '—') + '</b><small>' + (r.rhr != null ? r.rhr + ' bpm' : '') + '</small></div>' +
        '<div><span>Media 6 sess.</span><b>' + fmtNum(r.avgTonnage) + ' kg</b></div>' +
      '</div></article>';
  }

  function project1RM12Weeks(records) {
    var recs = Array.isArray(records) ? records : [];
    var out = [];
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      var base = Number(r && (r.e1rm || r.epley || r.maxLoad)) || 0;
      if (base <= 0) continue;
      // Conservative 12-week progression: ~6% for beginners/few sessions, ~3.5% for seasoned lifts
      var sess = Number(r.sessions) || 1;
      var rate = sess >= 12 ? 0.035 : (sess >= 5 ? 0.05 : 0.065);
      var proj = Math.round((base * (1 + rate)) * 2) / 2;
      out.push({ name: r.name, current: Math.round(base * 10) / 10, projected12w: proj, gainKg: Math.round((proj - base) * 10) / 10 });
    }
    out.sort(function (a, b) { return b.current - a.current; });
    return out.slice(0, 5);
  }

  function render1RMProjectionCardHtml(records) {
    var list = project1RM12Weeks(records);
    if (!list.length) return "";
    var rows = list.map(function (it) {
      return '<div class="m3-proj-row"><span>' + escHtml(it.name) + '</span><span>' + fmtNum(it.current) + ' → <b>' + fmtNum(it.projected12w) + ' kg</b> <small>(+' + fmtNum(it.gainKg) + ')</small></span></div>';
    }).join("");
    return '<article class="card"><h3>📈 Previsione 1RM a 12 settimane</h3>' +
      '<p class="muted" style="margin:0 0 8px">Stima conservativa basata sui tuoi massimali attuali e continuità.</p>' + rows + '</article>';
  }

  function loadWeeklyCheckins() {
    if (typeof localStorage === "undefined") return [];
    try {
      var arr = JSON.parse(localStorage.getItem("palestra-weekly-checkins") || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveWeeklyCheckin(entry) {
    if (typeof localStorage === "undefined") return [];
    var list = loadWeeklyCheckins();
    list.unshift(entry);
    list = list.slice(0, 16);
    try { localStorage.setItem("palestra-weekly-checkins", JSON.stringify(list)); } catch (e) {}
    return list;
  }

  function renderWeeklyCheckinCardHtml() {
    var list = loadWeeklyCheckins();
    var last = list[0];
    var fields = [
      { id: "ciEnergy", label: "Energia" },
      { id: "ciPain", label: "Assenza dolori" },
      { id: "ciHunger", label: "Controllo fame" },
      { id: "ciSleep", label: "Qualità sonno" },
      { id: "ciMotiv", label: "Motivazione" }
    ];
    var inputs = fields.map(function (f) {
      return '<label class="ci-row"><span>' + f.label + '</span><input type="range" id="' + f.id + '" min="1" max="5" value="4"></label>';
    }).join("");
    var hist = last ? ('<p class="muted" style="margin:8px 0 0;font-size:.8rem">Ultimo check-in (' + escHtml(last.date) + '): media <strong>' + escHtml(String(last.avg)) + '/5</strong></p>') : "";
    return '<article class="card"><h3>📝 Check-in settimanale (1–5)</h3>' + inputs +
      '<div class="session-actions" style="margin-top:10px"><button class="secondary" type="button" data-action="save-checkin">Salva check-in</button></div>' + hist + '</article>';
  }

  function applyA11yPrefs() {
    if (typeof document === "undefined" || typeof localStorage === "undefined") return;
    try {
      var sc = localStorage.getItem("palestra-text-scale") || "normal";
      var hc = localStorage.getItem("palestra-high-contrast") === "1";
      document.documentElement.setAttribute("data-text-scale", sc);
      document.documentElement.setAttribute("data-contrast", hc ? "high" : "normal");
    } catch (e) {}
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
    computeMuscleRecoveryMap: computeMuscleRecoveryMap,
    renderBodyHeatmapHtml: renderBodyHeatmapHtml,
    parseVoiceSet: parseVoiceSet,
    buildCoachBriefing: buildCoachBriefing,
    renderFocusOverlayHtml: renderFocusOverlayHtml,
    bindModernInteractions: bindModernInteractions,
    liveSetComparison: liveSetComparison,
    renderUpdateBannerHtml: renderUpdateBannerHtml,
    renderReadinessCardHtml: renderReadinessCardHtml,
    renderMuscleVolumeHtml: renderMuscleVolumeHtml,
    renderSessionSummaryGridHtml: renderSessionSummaryGridHtml,
    prepareShareCardData: prepareShareCardData,
    renderShareCardDataUrl: renderShareCardDataUrl,
    buildTriangulatedInsights: buildTriangulatedInsights,
    renderHealthCoachHeroHtml: renderHealthCoachHeroHtml,
    renderRecoveryIndicatorsHtml: renderRecoveryIndicatorsHtml,
    renderContextualInsightHtml: renderContextualInsightHtml,
    PALESTRA_CHANGELOG: PALESTRA_CHANGELOG,
    restCountdownParts: restCountdownParts,
    openChangelogModal: openChangelogModal,
    maybeShowChangelog: maybeShowChangelog,
    suggestNextLoad: suggestNextLoad,
    detectStallForDeload: detectStallForDeload,
    renderNutritionistReportHtml: renderNutritionistReportHtml,
    loadProgressPhotos: loadProgressPhotos,
    saveProgressPhotos: saveProgressPhotos,
    renderProgressPhotosCardHtml: renderProgressPhotosCardHtml,
    suggestExerciseSubstitutes: suggestExerciseSubstitutes,
    compareWithLastMonth: compareWithLastMonth,
    renderLastMonthCardHtml: renderLastMonthCardHtml,
    computeRecoveryPerformanceCorrelation: computeRecoveryPerformanceCorrelation,
    renderRecoveryCorrelationCardHtml: renderRecoveryCorrelationCardHtml,
    project1RM12Weeks: project1RM12Weeks,
    render1RMProjectionCardHtml: render1RMProjectionCardHtml,
    loadWeeklyCheckins: loadWeeklyCheckins,
    saveWeeklyCheckin: saveWeeklyCheckin,
    renderWeeklyCheckinCardHtml: renderWeeklyCheckinCardHtml,
    applyA11yPrefs: applyA11yPrefs
  };
}));
