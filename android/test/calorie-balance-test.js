const assert = require("assert");
const fs = require("fs");
const path = require("path");
const bal = require("../../assets/calorie-balance.js");

const ROOT = path.resolve(__dirname, "../..");

function test(name, fn) {
  fn();
  console.log("PASS", name);
}

function dayMs(iso, h, min) {
  // Europe/Rome in December is UTC+1.
  const utcH = h - 1;
  return Date.parse(iso + "T" + String(utcH).padStart(2, "0") + ":" + String(min).padStart(2, "0") + ":00Z");
}

test("MET estimate matches the strength formula used on Android", () => {
  assert.strictEqual(bal.estimateWorkoutKcal(0, 80, 12, 5000), 0);
  assert.strictEqual(bal.estimateWorkoutKcal(60, 80, 10, 2000), 400);
  const hard = bal.estimateWorkoutKcal(60, 80, 30, 14000);
  assert.ok(hard > 400 && hard <= 560, "hard session " + hard);
  assert.strictEqual(bal.restingKcal(80, 0), 1760);
  assert.strictEqual(bal.restingKcal(80, 1680), 1680);
  assert.strictEqual(bal.stepsKcal(8000, 80), 320);
});

test("Palestra-only workout is always added, with resting, and no Health lines", () => {
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    mealPlan: { days: [{ name: "Lunedì", totals: { kcal: 2100 } }] },
    sessions: [{ date: "2026-12-14", code: "A", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: { energyDays: [{ date: "2026-12-14" }], workouts: [], stepsByDay: [] }
  });
  assert.strictEqual(day.intake, 2100);
  const palestra = day.lines.filter((l) => l.source === "palestra");
  assert.strictEqual(palestra.length, 1);
  assert.strictEqual(palestra[0].label, "Scheda A");
  assert.strictEqual(palestra[0].kcal, 323);
  assert.strictEqual(palestra[0].fromWatch, false);
  assert.ok(!day.lines.some((l) => l.source === "health" || l.source === "other"));
  assert.strictEqual(day.burned, 1760 + 323);
  assert.strictEqual(day.balance, 2100 - (1760 + 323));
});

test("overlapping Health session is counted once, shown as Palestra, using watch kcal", () => {
  const start = dayMs("2026-12-14", 18, 0);
  const end = dayMs("2026-12-14", 19, 0);
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-01", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "B", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: {
      energyDays: [{
        date: "2026-12-14",
        active: [{ s: start, e: end, k: 520 }, { s: dayMs("2026-12-14", 8, 0), e: dayMs("2026-12-14", 8, 30), k: 80 }]
      }],
      workouts: [
        { id: "palestra-2026-12-14-B", source: "palestra", date: "2026-12-14", start: start, end: end, min: 60 },
        { id: "zepp-1", source: "zepp", sourceName: "Zepp", type: "Forza", title: "Forza", date: "2026-12-14", start: start + 60 * 1000, end: end - 60 * 1000, min: 58 }
      ]
    }
  });
  const palestra = day.lines.filter((l) => l.source === "palestra");
  const health = day.lines.filter((l) => l.source === "health");
  assert.strictEqual(palestra.length, 1);
  assert.strictEqual(palestra[0].label, "Scheda B");
  assert.strictEqual(palestra[0].kcal, 520);
  assert.strictEqual(palestra[0].fromWatch, true);
  assert.strictEqual(health.length, 0, "the Zepp copy of the same session must not be a second line");
  const other = day.lines.filter((l) => l.source === "other");
  assert.strictEqual(other.length, 1);
  assert.strictEqual(other[0].kcal, 80);
  assert.strictEqual(day.burned, 1760 + 520 + 80);
  const html = bal.renderViewHtml(bal.buildView({
    scope: "day",
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-01", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "B", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: {
      energyDays: [{ date: "2026-12-14", active: [{ s: start, e: end, k: 520 }] }],
      workouts: [
        { id: "palestra-2026-12-14-B", source: "palestra", date: "2026-12-14", start: start, end: end, min: 60 },
        { source: "zepp", sourceName: "Zepp", type: "Forza", title: "Forza", date: "2026-12-14", start: start, end: end, min: 60 }
      ]
    }
  }));
  assert.ok(html.includes("Scheda B"));
  assert.ok(html.includes("una volta sola"));
  assert.ok(!html.includes("Forza · Zepp"));
});

