const test = require("node:test");
const assert = require("node:assert");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "ldah-932d5";
const { _asqLionsTodoKeys: _raw, _asqGroupBySchool, _asqLionsLabel } = require("../index.js").__test;
const _asqLionsTodoKeys = (c, r, t) => _raw(c, r, t).map((x) => x.key);
const T = "2026-11-05";
const kid = (id, child, extra) => Object.assign({ id, source: "lions-screening", child }, extra || {});

test("a new Lions child waits for entry; entered and not-needed do not", () => {
  const c = [{ id: "c1", screenings: [kid("a", { birthdate: "2022-03-01" }), kid("b", { birthdate: "2022-03-01" }), kid("d", { birthdate: "2022-03-01" })] }];
  const recs = { c1__b: { status: "entered" }, c1__d: { status: "notNeeded" } };
  assert.deepStrictEqual(_asqLionsTodoKeys(c, recs, T), ["c1__a"]);
});
test("over ASQ age is held back unless Send anyway", () => {
  const c = [{ id: "c1", screenings: [kid("a", { birthdate: "2019-01-01" }), kid("b", {}, { grade: "2" }), kid("e", { birthdate: "2019-01-01" })] }];
  assert.deepStrictEqual(_asqLionsTodoKeys(c, { c1__e: { sendAnyway: true } }, T), ["c1__e"]);
});
test("school-paper, archived, partner and sandbox families are skipped", () => {
  const c = [
    { id: "c1", screenings: [{ id: "a", source: "school-paper", child: {} }] },
    { id: "c2", archived: true, screenings: [kid("a", {})] },
    { id: "c3", partnerIsland: "Guam", screenings: [kid("a", {})] },
    { id: "c4", sandbox: true, screenings: [kid("a", {})] },
  ];
  assert.deepStrictEqual(_asqLionsTodoKeys(c, {}, T), []);
});
test("no birthdate and no grade still counts (age unknown)", () => {
  assert.deepStrictEqual(_asqLionsTodoKeys([{ id: "c1", screenings: [kid("a", {})] }], {}, T), ["c1__a"]);
});

test("a bunch is split by school, largest first", () => {
  const g = _asqGroupBySchool([{ key: "a", school: "Kahala Elementary" }, { key: "b", school: "Makakilo Elementary" }, { key: "c", school: "Makakilo Elementary" }]);
  assert.deepStrictEqual(g, [{ source: "lions-screening", school: "Makakilo Elementary", keys: ["b", "c"] }, { source: "lions-screening", school: "Kahala Elementary", keys: ["a"] }]);
});

/* 2026-11-30: classroom screenings (school-paper) reach Dustin automatically too. */
test("classroom children are picked up; kiosk, office and online are not", () => {
  const { _asqTodoKeys } = require("../index.js").__test;
  const c = [{ id: "c1", streetAddress: "1 Main St", screenings: [
    { id: "a", source: "school-paper", location: "Seagull Schools at Ocean Pointe", child: { birthdate: "2022-07-02" } },
    { id: "b", source: "outreach-kiosk", child: { birthdate: "2022-07-02" } },
    { id: "d", source: "office-screening", location: "LDAH Office", child: {} },
    { id: "e", source: "online-srp", child: { birthdate: "2022-07-02" } },
    kid("f", { birthdate: "2022-03-01" }, { school: "Kahala Elementary" }),
  ] }];
  assert.deepStrictEqual(_asqTodoKeys(c, {}, T).map((x) => [x.key, x.source, x.school]), [
    ["c1__a", "school-paper", "Seagull Schools at Ocean Pointe"],
    ["c1__f", "lions-screening", "Kahala Elementary"],
  ]);
  assert.deepStrictEqual(_asqLionsTodoKeys(c, {}, T), ["c1__f"]);
});
test("classroom children follow the same entered / over-age / address rules", () => {
  const { _asqTodoKeys } = require("../index.js").__test;
  const sp = (id, child, extra) => Object.assign({ id, source: "school-paper", location: "Pali View Preschool", child }, extra || {});
  const c = [
    { id: "c1", streetAddress: "1 Main St", screenings: [sp("a", { birthdate: "2022-03-01" }), sp("b", { birthdate: "2019-01-01" }), sp("d", { birthdate: "2022-03-01" })] },
    { id: "c2", screenings: [sp("a", { birthdate: "2022-03-01" })] },
  ];
  const r = _asqTodoKeys(c, { c1__d: { status: "entered" } }, T);
  assert.deepStrictEqual(r.map((x) => [x.key, x.ready]), [["c1__a", true], ["c2__a", false]]);
});
test("a classroom school and a Lions school never share a task", () => {
  const g = _asqGroupBySchool([
    { key: "a", source: "school-paper", school: "Kahala" }, { key: "b", source: "lions-screening", school: "Kahala" },
  ]);
  assert.strictEqual(g.length, 2);
});
test("classroom labels drop Church/Preschool and have no (Lions)", () => {
  const { _asqClassLabel } = require("../index.js").__test;
  assert.strictEqual(_asqClassLabel("Central Union Church Preschool"), "Central Union");
  assert.strictEqual(_asqClassLabel("Pali View Preschool"), "Pali View");
  assert.strictEqual(_asqClassLabel("Seagull Schools at Ocean Pointe"), "Seagull Schools at Ocean Pointe");
});
test("labels read plainly", () => {
  assert.strictEqual(_asqLionsLabel("HONOWAI ELEMENTARY SCHOOL"), "Honowai (Lions)");
  assert.strictEqual(_asqLionsLabel("WAI'ALAE ELEMENTARY PCS"), "Wai'alae (Lions)");
  assert.strictEqual(_asqLionsLabel(""), "Lions vision");
});

test("a child needs a mailing address before going to Dustin", () => {
  const { _asqHasAddress } = require("../index.js").__test;
  assert.strictEqual(_asqHasAddress({}, kid("a", {})), false);
  assert.strictEqual(_asqHasAddress({ streetAddress: "  " }, kid("a", {})), false);
  assert.strictEqual(_asqHasAddress({ streetAddress: "1 Main St" }, kid("a", {})), true);
  assert.strictEqual(_asqHasAddress({}, kid("a", {}, { parent: { address: "2 Kukui St" } })), true);
  const r = _raw([{ id: "c1", screenings: [kid("a", {})] }, { id: "c2", streetAddress: "1 Main St", screenings: [kid("b", {})] }], {}, T);
  assert.deepStrictEqual(r.map((x) => [x.key, x.ready]), [["c1__a", false], ["c2__b", true]]);
});
