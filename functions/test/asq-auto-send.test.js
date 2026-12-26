const test = require("node:test");
const assert = require("node:assert");
const A = require("../asqFamily.js");
const forms = [{ id: "f54", tool: "ASQ-3", ageFrom: "51:0", ageTo: "56:30" }, { id: "f60", tool: "ASQ-3", ageFrom: "57:0", ageTo: "66:0" }, { id: "se", tool: "ASQ:SE-2", ageFrom: "54:0", ageTo: "72:0" }];
const today = "2026-12-28";
const go = (o) => A.autoSendDecision(Object.assign({ rec: {}, birthdate: "2021-07-10", assignedDay: "2026-12-27", today, forms, email: true }, o));

test("right age, assigned yesterday, email on file: send", () => assert.strictEqual(go({}), "send"));
test("assigned today waits a day", () => assert.strictEqual(go({ assignedDay: today }), "wait"));
test("no birthdate waits", () => assert.strictEqual(go({ birthdate: "" }), "wait"));
test("exactly 66 months still sends; a day more is over, even with SE-2 loaded", () => {
  assert.strictEqual(go({ birthdate: "2021-06-28" }), "send");
  assert.strictEqual(go({ birthdate: "2021-06-27" }), "over");
  assert.strictEqual(go({ birthdate: "2018-01-01" }), "over");
});
test("right age with no email asks the consultant", () => assert.strictEqual(go({ email: false }), "email"));
test("anything already handled is left alone", () => {
  for (const rec of [{ family: { status: "sent" } }, { status: "entered" }, { status: "notNeeded" }, { familyWants: "no" }]) assert.strictEqual(go({ rec }), "skip");
});
test("a future or broken birthdate never sends", () => {
  assert.strictEqual(go({ birthdate: "2027-05-01" }), "wait");
  assert.strictEqual(go({ birthdate: "7/10/21" }), "wait");
});
test("birthdate: the screening first, then the same child on the card", () => {
  const kids = [{ name: "Kai Test", birthdate: "2021-07-10" }, { name: "Lani Test", birthdate: "2019-01-02" }];
  assert.strictEqual(A.screeningBirthdate({ child: { birthdate: "2020-01-01" }, childName: "Kai Test" }, { children: kids }), "2020-01-01");
  assert.strictEqual(A.screeningBirthdate({ childName: "kai t." }, { children: kids }), "2021-07-10");
  assert.strictEqual(A.screeningBirthdate({ childName: "Noa Test" }, { children: kids }), "");
  assert.strictEqual(A.screeningBirthdate({ childName: "Kai Test" }, { children: kids.concat({ name: "Kai Other", birthdate: "2015-01-01" }) }), "");
});
