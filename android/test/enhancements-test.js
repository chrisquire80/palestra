// Synthetic, non-user-specific fixtures; dates deliberately use a historical test year.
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

test("recovery uses dated observations and does not invent a readiness score", () => {
  const unknown=pe.computeReadiness({sleep:{minutes:420,tone:"good"},hrv:40},[],"2009-12-04");
  assert.strictEqual(unknown.level,"unknown");assert.strictEqual(unknown.score100,null);
  const partial=pe.computeReadiness({sleep:{last:{date:"2009-12-04",minutes:240}}},[],"2009-12-04");
  assert.strictEqual(partial.level,"partial");assert.strictEqual(partial.sleep.latest.value,240);
  const m=pe.buildTriangulatedInsights({},[],"2009-12-04",3,partial);
  assert.strictEqual(m.readinessScore,null);assert.strictEqual(m.sleepMin,240);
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
      date: "2009-12-03",
      exercises: [
        { name: "Panca piana", muscle: "Petto", sets: Array.from({length: 4}, () => ({ reps: 10 })) },
        { name: "Lat machine", muscle: "Dorso", sets: Array.from({length: 3}, () => ({ reps: 10 })) },
      ],
    },
    {
      date: "2009-11-10", // older than 7 days
      exercises: [{ name: "Squat", muscle: "Gambe", sets: Array.from({length: 4}, () => ({ reps: 10 })) }],
    },
  ];
  const groups = pe.computeWeeklyMuscleVolume(history, "2009-12-04");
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
    { date: "2009-12-03", items: [{ name: "Esercizio Custom X", sets: Array.from({length: 5}, () => ({ reps: 10 })) }] },
  ];
  const groups = pe.computeWeeklyMuscleVolume(history, "2009-12-04", () => "Schiena");
  assert.strictEqual(groups.find((g) => g.key === "Dorso").sets, 5);
});

