/* ASQ family questionnaires (Daniel 2026-12-07). LDAH holds the ASQ-3 and
   ASQ:SE-2 rights; staff load each questionnaire's wording, age window and
   cut-offs into asqForms from LDAH's own kit (DAN > ASQ Management >
   Questionnaire library). Nothing here contains ASQ content: these are the
   generic age and scoring rules, pure and tested (test/asq-family.test.js).

   asqForms/{id} shape:
     { tool: 'ASQ-3' | 'ASQ:SE-2', label, interval (months),
       ageFrom: 'M:D', ageTo: 'M:D'      // child's age window, months:days
       areas: [{ key, name, cutoff, monitor,      // ASQ-3: monitor = top of the monitoring zone
                 items: [{ n, text, points? }] }],  // SE-2: points = [often, sometimes, rarely]
       total: { cutoff, monitor },        // SE-2 only: one total score
       overall: [{ n, text }],            // yes/no questions with a comment
       active: true }
*/
"use strict";

/* Age in whole months plus days on `on` (YYYY-MM-DD), the way the ASQ age
   calculator counts it. null for a bad or future birthdate. */
function asqAge(birthdate, on) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(birthdate || "") || !re.test(on || "")) return null;
  const [by, bm, bd] = birthdate.split("-").map(Number);
  const [ty, tm, td] = on.split("-").map(Number);
  const onMs = Date.UTC(ty, tm - 1, td);
  /* The monthly "birthday" after k months, clamped to the month's last day
     (Jan 31 + 1 month = Feb 28/29). */
  const anniv = (k) => {
    const y = by + Math.floor((bm - 1 + k) / 12), m = ((bm - 1 + k) % 12 + 12) % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(bd, last));
  };
  let months = (ty - by) * 12 + (tm - bm);
  if (anniv(months) > onMs) months -= 1;
  if (months < 0) return null;
  return { months, days: Math.round((onMs - anniv(months)) / 864e5) };
}

/* 'M:D' -> comparable number (months * 100 + days). */
function _md(s) {
  const m = /^(\d{1,2})\s*:\s*(\d{1,2})$/.exec(String(s || "").trim());
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}

/* The active forms whose age window holds this child: at most one per tool
   (the first match wins when windows overlap). */
/* tools: which questionnaires to send. ASQ:SE-2 never rides along with the ASQ-3
   (Daniel 12-16): a parent consultant sends it on their own judgment, so the
   default is ASQ-3 only. */
function pickForms(forms, age, tools) {
  if (!age) return [];
  const want = Array.isArray(tools) && tools.length ? tools : ["ASQ-3"];
  const a = age.months * 100 + age.days;
  const byTool = {};
  (forms || []).forEach((f) => {
    if (!f || f.active === false || want.indexOf(f.tool) === -1) return;
    const from = _md(f.ageFrom), to = _md(f.ageTo);
    if (from === null || to === null || a < from || a > to) return;
    if (!byTool[f.tool]) byTool[f.tool] = f;
  });
  return Object.keys(byTool).sort().map((k) => byTool[k]);
}

const ASQ3_POINTS = { yes: 10, sometimes: 5, notyet: 0 };
const SE_CHOICES = ["often", "sometimes", "rarely"];

/* One form's answers -> scores.
   answers: { 'areaKey.n': 'yes'|'sometimes'|'notyet' (ASQ-3) or 'often'|'sometimes'|'rarely' (SE-2),
              'areaKey.n.concern': true (SE-2), 'overall.n': 'yes'|'no', 'overall.n.note': text }
   ASQ-3: up to 2 missing items in an area are filled with that area's average
   item score; more than 2 missing leaves the area 'incomplete'.
   ASQ-3 zones: score <= cutoff 'below' (refer), <= monitor 'monitor', else 'above'.
   SE-2: one total (a ticked concern adds 5); total > cutoff 'concern',
   >= monitor 'monitor', else 'ok'. */