test("Health-only walk is added beside a Palestra workout that does not overlap it", () => {
  const gymS = dayMs("2026-12-14", 18, 0);
  const gymE = dayMs("2026-12-14", 19, 0);
  const runS = dayMs("2026-12-14", 7, 0);
  const runE = dayMs("2026-12-14", 7, 30);
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "A", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: {
      energyDays: [{
        date: "2026-12-14",
        active: [{ s: runS, e: runE, k: 280 }]
      }],
      workouts: [
        { id: "palestra-2026-12-14-A", source: "palestra", date: "2026-12-14", start: gymS, end: gymE, min: 60 },
        { source: "zepp", sourceName: "Zepp", type: "Corsa", title: "Corsa", date: "2026-12-14", start: runS, end: runE, min: 30 }
      ]
    }
  });
  const palestra = day.lines.find((l) => l.source === "palestra");
  const run = day.lines.find((l) => l.source === "health");
  assert.strictEqual(palestra.kcal, 323);
  assert.strictEqual(palestra.fromWatch, false);
  assert.ok(run.label.includes("Corsa"));
  assert.strictEqual(run.kcal, 280);
  assert.ok(!day.lines.some((l) => l.source === "other"));
  assert.strictEqual(day.burned, 1760 + 323 + 280);
});

test("a matched session is not added on top of the watch day total", () => {
  const start = dayMs("2026-12-14", 18, 0);
  const end = dayMs("2026-12-14", 19, 0);
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    mealPlan: { days: [{ name: "Lunedì", totals: { kcal: 2100 } }] },
    sessions: [{ date: "2026-12-14", code: "A", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: {
      energyDays: [{ date: "2026-12-14", totalWatch: 2500 }],
      workouts: [
        { id: "palestra-2026-12-14-A", source: "palestra", date: "2026-12-14", start: start, end: end, min: 60 },
        { source: "zepp", sourceName: "Zepp", type: "Forza", title: "Forza", date: "2026-12-14", start: start, end: end, min: 60 }
      ]
    }
  });
  const palestra = day.lines.filter((l) => l.source === "palestra");
  assert.strictEqual(palestra.length, 1);
  assert.strictEqual(palestra[0].label, "Scheda A");
  assert.ok(day.burned <= 2500, "burned " + day.burned);
  assert.strictEqual(day.lines.filter((l) => l.source === "health").length, 0);
});

test("steps outside the workout are added and steps during it are not double counted", () => {
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "A", sets: 16, tonnage: 4000, durationMin: 60 }],
    mode: "on",
    health: {
      energyDays: [{ date: "2026-12-14", steps: 0 }],
      stepsByDay: [{ date: "2026-12-14", steps: 8000 }],
      workouts: []
    }
  });
  const other = day.lines.find((l) => l.source === "other");
  assert.ok(other, "steps should contribute");
  assert.strictEqual(other.kcal, 224);
  assert.ok(other.kcal < bal.stepsKcal(8000, 80));
  assert.strictEqual(day.burned, 1760 + 323 + 224);
});

test("web without the bridge still estimates Palestra workouts and says so", () => {
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "A", sets: 10, tonnage: 2000, durationMin: 60 }],
    mode: "web",
    health: {
      energyDays: [{ date: "2026-12-14", totalWatch: 3000, activeWatch: 900 }],
      stepsByDay: [{ date: "2026-12-14", steps: 12000 }],
      workouts: [{ source: "zepp", type: "Corsa", title: "Corsa", date: "2026-12-14", min: 30, start: 1, end: 2 }]
    }
  });
  assert.strictEqual(day.healthMissing, true);
  assert.ok(day.note.includes("Senza Health Connect"));
  assert.ok(!day.lines.some((l) => l.source === "health" || l.source === "other"));
  assert.strictEqual(day.lines.find((l) => l.source === "palestra").kcal, 320);
  assert.strictEqual(day.burned, 1760 + 320);
});

