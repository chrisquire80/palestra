/* Palestra v3.17.0 — Modular Functional & UI/UX Enhancements (UMD: Browser + Node tests) */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./coach.js"));
  } else {
    root.PalestraEnhancements = factory(root.PalestraCoach);
  }
}(typeof self !== "undefined" ? self : this, function (coach) {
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

  function computeReadiness(healthCache, historyList, todayIso, lookup) {
    return coach.buildRecoverySignals(healthCache, todayIso, muscleVolumeEntries(historyList,todayIso,lookup));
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
      var hasLocked = (ex.sets || []).some(function (s) { return s.done || s.saved || s.queued; });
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
    { key: "Petto", re: /pett|chest|pectoral/i },
    { key: "Dorso", re: /dors|schien|back/i },
    { key: "Gambe", re: /gamb|quad|femor|glute|polpacc|leg|calf/i },
    { key: "Spalle", re: /spall|delt|shoulder/i },
    { key: "Braccia", re: /bracc|bicip|tricip|arms?/i },
    { key: "Core", re: /core|addom|abs|obliqu/i }
  ];

  // Ordered, deliberately conservative exercise families. Secondary involvement
  // is a separate estimate, never a fraction added to the primary series count.
  var MUSCLE_RULES = [
    [/leg[ -]?raise|crunch|plank|hollow|pallof|addom|sit[ -]?up/i, "Core", []],
    [/leg[ -]?(curl|extension)|calf|polpacc|hip[ -]?(thrust|abduct|adduct)|glute|leg press|pressa|squat|affond|lunge|bulgar|rdl|stacco|deadlift/i, "Gambe", []],
    [/face[ -]?pull|reverse[ -]?fly|alzate|lateral[ -]?raise|shoulder[ -]?press|military|lento|arnold|overhead[ -]?press|\bohp\b/i, "Spalle", []],
    [/remat|\brow\b|pulley|lat[ -]?(machine|pull)|trazion|pull[ -]?up|chin[ -]?up/i, "Dorso", ["Braccia"]],
    [/pullover/i, "Dorso", []],
    [/croci|flye?|pec[ -]?deck|butterfly/i, "Petto", []],
    [/panca|bench[ -]?press|chest[ -]?press|incline[ -]?press|decline[ -]?press|push[ -]?up|piegament/i, "Petto", ["Braccia", "Spalle"]],
    [/curl|french|push[ -]?down|kickback|hammer|scott|tricip|bicip|estension[ei] sopra la testa/i, "Braccia", []]
  ];
  var CARDIO_NAME = /cardio|tapis|cyclette|ellittica|corsa|\bbici\b|walking|camminata|treadmill/i;

  function muscleAttribution(ex, lookup) {
    ex = ex || {};
    var meta = typeof lookup === "function" ? lookup(ex.name) : null;
    if (typeof meta === "string") meta = { muscle: meta };
    meta = meta || {};
    var name = String(ex.name || ""), label = String(ex.muscle || meta.muscle || "");
    if (String(ex.kind || meta.kind || "").toLowerCase() === "cardio" || /cardio/i.test(label) || CARDIO_NAME.test(name))
      return { primary: null, secondary: [] };
    var labels = MUSCLE_GROUPS.filter(function(g) { return g.re.test(label); });
    var rule = MUSCLE_RULES.find(function(r) { return r[0].test(name); });
    var primary = labels.length === 1 ? labels[0].key : (rule ? rule[1] : "Non classificato");
    var secondary = rule && rule[1] === primary ? rule[2].slice() : [];
    // Only assign another group when the family is identifiable.
    if (primary === "Spalle" && /shoulder[ -]?press|military|lento|arnold|overhead[ -]?press|\bohp\b/i.test(name)) secondary = ["Braccia"];
    return { primary: primary, secondary: secondary };
  }

  function classifyMuscleGroup(muscle, exerciseName) {
    var a = muscleAttribution({ muscle: exerciseName ? muscle : "", name: exerciseName || muscle }, null);
    if (!exerciseName && a.primary === "Non classificato") a = muscleAttribution({ muscle: muscle }, null);
    return a.primary === "Non classificato" ? null : a.primary;
  }

  function isVolumeSet(st) {
    if (!st || typeof st !== "object" || st.done === false || st.done === 0 || st.saved === false || st.queued || st.skipped) return false;
    if (st.warmup || /riscaldamento|warm[ -]?up/i.test(String(st.note || ""))) return false;
    var reps = toNum(st.reps);
    return reps != null && reps > 0;
  }

  function muscleVolumeEntries(historyList, todayIso, lookup) {
    var entries = [], seen = Object.create(null);
    (Array.isArray(historyList) ? historyList : []).forEach(function(sess) {
      if (!sess || sess.skipped) return;
      var diff = daysBetweenIso(sess.date, todayIso);
      if (diff == null || diff < 0) return;
      (sess.items || sess.exercises || []).forEach(function(ex) {
        if (!ex || ex.skipped || !Array.isArray(ex.sets)) return;
        var a = muscleAttribution(ex, lookup);
        if (!a.primary) return;
        var count = 0, rirCount = 0, lowRirCount = 0, performed = [];
        var comparable = !sess.partial && sess.complete !== false;
        ex.sets.forEach(function(st) {
          if (!isVolumeSet(st)) {
            if (!(st && (st.warmup || /riscaldamento|warm[ -]?up/i.test(String(st.note || ""))))) comparable = false;
            return;
          }
          var id = st.id || st.savedId || st.clientId;
          if (id != null && id !== "") {
            var key = sess.date + "|" + String(id);
            if (seen[key]) { comparable = false; return; }
            seen[key] = true;
          }
          count++;
          var kg = toNum(st.kg), reps = toNum(st.reps);
          if (!(kg > 0) || !(reps > 0) || reps % 1 !== 0) comparable = false;
          else performed.push({kg:kg,reps:reps});
          var rir = st.rir == null || String(st.rir).trim() === "" ? null : toNum(st.rir);
          if (rir != null && rir >= 0 && rir <= 6) { rirCount++; if (rir <= 1) lowRirCount++; }
        });
        if (count) entries.push({ date: sess.date, daysAgo: diff, name: ex.name || "Esercizio senza nome", primary: a.primary, secondary: a.secondary, sets: count, rirCount:rirCount, lowRirCount:lowRirCount, code: String(sess.code || ""),
          sessionId: String(sess.id || ""), comparable: comparable && performed.length === count, performed:performed });
      });
    });
    return entries;
  }

  function computeWeeklyMuscleVolume(historyList, todayIso, lookup) {
    var groups = Object.create(null);
    MUSCLE_GROUPS.map(function(g) { return g.key; }).concat(["Non classificato"]).forEach(function(key) {
      groups[key] = { key: key, sets: 0, secondary: 0, previous: 0, previousSecondary: 0, daysSince: null, exercises: Object.create(null) };
    });
    muscleVolumeEntries(historyList, todayIso, lookup).forEach(function(e) {
      if (e.daysAgo >= 14) return;
      var current = e.daysAgo < 7;
      var add = function(key, indirect) {
        var g = groups[key];
        if (!g) return;
        var field = current ? (indirect ? "secondary" : "sets") : (indirect ? "previousSecondary" : "previous");
        g[field] += e.sets;
        if (current) {
          if (g.daysSince == null || e.daysAgo < g.daysSince) g.daysSince = e.daysAgo;
          var row = g.exercises[e.name] || (g.exercises[e.name] = { name: e.name, sets: 0, secondary: 0 });
          row[indirect ? "secondary" : "sets"] += e.sets;
        }
      };
      add(e.primary, false);
      e.secondary.forEach(function(key) { add(key, true); });
    });
    return Object.keys(groups).map(function(key) {
      var g = groups[key];
      g.exercises = Object.keys(g.exercises).sort().map(function(name) { return g.exercises[name]; });
      return g;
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
    MUSCLE_GROUPS.forEach(function(g) {
      map[g.key] = { key:g.key, sets7d:0, secondary7d:0, rirCount:0, lowRirCount:0,
        daysSince:null, secondaryDaysSince:null, state:"unknown", stateLabel:"Nessuna serie principale registrata", lastLabel:"non disponibile" };
    });
    muscleVolumeEntries(historyList,todayIso,muscleLookupFn).forEach(function(e) {
      if(e.daysAgo>=7)return;
      if(map[e.primary]){
        var g=map[e.primary];g.sets7d+=e.sets;g.rirCount+=e.rirCount;g.lowRirCount+=e.lowRirCount;
        if(g.daysSince==null||e.daysAgo<g.daysSince)g.daysSince=e.daysAgo;
      }
      e.secondary.forEach(function(k){
        var g=map[k];if(!g)return;g.secondary7d+=e.sets;
        if(g.secondaryDaysSince==null||e.daysAgo<g.secondaryDaysSince)g.secondaryDaysSince=e.daysAgo;
      });
    });
    Object.keys(map).forEach(function(k){
      var e=map[k];if(e.daysSince==null)return;
      e.lastLabel=e.daysSince===0?"oggi":e.daysSince===1?"ieri":e.daysSince+" gg fa";
      // CSS colors encode time since a recorded primary series, never fatigue.
      e.state=e.daysSince===0?"recent":e.daysSince<=2?"mid":"older";
      e.stateLabel=e.daysSince===0?"Serie principali oggi":e.daysSince<=2?"Serie principali 1–2 giorni fa":"Serie principali 3–6 giorni fa";
    });
    return map;
  }

  function renderBodyHeatmapHtml(recoveryMap, selectedKey) {
    if (!recoveryMap) return "";
    function stateOf(key) {
      var info = recoveryMap[key] || { state: "unknown" };
      return info.state || "unknown";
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
          '<stop offset="0%" stop-color="#cbd5e1"/><stop offset="45%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#64748b"/>' +
        '</linearGradient>' +
        '<linearGradient id="hmGradRec" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="#93c5fd"/><stop offset="50%" stop-color="#60a5fa"/><stop offset="100%" stop-color="#2563eb"/>' +
        '</linearGradient>' +
        '<linearGradient id="hmGradFat" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="#67e8f9"/><stop offset="45%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#0e7490"/>' +
        '</linearGradient>' +
        '<filter id="hmGlowFresh" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="#94a3b8" flood-opacity="0.45"/>' +
        '</filter>' +
        '<filter id="hmGlowRec" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="#60a5fa" flood-opacity="0.45"/>' +
        '</filter>' +
        '<filter id="hmGlowFat" x="-25%" y="-25%" width="150%" height="150%">' +
          '<feDropShadow dx="0" dy="0" stdDeviation="3.0" flood-color="#22d3ee" flood-opacity="0.55"/>' +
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

    var detail = '<div class="hm-detail hm-hint-box">👆 Tocca un gruppo per vedere serie e ultimo stimolo.</div>';
    if (selectedKey && recoveryMap[selectedKey]) {
      var d = recoveryMap[selectedKey];
      detail = '<div class="hm-detail is-' + d.state + '"><b>' + escHtml(d.key) + '</b> · ' +
        d.sets7d + ' serie principali (7 gg) · ultimo giorno: ' + escHtml(d.lastLabel) + ' · ' + d.secondary7d + ' secondarie stimate' +
        (d.secondaryDaysSince != null ? ' · ultima secondaria ' + d.secondaryDaysSince + ' gg fa' : "") +
        (d.rirCount ? ' · RIR 0–1 in ' + d.lowRirCount + '/' + d.rirCount + ' serie con RIR' : "") + '</div>';
    }

    return '<article class="card chart-card hm-card" data-chart="body-heatmap">' +
      '<h3>Mappa muscolare · ultimi 7 giorni</h3><p class="muted">I colori indicano solo i giorni dall’ultima serie principale registrata; non misurano il recupero fisiologico.</p>' +
      '<div class="hm-grid">' +
      '<div class="hm-col"><span>FRONTE</span>' + frontSvg + '</div>' +
      '<div class="hm-col"><span>RETRO</span>' + backSvg + '</div>' +
      '</div>' +
      '<div class="hm-legend">' +
      '<span><i class="hm-dot is-older"></i>3–6 giorni</span>' +
      '<span><i class="hm-dot is-mid"></i>1–2 giorni</span>' +
      '<span><i class="hm-dot is-recent"></i>Oggi</span><span><i class="hm-dot is-unknown"></i>Nessun dato</span>' +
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

  /* Coach briefing in assets/coach.js (split passo 3) */
  // ---------- 3f. Full-Screen Focus Mode Overlay ----------
  function activeSetIndexOf(ex) {
    if (!ex || !Array.isArray(ex.sets) || !ex.sets.length) return 0;
    for (var i = 0; i < ex.sets.length; i++) {
      var s = ex.sets[i];
      if (s && !s.done && !s.saved && !s.queued) return i;
    }
    return ex.sets.length - 1;
  }

  function exerciseHasPendingSet(ex) {
    if (!ex || ex.skipped || !Array.isArray(ex.sets)) return false;
    return ex.sets.some(function (st) { return st && !st.done && !st.saved && !st.queued; });
  }

  // Primo esercizio con serie da fare da fromIdx in avanti; se non c'e', ricomincia
  // dall'inizio (esercizi saltati in precedenza). -1 se la sessione e' completa.
  function nextIncompleteExerciseIndex(list, fromIdx) {
    if (!Array.isArray(list) || !list.length) return -1;
    var start = Math.max(0, Math.min(list.length, Number(fromIdx) || 0));
    for (var i = start; i < list.length; i++) if (exerciseHasPendingSet(list[i])) return i;
    for (var j = 0; j < start; j++) if (exerciseHasPendingSet(list[j])) return j;
    return -1;
  }


  // Aggiornamenti Impostazioni: non rilanciarli a ogni ingresso se sono freschi.
  function settingsRefreshDue(lastMs, nowMs, ttlMs) {
    var last = Number(lastMs) || 0;
    var now = Number(nowMs) || 0;
    var ttl = Number(ttlMs) || 45000;
    return !last || now - last >= ttl;
  }

  // Primo elemento visibile a cui ancorare lo scroll durante un re-render.
  function visibleAnchorIndex(rects, viewportH) {
    if (!Array.isArray(rects)) return -1;
    var vh = Number(viewportH) || 0;
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (r && r.bottom > 8 && (!vh || r.top < vh)) return i;
    }
    return -1;
  }

  // Deriva la guida dalla stessa bozza dell'editor; non crea uno stato parallelo.
  function guidedProgress(list) {
    var total=0, confirmed=0;
    (Array.isArray(list) ? list : []).forEach(function(ex) {
      if (!ex || ex.skipped || !Array.isArray(ex.sets)) return;
      ex.sets.forEach(function(s) { if(s) { total++; if(s.done||s.saved||s.queued) confirmed++; } });
    });
    return {total:total,confirmed:confirmed};
  }
  function guidedTargetAfterDone(list, exIdx, setIdx) {
    var ss=nextSupersetTarget(list,exIdx,setIdx);
    if (!ss.isRoundEnd && ss.nextExIdx>=0) return ss.nextExIdx;
    if (exerciseHasPendingSet(list && list[exIdx])) return exIdx;
    return nextIncompleteExerciseIndex(list,exIdx+1);
  }
  function guidedConfirmAllowed(set, clientId, now, last) {
    return !!(set && !set.done && !set.saved && !set.queued &&
      clientId && String(set.clientId)===String(clientId) && Number(now)-Number(last)>=600);
  }

  function focusRestDisplay(left,total,running,finished) {
    var l=Math.max(0,Math.ceil(Number(left)||0)),t=Math.max(l,Math.ceil(Number(total)||0));
    if(!Number.isFinite(l)||!Number.isFinite(t)){l=0;t=0;}
    function clock(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
    return {visible:!!running&&l>0,value:clock(l),total:clock(t),percent:t?Math.round(l/t*100):0,
      phase:running&&l<=10?"ending":"normal"};
  }
  // The drawing never proposes a different load from the calculator result.
  function renderPlateDiagramHtml(result,bar) {
    bar=plateKgCents(bar,100);
    if(!result||!["exact","nearest"].includes(result.status)||bar==null||!Array.isArray(result.plates)||result.plates.length>24)return "";
    var weights=result.plates.map(function(w){return plateKgCents(w,50);});
    var total=plateKgCents(result.totalKg,1000);
    if(weights.some(function(w){return w==null;})||total==null||bar+2*weights.reduce(function(n,w){return n+w;},0)!==total)return "";
    var n=weights.length,w=Math.min(19,110/Math.max(1,n)),parts='<rect x="15" y="58" width="290" height="10" rx="4" fill="var(--muted)"/><rect x="20" y="60" width="280" height="2" rx="1" fill="var(--ink)" opacity=".55"/>';
    weights.forEach(function(v,i){
      var h=24+Math.min(62,Math.sqrt(v/100)*10), y=63-h/2, x=132-(i+1)*w;
      [x,320-x-w+2].forEach(function(px){parts+='<rect x="'+px.toFixed(2)+'" y="'+y.toFixed(2)+'" width="'+(w-2).toFixed(2)+'" height="'+h.toFixed(2)+'" rx="2" fill="var(--chalk)" stroke="var(--brand-soft-ink)" stroke-width=".8"/>';});
    });
    function kg(v){return (v/100).toLocaleString("it-IT",{maximumFractionDigits:2});}
    var side=weights.reduce(function(a,b){return a+b;},0);
    return '<div class="focus-plate-diagram" data-plate-count="'+n+'" data-total-kg="'+total/100+'"><svg viewBox="0 0 320 126" aria-hidden="true" focusable="false">'+parts+'</svg><div class="focus-plate-labels"><b>'+escHtml(kg(side))+' kg per lato</b><span>Barra '+escHtml(kg(bar))+' kg</span><b>'+escHtml(kg(side))+' kg per lato</b></div></div>';
  }
  // Require the server's load PR and an exact, same-prescription confirmed
  // historical comparison. No first record, partial, replay or optimistic UI.
  function confirmedFocusRecord(summary,prs,charts) {
    if(!summary||summary.complete!==true||summary.queued||summary.replayed||summary.partial||!Array.isArray(prs)||!Array.isArray(charts))return null;
    var candidates=[];
    charts.forEach(function(c){
      if(!c||c.code!==summary.code||!Array.isArray(c.reps)||!c.reps.length||!c.reps.every(function(r){return Number.isInteger(r)&&r>0&&r===c.reps[0];})||!Array.isArray(c.points)||c.points.length<2)return;
      var p=c.points[c.points.length-1],prevs=c.points.slice(0,-1);
      if(!p||p.date!==summary.date||!prevs.every(function(x){return x&&x.date<p.date&&Number.isFinite(x.maxKg)&&x.maxKg>0;}))return;
      var previous=Math.max.apply(null,prevs.map(function(x){return x.maxKg;}));
      if(!Number.isFinite(p.maxKg)||p.maxKg<=previous)return;
      var matches=prs.filter(function(pr){return pr&&exactExerciseName(pr.name)===exactExerciseName(c.name);});
      if(matches.length!==1||!Array.isArray(matches[0].items)||!matches[0].items.some(function(it){return it&&it.type==="load"&&toNum(it.value)===p.maxKg&&toNum(it.previous)===previous;}))return;
      candidates.push({name:c.name,kg:p.maxKg,previous:previous,reps:c.reps[0],delta:Math.round((p.maxKg-previous)*100)/100});
    });
    if(candidates.some(function(r,i){return candidates.some(function(x,j){return j!==i&&exactExerciseName(x.name)===exactExerciseName(r.name);});}))return null;
    return candidates.sort(function(a,b){return b.delta-a.delta||a.name.localeCompare(b.name);})[0]||null;
  }
  function renderFocusRecordHtml(r) {
    if(!r)return "";
    function f(v){return escHtml(Number(v).toLocaleString("it-IT",{maximumFractionDigits:2}));}
    return '<article class="focus-record-card" aria-label="Record confermato"><p class="focus-record-tag">Record confermato</p><h3>Nuovo traguardo</h3><p class="muted">'+escHtml(r.name)+' · '+f(r.reps)+' ripetizioni</p><div class="focus-record-medal" aria-hidden="true"></div><strong class="focus-record-kg">'+f(r.kg)+' kg</strong><p class="focus-record-delta">+'+f(r.delta)+' kg rispetto al precedente</p><div class="focus-record-compare"><p>Confronto a parità di ripetizioni</p><div>Prima <b>'+f(r.previous)+' kg × '+f(r.reps)+'</b></div><i aria-hidden="true"><em style="width:'+Math.round(100*r.previous/r.kg)+'%"></em></i><div>Oggi <b>'+f(r.kg)+' kg × '+f(r.reps)+'</b></div><i aria-hidden="true"><em style="width:100%"></em></i></div><button class="primary" data-action="record-detail" data-name="'+escHtml(r.name)+'" type="button">Vedi progressi</button></article>';
  }

  function renderFocusOverlayHtml(list, focusExIdx, restInfo, voiceMsg) {
    if (!Array.isArray(list) || !list.length) return "";
    var idx = Math.max(0, Math.min(list.length - 1, Number(focusExIdx) || 0));
    var ex = list[idx];
    if (!ex) return "";
    var cardio = ex.kind === "cardio";
    var setIdx = activeSetIndexOf(ex);
    var set = (ex.sets && ex.sets[setIdx]) || { reps: "", kg: "", rir: "", note: "", done: false };
    var locked = !!(ex.skipped || set.saved || set.queued || !exerciseHasPendingSet(ex));
    var dis = locked ? " disabled" : "";
    var lastSet = (ex.lastSets || [])[setIdx];
    var lastTxt = lastSet
      ? ("Ultima volta: " + (cardio ? (lastSet.reps + " min") : ((lastSet.kg || "0") + " kg × " + (lastSet.reps || "0") + (lastSet.rir ? (" · RIR " + lastSet.rir) : ""))))
      : "";
    var cmp = liveSetComparison(ex, set, setIdx);
    var cmpHtml = cmp ? ('<span class="set-live-delta ' + cmp.cls + '">' + escHtml(cmp.cls==="is-pr"?"Obiettivo in aumento":cmp.text) + '</span>') : "";
    var targetIdx = exerciseHasPendingSet(ex) ? idx : nextIncompleteExerciseIndex(list, idx + 1);
    var target = targetIdx >= 0 ? list[targetIdx] : null;
    var targetSetIdx = target ? activeSetIndexOf(target) : -1;
    var targetSet = target && target.sets[targetSetIdx];
    var targetDose = !targetSet ? "" : [
      targetSet.reps !== "" && targetSet.reps != null ? targetSet.reps + (target.kind === "cardio" ? " min" : " rip.") : "",
      target.kind !== "cardio" && targetSet.kg !== "" && targetSet.kg != null ? targetSet.kg + " kg" : ""
    ].filter(Boolean).join(" × ");
    var restNext = target
      ? '<b>Prossima serie:</b> ' + escHtml(target.name + " · serie " + (targetSetIdx + 1) + " di " + target.sets.length + (targetDose ? " · " + targetDose : ""))
      : "Tutte le serie previste sono confermate. Torna alla scheda per concludere.";
    var rest=focusRestDisplay(restInfo&&restInfo.left,restInfo&&restInfo.total,restInfo&&restInfo.running,restInfo&&restInfo.finished);
    var restHtml = '<section class="focus-rest-pill"'+(rest.visible?"":" hidden")+' aria-label="Recupero">'+
      '<h2 class="focus-rest-title" tabindex="-1">Riprendi fiato</h2><p class="focus-rest-caption">Recupero in corso</p>'+
      '<div class="focus-rest-ring" data-focus-rest-phase="'+rest.phase+'" style="--rest-percent:'+rest.percent+'%"><div class="focus-rest-clock"><span class="sr-only">Tempo rimanente</span><b class="tabular-nums" data-focus-rest-value>'+rest.value+'</b><small>rimasti su <span data-focus-rest-total>'+rest.total+'</span></small></div></div>'+
      (restInfo&&restInfo.volumeHint?'<small class="muted">Tasti Volume ± = ±15s</small>':'')+
      '<p class="focus-rest-next">'+restNext+'</p>'+
      '<div class="focus-rest-acts"><button type="button" data-action="rest-minus">−15s</button><button type="button" data-action="rest-plus">+15s</button></div>'+
      '<details class="focus-rest-more"><summary>Altre regolazioni</summary><div class="focus-rest-acts"><button type="button" data-action="rest-minus-30">−30s</button><button type="button" data-action="rest-plus-30">+30s</button></div></details>'+
      '</section>';
    var kgBlock = cardio ? "" :
      '<div class="focus-metric"><span class="focus-lbl">Chilogrammi</span>' +
      '<div class="focus-ctrl">' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="kg" aria-label="−2,5 kg, diminuisci il carico" data-delta="-2.5"' + dis + '>−2,5</button>' +
      '<b class="focus-num tabular-nums">' + escHtml(set.kg === "" || set.kg == null ? "—" : set.kg) + '</b>' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="kg" aria-label="+2,5 kg, aumenta il carico" data-delta="2.5"' + dis + '>+2,5</button>' +
      '</div></div>';

    var voiceHtml = voiceMsg ? ('<p class="focus-voice-msg">' + escHtml(voiceMsg) + '</p>') : "";
    var doneLabel = ex.skipped ? "Esercizio saltato" : (!exerciseHasPendingSet(ex) ? "Esercizio completato ✓" : "Fatto");
    var progress = guidedProgress(list);
    var nextGuide = exerciseHasPendingSet(ex) ? ex : (nextIncompleteExerciseIndex(list, idx + 1)>=0 ? list[nextIncompleteExerciseIndex(list, idx+1)] : null);
    var nextText = nextGuide ? (nextGuide===ex ? "In corso: serie "+(setIdx+1)+" di "+ex.sets.length : "Prossimo: "+nextGuide.name) : "Tutte le serie confermate · torna alla scheda per salvare";
    var nextIdx = exerciseHasPendingSet(ex) ? -1 : nextIncompleteExerciseIndex(list, idx + 1);
    var nextHtml = nextIdx >= 0
      ? '<button class="primary focus-next-ex-btn" type="button" data-action="focus-next-incomplete">Prossimo esercizio: ' + escHtml(list[nextIdx].name || "") + ' ›</button>'
      : "";

    return '<div class="focus-overlay'+(rest.visible?" is-resting":"")+'" tabindex="-1" role="dialog" aria-modal="true" aria-label="Allenamento guidato">' +
      '<div class="focus-top">' +
      '<button class="ghost" type="button" data-action="focus-close">‹ Esci</button>' +
      '<span class="focus-pos tabular-nums">Esercizio ' + (idx + 1) + ' / ' + list.length + '</span>' +
      '<button class="focus-mic-btn" type="button" data-action="voice-set" data-ex="' + idx + '" data-set="' + setIdx + '" title="Detta carico e ripetizioni">🎤 Voce</button>' +
      '</div>' +
      (restInfo && restInfo.sessionClockHtml ? '<div class="focus-session-clock">'+restInfo.sessionClockHtml+'</div>' : '') +
      '<div class="focus-session-progress" role="progressbar" aria-label="Serie confermate" aria-valuemin="0" aria-valuemax="' + Math.max(1,progress.total) + '" aria-valuenow="' + progress.confirmed + '"><i style="width:' + Math.round(progress.total ? progress.confirmed/progress.total*100 : 0) + '%"></i></div>' + '<p class="focus-last muted" aria-live="polite">' + progress.confirmed + '/' + progress.total + ' serie confermate · ' + escHtml(nextText) + '</p>' +
      '<div class="focus-card" data-focus-swipe="1">' +
      restHtml + '<p data-focus-rest-done class="focus-rest-done muted" role="status"'+(restInfo&&restInfo.finished?'':' hidden')+'>Recupero finito</p>'+
      '<div class="focus-set-content"><p class="muscle">' + escHtml(ex.muscle || "Esercizio") + (ex.superset ? (' · Superset ' + escHtml(ex.superset)) : '') + '</p>' +
      '<h2 class="focus-title" tabindex="-1">' + escHtml(ex.name) + '</h2>' +
      (typeof window !== 'undefined' && window.PalestraExerciseGuide ? window.PalestraExerciseGuide.renderPreviewHtml(ex.name) : '') +
      '<div class="focus-set-row"><span class="focus-set-badge tabular-nums">Serie ' + (setIdx + 1) + ' di ' + (ex.sets ? ex.sets.length : 1) + '</span>' + cmpHtml + '</div>' +
      '<div class="focus-metrics'+(cardio?' is-cardio':'')+'">'+kgBlock +
      '<div class="focus-metric"><span class="focus-lbl">' + (cardio ? 'Minuti' : 'Ripetizioni') + '</span>' +
      '<div class="focus-ctrl">' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="reps" aria-label="−1, diminuisci ' + (cardio ? 'i minuti' : 'le ripetizioni') + '" data-delta="-1"' + dis + '>−1</button>' +
      '<b class="focus-num tabular-nums">' + escHtml(set.reps || "0") + '</b>' +
      '<button class="focus-step" type="button" data-action="step" data-ex="' + idx + '" data-set="' + setIdx + '" data-field="reps" aria-label="+1, aumenta ' + (cardio ? 'i minuti' : 'le ripetizioni') + '" data-delta="1"' + dis + '>+1</button>' +
      '</div></div></div>' +
      (lastTxt ? ('<p class="focus-last muted">' + escHtml(lastTxt) + '</p>') : '') +
      voiceHtml +
      (!locked ? renderBarbellCalculatorHtml(ex,set,idx,setIdx,"guide",restInfo&&restInfo.platePrefs) : "") +
      (restInfo&&restInfo.backupNotice ? '<p class="focus-backup-notice muted" role="status">'+escHtml(restInfo.backupNotice)+'</p>' : "")+
      renderPreferredExerciseBackupHtml(ex,idx,restInfo&&restInfo.backupName) +
      '</div></div>' + nextHtml +
      '<div class="focus-rest-bottom"><button class="primary focus-rest-skip" type="button" data-action="rest-skip">Salta recupero</button></div>'+
      '<div class="focus-bottom">' +
      '<button class="secondary focus-nav" type="button" aria-label="‹ Esercizio precedente" data-action="focus-prev"' + (idx <= 0 ? ' disabled' : '') + '>‹</button>' +
      '<button class="primary focus-done-btn" type="button" data-action="focus-confirm" data-ex="' + idx + '" data-set="' + setIdx + '" data-client-id="' + escHtml(set.clientId || "") + '"' + (locked || !set.clientId ? " disabled" : "") + '>' + escHtml(doneLabel) + '</button>' +
      '<button class="secondary focus-nav" type="button" aria-label="› Esercizio successivo" data-action="focus-next"' + (idx >= list.length - 1 ? ' disabled' : '') + '>›</button>' +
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
      if (fc) { if(!fc.closest(".is-resting")){swipeEl = fc; swipeMode = "focus";} return; }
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
    var cls = "readiness-card focus-card is-" + (readiness.level || "normal");
    var btnLabel = deloadActive
      ? "Modalità Scarico attiva (−15% kg / −1 serie) · Ripristina"
      : "Attiva Modalità Scarico (−15% kg / −1 serie)";
    var coachBlock = coachBriefing
      ? '<p class="coach-briefing">' + escHtml(coachBriefing) + '</p>'
      : "";
    var detailsBits = "";
    if (readiness.reason) detailsBits += '<p class="readiness-reason">' + escHtml(readiness.reason) + '</p>';
    if (recoveryNoteHtml) detailsBits += '<div class="readiness-sleep-note">' + recoveryNoteHtml + '</div>';
    var detailsBlock = detailsBits
      ? '<details class="home-details"><summary>Dettagli recupero</summary>' + detailsBits + '</details>'
      : "";
    return '<article class="card ' + cls + '">' +
      '<div class="readiness-head"><span class="readiness-pill"><span class="readiness-dot"></span>Focus di oggi</span>' +
      '<button class="focus-launch-btn" type="button" data-action="focus-open">🎯 Allenamento guidato</button></div>' +
      coachBlock +
      detailsBlock +
      '<button class="deload-toggle' + (deloadActive ? " is-active" : "") + '" type="button" data-action="toggle-deload">' +
      escHtml(btnLabel) + '</button></article>';
  }

  function renderMuscleVolumeHtml(groups, compact) {
    if (!Array.isArray(groups) || !groups.length) return "";
    var total = groups.reduce(function(n,g) { return n + g.sets; }, 0);
    var previous = groups.reduce(function(n,g) { return n + g.previous; }, 0);
    var cap = Math.max.apply(null, [1].concat(groups.map(function(g){return Math.max(g.sets,g.secondary,g.previous); })));
    var rows = groups.filter(function(g){ return g.sets || g.secondary || g.previous || g.previousSecondary; }).map(function(g) {
      var delta = g.sets - g.previous;
      var armInfo="";
      if(g.key==="Braccia"){
        var bi=0,tri=0,other=0;
        g.exercises.forEach(function(e){if(/french|push.?down|kickback|tricip/i.test(e.name))tri+=e.sets;else if(/curl|hammer|scott|bicip/i.test(e.name))bi+=e.sets;else other+=e.sets;});
        armInfo='<p class="pc-note">Serie dirette: bicipiti '+bi+' · tricipiti '+tri+(other?' · non attribuite '+other:'')+'</p>';
      }
      var detail = g.exercises.map(function(e) {
        var sub=g.key==="Braccia"?( /french|push.?down|kickback|tricip/i.test(e.name)?" · tricipiti":/curl|hammer|scott|bicip/i.test(e.name)?" · bicipiti":""):"";
        return '<div class="vol-ex-row"><span>' + escHtml(e.name+sub) + '</span><b>' +
          (e.sets ? e.sets + ' princ.' : '') + (e.sets && e.secondary ? ' · ' : '') +
          (e.secondary ? e.secondary + ' sec. stim.' : '') + '</b></div>';
      }).join("");
      if(compact) return '<div class="vol-row vol-compact"><div class="vol-row-head"><b>'+escHtml(g.key)+'</b><span>'+g.sets+' / '+g.previous+'</span></div><div class="vol-track"><div class="vol-fill" style="width:'+100*g.sets/cap+'%"></div></div><div class="vol-track vol-prior"><div class="vol-fill" style="width:'+100*g.previous/cap+'%"></div></div>'+ (detail?'<details data-keep-open="muscle-'+escHtml(g.key)+'"><summary>'+g.secondary+' secondarie stimate · esercizi</summary>'+armInfo+detail+'</details>':'')+'</div>';
      return '<div class="vol-row"><div class="vol-row-head"><b>' + escHtml(g.key) + '</b><span>' +
        g.sets + ' principali · ' + g.secondary + ' secondarie st.</span></div>' +
        '<div class="vol-track" aria-hidden="true"><div class="vol-fill" style="width:' + Math.round(100*g.sets/cap) + '%"></div></div>' +
        '<p class="vol-comparison">7 gg precedenti: ' + g.previous + ' princ. · ' + g.previousSecondary + ' sec. st. · variazione princ. ' +
        (delta > 0 ? "+" : "") + delta + '</p>' +
        (!compact && detail ? '<details class="vol-ex-details"><summary>Esercizi registrati</summary>' + detail + '</details>' : '') + '</div>';
    }).join("");
    return '<article class="card chart-card vol-balance-card" data-chart="muscle-balance">' +
      '<h3>Volume per gruppo muscolare</h3><p class="muted">Ultimi 7 giorni vs 7 precedenti · storico disponibile</p>' +
      '<div class="vol-summary"><b>' + total + ' serie principali</b><span>Precedenti: ' + previous + '</span></div>' +
      (compact?'<p class="muted pc-note">Verde: attuali · Grigio: precedenti. Apri i gruppi per le serie secondarie stimate.</p>':'')+'<p class="muted vol-note">Una serie conta una volta nel totale. Il coinvolgimento secondario è stimato dal tipo di esercizio e non si somma al totale; esclusi cardio e riscaldamento indicato.</p>' +
      (rows ? '<div class="vol-balance-list">' + rows + '</div>' : '<p class="muted">Nessuna serie valida nello storico degli ultimi 14 giorni.</p>') +
      (compact ? '<button class="ghost" type="button" data-action="charts">Dettaglio nei progressi ›</button>' : '') + '</article>';
  }

  function renderSessionSummaryGridHtml(summary, prs, durationMin, syncFlags) {
    var durText = durationMin && durationMin > 0 ? (durationMin + " min") : "—";
    var prCount = Array.isArray(prs) ? prs.length : 0;
    var hasDelta = summary && Number.isFinite(summary.delta);
    var deltaText = hasDelta ? (summary.delta > 0 ? "+" : "") + Math.round(summary.delta) + " kg" : "";
    var flags = syncFlags || {};
    var chips = '<div class="sync-chips">' +
      '<span class="sync-chip' + (flags.queued ? ' is-pending' : '') + '">' + (flags.queued ? 'Foglio in coda' : 'Foglio Log ✓') + '</span>' +
      (flags.calendar ? '<span class="sync-chip">Calendario configurato</span>' : '') +
      (flags.health ? '<span class="sync-chip">Health Connect disponibile</span>' : '') +
      '</div>';
    return '<div class="session-summary-grid">' +
      '<div class="session-kpi"><span>Durata</span><b>' + escHtml(durText) + '</b></div>' +
      '<div class="session-kpi"><span>Tonnellaggio</span><b>' + escHtml(String(Math.round((summary && summary.tonnage) || 0))) + ' kg' + (!flags.queued && deltaText ? ' (' + escHtml(deltaText) + ')' : '') + '</b></div>' +
      '<div class="session-kpi"><span>Serie completate</span><b>' + escHtml(String((summary && summary.sets) || 0)) + '</b></div>' +
      '<div class="session-kpi"><span>Nuovi PR</span><b>' + (flags.queued ? 'In attesa' : prCount > 0 ? ('🏆 ' + prCount) : '0') + '</b></div>' +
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


  /* Coach Insights in assets/coach.js (split passo 3) */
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
    {version:"v3.53.22",date:"2 gennaio 2027",title:"Lettura cardiaca affidabile",items:["Letture cardiache parziali e non disponibili indicate esplicitamente; le misure già lette non vengono presentate come complete.","Media e massimo nei riepiloghi condivisi solo con lettura completa riferita alla sessione.","Con Android 1.0.66: paginazione Health Connect verificabile; conteggio passi corretto della 1.0.65 incluso."]},
    {version:"v3.53.21",date:"1 gennaio 2027",title:"Passi Health Connect",items:["Il totale giornaliero verificato ha la precedenza anche quando è zero.", "Con Android 1.0.65 lo storico usa l'aggregazione di Health Connect senza sommare due volte telefono e orologio. I giorni non leggibili restano distinti dai giorni con zero passi."]},
    {version:"v3.53.20",date:"30 dicembre 2026",title:"Aggiornamenti e dati di oggi",items:["L’app segnala una versione già aggiornata solo quando il controllo è riuscito. In assenza di verifica propone un nuovo controllo.","I passi, le calorie e la distanza di Health Connect non vengono presentati come dati di oggi dopo il cambio del giorno. Peso e storico restano disponibili."]},
    {version:"v3.53.19",date:"29 dicembre 2026",title:"Sincronizzazione affidabile",items:["Ogni scelta sul pasto mantiene un ID univoco anche nei tentativi successivi.","Una modifica superata da una scelta più recente non esporta dati obsoleti.","Le modifiche alle sessioni sono confermate solo dopo verifica degli ID e dei valori effettivi."]},
    {version:"v3.53.18",date:"29 dicembre 2026",title:"Foto e video affidabili",items:["Le foto vengono confermate soltanto dopo il salvataggio o la rimozione effettiva.","Il risultato del salvataggio video resta associato all’esercizio originale e non sovrascrive le modifiche successive.","I link offline vengono dichiarati in attesa soltanto quando la coda è stata salvata."]},
    {version:"v3.53.17",date:"28 dicembre 2026",title:"Guida esercizi",items:["Dimostrazioni animate originali con riproduzione, pausa e fasi manuali.","Mappa muscolare, tecnica e collegamento dalla modalità Focus.","Guide disponibili offline; carichi, serie, recuperi e media personali invariati."]},
    {version:"v3.53.16",date:"24 dicembre 2026",title:"Invio e sincronizzazione",items:["Invia mostra lo stato del tentativo e il motivo dell’attesa.","Gli invii non confermati restano conservati e riprovabili.","Compatibilità con le date e i valori dei pasti restituiti dal foglio."]},
    {version:"v3.53.15",date:"24 dicembre 2026",title:"Pasti: conferma affidabile",items:["Le spunte dei pasti cambiano soltanto dopo la conferma del server.","Offline: richiesta in attesa, non conteggiata come confermata.","Health Connect riceve solo modifiche confermate; gli errori non alterano la spunta."]},
    {version:"v3.53.14",date:"23 dicembre 2026",title:"Palestra Focus",items:["Serie: carico e ripetizioni più leggibili, pulsante Fatto sempre raggiungibile.","Dischi: illustrazione della combinazione calcolata dopo conferma del bilanciere libero.","Recupero: anello del tempo reale e prossima serie, con regolazioni e salto del timer.","Record: traguardo di carico da storico confermato a parità di ripetizioni."]},
    {version:"v3.53.13",date:"23 dicembre 2026",title:"Un Coach collegato a tutta l’app",items:["Oggi: frequenza registrata e prossimi giorni del programma impostato nei promemoria.","Allenati e Progressi: storico per gruppi muscolari e indicatori coerenti con l’obiettivo; confronto dei carichi solo omogeneo.","Diario: confronto tra giorni registrati e giorni del piano; Peso e dieta: contesto dell’obiettivo e andamento delle pesate.","Nessun cambio automatico a schede, carichi, promemoria, calendario o dieta."]},
    {version:"v3.53.12",date:"23 dicembre 2026",title:"Profilo allenamento e Coach su misura",items:["Profilo facoltativo di quattro domande: obiettivo, esperienza, frequenza e attrezzi. Modificabile o cancellabile in Altro; resta solo sul dispositivo.","Il Coach presenta lo storico e i dati disponibili in base alle preferenze, senza modificare automaticamente schede o carichi.","Le alternative dello stesso movimento con attrezzi dichiarati disponibili vengono evidenziate per prime; le altre rimangono selezionabili."]},
    {version:"v3.53.11",date:"23 dicembre 2026",title:"Piano B e dischi del bilanciere",items:["Salva un’alternativa per scheda ed esercizio: resta una scelta locale e puoi usarla con un tocco senza ereditare i carichi precedenti.","Calcola i dischi per lato solo per bilanciere libero: per nomi ambigui (come Panca piana) conferma tu l’attrezzo, poi indica barra e dischi disponibili. Il risultato non cambia i kg della serie.","Opzioni secondarie raggruppate e alternative in righe leggibili; accesso anche dall’allenamento guidato."]},
    {version:"v3.53.10",date:"22 dicembre 2026",title:"Carichi interattivi in Progressi",items:["Scegli esercizio e scheda e tocca una colonna per leggere i carichi e le serie realmente registrate.","Il confronto riguarda solo sessioni complete della stessa variante, scheda e ripetizioni, senza riscaldamento o date ambigue.","Apri la sessione selezionata direttamente nel Diario; controlli utilizzabili da tastiera e animazione disattivata con movimento ridotto."]},
    {version:"v3.53.9",date:"22 dicembre 2026",title:"Varianti e progressi per esercizio",items:["Sostituzioni limitate a movimenti riconoscibili, con carichi da impostare e serie confermate protette.","Storico dal singolo esercizio: confronto serie per serie solo con la stessa variante, scheda e ripetizioni.","Etichette attrezzo e muscoli coinvolti quando riconoscibili, senza dipendenze da Hevy.","Statistiche PostHog facoltative: disattivate inizialmente, attivabili in Altro e senza dati degli allenamenti."]},
    {version:"v3.53.8",date:"22 dicembre 2026",title:"Conferme sicure e grafica uniforme",items:["Le conferme dal blocco schermo restano disponibili fino al salvataggio verificato della bozza, anche quando si riapre offline.","Palette lime coerente per navigazione, azioni e impostazioni; Progressi e Diario più leggibili anche con testo grande."]},
    {version:"v3.53.7",date:"21 dicembre 2026",title:"Riprendi da dove eri rimasto",items:["Dopo la riapertura, Riprendi allenamento va alla prima serie ancora da fare, saltando esercizi completati, saltati e in coda.","Apri Diario e Continua la sessione sono subito sotto l’esito del salvataggio.","Su Android 1.0.53, Serie fatta è disponibile prima della conferma; durante il recupero resta il timer."]},
    {version:"v3.53.6",date:"21 dicembre 2026",title:"Allenamento guidato più leggibile",items:["Serie in corso e timer di recupero più visibili, con indicazione della prossima serie.","Oggi mostra l’azione utile: inizia, riprendi, concludi o apri il Diario.","Riepilogo con stato di sincronizzazione distinto e sezioni Progressi, Dieta e Altro più semplici."]},
    {version:"v3.53.5",date:"19 dicembre 2026",title:"Oggi, l’allenamento a colpo d’occhio",items:["Il primo esercizio da svolgere è visibile prima di aprire la scheda.","Etichette più leggibili nella barra; il Coach raggruppa i dettagli quando mancano dati."]},
    {version:"v3.53.4",date:"19 dicembre 2026",title:"Palestra web più accessibile",items:["Migliorato il contrasto di etichette e comandi di allenamento nei temi chiaro e scuro.","Controlli più chiari per lettori di schermo e navigazione da tastiera nel calendario. Cronometro e salvataggi invariati."]},
    {version:"v3.53.3",date:"19 dicembre 2026",title:"Cronometro allenamento",items:["Avvio dall’allenamento o dalla modalità guidata, durata visibile durante la sessione.","Durata cronometrata conservata al salvataggio finale, anche in coda offline."]},
    {version:"v3.53.2",date:"18 dicembre 2026",title:"Allenamento guidato più accessibile",items:["Navigazione da tastiera e focus preservato nella modalità guidata.","Comandi più leggibili, controlli con etichette e schermata ottimizzata per display piccoli."]},
    {version:"v3.53.1",date:"18 dicembre 2026",title:"Progressi più fluidi",items:["Feedback visivo discreto alla conferma di una serie e al salvataggio riuscito.","Animazioni disattivate con movimento ridotto; niente celebrazioni prima della conferma del diario."]},
    {version:"v3.53.0",date:"18 dicembre 2026",title:"Allenati con più continuità",items:["Riepilogo settimanale in Smart Coach con progressi, stalli e proposte motivate dai dati disponibili.","Allenamento guidato con avanzamento tra le serie, recupero e azioni Android legate alla serie corretta.","La sincronizzazione conserva i salvataggi in attesa di conferma e riconosce le richieste ripetute."]},
    {version:"v3.52.4",date:"18 dicembre 2026",title:"Aggiornamenti e identità coordinati",items:["Schermata aggiornamento con versioni Android e Web, stato e Novità.","Changelog con accento lime, widget con Sollevatore e titoli coordinati nelle notifiche non promosse.","Allenamenti, dati, timer, canali e sincronizzazione invariati."]},
    {version:"v3.52.3",date:"18 dicembre 2026",title:"Nuova identità Palestra",items:["Nuova icona del sollevatore verde lime su fondo nero.","Icone Android, web e intestazione coordinate.","Icona adattiva e supporto al tema Android."]},
    {version:"v3.52.2",date:"18 dicembre 2026",title:"Sincronizzazione allenamenti offline",items:["Health Connect usa serie e tonnellaggio effettivamente registrati anche dopo la riconnessione.","Il calendario riceve i dettagli delle serie realmente registrate.","Identificativi Health Connect distinti per allenamenti osservati nello stesso giorno."]},
    {version:"v3.52.1",date:"17 dicembre 2026",title:"Smart Coach nei Progressi",items:["Confronti omogenei delle ultime due sessioni per scheda.","Riepilogo degli esercizi in salita, stabili e in calo; dettaglio a un tocco.","Collegamenti a diario, record, grafici e Allenati."]},
    {version:"v3.52.0",date:"17 dicembre 2026",title:"Progressi ridisegnati",items:["Panoramica dei volumi e confronto per scheda.","Diario compatto, settimane comprimibili e ricerca unica.","Esportazioni raccolte in un menu; record con tipologia visibile."]},
    {version:"v3.51.0",date:"17 dicembre 2026",title:"Allenamento e analisi più pratici",items:["Confronti visuali e calendario con giorni e schede.","Serie compatte, RIR espandibile, volume confermato distinto da quello previsto.","Cronometro sessione, recuperi per esercizio e navigazione rapida."]},
    {version:"v3.50.0",date:"17 dicembre 2026",title:"Oggi e Allenati più semplici",items:["Coach unico con dati salute espliciti, serie per giornata attiva e confronto grafico.","Più confronti tra esercizi, date italiane e motivazioni delle proposte.","Allenati senza dashboard duplicata: esercizi, timer, Focus e salvataggio subito accessibili."]},
    {version:"v3.49.0",date:"17 dicembre 2026",title:"Coach personale e dati verificabili",items:["Durata allenamenti ricostruita dalle serie e orari disponibili.","Volume per gruppo muscolare e confronti tra esercizi omogenei.","Progressione dei carichi basata su due sessioni comparabili.","Recupero con dati datati, senza punteggi inventati.","Bilancio energetico distinto dai pasti realmente registrati."]},
    {version:"v3.48.0",date:"16 dicembre 2026",title:"Bilancio calorico e calendario annuale",items:["Hotfix Android 1.0.38: durata ricostruita dalle serie, pesi/circuito/cardio separati; sessioni generiche senza calorie escluse.","Separazione piano e pasti confermati, calorie watch senza doppio conteggio.","Calendario annuale e mappa muscolare basata sulle serie registrate.","Sincronizzazione multifinestra."]},
    {
      version: "v3.47.1",
      date: "16 dicembre 2026",
      title: "Sincronizzazione tra finestre",
      items: ["Le finestre compatibili coordinano gli invii attraverso un lock condiviso e rileggono la coda prima di inviarla."]
    },
    {
      version: "v3.47.0",
      date: "16 dicembre 2026",
      title: "Oggi, progressi e salvataggi più robusti",
      items: ["Dashboard Oggi con attività e volume muscolare.", "Progressi raggruppati in Diario, Grafici, Record e Livello.", "Bozze per data e coda offline protetta durante la sincronizzazione."]
    }, {
      version: "v3.46.1",
      date: "Oggi",
      items: [
        "Widget: la riga del bilancio dice «Bilancio oggi», e il riquadro non taglia più il livello quando è basso."
      ]
    },
    {
      version: "v3.46.0",
      date: "Oggi",
      items: [
        "Il widget in home mostra il bilancio di oggi fino a quest’ora, con il colore dell’obiettivo. Un tocco apre Peso e dieta."
      ]
    },
    {
      version: "v3.45.1",
      date: "Oggi",
      items: [
        "In Impostazioni, Corpo e bilancio: Uomo, Donna, Riposo e Obiettivo si vedono quando li tocchi. Età, altezza e kcal del giorno restano salvate."
      ]
    },
    {
      version: "v3.45.0",
      date: "Oggi",
      items: [
        "Bilancio più aderente: sgarro o pasto saltato sul piano, riposo con Mifflin-St Jeor, stime MET al netto del riposo, grafico del periodo, obiettivo definizione/mantenimento/massa e un ± sull’incertezza. Il confronto con le pesate dice se la stima è alta o bassa."
      ]
    },
    {
      version: "v3.44.0",
      date: "Oggi",
      items: [
        "Bilancio calorie: mangiate del piano, bruciate e surplus o deficit. Gli allenamenti registrati in Palestra contano sempre; se la stessa sessione è anche sul watch, la conto una volta e uso le kcal misurate. Settimana, mese e un periodo a scelta, con la media al giorno. I giorni senza piano non contano come zero."
      ]
    },
    {
      version: "v3.43.0",
      date: "Oggi",
      items: [
        "Dieta senza spunte: via «Segna fatto» e la card macro degli spuntati. Ora vedi subito totale del giorno in evidenza, scorciatoie Oggi/Domani, kcal di ogni giorno della settimana, pasti e grammi. Il caricamento del nuovo piano PDF è in «Gestisci piano», in fondo."
      ]
    },
    {
      version: "v3.42.1",
      date: "Oggi",
      items: [
        "Niente più avviso rosso se il controllo aggiornamenti fallisce per un momento di rete instabile durante l’allenamento."
      ]
    },
    {
      version: "v3.42.0",
      date: "Oggi",
      items: [
        "Report per il trainer: da Storico e Riepilogo puoi condividere o salvare un PDF con gli esercizi di ogni scheda, i carichi dell’ultima sessione, il record e l’andamento delle ultime settimane."
      ]
    },
    {
      version: "v3.41.0",
      date: "Oggi",
      items: [
        "Impostazioni riordinate: aggiornamento app per primo, poi Allenamento, Promemoria, Collegamenti, Telefono e Aspetto, ogni gruppo con la sua intestazione. Niente è stato rimosso."
      ]
    },
    {
      version: "v3.40.1",
      date: "Oggi",
      items: [
        "Impostazioni stabili: niente più refresh multipli all'apertura e niente salti di scroll quando cambi un'impostazione, resti sul controllo che stavi usando."
      ]
    },
    {
      version: "v3.40.0",
      date: "Oggi",
      items: [
        "Niente più scroll a cercare il prossimo esercizio: uscendo dalla modalità Focus la lista si posiziona da sola sul prossimo esercizio da fare, evidenziato.",
        "A esercizio completato in Focus compare il pulsante Prossimo esercizio, che salta diretto al successivo da fare.",
        "Tornando dalla scheda Come si fa ritrovi la lista dove l'avevi lasciata."
      ]
    },
    {
      version: "v3.39.1",
      date: "Oggi",
      items: [
        "Sicurezza: rimosso il link diretto al foglio dalla schermata di benvenuto. La configurazione resta con Incolla dagli appunti o link a mano."
      ]
    },
    {
      version: "v3.39.0",
      date: "Oggi",
      items: [
        "Home più snella: tile con i numeri, Coach Insight con il solo verdetto, card Focus di oggi con il consiglio sul carico. Dettagli salute e recupero espandibili.",
        "Prontezza unificata: tile, Coach e Focus leggono lo stesso calcolo (prima il punteggio semaforo veniva letto come voto su 100)."
      ]
    },
    {
      version: "v3.38.0",
      date: "Oggi",
      items: [
        "Refactor modulare: data layer (sincronizzazione e coda offline) estratto in assets/data.js (split passo 4), comportamento invariato."
      ]
    },
    {
      version: "v3.37.0",
      date: "Oggi",
      items: [
        "Refactor modulare: Coach Insights estratto in assets/coach.js (split passo 3), comportamento invariato."
      ]
    },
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
        (rel.title ? '<p class="m3-cl-title">' + escHtml(rel.title) + '</p>' : '') + '<ul>' + rel.items.map(function (it) { return '<li>' + escHtml(it) + '</li>'; }).join("") + '</ul>' +
      '</div>';
    }).join("");
    var wrap = document.createElement("div");
    wrap.id = "palChangelogModal";
    wrap.className = "m3-cl-backdrop";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = '<div class="m3-cl-sheet">' +
      '<div class="m3-cl-top"><span class="m3-sparkle">✦</span><h3>Novità</h3><span class="m3-cl-pill">' + escHtml(ver) + '</span></div>' +
      '<div class="m3-cl-body">' + bodyHtml + '</div>' +
      '<button type="button" class="primary m3-cl-close">Chiudi</button>' +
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

  // Compatibility: the exercise UI now uses the single, history-aware progression policy.
  function suggestNextLoad() { return null; }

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

  // Local movement families and variants, authored for Palestra. They are
  // intentionally not an external catalogue and are not exercise identities.
  var MOVEMENT_FAMILIES = [
    {key:"incline",re:/incline[ -]?(bench|press|chest)|panca inclinata|chest press inclinat/i, alternatives:["Panca inclinata manubri","Panca inclinata bilanciere","Chest press inclinata"]},
    {key:"decline",re:/decline|panca declinata/i, alternatives:["Panca declinata manubri","Panca declinata bilanciere"]},
    {key:"horizontal",re:/panca piana|bench[ -]?press|chest[ -]?press/i,alternatives:["Panca piana manubri","Chest Press","Panca piana bilanciere"]},
    {key:"fly",re:/croci|chest[ -]?fly|pec[ -]?deck|butterfly/i,alternatives:["Croci ai cavi","Croci manubri","Pec Deck"]},
    {key:"vertical-pull",re:/lat[ -]?(machine|pull)|trazion|pull[ -]?up|chin[ -]?up/i,alternatives:["Lat Machine","Lat machine presa neutra","Lat machine presa larga"]},
    {key:"row",re:/remat|\brow\b|pulley/i,alternatives:["Pulley basso","Rematore manubrio","Rematore macchina"]},
    {key:"knee-flex",re:/leg[ -]?curl|curl femoral/i,alternatives:["Leg Curl seduto","Leg Curl sdraiato","Leg Curl in piedi"]},
    {key:"knee-extension",re:/leg[ -]?extension|estension[ei] gamb/i,alternatives:["Leg Extension","Leg Extension unilaterale"]},
    {key:"squat-press",re:/leg press|pressa|squat|affond|lunge|bulgar/i,alternatives:["Leg Press","Hack Squat","Bulgarian Split Squat"]},
    {key:"hip-hinge",re:/rdl|stacco rumeno|romanian deadlift/i,alternatives:["Stacco rumeno bilanciere","Stacco rumeno manubri"]},
    {key:"shoulder-press",re:/shoulder[ -]?press|military|lento avanti|arnold|overhead[ -]?press|\bohp\b/i,alternatives:["Shoulder Press macchina","Lento avanti manubri","Lento avanti bilanciere"]},
    {key:"side-raise",re:/alzate laterali|lateral[ -]?raise/i,alternatives:["Alzate laterali cavi","Alzate laterali manubri"]},
    {key:"biceps",re:/curl|bicip/i,alternatives:["Curl manubri alternato","Curl ai cavi bassi","Curl panca Scott"]},
    {key:"triceps",re:/push[ -]?down|french|tricip|estensioni sopra la testa/i,alternatives:["Pushdown cavi corda","French Press manubri","Estensioni sopra la testa"]}
  ];

  function exactExerciseName(name) { return String(name || "").trim().toLowerCase().replace(/\s+/g," "); }
  function exerciseProfile(name, muscle) {
    var n=String(name||"");
    // Match rows before incline/panca, because a supported row is not a press.
    var family=(/remat|\brow\b|pulley/i.test(n) ? MOVEMENT_FAMILIES.find(function(x){return x.key==="row";}) :
      MOVEMENT_FAMILIES.find(function(x){return x.re.test(n);}));
    var equipment=/manubr|dumbbell/i.test(n)?"Manubri":
      /bilanc|barbell/i.test(n)?"Bilanciere":
      /cav[io]|cable|pulley/i.test(n)?"Cavi":
      /macchin|machine|pressa|pec[ -]?deck/i.test(n)?"Macchina":
      /corpo libero|bodyweight|piegament|push[ -]?up|plank/i.test(n)?"Corpo libero":"";
    var a=muscleAttribution({name:n,muscle:muscle||""});
    return {primary:a.primary,secondary:a.secondary,equipment:equipment,family:family?family.key:""};
  }

  function suggestExerciseSubstitutes(name, muscle) {
    var p=exerciseProfile(name,muscle), f=MOVEMENT_FAMILIES.find(function(x){return x.key===p.family;});
    if(!f || !p.primary || p.primary==="Non classificato" || p.equipment==="Corpo libero") return [];
    var low=exactExerciseName(name);
    return f.alternatives.filter(function(cand){
      var cp=exerciseProfile(cand);
      return exactExerciseName(cand)!==low&&cp.family===f.key&&cp.primary===p.primary;
    }).slice(0,3);
  }

  function canSubstituteExercise(ex) {
    return !!(ex && !ex.skipped && !/^(cardio|bodyweight|circuit)$/i.test(ex.kind||"") &&
      Array.isArray(ex.sets) && ex.sets.length && !ex.sets.some(function(s){return !s||s.done||s.saved||s.queued;}));
  }

  // Explicit, local equipment only. A title such as "Panca piana" is
  // ambiguous; never assume a bar, machine counterweight or load convention.
  function canCalculateBarbell(ex) {
    var name=String(ex&&ex.name||"");
    return !!(ex && !ex.skipped && !/^(cardio|bodyweight|circuit)$/i.test(ex.kind||"") &&
      /bilanciere|barbell/i.test(name) &&
      !/smith|guidat|multipower|manubr|dumbbell|macchin|machine|cav[io]|cable|corpo libero|bodyweight/i.test(name));
  }

  function barbellCalculatorMode(ex) {
    if(canCalculateBarbell(ex))return "explicit";
    if(!ex||ex.skipped||/^(cardio|bodyweight|circuit)$/i.test(ex.kind||""))return "none";
    // Existing plans may name the movement but omit its equipment. Offer a
    // confirmation only for recognizable names; never classify their equipment.
    var n=exactExerciseName(ex.name);
    return /^(panca (piana|inclinata|declinata)|bench[ -]press|incline bench[ -]press|decline bench[ -]press|squat|back squat|front squat|stacco( da terra| rumeno)?|deadlift|romanian deadlift|military press|lento avanti)$/.test(n)?"confirm":"none";
  }

  function plateKgCents(value, max) {
    var raw=String(value==null?"":value).trim();
    if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))return null;
    var n=Number(raw.replace(",","."));
    return n>0&&n<=max?Math.round(n*100):null;
  }

  // Bounded subset sum over the actual declared inventory for ONE side.
  // All arithmetic is integer hundredths of kg; each disk is used once.
  function calculateBarbellPlates(target, bar, inventory) {
    var t=plateKgCents(target,1000), b=plateKgCents(bar,100), raw=String(inventory==null?"":inventory).trim();
    if(t==null||b==null||t<b||!raw)return {status:"invalid"};
    var items=raw==="0"?[]:raw.split(";").map(function(v){return plateKgCents(v,50);});
    if(items.length>24||items.some(function(v){return v==null;}))return {status:"invalid"};
    items.sort(function(a,b){return b-a;});
    var reachable=new Map([[0,[]]]);
    items.forEach(function(weight){
      Array.from(reachable.entries()).forEach(function(entry){
        var sum=entry[0]+weight, choice=entry[1], prev=reachable.get(sum);
        if(!prev||prev.length>choice.length+1)reachable.set(sum,choice.concat(weight));
      });
    });
    var best=0;
    reachable.forEach(function(_,sum){
      var delta=Math.abs(b+sum*2-t), current=Math.abs(b+best*2-t);
      if(delta<current||(delta===current&&sum<best))best=sum;
    });
    return {status:b+best*2===t?"exact":"nearest",totalKg:(b+best*2)/100,plates:reachable.get(best).map(function(v){return v/100;})};
  }

  function renderBarbellCalculatorHtml(ex,set,idx,setIdx,prefix,prefs) {
    var mode=barbellCalculatorMode(ex);
    if(mode==="none"||!set||set.done||set.saved||set.queued)return "";
    prefs=prefs||{};
    var id=prefix+"-plates-"+idx+"-"+setIdx;
    var confirm=mode==="confirm";
    return '<details class="plate-calculator" data-keep-open="'+escHtml(id)+'"><summary>Dischi'+(confirm?' (bilanciere libero)':'')+' · serie '+(setIdx+1)+'</summary>'+
      '<div class="plate-calculator-body"><p class="muted">Solo bilanciere libero: il carico della serie deve comprendere la barra. Usa dischi disponibili in coppia.</p>'+
      (confirm?'<label class="plate-confirm" for="'+id+'-confirm"><input type="checkbox" id="'+id+'-confirm" data-plate-confirm>Sto usando un bilanciere libero; i kg della serie comprendono la barra.</label>':'')+
      '<label for="'+id+'-bar">Peso bilanciere (kg)</label><input id="'+id+'-bar" data-plate-value="bar" inputmode="decimal" maxlength="6" placeholder="Es. 20" value="'+escHtml(prefs.bar||"")+'">'+
      '<label for="'+id+'-stock">Dischi disponibili per lato (kg)</label><input id="'+id+'-stock" data-plate-value="stock" maxlength="180" placeholder="20; 10; 5; 2,5" value="'+escHtml(prefs.stock||"")+'">'+
      '<p class="muted">Separali con ; e ripeti i pesi se hai più dischi. 0 se hai solo la barra.</p>'+
      '<button class="secondary" type="button" data-action="calculate-plates" data-ex="'+idx+'" data-set="'+setIdx+'" data-client-id="'+escHtml(set.clientId||"")+'"'+(confirm?' disabled':'')+'>Calcola dischi</button>'+
      '<div class="plate-result" role="status" aria-live="polite"></div></div></details>';
  }

  function renderPreferredExerciseBackupHtml(ex,idx,name) {
    if(!name||!canSubstituteExercise(ex))return "";
    return '<div class="exercise-backup"><p><span class="backup-tag">Piano B salvato</span><strong>'+escHtml(name)+'</strong></p>'+
      '<button class="secondary" type="button" data-action="apply-backup" data-ex="'+idx+'" data-name="'+escHtml(name)+'" data-original="'+escHtml(ex.name)+'" data-client-id="'+escHtml(ex.sets[0].clientId||"")+'" aria-label="Usa alternativa: '+escHtml(name)+'">Usa alternativa</button></div>';
  }

  function exerciseBackupKey(code,ex) {
    return JSON.stringify([String(code||""),exactExerciseName(ex&&ex.name),exactExerciseName(ex&&ex.muscle),String(ex&&ex.kind||"")]);
  }

  function preferredExerciseBackup(prefs,code,ex) {
    if(!prefs||!canSubstituteExercise(ex))return "";
    var candidate=prefs[exerciseBackupKey(code,ex)];
    return suggestExerciseSubstitutes(ex.name,ex.muscle).indexOf(candidate)>=0?candidate:"";
  }

  function prepareExerciseSubstitution(ex, name, createId) {
    if(!canSubstituteExercise(ex)||typeof createId!=="function"||
       suggestExerciseSubstitutes(ex.name,ex.muscle).indexOf(name)<0) return null;
    var usable=ex.sets.filter(function(s){return !s.warmup&&!/riscaldamento|warm[ -]?up/i.test(String(s.note||""));});
    if(!usable.length)return null;
    var next=Object.assign({},ex);
    next.name=name; next._showSub=false; next.source="variant";
    next.lastDate="";next.lastLine="";next.prevDate="";next.lastSets=[];next.prevSets=[];next.hint="";
    next.progression=null;delete next._deloadOrig;
    next.sets=usable.map(function(s){return {clientId:createId(),reps:s.reps==null?"":s.reps,kg:"",rir:"",note:"",done:false,saved:false,savedId:"",queued:false};});
    next.targetSets=next.sets.map(function(s){return {reps:s.reps,kg:"",rir:"",note:""};});
    return next;
  }

  // The comparison is independent of historical aggregate PRs: exact variant,
  // separate days and equal rep prescriptions, excluding warm-up and pending sets.
  function compareExerciseSeries(sessions,name,todayIso) {
    var rows=[], key=exactExerciseName(name);
    (Array.isArray(sessions)?sessions:[]).forEach(function(sess){
      if(!sess||!sess.date||daysBetweenIso(sess.date,todayIso)==null||daysBetweenIso(sess.date,todayIso)<0)return;
      var matches=(sess.items||sess.exercises||[]).filter(function(ex){return ex&&exactExerciseName(ex.name)===key;});
      if(!matches.length)return;
      var ex=matches[0], done=[], ids=Object.create(null), valid=matches.length===1&&!sess.partial&&sess.complete!==false&&!sess.skipped&&!ex.skipped&&Array.isArray(ex.sets);
      (Array.isArray(ex.sets)?ex.sets:[]).forEach(function(st){
        if(st&&(st.warmup||/riscaldamento|warm[ -]?up/i.test(String(st.note||""))))return;
        if(!isVolumeSet(st)){valid=false;return;}
        var kg=toNum(st.kg), reps=toNum(st.reps), id=st.id||st.savedId||st.clientId;
        if(!(kg>0)||!(reps>0)||reps%1!==0||(id&&ids[id])){valid=false;return;}
        if(id)ids[id]=true;
        done.push({kg:kg,reps:reps});
      });
      rows.push({date:sess.date,code:String(sess.code||""),sets:done,valid:valid&&done.length>0});
    });
    rows.sort(function(a,b){return b.date.localeCompare(a.date);});
    var bad={comparable:false,rows:[],reason:"Servono due sessioni complete della stessa variante, scheda, serie e ripetizioni."};
    if(rows.length<2||!rows[0].valid||!rows[1].valid||rows[0].date===rows[1].date||
       (rows[2]&&rows[1].date===rows[2].date)||rows[0].code!==rows[1].code||rows[0].sets.length!==rows[1].sets.length)return bad;
    if(rows[0].sets.some(function(st,i){return st.reps!==rows[1].sets[i].reps;}))return bad;
    return {comparable:true,latestDate:rows[0].date,previousDate:rows[1].date,rows:rows[0].sets.map(function(st,i){
      var old=rows[1].sets[i];return {serie:i+1,reps:st.reps,previous:old.kg,latest:st.kg,delta:Math.round((st.kg-old.kg)*100)/100};
    })};
  }

  function renderExerciseSeriesComparisonHtml(cmp) {
    var heading='<article class="card exercise-series-comparison"><h3>Confronto serie per serie</h3>';
    if(!cmp||!cmp.comparable)return heading+'<p class="muted">'+escHtml(cmp&&cmp.reason||"Confronto non disponibile.")+'</p></article>';
    function dateIt(date){return date.slice(8,10)+"/"+date.slice(5,7)+"/"+date.slice(0,4);}
    return heading+'<p class="muted">'+escHtml(dateIt(cmp.previousDate))+' → '+escHtml(dateIt(cmp.latestDate))+' · Stessa variante, serie e ripetizioni.</p>'+
      '<div class="exercise-series-rows">'+cmp.rows.map(function(r){
        return '<div class="exercise-series-row"><strong>Serie '+r.serie+' · '+r.reps+' rip.</strong><span>'+escHtml(fmtNum(r.previous))+' → '+escHtml(fmtNum(r.latest))+' kg</span><b class="'+(r.delta>0?"up":r.delta<0?"down":"")+'">'+(r.delta>0?"+":"")+escHtml(fmtNum(r.delta))+' kg</b></div>';
      }).join("")+'</div></article>';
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

  // Legacy compatibility: a physiological inference or 12-week forecast cannot
  // be inferred from aggregate logs. The new coach shows dated evidence instead.
  function computeRecoveryPerformanceCorrelation() { return { score:null, verdict:"Correlazione non calcolabile da questi dati." }; }
  function renderRecoveryCorrelationCardHtml() { return ""; }
  function project1RM12Weeks() { return []; }
  function render1RMProjectionCardHtml() { return ""; }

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

  function buildPersonalCoach(options) {
    var o = options || {}, data = o.data || {}, today = o.today || data.today || "";
    var entries = muscleVolumeEntries(data.recent || [],today,o.lookup);
    return coach.buildPersonalCoach(Object.assign({},o,{today:today,entries:entries,
      groups:computeWeeklyMuscleVolume(data.recent || [],today,o.lookup),
      recovery:o.recovery || coach.buildRecoverySignals(o.health,today,entries)}));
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
    muscleAttribution: muscleAttribution,
    muscleVolumeEntries: muscleVolumeEntries,
    computeWeeklyMuscleVolume: computeWeeklyMuscleVolume,
    hasWarmupSets: hasWarmupSets,
    generateWarmupSets: generateWarmupSets,
    computeMuscleRecoveryMap: computeMuscleRecoveryMap,
    renderBodyHeatmapHtml: renderBodyHeatmapHtml,
    parseVoiceSet: parseVoiceSet,
    buildCoachBriefing: coach.buildCoachBriefing,
    buildPersonalCoach: buildPersonalCoach,
    renderPersonalCoachHtml: coach.renderPersonalCoachHtml,
    renderEditorCoachHtml: coach.renderEditorCoachHtml,
    renderFocusOverlayHtml: renderFocusOverlayHtml,
    focusRestDisplay: focusRestDisplay,
    renderPlateDiagramHtml: renderPlateDiagramHtml,
    confirmedFocusRecord: confirmedFocusRecord,
    renderFocusRecordHtml: renderFocusRecordHtml,
    guidedProgress: guidedProgress,
    guidedTargetAfterDone: guidedTargetAfterDone,
    guidedConfirmAllowed: guidedConfirmAllowed,
    exerciseHasPendingSet: exerciseHasPendingSet,
    nextIncompleteExerciseIndex: nextIncompleteExerciseIndex,
    settingsRefreshDue: settingsRefreshDue,
    visibleAnchorIndex: visibleAnchorIndex,
    bindModernInteractions: bindModernInteractions,
    liveSetComparison: liveSetComparison,
    renderUpdateBannerHtml: renderUpdateBannerHtml,
    renderReadinessCardHtml: renderReadinessCardHtml,
    renderMuscleVolumeHtml: renderMuscleVolumeHtml,
    renderSessionSummaryGridHtml: renderSessionSummaryGridHtml,
    prepareShareCardData: prepareShareCardData,
    renderShareCardDataUrl: renderShareCardDataUrl,
    buildTriangulatedInsights: coach.buildTriangulatedInsights,
    renderHealthCoachHeroHtml: coach.renderHealthCoachHeroHtml,
    renderRecoveryIndicatorsHtml: coach.renderRecoveryIndicatorsHtml,
    renderContextualInsightHtml: coach.renderContextualInsightHtml,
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
    exerciseProfile: exerciseProfile,
    canSubstituteExercise: canSubstituteExercise,
    canCalculateBarbell: canCalculateBarbell,
    barbellCalculatorMode: barbellCalculatorMode,
    renderBarbellCalculatorHtml: renderBarbellCalculatorHtml,
    renderPreferredExerciseBackupHtml: renderPreferredExerciseBackupHtml,
    calculateBarbellPlates: calculateBarbellPlates,
    exerciseBackupKey: exerciseBackupKey,
    preferredExerciseBackup: preferredExerciseBackup,
    prepareExerciseSubstitution: prepareExerciseSubstitution,
    compareExerciseSeries: compareExerciseSeries,
    renderExerciseSeriesComparisonHtml: renderExerciseSeriesComparisonHtml,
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
