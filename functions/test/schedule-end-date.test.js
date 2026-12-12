// A recurring schedule's optional endDate ("Ends on", YYYY-MM-DD, inclusive)
// stops the projector from producing sessions after it. Used 12-12 to end the
// 2026 Connect-Gen schedules so 2027 can be built fresh.
//   node functions/test/schedule-end-date.test.js
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'ldah-932d5';
const { __test } = require('../index.js');
const sessions = (ev, from, to) => __test.getEventSessions(ev, { fromDateKey: from, toDateKey: to }).map(s => s.dateKey + ' ' + s.location);
let pass = 0, fail = 0;
function check(name, a, e) { a = JSON.stringify(a); e = JSON.stringify(e); if (a === e) { pass++; return; } fail++; console.error(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`); }
const mon = { id: 's0', location: 'All Islands Virtual', venue: 'Zoom Meeting', frequency: 'weekly', dayOfWeek: 1, startTime: '15:00', endTime: '17:00' };
const hilo = { id: 's2', location: 'Hilo', venue: 'Easter Seals', frequency: 'monthly-nth', dayOfWeek: 4, weekOfMonth: 2, startTime: '09:00', endTime: '11:00' };
const ev = (schs) => ({ isRecurring: true, schedules: schs, cancelledDates: [] });

check('no endDate keeps going', sessions(ev([mon]), '2026-12-20', '2027-01-12'),
  ['2026-12-21 All Islands Virtual', '2026-12-28 All Islands Virtual', '2027-01-04 All Islands Virtual', '2027-01-11 All Islands Virtual']);
check('endDate stops after Dec 31', sessions(ev([{ ...mon, endDate: '2026-12-31' }]), '2026-12-20', '2027-01-12'),
  ['2026-12-21 All Islands Virtual', '2026-12-28 All Islands Virtual']);
check('endDate is inclusive', sessions(ev([{ ...mon, endDate: '2026-12-28' }]), '2026-12-20', '2027-01-12'),
  ['2026-12-21 All Islands Virtual', '2026-12-28 All Islands Virtual']);
check('monthly-nth honours endDate', sessions(ev([{ ...hilo, endDate: '2026-12-31' }]), '2026-12-01', '2027-02-28'),
  ['2026-12-10 Hilo']);
check('empty endDate = no end', sessions(ev([{ ...hilo, endDate: '' }]), '2026-12-01', '2027-01-31'),
  ['2026-12-10 Hilo', '2027-01-14 Hilo']);
check('one schedule ends, a new one starts fresh', sessions(ev([{ ...mon, endDate: '2026-12-31' }, { ...mon, id: 'n1', startTime: '16:00', endTime: '18:00' }]), '2026-12-27', '2027-01-05'),
  ['2026-12-28 All Islands Virtual', '2026-12-28 All Islands Virtual', '2027-01-04 All Islands Virtual']);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
