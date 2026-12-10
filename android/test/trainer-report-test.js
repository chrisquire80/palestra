const assert = require("assert");
const tr = require("../../assets/trainer-report.js");

function test(name, fn) {
  fn();
  console.log("PASS", name);
}

function addDays(iso, days) {
  var p = iso.split("-").map(Number);
  var ms = Date.UTC(p[0], p[1] - 1, p[2]) + days * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function findEx(report, code, name) {
  var scheda = report.schede.filter(function (s) { return s.code === code; })[0];
  assert.ok(scheda, "scheda " + code);
  var ex = scheda.exercises.filter(function (e) { return e.name === name; })[0];
  return { scheda: scheda, ex: ex };
}

const TODAY = "2026-12-10";
const D90 = addDays(TODAY, -90);
const D91 = addDays(TODAY, -91);
const D42 = addDays(TODAY, -42);
const D43 = addDays(TODAY, -43);

function fixture() {
  return [
    { date: "2026-08-01", code: "A", items: [{ name: "Curl", sets: [{ serie: 1, reps: 10, kg: 12 }] }] },
    { date: D91, code: "A", items: [{ name: "French press", sets: [{ serie: 1, reps: 10, kg: 20 }] }] },
    { date: D90, code: "A", items: [{ name: "Dip", sets: [{ serie: 1, reps: 8, kg: 15 }] }] },
    { date: D43, code: "A", items: [{ name: "Panca piana", sets: [{ serie: 1, reps: 3, kg: 99 }] }] },
    { date: D42, code: "A", items: [{ name: "Panca piana", sets: [{ serie: 1, reps: 8, kg: 40 }] }] },
    { date: addDays(TODAY, -28), code: "A", items: [{ name: "Panca piana", sets: [{ serie: 1, reps: 8, kg: 42.5 }] }] },
    { date: addDays(TODAY, -24), code: "B", items: [
      { name: "Affondi", sets: [{ serie: 1, reps: 10, kg: 18 }] },
      { name: "Stacco", sets: [{ serie: 1, reps: 5, kg: 130 }] }
    ] },
    { date: addDays(TODAY, -20), code: "A", items: [{ name: "Alzate laterali", sets: [{ serie: 1, reps: 12, kg: 12 }] }] },
    { date: "2026-06-01", code: "C", items: [{ name: "Lat machine", sets: [{ serie: 1, reps: 10, kg: 40 }] }] },
    { date: addDays(TODAY, -14), code: "A", items: [
      { name: "Squat", sets: [
        { serie: 1, reps: 5, kg: 100, rir: "2", note: "cintura" },
        { serie: 2, reps: 5, kg: 100, rir: "", note: "" }
      ] },
      { name: "Panca piana", sets: [
        { serie: 1, reps: 8, kg: 45, rir: "1", note: "pulita" },
        { serie: 2, reps: 6, kg: 42.5 }
      ] },
      { name: "Rematore", sets: [{ serie: 1, reps: 10, kg: 30 }] }
    ] },
    { date: addDays(TODAY, -10), code: "B", items: [
      { name: "Stacco", sets: [{ serie: 1, reps: 3, kg: 140, rir: "1" }] },
      { name: "Affondi", sets: [{ serie: 1, reps: 10, kg: 20 }] }
    ] }
  ];
}

test("trend is top-set kg over ~6 weeks, record stays the older max", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  const panca = findEx(report, "A", "Panca piana").ex;
  assert.ok(panca, "panca presente");
  assert.strictEqual(panca.trend, "40 → 42,5 → 45");
  assert.ok(panca.trend.indexOf("99") === -1);
  assert.strictEqual(panca.recordKg, 99);
  assert.strictEqual(panca.recordDate, D43);
  assert.strictEqual(D43, "2026-10-28");
  assert.strictEqual(D42, "2026-10-29");
});

test("last session keeps sets, RIR and note, in the latest scheda order", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  const a = report.schede.filter(function (s) { return s.code === "A"; })[0];
  assert.deepStrictEqual(a.exercises.map(function (e) { return e.name; }), [
    "Squat", "Panca piana", "Rematore", "Alzate laterali", "Dip"
  ]);
  assert.strictEqual(a.latestDate, addDays(TODAY, -14));
  const squat = findEx(report, "A", "Squat").ex;
  assert.strictEqual(squat.lastDate, addDays(TODAY, -14));
  assert.strictEqual(squat.setsLabel, "1: 5 × 100 kg · RIR 2 · cintura; 2: 5 × 100 kg");
  assert.strictEqual(squat.sets.length, 2);
  assert.strictEqual(squat.sets[0].rir, "2");
  assert.strictEqual(squat.sets[0].note, "cintura");
  const panca = findEx(report, "A", "Panca piana").ex;
  assert.strictEqual(panca.lastDate, addDays(TODAY, -14));
  assert.strictEqual(panca.setsLabel, "1: 8 × 45 kg · RIR 1 · pulita; 2: 6 × 42,5 kg");
  assert.strictEqual(panca.sets[0].kg, 45);
});