test("missing diet is not counted as zero intake in week and month sums", () => {
  const sessions = [{ date: "2026-12-14", code: "A", sets: 16, tonnage: 4000, durationMin: 60 }];
  const weights = [{ date: "2026-12-14", kg: 80 }];
  const mealPlan = { days: [{ name: "Lunedì", totals: { kcal: 2100 } }] };
  const health = { energyDays: [
    { date: "2026-12-14" },
    { date: "2026-12-15" }
  ] };
  const view = bal.buildView({
    scope: "range",
    start: "2026-12-14",
    end: "2026-12-15",
    today: "2026-12-15",
    weights: weights,
    mealPlan: mealPlan,
    sessions: sessions,
    health: health,
    mode: "on"
  });
  assert.strictEqual(view.days[0].intake, 2100);
  assert.strictEqual(view.days[1].intake, null);
  assert.strictEqual(view.days[1].intakeMissing, true);
  assert.strictEqual(view.summary.intake, 2100);
  assert.strictEqual(view.summary.withIntake, 1);
  assert.strictEqual(view.summary.missingIntake, 1);
  assert.strictEqual(view.summary.avgIntake, 2100);
  assert.strictEqual(view.summary.balance, 2100 - view.days[0].burned);
  assert.strictEqual(view.summary.balanceDays, 1);
  const html = bal.renderViewHtml(view);
  assert.ok(html.includes("senza piano"));
  assert.ok(html.includes("non contati come zero"));
});

test("future days in the current week are excluded, not stored as zero intake", () => {
  const view = bal.buildView({
    scope: "week",
    today: "2026-12-16",
    weights: [{ date: "2026-12-16", kg: 80 }],
    mealPlan: { days: [
      { name: "Lunedì", totals: { kcal: 2000 } },
      { name: "Martedì", totals: { kcal: 2100 } },
      { name: "Mercoledì", totals: { kcal: 2200 } },
      { name: "Giovedì", totals: { kcal: 2300 } }
    ] },
    sessions: [],
    health: { energyDays: [{ date: "2026-12-14" }, { date: "2026-12-15" }, { date: "2026-12-16" }] },
    mode: "on"
  });
  assert.deepStrictEqual(bal.weekBounds("2026-12-16"), { start: "2026-12-14", end: "2026-12-20" });
  assert.strictEqual(view.summary.upcoming, 4);
  assert.strictEqual(view.summary.counted, 3);
  assert.strictEqual(view.summary.intake, 2000 + 2100 + 2200);
  assert.ok(view.days[3].future);
  assert.strictEqual(view.days[3].burned, null);
  assert.strictEqual(view.days[3].intake, 2300);
});