test("anatomical muscle recovery map classifies only recorded recency", () => {
  const history = [
    { date: "2009-12-05", items: [{ name: "Panca piana", sets: Array.from({length: 4}, () => ({ reps: 10 })) }] },
    { date: "2009-12-03", items: [{ name: "Lat machine", sets: Array.from({length: 3}, () => ({ reps: 10 })) }] },
  ];
  const map = pe.computeMuscleRecoveryMap(history, "2009-12-05");
  assert.strictEqual(map.Petto.state, "recent");
  assert.strictEqual(map.Dorso.state, "mid");
  assert.strictEqual(map.Gambe.state, "unknown");
  const svgHtml = pe.renderBodyHeatmapHtml(map, "Petto");
  assert.ok(svgHtml.includes("data-muscle=\"Petto\""));
  assert.ok(svgHtml.includes("Oggi"));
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

test("coach does not use readiness as a medical or load clearance signal", () => {
  const list=[{name:"Panca piana",progression:{direction:"up",addKg:2.5}}];
  assert.ok(pe.buildCoachBriefing({level:"normal"},list).includes("Panca piana"));
  assert.ok(pe.buildCoachBriefing({level:"unknown"},list).includes("dati di recupero incompleti"));
});

test("share card PNG data normalizer formats tonnage, kcal, PRs, and exercises", () => {
  const c = pe.prepareShareCardData({
    code: "A",
    dateIso: "2009-12-07",
    dateLabel: "7 dicembre 2009",
    sets: 18,
    tonnage: 6000,
    delta: 5,
    durationMin: 60,
    bodyWeightKg: 75,
    hrAvg: 120,
    hrMax: 150,
    prs: [{ name: "Panca piana" }],
    exercises: [{ name: "Panca piana", sets: [{ reps: 8, kg: 80 }, { reps: 8, kg: 80 }] }]
  });
  assert.strictEqual(c.fileName, "palestra-scheda-A-2009-12-07.png");
  assert.strictEqual(c.tonnageText, "6.000");
  assert.ok(c.kcal >= 300 && c.kcal <= 600);
  assert.strictEqual(c.exercises.length, 1);
  assert.ok(c.exercises[0].meta.includes("2×8"));
});

test("Material 3 Health Coach triangulates Fit, Health Connect, Zepp, and sessions", () => {
  const m = pe.buildTriangulatedInsights(
    { steps: 6000, caloriesBurned: 2000, distanceKm: 4, restingHr: 60, hrv: 50, sleep: { last: { minutes: 420, deep: 60 } }, openHr: { avg: 120, max: 150 } },
    [{ date: "2009-12-07", tonnage: 6000, sets: 18 }, { date: "2009-12-05", tonnage: 5000, sets: 16 }],
    "2009-12-08", 3, { score: 80, level: "go" }
  );
  assert.strictEqual(m.weekSessions, 2);
  assert.strictEqual(m.weekPct, 67);
  assert.strictEqual(m.sleepScore,null);
  assert.strictEqual(m.rhrOk,null);
  assert.strictEqual(m.hrvOk,null);
  const hero = pe.renderHealthCoachHeroHtml({ steps: 6000 }, [], "2009-12-08", 3, { score: 80, level: "go" });
  assert.ok(hero.includes("m3-hero-grid") && hero.includes("6.000"));
  // Triangolazione solo in dettaglio espandibile, niente numeri ripetuti in prosa
  assert.ok(hero.includes("<details") && hero.includes("Dettagli salute"));
  assert.ok(!hero.includes("/100"));
  const focus = pe.renderReadinessCardHtml(
    { level: "normal", label: "Prontezza: Normale", reason: "FC riposo 60 bpm" },
    false, "<p>Stanotte 6h 0m</p>", "Coach: esempio Rematore (+2,5 kg)"
  );
  assert.ok(focus.includes("Focus di oggi") && focus.includes("Rematore"));
  assert.ok(!focus.includes("Prontezza:"));
  assert.ok(focus.includes("Dettagli recupero") && focus.includes("FC riposo 60 bpm"));
  const ind = pe.renderRecoveryIndicatorsHtml({ restingHr: 60, hrv: 50, openHr: { avg: 120, max: 150 } }, [], "2009-12-08", 3, null);
  assert.ok(ind.includes("Battito allenamento") && ind.includes("Le zone non sono disponibili"));
});

test("Contextual Coach only displays supported observations", () => {
  const today="2009-12-17";
  const session=(date,kg,code="B",extra={})=>({date,code,items:[{name:"Squat",sets:[{kg,reps:10},{kg,reps:10}]}],...extra});
  const data={today,recent:[session("2009-12-16",55),session("2009-12-12",50),session("2009-12-18",99),session("2009-12-15",90,"A")],
    weights:[{date:"2009-12-16",kg:70.5},{date:"2009-12-12",kg:71},{kg:70}]};
  const day={date:today,intake:1900,burned:2100,balance:-200,margin:400,confirmed:{count:0,planned:6}};
  const personal=pe.buildPersonalCoach({data,balance:day});
  assert.equal(personal.activeDays,3);
  assert.equal(personal.comparisons.length,1);
  assert.equal(personal.comparisons[0].percent,10);
  assert.ok(pe.renderPersonalCoachHtml(personal,true).includes('data-coach="personal"'));
  assert.ok(pe.renderContextualInsightHtml("history",null,data,{personal}).includes("Scheda B"));
  assert.ok(pe.renderContextualInsightHtml("diet",null,data,{balance:day}).includes("Pasti confermati: 0/6"));
  assert.ok(pe.renderContextualInsightHtml("weight",null,data).includes("-0,5 kg"));
  assert.ok(pe.renderContextualInsightHtml("records",null,data,{personal}).includes("Squat"));
  for (const bad of [session("2009-12-16",55,"B",{partial:true}),session("2009-12-16",55,"A")]) {
    assert.equal(pe.buildPersonalCoach({data:{today,recent:[bad,session("2009-12-12",50)]}}).comparisons.length,0);
  }
  assert.equal(pe.buildPersonalCoach({data:{today,recent:[session("2009-12-16",55),session("2009-12-16",55),session("2009-12-12",50)]}}).comparisons.length,0);
  assert.ok(pe.renderContextualInsightHtml("diet",null,data,{balance:{future:true}}).includes("Giorno futuro"));
  assert.ok(pe.renderContextualInsightHtml("weight",null,{today,weights:[{kg:80}]}).includes("Nessuna pesata datata"));
});

test("Coach compact compares exposure not intensity, dates and missing data", () => {
  const c=require("../../assets/coach.js");
  const w=c.weekSummary({activeDays:2,previousDays:3,primary:54,previous:80});
  assert.equal(w.average,27); assert.equal(Math.round(w.previousAverage*10)/10,26.7);
  assert.ok(w.text.includes("pressoché invariate") && w.text.includes("meno numerosi"));
  assert.equal(c.weekSummary({activeDays:0,previousDays:3,primary:0,previous:80}).average,null);
  const today="2009-12-17", health={steps:3000,sleep:{last:{date:today,minutes:370}}};
  const session=(date,name,kg)=>({date,code:"B",items:[{name,sets:[{kg,reps:10}]}]});
  const data={today,recent:["Panca","Squat","Lat machine","Circuito"].flatMap(n=>[session("2009-12-16",n,55),session("2009-12-09",n,50)])};
  const p=pe.buildPersonalCoach({data,health});
  const html=pe.renderPersonalCoachHtml(p,true,health);
  assert.ok(html.includes("3.000") && html.includes("6 h 10 min") && html.includes("Non disponibile"));
  assert.ok(html.includes("16/12/2009") && html.includes("09/12/2009") && !html.includes("2009-12-16"));
  assert.ok(html.includes("Altro confronto") && html.indexOf("Panca")<html.indexOf("Circuito"));
  assert.ok(html.includes("non misura da solo intensità o forza") && !html.includes("Coach Insight"));
  const editor=pe.renderEditorCoachHtml(p.recovery,[{name:"Squat",sets:[{}],progression:{chip:"Prova 52 kg",suggests:[52],text:"Motivo verificato"}}],false,health);
  assert.ok(editor.includes("1 proposta di carico") && editor.includes("Motivo verificato"));
  assert.ok(editor.includes('data-action="focus-open"') && editor.includes('data-action="toggle-deload"'));
  assert.ok(!editor.includes("Volume, carichi e bilancio") && !editor.includes("Coach personale"));
});


test("Legacy Smart RIR cannot bypass the history-aware progression policy", () => {
  assert.strictEqual(pe.suggestNextLoad({ name: "Panca", lastSets: [{ kg: 80, reps: 8, rir: 3 }] }), null);
  const briefing = pe.buildCoachBriefing({ level: "normal" }, [{ name: "Panca", progression: { direction: "down", addKg: -2.5 } }]);
  assert.ok(!briefing.includes("+-"));
});

test("Automatic 3-week stall detection proposes deload and nutritionist report renders HTML", () => {
  const stalled = pe.detectStallForDeload([
    { date: "2009-11-18", tonnage: 5000 },
    { date: "2009-11-25", tonnage: 4950 },
    { date: "2009-12-02", tonnage: 4900 }
  ]);
  assert.strictEqual(stalled.stalled, true);
  assert.ok(stalled.message.includes("Deload"));

  const growing = pe.detectStallForDeload([
    { date: "2009-11-18", tonnage: 4500 },
    { date: "2009-11-25", tonnage: 4900 },
    { date: "2009-12-02", tonnage: 5300 }
  ]);
  assert.strictEqual(growing.stalled, false);

  const html = pe.renderNutritionistReportHtml({ today: "2009-12-08", weights: [{ date: "2009-12-08", kg: 75 }], recent: [{ date: "2009-12-07", code: "A", sets: 16, tonnage: 4000 }] }, { steps: 8000, caloriesBurned: 2200 });
  assert.ok(html.includes("Report Palestra") && html.includes("75 kg") && html.includes("8000"));
});


test("Exercise substitutes, 12-week 1RM projection, last-month diff, and recovery correlation", () => {
  const subs = pe.suggestExerciseSubstitutes("Panca piana", "Petto");
  assert.strictEqual(subs.length, 3);
  assert.ok(!subs.includes("Panca piana"));

  const cmp = pe.compareWithLastMonth([
    { date: "2009-12-05", tonnage: 5500 },
    { date: "2009-11-01", tonnage: 5000 }
  ], "2009-12-08");
  assert.strictEqual(cmp.curSessions, 1);
  assert.strictEqual(cmp.prevSessions, 1);
  assert.strictEqual(cmp.deltaPct, 10);

  const proj = pe.project1RM12Weeks([{ name: "Squat", e1rm: 120, sessions: 8 }]);
  assert.strictEqual(proj.length, 0);

  const corr = pe.computeRecoveryPerformanceCorrelation([{ tonnage: 4000 }], { sleep: { last: { minutes: 420 } }, hrv: 40, restingHr: 65 });
  assert.strictEqual(corr.score, null);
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
  assert.strictEqual(pe.PALESTRA_CHANGELOG[0].version, "v3.53.22");
});

test("Today Coach condenses unavailable health and history but keeps observed zero and older signals", () => {
  const today = "2009-12-17";
  const data = { today, recent: [] };
  const blank = pe.renderPersonalCoachHtml(pe.buildPersonalCoach({data}), true);
  assert.match(blank, /Dati non disponibili<\/summary><div class="pc-health-grid"/);
  assert.match(blank, /Nessuno storico recente<\/summary><div class="pc-week"/);
  const known = { steps: 0 };
  const steps = pe.renderPersonalCoachHtml(pe.buildPersonalCoach({data,health:known}), true, known);
  assert.match(steps, /Coach personale<\/h3><div class="pc-health-grid"/);
  assert.match(steps, /Passi<\/span><b>0<\/b>/);
  const old = { sleep: { last: { date: "2009-12-16", minutes: 360 } } };
  const sleep = pe.renderPersonalCoachHtml(pe.buildPersonalCoach({data,health:old}), true, old);
  assert.match(sleep, /Coach personale<\/h3><div class="pc-health-grid"/);
  assert.match(sleep, /Ultima: 16\/12\/2009/);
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
  const order = ['app', 'training', 'body', 'reminders', 'connections', 'device', 'appearance'].map(key => 'settingsGroup("' + key + '",');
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
require("./recovery-observations-test.js");

// Keep PWA and native launcher resources aligned with the visible header.
test("Palestra app icon and cache use the coordinated Sollevatore design", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.resolve(__dirname, "../..");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /<img class="plate" src="\.\/icons\/icon-192\.png"/);
  for (const [file, size] of [["icons/icon-192.png",192],["icons/icon-512.png",512],["icons/icon-512-maskable.png",512],["android/app/src/main/res/drawable-nodpi/ic_launcher_fg.png",432],["android/app/src/main/res/drawable-nodpi/ic_launcher_monochrome.png",432]]) {
    const png=fs.readFileSync(path.join(root,file));
    assert.strictEqual(png.readUInt32BE(16),size,file);
    assert.strictEqual(png.readUInt32BE(20),size,file);
  }
  const sw=fs.readFileSync(path.join(root,"sw.js"),"utf8");
  assert.ok(sw.includes("palestra-shell-"+pe.PALESTRA_CHANGELOG[0].version));
  assert.match(sw, /\.\/icons\/icon-192\.png/);
  const adaptive=fs.readFileSync(path.join(root,"android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml"),"utf8");
  assert.match(adaptive, /@drawable\/ic_launcher_monochrome/);
});

test("guided workout tracks actual confirmed sets and next pending exercise", () => {
  const list=[
    {name:"Press",sets:[{clientId:"a",done:true},{clientId:"b",done:false}]},
    {name:"Skipped",skipped:true,sets:[{clientId:"c"}]},
    {name:"Row",sets:[{clientId:"d",saved:true},{clientId:"e",queued:true},{clientId:"f"}]}
  ];
  assert.deepStrictEqual(pe.guidedProgress(list),{total:5,confirmed:3});
  assert.strictEqual(pe.guidedTargetAfterDone(list,0,0),0);
  assert.strictEqual(pe.guidedConfirmAllowed(list[0].sets[1],"b",1000,0),true);
  assert.strictEqual(pe.guidedConfirmAllowed(list[0].sets[1],"a",1000,0),false);
  assert.strictEqual(pe.guidedConfirmAllowed(list[0].sets[1],"b",1050,1000),false);
  const html=pe.renderFocusOverlayHtml(list,0,{running:true,left:32},"");
  assert.ok(html.includes('data-action="focus-confirm"') && html.includes('data-client-id="b"'));
  assert.ok(html.includes("3/5 serie confermate") && html.includes("00:32"));
  list[0].sets[1].done=true;
  assert.strictEqual(pe.guidedTargetAfterDone(list,0,1),2);
  assert.strictEqual(pe.guidedConfirmAllowed(list[0].sets[1],"b",2000,0),false);
  list[2].sets[2].done=true;
  assert.strictEqual(pe.guidedTargetAfterDone(list,2,2),-1);
  assert.ok(pe.renderFocusOverlayHtml(list,2,null,"").includes("Tutte le serie confermate"));
  const superset=[{name:"A1",superset:"A",sets:[{done:true},{done:false}]},{name:"A2",superset:"A",sets:[{done:false},{done:false}]}];
  assert.strictEqual(pe.guidedTargetAfterDone(superset,0,0),1);
});

test("Substitutions use a known movement, not a generic chest fallback", () => {
  assert.deepStrictEqual(pe.suggestExerciseSubstitutes("Esercizio sconosciuto","Gambe"),[]);
  const leg=pe.suggestExerciseSubstitutes("Leg Curl","Gambe");
  assert.ok(leg.length>0&&leg.every(n=>/curl/i.test(n)));
  const incline=pe.suggestExerciseSubstitutes("Incline Press","Petto");
  assert.ok(incline.length>0&&incline.every(n=>/inclinat/i.test(n)));
  assert.strictEqual(pe.exerciseProfile("Rematore manubrio").equipment,"Manubri");
  assert.strictEqual(pe.exerciseProfile("Panca piana").equipment,"");
});

test("Replacing an unconfirmed exercise does not inherit load, receipts or history", () => {
  const ex={name:"Panca piana",muscle:"Petto",kind:"strength",lastDate:"2026-12-01",lastSets:[{kg:"90"}],prevSets:[{kg:"80"}],targetSets:[{kg:"90",reps:"8"}],hint:"vecchio",sets:[{clientId:"old",logRequestId:"request",kg:"90",reps:"8",rir:"2",note:"vecchia",done:false}]};
  const candidate=pe.suggestExerciseSubstitutes(ex.name,ex.muscle)[0];
  const next=pe.prepareExerciseSubstitution(ex,candidate,()=>"new");
  assert.equal(next.name,candidate);
  assert.deepStrictEqual(next.sets,[{clientId:"new",reps:"8",kg:"",rir:"",note:"",done:false,saved:false,savedId:"",queued:false}]);
  assert.deepStrictEqual(next.lastSets,[]);assert.deepStrictEqual(next.prevSets,[]);
  assert.equal(next.targetSets[0].kg,"");assert.equal(ex.sets[0].kg,"90");
  for(const flag of ["done","saved","queued"]){
    assert.equal(pe.prepareExerciseSubstitution({...ex,sets:[{...ex.sets[0],[flag]:true}]},candidate,()=>"new"),null);
  }
  assert.equal(pe.prepareExerciseSubstitution(ex,"Leg Press",()=>"new"),null);
});

test("Exercise detail compares only the same variant and equivalent series", () => {
  const sessions=[
    {date:"2026-12-20",code:"A",items:[{name:"Panca piana",sets:[{kg:45,reps:8},{kg:40,reps:10}]}]},
    {date:"2026-12-19",code:"A",items:[{name:"Panca piana manubri",sets:[{kg:22,reps:8}]}]},
    {date:"2026-12-18",code:"A",items:[{name:"Panca piana",sets:[{kg:40,reps:8},{kg:40,reps:10},{kg:20,reps:8,note:"Riscaldamento"}]}]}
  ];
  const cmp=pe.compareExerciseSeries(sessions,"Panca piana","2026-12-22");
  assert.equal(cmp.comparable,true);assert.equal(cmp.previousDate,"2026-12-18");assert.deepStrictEqual(cmp.rows.map(r=>r.delta),[5,0]);
  const changed=JSON.parse(JSON.stringify(sessions));changed[0].items[0].sets[0].reps=9;
  assert.equal(pe.compareExerciseSeries(changed,"Panca piana","2026-12-22").comparable,false);
  assert.equal(pe.compareExerciseSeries([{...sessions[0],partial:true},...sessions.slice(1)],"Panca piana","2026-12-22").comparable,false);
  assert.equal(pe.compareExerciseSeries([sessions[0],sessions[0],...sessions.slice(1)],"Panca piana","2026-12-22").comparable,false);
  assert.equal(pe.compareExerciseSeries(sessions,"Panca piana manubri","2026-12-22").comparable,false);
  assert.ok(pe.renderExerciseSeriesComparisonHtml(cmp).includes("+5 kg"));
});


test("dischi: inventario per lato, numeri decimali, combinazione esatta e simmetrica", () => {
  const x = pe.calculateBarbellPlates("62,5", "20", "20; 10; 5; 1,25; 1,25");
  assert.deepStrictEqual(x, {status:"exact", totalKg:62.5, plates:[20,1.25]});
  assert.deepStrictEqual(pe.calculateBarbellPlates("32", "20", "5;3;3"), {status:"exact",totalKg:32,plates:[3,3]});
  assert.deepStrictEqual(pe.calculateBarbellPlates("25,02", "20", "2,51"), {status:"exact",totalKg:25.02,plates:[2.51]});
});
test("dischi: carico più vicino, a parità scegli il minore, nessun disco o dati non validi", () => {
  assert.deepStrictEqual(pe.calculateBarbellPlates("32", "20", "5; 7"), {status:"nearest",totalKg:30,plates:[5]});
  assert.deepStrictEqual(pe.calculateBarbellPlates("33", "20", "5; 7"), {status:"nearest",totalKg:34,plates:[7]});
  assert.deepStrictEqual(pe.calculateBarbellPlates("70", "20", "10"), {status:"nearest",totalKg:40,plates:[10]});
  assert.deepStrictEqual(pe.calculateBarbellPlates("20", "20", "0"), {status:"exact",totalKg:20,plates:[]});
  for (const [target,bar,stock] of [["20","","5"],["10","20","5"],["100","20",""],["40","20","5;"],["40","20","5;0"],["40","20","1e1"],["40","20","-5"],["40","20","2.555"],["40","20","51"],["Infinity","20","5"],["40","20",Array(25).fill("5").join(";")]]) {
    assert.strictEqual(pe.calculateBarbellPlates(target,bar,stock).status,"invalid",JSON.stringify([target,bar,stock]));
  }
});
test("calcolo dischi disponibile solo per bilanciere esplicito, non macchine o corpo libero", () => {
  assert(pe.canCalculateBarbell({name:"Panca piana bilanciere",kind:"strength"}));
  assert(pe.canCalculateBarbell({name:"Barbell squat",kind:"strength"}));
  for (const name of ["Panca piana","Panca inclinata manubri","Pressa","Smith machine bilanciere","Bilanciere guidato","Barbell e manubri","Bilanciere ai cavi"]) {
    assert.strictEqual(pe.canCalculateBarbell({name,kind:"strength"}),false,name);
  }
  assert.strictEqual(pe.canCalculateBarbell({name:"Panca bilanciere",kind:"cardio"}),false);
});
test("piano B è legato alla scheda e identità esatta; sempre rivalidato prima dell'uso", () => {
  const ex={name:"Panca piana",muscle:"Petto",kind:"strength",sets:[{kg:"77",reps:"8",clientId:"old"}]};
  const option=pe.suggestExerciseSubstitutes(ex.name,ex.muscle)[0];
  const key=pe.exerciseBackupKey("A",ex);
  const prefs={[key]:option};
  assert.strictEqual(pe.preferredExerciseBackup(prefs,"A",ex),option);
  assert.strictEqual(pe.preferredExerciseBackup(prefs,"B",ex),"");
  assert.strictEqual(pe.preferredExerciseBackup(prefs,"A",{...ex,name:"Panca inclinata"}),"");
  assert.strictEqual(pe.preferredExerciseBackup({[key]:"Curl"},"A",ex),"");
  for (const flag of ["done","saved","queued"]) {
    assert.strictEqual(pe.preferredExerciseBackup(prefs,"A",{...ex,sets:[{[flag]:true}]}),"");
  }
  const next=pe.prepareExerciseSubstitution(ex,option,()=>"new");
  assert.equal(next.sets[0].kg,"");assert.equal(next.sets[0].reps,"8");assert.equal(next.sets[0].clientId,"new");
});


test("dischi: movimento ambiguo richiede conferma esplicita, senza presumere attrezzatura", () => {
  for(const name of ["Panca piana","Panca inclinata","Squat","Stacco rumeno","Bench Press"]){
    const ex={name,kind:"strength",sets:[{kg:"60",clientId:"x"}]};
    assert.strictEqual(pe.barbellCalculatorMode(ex),"confirm",name);
    assert.match(pe.renderBarbellCalculatorHtml(ex,ex.sets[0],0,0,"editor",{}),/data-plate-confirm/);
    assert.match(pe.renderBarbellCalculatorHtml(ex,ex.sets[0],0,0,"editor",{}),/data-action="calculate-plates"[^>]*disabled/);
  }
  for(const name of ["Panca piana manubri","Panca piana Smith","Panca piana macchina","Air squat","Squat corpo libero","Leg Press","Rematore macchina","Panca ai cavi"]){
    assert.strictEqual(pe.barbellCalculatorMode({name,kind:"strength"}),"none",name);
  }
  assert.strictEqual(pe.barbellCalculatorMode({name:"Panca piana",kind:"cardio"}),"none");
  assert.strictEqual(pe.barbellCalculatorMode({name:"Panca piana bilanciere",kind:"strength"}),"explicit");
});

test("Focus countdown ring uses real remaining seconds and total only",()=>{
  assert.deepStrictEqual(pe.focusRestDisplay(72,90,true,false),{visible:true,value:"01:12",total:"01:30",percent:80,phase:"normal"});
  assert.deepStrictEqual(pe.focusRestDisplay(3,90,true,false),{visible:true,value:"00:03",total:"01:30",percent:3,phase:"ending"});
  assert.equal(pe.focusRestDisplay(120,90,true,false).percent,100);
  assert.equal(pe.focusRestDisplay(0,90,false,true).visible,false);
});
test("Focus plate diagram only depicts validated symmetric calculated plates",()=>{
  const svg=pe.renderPlateDiagramHtml({status:"exact",totalKg:60,plates:[20]},20);
  assert.ok(svg.includes('class="focus-plate-diagram"')&&svg.includes('aria-hidden="true"'));
  assert.ok(svg.includes('data-plate-count="1"')&&svg.includes('data-total-kg="60"'));
  assert.equal(pe.renderPlateDiagramHtml({status:"exact",totalKg:62,plates:[20]},20),"");
  assert.equal(pe.renderPlateDiagramHtml({status:"invalid"},20),"");
  assert.ok(pe.renderPlateDiagramHtml({status:"nearest",totalKg:60,plates:[20]},20).includes('data-total-kg="60"'));
});
test("Focus record requires final confirmed save and strict historical record at equal reps",()=>{
  const s={complete:true,date:"2009-12-08",code:"A"};
  const pr=[{name:"Panca",items:[{type:"load",value:60,previous:57.5}]}];
  const chart={name:"Panca",code:"A",reps:[10,10],points:[{date:"2009-12-01",maxKg:57.5,sets:[{kg:57.5,reps:10},{kg:55,reps:10}]},{date:s.date,maxKg:60,sets:[{kg:60,reps:10},{kg:57.5,reps:10}]}]};
  const record=pe.confirmedFocusRecord(s,pr,[chart]);
  assert.deepStrictEqual(record,{name:"Panca",kg:60,previous:57.5,reps:10,delta:2.5});
  assert.ok(pe.renderFocusRecordHtml(record).includes("Record confermato"));
  for(const flags of [{queued:true},{replayed:true},{partial:true},{complete:false}]) assert.equal(pe.confirmedFocusRecord({...s,...flags},pr,[chart]),null);
  assert.equal(pe.confirmedFocusRecord(s,[],[chart]),null);
  assert.equal(pe.confirmedFocusRecord(s,pr,[{...chart,reps:[8,10]}]),null);
  assert.equal(pe.confirmedFocusRecord(s,pr,[{...chart,code:"B"}]),null);
  assert.equal(pe.confirmedFocusRecord(s,pr,[{...chart,points:chart.points.slice(0,1)}]),null);
  assert.equal(pe.confirmedFocusRecord(s,pr,[chart,chart]),null);
  assert.equal(pe.confirmedFocusRecord(s,[{name:"Panca",items:[{type:"epley",value:60,previous:57.5}]}],[chart]),null);
});

test("heart history completeness labels incomplete measurements and keeps export honest", () => {
  const c = require("../../assets/coach.js");
  const sample = {avg:120,max:155,n:4};
  const partial = {heartHistoryStatus:"partial",partialOpenHr:sample};
  assert.match(c.renderRecoveryIndicatorsHtml(partial, [], "2027-01-02", 3), /lettura parziale/i);
  assert.match(c.renderRecoveryIndicatorsHtml(partial, [], "2027-01-02", 3), /120 bpm/);
  assert.match(c.renderRecoveryIndicatorsHtml({heartHistoryStatus:"unavailable"}, [], "2027-01-02", 3), /lettura non disponibile/i);
  assert.match(c.renderRecoveryIndicatorsHtml({openHr:sample}, [], "2027-01-02", 3), /copertura non verificata/i);
  assert.doesNotMatch(c.renderRecoveryIndicatorsHtml({heartHistoryStatus:"complete",openHr:sample}, [], "2027-01-02", 3), /lettura parziale|copertura non verificata/i);
  assert.match(c.renderRecoveryIndicatorsHtml({heartHistoryStatus:"partial",workouts:[{title:"Test",partialHr:sample}]}, [], "2027-01-02", 3), /lettura parziale/i);
  assert.strictEqual(c.heartObservation({heartHistoryStatus:"complete",openHr:{...sample,n:0}}),null);
  assert.strictEqual(c.heartObservation({heartHistoryStatus:"partial",openHr:sample}),null);
  assert.strictEqual(c.heartObservation({heartHistoryStatus:"unavailable",openHr:sample}),null);
  assert.strictEqual(c.heartObservation({heartHistoryStatus:"partial",partialOpenHr:{avg:0,max:0,n:4}}),null);

});

test("session view and export use the same verified heart observation", () => {
  const fs = require("node:fs"), path = require("node:path"), coach = require("../../assets/coach.js");
  const source = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
  const start = source.indexOf("    function healthForSession("), end = source.indexOf("    window.palestraHealthResult",start);
  assert.ok(start >= 0 && end > start);
  const day = "2027-01-02";
  const run = new Function("window","healthCache","lastHealthWindow","data","healthDailyIsCurrent","healthDailyDay","itNum","esc","nativeV3",
    source.slice(start,end)+"\nreturn {html:paintHealthBits(data.today,'A'), exported:verifiedSessionHeart(data.today,'A'), other:verifiedSessionHeart(data.today,'B')};");
  const apply = hc => run({PalestraCoach:coach},hc,{date:day,code:"A",start:100,end:200},{today:day},()=>false,"",String,String,()=>null);
  const hr = {avg:120,max:155,n:4};
  const partial = apply({heartHistoryStatus:"partial",partialOpenHr:hr});
  assert.match(partial.html,/media 120 bpm.*Lettura parziale/);
  assert.strictEqual(partial.exported,null);
  assert.match(apply({heartHistoryStatus:"unavailable"}).html,/Lettura non disponibile/);
  assert.strictEqual(apply({openHr:hr}).exported,null);
  const complete = apply({heartHistoryStatus:"complete",openHr:hr});
  assert.strictEqual(complete.exported.avg,120);
  assert.strictEqual(complete.other,null);
});
