"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { asqAge, pickForms, scoreForm, daysBetween, reminderDue } = require("../asqFamily.js");

test("asqAge counts whole months and days", () => {
  assert.deepStrictEqual(asqAge("2023-06-08", "2026-12-07"), { months: 41, days: 29 });
  assert.deepStrictEqual(asqAge("2024-01-31", "2024-03-01"), { months: 1, days: 1 });
  assert.deepStrictEqual(asqAge("2024-02-15", "2024-02-15"), { months: 0, days: 0 });
  assert.strictEqual(asqAge("2027-01-01", "2026-12-07"), null);
  assert.strictEqual(asqAge("", "2026-12-07"), null);
});

const F = [
  { id: "a30", tool: "ASQ-3", ageFrom: "28:16", ageTo: "31:15" },
  { id: "a33", tool: "ASQ-3", ageFrom: "31:16", ageTo: "34:15" },
  { id: "s30", tool: "ASQ:SE-2", ageFrom: "24:0", ageTo: "35:30" },
  { id: "old", tool: "ASQ-3", ageFrom: "28:16", ageTo: "31:15", active: false },
];
test("pickForms: ASQ-3 only by default; ASQ:SE-2 only when asked for (never together)", () => {
  assert.deepStrictEqual(pickForms(F, { months: 30, days: 2 }).map((f) => f.id), ["a30"]);
  assert.deepStrictEqual(pickForms(F, { months: 31, days: 16 }).map((f) => f.id), ["a33"]);
  assert.deepStrictEqual(pickForms(F, { months: 30, days: 2 }, ["ASQ:SE-2"]).map((f) => f.id), ["s30"]);
  assert.deepStrictEqual(pickForms(F, { months: 40, days: 0 }), []);
  assert.deepStrictEqual(pickForms(F, null), []);
});

const A3 = { id: "a30", tool: "ASQ-3", areas: [
  { key: "com", cutoff: 30, monitor: 40, items: [1, 2, 3, 4, 5, 6].map((n) => ({ n })) },
  { key: "gm", cutoff: 25, monitor: 35, items: [1, 2, 3, 4, 5, 6].map((n) => ({ n })) },
] };
test("ASQ-3 scoring, zones and missing items", () => {
  const ans = {};
  [1, 2, 3, 4, 5, 6].forEach((n) => { ans["com." + n] = "yes"; });
  ["yes", "yes", "notyet", "notyet", "sometimes"].forEach((v, i) => { ans["gm." + (i + 1)] = v; });   // gm.6 missing
  const s = scoreForm(A3, ans);
  assert.strictEqual(s.areas[0].score, 60);
  assert.strictEqual(s.areas[0].zone, "above");
  assert.strictEqual(s.areas[1].score, 30);   // 25 + 25/5 adjusted
  assert.strictEqual(s.areas[1].zone, "monitor");
  assert.strictEqual(s.flag, false);
  const low = scoreForm(A3, { "com.1": "notyet", "com.2": "notyet", "com.3": "notyet", "com.4": "sometimes", "com.5": "sometimes", "com.6": "sometimes" });
  assert.strictEqual(low.areas[0].score, 15);
  assert.strictEqual(low.areas[0].zone, "below");
  assert.strictEqual(low.areas[1].zone, "incomplete");
  assert.strictEqual(low.flag, true);
});

const SE = { id: "s30", tool: "ASQ:SE-2", total: { cutoff: 50, monitor: 35 }, areas: [{ key: "se", items: [
  { n: 1 }, { n: 2, points: [10, 5, 0] }, { n: 3 },
] }] };
test("ASQ:SE-2 total, reversed items and concerns", () => {
  const s = scoreForm(SE, { "se.1": "rarely", "se.2": "often", "se.3": "sometimes", "se.3.concern": true });
  assert.strictEqual(s.total, 10 + 10 + 5 + 5);
  assert.strictEqual(s.zone, "ok");
  const hi = scoreForm(Object.assign({}, SE, { total: { cutoff: 20, monitor: 15 } }), { "se.1": "rarely", "se.2": "often", "se.3": "rarely" });
  assert.strictEqual(hi.zone, "concern");
  assert.strictEqual(hi.flag, true);
});

test("reminders: day 7, day 14, then a call task at day 21", () => {
  assert.strictEqual(daysBetween("2026-12-01", "2026-12-08"), 7);
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01" }, "2026-12-07"), "");
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01" }, "2026-12-08"), "remind1");
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01", remind1At: 1 }, "2026-12-15"), "remind2");
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01", remind1At: 1, remind2At: 1 }, "2026-12-22"), "call");
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01", submittedAt: 1 }, "2026-12-22"), "");
  assert.strictEqual(reminderDue({ sentDay: "2026-12-01", test: true }, "2026-12-22"), "");
});