test("range boundaries are inclusive and an inverted range is empty", () => {
  assert.deepStrictEqual(bal.enumerateDates("2026-12-01", "2026-12-03"), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.deepStrictEqual(bal.enumerateDates("2026-12-14", "2026-12-14"), ["2026-12-14"]);
  assert.deepStrictEqual(bal.enumerateDates("2026-12-20", "2026-12-14"), []);
  assert.deepStrictEqual(bal.enumerateDates("2026-02-31", "2026-03-01"), []);
  assert.strictEqual(bal.parseIso("2026-02-31"), "");
  const last7 = bal.presetRange("7", "2026-12-14");
  assert.deepStrictEqual(last7, { start: "2026-12-08", end: "2026-12-14" });
  assert.strictEqual(bal.enumerateDates(last7.start, last7.end).length, 7);
  const last30 = bal.presetRange("30", "2026-12-14");
  assert.deepStrictEqual(last30, { start: "2026-11-15", end: "2026-12-14" });
  assert.strictEqual(bal.enumerateDates(last30.start, last30.end).length, 30);
  assert.deepStrictEqual(bal.presetRange("month", "2026-12-14"), { start: "2026-12-01", end: "2026-12-31" });
  assert.strictEqual(bal.enumerateDates("2026-12-01", "2026-12-31").length, 31);
  const inverted = bal.buildView({
    scope: "range",
    start: "2026-12-20",
    end: "2026-12-01",
    today: "2026-12-14",
    mode: "web"
  });
  assert.strictEqual(inverted.rangeError, true);
  assert.strictEqual(inverted.days.length, 0);
  assert.strictEqual(inverted.summary.intake, null);
  assert.strictEqual(inverted.summary.burned, null);
  assert.ok(bal.renderViewHtml(inverted).includes("inizio è dopo la fine"));
});

test("a day before the Health read is marked missing and does not invent watch activity", () => {
  const day = bal.dailyBalance({
    date: "2026-11-01",
    today: "2026-12-14",
    weights: [{ date: "2026-11-01", kg: 80 }],
    sessions: [{ date: "2026-11-01", code: "A", sets: 10, tonnage: 2000, durationMin: 60 }],
    mode: "on",
    health: { energyDays: [{ date: "2026-11-24", totalWatch: 2400, steps: 0 }], stepsByDay: [{ date: "2026-11-24", steps: 9000 }] }
  });
  assert.strictEqual(day.healthMissing, true);
  assert.ok(!day.lines.some((l) => l.source === "other" || l.source === "health"));
  assert.strictEqual(day.lines.find((l) => l.source === "palestra").kcal, 320);
  const month = bal.buildView({
    scope: "month",
    today: "2026-12-14",
    weights: [{ date: "2026-12-01", kg: 80 }],
    mealPlan: { days: [{ name: "Lunedì", totals: { kcal: 2100 } }] },
    sessions: [],
    health: { energyDays: [{ date: "2026-11-24" }] },
    mode: "on"
  });
  assert.ok(month.summary.missingHealth > 0);
  assert.ok(month.summary.missingIntake > 0);
  assert.ok(month.summary.intake == null || month.summary.intake > 0);
});

test("net MET drops one MET so resting is not counted twice", () => {
  assert.strictEqual(bal.estimateWorkoutKcal(60, 80, 10, 2000), 400);
  assert.strictEqual(bal.estimateNetWorkoutKcal(60, 80, 10, 2000), 320);
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    sessions: [{ date: "2026-12-14", code: "A", sets: 10, tonnage: 2000, durationMin: 60 }],
    mode: "web"
  });
  assert.strictEqual(day.lines.find((l) => l.source === "palestra").kcal, 320);
  assert.strictEqual(day.resting, 1760);
});

test("intake is the plan plus a sgarro or a skipped meal, never a missing plan as zero", () => {
  assert.deepStrictEqual(bal.adjustedIntake(2100, { kind: "ok" }), { intake: 2100, plan: 2100, delta: 0, kind: "ok" });
  assert.deepStrictEqual(bal.adjustedIntake(2100, { kind: "sgarro", kcal: 400 }), { intake: 2500, plan: 2100, delta: 400, kind: "sgarro" });
  assert.deepStrictEqual(bal.adjustedIntake(2100, { kind: "saltato", kcal: 450 }), { intake: 1650, plan: 2100, delta: -450, kind: "saltato" });
  assert.strictEqual(bal.adjustedIntake(null, { kind: "sgarro", kcal: 400 }).intake, null);
  const day = bal.dailyBalance({
    date: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-14", kg: 80 }],
    mealPlan: { days: [{ name: "Lunedì", totals: { kcal: 2100 } }] },
    adjustments: { "2026-12-14": { kind: "sgarro", kcal: 400 } },
    sessions: [],
    mode: "web"
  });
  assert.strictEqual(day.intake, 2500);
  assert.strictEqual(day.intakeDelta, 400);
  assert.strictEqual(day.balance, 2500 - day.burned);
  assert.ok(day.margin >= 50);
});

