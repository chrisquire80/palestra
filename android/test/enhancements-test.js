const assert = require("assert");
const pe = require("../../assets/enhancements.js");

function test(name, fn) {
  fn();
  console.log("PASS", name);
}

test("superset cycle and meta labels", () => {
  assert.strictEqual(pe.cycleSupersetGroup(""), "A");
  assert.strictEqual(pe.cycleSupersetGroup("A"), "B");
  assert.strictEqual(pe.cycleSupersetGroup("B"), "C");
  assert.strictEqual(pe.cycleSupersetGroup("C"), "");

  const list = [
    { name: "Panca", superset: "A", sets: [{ done: false }] },
    { name: "Rematore", superset: "A", sets: [{ done: false }] },
    { name: "Curl", superset: "", sets: [{ done: false }] },
  ];
  const meta = pe.supersetMeta(list);
  assert.strictEqual(meta[0].label, "A1");
  assert.strictEqual(meta[1].label, "A2");
  assert.strictEqual(meta[2].label, "");
});

test("superset advances to next member before starting rest", () => {
  const list = [
    { name: "Panca", superset: "A", sets: [{ done: true }, { done: false }] },
    { name: "Rematore", superset: "A", sets: [{ done: false }, { done: false }] },
  ];
  const r1 = pe.nextSupersetTarget(list, 0, 0);
  assert.strictEqual(r1.isRoundEnd, false);
  assert.strictEqual(r1.nextExIdx, 1);

  list[1].sets[0].done = true;
  const r2 = pe.nextSupersetTarget(list, 1, 0);
  assert.strictEqual(r2.isRoundEnd, true);
  assert.strictEqual(r2.nextExIdx, -1);
});

test("readiness traffic light evaluates sleep and training load", () => {
  const go = pe.computeReadiness(
    { sleep: { minutes: 480, tone: "good" }, hrv: 62 },
    [{ date: "2026-12-01" }],
    "2026-12-04"
  );
  assert.strictEqual(go.level, "go");

  const deload = pe.computeReadiness(
    { sleep: { minutes: 300, tone: "low" } },
    [{ date: "2026-12-04" }],
    "2026-12-04"
  );
  assert.strictEqual(deload.level, "deload");

  // Sonno in forma sleep.last (Health Connect) + scala 0-100 coerente col semaforo
  const short = pe.computeReadiness(
    { sleep: { last: { minutes: 296 } }, restingHr: 59 },
    [{ date: "2026-12-07" }],
    "2026-12-09"
  );
  assert.strictEqual(short.level, "normal");
  assert.strictEqual(short.score100, 58);
  const m = pe.buildTriangulatedInsights(
    { steps: 3307, sleep: { last: { minutes: 296 } } }, [], "2026-12-09", 3, short
  );
  assert.strictEqual(m.readinessScore, 58);
  assert.ok(!m.headline.includes("fatica"));
  // Compat: score semaforo grezzo non va mai letto come voto /100
  const legacy = pe.buildTriangulatedInsights({}, [], "2026-12-09", 3, { score: 1, level: "normal" });
  assert.strictEqual(legacy.readinessScore, 82);
});

test("deload reduces weight by 15% and drops 1 set, then reverts cleanly", () => {
  const list = [
    {
      name: "Squat",
      kind: "strength",
      sets: [
        { clientId: "1", kg: "100", reps: "8", done: false },
        { clientId: "2", kg: "100", reps: "8", done: false },
        { clientId: "3", kg: "100", reps: "8", done: false },
      ],
    },
  ];
  assert.strictEqual(pe.applyDeloadToDraft(list), true);
  assert.strictEqual(pe.isDraftInDeload(list), true);
  assert.strictEqual(list[0].sets.length, 2);
  assert.strictEqual(list[0].sets[0].kg, "85");

  assert.strictEqual(pe.revertDeloadFromDraft(list), true);
  assert.strictEqual(pe.isDraftInDeload(list), false);
  assert.strictEqual(list[0].sets.length, 3);
  assert.strictEqual(list[0].sets[0].kg, "100");
});

