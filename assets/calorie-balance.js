/* Bilancio calorie: giorno, settimana, mese e periodo libero.
   UMD: browser (window.PalestraCalorieBalance) + test Node.
   Gli allenamenti registrati in Palestra contano sempre.
   Si fondono con Health Connect solo se la stessa sessione ha orari sovrapposti:
   una volta sola, etichetta Palestra, kcal del watch se ci sono. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PalestraCalorieBalance = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var WEEKDAYS = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
  var WEEK_PREFIX = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
  var MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  var MAX_DAYS = 400;
  var MET_BY_TYPE = {
    Corsa: 9.5,
    "Tapis roulant": 9,
    Camminata: 3.5,
    Bici: 7,
    Cyclette: 6.5,
    Forza: 5.5,
    Pesi: 5.5,
    HIIT: 8,
    Ellittica: 5,
    Vogatore: 7,
    Canottaggio: 7,
    Nuoto: 7,
    Escursione: 6,
    Yoga: 2.5,
    Scale: 8,
    Allenamento: 5.5
  };

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function parseIso(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return "";
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
    return m[1] + "-" + m[2] + "-" + m[3];
  }

  function addDays(iso, days) {
    var p = parseIso(iso);
    if (!p) return "";
    var dt = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1, Number(p.slice(8, 10))));
    dt.setUTCDate(dt.getUTCDate() + Number(days) || 0);
    return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
  }

  function utcDowMon(iso) {
    var p = parseIso(iso);
    if (!p) return 0;
    var dt = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1, Number(p.slice(8, 10))));
    var day = dt.getUTCDay();
    return day === 0 ? 6 : day - 1;
  }

  function fold(s) {
    return String(s || "").trim().toLowerCase()
      .replace(/[ìíî]/g, "i").replace(/[èéê]/g, "e").replace(/[àáâ]/g, "a").replace(/[òóô]/g, "o").replace(/[ùúû]/g, "u");
  }

  function weekdayIndexFromName(name) {
    var f = fold(name);
    if (!f) return -1;
    var i;
    for (i = 0; i < 7; i++) {
      if (f.indexOf(WEEKDAYS[i]) === 0 || f.indexOf(WEEK_PREFIX[i]) === 0) return i;
    }
    return -1;
  }

  function dateForWeekday(todayIso, weekdayName) {
    var today = parseIso(todayIso);
    if (!today) return "";
    var idx = weekdayIndexFromName(weekdayName);
    if (idx < 0) return today;
    return addDays(today, idx - utcDowMon(today));
  }

  function enumerateDates(start, end) {
    var a = parseIso(start);
    var b = parseIso(end);
    if (!a || !b || a > b) return [];
    var out = [];
    var cur = a;
    while (cur && cur <= b && out.length < MAX_DAYS) {
      out.push(cur);
      cur = addDays(cur, 1);
    }
    return out;
  }

  function weekBounds(todayIso) {
    var today = parseIso(todayIso);
    if (!today) return { start: "", end: "" };
    var start = addDays(today, -utcDowMon(today));
    return { start: start, end: addDays(start, 6) };
  }

  function monthBounds(todayIso) {
    var today = parseIso(todayIso);
    if (!today) return { start: "", end: "" };
    var y = Number(today.slice(0, 4));
    var mo = Number(today.slice(5, 7));
    var start = y + "-" + pad(mo) + "-01";
    var last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return { start: start, end: y + "-" + pad(mo) + "-" + pad(last) };
  }

  function presetRange(preset, todayIso) {
    var today = parseIso(todayIso);
    if (!today) return { start: "", end: "" };
    if (preset === "30" || preset === "last30") return { start: addDays(today, -29), end: today };
    if (preset === "month") return monthBounds(today);
    if (preset === "week") return weekBounds(today);
    return { start: addDays(today, -6), end: today };
  }

  function itInt(n) {
    var v = Math.round(Number(n));
    if (!isFinite(v)) return "—";
    var neg = v < 0;
    var s = String(Math.abs(v));
    var out = "";
    var i;
    for (i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out += ".";
      out += s.charAt(i);
    }
    return (neg ? "-" : "") + out;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function estimateWorkoutKcal(durationMin, bodyWeightKg, sets, tonnageKg) {
    var durIn = Number(durationMin);
    if (!(durIn > 0) || !isFinite(durIn)) return 0;
    var dur = Math.max(1, Math.min(360, durIn));
    var wIn = Number(bodyWeightKg);
    var weight = (wIn >= 35 && wIn <= 200 && isFinite(wIn)) ? wIn : 75;
    var boost = 0;
    var setN = Number(sets) || 0;
    if (setN > 0) {
      var setsPerMin = setN / dur;
      boost += Math.min(1, Math.max(0, (setsPerMin - 0.25) * 2));
    }
    var ton = Number(tonnageKg);
    if (ton > 0 && isFinite(ton)) {
      var perMin = ton / dur;
      boost += Math.min(0.5, Math.max(0, (perMin - 80) / 240));
    }
    var met = 5 + boost;
    var kcal = Math.round(met * weight * (dur / 60));
    return Math.max(15, Math.min(1800, kcal));
  }

  function cardioKcal(durationMin, bodyWeightKg) {
    var durIn = Number(durationMin);
    if (!(durIn > 0) || !isFinite(durIn)) return 0;
    var dur = Math.max(1, Math.min(360, durIn));
    var wIn = Number(bodyWeightKg);
    var weight = (wIn >= 35 && wIn <= 200 && isFinite(wIn)) ? wIn : 75;
    var kcal = Math.round(6 * weight * (dur / 60));
    return Math.max(15, Math.min(1800, kcal));
  }

  function estimateTypeKcal(type, durationMin, bodyWeightKg) {
    var durIn = Number(durationMin);
    if (!(durIn > 0) || !isFinite(durIn)) return 0;
    var dur = Math.max(1, Math.min(360, durIn));
    var wIn = Number(bodyWeightKg);
    var weight = (wIn >= 35 && wIn <= 200 && isFinite(wIn)) ? wIn : 75;
    var met = MET_BY_TYPE[type] || 5.5;
    var kcal = Math.round(met * weight * (dur / 60));
    return Math.max(15, Math.min(1800, kcal));
  }

  function restingKcal(weightKg, basalPerDay) {
    var basal = Number(basalPerDay);
    if (basal >= 800 && basal <= 4000 && isFinite(basal)) return Math.round(basal);
    var w = Number(weightKg);
    var kg = (w >= 35 && w <= 200 && isFinite(w)) ? w : 75;
    return Math.round(22 * kg);
  }

  function stepsKcal(steps, weightKg) {
    var n = Number(steps);
    if (!(n > 0) || !isFinite(n)) return 0;
    var w = Number(weightKg);
    var kg = (w >= 35 && w <= 200 && isFinite(w)) ? w : 75;
    return Math.round(kg * 0.0005 * n);
  }

  function overlapMs(a0, a1, b0, b1) {
    var start = Math.max(Number(a0) || 0, Number(b0) || 0);
    var end = Math.min(Number(a1) || 0, Number(b1) || 0);
    return end > start ? (end - start) : 0;
  }

  function kcalInWindow(intervals, start, end) {
    if (!(end > start)) return 0;
    var sum = 0;
    var i;
    for (i = 0; i < (intervals || []).length; i++) {
      var iv = intervals[i];
      if (!iv) continue;
      var s = Number(iv.s), e = Number(iv.e), k = Number(iv.k);
      if (!(e > s) || !(k > 0)) continue;
      var ov = overlapMs(start, end, s, e);
      if (ov > 0) sum += k * (ov / (e - s));
    }
    return sum;
  }

  function weightOn(weights, date, healthWeightKg) {
    var best = null;
    var i;
    for (i = 0; i < (weights || []).length; i++) {
      var w = weights[i];
      if (!w || !w.date || String(w.date) > date) continue;
      var kg = Number(String(w.kg).replace(",", "."));
      if (!(kg >= 35 && kg <= 200)) continue;
      if (!best || String(w.date) > best.date) best = { date: String(w.date), kg: kg };
    }
    if (best) return { kg: best.kg, assumed: false };
    var hv = Number(healthWeightKg);
    if (hv >= 35 && hv <= 200) return { kg: hv, assumed: false };
    return { kg: 75, assumed: true };
  }

  function intakeForDate(mealPlan, iso) {
    var days = (mealPlan && mealPlan.days) || [];
    var idx = utcDowMon(iso);
    var i;
    for (i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day || weekdayIndexFromName(day.name) !== idx) continue;
      var k = day.totals && day.totals.kcal;
      var n = Number(k);
      if (k == null || !isFinite(n) || n <= 0) return null;
      return Math.round(n);
    }
    return null;
  }

  function normalizeSession(s) {
    if (!s || !s.date || !parseIso(s.date)) return null;
    var cardio = Number(s.cardioMin) || 0;
    var sets = Number(s.sets) || 0;
    var items = s.items || [];
    var i, j;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      var isCardio = /cardio/i.test(it.name || "");
      var itemSets = it.sets || [];
      if (isCardio) {
        for (j = 0; j < itemSets.length; j++) {
          var r = Number(itemSets[j] && itemSets[j].reps);
          if (r > 0) cardio += r;
        }
      } else if (!Number(s.sets)) {
        sets += itemSets.length;
      }
    }
    return {
      date: parseIso(s.date),
      code: String(s.code || ""),
      sets: sets,
      tonnage: Number(s.tonnage) || 0,
      durationMin: Number(s.durationMin) || 0,
      cardioMin: cardio
    };
  }

  function findPalestraWindow(session, workouts) {
    var code = session.code;
    var only = null;
    var n = 0;
    var i;
    for (i = 0; i < workouts.length; i++) {
      var w = workouts[i];
      if (!w || w.source !== "palestra" || w.date !== session.date) continue;
      n++;
      var id = String(w.id || "");
      if (code && id === "palestra-" + session.date + "-" + code) return w;
      only = w;
    }
    if (!code && n === 1) return only;
    return null;
  }

  function sessionWindow(session, workouts) {
    var win = findPalestraWindow(session, workouts);
    var start = win && Number(win.start) > 0 ? Number(win.start) : 0;
    var end = win && Number(win.end) > start ? Number(win.end) : 0;
    var dur = 0;
    if (session.durationMin > 0 && session.durationMin < 600) dur = session.durationMin;
    else if (win && Number(win.min) > 0) dur = Number(win.min);
    else if (end > start) dur = Math.max(1, Math.round((end - start) / 60000));
    else {
      var fromSets = session.sets > 0 ? Math.max(20, Math.min(150, Math.round(session.sets * 3))) : 0;
      var fromCardio = session.cardioMin > 0 ? Math.max(5, Math.min(180, Math.round(session.cardioMin))) : 0;
      dur = Math.max(fromSets, fromCardio);
    }
    if (!(end > start)) { start = 0; end = 0; }
    return { start: start, end: end, dur: dur, win: win };
  }

  function healthDay(health, date, today) {
    var out = {
      totalWatch: 0,
      activeWatch: 0,
      basal: 0,
      steps: 0,
      active: [],
      workouts: [],
      legacy: false,
      inRead: false
    };
    if (!health || health.error) return out;
    var workouts = health.workouts || [];
    var i;
    for (i = 0; i < workouts.length; i++) {
      if (workouts[i] && workouts[i].date === date) out.workouts.push(workouts[i]);
    }
    if (Array.isArray(health.energyDays)) {
      out.inRead = true;
      for (i = 0; i < health.energyDays.length; i++) {
        var row = health.energyDays[i];
        if (!row || row.date !== date) continue;
        out.totalWatch = Number(row.totalWatch) || 0;
        out.activeWatch = Number(row.activeWatch) || 0;
        out.basal = Number(row.basal) || 0;
        out.active = row.active || [];
        break;
      }
    } else if (date === today && Number(health.caloriesBurned) > 0) {
      out.legacy = true;
      out.inRead = true;
      out.totalWatch = Number(health.caloriesBurned) || 0;
    }
    var stepsRows = health.stepsByDay || [];
    for (i = 0; i < stepsRows.length; i++) {
      if (stepsRows[i] && stepsRows[i].date === date) out.steps = Number(stepsRows[i].steps) || 0;
    }
    if (!out.steps && date === today && health.steps != null) out.steps = Number(health.steps) || 0;
    if (!out.basal && date === today && Number(health.basalKcal) > 0) out.basal = Number(health.basalKcal);
    return out;
  }

  function healthHorizon(health, today) {
    if (!health || health.error) return null;
    var dates = [];
    var i;
    if (Array.isArray(health.energyDays)) {
      for (i = 0; i < health.energyDays.length; i++) {
        if (health.energyDays[i] && parseIso(health.energyDays[i].date)) dates.push(health.energyDays[i].date);
      }
    }
    var stepsRows = health.stepsByDay || [];
    for (i = 0; i < stepsRows.length; i++) {
      if (stepsRows[i] && parseIso(stepsRows[i].date)) dates.push(stepsRows[i].date);
    }
    var workouts = health.workouts || [];
    for (i = 0; i < workouts.length; i++) {
      if (workouts[i] && parseIso(workouts[i].date)) dates.push(workouts[i].date);
    }
    if (health.caloriesBurned != null && parseIso(today)) dates.push(today);
    if (!dates.length) return null;
    dates.sort();
    return { start: dates[0], end: dates[dates.length - 1] };
  }

  function shortDate(iso) {
    var p = parseIso(iso);
    if (!p) return "";
    return Number(p.slice(8, 10)) + " " + MONTHS[Number(p.slice(5, 7)) - 1];
  }

  function dailyBalance(opts) {
    var o = opts || {};
    var today = parseIso(o.today) || "";
    var date = parseIso(o.date) || today;
    var mode = o.mode || "web";
    var future = !!(today && date > today);
    var intake = intakeForDate(o.mealPlan, date);
    var weight = weightOn(o.weights, date, o.healthWeightKg);
    var health = mode === "on" ? healthDay(o.health, date, today) : healthDay(null, date, today);
    var horizon = mode === "on" ? healthHorizon(o.health, today) : null;
    var healthMissing = !future && (mode !== "on" || !horizon || date < horizon.start || date > horizon.end);
    var resting = restingKcal(weight.kg, health.basal);
    var lines = [];
    if (future) {
      return {
        date: date,
        future: true,
        intake: intake,
        intakeMissing: false,
        healthMissing: false,
        weightAssumed: weight.assumed,
        resting: 0,
        burned: null,
        balance: null,
        lines: [],
        note: "Giornata non ancora arrivata: non entra nei totali."
      };
    }

    var sessions = [];
    var raw = o.sessions || [];
    var i;
    for (i = 0; i < raw.length; i++) {
      var norm = normalizeSession(raw[i]);
      if (norm && norm.date === date) sessions.push(norm);
    }
    var prepared = [];
    for (i = 0; i < sessions.length; i++) {
      var sess = sessions[i];
      var windowed = sessionWindow(sess, health.workouts);
      var gross = (sess.sets <= 0 && sess.cardioMin > 0)
        ? cardioKcal(windowed.dur, weight.kg)
        : estimateWorkoutKcal(windowed.dur, weight.kg, sess.sets, sess.tonnage);
      prepared.push({
        session: sess,
        start: windowed.start,
        end: windowed.end,
        dur: windowed.dur,
        gross: gross,
        label: sess.code ? ("Scheda " + sess.code) : "Allenamento Palestra"
      });
    }

    var healthSessions = [];
    for (i = 0; i < health.workouts.length; i++) {
      var hw = health.workouts[i];
      if (!hw || hw.source === "palestra") continue;
      var hs = Number(hw.start) || 0;
      var he = Number(hw.end) || 0;
      var hdur = Number(hw.min) > 0 ? Number(hw.min) : (he > hs ? Math.max(1, Math.round((he - hs) / 60000)) : 0);
      healthSessions.push({ w: hw, start: hs, end: he > hs ? he : 0, dur: hdur, used: false });
    }

    var pairs = [];
    var p, h;
    for (p = 0; p < prepared.length; p++) {
      if (!(prepared[p].end > prepared[p].start)) continue;
      for (h = 0; h < healthSessions.length; h++) {
        if (!(healthSessions[h].end > healthSessions[h].start)) continue;
        var ov = overlapMs(prepared[p].start, prepared[p].end, healthSessions[h].start, healthSessions[h].end);
        var shorter = Math.min(prepared[p].end - prepared[p].start, healthSessions[h].end - healthSessions[h].start);
        if (shorter > 0 && ov * 2 >= shorter) pairs.push({ p: p, h: h, ov: ov });
      }
    }
    pairs.sort(function (a, b) { return b.ov - a.ov; });
    var matchOf = {};
    var usedH = {};
    for (i = 0; i < pairs.length; i++) {
      if (matchOf[pairs[i].p] != null || usedH[pairs[i].h]) continue;
      matchOf[pairs[i].p] = pairs[i].h;
      usedH[pairs[i].h] = true;
      healthSessions[pairs[i].h].used = true;
    }

    var inside = 0;
    var palestraOnly = 0;
    var gymMin = 0;
    var windows = [];
    lines.push({
      source: "rest",
      label: "Riposo",
      kcal: resting,
      detail: health.basal >= 800
        ? "Metabolismo basale scritto dal watch."
        : ("Stima, circa 22 kcal per kg" + (weight.assumed ? " · peso non in archivio, 75 kg." : "."))
    });

    for (p = 0; p < prepared.length; p++) {
      var item = prepared[p];
      if (!(item.gross > 0) && !(item.dur > 0)) continue;
      var matched = matchOf[p] != null ? healthSessions[matchOf[p]] : null;
      var measured = item.end > item.start ? kcalInWindow(health.active, item.start, item.end) : 0;
      var useWatch = !!(matched && measured >= 20);
      var kcal = useWatch ? Math.round(measured) : item.gross;
      if (!(kcal > 0)) continue;
      var detail;
      if (useWatch) {
        detail = "Allenamento in Palestra. Stesse ore sul watch: kcal misurate, contate una volta sola.";
        inside += kcal;
      } else if (matched) {
        detail = "Allenamento in Palestra. Stessa sessione del watch, senza kcal misurate: resta la stima MET.";
        inside += kcal;
      } else {
        detail = item.end > item.start
          ? "Allenamento in Palestra. Nessuna sessione del watch nelle stesse ore: stima MET."
          : "Allenamento in Palestra. Orario sconosciuto, non unito al watch: stima MET.";
        palestraOnly += kcal;
      }
      if (item.dur > 0) gymMin += item.dur;
      if (item.end > item.start) windows.push({ start: item.start, end: item.end });
      lines.push({ source: "palestra", label: item.label, kcal: kcal, detail: detail, fromWatch: useWatch });
    }

    if (!healthMissing) {
      for (h = 0; h < healthSessions.length; h++) {
        var hsess = healthSessions[h];
        if (hsess.used) continue;
        var measuredH = hsess.end > hsess.start ? kcalInWindow(health.active, hsess.start, hsess.end) : 0;
        var hkcal = measuredH >= 20
          ? Math.round(measuredH)
          : estimateTypeKcal(hsess.w.type, hsess.dur, weight.kg);
        if (!(hkcal > 0)) continue;
        inside += hkcal;
        if (hsess.dur > 0) gymMin += hsess.dur;
        if (hsess.end > hsess.start) windows.push({ start: hsess.start, end: hsess.end });
        var who = hsess.w.sourceName || (hsess.w.source === "zepp" ? "Zepp" : "Watch");
        lines.push({
          source: "health",
          label: (hsess.w.title || hsess.w.type || "Attività") + " · " + who,
          kcal: hkcal,
          detail: measuredH >= 20
            ? "Solo dal watch, non è un allenamento registrato in Palestra."
            : "Solo dal watch, senza kcal misurate: stima dal tipo di attività."
        });
      }

      var other = 0;
      var otherDetail = "";
      if (health.active && health.active.length) {
        var sum = 0;
        for (i = 0; i < health.active.length; i++) {
          var iv = health.active[i];
          if (!iv) continue;
          var s0 = Number(iv.s), e0 = Number(iv.e), k0 = Number(iv.k);
          if (!(e0 > s0) || !(k0 > 0)) continue;
          var covered = 0;
          var w;
          for (w = 0; w < windows.length; w++) {
            covered += overlapMs(s0, e0, windows[w].start, windows[w].end);
          }
          var len = e0 - s0;
          if (covered > len) covered = len;
          sum += k0 * (1 - covered / len);
        }
        other = Math.round(sum);
        otherDetail = "Calorie attive del watch fuori dalle sessioni già in elenco.";
      } else if (health.totalWatch > 0) {
        var total = health.totalWatch;
        var totalIsActiveOnly = total < resting * 0.55;
        other = totalIsActiveOnly
          ? Math.max(0, Math.round(total - inside))
          : Math.max(0, Math.round(total - resting - inside));
        otherDetail = "Il resto delle calorie del watch, senza il riposo e senza le sessioni già in elenco.";
      } else if (health.steps > 0) {
        var gymSteps = Math.min(health.steps, Math.round(gymMin * 40));
        other = stepsKcal(health.steps - gymSteps, weight.kg);
        otherDetail = "Passi del watch non già contati dentro le sessioni.";
      }
      if (other > 0) {
        lines.push({ source: "other", label: "Altra attività", kcal: other, detail: otherDetail });
      }
    }

    var burned = 0;
    for (i = 0; i < lines.length; i++) burned += lines[i].kcal;
    burned = Math.round(burned);
    var intakeMissing = intake == null;
    var balance = intakeMissing ? null : (intake - burned);
    var note = "";
    if (mode === "web") note = "Senza Health Connect: riposo e allenamenti registrati in Palestra.";
    else if (mode === "wait") note = "In attesa del watch. Intanto: riposo e allenamenti registrati in Palestra.";
    else if (mode === "off") note = "Health Connect non è disponibile o manca il permesso. Stima da riposo e allenamenti Palestra.";
    else if (healthMissing) note = "Per questo giorno non ho il watch (data troppo indietro o non sincronizzata). Conto riposo e allenamenti Palestra.";
    else if (health.legacy && palestraOnly > 0) note = "App senza calorie attive ora per ora: un allenamento solo di Palestra è sommato per intero.";

    return {
      date: date,
      future: false,
      intake: intake,
      intakeMissing: intakeMissing,
      healthMissing: healthMissing,
      weightAssumed: weight.assumed && !(health.basal >= 800),
      resting: resting,
      burned: burned,
      balance: balance,
      lines: lines,
      note: note,
      legacy: health.legacy
    };
  }

  function summarizeDays(days) {
    var intake = 0;
    var burned = 0;
    var balance = 0;
    var withIntake = 0;
    var missingIntake = 0;
    var missingHealth = 0;
    var upcoming = 0;
    var counted = 0;
    var balanceDays = 0;
    var i;
    for (i = 0; i < (days || []).length; i++) {
      var d = days[i];
      if (!d) continue;
      if (d.future) { upcoming++; continue; }
      counted++;
      if (d.intakeMissing || d.intake == null) missingIntake++;
      else { intake += d.intake; withIntake++; }
      if (d.healthMissing) missingHealth++;
      if (d.burned != null) burned += d.burned;
      if (d.intake != null && !d.intakeMissing && d.burned != null) {
        balance += d.intake - d.burned;
        balanceDays++;
      }
    }
    return {
      intake: withIntake ? Math.round(intake) : null,
      burned: counted ? Math.round(burned) : null,
      balance: balanceDays ? Math.round(balance) : null,
      days: (days || []).length,
      counted: counted,
      withIntake: withIntake,
      missingIntake: missingIntake,
      missingHealth: missingHealth,
      upcoming: upcoming,
      balanceDays: balanceDays,
      avgIntake: withIntake ? Math.round(intake / withIntake) : null,
      avgBurned: counted ? Math.round(burned / counted) : null,
      avgBalance: balanceDays ? Math.round(balance / balanceDays) : null,
      incomplete: missingIntake > 0 || missingHealth > 0
    };
  }

  function buildView(opts) {
    var o = opts || {};
    var today = parseIso(o.today) || "";
    var scope = o.scope || "day";
    var start = "";
    var end = "";
    var title = "Bilancio";
    if (scope === "week") {
      var w = weekBounds(today);
      start = w.start;
      end = w.end;
      title = "Bilancio della settimana";
    } else if (scope === "month") {
      var mo = monthBounds(today);
      start = mo.start;
      end = mo.end;
      title = "Bilancio del mese";
    } else if (scope === "range") {
      start = parseIso(o.start);
      end = parseIso(o.end);
      title = "Bilancio del periodo";
    } else {
      scope = "day";
      start = parseIso(o.date) || today;
      end = start;
      title = start && start === today ? "Bilancio di oggi" : ("Bilancio di " + (start ? WEEKDAYS[utcDowMon(start)] : "oggi"));
    }
    var dates = enumerateDates(start, end);
    var rangeError = scope === "range" && (!start || !end || start > end);
    var days = [];
    var i;
    for (i = 0; i < dates.length; i++) {
      days.push(dailyBalance({
        date: dates[i],
        today: today,
        weights: o.weights,
        healthWeightKg: o.healthWeightKg,
        mealPlan: o.mealPlan,
        sessions: o.sessions,
        health: o.health,
        mode: o.mode
      }));
    }
    return {
      scope: scope,
      title: title,
      start: start,
      end: end,
      today: today,
      days: days,
      focus: scope === "day" ? (days[0] || null) : null,
      summary: summarizeDays(days),
      rangeError: rangeError,
      truncated: !!(start && end && start <= end && dates.length >= MAX_DAYS && addDays(dates[dates.length - 1], 1) <= end)
    };
  }

  var METHOD = "Ogni allenamento registrato in Palestra entra nel consumo. Se la stessa sessione è anche in Health Connect e gli orari si sovrappongono, la conto una volta sola: resta sotto Palestra e, se il watch ha misurato le kcal, uso quelle. Camminate, passi e altre sessioni solo del watch si aggiungono a parte. Il riposo è il metabolismo basale del watch, altrimenti circa 22 kcal per kg. Senza il watch resta la stima MET (circa 5–6,5; cardio senza carichi MET 6) più il riposo.";

  function toneOf(balance) {
    if (balance == null || !isFinite(balance)) return "none";
    if (balance > 0) return "surplus";
    if (balance < 0) return "deficit";
    return "even";
  }

  function saldoCell(balance) {
    var tone = toneOf(balance);
    var label = tone === "surplus" ? "Surplus" : (tone === "deficit" ? "Deficit" : (tone === "even" ? "In pari" : "Saldo"));
    var value = balance == null ? "—" : itInt(Math.abs(balance));
    return '<div class="cal-cell is-' + tone + '"><span>' + label + '</span><b>' + value + '</b><small>kcal</small></div>';
  }

  function numbersHtml(intake, burned, balance, intakeMissing) {
    var intakeValue = intake == null ? "—" : itInt(intake);
    var intakeSmall = intakeMissing ? "piano assente, non è zero" : "kcal del piano";
    var burnedValue = burned == null ? "—" : itInt(burned);
    return '<div class="cal-grid">' +
      '<div class="cal-cell"><span>Mangiate</span><b>' + intakeValue + '</b><small>' + intakeSmall + '</small></div>' +
      '<div class="cal-cell"><span>Bruciate</span><b>' + burnedValue + '</b><small>kcal</small></div>' +
      saldoCell(balance) +
      "</div>";
  }

  function linesHtml(lines) {
    if (!lines || !lines.length) return "";
    var html = '<ul class="cal-lines">';
    var i;
    for (i = 0; i < lines.length; i++) {
      var line = lines[i];
      html += '<li data-source="' + esc(line.source) + '" data-kcal="' + String(line.kcal) + '">' +
        '<div><b>' + esc(line.label) + '</b><p class="muted">' + esc(line.detail) + "</p></div>" +
        '<b class="cal-kcal">' + itInt(line.kcal) + "</b></li>";
    }
    return html + "</ul>";
  }

  function summaryNotes(summary) {
    var bits = [];
    if (!summary || !summary.counted) return "";
    if (summary.missingIntake > 0) {
      bits.push(summary.missingIntake + (summary.missingIntake === 1 ? " giorno senza piano" : " giorni senza piano") + ": non contati come zero nelle mangiate.");
    }
    if (summary.missingHealth > 0) {
      bits.push(summary.missingHealth + (summary.missingHealth === 1 ? " giorno senza watch" : " giorni senza watch") + ": in quei giorni il consumo è solo riposo e allenamenti Palestra.");
    }
    if (summary.upcoming > 0) {
      bits.push(summary.upcoming + (summary.upcoming === 1 ? " giorno ancora da venire, escluso." : " giorni ancora da venire, esclusi."));
    }
    if (summary.withIntake > 0 && summary.balanceDays !== summary.counted) {
      bits.push("Il saldo usa i " + summary.balanceDays + " giorni che hanno sia il piano sia il consumo.");
    }
    if (!bits.length) return "";
    return '<p class="muted">' + esc(bits.join(" ")) + "</p>";
  }

  function averagesHtml(summary) {
    if (!summary || !summary.counted) return "";
    var parts = [];
    if (summary.avgIntake != null) parts.push("mangiate " + itInt(summary.avgIntake));
    if (summary.avgBurned != null) parts.push("bruciate " + itInt(summary.avgBurned));
    if (summary.avgBalance != null) {
      var word = summary.avgBalance > 0 ? "surplus" : (summary.avgBalance < 0 ? "deficit" : "in pari");
      parts.push(word + " " + itInt(Math.abs(summary.avgBalance)));
    }
    return '<p class="cal-avg">Media al giorno: ' + esc(parts.join(" · ")) + ".</p>";
  }

  function dayListHtml(days) {
    if (!days || days.length < 2 || days.length > 45) {
      if (days && days.length > 45) return '<p class="muted">Periodo lungo: sopra ci sono i totali, senza l’elenco di ogni giorno.</p>';
      return "";
    }
    var html = '<ul class="cal-days">';
    var i;
    for (i = 0; i < days.length; i++) {
      var d = days[i];
      var mark = d.future ? "da venire" : (d.intakeMissing ? "piano assente" : itInt(d.intake));
      var burned = d.future ? "—" : itInt(d.burned);
      var saldo = d.future || d.balance == null ? "—" : ((d.balance > 0 ? "+" : "") + itInt(d.balance));
      html += "<li><span>" + esc(shortDate(d.date)) + "</span><span>" + esc(mark) + "</span><span>" + burned + "</span><span>" + saldo + "</span></li>";
    }
    return html + "</ul>";
  }

  function scopeNav(scope) {
    function btn(id, label) {
      var on = scope === id;
      return '<button class="ghost' + (on ? " is-on" : "") + '" type="button" data-action="balance-scope" data-scope="' + id + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>";
    }
    return '<div class="subnav" role="tablist" aria-label="Periodo del bilancio">' +
      btn("day", "Giorno") + btn("week", "Settimana") + btn("month", "Mese") + btn("range", "Periodo") +
      "</div>";
  }

  function rangeControls(model) {
    if (!model || model.scope !== "range") return "";
    return '<div class="cal-presets">' +
      '<button class="ghost" type="button" data-action="balance-preset" data-preset="7">Ultimi 7 giorni</button>' +
      '<button class="ghost" type="button" data-action="balance-preset" data-preset="30">Ultimi 30 giorni</button>' +
      '<button class="ghost" type="button" data-action="balance-preset" data-preset="month">Mese in corso</button>' +
      "</div>" +
      '<div class="cal-range">' +
      '<label>Dal<input type="date" id="balanceFrom" value="' + esc(model.start || "") + '"></label>' +
      '<label>Al<input type="date" id="balanceTo" value="' + esc(model.end || "") + '"></label>' +
      "</div>";
  }

  function renderViewHtml(model) {
    var m = model || {};
    var html = '<article class="card cal-balance" data-balance="' + esc(m.scope || "") + '">' +
      "<h3>" + esc(m.title || "Bilancio") + "</h3>" +
      scopeNav(m.scope) +
      rangeControls(m);
    if (m.rangeError) {
      return html + '<p class="alert">La data di inizio è dopo la fine. Scegli un intervallo valido: il primo e l’ultimo giorno sono compresi.</p></article>';
    }
    if (m.scope === "day" && m.focus) {
      var day = m.focus;
      html += numbersHtml(day.intake, day.burned, day.balance, day.intakeMissing && !day.future);
      if (day.note) html += '<p class="cal-source">' + esc(day.note) + "</p>";
      if (!day.future) html += '<h4>Da dove viene il consumo</h4>' + linesHtml(day.lines);
      if (day.future && day.intake != null) html += '<p class="muted">Il piano di questo giorno c’è. Il consumo si calcola da oggi indietro.</p>';
    } else {
      var s = m.summary || summarizeDays([]);
      html += numbersHtml(s.intake, s.burned, s.balance, !s.withIntake);
      if (m.start && m.end) html += '<p class="muted">' + esc(shortDate(m.start) + " – " + shortDate(m.end)) + ", estremi compresi.</p>";
      html += averagesHtml(s) + summaryNotes(s);
      if (m.truncated) html += '<p class="muted">Mostro al massimo ' + MAX_DAYS + " giorni.</p>";
      html += dayListHtml(m.days);
    }
    html += '<p class="muted cal-method">' + esc(METHOD) + "</p></article>";
    return html;
  }

  return {
    estimateWorkoutKcal: estimateWorkoutKcal,
    estimateTypeKcal: estimateTypeKcal,
    restingKcal: restingKcal,
    stepsKcal: stepsKcal,
    dateForWeekday: dateForWeekday,
    addDays: addDays,
    parseIso: parseIso,
    enumerateDates: enumerateDates,
    weekBounds: weekBounds,
    monthBounds: monthBounds,
    presetRange: presetRange,
    intakeForDate: intakeForDate,
    dailyBalance: dailyBalance,
    summarizeDays: summarizeDays,
    buildView: buildView,
    renderViewHtml: renderViewHtml,
    METHOD: METHOD
  };
}));