test("Mifflin is preferred when the profile is complete, watch BMR only as fallback", () => {
  const profile = { sex: "m", age: 35, heightCm: 180, bmrSource: "auto" };
  assert.strictEqual(bal.mifflinKcal(80, profile), 1755);
  assert.strictEqual(bal.mifflinKcal(80, { sex: "f", age: 35, heightCm: 180 }), 1589);
  const auto = bal.chooseResting(80, 1900, profile, false);
  assert.strictEqual(auto.source, "mifflin");
  assert.strictEqual(auto.kcal, 1755);
  const watchOnly = bal.chooseResting(80, 1900, { bmrSource: "auto" }, false);
  assert.strictEqual(watchOnly.source, "watch");
  assert.strictEqual(watchOnly.kcal, 1900);
  const implausible = bal.chooseResting(80, 4000, {}, false);
  assert.strictEqual(implausible.source, "fallback");
  assert.strictEqual(implausible.kcal, 1760);
  const chosen = bal.chooseResting(80, 1900, { sex: "m", age: 35, heightCm: 180, bmrSource: "watch" }, false);
  assert.strictEqual(chosen.source, "watch");
  assert.strictEqual(chosen.kcal, 1900);
});

test("reality check compares the estimate with weigh-ins at about 7700 kcal per kg", () => {
  const days = [];
  let cursor = "2026-12-02";
  while (cursor <= "2026-12-15") {
    days.push({ date: cursor, future: false, intake: 1800, burned: 2500, balance: -700, intakeMissing: false, margin: 80 });
    cursor = bal.addDays(cursor, 1);
  }
  assert.strictEqual(days.length, 14);
  const check = bal.realityCheck(days, [
    { date: "2026-12-01", kg: 80 },
    { date: "2026-12-15", kg: 79 }
  ]);
  assert.strictEqual(check.ok, true);
  assert.strictEqual(check.implied, -7700);
  assert.strictEqual(check.estimated, 14 * -700);
  assert.ok(check.perDay > 0, "burn is overstated when the scale drops less than the estimate");
  assert.ok(bal.realityCheck([{ date: "2026-12-14", future: false, balance: -100, intakeMissing: false }], [{ date: "2026-12-14", kg: 80 }]).reason, "few");
  const html = bal.renderViewHtml(bal.buildView({
    scope: "range",
    start: "2026-12-08",
    end: "2026-12-14",
    today: "2026-12-14",
    weights: [{ date: "2026-12-01", kg: 80 }, { date: "2026-12-14", kg: 79.6 }],
    mealPlan: { days: [
      { name: "Lunedì", totals: { kcal: 2100 } },
      { name: "Martedì", totals: { kcal: 2100 } },
      { name: "Mercoledì", totals: { kcal: 2100 } },
      { name: "Giovedì", totals: { kcal: 2100 } },
      { name: "Venerdì", totals: { kcal: 2100 } },
      { name: "Sabato", totals: { kcal: 2100 } },
      { name: "Domenica", totals: { kcal: 2100 } }
    ] },
    sessions: [],
    mode: "web",
    goal: { mode: "cut", target: -400 }
  }));
  assert.ok(html.includes("cal-chart"));
  assert.ok(!html.includes("Periodo lungo"));
  assert.ok(html.includes("Come lo calcolo?"));
  assert.ok(html.includes("Definizione"));
  assert.ok(html.includes("±"));
});

test("goal tone is green for a deficit while cutting and for a surplus while gaining", () => {
  assert.strictEqual(bal.goalTone(-350, { mode: "cut", target: -400 }), "good");
  assert.strictEqual(bal.goalTone(200, { mode: "cut", target: -400 }), "bad");
  assert.strictEqual(bal.goalTone(250, { mode: "bulk", target: 300 }), "good");
  assert.strictEqual(bal.goalTone(-200, { mode: "bulk", target: 300 }), "bad");
  assert.strictEqual(bal.goalTone(40, { mode: "keep", target: 0 }), "good");
  const fresh = bal.freshnessNote(Date.parse("2026-12-14T08:00:00Z"), Date.parse("2026-12-14T15:00:00Z"), "on");
  assert.ok(fresh.includes("Sembra fermo"));
  assert.strictEqual(bal.freshnessNote(0, Date.now(), "web"), "");
});