test("weekly muscle volume balance counts last 7 days", () => {
  const history = [
    {
      date: "2026-12-03",
      exercises: [
        { name: "Panca piana", muscle: "Petto", sets: Array.from({length: 4}, () => ({ reps: 10 })) },
        { name: "Lat machine", muscle: "Dorso", sets: Array.from({length: 3}, () => ({ reps: 10 })) },
      ],
    },
    {
      date: "2026-11-10", // older than 7 days
      exercises: [{ name: "Squat", muscle: "Gambe", sets: Array.from({length: 4}, () => ({ reps: 10 })) }],
    },
  ];
  const groups = pe.computeWeeklyMuscleVolume(history, "2026-12-04");
  const petto = groups.find((g) => g.key === "Petto");
  const gambe = groups.find((g) => g.key === "Gambe");
  assert.strictEqual(petto.sets, 4);
  assert.strictEqual(petto.previous, 0);
  assert.strictEqual(gambe.sets, 0);
});

test("live set comparison detects PR, improvement, equal, and drop", () => {
  const ex = {
    name: "Panca",
    kind: "strength",
    lastSets: [{ kg: "60", reps: "8" }],
  };
  assert.strictEqual(pe.liveSetComparison(ex, { kg: "62,5", reps: "8" }, 0).cls, "is-pr");
  assert.strictEqual(pe.liveSetComparison(ex, { kg: "60", reps: "8" }, 0).cls, "is-eq");
  assert.strictEqual(pe.liveSetComparison(ex, { kg: "55", reps: "8" }, 0).cls, "is-down");
});

test("warmup ramp generates progressive sets and prevents duplicates", () => {
  const ex = { name: "Panca", kind: "strength", sets: [{ kg: "80", reps: "8" }] };
  const wu = pe.generateWarmupSets(ex);
  assert.strictEqual(wu.length, 3);
  assert.strictEqual(wu[0].kg, "40");
  assert.strictEqual(wu[0].note, "Riscaldamento");
  ex.sets = wu.concat(ex.sets);
  assert.strictEqual(pe.hasWarmupSets(ex), true);
  assert.strictEqual(pe.generateWarmupSets(ex).length, 0);
});

test("weekly muscle volume uses custom muscleLookupFn when provided", () => {
  const history = [
    { date: "2026-12-03", items: [{ name: "Esercizio Custom X", sets: Array.from({length: 5}, () => ({ reps: 10 })) }] },
  ];
  const groups = pe.computeWeeklyMuscleVolume(history, "2026-12-04", () => "Schiena");
  assert.strictEqual(groups.find((g) => g.key === "Dorso").sets, 5);
});

test("anatomical muscle recovery map classifies fatigued, recovering, and fresh", () => {
  const history = [
    { date: "2026-12-05", items: [{ name: "Panca piana", sets: Array.from({length: 4}, () => ({ reps: 10 })) }] },
    { date: "2026-12-03", items: [{ name: "Lat machine", sets: Array.from({length: 3}, () => ({ reps: 10 })) }] },
  ];
  const map = pe.computeMuscleRecoveryMap(history, "2026-12-05");
  assert.strictEqual(map.Petto.state, "fatigued");
  assert.strictEqual(map.Dorso.state, "recovering");
  assert.strictEqual(map.Gambe.state, "unknown");
  const svgHtml = pe.renderBodyHeatmapHtml(map, "Petto");
  assert.ok(svgHtml.includes("data-muscle=\"Petto\""));
  assert.ok(svgHtml.includes("Stimolo recente"));
});

test("Italian voice parser handles kg, half-kg, reps, RIR, notes, and done", () => {
  const p1 = pe.parseVoiceSet("62 e mezzo per 8, RIR 2");
  assert.strictEqual(p1.kg, "62,5");
  assert.strictEqual(p1.reps, "8");
  assert.strictEqual(p1.rir, "2");

  const p2 = pe.parseVoiceSet("sessanta chili 10 rir uno spalla tesa");
  assert.strictEqual(p2.kg, "60");
  assert.strictEqual(p2.reps, "10");
  assert.strictEqual(p2.rir, "1");
  assert.strictEqual(p2.note, "spalla tesa");

  const p3 = pe.parseVoiceSet("fatto");
  assert.strictEqual(p3.done, true);
});