test("90-day filter keeps the boundary day and lists older lifts as not recent", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  const a = report.schede.filter(function (s) { return s.code === "A"; })[0];
  const names = a.exercises.map(function (e) { return e.name; });
  assert.ok(names.indexOf("Dip") !== -1);
  assert.strictEqual(findEx(report, "A", "Dip").ex.lastDate, D90);
  assert.strictEqual(findEx(report, "A", "Dip").ex.trend, "");
  assert.ok(names.indexOf("French press") === -1);
  assert.ok(names.indexOf("Curl") === -1);
  assert.deepStrictEqual(a.stale, ["Curl", "French press"]);
  assert.strictEqual(a.staleLine, "Non fatti di recente: Curl, French press");
  const c = report.schede.filter(function (s) { return s.code === "C"; })[0];
  assert.strictEqual(c.exercises.length, 0);
  assert.strictEqual(c.staleLine, "Non fatti di recente: Lat machine");
});

test("multiple schede stay separate and follow each latest session", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  assert.deepStrictEqual(report.schede.map(function (s) { return s.code; }), ["A", "B", "C"]);
  const b = report.schede.filter(function (s) { return s.code === "B"; })[0];
  assert.deepStrictEqual(b.exercises.map(function (e) { return e.name; }), ["Stacco", "Affondi"]);
  assert.strictEqual(b.latestDate, addDays(TODAY, -10));
  assert.strictEqual(findEx(report, "B", "Stacco").ex.trend, "130 → 140");
  assert.strictEqual(findEx(report, "B", "Stacco").ex.recordKg, 140);
  assert.strictEqual(findEx(report, "B", "Stacco").ex.setsLabel, "1: 3 × 140 kg · RIR 1");
  assert.strictEqual(report.periodFrom, D90);
  assert.strictEqual(report.periodTo, addDays(TODAY, -10));
  assert.strictEqual(report.periodLabel, "dal 11/09/2026 al 30/11/2026 (ultimi 90 giorni)");
  assert.strictEqual(report.generatedOn, TODAY);
  assert.strictEqual(report.empty, false);
});

test("flat top-set falls back to tonnage delta", () => {
  const report = tr.buildTrainerReport([
    { date: "2026-12-01", code: "A", items: [{ name: "Curl", sets: [{ serie: 1, reps: 10, kg: 40 }] }] },
    { date: "2026-12-08", code: "A", items: [{ name: "Curl", sets: [{ serie: 1, reps: 12, kg: 40 }] }] }
  ], { today: TODAY });
  assert.strictEqual(report.schede[0].exercises[0].trend, "tonnellaggio 400 → 480 kg (+80)");
  assert.strictEqual(report.schede[0].exercises[0].recordKg, 40);
});

test("same-day sessions: the earlier array entry is the latest", () => {
  const report = tr.buildTrainerReport([
    { date: "2026-12-10", code: "A", items: [{ name: "Panca", sets: [{ serie: 1, reps: 5, kg: 80, note: "seconda" }] }] },
    { date: "2026-12-10", code: "A", items: [{ name: "Panca", sets: [{ serie: 1, reps: 5, kg: 80, note: "prima" }] }] }
  ], { today: TODAY });
  const ex = report.schede[0].exercises[0];
  assert.strictEqual(ex.setsLabel, "1: 5 × 80 kg · seconda");
  assert.strictEqual(ex.recordKg, 80);
  assert.strictEqual(ex.recordDate, "2026-12-10");
});

