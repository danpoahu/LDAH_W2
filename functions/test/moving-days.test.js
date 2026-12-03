"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { validToken, prefillFrom } = require("../movingDays");

test("token shape", () => {
  assert.ok(validToken("aB3dE5gH7jK9mN1pQ3sT"));
  assert.ok(!validToken("short"));
  assert.ok(!validToken("../../etc"));
  assert.ok(!validToken(null));
});

test("prefill returns only the form fields, and nothing once expired", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  const doc = { firstName: "Kai", lastName: "Lee", email: "k@x.org", phone: "8085550100", contactId: "c1", notes: "secret", expiresAt: new Date("2026-12-10T10:00:00Z") };
  assert.deepStrictEqual(prefillFrom(doc, now), { firstName: "Kai", lastName: "Lee", email: "k@x.org", phone: "8085550100", contactId: "c1" });
  assert.strictEqual(prefillFrom(Object.assign({}, doc, { expiresAt: new Date("2026-12-01T00:00:00Z") }), now), null);
  assert.strictEqual(prefillFrom(null, now), null);
});