test("balance so far prorates the plan when meals have no times and uses clocks when they do", () => {
  const noon = bal.balanceSoFar({ planKcal: 2100, restingFull: 1760, activityKcal: 0, minuteOfDay: 12 * 60, delta: 0, goal: { mode: "cut", target: -400 } });
  assert.strictEqual(noon.intake, 1050);
  assert.strictEqual(noon.burned, 880);
  assert.strictEqual(noon.balance, 170);
  assert.strictEqual(noon.tone, "none");
  assert.strictEqual(noon.label, "Bilancio oggi +170 kcal · 12:00");

  const plan = { days: [{ name: "Lunedì", totals: { kcal: 2100 }, meals: [
    { name: "Colazione", time: "8:00", macros: { kcal: 400 } },
    { name: "Pranzo", time: "13:00", macros: { kcal: 700 } },
    { name: "Cena", time: "20:00", macros: { kcal: 600 } }
  ] }] };
  assert.deepStrictEqual(bal.mealSlotsForDate(plan, "2026-12-14"), [[480, 400], [780, 700], [1200, 600]]);
  const at14 = bal.balanceSoFar({
    planKcal: 2100,
    slots: bal.mealSlotsForDate(plan, "2026-12-14"),
    restingFull: 1760,
    activityKcal: 200,
    minuteOfDay: 14 * 60,
    delta: 0,
    goal: { mode: "cut", target: -400 }
  });
  assert.strictEqual(at14.intake, 1100);
  assert.strictEqual(at14.burned, 1227);
  assert.strictEqual(at14.balance, -127);
  assert.strictEqual(at14.tone, "none");
  assert.strictEqual(at14.label, "Bilancio oggi -127 kcal · 14:00");

  const untuned = { days: [{ name: "Lunedì", meals: [{ name: "Colazione", macros: { kcal: 400 } }, { name: "Pranzo", macros: { kcal: 700 } }] }] };
  assert.strictEqual(bal.mealSlotsForDate(untuned, "2026-12-14"), null);
  const cheat = bal.balanceSoFar({ planKcal: 2100, restingFull: 1760, activityKcal: 0, minuteOfDay: 60, delta: 400, goal: { mode: "cut" } });
  assert.strictEqual(cheat.intake, 488);
  assert.strictEqual(cheat.burned, 73);
  assert.strictEqual(cheat.balance, 415);
  const skipped = bal.balanceSoFar({ planKcal: 2100, restingFull: 1760, activityKcal: 0, minuteOfDay: 12 * 60, delta: -600, goal: { mode: "keep", target: 0 } });
  assert.strictEqual(skipped.intake, 450);
  assert.strictEqual(skipped.tone, "none");
  assert.strictEqual(bal.balanceSoFar({ restingFull: 1760, minuteOfDay: 12 * 60 }).balance, null);
  assert.strictEqual(bal.balanceSoFar({ planKcal: 2100, restingFull: 1760, activityKcal: 0, minuteOfDay: 18 * 60 + 40, delta: -1320, goal: { mode: "cut" } }).label, "Bilancio oggi -1.056 kcal · 18:40");
});

test("manifest declares the calorie reads and not new write permissions", () => {
  const manifest = fs.readFileSync(path.join(ROOT, "android/app/src/main/AndroidManifest.xml"), "utf8");
  assert.ok(manifest.includes("android.permission.health.READ_ACTIVE_CALORIES_BURNED"));
  assert.ok(manifest.includes("android.permission.health.READ_BASAL_METABOLIC_RATE"));
  assert.ok(!manifest.includes("WRITE_ACTIVE_CALORIES_BURNED"));
  assert.ok(!manifest.includes("WRITE_BASAL_METABOLIC_RATE"));
  const rationale = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/app/palestra/coach/HealthRationaleActivity.java"), "utf8");
  assert.ok(rationale.includes("bilancio"));
  assert.ok(rationale.includes("sola lettura"));
  assert.ok(rationale.includes("non scrive"));
  const bridge = fs.readFileSync(path.join(ROOT, "android/app/src/main/java/app/palestra/coach/HealthBridge.kt"), "utf8");
  assert.ok(bridge.includes("ActiveCaloriesBurnedRecord"));
  assert.ok(bridge.includes("BasalMetabolicRateRecord"));
});

