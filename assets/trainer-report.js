/* Palestra: report per il trainer.
   Per ogni scheda (data.recent[].code) riassume gli esercizi nell'ordine
   dell'ultima sessione: serie dell'ultima volta, record di carico e
   andamento del top set nelle ultime ~6 settimane. Gli esercizi non fatti
   da oltre 90 giorni finiscono nella riga "Non fatti di recente".
   A parità di data vince la sessione che viene prima nell'array
   (data.recent è ordinato dal più recente).
   UMD: browser (window.PalestraTrainerReport) + test Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PalestraTrainerReport = factory();
  }
}(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var RECENT_DAYS = 90;
  var TREND_DAYS = 42;
  var TREND_CAP = 8;

  function parseIso(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var ms = Date.UTC(y, mo - 1, d);
    var dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return ms;
  }

  function daysBetween(fromIso, toIso) {
    var a = parseIso(fromIso);
    var b = parseIso(toIso);
    if (a == null || b == null) return 999999;
    return Math.round((b - a) / 86400000);
  }

  function fmtItDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return "";
    return m[3] + "/" + m[2] + "/" + m[1];
  }

  function fmtKg(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    var x = Math.round(n * 10) / 10;
    if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
    return String(x).replace(".", ",");
  }

  function num(value) {
    if (value == null) return null;
    if (typeof value === "number") return isFinite(value) ? value : null;
    var text = String(value).trim().replace(/\s/g, "").replace(",", ".");
    if (!text) return null;
    var n = Number(text);
    return isFinite(n) ? n : null;
  }

  function normName(name) {
    return String(name == null ? "" : name).trim().toLowerCase();
  }

  function displayName(name) {
    return String(name == null ? "" : name).trim();
  }

  function pad2(n) {
    n = String(n);
    return n.length < 2 ? "0" + n : n;
  }

  function resolveToday(list, today) {
    if (parseIso(today)) return String(today);
    var i;
    var best = "";
    for (i = 0; i < list.length; i++) {
      if (list[i] && parseIso(list[i].date) && String(list[i].date) > best) best = String(list[i].date);
    }
    if (best) return best;
    var now = new Date();
    return now.getUTCFullYear() + "-" + pad2(now.getUTCMonth() + 1) + "-" + pad2(now.getUTCDate());
  }

  function compareCode(a, b) {
    if (a === b) return 0;
    if (a === "\u2014") return 1;
    if (b === "\u2014") return -1;
    return String(a).localeCompare(String(b), "it");
  }

  function normSet(set, idx) {
    var src = set || {};
    var serie = (src.serie != null && String(src.serie) !== "") ? src.serie : (idx + 1);
    return {
      serie: serie,
      reps: num(src.reps),
      kg: num(src.kg),
      rir: String(src.rir == null ? "" : src.rir).trim(),
      note: String(src.note == null ? "" : src.note).trim()
    };
  }

  function formatSetLine(set, idx) {
    var serie = (set.serie != null && String(set.serie) !== "") ? String(set.serie) : String(idx + 1);
    var reps = set.reps;
    var kg = set.kg;
    var core = serie + ": ";
    if (reps != null && kg != null && kg > 0) core += fmtKg(reps) + " \u00d7 " + fmtKg(kg) + " kg";
    else if (reps != null) core += fmtKg(reps) + " rip";
    else if (kg != null && kg > 0) core += fmtKg(kg) + " kg";
    else core += "\u2014";
    if (set.rir) core += " \u00b7 RIR " + set.rir;
    if (set.note) core += " \u00b7 " + set.note;
    return core;
  }

  function topSetKg(sets) {
    var best = null;
    var i;
    var kg;
    for (i = 0; i < sets.length; i++) {
      kg = sets[i].kg;
      if (kg == null || !(kg > 0)) continue;
      if (best == null || kg > best) best = kg;
    }
    return best;
  }

  function setTonnage(sets) {
    var sum = 0;
    var any = false;
    var i;
    var reps;
    var kg;
    var v;
    for (i = 0; i < sets.length; i++) {
      reps = sets[i].reps;
      kg = sets[i].kg;
      if (reps == null || kg == null || !(reps > 0) || !(kg > 0)) continue;
      v = reps * kg;
      if (!isFinite(v)) continue;
      sum += v;
      any = true;
    }
    if (!any) return null;
    return Math.round(sum * 10) / 10;
  }

  function allSame(vals) {
    var i;
    for (i = 1; i < vals.length; i++) {
      if (vals[i] !== vals[0]) return false;
    }
    return vals.length > 0;
  }

  function formatTonnageDelta(vals) {
    var first = vals[0];
    var last = vals[vals.length - 1];
    var delta = Math.round((last - first) * 10) / 10;
    var sign = delta > 0 ? "+" : "";
    return "tonnellaggio " + fmtKg(first) + " \u2192 " + fmtKg(last) + " kg (" + sign + fmtKg(delta) + ")";
  }

  function buildTrend(occurrences, today, trendDays) {
    var picked = [];
    var i;
    var age;
    for (i = 0; i < occurrences.length; i++) {
      age = daysBetween(occurrences[i].date, today);
      if (age > trendDays) continue;
      picked.push(occurrences[i]);
    }
    if (picked.length > TREND_CAP) picked = picked.slice(picked.length - TREND_CAP);
    var kgs = [];
    var tons = [];
    var top;
    var ton;
    for (i = 0; i < picked.length; i++) {
      top = topSetKg(picked[i].sets);
      ton = setTonnage(picked[i].sets);
      if (top != null) kgs.push(top);
      if (ton != null) tons.push(ton);
    }
    if (kgs.length >= 2 && allSame(kgs) && tons.length >= 2 && tons[0] !== tons[tons.length - 1]) {
      return formatTonnageDelta(tons);
    }
    if (kgs.length >= 1) return kgs.map(fmtKg).join(" \u2192 ");
    if (tons.length >= 2) return formatTonnageDelta(tons);
    if (tons.length === 1) return "tonnellaggio " + fmtKg(tons[0]) + " kg";
    return "";
  }

  function bestLoad(occurrences) {
    var best = null;
    var date = "";
    var bestIndex = 0;
    var i;
    var j;
    var kg;
    var occ;
    for (i = 0; i < occurrences.length; i++) {
      occ = occurrences[i];
      for (j = 0; j < occ.sets.length; j++) {
        kg = occ.sets[j].kg;
        if (kg == null || !(kg > 0)) continue;
        if (best == null || kg > best || (kg === best && occ.date > date) || (kg === best && occ.date === date && occ.index < bestIndex)) {
          best = kg;
          date = occ.date;
          bestIndex = occ.index;
        }
      }
    }
    return { kg: best, date: date };
  }

  function setsOfItem(item) {
    var raw = (item && Array.isArray(item.sets)) ? item.sets : [];
    var out = [];
    var i;
    for (i = 0; i < raw.length; i++) out.push(normSet(raw[i], i));
    return out;
  }

  function buildScheda(group, today, recentDays, trendDays) {
    var sessions = group.sessions.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return b.index - a.index;
    });
    var latest = sessions[sessions.length - 1];
    var map = {};
    var s;
    var k;
    var item;
    var key;
    var seenInSession;
    for (s = 0; s < sessions.length; s++) {
      seenInSession = {};
      var items = sessions[s].items || [];
      for (k = 0; k < items.length; k++) {
        item = items[k] || {};
        key = normName(item.name);
        if (!key || seenInSession[key]) {
          if (key && seenInSession[key]) {
            var extra = setsOfItem(item);
            var prev = map[key].occurrences[map[key].occurrences.length - 1];
            if (prev && prev.date === sessions[s].date && prev.index === sessions[s].index) {
              prev.sets = prev.sets.concat(extra);
            }
          }
          continue;
        }
        seenInSession[key] = true;
        if (!map[key]) map[key] = { name: displayName(item.name), occurrences: [] };
        map[key].name = displayName(item.name);
        map[key].occurrences.push({
          date: sessions[s].date,
          index: sessions[s].index,
          sets: setsOfItem(item)
        });
      }
    }

    var latestKeys = [];
    var seenLatest = {};
    var latestItems = (latest && latest.items) || [];
    for (k = 0; k < latestItems.length; k++) {
      key = normName((latestItems[k] || {}).name);
      if (!key || seenLatest[key]) continue;
      seenLatest[key] = true;
      latestKeys.push(key);
    }

    var otherKeys = [];
    for (key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key) && !seenLatest[key]) otherKeys.push(key);
    }
    otherKeys.sort(function (a, b) {
      var da = map[a].occurrences[map[a].occurrences.length - 1].date;
      var db = map[b].occurrences[map[b].occurrences.length - 1].date;
      if (da !== db) return da < db ? 1 : -1;
      return map[a].name.localeCompare(map[b].name, "it");
    });

    var exercises = [];
    var stale = [];
    function classify(exKey) {
      var ex = map[exKey];
      if (!ex) return;
      var last = ex.occurrences[ex.occurrences.length - 1];
      var age = daysBetween(last.date, today);
      if (age > recentDays) {
        stale.push(ex.name);
        return;
      }
      var labels = [];
      var i;
      for (i = 0; i < last.sets.length; i++) labels.push(formatSetLine(last.sets[i], i));
      var record = bestLoad(ex.occurrences);
      exercises.push({
        name: ex.name,
        lastDate: last.date,
        sets: last.sets,
        setsLabel: labels.join("; "),
        recordKg: record.kg,
        recordDate: record.date || "",
        trend: buildTrend(ex.occurrences, today, trendDays)
      });
    }

    for (k = 0; k < latestKeys.length; k++) classify(latestKeys[k]);
    for (k = 0; k < otherKeys.length; k++) classify(otherKeys[k]);

    stale.sort(function (a, b) { return a.localeCompare(b, "it"); });

    return {
      code: group.code,
      latestDate: latest ? latest.date : "",
      exercises: exercises,
      stale: stale,
      staleLine: stale.length ? ("Non fatti di recente: " + stale.join(", ")) : ""
    };
  }

  function periodLabel(from, to, recentDays) {
    if (!from || !to) return "nessuna sessione negli ultimi " + recentDays + " giorni";
    return "dal " + fmtItDate(from) + " al " + fmtItDate(to) + " (ultimi " + recentDays + " giorni)";
  }

  function buildTrainerReport(sessions, options) {
    var opts = options || {};
    var recentDays = opts.recentDays != null ? Number(opts.recentDays) : RECENT_DAYS;
    var trendDays = opts.trendDays != null ? Number(opts.trendDays) : TREND_DAYS;
    if (!isFinite(recentDays) || recentDays < 0) recentDays = RECENT_DAYS;
    if (!isFinite(trendDays) || trendDays < 0) trendDays = TREND_DAYS;
    var list = Array.isArray(sessions) ? sessions : [];
    var today = resolveToday(list, opts.today);
    var byCode = {};
    var groups = [];
    var i;
    var s;
    var code;
    var g;
    for (i = 0; i < list.length; i++) {
      s = list[i];
      if (!s || !parseIso(s.date)) continue;
      code = String(s.code == null ? "" : s.code).trim() || "\u2014";
      g = byCode[code];
      if (!g) {
        g = { code: code, sessions: [] };
        byCode[code] = g;
        groups.push(g);
      }
      g.sessions.push({
        date: String(s.date),
        index: i,
        items: Array.isArray(s.items) ? s.items : []
      });
    }
    groups.sort(function (a, b) { return compareCode(a.code, b.code); });

    var schede = [];
    var periodFrom = "";
    var periodTo = "";
    for (i = 0; i < groups.length; i++) {
      var built = buildScheda(groups[i], today, recentDays, trendDays);
      if (!built.exercises.length && !built.stale.length) continue;
      schede.push(built);
      var sess = groups[i].sessions;
      var j;
      for (j = 0; j < sess.length; j++) {
        if (!sess[j].items.length) continue;
        var named = false;
        var t;
        for (t = 0; t < sess[j].items.length; t++) {
          if (normName((sess[j].items[t] || {}).name)) { named = true; break; }
        }
        if (!named) continue;
        if (daysBetween(sess[j].date, today) > recentDays) continue;
        if (!periodFrom || sess[j].date < periodFrom) periodFrom = sess[j].date;
        if (!periodTo || sess[j].date > periodTo) periodTo = sess[j].date;
      }
    }

    var any = false;
    for (i = 0; i < schede.length; i++) {
      if (schede[i].exercises.length || schede[i].stale.length) any = true;
    }

    return {
      empty: !any,
      generatedOn: today,
      periodFrom: periodFrom,
      periodTo: periodTo,
      periodLabel: periodLabel(periodFrom, periodTo, recentDays),
      recentDays: recentDays,
      trendDays: trendDays,
      schede: schede
    };
  }

  function trainerReportLines(report) {
    var r = report || {};
    var lines = [];
    function add(font, size, text, indent, spaceBefore) {
      lines.push({
        font: font,
        size: size,
        text: text,
        indent: indent || 0,
        spaceBefore: spaceBefore || 0
      });
    }
    add("F2", 16, "Palestra \u2014 report per il trainer", 0, 0);
    add("F1", 10, "Generato il " + fmtItDate(r.generatedOn || ""), 0, 2);
    add("F1", 10, "Periodo: " + (r.periodLabel || "\u2014"), 0, 0);
    if (r.empty || !(r.schede || []).length) {
      add("F1", 11, "Nessuna sessione da esportare.", 0, 12);
      return lines;
    }
    var s;
    var e;
    var k;
    var ex;
    var sch;
    for (s = 0; s < r.schede.length; s++) {
      sch = r.schede[s];
      add("F2", 13, "Scheda " + sch.code, 0, 12);
      add("F1", 10, "Ultima sessione: " + fmtItDate(sch.latestDate), 0, 1);
      var exs = sch.exercises || [];
      for (e = 0; e < exs.length; e++) {
        ex = exs[e];
        add("F2", 11, ex.name, 8, 8);
        add("F1", 9, "Ultima sessione: " + fmtItDate(ex.lastDate), 16, 1);
        if (!ex.sets || !ex.sets.length) add("F1", 9, "Nessuna serie registrata.", 16, 0);
        else {
          for (k = 0; k < ex.sets.length; k++) add("F1", 9, formatSetLine(ex.sets[k], k), 16, 0);
        }
        if (ex.recordKg != null) add("F1", 9, "Record: " + fmtKg(ex.recordKg) + " kg \u00b7 " + fmtItDate(ex.recordDate), 16, 1);
        else add("F1", 9, "Record: \u2014", 16, 1);
        add("F1", 9, "Andamento: " + (ex.trend || "\u2014"), 16, 0);
      }
      if (sch.staleLine) add("F1", 9, sch.staleLine, 8, 8);
    }
    return lines;
  }

  function csvCell(value) {
    var s = value == null ? "" : String(value);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    if (/[";\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function buildTrainerReportCsv(report) {
    var lines = ["Scheda;Esercizio;Ultima data;Serie x Rip x Kg;Record kg;Data record;Andamento"];
    var schede = (report && report.schede) || [];
    var s;
    var e;
    var ex;
    var sch;
    for (s = 0; s < schede.length; s++) {
      sch = schede[s];
      var exs = sch.exercises || [];
      for (e = 0; e < exs.length; e++) {
        ex = exs[e];
        lines.push([
          csvCell(sch.code),
          csvCell(ex.name),
          csvCell(fmtItDate(ex.lastDate)),
          csvCell(ex.setsLabel || ""),
          csvCell(ex.recordKg == null ? "" : fmtKg(ex.recordKg)),
          csvCell(ex.recordDate ? fmtItDate(ex.recordDate) : ""),
          csvCell(ex.trend || "")
        ].join(";"));
      }
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  return {
    RECENT_DAYS: RECENT_DAYS,
    TREND_DAYS: TREND_DAYS,
    buildTrainerReport: buildTrainerReport,
    trainerReportLines: trainerReportLines,
    buildTrainerReportCsv: buildTrainerReportCsv
  };
}));
