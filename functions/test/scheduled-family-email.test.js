"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { firstName, letterHtml, recipientsFromSignups } = require("../scheduledFamilyEmail");

test("first name from a signup name", () => {
  assert.strictEqual(firstName("Leilani & Daniel Kailiawa"), "Leilani");
  assert.strictEqual(firstName("  Noelani Dela Vega "), "Noelani");
  assert.strictEqual(firstName(""), "there");
});

test("letter uses the branded shell and escapes text", () => {
  const h = letterHtml({ greetingName: "Kai", paragraphs: ["Tickets <b>gone</b> & sorry."], signatureLines: ["Warmly,", "Daniel Pellegrini"] });
  assert.ok(h.includes("logo_blue.png"));
  assert.ok(h.includes("245 N. Kukui St."));
  assert.ok(h.includes("Aloha Kai,"));
  assert.ok(h.includes("Tickets &lt;b&gt;gone&lt;/b&gt; &amp; sorry."));
  assert.ok(h.includes("<strong>Daniel Pellegrini</strong>"));
});

test("recipients: confirmed only, one per email", () => {
  const r = recipientsFromSignups([
    { id: "1", status: "confirmed", email: "a@x.org", name: "A" },
    { id: "2", status: "confirmed", email: "A@x.org", name: "A2" },
    { id: "3", status: "cancelled", email: "b@x.org" },
    { id: "4", status: "confirmed", email: "bad" },
    { id: "5", status: "confirmed", email: "c@x.org", archived: true },
  ]);
  assert.deepStrictEqual(r.map((x) => x.email), ["a@x.org"]);
});

test("greeting word: default Aloha, optional Aloha e", () => {
  assert.ok(letterHtml({ greetingName: "Kai", paragraphs: [] }).includes("Aloha Kai,"));
  assert.ok(letterHtml({ greetingName: "Kai", greeting: "Aloha e", paragraphs: [] }).includes("Aloha e Kai,"));
});

test("block paragraphs: list, buttons, link, box", () => {
  const h = letterHtml({ greetingName: "Kai", paragraphs: [
    "Intro <x>",
    { list: ["Monday, December 7", "Tue & Wed"] },
    { title: "Tap a day:", buttons: [{ label: "Mon, Dec 7", url: "https://www.ldahawaii.org/moving-days.html?d=7" }] },
    { link: { text: "Open the form", url: "https://www.ldahawaii.org/moving-days.html" } },
    { box: ["Where: 245 N. Kukui", "Who: 18+"] },
  ] });
  assert.ok(h.includes("Intro &lt;x&gt;"));
  assert.ok(h.includes("<li") && h.includes("Tue &amp; Wed"));
  assert.ok(h.includes('href="https://www.ldahawaii.org/moving-days.html?d=7"') && h.includes("Mon, Dec 7"));
  assert.ok(h.includes("Tap a day:"));
  assert.ok(h.includes(">Open the form</a>"));
  assert.ok(h.includes("Where: 245 N. Kukui") && h.includes("Who: 18+"));
});

test("buttons and links refuse non-https urls", () => {
  const h = letterHtml({ greetingName: "Kai", paragraphs: [
    { buttons: [{ label: "Bad", url: "javascript:alert(1)" }] },
    { link: { text: "Bad2", url: "http://x.org" } },
  ] });
  assert.ok(!h.includes("javascript:"));
  assert.ok(!h.includes("http://x.org"));
});

test("per-recipient {t} in urls; recipients keep token", () => {
  const blocks = [{ buttons: [{ label: "Mon", url: "https://www.ldahawaii.org/moving-days.html?d=7&t={t}" }] }, { link: { text: "Form", url: "https://www.ldahawaii.org/moving-days.html?t={t}" } }];
  const h = letterHtml({ greetingName: "Kai", paragraphs: blocks, vars: { t: "abcDEF123" } });
  assert.ok(h.includes("moving-days.html?d=7&amp;t=abcDEF123"));
  assert.ok(h.includes("moving-days.html?t=abcDEF123"));
  const h2 = letterHtml({ greetingName: "Kai", paragraphs: blocks });
  assert.ok(!h2.includes("{t}"));
  const r = recipientsFromSignups([{ status: "confirmed", email: "a@x.org", name: "A", token: "tok1" }]);
  assert.strictEqual(r[0].token, "tok1");
});

test("block paragraphs: image, https only, alt escaped", () => {
  const h = letterHtml({ greetingName: "Kai", paragraphs: [{ image: { url: "https://x.org/c.jpg?alt=media&token=1", alt: 'Card "2026"' } }, { image: { url: "javascript:1", alt: "bad" } }] });
  assert.ok(h.includes('src="https://x.org/c.jpg?alt=media&amp;token=1"'));
  assert.ok(h.includes('alt="Card &quot;2026&quot;"'));
  assert.ok(!h.includes("javascript:"));
});
