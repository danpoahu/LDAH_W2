"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { recipientsFor, payloadFor, deviceKey, validSubscription } = require("../chatPush");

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
