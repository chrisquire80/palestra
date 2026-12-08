/* Palestra calc: gamification e calcoli puri (XP, livelli, streak, record, 1RM Epley). Nessun accesso al DOM. */
var GM_XP = { set: 10, per100kg: 1, session: 100, pr: 50, week: 150 };
var GM_PR_ORDER = ['load', 'epley', 'reps', 'vol'];
var GM_LEVEL_NAMES = ['Matricola', 'Apprendista', 'Costante', 'Tenace', 'Guerriero', 'Atleta', 'Veterano', 'Colosso', 'Titano', 'Leggenda'];

function gmLevelFloor(n) { return 150 * n * (n - 1); }
function gmLevelFor(xp) {
  var n = 1;
  while (gmLevelFloor(n + 1) <= xp) n += 1;
  return n;
}
function gmLevelName(n) {
  if (n <= GM_LEVEL_NAMES.length) return GM_LEVEL_NAMES[n - 1];
  return 'Leggenda ' + (n - GM_LEVEL_NAMES.length + 1);
}
function gmLevelInfo(xp) {
  var n = gmLevelFor(xp);
  var floor = gmLevelFloor(n);
  var next = gmLevelFloor(n + 1);
  return { n: n, name: gmLevelName(n), xp: xp, floor: floor, next: next, pct: Math.round(((xp - floor) / (next - floor)) * 100), toNext: next - xp };
}

function gmDateMs(iso) { return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))); }
function gmAdd(iso, days) { return new Date(gmDateMs(iso) + days * 86400000).toISOString().slice(0, 10); }
function gmDow(iso) { return (new Date(gmDateMs(iso)).getUTCDay() + 6) % 7; }
function gmWeekStart(iso) { return gmAdd(iso, -gmDow(iso)); }
function gmRound1(x) { return Math.round(x * 10) / 10; }
function gmEpley(kg, reps) { return gmRound1(kg * (1 + reps / 30)); }
function gmKey(kg) { return (Math.round(kg * 10) / 10).toFixed(1); }

function gmNewBest() { return { maxLoad: 0, maxLoadD: '', e1rm: 0, e1rmD: '', e1rmLoad: 0, e1rmReps: 0, setVol: 0, setVolD: '', setVolKg: 0, setVolReps: 0, repsAt: {}, sessions: 0, lastD: '' }; }

// Improvements a single set would bring over `best` (null = first time: no celebration). Does not mutate.
function gmEvalSet(best, kg, reps) {
  var out = [];
  if (!best || !(kg > 0) || !(reps > 0)) return out;
  if (kg > best.maxLoad + 1e-6) out.push({ type: 'load', label: 'Carico max', value: gmRound1(kg), previous: best.maxLoad || null, unit: 'kg', reps: reps });
  var e = gmEpley(kg, reps);
  if (e > best.e1rm + 1e-6) out.push({ type: 'epley', label: '1RM stimato', value: e, previous: best.e1rm || null, unit: 'kg', reps: reps, load: gmRound1(kg) });
  var key = gmKey(kg);
  if (best.repsAt[key] != null && reps > best.repsAt[key]) out.push({ type: 'reps', label: 'Ripetizioni a ' + String(gmRound1(kg)).replace('.', ',') + ' kg', value: reps, previous: best.repsAt[key], unit: 'rip', load: gmRound1(kg) });
  var vol = gmRound1(kg * reps);
  if (vol > best.setVol + 1e-6) out.push({ type: 'vol', label: 'Volume serie', value: vol, previous: best.setVol || null, unit: 'kg', reps: reps, load: gmRound1(kg) });
  return out;
}

function gmApplySet(best, kg, reps, date) {
  if (!(kg > 0) || !(reps > 0)) return;
  if (kg > best.maxLoad) { best.maxLoad = gmRound1(kg); best.maxLoadD = date; }
  var e = gmEpley(kg, reps);
  if (e > best.e1rm) { best.e1rm = e; best.e1rmD = date; best.e1rmLoad = gmRound1(kg); best.e1rmReps = reps; }
  var key = gmKey(kg);
  if (best.repsAt[key] == null || reps > best.repsAt[key]) best.repsAt[key] = reps;
  var vol = gmRound1(kg * reps);
  if (vol > best.setVol) { best.setVol = vol; best.setVolD = date; best.setVolKg = gmRound1(kg); best.setVolReps = reps; }
}