test("active aggregate wins over total; partial total subtracts only covered resting energy",()=>{
  const base={date:"2026-12-14",today:"2026-12-14",minuteOfDay:720,weights:[{date:"2026-12-14",kg:80}],mode:"on"};
  const a=bal.dailyBalance({...base,health:{energyDays:[{date:base.date,activeWatch:350,totalWatch:1450}]}});
  assert.equal(a.burned,2110);assert.equal(a.partialBurned,1230);
  const b=bal.dailyBalance({...base,health:{energyDays:[{date:base.date,totalWatch:1000,totalCoverageMin:720}]}});
  assert.equal(b.burned,1880);assert.equal(b.partialBurned,1000);
  // A low total is not an active-only record.
  const c=bal.dailyBalance({...base,minuteOfDay:360,health:{energyDays:[{date:base.date,totalWatch:500,totalCoverageMin:360}]}});
  assert.equal(c.partialBurned,500);
});
test("duplicate active intervals from older bridge cannot exceed deduped active total",()=>{
  const date="2026-12-14",a=dayMs(date,10,0),b=dayMs(date,11,0);
  const x=bal.dailyBalance({date,today:date,mode:"on",weights:[{date,kg:80}],health:{energyDays:[{date,activeWatch:250,active:[{s:a,e:b,k:250},{s:a,e:b,k:250}]}]}});
  assert.equal(x.burned,2010);
});
test("actual check marks are separate from plan, and absent meals are unknown",()=>{
 const date="2026-12-14",mealPlan={days:[{name:"Lunedì",totals:{kcal:2100},meals:[{name:"Colazione",macros:{kcal:400}},{name:"Pranzo",macros:{kcal:700}},{name:"Cena",macros:{kcal:1000}}]}]};
 const ctx={date,today:date,mealPlan,minuteOfDay:720,weights:[{date,kg:80}],mode:"web"};
 const no=bal.dailyBalance(ctx);assert.equal(no.confirmed.kcal,null);assert.equal(no.partialBalance,null);
 const yes=bal.dailyBalance({...ctx,mealChecks:[{date,meal:"Colazione",done:true},{date,meal:"Pranzo",done:false}]});
 assert.equal(yes.intake,2100);assert.equal(yes.confirmed.kcal,400);assert.equal(yes.confirmed.count,1);assert.equal(yes.partialBurned,880);
 assert.equal(yes.partialBalance,-480);assert.equal(yes.confirmed.complete,false);
});
test("period totals use same comparable days and very large deficits are not marked successful",()=>{
 const s=bal.summarizeDays([{date:"2026-12-14",intake:2000,burned:2400,balance:-400},{date:"2026-12-15",intake:null,burned:2200,intakeMissing:true}]);
 assert.equal(s.burned,2400);assert.equal(s.burnedAll,4600);assert.equal(s.intake-s.burned,s.balance);
 assert.notEqual(bal.goalTone(-1800,{mode:"cut",target:-400}),"good");
});

test("today's deduplicated headline wins over legacy raw history, including zero", () => {
  const date = "2026-12-14";
  const makeDay = (steps) => bal.dailyBalance({
    date, today: date, weights: [{date, kg:80}], mode:"on",
    health: {steps, stepsByDay: [{date, steps:10000}], workouts:[]}
  });
  assert.strictEqual(makeDay(4000).lines.find(l => l.source === "other").kcal, 160);
  assert.ok(!makeDay(0).lines.some(l => l.source === "other"));
});

test("missing and failed daily step totals are not estimated from other dates", () => {
  const date = "2026-12-14";
  const day = bal.dailyBalance({
    date, today:date, weights:[{date,kg:80}], mode:"on",
    health:{stepsByDay:[{date:"2026-12-13",steps:9000}],stepsHistoryStatus:"partial",
      stepsUnavailableDates:[date],workouts:[]}
  });
  assert.ok(!day.lines.some(l => l.source === "other"));
});

test("verified headline alone works if the legacy history is missing", () => {
  const date = "2026-12-14";
  const day = bal.dailyBalance({date,today:date,mode:"on",weights:[{date,kg:80}],health:{steps:4000}});
  assert.strictEqual(day.lines.find(l=>l.source==="other").kcal,160);
});