test("names match ignoring case, comma decimals parse, input is not mutated", () => {
  const sessions = [
    { date: "2026-11-01", code: "A", items: [{ name: "Panca piana", sets: [{ serie: 1, reps: 8, kg: "40" }] }] },
    { date: "2026-12-01", code: "A", items: [{ name: "panca piana", sets: [{ serie: 1, reps: 8, kg: "42,5" }] }] }
  ];
  const snap = JSON.stringify(sessions);
  const report = tr.buildTrainerReport(sessions, { today: TODAY });
  assert.strictEqual(JSON.stringify(sessions), snap);
  assert.strictEqual(report.schede[0].exercises.length, 1);
  const ex = report.schede[0].exercises[0];
  assert.strictEqual(ex.name, "panca piana");
  assert.strictEqual(ex.trend, "40 → 42,5");
  assert.strictEqual(ex.recordKg, 42.5);
  assert.strictEqual(ex.recordDate, "2026-12-01");
  assert.strictEqual(ex.setsLabel, "1: 8 × 42,5 kg");
});

test("empty history and sessions without exercises", () => {
  assert.strictEqual(tr.buildTrainerReport([], { today: TODAY }).empty, true);
  assert.strictEqual(tr.buildTrainerReport(null, { today: TODAY }).empty, true);
  const blank = tr.buildTrainerReport([
    { date: "2026-12-01", code: "A", items: [] },
    { date: "nope", code: "B" },
    null
  ], { today: TODAY });
  assert.strictEqual(blank.empty, true);
  assert.strictEqual(blank.schede.length, 0);
  assert.strictEqual(blank.periodLabel, "nessuna sessione negli ultimi 90 giorni");
  const lines = tr.trainerReportLines(blank).map(function (l) { return l.text; });
  assert.ok(lines.indexOf("Palestra — report per il trainer") !== -1);
  assert.ok(lines.indexOf("Nessuna sessione da esportare.") !== -1);
});

test("pdf lines carry header, schede, record, trend and the stale line", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  const texts = tr.trainerReportLines(report).map(function (l) { return l.text; });
  assert.strictEqual(texts[0], "Palestra — report per il trainer");
  assert.strictEqual(texts[1], "Generato il 10/12/2026");
  assert.strictEqual(texts[2], "Periodo: dal 11/09/2026 al 30/11/2026 (ultimi 90 giorni)");
  assert.ok(texts.indexOf("Scheda A") !== -1);
  assert.ok(texts.indexOf("Scheda A") < texts.indexOf("Scheda B"));
  assert.ok(texts.indexOf("Scheda B") < texts.indexOf("Scheda C"));
  assert.ok(texts.indexOf("1: 8 × 45 kg · RIR 1 · pulita") !== -1);
  assert.ok(texts.indexOf("Record: 99 kg · 28/10/2026") !== -1);
  assert.ok(texts.indexOf("Andamento: 40 → 42,5 → 45") !== -1);
  assert.ok(texts.indexOf("Andamento: —") !== -1);
  assert.ok(texts.indexOf("Non fatti di recente: Curl, French press") !== -1);
  assert.ok(texts.indexOf("Non fatti di recente: Lat machine") !== -1);
});

test("csv has one row per recent exercise and italian separators", () => {
  const report = tr.buildTrainerReport(fixture(), { today: TODAY });
  const csv = tr.buildTrainerReportCsv(report);
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF);
  const body = csv.replace(/^\uFEFF/, "").replace(/\r\n$/, "");
  const rows = body.split("\r\n");
  assert.strictEqual(rows[0], "Scheda;Esercizio;Ultima data;Serie x Rip x Kg;Record kg;Data record;Andamento");
  assert.strictEqual(rows.length, 8);
  assert.ok(rows[1].indexOf("A;Squat;") === 0);
  assert.ok(rows[2].indexOf("A;Panca piana;26/11/2026;") === 0);
  assert.ok(rows[2].indexOf("40 → 42,5 → 45") !== -1);
  assert.ok(rows[2].indexOf(";99;28/10/2026;") !== -1);
  assert.ok(csv.indexOf('"1: 5 × 100 kg · RIR 2 · cintura; 2: 5 × 100 kg"') !== -1);
  assert.ok(csv.indexOf("French press") === -1);
  assert.ok(csv.indexOf("Lat machine") === -1);
  assert.ok(csv.indexOf("Dip") !== -1);
  const named = tr.buildTrainerReport([
    { date: "2026-12-01", code: "A", items: [{ name: "=Somma", sets: [{ serie: 1, reps: 5, kg: 20, note: "=1+1" }] }] }
  ], { today: TODAY });
  const csv2 = tr.buildTrainerReportCsv(named);
  assert.ok(csv2.indexOf("'=Somma") !== -1);
  assert.ok(csv2.indexOf("1: 5 × 20 kg · =1+1") !== -1);
});
