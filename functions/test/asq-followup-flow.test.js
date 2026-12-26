/* The ASQ follow-up flow against an in-memory Firestore (2026-12-26). */
const test = require("node:test");
const assert = require("node:assert");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "ldah-932d5";
const T = require("../index.js").__test;
const NOE = "lwn8EWt6XEbCg5rhM0f8OSy8nTj2";
function fakeDb(seed) {
  const store = JSON.parse(JSON.stringify(seed)); let n = 0;
  const col = (c) => (store[c] = store[c] || {});
  const doc = (c, id) => ({ id, get: async () => snap(c, id),
    set: async (v, o) => { col(c)[id] = Object.assign(o && o.merge ? col(c)[id] || {} : {}, v); },
    update: async (v) => { if (!col(c)[id]) throw new Error("no doc"); Object.assign(col(c)[id], v); },
    delete: async () => { delete col(c)[id]; } });
  const snap = (c, id) => ({ id, exists: !!col(c)[id], data: () => col(c)[id], ref: doc(c, id) });
  const query = (c, fs) => ({ where: (f, op, v) => query(c, fs.concat([[f, op, v]])), limit: () => query(c, fs),
    get: async () => { const docs = Object.keys(col(c)).filter((id) => fs.every(([f, op, v]) => (op === "==" ? col(c)[id][f] === v : (col(c)[id][f] || []).includes(v)))).map((id) => snap(c, id));
      return { docs, empty: !docs.length, size: docs.length, forEach: (fn) => docs.forEach(fn) }; } });
  return { store, collection: (c) => Object.assign(query(c, []), { doc: (id) => doc(c, id || "auto" + (++n)), add: async (v) => { const id = "auto" + (++n); col(c)[id] = v; return doc(c, id); } }) };
}
const caseDoc = (o) => Object.assign({ workflowStep: "caseAdvocacy", status: "Open", caseAdvocacySource: "lions-screening", contactId: "c1", contactName: "Test Family", ownerUid: "pc1", owner: "Pat C" }, o);
const roles = { pc1: { displayName: "Pat Consultant", email: "pat@example.org" } };
const form = { f60: { tool: "ASQ-3", ageFrom: "57:0", ageTo: "66:0", active: true, interval: 60, areas: [] } };

test("tasks go to the case's consultant, Noe when unassigned, the sender for a test or practice family", async () => {
  const x = { contactId: "c1", senderUid: "s1", senderName: "Sender" };
  const db = (c, k) => fakeDb({ userRoles: roles, contacts: { c1: c || {} }, interactions: k ? { k1: k } : {} });
  assert.strictEqual((await T._asqTaskOwner(db({}, caseDoc()), x)).uid, "pc1");
  assert.strictEqual((await T._asqTaskOwner(db({}, caseDoc({ needsAdvocateAssignment: true })), x)).uid, NOE);
  assert.strictEqual((await T._asqTaskOwner(db({}), x)).uid, NOE);
  assert.strictEqual((await T._asqTaskOwner(db({ sandbox: true }, caseDoc()), x)).uid, "s1");
  assert.strictEqual((await T._asqTaskOwner(db({}, caseDoc()), Object.assign({ test: true }, x))).uid, "s1");
});
test("phone-only family: consultant keeps the case and gets one call task", async () => {
  const db = fakeDb({ userRoles: roles, interactions: { k1: caseDoc({ lionsEmailFailed: true }) } });
  const ref = db.collection("interactions").doc("k1");
  await T._lionsPhoneCallTask(db, ref, "k1", caseDoc(), { phone: "8085551234" }, "pc1");
  await T._lionsPhoneCallTask(db, ref, "k1", caseDoc(), { phone: "8085551234" }, "pc1");
  const calls = Object.values(db.store.interactions).filter((i) => i.workflowStep === "screeningInitialCall");
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].ownerUid, "pc1");
  assert.strictEqual(db.store.interactions.k1.ownerUid, "pc1");
});
test("morning job with family sending off never touches a real family", async () => {
  const db = fakeDb({ userRoles: roles, asqForms: form, asqRecords: {}, contacts: { c1: { email: "p@example.org", screenings: [{ id: "s", source: "lions-screening", childName: "Kai", birthdate: "2015-01-01" }] } }, interactions: { k1: caseDoc() } });
  const st = await T._runAsqAutoSend(db, "2026-12-28");
  assert.strictEqual(st.cases, 0);
  assert.deepStrictEqual(db.store.asqRecords, {});
});
test("practice family: over age is marked once; right age with no email makes one task", async () => {
  const db = fakeDb({ userRoles: roles, asqForms: form, asqRecords: {}, contacts: { c1: { sandbox: true, phone: "8085551234", screenings: [
    { id: "old", source: "lions-screening", childName: "Kai", birthdate: "2018-01-01" }, { id: "ok", source: "lions-screening", childName: "Lani", birthdate: "2021-07-10" }, { id: "none", source: "lions-screening", childName: "Noa" }] } }, interactions: { k1: caseDoc() } });
  const st = await T._runAsqAutoSend(db, "2026-12-28");
  assert.deepStrictEqual([st.over, st.noEmail, st.noBirthdate, st.sent], [1, 1, 1, 0]);
  assert.strictEqual(db.store.asqRecords.c1__old.status, "notNeeded");
  const again = await T._runAsqAutoSend(db, "2026-12-29");
  assert.deepStrictEqual([again.over, again.noEmail], [0, 0]);
});
