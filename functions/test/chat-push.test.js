"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { recipientsFor, payloadFor, deviceKey, validSubscription,
  fcmTokenKey, validFcmToken, unreadCountFor, apnsMessageFor, badgeMessageFor, planSends, readGainedBy } = require("../chatPush");

test("everyone in the conversation except the sender", () => {
  assert.deepStrictEqual(recipientsFor({ participants: ["a", "b"] }, "a"), ["b"]);
  assert.deepStrictEqual(recipientsFor({ participants: ["a", "b", "c"] }, "b"), ["a", "c"]);
  assert.deepStrictEqual(recipientsFor({}, "a"), []);
  assert.deepStrictEqual(recipientsFor({ participants: ["a", "a", ""] }, "x"), ["a"]);
});

test("payload: sender as title, short text body, conversation tag", () => {
  const p = payloadFor({ senderName: "Noelani Dela Vega", text: "x".repeat(300) }, "conv1");
  assert.strictEqual(p.title, "Noelani Dela Vega");
  assert.ok(p.body.length <= 141 && p.body.endsWith("…"));
  assert.strictEqual(p.tag, "chat-conv1");
  assert.strictEqual(payloadFor({ senderName: "A", text: "", hasImage: true }, "c").body, "📷 Screenshot");
  assert.strictEqual(payloadFor({ text: "hi" }, "c").title, "LDAH Chat");
});

test("subscription shape and a stable short device key", () => {
  const sub = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "k1", auth: "k2" } };
  assert.ok(validSubscription(sub));
  assert.ok(!validSubscription({ endpoint: "http://x", keys: { p256dh: "a", auth: "b" } }));
  assert.ok(!validSubscription({ endpoint: "https://x" }));
  assert.strictEqual(deviceKey(sub), deviceKey(Object.assign({}, sub)));
  assert.match(deviceKey(sub), /^[a-f0-9]{24}$/);
});

test("fcm token key and validity", () => {
  assert.match(fcmTokenKey("abc:DEF_123-x".repeat(3)), /^[a-f0-9]{24}$/);
  assert.strictEqual(fcmTokenKey("t".repeat(30)), fcmTokenKey("t".repeat(30)));
  assert.ok(validFcmToken("a".repeat(40)));
  assert.ok(!validFcmToken("short"));
  assert.ok(!validFcmToken("bad token with spaces".repeat(3)));
});
test("unread = not mine and I haven't read it", () => {
  assert.strictEqual(unreadCountFor([
    { lastSenderId: "b", lastReadBy: ["b"] },
    { lastSenderId: "b", lastReadBy: ["b", "a"] },
    { lastSenderId: "a", lastReadBy: ["a"] },
    { lastSenderId: "c" },
  ], "a"), 2);
});
test("APNs alert message", () => {
  const m = apnsMessageFor({ senderName: "Staff One", text: "hi\nthere" }, "c1", "tok", 3);
  assert.strictEqual(m.token, "tok");
  assert.deepStrictEqual(m.data, { convId: "c1" });
  assert.deepStrictEqual(m.apns.payload.aps.alert, { title: "Staff One", body: "hi there" });
  assert.strictEqual(m.apns.payload.aps.badge, 3);
  assert.strictEqual(m.apns.payload.aps.category, "CHAT_MESSAGE");
  assert.strictEqual(m.apns.payload.aps["thread-id"], "chat-c1");
  assert.ok(apnsMessageFor({ text: "😀".repeat(200) }, "c", "t", 0).apns.payload.aps.alert.body.length <= 141);
});
test("badge-only message is silent", () => {
  const m = badgeMessageFor("tok", 0);
  assert.strictEqual(m.apns.headers["apns-push-type"], "background");
  assert.deepStrictEqual(m.apns.payload.aps, { badge: 0, "content-available": 1 });
});
test("planSends drops iPhone web push when the app is installed", () => {
  const web = { endpoint: "https://web.push.apple.com/x", keys: { p256dh: "p", auth: "a" } };
  const desk = { endpoint: "https://fcm.googleapis.com/y", keys: { p256dh: "p", auth: "a" } };
  const data = { devices: { k1: { subscription: web, ua: "Mozilla (iPhone)" }, k2: { subscription: desk, ua: "Mac" } },
                 fcm: { f1: { token: "t".repeat(40) }, f2: { token: "bad" } } };
  const p = planSends(data);
  assert.deepStrictEqual(p.web.map((x) => x[0]), ["k2"]);
  assert.deepStrictEqual(p.fcm, [["f1", "t".repeat(40)]]);
  assert.deepStrictEqual(planSends({ devices: { k1: { subscription: web, ua: "iPhone" } } }).web.map((x) => x[0]), ["k1"]);
  assert.deepStrictEqual(planSends(undefined), { web: [], fcm: [] });
});
test("readGainedBy", () => {
  assert.deepStrictEqual(readGainedBy({ lastReadBy: ["a"] }, { lastReadBy: ["a", "b"] }), ["b"]);
  assert.deepStrictEqual(readGainedBy({}, { lastReadBy: ["a"] }), ["a"]);
  assert.deepStrictEqual(readGainedBy({ lastReadBy: ["a"] }, { lastReadBy: ["b"] }), ["b"]);
});

