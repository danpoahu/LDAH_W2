"use strict";
/* Moving-days sign-up auto-fill (Daniel 2026-12-03). Each letter's buttons carry a random
   token; movingDaysInvites/{token} (server-only, no client rule) holds that person's form
   fields. The page asks movingDaysPrefill for them, so no personal details sit in the link. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");

function validToken(t) { return typeof t === "string" && /^[A-Za-z0-9]{20,40}$/.test(t); }

function prefillFrom(doc, now) {
  if (!doc) return null;
  const exp = doc.expiresAt && doc.expiresAt.toDate ? doc.expiresAt.toDate() : doc.expiresAt;
  if (exp && now && exp.getTime() < now.getTime()) return null;
  const s = (v) => String(v == null ? "" : v);
  return { firstName: s(doc.firstName), lastName: s(doc.lastName), email: s(doc.email), phone: s(doc.phone), contactId: s(doc.contactId) };
}

const movingDaysPrefill = functions
  .runWith({ timeoutSeconds: 15, maxInstances: 5 })
  .https.onCall(async (data) => {
    const t = (data || {}).t;
    if (!validToken(t)) return { found: false };
    const ref = admin.firestore().collection("movingDaysInvites").doc(t);
    const snap = await ref.get();
    const out = prefillFrom(snap.exists ? snap.data() : null, new Date());
    if (!out) return { found: false };
    try { await ref.update({ lastOpenedAt: admin.firestore.FieldValue.serverTimestamp(), openCount: admin.firestore.FieldValue.increment(1) }); } catch (e) { /* log only */ }
    return Object.assign({ found: true }, out);
  });

module.exports = { validToken, prefillFrom, movingDaysPrefill };