function scoreForm(form, answers) {
  answers = answers || {};
  const out = { formId: form.id || "", tool: form.tool, areas: [], total: null, zone: "", flag: false, missing: 0 };
  if (form.tool === "ASQ:SE-2") {
    let total = 0, answered = 0, count = 0;
    (form.areas || []).forEach((ar) => (ar.items || []).forEach((it) => {
      count++;
      const k = ar.key + "." + it.n, v = answers[k];
      const i = SE_CHOICES.indexOf(v);
      if (i === -1) { out.missing++; return; }
      const pts = Array.isArray(it.points) && it.points.length === 3 ? it.points.map(Number) : [0, 5, 10];
      total += pts[i] || 0;
      if (answers[k + ".concern"] === true) total += 5;
      answered++;
    }));
    const t = form.total || {};
    out.total = total;
    out.answered = answered;
    out.items = count;
    const cut = Number(t.cutoff), mon = Number(t.monitor);
    if (answered === 0) out.zone = "incomplete";
    else if (Number.isFinite(cut) && total > cut) out.zone = "concern";
    else if (Number.isFinite(mon) && total >= mon) out.zone = "monitor";
    else out.zone = "ok";
    out.flag = out.zone === "concern";
    return out;
  }
  (form.areas || []).forEach((ar) => {
    const items = ar.items || [];
    let sum = 0, answered = 0;
    items.forEach((it) => {
      const v = answers[ar.key + "." + it.n];
      if (Object.prototype.hasOwnProperty.call(ASQ3_POINTS, v)) { sum += ASQ3_POINTS[v]; answered++; }
    });
    const missing = items.length - answered;
    out.missing += missing;
    let score = null, zone = "incomplete";
    if (items.length && answered && missing <= 2) {
      score = missing ? Math.round((sum + (sum / answered) * missing) * 100) / 100 : sum;
      const cut = Number(ar.cutoff), mon = Number(ar.monitor);
      if (Number.isFinite(cut) && score <= cut) zone = "below";
      else if (Number.isFinite(mon) && score <= mon) zone = "monitor";
      else zone = "above";
    }
    out.areas.push({ key: ar.key, name: ar.name || ar.key, score, zone, answered, items: items.length });
  });
  out.flag = out.areas.some((a) => a.zone === "below");
  return out;
}

/* Days between two YYYY-MM-DD dates (b - a). */
function daysBetween(a, b) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(a || "") || !re.test(b || "")) return null;
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
}

/* Which reminder step is due for a send that isn't back yet:
   day 7 -> 'remind1', day 14 -> 'remind2', day 21 -> 'call', else ''. */
function reminderDue(send, today) {
  if (!send || send.submittedAt || send.test) return "";
  const d = daysBetween(send.sentDay, today);
  if (d === null) return "";
  if (d >= 21 && !send.callTaskAt) return "call";
  if (d >= 14 && !send.remind2At) return "remind2";
  if (d >= 7 && !send.remind1At) return "remind1";
  return "";
}

/* The child's birthdate for one screening: on the screening itself, else the
   same child (same first name) in the family card's children list. "" when
   neither has one, or two children with that name disagree. */
function screeningBirthdate(e, contact) {
  const ch = (e && e.child) || {};
  const ok = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  const own = ok(ch.birthdate) || ok(ch.birthday) || ok(e && e.birthdate);   /* e.birthdate: typed by staff on a Lions screening */
  if (own) return own;
  const first = (v) => String(v || "").trim().toLowerCase().split(/\s+/)[0] || "";
  const want = first(ch.firstName || (e && e.childName));
  if (!want) return "";
  const kids = contact && Array.isArray(contact.children) ? contact.children : [];
  const found = [...new Set(kids.filter((k) => k && first(k.firstName || k.name) === want).map((k) => ok(k.birthdate)).filter(Boolean))];
  return found.length === 1 ? found[0] : "";
}

/* What the workday-morning ASQ job does with one child (Daniel 2026-12-26):
   "wait"  case assigned today (the ASQ goes the next workday), or no birthdate yet
   "skip"  already handled: sent, entered in ASQ Online, not needed, family said no
   "over"  above the ASQ-3 age: marked, nothing sent
   "email" the right age with no email on file: the consultant gets a task
   "send"  email the ASQ-3 */
function autoSendDecision(o) {
  const rec = o.rec || {};
  if (rec.family || rec.status === "entered" || rec.status === "notNeeded" || rec.familyWants === "no") return "skip";
  if (!o.birthdate) return "wait";
  if (o.assignedDay && o.assignedDay >= o.today) return "wait";
  const age = asqAge(o.birthdate, o.today);
  if (!age) return "wait";
  if (!pickForms(o.forms, age, ["ASQ-3"]).length) return age.months >= 66 ? "over" : "wait";
  return o.email ? "send" : "email";
}

module.exports = { asqAge, pickForms, scoreForm, daysBetween, reminderDue, screeningBirthdate, autoSendDecision, ASQ3_POINTS, SE_CHOICES };