test("long emoji text never leaves a lone surrogate before the ellipsis", () => {
  const text = "a" + "😀".repeat(200);
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/;
  const direct = payloadFor({ text }, "c").body;
  const viaApns = apnsMessageFor({ text }, "c", "t", 0).apns.payload.aps.alert.body;
  [direct, viaApns].forEach((body) => {
    assert.ok(body.length <= 141);
    assert.ok(body.endsWith("…"));
    assert.ok(!lone.test(body));
  });
});

test("functions are exported for deploy", () => {
  const idx = require("fs").readFileSync(require("path").join(__dirname, "../index.js"), "utf8");
  ["saveChatFcmToken", "onChatConversationRead", "onChatMessagePush"].forEach((n) =>
    assert.match(idx, new RegExp("exports\\." + n + "\\s*=")));
});

test("isDeadFcmError recognises only dead-token codes", () => {
  const cp = require("../chatPush");
  assert.equal(cp.isDeadFcmError({ code: "messaging/registration-token-not-registered" }), true);
  assert.equal(cp.isDeadFcmError({ code: "messaging/invalid-registration-token" }), true);
  assert.equal(cp.isDeadFcmError({ code: "messaging/internal-error" }), false);
  assert.equal(cp.isDeadFcmError(null), false);
});

test("badgeForNewMessage counts the triggering conversation as unread", () => {
  const cp = require("../chatPush");
  assert.equal(cp.badgeForNewMessage([], "u1"), 1);
  assert.equal(cp.badgeForNewMessage([{ lastSenderId: "x", lastReadBy: [] }, { lastSenderId: "x", lastReadBy: ["u1"] }], "u1"), 2);
  assert.equal(cp.badgeForNewMessage(undefined, "u1"), 1);
});

test("fcmTokensAllowed: signed-out, archived and revoked staff get no alerts", () => {
  const { fcmTokensAllowed } = require("../chatPush");
  const ts = (ms) => ({ toMillis: () => ms });
  const tA = "a".repeat(40), tB = "b".repeat(40), tC = "c".repeat(40);
  const subs = { fcm: { before: { token: tA, savedAt: ts(1000) }, equal: { token: tB, savedAt: ts(2000) }, after: { token: tC, savedAt: ts(3000) } } };
  // archived / revoked / no userRoles doc: drop the whole fcm map, send nothing
  const all = { send: [], drop: [], dropAll: true };
  assert.deepStrictEqual(fcmTokensAllowed(subs, { role: "admin", isArchived: true }), all);
  assert.deepStrictEqual(fcmTokensAllowed(subs, { role: "revoked" }), all);
  assert.deepStrictEqual(fcmTokensAllowed(subs, null), all);
  assert.deepStrictEqual(fcmTokensAllowed(subs, undefined), all);
  // signOutAt: tokens saved at or before it are stale
  assert.deepStrictEqual(fcmTokensAllowed(subs, { role: "staff", signOutAt: ts(2000) }),
    { send: [["after", tC]], drop: ["before", "equal"], dropAll: false });
  // no signOutAt: every valid token is sent
  assert.deepStrictEqual(fcmTokensAllowed(subs, { role: "staff" }),
    { send: [["before", tA], ["equal", tB], ["after", tC]], drop: [], dropAll: false });
  // a token with no savedAt counts as stale once a signOutAt exists, but is fine without one
  const noSaved = { fcm: { k: { token: tA } } };
  assert.deepStrictEqual(fcmTokensAllowed(noSaved, { role: "staff", signOutAt: ts(1) }), { send: [], drop: ["k"], dropAll: false });
  assert.deepStrictEqual(fcmTokensAllowed(noSaved, { role: "staff" }), { send: [["k", tA]], drop: [], dropAll: false });
  // nothing to do when there are no tokens
  assert.deepStrictEqual(fcmTokensAllowed({}, { role: "revoked" }), { send: [], drop: [], dropAll: false });
});