test("coach briefing adapts to readiness level and progression", () => {
  const bGo = pe.buildCoachBriefing({ level: "go" }, [{ name: "Panca piana", progression: { direction: "up", addKg: 2.5 } }]);
  assert.ok(bGo.includes("Panca piana"));
  assert.ok(bGo.includes("2,5"));

  const bDeload = pe.buildCoachBriefing({ level: "deload" }, []);
  assert.ok(bDeload.includes("Scarico"));
});

test("share card PNG data normalizer formats tonnage, kcal, PRs, and exercises", () => {
  const c = pe.prepareShareCardData({
    code: "A",
    dateIso: "2026-12-07",
    dateLabel: "7 dicembre 2026",
    sets: 18,
    tonnage: 8450,
    delta: 4.2,
    durationMin: 52,
    bodyWeightKg: 81,
    hrAvg: 134,
    hrMax: 166,
    prs: [{ name: "Panca piana" }],
    exercises: [{ name: "Panca piana", sets: [{ reps: 8, kg: 80 }, { reps: 8, kg: 80 }] }]
  });
  assert.strictEqual(c.fileName, "palestra-scheda-A-2026-12-07.png");
  assert.strictEqual(c.tonnageText, "8.450");
  assert.ok(c.kcal >= 300 && c.kcal <= 600);
  assert.strictEqual(c.exercises.length, 1);
  assert.ok(c.exercises[0].meta.includes("2×8"));
});

test("Material 3 Health Coach triangulates Fit, Health Connect, Zepp, and sessions", () => {
  const m = pe.buildTriangulatedInsights(
    { steps: 5423, caloriesBurned: 1950, distanceKm: 4.2, restingHr: 58, hrv: 54, sleep: { last: { minutes: 460, deep: 85 } }, openHr: { avg: 128, max: 162 } },
    [{ date: "2026-12-07", tonnage: 8200, sets: 18 }, { date: "2026-12-05", tonnage: 7900, sets: 16 }],
    "2026-12-08", 3, { score: 84, level: "go" }
  );
  assert.strictEqual(m.weekSessions, 2);
  assert.strictEqual(m.weekPct, 67);
  assert.ok(m.sleepScore >= 80);
  assert.strictEqual(m.rhrOk, true);
  assert.strictEqual(m.hrvOk, true);
  const hero = pe.renderHealthCoachHeroHtml({ steps: 5423 }, [], "2026-12-08", 3, { score: 84, level: "go" });
  assert.ok(hero.includes("m3-hero-grid") && hero.includes("5.423"));
  // Triangolazione solo in dettaglio espandibile, niente numeri ripetuti in prosa
  assert.ok(hero.includes("<details") && hero.includes("Dettagli salute"));
  assert.ok(!hero.includes("/100"));
  const focus = pe.renderReadinessCardHtml(
    { level: "normal", label: "Prontezza: Normale", reason: "FC riposo 59 bpm" },
    false, "<p>Stanotte 4h 56m</p>", "Coach: salto su Seated row (+2,5 kg)"
  );
  assert.ok(focus.includes("Focus di oggi") && focus.includes("Seated row"));
  assert.ok(!focus.includes("Prontezza:"));
  assert.ok(focus.includes("Dettagli recupero") && focus.includes("FC riposo 59 bpm"));
  const ind = pe.renderRecoveryIndicatorsHtml({ restingHr: 58, hrv: 54, openHr: { avg: 128, max: 162 } }, [], "2026-12-08", 3, null);
  assert.ok(ind.includes("Zone battito cardiaco") && ind.includes("Nell'intervallo"));
});