var GM_BADGES = [
  { id: 'first', name: 'Prima volta', desc: 'Completa la tua prima sessione.', emoji: '🏁', m: 'sessions', t: 1 },
  { id: 'sess10', name: 'Decina', desc: '10 sessioni completate.', emoji: '🔟', m: 'sessions', t: 10 },
  { id: 'sess25', name: 'Quarto di cento', desc: '25 sessioni completate.', emoji: '💪', m: 'sessions', t: 25 },
  { id: 'sess50', name: 'Mezzo centinaio', desc: '50 sessioni completate.', emoji: '🥈', m: 'sessions', t: 50 },
  { id: 'sess100', name: 'Centurione', desc: '100 sessioni completate.', emoji: '🥇', m: 'sessions', t: 100 },
  { id: 'pr1', name: 'Primo record', desc: 'Batti il tuo primo record personale.', emoji: '🏆', m: 'prs', t: 1 },
  { id: 'pr5', name: 'Cacciatore di record', desc: '5 sessioni con un nuovo record.', emoji: '🎯', m: 'prs', t: 5 },
  { id: 'pr25', name: 'Spacca-record', desc: '25 sessioni con un nuovo record.', emoji: '💥', m: 'prs', t: 25 },
  { id: 'ton10', name: '10 tonnellate', desc: '10.000 kg sollevati in totale.', emoji: '🏗️', m: 'tonnage', t: 10000 },
  { id: 'ton50', name: '50 tonnellate', desc: '50.000 kg sollevati in totale.', emoji: '🚛', m: 'tonnage', t: 50000 },
  { id: 'ton100', name: '100 tonnellate', desc: '100.000 kg sollevati in totale.', emoji: '🚢', m: 'tonnage', t: 100000 },
  { id: 'ton250', name: '250 tonnellate', desc: '250.000 kg sollevati in totale.', emoji: '🌋', m: 'tonnage', t: 250000 },
  { id: 'sets100', name: '100 serie', desc: '100 serie registrate.', emoji: '🔁', m: 'sets', t: 100 },
  { id: 'sets500', name: '500 serie', desc: '500 serie registrate.', emoji: '⚙️', m: 'sets', t: 500 },
  { id: 'sets1000', name: '1000 serie', desc: '1000 serie registrate.', emoji: '🔩', m: 'sets', t: 1000 },
  { id: 'perfect', name: 'Settimana perfetta', desc: 'Raggiungi l’obiettivo di sessioni in una settimana.', emoji: '⭐', m: 'perfect', t: 1 },
  { id: 'streak2', name: 'Due di fila', desc: '2 settimane di fila con l’obiettivo raggiunto.', emoji: '✌️', m: 'bestStreak', t: 2 },
  { id: 'streak4', name: 'Un mese di fuoco', desc: '4 settimane di fila con l’obiettivo raggiunto.', emoji: '🔥', m: 'bestStreak', t: 4 },
  { id: 'streak8', name: 'Inarrestabile', desc: '8 settimane di fila con l’obiettivo raggiunto.', emoji: '🚀', m: 'bestStreak', t: 8 },
  { id: 'streak12', name: 'Una stagione', desc: '12 settimane di fila con l’obiettivo raggiunto.', emoji: '👑', m: 'bestStreak', t: 12 }
];

// Weekly session goal suggested from history: median of the last completed active weeks, clamped 2..5.
function gmAutoGoal(weekDays, todayWeek) {
  var counts = [];
  var keys = Object.keys(weekDays).sort();
  var i;
  for (i = 0; i < keys.length; i++) if (keys[i] < todayWeek) counts.push(Object.keys(weekDays[keys[i]]).length);
  counts = counts.slice(-6);
  if (!counts.length) return 3;
  counts.sort(function (a, b) { return a - b; });
  var mid = counts.length / 2;
  var med = counts.length % 2 ? counts[Math.floor(mid)] : (counts[mid - 1] + counts[mid]) / 2;
  return Math.max(2, Math.min(5, Math.round(med)));
}

function gmStreakAt(weekDays, goal, weekKey) {
  var cursor = weekKey;
  var cnt = function (k) { return weekDays[k] ? Object.keys(weekDays[k]).length : 0; };
  if (cnt(cursor) < goal) cursor = gmAdd(cursor, -7);
  var n = 0;
  while (cnt(cursor) >= goal) { n += 1; cursor = gmAdd(cursor, -7); }
  return n;
}

