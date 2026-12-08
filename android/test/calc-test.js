const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const calcPath = path.join(__dirname, "..", "..", "assets", "calc.js");
const calcSrc = fs.readFileSync(calcPath, "utf8");
const ctx = vm.createContext({
  Date, Math, Number, String, Object, Array, Set, Map,
  isNaN, isFinite, parseInt, parseFloat
});
vm.runInContext(calcSrc, ctx);

function test(name, fn) {
  fn();
  console.log("PASS", name);
}

test("levels: floor, lookup, names, and Legend overflow", () => {
  assert.strictEqual(ctx.gmLevelFloor(1), 0);
  assert.strictEqual(ctx.gmLevelFloor(2), 300);
  assert.strictEqual(ctx.gmLevelFloor(3), 900);
  assert.strictEqual(ctx.gmLevelFor(0), 1);
  assert.strictEqual(ctx.gmLevelFor(299), 1);
  assert.strictEqual(ctx.gmLevelFor(300), 2);
  assert.strictEqual(ctx.gmLevelName(1), "Matricola");
  assert.strictEqual(ctx.gmLevelName(10), "Leggenda");
  assert.strictEqual(ctx.gmLevelName(11), "Leggenda 2");
  const info = ctx.gmLevelInfo(450);
  assert.strictEqual(info.n, 2);
  assert.strictEqual(info.name, "Apprendista");
  assert.strictEqual(info.pct, 25);
  assert.strictEqual(info.toNext, 450);
});

test("dates: gmAdd, gmDow (Mon=0..Sun=6), and gmWeekStart", () => {
  assert.strictEqual(ctx.gmAdd("2026-12-30", 3), "2027-01-02");
  assert.strictEqual(ctx.gmAdd("2024-02-28", 1), "2024-02-29"); // leap year
  assert.strictEqual(ctx.gmDow("2026-12-07"), 0); // Monday
  assert.strictEqual(ctx.gmDow("2026-12-13"), 6); // Sunday
  assert.strictEqual(ctx.gmWeekStart("2026-12-10"), "2026-12-07");
  assert.strictEqual(ctx.gmWeekStart("2026-12-13"), "2026-12-07");
});

test("math helpers: gmRound1, gmEpley, gmKey", () => {
  assert.strictEqual(ctx.gmRound1(12.36), 12.4);
  assert.strictEqual(ctx.gmEpley(100, 6), 120);
  assert.strictEqual(ctx.gmEpley(80, 10), 106.7);
  assert.strictEqual(ctx.gmKey(82.5), "82.5");
  assert.strictEqual(ctx.gmKey(80), "80.0");
});

test("gmEvalSet and gmApplySet detect PRs without mutating best during eval", () => {
  assert.strictEqual(ctx.gmEvalSet(null, 80, 8).length, 0);
  const best = ctx.gmNewBest();
  ctx.gmApplySet(best, 80, 8, "2026-12-01");
  assert.strictEqual(best.maxLoad, 80);
  assert.strictEqual(best.setVol, 640);
  assert.strictEqual(best.repsAt["80.0"], 8);

  // Eval higher reps at same load: triggers epley, reps, vol (not load)
  const prs = ctx.gmEvalSet(best, 80, 10);
  const types = Array.from(prs.map((p) => p.type)).sort();
  assert.deepStrictEqual(types, ["epley", "reps", "vol"]);
  // Must NOT mutate best
  assert.strictEqual(best.repsAt["80.0"], 8);

  // Higher load lower reps: triggers load
  const loadPr = ctx.gmEvalSet(best, 90, 3);
  assert.ok(loadPr.some((p) => p.type === "load" && p.value === 90 && p.previous === 80));
  // Invalid inputs return empty
  assert.strictEqual(ctx.gmEvalSet(best, 0, 10).length, 0);
  assert.strictEqual(ctx.gmEvalSet(best, 80, -2).length, 0);
});

test("gmAutoGoal uses median of past weeks clamped 2..5 and defaults to 3", () => {
  assert.strictEqual(ctx.gmAutoGoal({}, "2026-12-07"), 3);
  const weekDays = {
    "2026-11-09": { a: 1, b: 1, c: 1, d: 1 }, // 4
    "2026-11-16": { a: 1, b: 1, c: 1, d: 1 }, // 4
    "2026-11-23": { a: 1, b: 1, c: 1, d: 1, e: 1 }, // 5
    "2026-11-30": { a: 1, b: 1, c: 1, d: 1 }, // 4
    "2026-12-07": { a: 1 } // current week excluded
  };
  assert.strictEqual(ctx.gmAutoGoal(weekDays, "2026-12-07"), 4);
  const lowWeeks = { "2026-11-30": { a: 1 } };
  assert.strictEqual(ctx.gmAutoGoal(lowWeeks, "2026-12-07"), 2);
  const highWeeks = { "2026-11-30": { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1 } };
  assert.strictEqual(ctx.gmAutoGoal(highWeeks, "2026-12-07"), 5);
});