test("Contextual Coach Insights render across history, diet, weight, and records", () => {
  const hc = { steps: 6400, caloriesBurned: 2300, sleep: { last: { minutes: 440 } }, hrv: 58, workouts: [{ source: "zepp" }] };
  const data = {
    recent: [{ code: "A", tonnage: 8500 }, { code: "B", tonnage: 8200 }, { code: "A", tonnage: 8100 }, { code: "B", tonnage: 7500 }],
    weights: [{ kg: 80.6 }, { kg: 81.2 }],
    records: [{ name: "Squat", maxLoad: 115, epley: 134 }]
  };
  assert.ok(pe.renderContextualInsightHtml("history", hc, data).includes("Volume in crescita"));
  assert.ok(pe.renderContextualInsightHtml("diet", hc, data, { targetKcal: 2104, targetProt: 118 }).includes("Piano del giorno: 2104 kcal"));
  assert.ok(pe.renderContextualInsightHtml("weight", hc, data).includes("-0,6 kg"));
  assert.ok(pe.renderContextualInsightHtml("records", hc, data).includes("Squat"));
});


test("Legacy Smart RIR cannot bypass the history-aware progression policy", () => {
  assert.strictEqual(pe.suggestNextLoad({ name: "Panca", lastSets: [{ kg: 80, reps: 8, rir: 3 }] }), null);
  const briefing = pe.buildCoachBriefing({ level: "normal" }, [{ name: "Panca", progression: { direction: "down", addKg: -2.5 } }]);
  assert.ok(!briefing.includes("+-"));
});

test("Automatic 3-week stall detection proposes deload and nutritionist report renders HTML", () => {
  const stalled = pe.detectStallForDeload([
    { date: "2026-11-18", tonnage: 5000 },
    { date: "2026-11-25", tonnage: 4950 },
    { date: "2026-12-02", tonnage: 4900 }
  ]);
  assert.strictEqual(stalled.stalled, true);
  assert.ok(stalled.message.includes("Deload"));

  const growing = pe.detectStallForDeload([
    { date: "2026-11-18", tonnage: 4500 },
    { date: "2026-11-25", tonnage: 4900 },
    { date: "2026-12-02", tonnage: 5300 }
  ]);
  assert.strictEqual(growing.stalled, false);

  const html = pe.renderNutritionistReportHtml({ today: "2026-12-08", weights: [{ date: "2026-12-08", kg: 78.2 }], recent: [{ date: "2026-12-07", code: "A", sets: 16, tonnage: 5200 }] }, { steps: 8200, caloriesBurned: 2400 });
  assert.ok(html.includes("Report Palestra") && html.includes("78.2 kg") && html.includes("8200"));
});


test("Exercise substitutes, 12-week 1RM projection, last-month diff, and recovery correlation", () => {
  const subs = pe.suggestExerciseSubstitutes("Panca piana", "Petto");
  assert.strictEqual(subs.length, 3);
  assert.ok(!subs.includes("Panca piana"));

  const cmp = pe.compareWithLastMonth([
    { date: "2026-12-05", tonnage: 5500 },
    { date: "2026-11-01", tonnage: 5000 }
  ], "2026-12-08");
  assert.strictEqual(cmp.curSessions, 1);
  assert.strictEqual(cmp.prevSessions, 1);
  assert.strictEqual(cmp.deltaPct, 10);

  const proj = pe.project1RM12Weeks([{ name: "Squat", e1rm: 120, sessions: 8 }]);
  assert.strictEqual(proj.length, 1);
  assert.ok(proj[0].projected12w > 120 && proj[0].projected12w <= 130);

  const corr = pe.computeRecoveryPerformanceCorrelation([{ tonnage: 5200 }], { sleep: { last: { minutes: 480 } }, hrv: 48, restingHr: 60 });
  assert.ok(corr.score >= 2 && corr.verdict.includes("ottimale"));
});