function gmCompute(lite, opts) {
  opts = opts || {};
  var sessions = (lite || []).slice().sort(function (a, b) { return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });
  var today = opts.today || (sessions.length ? sessions[sessions.length - 1].d : '2000-01-03');
  var todayWeek = gmWeekStart(today);
  var weekDaysAll = {};
  var i, j, k;
  for (i = 0; i < sessions.length; i++) {
    var wk0 = gmWeekStart(sessions[i].d);
    if (!weekDaysAll[wk0]) weekDaysAll[wk0] = {};
    weekDaysAll[wk0][sessions[i].d] = true;
  }
  var goalAuto = !(Number(opts.weeklyGoal) >= 1 && Number(opts.weeklyGoal) <= 7);
  var goal = goalAuto ? gmAutoGoal(weekDaysAll, todayWeek) : Math.round(Number(opts.weeklyGoal));

  var bests = {};
  var weekDays = {};
  var weekVol = {};
  var weekBonus = {};
  var m = { sessions: 0, sets: 0, tonnage: 0, prs: 0, perfect: 0, bestStreak: 0, xp: 0 };
  var unlocked = {};
  var timeline = [];
  var perfectWeeks = {};

  for (i = 0; i < sessions.length; i++) {
    var s = sessions[i];
    var wk = gmWeekStart(s.d);
    var xpBefore = m.xp;
    var prByEx = [];
    for (j = 0; j < (s.ex || []).length; j++) {
      var ex = s.ex[j];
      if (!ex || !ex.n) continue;
      var had = !!bests[ex.n];
      var best = bests[ex.n] || (bests[ex.n] = gmNewBest());
      var items = {};
      var order = [];
      for (k = 0; k < (ex.k || []).length; k++) {
        var kg = Number(ex.k[k][0]);
        var reps = Number(ex.k[k][1]);
        if (!(kg > 0) || !(reps > 0)) continue;
        if (had) {
          var found = gmEvalSet(best, kg, reps);
          var f;
          for (f = 0; f < found.length; f++) {
            var it = found[f];
            var ik = it.type + (it.type === 'reps' ? '|' + it.load : '');
            if (!items[ik]) { items[ik] = it; order.push(ik); } else { it.previous = items[ik].previous; items[ik] = it; }
          }
        }
        gmApplySet(best, kg, reps, s.d);
      }
      best.sessions += 1;
      best.lastD = s.d;
      if (order.length) {
        var list = [];
        for (k = 0; k < order.length; k++) list.push(items[order[k]]);
        list.sort(function (a, b) { return GM_PR_ORDER.indexOf(a.type) - GM_PR_ORDER.indexOf(b.type); });
        prByEx.push({ name: ex.n, items: list });
      }
    }
    var newWeekDate = !(weekDays[wk] && weekDays[wk][s.d]);
    if (!weekDays[wk]) weekDays[wk] = {};
    weekDays[wk][s.d] = true;
    weekVol[wk] = (weekVol[wk] || 0) + (Number(s.t) || 0);
    m.sessions += 1;
    m.sets += Number(s.s) || 0;
    m.tonnage = gmRound1(m.tonnage + (Number(s.t) || 0));
    if (prByEx.length) m.prs += 1;
    var weekMetNow = Object.keys(weekDays[wk]).length >= goal;
    var bonus = 0;
    if (weekMetNow && !weekBonus[wk]) { weekBonus[wk] = true; bonus = GM_XP.week; m.perfect += 1; perfectWeeks[wk] = true; }
    var streak = gmStreakAt(weekDays, goal, wk);
    if (streak > m.bestStreak) m.bestStreak = streak;
    var xpParts = {
      sets: (Number(s.s) || 0) * GM_XP.set,
      volume: Math.floor((Number(s.t) || 0) / 100) * GM_XP.per100kg,
      session: GM_XP.session,
      prs: prByEx.length * GM_XP.pr,
      week: bonus
    };
    var gain = xpParts.sets + xpParts.volume + xpParts.session + xpParts.prs + xpParts.week;
    m.xp += gain;
    var newBadges = [];
    var b;
    for (b = 0; b < GM_BADGES.length; b++) {
      var bd = GM_BADGES[b];
      if (!unlocked[bd.id] && m[bd.m] >= bd.t) { unlocked[bd.id] = s.d; newBadges.push(bd.id); }
    }
    var prCount = 0;
    for (k = 0; k < prByEx.length; k++) prCount += prByEx[k].items.length;
    timeline.push({
      date: s.d, code: s.c || '', sets: Number(s.s) || 0, tonnage: gmRound1(Number(s.t) || 0),
      xp: gain, xpParts: xpParts, xpTotal: m.xp, levelBefore: gmLevelFor(xpBefore), levelAfter: gmLevelFor(m.xp),
      prs: prByEx, prCount: prCount, newBadges: newBadges, weekCount: Object.keys(weekDays[wk]).length, streak: streak
    });
  }

  // Current week / challenge
  var curCount = weekDaysAll[todayWeek] ? Object.keys(weekDaysAll[todayWeek]).length : 0;
  var prevWeek = gmAdd(todayWeek, -7);
  var curVol = 0;
  var prevVol = 0;
  for (i = 0; i < sessions.length; i++) {
    var wkx = gmWeekStart(sessions[i].d);
    if (wkx === todayWeek) curVol += Number(sessions[i].t) || 0;
    else if (wkx === prevWeek) prevVol += Number(sessions[i].t) || 0;
  }
  var challenge = null;
  if (prevVol > 0) {
    var target = Math.ceil((prevVol * 1.05) / 10) * 10;
    challenge = { prev: gmRound1(prevVol), target: target, current: gmRound1(curVol), pct: Math.min(100, Math.round((curVol / target) * 100)), done: curVol >= target };
  }
  var weekHistory = [];
  for (i = 5; i >= 0; i--) {
    var wkh = gmAdd(todayWeek, -7 * i);
    var cntH = weekDaysAll[wkh] ? Object.keys(weekDaysAll[wkh]).length : 0;
    var volH = 0;
    for (j = 0; j < sessions.length; j++) if (gmWeekStart(sessions[j].d) === wkh) volH += Number(sessions[j].t) || 0;
    weekHistory.push({ start: wkh, sessions: cntH, volume: gmRound1(volH), met: cntH >= goal, current: wkh === todayWeek });
  }
  var streakNow = gmStreakAt(weekDaysAll, goal, todayWeek);

  var badges = [];
  var bi;
  for (bi = 0; bi < GM_BADGES.length; bi++) {
    var bdef = GM_BADGES[bi];
    badges.push({ id: bdef.id, name: bdef.name, desc: bdef.desc, emoji: bdef.emoji, unlocked: !!unlocked[bdef.id], date: unlocked[bdef.id] || '', cur: Math.min(m[bdef.m], bdef.t), target: bdef.t, metric: bdef.m });
  }

  var records = [];
  var names = Object.keys(bests).sort(function (a, b) { return a.localeCompare(b, 'it'); });
  for (i = 0; i < names.length; i++) {
    var bb = bests[names[i]];
    if (!(bb.maxLoad > 0)) continue;
    records.push({
      name: names[i], maxLoad: bb.maxLoad, maxLoadDate: bb.maxLoadD, maxLoadReps: bb.repsAt[gmKey(bb.maxLoad)] || null,
      e1rm: bb.e1rm, e1rmDate: bb.e1rmD, e1rmLoad: bb.e1rmLoad, e1rmReps: bb.e1rmReps,
      setVol: bb.setVol, setVolDate: bb.setVolD, setVolKg: bb.setVolKg, setVolReps: bb.setVolReps, sessions: bb.sessions
    });
  }

  return {
    version: 1,
    goal: goal, goalAuto: goalAuto,
    totals: { sessions: m.sessions, sets: m.sets, tonnage: gmRound1(m.tonnage), prs: m.prs, xp: m.xp, perfectWeeks: m.perfect },
    level: gmLevelInfo(m.xp),
    week: { start: todayWeek, sessions: curCount, goal: goal, met: curCount >= goal, volume: gmRound1(curVol), prevVolume: gmRound1(prevVol) },
    streak: { weeks: streakNow, best: m.bestStreak },
    challenge: challenge,
    weekHistory: weekHistory,
    badges: badges,
    records: records,
    timeline: timeline,
    bests: bests
  };
}

// Converts the app's `recent` session summaries (newest first, with items) into lite sessions.
function gmLiteFromRecent(recent) {
  var out = [];
  var i, j, k;
  for (i = (recent || []).length - 1; i >= 0; i--) {
    var r = recent[i];
    if (!r || !r.date) continue;
    var ex = [];
    for (j = 0; j < (r.items || []).length; j++) {
      var it = r.items[j];
      var ks = [];
      for (k = 0; k < (it.sets || []).length; k++) {
        var kg = Number(it.sets[k].kg);
        var rp = Number(it.sets[k].reps);
        if (kg > 0 && rp > 0) ks.push([kg, rp]);
      }
      if (ks.length) ex.push({ n: it.name, k: ks });
    }
    out.push({ d: r.date, c: r.code || '', s: Number(r.sets) || 0, t: Number(r.tonnage) || 0, ex: ex });
  }
  return out;
}
