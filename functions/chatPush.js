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
  if (body.length > 140) {
    body = body.slice(0, 140);
    if (/[\uD800-\uDBFF]$/.test(body)) body = body.slice(0, -1); // don't split a surrogate pair
    body += "…";
  }
  return { title: String(m.senderName || "LDAH Chat"), body, tag: "chat-" + convId, convId };
}

function validSubscription(s) {
  return !!(s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1024 &&
    s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string");
}

function deviceKey(s) {
  return crypto.createHash("sha256").update(String(s && s.endpoint)).digest("hex").slice(0, 24);
}

function fcmTokenKey(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex").slice(0, 24);
}

function validFcmToken(token) {
  return typeof token === "string" && token.length >= 20 && token.length <= 4096 && /^[A-Za-z0-9:_-]+$/.test(token);
}

function isAppleUa(ua) {
  return /iPhone|iPad/.test(String(ua || ""));
}

// Conversations whose last message is from someone else and that uid has not read.
function unreadCountFor(convs, uid) {
  return (convs || []).filter((c) => {
    const v = c || {};
    return v.lastSenderId !== uid && !(v.lastReadBy || []).includes(uid);
  }).length;
}

function apnsMessageFor(msg, convId, token, badge) {
  const p = payloadFor(msg, convId);
  return {
    token,
    data: { convId },
    apns: {
      headers: { "apns-priority": "10", "apns-push-type": "alert" },
      payload: { aps: { alert: { title: p.title, body: p.body }, sound: "default", badge, category: "CHAT_MESSAGE", "thread-id": "chat-" + convId } },
    },
  };
}

function badgeMessageFor(token, badge) {
  return {
    token,
    apns: {
      headers: { "apns-priority": "5", "apns-push-type": "background" },
      payload: { aps: { badge, "content-available": 1 } },
    },
  };
}

// Valid web devices and FCM tokens for one chatPushSubs doc. Once the native app has a token,
// iPhone/iPad web-push devices are dropped so the same phone is not alerted twice.
function planSends(subsData) {
  const d = subsData || {};
  const fcm = Object.keys(d.fcm || {})
    .filter((k) => validFcmToken((d.fcm[k] || {}).token))
    .map((k) => [k, d.fcm[k].token]);
  const web = Object.keys(d.devices || {})
    .filter((k) => validSubscription((d.devices[k] || {}).subscription))
    .filter((k) => !(fcm.length && isAppleUa(d.devices[k].ua)))
    .map((k) => [k, d.devices[k]]);
  return { web, fcm };
}

function tsMillis(t) {
  if (t && typeof t.toMillis === "function") return t.toMillis();
  if (t instanceof Date) return t.getTime();
  return null;
}

// Which of a person's iPhone tokens may get a chat push, given their userRoles doc. Only the app
// removes its own token, and after "Sign everyone out", a revoke or archiving it often cannot:
// - no userRoles doc, archived or revoked: not staff any more, drop every token, send nothing;
// - otherwise a token saved at or before signOutAt (or with no savedAt once signOutAt exists)
//   belongs to a signed-out phone: skip it and drop it.
function fcmTokensAllowed(subsData, roleData) {
  const d = subsData || {};
  const hasAny = Object.keys(d.fcm || {}).length > 0;
  const r = roleData || null;
  if (!r || r.isArchived === true || r.role === "revoked") return { send: [], drop: [], dropAll: hasAny };
  const cut = tsMillis(r.signOutAt);
  const send = [];
  const drop = [];
  planSends(d).fcm.forEach(([k, token]) => {
    if (cut !== null) {
      const saved = tsMillis(d.fcm[k].savedAt);
      if (saved === null || saved <= cut) { drop.push(k); return; }
    }
    send.push([k, token]);
  });
  return { send, drop, dropAll: false };
}

// Reads userRoles/{uid} once, removes stale tokens from the sub doc, returns the tokens to send to.
async function allowedFcmTokens(db, subsSnap) {
  const data = subsSnap.data() || {};
  if (!Object.keys(data.fcm || {}).length) return [];
  let roleData = null;
  try {
    const r = await db.collection("userRoles").doc(subsSnap.id).get();
    roleData = r.exists ? (r.data() || {}) : null;
  } catch (e) {
    console.warn("chat fcm role lookup failed:", subsSnap.id, e && e.message);
    return []; // can't tell whether they are still staff: send nothing, delete nothing
  }
  const plan = fcmTokensAllowed(data, roleData);
  const FV = admin.firestore.FieldValue;
  if (plan.dropAll) {
    await subsSnap.ref.set({ fcm: FV.delete() }, { merge: true }).catch((e) => console.warn("chat fcm drop failed:", subsSnap.id, e && e.message));
  } else if (plan.drop.length) {
    const fcm = {};
    plan.drop.forEach((k) => { fcm[k] = FV.delete(); });
    await subsSnap.ref.set({ fcm }, { merge: true }).catch((e) => console.warn("chat fcm drop failed:", subsSnap.id, e && e.message));
  }
  return plan.send;
}

function readGainedBy(before, after) {
  const was = (before && before.lastReadBy) || [];
  return ((after && after.lastReadBy) || []).filter((u) => !was.includes(u));
}

function isDeadFcmError(e) {
  const c = e && e.code;
  return c === "messaging/registration-token-not-registered" || c === "messaging/invalid-registration-token";
}

const toBadge = (n) => Math.max(0, (Number(n) | 0));

// The web client stamps lastSenderId/lastReadBy after creating the message, so the triggering
// conversation may still look read: always count it, and count only the OTHER conversations.
function badgeForNewMessage(otherConvs, uid) {
  return toBadge(unreadCountFor(otherConvs, uid) + 1);
}

async function convsFor(db, uid) {
  const q = await db.collection("chatConversations").where("participants", "array-contains", uid).get();
  return q.docs.map((d) => Object.assign({ _id: d.id }, d.data()));
}

// Send one FCM message; a failure never throws, and a dead token is removed from the sub doc.
async function sendFcm(ref, uid, key, message) {
  try {
    await admin.messaging().send(message);
  } catch (e) {
    if (isDeadFcmError(e)) {
      await ref.set({ fcm: { [key]: admin.firestore.FieldValue.delete() } }, { merge: true }).catch(() => {});
    } else {
      console.warn("chat fcm send failed:", uid, e && (e.code || e.message));
    }
  }
}

const saveChatFcmToken = functions
  .runWith({ timeoutSeconds: 15, maxInstances: 5 })
  .https.onCall(async (data, context) => {
    if (!context.auth) throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    const d = data || {};
    if (!validFcmToken(d.token)) throw new functions.https.HttpsError("invalid-argument", "Bad token.");
    const key = fcmTokenKey(d.token);
    const ref = admin.firestore().collection("chatPushSubs").doc(context.auth.uid);
    if (d.remove === true) {
      await ref.set({ fcm: { [key]: admin.firestore.FieldValue.delete() } }, { merge: true });
      return { ok: true, removed: true };
    }
    await ref.set({
      uid: context.auth.uid,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      fcm: { [key]: { token: d.token, platform: "ios", app: "org.ldahawaii.chat", savedAt: admin.firestore.FieldValue.serverTimestamp() } },
    }, { merge: true });
    return { ok: true };
  });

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
      const plan = planSends(s.data());
      plan.web.forEach(([k, dv]) => {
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
    subs.forEach((s) => {
      if (!s.exists) return;
      if (!planSends(s.data()).fcm.length) return;
      jobs.push((async () => {
        const fcm = await allowedFcmTokens(db, s);
        if (!fcm.length) return;
        let badge = 1;
        try {
          const others = (await convsFor(db, s.id)).filter((c) => c._id !== convId);
          badge = badgeForNewMessage(others, s.id);
        } catch (e) {
          console.warn("chat badge lookup failed:", s.id, e && e.message);
        }
        await Promise.all(fcm.map(([key, token]) => sendFcm(s.ref, s.id, key, apnsMessageFor(msg, convId, token, badge))));
      })());
    });
    await Promise.all(jobs);
    return null;
  });

const onChatConversationRead = functions
  .runWith({ timeoutSeconds: 30, maxInstances: 10 })
  .firestore.document("chatConversations/{convId}")
  .onUpdate(async (change) => {
    const gained = readGainedBy(change.before.data(), change.after.data());
    if (!gained.length) return null;
    const db = admin.firestore();
    await Promise.all(gained.map(async (uid) => {
      const s = await db.collection("chatPushSubs").doc(uid).get();
      if (!s.exists) return;
      if (!planSends(s.data()).fcm.length) return;
      const fcm = await allowedFcmTokens(db, s);
      if (!fcm.length) return;
      let convs;
      try {
        convs = await convsFor(db, uid);
      } catch (e) {
        console.warn("chat badge lookup failed:", uid, e && e.message);
        return;
      }
      const badge = toBadge(unreadCountFor(convs, uid));
      await Promise.all(fcm.map(([key, token]) => sendFcm(s.ref, uid, key, badgeMessageFor(token, badge))));
    }));
    return null;
  });

module.exports = { recipientsFor, payloadFor, validSubscription, deviceKey, fcmTokenKey, validFcmToken, isAppleUa,
  unreadCountFor, apnsMessageFor, badgeMessageFor, planSends, readGainedBy, saveChatPushSub, onChatMessagePush,
  saveChatFcmToken, onChatConversationRead, isDeadFcmError, badgeForNewMessage, fcmTokensAllowed, VAPID_PUBLIC };
