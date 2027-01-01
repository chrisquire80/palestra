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

  function workoutMet(durationMin, sets, tonnageKg) {
    var durIn = Number(durationMin);
    if (!(durIn > 0) || !isFinite(durIn)) return 0;
    var dur = Math.max(1, Math.min(360, durIn));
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
    return 5 + boost;
  }

  function kcalAtMet(met, bodyWeightKg, durationMin) {
    var durIn = Number(durationMin);
    if (!(durIn > 0) || !isFinite(durIn) || !(met > 0)) return 0;
    var dur = Math.max(1, Math.min(360, durIn));
    var wIn = Number(bodyWeightKg);
    var weight = (wIn >= 35 && wIn <= 200 && isFinite(wIn)) ? wIn : 75;
    var kcal = Math.round(met * weight * (dur / 60));
    return Math.max(10, Math.min(1800, kcal));
  }

  function estimateWorkoutKcal(durationMin, bodyWeightKg, sets, tonnageKg) {
    return kcalAtMet(workoutMet(durationMin, sets, tonnageKg), bodyWeightKg, durationMin);
  }

  /** MET − 1: solo l’extra sopra il riposo, che è già contato sulle 24 ore. */
  function estimateNetWorkoutKcal(durationMin, bodyWeightKg, sets, tonnageKg) {
    return kcalAtMet(Math.max(0, workoutMet(durationMin, sets, tonnageKg) - 1), bodyWeightKg, durationMin);
  }

  function cardioKcal(durationMin, bodyWeightKg) {
    return kcalAtMet(6, bodyWeightKg, durationMin);
  }

  function estimateTypeKcal(type, durationMin, bodyWeightKg) {
    return kcalAtMet(MET_BY_TYPE[type] || 5.5, bodyWeightKg, durationMin);
  }

  function estimateNetTypeKcal(type, durationMin, bodyWeightKg) {
    return kcalAtMet(Math.max(0, (MET_BY_TYPE[type] || 5.5) - 1), bodyWeightKg, durationMin);
  }

  function netCardioKcal(durationMin, bodyWeightKg) {
    return kcalAtMet(5, bodyWeightKg, durationMin);
  }

  function mifflinKcal(weightKg, profile) {
    var p = profile || {};
    var sex = p.sex === "f" || p.sex === "m" ? p.sex : "";
    var age = Number(p.age);
    var cm = Number(p.heightCm);
    var kg = Number(weightKg);
    if (sex !== "m" && sex !== "f") return null;
    if (!(age >= 18 && age <= 90) || !(cm >= 140 && cm <= 230)) return null;
    if (!(kg >= 35 && kg <= 200)) return null;
    var bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === "m" ? 5 : -161);
    if (!(bmr >= 900 && bmr <= 2800)) return null;
    return Math.round(bmr);
  }

  function plausibleWatchBmr(basalPerDay) {
    var basal = Number(basalPerDay);
    if (basal >= 1000 && basal <= 2800 && isFinite(basal)) return Math.round(basal);
    return null;
  }

  /**
   * auto: Mifflin se il profilo c’è. Il basale del watch solo se è plausibile e la formula non si può fare.
   * mifflin / watch: scelta esplicita, con ripiego se il numero non c’è o non è plausibile.
   * Ultimo ripiego: 22 kcal per kg.
   */
  function chooseResting(weightKg, basalPerDay, profile, weightAssumed) {
    var pref = profile && profile.bmrSource;
    if (pref !== "mifflin" && pref !== "watch") pref = "auto";
    var formula = mifflinKcal(weightKg, profile);
    var watch = plausibleWatchBmr(basalPerDay);
    var kg = (Number(weightKg) >= 35 && Number(weightKg) <= 200) ? Number(weightKg) : 75;
    var fallback = Math.round(22 * kg);
    if (pref === "mifflin" && formula) return { kcal: formula, source: "mifflin", assumed: false };
    if (pref === "watch" && watch) return { kcal: watch, source: "watch", assumed: false };
    if (pref === "auto" && formula) return { kcal: formula, source: "mifflin", assumed: false, watch: watch };
    if (watch) return { kcal: watch, source: "watch", assumed: false };
    if (formula) return { kcal: formula, source: "mifflin", assumed: false };
    return { kcal: fallback, source: "fallback", assumed: !!weightAssumed || !(Number(weightKg) >= 35) };
  }

  function restingKcal(weightKg, basalPerDay, profile) {
    return chooseResting(weightKg, basalPerDay, profile, false).kcal;
  }

  function adjustedIntake(planKcal, adj) {
    if (planKcal == null) return { intake: null, plan: null, delta: 0, kind: "missing" };
    var kind = adj && adj.kind;
    if (kind !== "sgarro" && kind !== "saltato") kind = "ok";
    var mag = Math.max(0, Math.min(4000, Math.round(Number(adj && adj.kcal) || 0)));
    if (kind === "ok") mag = 0;
    var delta = kind === "sgarro" ? mag : (kind === "saltato" ? -mag : 0);
    return {
      intake: Math.max(0, planKcal + delta),
      plan: planKcal,
      delta: delta,
      kind: kind
    };
  }

  function round10(n) {
    return Math.round(Number(n) / 10) * 10;
  }

  function normalizeGoal(goal) {
    var mode = goal && (goal.mode === "keep" || goal.mode === "bulk" || goal.mode === "cut") ? goal.mode : "cut";
    var target = Number(goal && goal.target);
    if (!isFinite(target)) target = mode === "bulk" ? 300 : (mode === "keep" ? 0 : -400);
    target = Math.max(-1500, Math.min(1500, Math.round(target)));
    return { mode: mode, target: target };
  }

  function goalTone(balance, goal) {
    if (balance == null || !isFinite(Number(balance))) return "none";
    var g = normalizeGoal(goal);
    var b = Number(balance);
    return Math.abs(b - g.target) <= 150 ? "good" : "bad";
  }

  function goalLabel(mode) {
    if (mode === "bulk") return "Massa";
    if (mode === "keep") return "Mantenimento";
    return "Definizione";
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

  function confirmedMeals(mealPlan, date, checks) {
    var day = ((mealPlan && mealPlan.days) || []).find(function (d) { return d && weekdayIndexFromName(d.name) === utcDowMon(date); });
    var meals = (day && day.meals) || [], byName = Object.create(null);
    (checks || []).forEach(function (c) { if (c && c.date === date && c.meal) byName[c.meal] = c.done === true || c.done === 1 || String(c.done).toLowerCase() === "true"; });
    var count = 0, missing = 0, kcal = 0;
    meals.forEach(function (m) {
      if (!m || !byName[m.name]) return;
      count++;
      var k = m.macros && m.macros.kcal != null ? Number(m.macros.kcal) : NaN;
      if (isFinite(k) && k >= 0) kcal += k; else missing++;
    });
    return { count: count, planned: meals.length, kcal: count && !missing ? Math.round(kcal) : null, complete: meals.length > 0 && count === meals.length && !missing };
  }

  // Union of time intervals, so overlapping exercise records consume the
  // same watch energy only once.
  function coveredMs(start, end, windows) {
    var spans = (windows || []).map(function (w) {
      return [Math.max(start, w.start), Math.min(end, w.end)];
    }).filter(function (a) { return a[1] > a[0]; }).sort(function (a,b) { return a[0]-b[0]; });
    var total=0, last=start;
    spans.forEach(function (a) { var s=Math.max(last,a[0]); if (a[1]>s) total+=a[1]-s; last=Math.max(last,a[1]); });
    return total;
  }

  function uncoveredKcal(intervals, start, end, windows) {
    var sum=0;
    (intervals || []).forEach(function (iv) {
      var a=Math.max(start,Number(iv.s)), b=Math.min(end,Number(iv.e)), len=Number(iv.e)-Number(iv.s);
      if (b>a && len>0 && Number(iv.k)>0) sum+=Number(iv.k)*(b-a-coveredMs(a,b,windows))/len;
    });
    return sum;
  }

  // The log has completed sets, not necessarily a trustworthy clock. Model
  // work, recovery and transitions separately; the result is an estimate.
  function sessionDuration(s) {
    s=s || {};
    var items=Array.isArray(s.items)&&s.items.length?s.items:(Array.isArray(s.exercises)?s.exercises:[]);
    var force=0, circuit=0, cardio=0, forceSets=0, groups=0, reps=0, circuitSets=0;
    items.forEach(function (it) {
      if(!it || it.skipped) return;
      var sets=(Array.isArray(it.sets)?it.sets:[]).filter(function(st){return st && !st.skipped && st.done!==false && Number(st.reps)>0;});
      if(!sets.length) return;
      var name=String(it.name||"");
      if(/cardio|tapis roulant/i.test(name) || it.kind==="cardio") {
        sets.forEach(function(st){cardio+=Math.min(180,Number(st.reps)||0);}); return;
      }
      if(/circuit/i.test(name) || it.kind==="circuit") {
        circuitSets+=sets.length; circuit+=sets.length*2+Math.max(0,sets.length-1)+0.5; return;
      }
      forceSets+=sets.length; groups++;
      var n=sets.reduce(function(sum,st){return sum+Math.min(100,Number(st.reps));},0); reps+=n;
      var rest=Number(it.restSec || it.restSeconds);
      if(!(rest>=15 && rest<=300)) rest=90;
      var note=String(it.note||it.notes||"");
      if(/recupero\s*2\s*['’]/i.test(note)) rest=120;
      var drop=/rest[- ]?drop|drop set/i.test(name+" "+note);
      var restCount=Math.max(0,sets.length-1);
      force+=n*3.5/60+restCount*rest/60+1;
      if(drop && restCount>=2) force-=2*Math.max(0,(rest-20)/60);
    });
    if(!cardio) cardio=Math.max(0,Math.min(180,Number(s.cardioMin)||0));
    if(!forceSets && !circuitSets && !items.length) {
      forceSets=Math.max(0,Number(s.sets)||0);
      force=forceSets?Math.max(5,Math.min(150,forceSets*2.5)):0;
    }
    var estimate=Math.round(force+circuit+cardio);
    // Generous lower bound: rejects a one-minute save window for a full workout,
    // without replacing a genuinely fast workout merely because the model differs.
    var minimum=Math.max(cardio,Math.ceil(reps*1.5/60+forceSets*0.25+circuitSets*0.75+cardio));
    if(!items.length && forceSets) minimum=Math.max(minimum,Math.ceil(forceSets*0.6+cardio));
    return {estimatedMin:estimate,minimumMin:minimum,forceMin:force,circuitMin:circuit,cardioMin:cardio,forceSets:forceSets,circuitSets:circuitSets,groups:groups};
  }

  function normalizeSession(s) {
    if (!s || !s.date || !parseIso(s.date)) return null;
    var parts=sessionDuration(s);
    return {date:parseIso(s.date),code:String(s.code||""),sets:parts.forceSets,
      tonnage:Number(s.tonnage)||0,durationMin:Number(s.durationMin)||0,cardioMin:parts.cardioMin,parts:parts,observed:s.durationSource==="observed"?{start:Number(s.startedAt),end:Number(s.endedAt)}:null};
  }

  function findPalestraWindow(session, workouts) {
    var code = session.code;
    var only = null;
    var n = 0;
    var i;
    for (i = 0; i < workouts.length; i++) {
      var w = workouts[i];
      if (!w || w.source !== "palestra" || w.date !== session.date) continue;
      var id = String(w.id || "");
      var prefix = "palestra-" + session.date + "-" + code;
      if (code && id !== prefix && id.indexOf(prefix + "-") !== 0) continue;
      if (code && session.observed && id === prefix + "-" + session.observed.start) return w;
      n++;
      only = w;
    }
    // A prior-version record is still usable when unambiguous. Never choose
    // between distinct sessions merely because they share day and workout code.
    if (n === 1) return only;
    return null;
  }

  var CLOCK_KEY = "palestra-balance-clock-v1";
  function clockOverrides() {
    try { return JSON.parse(localStorage.getItem(CLOCK_KEY) || "{}") || {}; } catch(e) { return {}; }
  }
  function clockKey(date, code) { return date + "|" + code; }
  function parseClockWindow(date, from, to, minimum, now) {
    if (!parseIso(date) || !/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) return null;
    var start = Date.parse(date+"T"+from+":00"), end = Date.parse(date+"T"+to+":00");
    if (!isFinite(start) || !isFinite(end) || end > (now == null ? Date.now() : now) || end-start < Math.max(1,minimum||0)*60000 || end-start >= 360*60000) return null;
    return {start:start,end:end,manual:true};
  }
  function timeLabel(ms) {
    if (!(ms>0)) return "";
    var d = new Date(ms);
    return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
  }
  function safeOrigin(s) {
    s=String(s||"");
    if (/^com\.android\.healthconnect\.phone(?:\.|$)/i.test(s)) return "Telefono (Health Connect)";
    if (/huami|zepp/i.test(s)) return "Zepp";
    if (/^com\.google\.android\.apps\.fitness$/i.test(s)) return "Google Fit";
    if (/^[a-z0-9_]+(?:\.[a-z0-9_]+){2,}$/i.test(s)) return "Altra app Health Connect";
    return s.slice(0,60);
  }

  function sessionWindow(session, workouts, override) {
    var win=override || session.observed || findPalestraWindow(session,workouts);
    var start=win && Number(win.start)>0?Number(win.start):0;
    var end=win && Number(win.end)>start?Number(win.end):0;
    var clock=end>start?(end-start)/60000:0;
    var parts=session.parts, minimum=parts.minimumMin;
    function valid(n){return n>0 && n>=minimum && n<360;}
    var explicit=!override && !session.observed && valid(session.durationMin)?session.durationMin:0;
    var usableClock=valid(clock) && (!explicit || Math.abs(clock-explicit)<=Math.max(5,explicit*0.35));
    var recorded=explicit || (usableClock?Math.round(clock):0);
    var dur=recorded || parts.estimatedMin;
    if(!usableClock){start=0;end=0;}
    // Cardio duration comes from the log; allocate the remaining recorded time
    // proportionally to strength and circuit, not another full workout.
    var cardio=Math.min(dur,parts.cardioMin), remaining=Math.max(0,dur-cardio);
    var sum=parts.forceMin+parts.circuitMin;
    var force=sum>0?remaining*parts.forceMin/sum:remaining;
    return {start:start,end:end,dur:dur,win:win,estimated:!recorded,manual:!!(usableClock && override),
      forceMin:force,circuitMin:sum>0?remaining-force:0,cardioMin:cardio};
  }

  function healthActivityType(w) {
    var raw=String(w && w.type || "").toLowerCase().trim();
    var names={walk:"Camminata",walking:"Camminata",run:"Corsa",running:"Corsa",strength:"Forza",weightlifting:"Pesi",treadmill:"Tapis roulant"};
    function known(value){return names[value]||Object.keys(MET_BY_TYPE).find(function(k){return k!=="Allenamento" && k.toLowerCase()===value;})||"";}
    return known(raw)||known(String(w && w.title||"").toLowerCase().trim());
  }
  function strengthType(t){return t==="Forza"||t==="Pesi";}
  function cardioType(t){return /^(Corsa|Tapis roulant|Camminata|Bici|Cyclette|Ellittica|Vogatore|Canottaggio|Nuoto|Escursione|Scale)$/.test(t);}

  function healthDay(health, date, today) {
    var out = {
      totalWatch: 0,
      totalCoverageMin: 0,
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
        out.totalCoverageMin = Number(row.totalCoverageMin) || 0;
        out.activeWatch = Number(row.activeWatch) || 0;
        out.basal = Number(row.basal) || 0;
        out.basalSource = row.basalSource || "";
        out.basalAt = Number(row.basalAt) || 0;
        out.activeSources = Array.isArray(row.activeSources) ? row.activeSources : [];
        out.totalSources = Array.isArray(row.totalSources) ? row.totalSources : [];
        out.active = Array.isArray(row.active) ? row.active : [];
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
    // The current-day headline already uses Health Connect's priority-aware
    // aggregate, even on older bridges. Never replace a measured zero with
    // a legacy raw-history value.
    if (date === today && health.steps != null) out.steps = Number(health.steps) || 0;
    if (!out.totalWatch && date === today && !Array.isArray(health.energyDays) && Number(health.caloriesBurned)>0) out.totalWatch=Number(health.caloriesBurned);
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
    if ((health.caloriesBurned != null || health.steps != null) && parseIso(today)) dates.push(today);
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
    var planKcal = intakeForDate(o.mealPlan, date);
    var eaten = adjustedIntake(planKcal, o.adjustments && o.adjustments[date]);
    var intake = eaten.intake;
    var confirmed = confirmedMeals(o.mealPlan, date, o.mealChecks);
    var weight = weightOn(o.weights, date, o.healthWeightKg);
    var health = mode === "on" ? healthDay(o.health, date, today) : healthDay(null, date, today);
    var horizon = mode === "on" ? healthHorizon(o.health, today) : null;
    var healthMissing = !future && (mode !== "on" || !horizon || date < horizon.start || date > horizon.end ||
      !(health.activeWatch > 0 || health.totalWatch > 0 || health.steps > 0 || health.active.length || health.workouts.some(function(w){return w.source !== "palestra";})));
    var minute = date === today && o.minuteOfDay != null ? Math.max(0, Math.min(1440, Number(o.minuteOfDay)||0)) : 1440;
    var watchMinute = date === today && o.watchMinute != null ? Math.min(minute, Math.max(0,Number(o.watchMinute)||0)) : minute;
    var restChoice = chooseResting(weight.kg, health.basal, o.profile, weight.assumed);
    var resting = restChoice.kcal;
    // Older Android versions sometimes sum overlapping active intervals
    // while activeWatch is deduplicated. Bound interval energy to that budget.
    var reportedActive = health.active.reduce(function(sum,iv){return sum+(iv && Number(iv.e)>Number(iv.s) ? Math.max(0,Number(iv.k)||0) : 0);},0);
    if (health.activeWatch>0 && reportedActive>health.activeWatch) {
      var ratio=health.activeWatch/reportedActive;
      health.active=health.active.map(function(iv){return {s:iv.s,e:iv.e,k:Number(iv.k)*ratio};});
      reportedActive=health.activeWatch;
    }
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
      var unique = sessions.filter(function(x){return x.code===sess.code;}).length===1;
      var manual = unique ? (o.clockOverrides || clockOverrides())[clockKey(date,sess.code)] : null;
      var checked = manual && parseClockWindow(date,timeLabel(manual.start),timeLabel(manual.end),sess.parts.minimumMin);
      var storedClocks = o.health && Array.isArray(o.health.localSessionWindows) ? o.health.localSessionWindows : [];
      if(unique && !sess.observed) {
        try { var observedMap=JSON.parse(localStorage.getItem("palestra-observed-clock-v1")||"{}"); sess.observed=observedMap[clockKey(date,sess.code)]||null; } catch(e) {}
      }
      var windowed = sessionWindow(sess, storedClocks.concat(health.workouts), checked);
      if (!unique) windowed = sessionWindow(sess, [], null);
      var components=[];
      if(windowed.forceMin>0)components.push({name:"Pesi",min:windowed.forceMin,kcal:estimateNetWorkoutKcal(windowed.forceMin,weight.kg,sess.sets,sess.tonnage)});
      if(windowed.circuitMin>0)components.push({name:"Circuito",min:windowed.circuitMin,kcal:kcalAtMet(5,weight.kg,windowed.circuitMin)});
      if(windowed.cardioMin>0)components.push({name:"Cardio",min:windowed.cardioMin,kcal:netCardioKcal(windowed.cardioMin,weight.kg)});
      var gross=components.reduce(function(sum,c){return sum+c.kcal;},0);
      prepared.push({
        session: sess,
        start: windowed.start,
        end: windowed.end,
        dur: windowed.dur,
        gross: gross, components:components, estimated:windowed.estimated, manual:windowed.manual, unique:unique,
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
      healthSessions.push({ w: hw, start: hs, end: he > hs ? he : 0, dur: hdur, type:healthActivityType(hw), used: false });
    }

    var pairs = [];
    var p, h;
    for (p = 0; p < prepared.length; p++) {
      if (!(prepared[p].end > prepared[p].start)) continue;
      for (h = 0; h < healthSessions.length; h++) {
        if (!(healthSessions[h].end > healthSessions[h].start)) continue;
        var ov = overlapMs(prepared[p].start, prepared[p].end, healthSessions[h].start, healthSessions[h].end);
        var shorter = Math.min(prepared[p].end - prepared[p].start, healthSessions[h].end - healthSessions[h].start);
        var compatible=prepared[p].session.parts.forceSets>0 ? strengthType(healthSessions[h].type) : cardioType(healthSessions[h].type);
        if (compatible && shorter > 0 && ov*2>=Math.max(prepared[p].end-prepared[p].start,healthSessions[h].end-healthSessions[h].start)) pairs.push({ p: p, h: h, ov: ov });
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
    var unknownWindow = 0;
    var unknownCardio = 0;
    var unknownImported = 0;
    var usedImported = 0, replacedImported = 0, uncertainImported = 0;
    var activeBudget = health.activeWatch > 0 ? health.activeWatch : reportedActive;
    var aggregateOnly = false;
    var gymMin = 0;
    var windows = [];
    var restDetail = "Formula di Mifflin-St Jeor, con età, altezza, sesso e ultimo peso.";
    if (restChoice.source === "watch") restDetail = "Metabolismo basale del watch, valore plausibile.";
    else if (restChoice.source === "fallback") restDetail = "Ripiego: circa 22 kcal per kg" + (restChoice.assumed ? ", peso non in archivio (75 kg)." : ".");
    lines.push({
      source: "rest",
      label: "Riposo",
      kcal: resting,
      restSource: restChoice.source,
      detail: restDetail
    });

    for (p = 0; p < prepared.length; p++) {
      var item = prepared[p];
      if (!(item.gross > 0) && !(item.dur > 0)) continue;
      var matched = matchOf[p] != null ? healthSessions[matchOf[p]] : null;
      var knownWindow = item.end > item.start;
      var overlap = knownWindow ? coveredMs(item.start,item.end,windows) : 0;
      var fraction = knownWindow ? Math.max(0,1-overlap/(item.end-item.start)) : 1;
      var measured = knownWindow ? uncoveredKcal(health.active,item.start,item.end,windows) : 0;
      var localEstimate=Math.round(item.gross*fraction);
      // A tiny motion-only record must not replace the completed lifting log.
      // For a verified same-type duplicate, a substantive watch estimate can win.
      var useWatch=measured>0 && measured>=localEstimate;
      var kcal=useWatch?Math.round(measured):localEstimate;
      if (!(kcal > 0)) continue;
      if (knownWindow) {
        if (useWatch) usedImported += measured;
        else replacedImported += measured;
      }
      var detail;
      if (useWatch) {
        detail = "Allenamento in Palestra. Stesse ore sul watch: kcal misurate, contate una volta sola.";
        inside += kcal;
      } else if (matched) {
        detail = "Allenamento in Palestra. Stessa tipologia e orari compatibili; stima MET al netto del riposo se calorie watch assenti o troppo basse.";
        inside += kcal;
      } else {
        detail = item.end > item.start
          ? "Allenamento in Palestra. Nessuna sessione del watch nelle stesse ore: stima MET al netto del riposo."
          : "Allenamento in Palestra. Orario sconosciuto, non unito al watch: stima MET al netto del riposo.";
        palestraOnly += kcal;
      }
      if (!knownWindow) {
        unknownWindow += kcal;
        unknownCardio += item.components.filter(function(c){return c.name==="Cardio";}).reduce(function(sum,c){return sum+c.kcal;},0);
      }
      if (item.dur > 0) gymMin += item.dur*fraction;
      if (item.end > item.start) windows.push({ start: item.start, end: item.end });
      detail+=" Durata "+Math.round(item.dur)+" min ("+(item.estimated?"stimata da serie e recuperi":item.manual?"orari corretti":"registrata")+").";
      // Without a trustworthy phase clock, split only the local model; a watch
      // total cannot be reliably allocated to individual gym phases.
      if(item.components.length>1 && !useWatch){
        var allocated=0;
        item.components.forEach(function(c,index){var amount=index===item.components.length-1?kcal-allocated:Math.round(kcal*c.kcal/item.gross);allocated+=amount;
          lines.push({source:"palestra",label:item.label+" · "+c.name,kcal:amount,detail:(item.estimated?"Durata "+Math.round(c.min)+" min, stimata da serie e recuperi.":Math.round(c.min)+" min; quota stimata della sessione.")+" MET netti. "+(knownWindow?"Orario disponibile.":"Orario sconosciuto."),fromWatch:false,measured:false});});
      }else lines.push({ source: "palestra", label: item.label, kcal: kcal, detail: detail, fromWatch: useWatch, measured: useWatch });
    }

    if (!healthMissing) {
      for (h = 0; h < healthSessions.length; h++) {
        var hsess = healthSessions[h];
        if (hsess.used) continue;
        var knownH=hsess.end>hsess.start;
        var fracH=knownH ? Math.max(0,1-coveredMs(hsess.start,hsess.end,windows)/(hsess.end-hsess.start)) : 1;
        var measuredH = knownH ? uncoveredKcal(health.active, hsess.start, hsess.end,windows) : 0;
        if(!hsess.type && !(measuredH>0)){unknownImported++;continue;}
        var hkcal = measuredH > 0 ? Math.round(measuredH) : Math.round(estimateNetTypeKcal(hsess.type, hsess.dur, weight.kg)*fracH);
        // If a logged cardio phase has no timestamp, a same-day imported cardio
        // estimate may be its copy. Credit only the unmatched remainder.
        if(unknownCardio>0 && cardioType(hsess.type) && !health.active.length && !(health.activeWatch>0 || health.totalWatch>0)){
          var credit=Math.min(unknownCardio,hkcal);unknownCardio-=credit;hkcal-=credit;
        }
        if (!(hkcal > 0)) continue;
        inside += hkcal;
        if (measuredH > 0) usedImported += measuredH;
        if(!knownH) unknownWindow+=hkcal;
        if (hsess.dur > 0) gymMin += hsess.dur*fracH;
        if (hsess.end > hsess.start) windows.push({ start: hsess.start, end: hsess.end });
        var who = safeOrigin(hsess.w.sourceName || (hsess.w.source === "zepp" ? "Zepp" : "Watch"));
        lines.push({
          source: "health",
          label: (hsess.type || "Altra attività") + " · " + who,
          kcal: hkcal,
          detail: measuredH > 0
            ? "Calorie attive importate."
            : "Stima MET netta; calorie non importate.",
          measured: measuredH > 0
        });
      }

      var other = 0;
      var otherDetail = "";
      if (health.active && health.active.length) {
        var sum = health.active.reduce(function(acc,iv){
          var a=Number(iv.s),b=Number(iv.e),k=Number(iv.k);
          return b>a && k>0 ? acc+k*(1-coveredMs(a,b,windows)/(b-a)) : acc;
        },0);
        // Unknown-time workouts may already be included in the watch energy.
        // Consume its unattributed remainder before adding extra estimates.
        var unattributed=Math.max(0,health.activeWatch-reportedActive);
        var remainder=Math.max(0,sum+unattributed);
        uncertainImported=Math.min(remainder,unknownWindow);
        other = Math.max(0,Math.round(remainder-uncertainImported));
        usedImported += Math.max(0,remainder-uncertainImported);
        otherDetail = "Calorie attive del watch fuori dagli intervalli già conteggiati; gli allenamenti senza orario possono sovrapporsi.";
      } else if (health.activeWatch > 0 || health.totalWatch > 0) {
        var coverage = health.totalCoverageMin > 0 ? Math.min(1440,health.totalCoverageMin) : watchMinute;
        // Health Connect TOTAL includes basal. ACTIVE does not. No threshold
        // or guess based on magnitude: a partial-day total can be very small.
        var aggregate = health.activeWatch > 0 ? health.activeWatch : Math.max(0,health.totalWatch-(plausibleWatchBmr(health.basal) || resting)*coverage/1440);
        other = Math.max(0,Math.round(aggregate-inside-palestraOnly));
        if (health.activeWatch > 0) {
          aggregateOnly=true;
          usedImported=other;
          uncertainImported=Math.max(0,health.activeWatch-other);
        }
        otherDetail = health.activeWatch>0 ? "Totale attivo Health Connect, al netto delle sessioni già stimate." :
          "Totale Health Connect meno il basale Health Connect (o riposo stimato) del periodo coperto e le sessioni già stimate.";
      } else if (health.steps > 0) {
        var gymSteps = Math.min(health.steps, Math.round(gymMin * 40));
        other = stepsKcal(health.steps - gymSteps, weight.kg);
        otherDetail = "Stima dai passi, sottraendo una quota approssimativa per le sessioni; altre attività non rilevate.";
      }
      if (other > 0) {
        lines.push({ source: "other", label: "Altra attività", kcal: other, detail: otherDetail });
      }
    }

    var burned = 0;
    var burnVar = 0;
    for (i = 0; i < lines.length; i++) {
      burned += lines[i].kcal;
      var frac = 0.30;
      if (lines[i].source === "rest") frac = lines[i].restSource === "mifflin" ? 0.08 : (lines[i].restSource === "watch" ? 0.12 : 0.18);
      else if (lines[i].measured) frac = 0.30;
      else if (lines[i].source === "other") frac = 0.35;
      burnVar += Math.pow(lines[i].kcal * frac, 2);
    }
    burned = Math.round(burned);
    var intakeMissing = intake == null;
    var intakeVar = 0;
    if (!intakeMissing) {
      intakeVar = Math.pow(intake * 0.20, 2);
      if (eaten.delta) intakeVar += Math.pow(Math.abs(eaten.delta) * 0.35, 2);
    }
    var balance = intakeMissing ? null : (intake - burned);
    var partialBurned = Math.round(resting*minute/1440 + burned-resting);
    var partialConfirmed = confirmed.kcal;
    var margin = null;
    if (balance != null) margin = Math.max(50, round10(Math.sqrt(burnVar + intakeVar)));
    var note = "";
    if (mode === "web") note = "Senza Health Connect: riposo e allenamenti registrati in Palestra.";
    else if (mode === "wait") note = "In attesa del watch. Intanto: riposo e allenamenti registrati in Palestra.";
    else if (mode === "off") note = "Health Connect non è disponibile o manca il permesso. Stima da riposo e allenamenti Palestra.";
    else if (healthMissing) note = "Per questo giorno non ho il watch (data troppo indietro o non sincronizzata). Conto riposo e allenamenti Palestra.";
    else if (health.legacy || unknownWindow > 0) note = "Dati aggregati o allenamenti senza orario: possibile sovrapposizione. Il calcolo evita di sommarli integralmente al watch; può sottostimare attività distinte.";

    if(unknownImported) note+=(note?" ":"")+unknownImported+" attività generiche senza calorie: escluse dalla stima MET per tipologia sconosciuta.";

    var budget=Math.max(0,Math.round(activeBudget));
    var used=Math.min(budget,Math.round(usedImported));
    var replaced=Math.min(budget-used,Math.round(replacedImported));
    var uncertain=Math.min(budget-used-replaced,Math.round(uncertainImported));
    var clocks=prepared.map(function(p){return {code:p.session.code,date:date,start:p.start,end:p.end,manual:p.manual,unique:p.unique,minimum:p.session.parts.minimumMin};});
    return {
      date: date,
      future: false,
      clocks:clocks,
      attribution:{budget:budget,used:used,replaced:replaced,uncertain:uncertain,unassigned:budget-used-replaced-uncertain,aggregateOnly:aggregateOnly},
      confidence:healthMissing?"Dati attività mancanti":(unknownWindow>0||aggregateOnly||health.legacy?"Limitata: orari o calorie aggregate":"Orari confrontabili; consumo comunque stimato"),
      intake: intake,
      planKcal: eaten.plan,
      confirmed: confirmed,
      partialBurned: partialBurned,
      partialConfirmed: partialConfirmed,
      partialBalance: partialConfirmed == null ? null : partialConfirmed-partialBurned,
      minuteOfDay: minute,
      intakeDelta: eaten.delta,
      intakeKind: eaten.kind,
      intakeMissing: intakeMissing,
      healthMissing: healthMissing,
      weightAssumed: restChoice.assumed,
      restSource: restChoice.source,
      resting: resting,
      restComparison: { formula: mifflinKcal(weight.kg, o.profile), watch: plausibleWatchBmr(health.basal), source: restChoice.source, basalSource: health.basalSource, basalAt: health.basalAt },
      healthSource: { total: health.totalWatch, active: health.activeWatch, coverage: health.totalCoverageMin, activeSources: health.activeSources, totalSources: health.totalSources },
      burned: burned,
      balance: balance,
      margin: margin,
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
    var pairedBurned = 0;
    var pairedIntake = 0;
    var sigma2 = 0;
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
        pairedBurned += d.burned; pairedIntake += d.intake;
        balance += d.intake - d.burned;
        balanceDays++;
        if (d.margin) sigma2 += d.margin * d.margin;
      }
    }
    return {
      intake: withIntake ? Math.round(intake) : null,
      burned: balanceDays ? Math.round(pairedBurned) : (counted ? Math.round(burned) : null),
      burnedAll: counted ? Math.round(burned) : null,
      balance: balanceDays ? Math.round(balance) : null,
      days: (days || []).length,
      counted: counted,
      withIntake: withIntake,
      missingIntake: missingIntake,
      missingHealth: missingHealth,
      upcoming: upcoming,
      balanceDays: balanceDays,
      avgIntake: withIntake ? Math.round(intake / withIntake) : null,
      avgBurned: balanceDays ? Math.round(pairedBurned/balanceDays) : (counted ? Math.round(burned / counted) : null),
      avgBalance: balanceDays ? Math.round(balance / balanceDays) : null,
      margin: balanceDays && sigma2 ? Math.max(50, round10(Math.sqrt(sigma2))) : null,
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
        mealChecks: o.mealChecks,
        minuteOfDay: o.minuteOfDay,
        watchMinute: o.watchMinute,
        sessions: o.sessions,
        health: o.health,
        clockOverrides: o.clockOverrides,
        mode: o.mode,
        profile: o.profile,
        adjustments: o.adjustments
      }));
    }
    return {
      scope: scope,
      context: o,
      title: title,
      start: start,
      end: end,
      today: today,
      days: days,
      focus: scope === "day" ? (days[0] || null) : null,
      summary: summarizeDays(days),
      goal: normalizeGoal(o.goal),
      rangeError: rangeError,
      truncated: !!(start && end && start <= end && dates.length >= MAX_DAYS && addDays(dates[dates.length - 1], 1) <= end)
    };
  }

  var METHOD = "Il consumo è una stima, non una misurazione clinica. Durata: se il cronometro è assente o incompatibile con le serie, stima da ripetizioni, recuperi e cardio. Riposo: Mifflin-St Jeor per il profilo adulto, basale del watch o ripiego indicativo. Le calorie attive Health Connect escludono il riposo; il totale lo include. Non si sommano le due fonti e si evitano sovrapposizioni tra sessioni. In assenza di dati si stimano separatamente pesi, circuito e cardio con MET netti e i passi disponibili. Le attività importate generiche senza calorie non ricevono un MET arbitrario; attività quotidiane non rilevate e termogenesi non sono misurate separatamente. L’introito stimato usa il piano attuale, anche per date passate; i pasti confermati sono mostrati separatamente. Non presume che siano stati mangiati. Il ± è una fascia indicativa, non un intervallo statistico validato; errori sistematici e pasti non registrati possono essere maggiori.";

  var KCAL_PER_KG = 7700;

  function realityCheck(days, weights) {
    var points = [];
    var i;
    for (i = 0; i < (weights || []).length; i++) {
      var w = weights[i];
      if (!w || !parseIso(w.date)) continue;
      var kg = Number(String(w.kg).replace(",", "."));
      if (!(kg >= 35 && kg <= 200)) continue;
      points.push({ date: parseIso(w.date), kg: kg });
    }
    points.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    if (points.length < 2) return { ok: false, reason: "few" };
    var counted = [];
    for (i = 0; i < (days || []).length; i++) {
      if (days[i] && !days[i].future && days[i].date) counted.push(days[i]);
    }
    if (!counted.length) return { ok: false, reason: "few" };
    var start = counted[0].date;
    var end = counted[counted.length - 1].date;
    var first = null;
    var last = null;
    for (i = 0; i < points.length; i++) {
      if (points[i].date <= start) first = points[i];
    }
    if (!first) {
      for (i = 0; i < points.length; i++) {
        if (points[i].date >= start && points[i].date <= end) { first = points[i]; break; }
      }
    }
    for (i = 0; i < points.length; i++) {
      if (first && points[i].date > first.date && points[i].date <= end) last = points[i];
    }
    if (!first || !last) return { ok: false, reason: "few" };
    var span = enumerateDates(addDays(first.date, 1), last.date).length;
    if (span < 14) return { ok: false, reason: "short" };
    var estimated = 0;
    var known = 0;
    var missing = 0;
    for (i = 0; i < counted.length; i++) {
      var d = counted[i];
      if (d.date <= first.date || d.date > last.date) continue;
      if (d.balance == null || d.intakeMissing) missing++;
      else { estimated += d.balance; known++; }
    }
    if (known !== span || missing > 0) return { ok: false, reason: "incomplete", known: known, span: span };
    var implied = Math.round((last.kg - first.kg) * KCAL_PER_KG);
    var perDay = (implied - estimated) / span;
    return {
      ok: true,
      from: first.date,
      to: last.date,
      fromKg: first.kg,
      toKg: last.kg,
      span: span,
      estimated: Math.round(estimated),
      implied: implied,
      perDay: Math.round(perDay),
      overstatesBurn: perDay > 40
    };
  }

  function freshnessNote(readAtMs, nowMs, mode) {
    if (mode !== "on") return "";
    var at = Number(readAtMs);
    var now = Number(nowMs) || Date.now();
    if (!(at > 0)) return "Non ho ancora un orario di lettura del watch.";
    var ageMin = Math.round((now - at) / 60000);
    var dt = new Date(at);
    var hh = String(dt.getHours());
    var mm = String(dt.getMinutes());
    if (hh.length < 2) hh = "0" + hh;
    if (mm.length < 2) mm = "0" + mm;
    var clock = hh + ":" + mm;
    if (ageMin > 180) return "Ultima lettura Health Connect alle " + clock + ". Sembra fermo: apri Zepp, poi tocca Aggiorna dati.";
    return "Ultima lettura Health Connect alle " + clock + ".";
  }

  function toneOf(balance) {
    if (balance == null || !isFinite(balance)) return "none";
    if (balance > 0) return "surplus";
    if (balance < 0) return "deficit";
    return "even";
  }

  function saldoCell(balance, margin, goal) {
    var tone = toneOf(balance);
    var label = tone === "surplus" ? "Surplus" : (tone === "deficit" ? "Deficit" : (tone === "even" ? "In pari" : "Saldo"));
    var value = balance == null ? "—" : itInt(Math.abs(balance));
    var band = margin ? (" ± " + itInt(margin)) : "";
    var good = margin && Math.abs(balance)<=margin ? "none" : goalTone(balance, goal);
    return '<div class="cal-cell is-' + tone + " is-" + good + '"><span>' + label + '</span><b>' + value + '</b><small>kcal' + band + '</small></div>';
  }

  function intakeSmallText(missing, plan, delta) {
    if (missing) return "piano assente, non è zero";
    if (!delta) return "piano, non pasti effettivi";
    var sign = delta > 0 ? "+" : "−";
    return "piano " + itInt(plan) + " " + sign + " " + itInt(Math.abs(delta));
  }

  function numbersHtml(intake, burned, balance, intakeMissing, margin, goal, plan, delta) {
    var intakeValue = intake == null ? "—" : itInt(intake);
    var burnedValue = burned == null ? "—" : itInt(burned);
    return '<div class="cal-grid">' +
      '<div class="cal-cell"><span>Piano stimato</span><b>' + intakeValue + '</b><small>' + esc(intakeSmallText(intakeMissing, plan, delta)) + '</small></div>' +
      '<div class="cal-cell"><span>Consumo stimato</span><b>' + burnedValue + '</b><small>kcal</small></div>' +
      saldoCell(balance, margin, goal) +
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
      bits.push(summary.missingIntake + (summary.missingIntake === 1 ? " giorno senza piano" : " giorni senza piano") + ": non contati come zero nel piano.");
    }
    if (summary.missingHealth > 0) {
      bits.push(summary.missingHealth + (summary.missingHealth === 1 ? " giorno senza watch" : " giorni senza watch") + ": in quei giorni il consumo è solo riposo e allenamenti Palestra.");
    }
    if (summary.missingIntake > 0 && summary.burnedAll!=null) bits.push("Consumo su tutti i giorni: "+itInt(summary.burnedAll)+" kcal.");
    if (summary.upcoming > 0) {
      bits.push(summary.upcoming + (summary.upcoming === 1 ? " giorno ancora da venire, escluso." : " giorni ancora da venire, esclusi."));
    }
    if (summary.withIntake > 0 && summary.balanceDays !== summary.counted) {
      bits.push("Introito, consumo e saldo comparabili usano i " + summary.balanceDays + " giorni che hanno sia il piano sia il consumo.");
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

  function chartRows(days) {
    var rows = [];
    var i;
    for (i = 0; i < (days || []).length; i++) {
      var d = days[i];
      if (!d || d.future) continue;
      rows.push(d);
    }
    return rows;
  }

  function chartHtml(days, goal) {
    var rows = chartRows(days);
    if (rows.length < 2) return "";
    var maxV = 1;
    var i;
    for (i = 0; i < rows.length; i++) {
      maxV = Math.max(maxV, rows[i].intake || 0, rows[i].burned || 0);
    }
    var slot = rows.length > 120 ? 6 : 14;
    var h = 96;
    var w = Math.max(280, rows.length * slot);
    var bars = "";
    for (i = 0; i < rows.length; i++) {
      var d = rows[i];
      var x = i * slot;
      var bw = Math.max(2, slot - 3);
      if (d.intake != null && !d.intakeMissing) {
        var ih = Math.max(1, Math.round((d.intake / maxV) * (h - 16)));
        bars += '<rect class="cal-bar-in" x="' + x + '" y="' + (h - 14 - ih) + '" width="' + Math.max(1, Math.floor(bw / 2)) + '" height="' + ih + '"></rect>';
      }
      if (d.burned != null) {
        var bh = Math.max(1, Math.round((d.burned / maxV) * (h - 16)));
        var tone = goalTone(d.balance, goal);
        bars += '<rect class="cal-bar-out is-' + tone + '" x="' + (x + Math.floor(bw / 2) + 1) + '" y="' + (h - 14 - bh) + '" width="' + Math.max(1, Math.ceil(bw / 2)) + '" height="' + bh + '"></rect>';
      }
    }
    var label = "Grafico di " + rows.length + " giorni: a sinistra il piano alimentare, a destra il consumo stimato. Il colore segue l’obiettivo.";
    return '<div class="cal-chart-scroll"><svg class="cal-chart" width="' + w + '" height="' + h + '" role="img" aria-label="' + esc(label) + '">' +
      bars + "</svg></div>" +
      '<p class="muted cal-legend"><span class="cal-swatch is-in"></span> Piano alimentare <span class="cal-swatch is-out"></span> Consumo stimato, colore secondo l’obiettivo</p>';
  }

  function dayListHtml(days) {
    if (!days || days.length < 2 || days.length > 31) return "";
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

  function adjustHtml(day) {
    if (!day || day.future || day.intakeKind === "missing") return "";
    var kind = day.intakeKind || "ok";
    function btn(id, label) {
      var on = kind === id;
      return '<button class="ghost' + (on ? " is-on" : "") + '" type="button" data-action="intake-kind" data-kind="' + id + '" data-date="' + esc(day.date) + '" aria-pressed="' + (on ? "true" : "false") + '">' + label + "</button>";
    }
    var quick = "";
    if (kind === "sgarro" || kind === "saltato") {
      var values = [200, 400, 600];
      var q;
      for (q = 0; q < values.length; q++) {
        var onQ = Math.abs(day.intakeDelta || 0) === values[q];
        quick += '<button class="ghost' + (onQ ? " is-on" : "") + '" type="button" data-action="intake-kcal" data-kcal="' + values[q] + '" data-date="' + esc(day.date) + '">' + (kind === "saltato" ? "−" : "+") + values[q] + "</button>";
      }
      quick += '<label class="cal-free">kcal <input id="intakeKcal" inputmode="numeric" value="' + (day.intakeDelta ? esc(String(Math.abs(day.intakeDelta))) : "") + '" data-date="' + esc(day.date) + '"></label>';
    }
    return '<div class="cal-adjust">' + btn("ok", "Piano rispettato") + btn("sgarro", "Sgarro") + btn("saltato", "Pasto saltato") +
      (quick ? '<div class="cal-quick">' + quick + "</div>" : "") + "</div>";
  }

  function realityHtml(check) {
    if (!check) return "";
    if (!check.ok) {
      if (check.reason === "incomplete") return '<p class="muted">Confronto con la bilancia incompleto: mancano registrazioni di troppi giorni.</p>';
      if (check.reason === "short") return '<p class="muted">Per confrontare con la bilancia servono due pesate ad almeno 14 giorni di distanza.</p>';
      return '<p class="muted">Il confronto del trend del peso richiede almeno 14 giorni completi e due pesate.</p>';
    }
    var text = "Variazione peso nel periodo: " + (check.toKg-check.fromKg).toFixed(1).replace(".",",") +
      " kg. Idratazione, glicogeno e registrazioni incomplete influenzano il peso: non permette di attribuire lo scarto soltanto al consumo calorico.";
    return '<p class="cal-reality">' + esc(text) + "</p>";
  }

  function progressHtml(summary, goal) {
    if (!summary || summary.avgBalance == null) return "";
    var g = normalizeGoal(goal);
    return '<p class="cal-avg">' + esc(goalLabel(g.mode) + " · obiettivo " + (g.target > 0 ? "+" : "") + itInt(g.target) + " kcal/giorno · media " + (summary.avgBalance > 0 ? "+" : "") + itInt(summary.avgBalance)) + ".</p>";
  }

  function sourcesHtml(day) {
    var r = day.restComparison || {}, h = day.healthSource || {};
    function value(n) { return n > 0 ? itInt(n) + " kcal" : "Non disponibile"; }
    function origins(a) { return Array.isArray(a) && a.length ? " · " + esc(Array.from(new Set(a.map(safeOrigin))).join(", ")) : ""; }
    var sample = r.basalAt > 0 ? new Date(r.basalAt).toLocaleDateString("it-IT") : "";
    return '<details class="cal-fold"><summary>Fonti del consumo</summary>' +
      '<p><b>Riposo utilizzato: ' + value(day.resting) + '</b> · ' + (r.source === "watch" ? "Health Connect" : r.source === "mifflin" ? "Formula" : "Ripiego") + '</p>' +
      '<p>Formula: ' + value(r.formula) + '<br>Basale Health Connect: ' + value(r.watch) + (r.basalSource ? " · " + esc(safeOrigin(r.basalSource)) : "") + (sample ? " · " + esc(sample) : "") + '</p>' +
      '<p>Attive importate: ' + value(h.active) + origins(h.activeSources) + '<br>Totale importato: ' + value(h.total) + origins(h.totalSources) + (h.coverage > 0 ? " · " + itInt(h.coverage) + " min coperti" : "") + '</p>' +
      attributionHtml(day) + '<p class="muted">Le fonti importate sono i record letti, non calorie da sommare. Preferenza riposo: Altro → Corpo e bilancio.</p></details>';
  }

  function attributionHtml(day) {
    var a=day.attribution;
    if (!a || !a.budget) return '<p class="muted">Affidabilità dei dati: '+esc(day.confidence||"non disponibile")+'.</p>';
    return '<p><b>Ripartizione delle calorie attive ('+itInt(a.budget)+' kcal)</b><br>Utilizzate direttamente: '+itInt(a.used)+' kcal<br>Già coperte da stime negli stessi orari: '+itInt(a.replaced)+' kcal<br>Non aggiunte per possibile sovrapposizione: '+itInt(a.uncertain)+' kcal<br>Non attribuite / arrotondamenti: '+itInt(a.unassigned)+' kcal</p><p class="muted">Affidabilità dei dati: '+esc(day.confidence)+'. Le calorie non aggiunte non sono necessariamente duplicate.</p>';
  }
  function clockEditHtml(day) {
    var rows=(day.clocks||[]).filter(function(c){return c.unique && c.code;});
    if(!rows.length) return "";
    return '<details class="cal-fold"><summary>Orari degli allenamenti</summary><p class="muted">Orari locali del dispositivo. Modifica solo se li conosci; la correzione resta su questo dispositivo.</p>'+
      rows.map(function(c){
        return '<div data-cal-clock-row data-code="'+esc(c.code)+'" data-minimum="'+c.minimum+'"><p><b>Scheda '+esc(c.code)+'</b> · '+(c.start?esc(timeLabel(c.start)+" – "+timeLabel(c.end))+(c.manual?" (corretto)":" (registrato)"):"Orario non disponibile")+'</p><div class="cal-range"><label>Inizio<input type="time" data-clock-start value="'+esc(timeLabel(c.start))+'"></label><label>Fine<input type="time" data-clock-end value="'+esc(timeLabel(c.end))+'"></label></div><div class="cal-adjust"><button class="ghost" type="button" data-cal-clock="save">Salva orari</button>'+(c.manual?'<button class="ghost" type="button" data-cal-clock="reset">Rimuovi correzione</button>':"")+'</div><p data-clock-message role="status" class="muted"></p></div>';
      }).join("")+'</details>';
  }

  function rollingStats(o, count) {
    var days = [], sumP = 0, sumB = 0;
    for (var i = count; i >= 1; i--) {
      var d = dailyBalance(Object.assign({}, o, {date: addDays(o.today, -i)}));
      // Exclude incomplete days rather than treating missing activity as zero.
      if (d.future || d.healthMissing || d.intakeMissing || d.planKcal == null || !isFinite(d.burned)) continue;
      days.push(d); sumP += d.planKcal; sumB += d.burned;
    }
    return {days: days, count: days.length, plan: days.length ? Math.round(sumP/days.length) : null, burned: days.length ? Math.round(sumB/days.length) : null};
  }
  function rollingHtml(o) {
    if (!o || !parseIso(o.today)) return "";
    var a = rollingStats(o, 7), b = rollingStats(o, 30);
    function row(n, x) {
      return '<p><b>' + n + ' giorni</b> · ' + x.count + '/' + n + ' comparabili<br>Piano medio: ' + (x.plan == null ? "—" : itInt(x.plan)) + ' · Consumo medio: ' + (x.burned == null ? "—" : itInt(x.burned)) + ' kcal</p>';
    }
    return '<details class="cal-fold"><summary>Medie mobili 7 e 30 giorni</summary>' + row(7,a) + row(30,b) +
      '<p class="muted">Fino a ieri. Esclusi i giorni senza dati di attività o piano; il piano attuale non indica i pasti effettivamente mangiati.</p>' + rollingGraph(o, b.days) + '</details>';
  }

  function rollingGraph(o, days) {
    if (!days.length) return "";
    var byDate = {}, max = 1;
    days.forEach(function(d) { byDate[d.date] = d; max = Math.max(max, d.planKcal, d.burned); });
    var bars = "";
    for (var i = 0; i < 30; i++) {
      var date = addDays(o.today, i-30), d = byDate[date];
      if (!d) continue;
      var p = Math.round(d.planKcal / max * 74), b = Math.round(d.burned / max * 74);
      bars += '<rect fill="#66b8ed" x="' + (i*10) + '" y="' + (80-p) + '" width="4" height="' + p + '"/>' +
        '<rect fill="#a5aab3" x="' + (i*10+4) + '" y="' + (80-b) + '" width="4" height="' + b + '"/>';
    }
    return '<svg viewBox="0 0 300 84" width="100%" role="img" aria-label="Piano e consumo stimato negli ultimi trenta giorni; spazi vuoti per dati mancanti">' +
      bars + '</svg><p class="muted">' + esc(shortDate(addDays(o.today,-30))) + ' – ' + esc(shortDate(addDays(o.today,-1))) + ' · Blu: piano; grigio: consumo. Spazi vuoti: dati mancanti.</p>';
  }

  var calendarAnchor = "", calendarDate = "", calendarModel = null;
  function selectDay(model, date) {
    var next = buildView(Object.assign({}, model.context, {scope: "day", date: date}));
    next.freshness = model.freshness;
    return next;
  }
  function dayNavigation(m) {
    return '<div class="cal-range" style="grid-template-columns:auto minmax(0,1fr) auto;align-items:end">' +
      '<button class="ghost" type="button" data-cal-nav="-1" aria-label="Giorno precedente">‹</button>' +
      '<label>Data bilancio<input type="date" data-cal-date value="' + esc(m.start) + '"></label>' +
      '<button class="ghost" type="button" data-cal-nav="1" aria-label="Giorno successivo">›</button></div>' +
      '<div class="cal-adjust"><button class="ghost" type="button" data-cal-nav="yesterday">Ieri</button><button class="ghost" type="button" data-cal-nav="today">Oggi</button></div>';
  }
  function navigateDay(event) {
    var target = event.target;
    if (!target || !target.closest || !calendarModel) return;
    var area = target.closest("[data-cal-day-view]");
    if (!area) return;
    var clockButton=target.closest("[data-cal-clock]");
    if (event.type==="click" && clockButton) {
      var row=clockButton.closest("[data-cal-clock-row]"), message=row.querySelector("[data-clock-message]");
      var key=clockKey(calendarDate,row.getAttribute("data-code")), map=clockOverrides();
      if(clockButton.getAttribute("data-cal-clock")==="reset") delete map[key];
      else {
        var clock=parseClockWindow(calendarDate,row.querySelector("[data-clock-start]").value,row.querySelector("[data-clock-end]").value,Number(row.getAttribute("data-minimum")));
        if (!clock) { message.textContent="Orari non validi: verifica data, durata minima e fine non futura."; return; }
        map[key]=clock;
      }
      try { localStorage.setItem(CLOCK_KEY,JSON.stringify(map)); } catch(e) { message.textContent="Salvataggio locale non disponibile."; return; }
      var updated=selectDay(calendarModel,calendarDate);
      area.innerHTML=dayNavigation(updated)+renderViewHtml(updated);
      var editor=area.querySelector("[data-cal-clock-row]");
      if(editor){editor.closest("details").open=true;editor.querySelector("[data-clock-message]").textContent="Bilancio ricalcolato.";}
      return;
    }
    var button = target.closest("[data-cal-nav]"), date;
    if (event.type === "click" && button) {
      var nav = button.getAttribute("data-cal-nav");
      date = nav === "today" ? calendarModel.today : nav === "yesterday" ? addDays(calendarModel.today, -1) : addDays(calendarDate, Number(nav));
    } else if (event.type === "change" && target.hasAttribute("data-cal-date")) date = target.value;
    if (!parseIso(date)) return;
    calendarDate = date;
    var m = selectDay(calendarModel, date);
    area.innerHTML = dayNavigation(m) + renderViewHtml(m);
  }
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", navigateDay);
    document.addEventListener("change", navigateDay);
  }

  function renderViewHtml(model) {
    var m = model || {};
    var goal = m.goal || normalizeGoal(null);
    var html = "<h3>" + esc(m.title || "Bilancio") + "</h3>";
    if (m.rangeError) {
      html += '<p class="alert">La data di inizio è dopo la fine. Scegli un intervallo valido: il primo e l’ultimo giorno sono compresi.</p>';
    } else if (m.scope === "day" && m.focus) {
      var day = m.focus;
      if (!day.future) html += '<p class="muted">Piano e consumo stimato, non saldo effettivo.</p>';
      html += numbersHtml(day.intake, day.burned, day.balance, day.intakeMissing && !day.future, day.margin, goal, day.planKcal, day.intakeDelta);
      if(!day.future){
        var c=day.confirmed || {count:0,planned:0,kcal:null};
        html+='<div class="cal-confirmed"><h4>Pasti confermati</h4><p><b>'+ (c.kcal==null?"—":itInt(c.kcal)+" kcal") +'</b> · '+c.count+'/'+c.planned+' pasti del piano. Le voci non registrate sono sconosciute.</p>';
        if(day.minuteOfDay<1440) html+='<p>Consumo fino a quest’ora: <b>'+itInt(day.partialBurned)+' kcal</b> (stima). Il riepilogo sopra include il riposo dell’intera giornata; non è il saldo effettivo.</p>';
        html+='</div>';
      }
      html += adjustHtml(day);
      if (day.note) html += '<p class="cal-source">' + esc(day.note) + "</p>";
      if (m.freshness) html += '<p class="muted">' + esc(m.freshness) + "</p>";
      if (!day.future) {
        html += '<details class="cal-fold"><summary>Da dove viene il consumo</summary>' + linesHtml(day.lines) + "</details>" + sourcesHtml(day) + clockEditHtml(day);
      }
      if (day.future && day.intake != null) html += '<p class="muted">Il piano di questo giorno c’è. Il consumo si calcola da oggi indietro.</p>';
    } else {
      var s = m.summary || summarizeDays([]);
      html += '<p class="muted">Confronto del piano e del consumo stimato nei giorni comparabili; oggi può essere incompleto.</p>';
      html += numbersHtml(s.intake, s.burned, s.balance, !s.withIntake, s.margin, goal, null, 0);
      if (m.start && m.end) html += '<p class="muted">' + esc(shortDate(m.start) + " – " + shortDate(m.end)) + ", estremi compresi.</p>";
      html += averagesHtml(s) + progressHtml(s, goal) + summaryNotes(s);
      if (m.freshness) html += '<p class="muted">' + esc(m.freshness) + "</p>";
      html += realityHtml(m.reality);
      html += chartHtml(m.days, goal);
      if (m.truncated) html += '<p class="muted">Mostro al massimo ' + MAX_DAYS + " giorni.</p>";
      html += rollingHtml(m.context) + dayListHtml(m.days);
    }
    html += '<details class="cal-fold"><summary>Come lo calcolo?</summary><p class="muted cal-method">' + esc(METHOD) + "</p></details>";
    return html;
  }

  function signedBalance(n, margin) {
    if (n == null || !isFinite(n)) return "—";
    var text = (n > 0 ? "+" : "") + itInt(n);
    if (margin) text += " ± " + itInt(margin);
    return text;
  }

  function renderBalanceHtml(pack) {
    var p = pack || {};
    var main = p.main || {};
    var today = p.today;
    var week = p.week;
    var open = p.open ? " open" : "";
    var todayText = today && !today.future ? signedBalance(today.balance, today.margin) : "—";
    var weekText = week ? signedBalance(week.balance, week.margin) : "—";
    var summary = "Oggi (stima) " + todayText + " · Settimana " + weekText;
    if (main.scope === "day" && main.context) {
      var anchor = main.start;
      if (calendarAnchor !== anchor) { calendarAnchor = anchor; calendarDate = anchor; }
      calendarModel = main;
      if (calendarDate && calendarDate !== anchor) main = selectDay(main, calendarDate);
    }
    return '<details class="card cal-balance"' + open + ' data-balance="' + esc(main.scope || "day") + '">' +
      '<summary class="cal-summary"><span>Bilancio</span><b>' + esc(summary) + '</b></summary>' +
      scopeNav(main.scope) +
      rangeControls(main) +
      (main.scope === "day" && main.context ? '<div data-cal-day-view>' + dayNavigation(main) + renderViewHtml(main) + '</div>' : renderViewHtml(main)) +
      "</details>";
  }

  function parseClock(text) {
    var m = /(?:^|\D)(\d{1,2})[:.](\d{2})(?!\d)/.exec(String(text || ""));
    if (!m) return null;
    var h = Number(m[1]);
    var min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  function mealClock(meal) {
    if (!meal) return null;
    var fromField = parseClock(meal.time);
    if (fromField != null) return fromField;
    var fromName = parseClock(meal.name);
    if (fromName != null) return fromName;
    return parseClock(meal.note);
  }

  /**
   * Pasti con kcal e orario (campo time, oppure nel nome o nella nota).
   * Se manca l’orario o le kcal anche di un solo pasto, null: si usa la quota del giorno.
   */
  function mealSlotsForDate(mealPlan, iso) {
    var days = (mealPlan && mealPlan.days) || [];
    var idx = utcDowMon(iso);
    var day = null;
    var i;
    for (i = 0; i < days.length; i++) {
      if (days[i] && weekdayIndexFromName(days[i].name) === idx) { day = days[i]; break; }
    }
    var meals = (day && day.meals) || [];
    if (!meals.length) return null;
    var slots = [];
    for (i = 0; i < meals.length; i++) {
      var meal = meals[i];
      var kcal = meal && meal.macros && meal.macros.kcal != null ? Math.round(Number(meal.macros.kcal)) : null;
      var minute = mealClock(meal);
      if (!(kcal > 0) || minute == null) return null;
      slots.push([minute, kcal]);
    }
    return slots.length ? slots : null;
  }

  function intakeSoFar(planKcal, slots, minuteOfDay, delta) {
    if (planKcal == null || !isFinite(Number(planKcal))) return null;
    var minute = Math.max(0, Math.min(1440, Math.round(Number(minuteOfDay) || 0)));
    var base;
    if (slots && slots.length) {
      base = 0;
      var i;
      for (i = 0; i < slots.length; i++) {
        if (slots[i] && slots[i][0] <= minute) base += Math.round(Number(slots[i][1]) || 0);
      }
    } else {
      base = Math.round(Number(planKcal) * minute / 1440);
    }
    return Math.max(0, base + Math.round(Number(delta) || 0));
  }

  function burnedSoFar(restingFull, activityKcal, minuteOfDay) {
    var minute = Math.max(0, Math.min(1440, Math.round(Number(minuteOfDay) || 0)));
    var rest = Math.round((Number(restingFull) || 0) * minute / 1440);
    var act = Math.max(0, Math.round(Number(activityKcal) || 0));
    return rest + act;
  }

  function clockFromMinute(minute) {
    var m = Math.max(0, Math.min(1439, Math.round(Number(minute) || 0)));
    var h = Math.floor(m / 60);
    var min = m % 60;
    return (h < 10 ? "0" : "") + h + ":" + (min < 10 ? "0" : "") + min;
  }

  function balanceSoFar(input) {
    var o = input || {};
    var minute = Math.max(0, Math.min(1439, Math.round(Number(o.minuteOfDay) || 0)));
    var intake = intakeSoFar(o.planKcal, o.slots || null, minute, o.delta);
    var burned = burnedSoFar(o.restingFull, o.activityKcal, minute);
    var balance = intake == null ? null : (intake - burned);
    var goal = normalizeGoal(o.goal);
    var tone = "none";
    var label = "";
    if (balance != null) {
      var abs = itInt(Math.abs(balance));
      var signed = balance > 0 ? ("+" + abs) : (balance < 0 ? ("-" + abs) : abs);
      label = "Bilancio oggi " + signed + " kcal · " + clockFromMinute(minute);
    }
    return {
      minuteOfDay: minute,
      intake: intake,
      burned: burned,
      balance: balance,
      tone: tone,
      label: label,
      goal: goal
    };
  }

  return {
    sessionDuration: sessionDuration,
    estimateWorkoutKcal: estimateWorkoutKcal,
    estimateNetWorkoutKcal: estimateNetWorkoutKcal,
    estimateTypeKcal: estimateTypeKcal,
    mifflinKcal: mifflinKcal,
    chooseResting: chooseResting,
    adjustedIntake: adjustedIntake,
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
    confirmedMeals: confirmedMeals,
    dailyBalance: dailyBalance,
    summarizeDays: summarizeDays,
    buildView: buildView,
    rollingStats: rollingStats,
    parseClockWindow: parseClockWindow,
    renderViewHtml: renderViewHtml,
    renderBalanceHtml: renderBalanceHtml,
    realityCheck: realityCheck,
    freshnessNote: freshnessNote,
    goalTone: goalTone,
    normalizeGoal: normalizeGoal,
    mealSlotsForDate: mealSlotsForDate,
    intakeSoFar: intakeSoFar,
    burnedSoFar: burnedSoFar,
    balanceSoFar: balanceSoFar,
    KCAL_PER_KG: KCAL_PER_KG,
    METHOD: METHOD
  };
}));
