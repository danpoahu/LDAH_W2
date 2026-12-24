"use strict";
/* Scheduled one-off family letters (Daniel 2026-11-19: the Nutcracker tickets letter
   "should go out on Friday @ five pm"). Pure helpers, tested in
   test/scheduled-family-email.test.js. The scheduler in index.js sends them. */

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* "Leilani & Daniel Kailiawa" -> "Leilani"; blank -> "there". */
function firstName(name) {
  const w = String(name || "").trim().split(/\s+/)[0] || "";
  return w.replace(/[^A-Za-zÀ-ɏʻ'-]/g, "") || "there";
}

/* The same branded shell as the event confirmation email (LDAH logo header,
   grey address footer), with plain-text paragraphs and a signature. */
/* {t} in a url becomes this recipient's token (blank when none). */
function fill(u, vars) {
  const t = vars && /^[A-Za-z0-9]{1,40}$/.test(String(vars.t || "")) ? String(vars.t) : "";
  return String(u || "").replace(/\{t\}/g, t);
}

/* https links only; anything else is dropped. */
function safeUrl(u) {
  const s = String(u || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : "";
}

/* One paragraph. A string is plain text (as before). An object can be
   { list: [..] }, { title, buttons: [{label,url}] }, { link: {text,url} }, { box: [lines] }
   (added 2026-12-03 for the moving-days letter's day buttons) or { image: {url,alt} }
   (added 2026-12-24 for the Christmas card). */
function blockHtml(t, vars) {
  const P = '<p style="margin:0 0 16px;font-size:16px;color:#333333;line-height:1.5;">';
  if (t == null || typeof t !== "object") return P + esc(t) + "</p>";
  if (Array.isArray(t.list)) {
    return '<ul style="margin:0 0 16px;padding-left:22px;font-size:16px;color:#333333;line-height:1.6;">' +
      t.list.map((x) => '<li style="margin:0 0 2px;"><strong>' + esc(x) + "</strong></li>").join("") + "</ul>";
  }
  if (Array.isArray(t.buttons)) {
    const bs = t.buttons.map((b) => b && Object.assign({}, b, { url: fill(b.url, vars) })).filter((b) => b && safeUrl(b.url));
    if (!bs.length) return "";
    const w = Math.floor(100 / bs.length);
    const cells = bs.map((b) => '<td width="' + w + '%" style="padding:0 4px;"><a href="' + esc(safeUrl(b.url)) +
      '" style="display:block;text-align:center;background-color:#F97316;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 6px;border-radius:8px;font-size:15px;">' +
      esc(b.label) + "</a></td>").join("");
    return (t.title ? '<p style="margin:0 0 10px;font-size:15px;color:#333333;font-weight:bold;">' + esc(t.title) + "</p>" : "") +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;"><tr>' + cells + "</tr></table>";
  }
  if (t.link) {
    const u = safeUrl(fill(t.link.url, vars));
    if (!u) return "";
    return '<p style="margin:0 0 18px;text-align:center;font-size:14px;"><a href="' + esc(u) + '" style="color:#1a3c6e;">' + esc(t.link.text || u) + "</a></p>";
  }
  if (t.image) {
    const u = safeUrl(t.image.url);
    if (!u) return "";
    return '<img src="' + esc(u) + '" alt="' + esc(t.image.alt) + '" width="536" style="display:block;width:100%;max-width:536px;height:auto;margin:0 auto 18px;border:0;border-radius:8px;">';
  }
  if (Array.isArray(t.box)) {
    return '<div style="background-color:#FFFBEB;border:1px solid #FDE68A;border-radius:8px;padding:12px 14px;margin:0 0 18px;font-size:15px;color:#333333;line-height:1.6;">' +
      t.box.map(esc).join("<br>") + "</div>";
  }
  return "";
}

function letterHtml({ greetingName, greeting, paragraphs, signatureLines, vars }) {
  const p = (paragraphs || []).map((t) => blockHtml(t, vars)).join("\n      ");
  const hello = /^Aloha( e)?$/.test(String(greeting || "")) ? greeting : "Aloha";
  const sig = (signatureLines || []).map((t, i) => i === 1 ? "<strong>" + esc(t) + "</strong>" : esc(t)).join("<br>");
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f4f4f4;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f4;">
<tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;max-width:600px;width:100%;">
  <tr>
    <td style="background-color:#ffffff;padding:28px 32px 20px;text-align:center;border-bottom:3px solid #1a3c6e;">
      <img src="https://www.ldahawaii.org/logo_blue.png" alt="Leadership in Disabilities &amp; Achievement of Hawai'i" width="150" style="display:block;margin:0 auto;border:0;outline:none;text-decoration:none;">
    </td>
  </tr>
  <tr>
    <td style="padding:32px;">
      <p style="margin:0 0 16px;font-size:16px;color:#333333;">${hello} ${esc(greetingName || "there")},</p>
      ${p}
      ${sig ? '<p style="margin:8px 0 0;font-size:15px;color:#555555;line-height:1.5;">' + sig + "</p>" : ""}
    </td>
  </tr>
  <tr>
    <td style="background-color:#f0f0f0;padding:24px 32px;text-align:center;border-top:1px solid #dddddd;">
      <p style="margin:0 0 4px;font-size:13px;color:#777777;font-weight:bold;">Leadership in Disabilities &amp; Achievement of Hawai'i</p>
      <p style="margin:0 0 4px;font-size:12px;color:#999999;">245 N. Kukui St., Suite 205, Honolulu, HI 96817</p>
      <p style="margin:0;font-size:12px;color:#999999;">Phone: (808) 536-9684</p>
    </td>
  </tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/* One recipient per email address, confirmed signups only. */
function recipientsFromSignups(signups) {
  const seen = {}, out = [];
  (signups || []).forEach((s) => {
    if (!s || s.status !== "confirmed" || s.archived === true) return;
    const email = String(s.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    const k = email.toLowerCase();
    if (seen[k]) return;
    seen[k] = 1;
    out.push({ email, name: s.name || "", signupId: s.id || "", token: s.token || "" });
  });
  return out;
}

module.exports = { esc, safeUrl, firstName, letterHtml, recipientsFromSignups };