test("gmStreakAt counts consecutive met weeks and tolerates unfinished current week", () => {
  const wd = {
    "2026-11-16": { a: 1, b: 1, c: 1 },
    "2026-11-23": { a: 1, b: 1, c: 1 },
    "2026-11-30": { a: 1, b: 1, c: 1 },
    "2026-12-07": { a: 1 } // current week not yet met
  };
  assert.strictEqual(ctx.gmStreakAt(wd, 3, "2026-12-07"), 3);
  wd["2026-12-07"] = { a: 1, b: 1, c: 1 };
  assert.strictEqual(ctx.gmStreakAt(wd, 3, "2026-12-07"), 4);
  delete wd["2026-11-30"];
  assert.strictEqual(ctx.gmStreakAt(wd, 3, "2026-12-07"), 1);
});

test("gmCompute calculates XP, PRs, badges, streak, challenge, and sorted records", () => {
  const lite = [
    // Intentionally unsorted to verify chronological sorting
    { d: "2026-12-08", c: "A", s: 10, t: 3000, ex: [{ n: "Panca piana", k: [[85, 8], [87.5, 6]] }] },
    { d: "2026-12-01", c: "A", s: 10, t: 2500, ex: [{ n: "Panca piana", k: [[80, 8]] }] },
    { d: "2026-12-03", c: "B", s: 12, t: 3500, ex: [{ n: "Squat", k: [[100, 5]] }] }
  ];
  const res = ctx.gmCompute(lite, { today: "2026-12-08", weeklyGoal: 2 });
  assert.strictEqual(res.goal, 2);
  assert.strictEqual(res.goalAuto, false);
  assert.strictEqual(res.totals.sessions, 3);
  assert.strictEqual(res.totals.sets, 32);
  assert.strictEqual(res.totals.tonnage, 9000);
  // First week (Nov 30) had 2 sessions -> 1 perfect week (+150 XP)
  assert.strictEqual(res.totals.perfectWeeks, 1);
  // Third session (Dec 8) beat Panca piana -> 1 PR session (+50 XP)
  assert.strictEqual(res.totals.prs, 1);
  // XP check:
  // s1: 10*10 + 25 + 100 + 0 + 0 = 225
  // s2: 12*10 + 35 + 100 + 0 + 150 = 405
  // s3: 10*10 + 30 + 100 + 50 + 0 = 280
  assert.strictEqual(res.totals.xp, 225 + 405 + 280);
  assert.strictEqual(res.streak.weeks, 1);
  assert.strictEqual(res.streak.best, 1);
  // Challenge vs prev week (6000 * 1.05 = 6300)
  assert.ok(res.challenge);
  assert.strictEqual(res.challenge.prev, 6000);
  assert.strictEqual(res.challenge.target, 6300);
  assert.strictEqual(res.challenge.current, 3000);
  // Badges unlocked: first, pr1, perfect
  const unlockedIds = res.badges.filter((b) => b.unlocked).map((b) => b.id);
  assert.ok(unlockedIds.includes("first"));
  assert.ok(unlockedIds.includes("pr1"));
  assert.ok(unlockedIds.includes("perfect"));
  // Records sorted alphabetically (Panca piana before Squat)
  assert.strictEqual(res.records.length, 2);
  assert.strictEqual(res.records[0].name, "Panca piana");
  assert.strictEqual(res.records[0].maxLoad, 87.5);
  assert.strictEqual(res.records[1].name, "Squat");
});

test("gmLiteFromRecent reverses order and filters invalid sets", () => {
  const recent = [
    { date: "2026-12-08", code: "B", sets: 3, tonnage: 1200, items: [{ name: "Squat", sets: [{ kg: 100, reps: 5 }, { kg: 0, reps: 5 }] }] },
    { date: "2026-12-01", code: "A", sets: 2, tonnage: 800, items: [{ name: "Panca", sets: [{ kg: 80, reps: 8 }] }] },
    { date: "", code: "X", sets: 1, tonnage: 100, items: [] }
  ];
  const lite = ctx.gmLiteFromRecent(recent);
  assert.strictEqual(lite.length, 2);
  assert.strictEqual(lite[0].d, "2026-12-01");
  assert.strictEqual(lite[1].d, "2026-12-08");
  assert.strictEqual(JSON.stringify(lite[1].ex[0].k), JSON.stringify([[100, 5]]));
});