test("rest countdown label is exercise and compact set", () => {
  assert.deepStrictEqual(pe.restCountdownParts("Lat pulldown", 3, 4), {
    name: "Lat pulldown",
    count: "3/4",
    label: "Lat pulldown · 3/4"
  });
  assert.strictEqual(pe.restCountdownParts("  Panca piana  ", 2, 0).label, "Panca piana · 2");
  assert.strictEqual(pe.restCountdownParts("", 0, 4).label, "");
  assert.strictEqual(pe.restCountdownParts("Prova", 0, 0).label, "Prova");
  assert.strictEqual(pe.PALESTRA_CHANGELOG[0].version, "v3.48.0");
});

test("next incomplete exercise index for list scroll and focus jump", () => {
  const list = [
    { name: "Panca", sets: [{ done: true }, { saved: true }] },
    { name: "Rematore", skipped: true, sets: [{ done: false }] },
    { name: "Squat", sets: [{ done: true }, { done: false }] },
    { name: "Curl", sets: [{ queued: true }] },
  ];
  assert.strictEqual(pe.nextIncompleteExerciseIndex(list, 0), 2);
  assert.strictEqual(pe.nextIncompleteExerciseIndex(list, 2), 2);
  assert.strictEqual(pe.nextIncompleteExerciseIndex(list, 3), 2); // wrap: resta Squat
  list[2].sets[1].done = true;
  assert.strictEqual(pe.nextIncompleteExerciseIndex(list, 0), -1);
  assert.strictEqual(pe.nextIncompleteExerciseIndex([], 0), -1);
  assert.strictEqual(pe.exerciseHasPendingSet(list[1]), false); // skipped
});

test("focus overlay shows next-exercise button only when exercise complete", () => {
  const list = [
    { name: "Panca", muscle: "Petto", sets: [{ done: true, kg: "60", reps: "8" }] },
    { name: "Squat", muscle: "Gambe", sets: [{ done: false, kg: "80", reps: "6" }] },
  ];
  const doneHtml = pe.renderFocusOverlayHtml(list, 0, null, "");
  assert.ok(doneHtml.includes('data-action="focus-next-incomplete"'));
  assert.ok(doneHtml.includes("Prossimo esercizio: Squat"));
  const pendingHtml = pe.renderFocusOverlayHtml(list, 1, null, "");
  assert.ok(!pendingHtml.includes('data-action="focus-next-incomplete"'));
});

test("settings refresh throttle and scroll anchor choice", () => {
  assert.strictEqual(pe.settingsRefreshDue(0, 100000, 45000), true);
  assert.strictEqual(pe.settingsRefreshDue(90000, 100000, 45000), false);
  assert.strictEqual(pe.settingsRefreshDue(50000, 100000, 45000), true);
  const rects = [{ top: -80, bottom: -10 }, { top: -20, bottom: 30 }, { top: 100, bottom: 140 }];
  assert.strictEqual(pe.visibleAnchorIndex(rects, 800), 1);
  assert.strictEqual(pe.visibleAnchorIndex([{ top: 900, bottom: 940 }], 800), -1);
  assert.strictEqual(pe.visibleAnchorIndex([], 800), -1);
});

test("settings menu order: app update first, then grouped sections", () => {
  const fs = require("fs");
  const html = fs.readFileSync(__dirname + "/../../index.html", "utf8");
  const paint = html.slice(html.indexOf("function paintSettings()"));
  const order = ['settingsGroup("App"', 'settingsGroup("Allenamento"', 'settingsGroup("Promemoria"', 'settingsGroup("Collegamenti"', 'settingsGroup("Telefono"', 'settingsGroup("Aspetto e accessibilità"'];
  let last = -1;
  order.forEach((needle) => {
    const idx = paint.indexOf(needle);
    assert.ok(idx > last, needle + " out of order in paintSettings");
    last = idx;
  });
  assert.ok(paint.includes("paintApkUpdateCard() ||"), "app update card first with web fallback");
  assert.ok(!paint.includes("Promemoria e altro"), "old settings title removed");
});

// Keep phased regressions in the existing portable CI entry point.
require("./progression-regression-test.js");
require("./muscle-volume-test.js");
