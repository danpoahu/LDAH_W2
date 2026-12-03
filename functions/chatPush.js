"use strict";
/* LDAH Chat phone notifications (Daniel 2026-12-03: "will it ring or vibrate when a new message
   comes in?"). Standard Web Push with LDAH's own VAPID keys: iPhone home-screen apps (iOS 16.4+)
   show these on the lock screen with the normal sound and vibration.
   - saveChatPushSub (callable, signed in): stores this device's push subscription in the
     server-only chatPushSubs/{uid} doc (no client rule, so only functions read it).
   - onChatMessagePush (messages onCreate): notifies every participant except the sender,
     on every device they turned notifications on for. Dead subscriptions (404/410) are removed. */
const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
const crypto = require("crypto");

const VAPID_PUBLIC = "BF_SPhFfkuL0PRpGH7eGrePsIt-STvF9AeNQgIuYO3S2vZr2ADK_9pFbGEiiE0ZO2iymvly4B4bWWZrVYdjiwbI";
const VAPID_SUBJECT = "https://www.ldahawaii.org";

function recipientsFor(conv, senderId) {
  const seen = {};
  return ((conv && conv.participants) || []).filter((u) => {
    if (!u || u === senderId || seen[u]) return false;
    seen[u] = 1;
    return true;
  });
}

function payloadFor(msg, convId) {
  const m = msg || {};
  let body = String(m.text || "").replace(/\s+/g, " ").trim();
  if (!body) body = m.hasImage ? "📷 Screenshot" : "New message";
  if (body.length > 140) body = body.slice(0, 140) + "…";
  return { title: String(m.senderName || "LDAH Chat"), body, tag: "chat-" + convId, convId };
}

function validSubscription(s) {
  return !!(s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1024 &&
    s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string");
}

function deviceKey(s) {
  return crypto.createHash("sha256").update(String(s && s.endpoint)).digest("hex").slice(0, 24);
}

const saveChatPushSub = functions
  .runWith({ timeoutSeconds: 15, maxInstances: 5 })
  .https.onCall(async (data, context) => {
    if (!context.auth) throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    const d = data || {};
    const sub = d.subscription;
    if (!validSubscription(sub)) throw new functions.https.HttpsError("invalid-argument", "Bad subscription.");
    const key = deviceKey(sub);
    const ref = admin.firestore().collection("chatPushSubs").doc(context.auth.uid);
    if (d.remove === true) {
      await ref.set({ devices: { [key]: admin.firestore.FieldValue.delete() } }, { merge: true });
      return { ok: true, removed: true };
    }
    const page = /^https:\/\/danpoahu\.github\.io\/LDAH-Int\/(STAGE\/)?chat\.html$/.test(String(d.page || "")) ? d.page : "https://danpoahu.github.io/LDAH-Int/chat.html";
    await ref.set({
      uid: context.auth.uid,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      devices: { [key]: { subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        page, ua: String(d.ua || "").slice(0, 200), savedAt: admin.firestore.FieldValue.serverTimestamp() } },
    }, { merge: true });
    return { ok: true };
  });

const onChatMessagePush = functions
  .runWith({ timeoutSeconds: 60, maxInstances: 10, secrets: ["CHAT_VAPID_PRIVATE"] })
  .firestore.document("chatConversations/{convId}/messages/{msgId}")
  .onCreate(async (snap, context) => {
    const msg = snap.data() || {};
    if (msg.helpRequest) return null;
    const convId = context.params.convId;
    const db = admin.firestore();
    const conv = (await db.collection("chatConversations").doc(convId).get()).data() || {};
    const uids = recipientsFor(conv, msg.senderId);
    if (!uids.length) return null;
    const subs = await Promise.all(uids.map((u) => db.collection("chatPushSubs").doc(u).get()));
    const webpush = require("web-push");
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, String(process.env.CHAT_VAPID_PRIVATE || "").trim());
    const base = payloadFor(msg, convId);
    const jobs = [];
    subs.forEach((s) => {
      if (!s.exists) return;
      const devices = (s.data() || {}).devices || {};
      Object.keys(devices).forEach((k) => {
        const dv = devices[k] || {};
        if (!validSubscription(dv.subscription)) return;
        const payload = JSON.stringify(Object.assign({}, base, { url: dv.page || "https://danpoahu.github.io/LDAH-Int/chat.html" }));
        jobs.push(webpush.sendNotification(dv.subscription, payload, { TTL: 3600, urgency: "high", topic: base.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "") })
          .catch(async (e) => {
            if (e && (e.statusCode === 404 || e.statusCode === 410)) {
              await s.ref.set({ devices: { [k]: admin.firestore.FieldValue.delete() } }, { merge: true }).catch(() => {});
            } else {
              console.warn("onChatMessagePush send failed:", s.id, e && (e.statusCode || e.message));
            }
          }));
      });
    });
    await Promise.all(jobs);
    return null;
  });

module.exports = { recipientsFor, payloadFor, validSubscription, deviceKey, saveChatPushSub, onChatMessagePush, VAPID_PUBLIC };
