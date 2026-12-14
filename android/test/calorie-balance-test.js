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
  assert.strictEqual(palestra[0].kcal, 403);
  assert.strictEqual(palestra[0].fromWatch, false);
  assert.ok(!day.lines.some((l) => l.source === "health" || l.source === "other"));
  assert.strictEqual(day.burned, 1760 + 403);
  assert.strictEqual(day.balance, 2100 - (1760 + 403));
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
  assert.strictEqual(palestra.kcal, 403);
  assert.strictEqual(palestra.fromWatch, false);
  assert.ok(run.label.includes("Corsa"));
  assert.strictEqual(run.kcal, 280);
  assert.ok(!day.lines.some((l) => l.source === "other"));
  assert.strictEqual(day.burned, 1760 + 403 + 280);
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
  assert.strictEqual(day.burned, 1760 + 403 + 224);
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
  assert.strictEqual(day.lines.find((l) => l.source === "palestra").kcal, 400);
  assert.strictEqual(day.burned, 1760 + 400);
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
  assert.strictEqual(day.lines.find((l) => l.source === "palestra").kcal, 400);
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
