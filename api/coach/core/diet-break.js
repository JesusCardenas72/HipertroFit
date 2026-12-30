/* Which days of a deficit were a diet break: eaten at maintenance on purpose, so an average that
 * holds them is not someone straying from the plan.
 *
 * The app's own rule is frontend/src/lib/diet-break.js breaksOf, which reads the microcycles through
 * lib/microcycle.js, cycle-history.js and mesocycle.js; the server has none of that folder, and a
 * scheduled review runs with no app open to ask. So the rule is repeated here, for this question
 * only, and api/test/coach-diet-break.test.js holds the two to the same days.
 */
const list = v => (Array.isArray(v) ? v : []);
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = v => typeof v === 'string' && ISO.test(v);
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const later = (a, b) => (a > b ? a : b);
const earlier = (a, b) => (a < b ? a : b);

const SESSIONS = { 'full-body': 3, 'upper-lower': 4, ppl: 6 };
const MAX = 14;
const deloaded = w => Number(w.deload) > 0;
const counts = w => w.extra !== true && w.partial !== true;

/** Whether the app works out a deficit for them at all: an adult with a full profile and a BMI from 18.5. */
function inDeficit(S, year) {
  const n = isMap(S?.nutrition) ? S.nutrition : {};
  if (n.goal !== 'lose') return false;
  let bw = null;
  for (const b of list(S.bodyweight)) if (b?.w > 0 && isDay(b.d) && (!bw || b.d > bw.d)) bw = b;
  const kg = bw ? bw.w * (S.unit === 'lb' ? 0.45359237 : 1) : 0;
  const age = n.birthYear ? year - n.birthYear : 0, cm = n.heightCm;
  return kg >= 30 && kg <= 350 && cm >= 120 && cm <= 230 && age >= 18 && age <= 110 && kg / (cm / 100) ** 2 >= 18.5;
}

/** Sessions in one microcycle, and its days on the sequence with the rest days that close it. */
function shape(S) {
  const seq = list(S.program?.seq), rest = s => !s || s === 'rest', steps = seq.filter(s => !rest(s)).length;
  const legacy = Math.round(Number(S.microcycleSessions));
  const key = S.program?.strategy;
  const preset = SESSIONS[key] || (key === 'custom' ? 0 : Object.values(SESSIONS).includes(legacy) ? legacy : 0);
  const len = preset || steps || (legacy >= 1 ? legacy : 6);
  if (!steps) return { len, steps, days: 0, tail: 0 };
  let i = 0, n = 0, tail = 0;
  while (n < len) { if (!rest(seq[i % seq.length])) n++; i++; }
  while (i % seq.length && rest(seq[i % seq.length])) { tail++; i++; }
  return { len, steps, days: i, tail };
}

/** The days of each deload microcycle, those trained before it came down left out. */
function deloadDays(S, today) {
  const { len, steps, days, tail } = shape(S);
  const planned = w => counts(w) && (!steps || !!w.routineId);
  const all = list(S.workouts).filter(w => isMap(w) && isDay(w.d))
    .sort((a, b) => a.d.localeCompare(b.d) || (a.start || 0) - (b.start || 0));
  const start = [S.program?.cycleStart, S.program?.anchor, all[0]?.d].find(isDay) || today;
  const log = list(S.cycleLog).filter(c => isMap(c) && isDay(c.start) && isDay(c.end));
  const marked = list(S.meso?.deloads);
  // Sessions in a row as microcycles: the next planned one after a full block opens another.
  const split = (sessions, first) => {
    const out = first ? [{ start: first, l: [], n: 0 }] : [];
    for (const w of sessions) {
      let cur = out[out.length - 1];
      if (!cur || (planned(w) && cur.n >= len)) out.push(cur = { start: w.d, l: [], n: 0 });
      cur.l.push(w);
      if (planned(w)) cur.n++;
    }
    return out;
  };
  const since = all.filter(w => w.d >= start);
  const blocks = Array.isArray(S.cycleLog)
    ? [{ start, l: since, n: since.filter(planned).length }]
    : split(since, start);
  const before = split(all.filter(w => w.d < start && !log.some(c => w.d >= c.start && w.d <= c.end)), null);
  const ends = (l, k, last) => (k + 1 < l.length ? addDays(l[k + 1].start, -1) : last);
  const cycles = [
    ...log.map(c => ({ start: c.start, end: c.end, l: all.filter(w => w.d >= c.start && w.d <= c.end), deload: c.deload === true })),
    ...before.map((b, k) => ({ start: b.start, end: ends(before, k, addDays(start, -1)), l: b.l })),
    ...blocks.map((b, k) => ({ start: b.start, end: ends(blocks, k, null), l: b.l, n: b.n, deload: marked.includes(k) }))
  ];
  const out = [];
  for (const c of cycles) {
    if (!c.deload && !c.l.some(deloaded)) continue;
    const l = c.l.filter(counts), first = l.findIndex(deloaded);
    const full = (first < 0 ? l : l.slice(0, first)).at(-1);
    const on = !c.end && c.deload;
    const from = full && (on || first >= 0) ? addDays(full.d, 1) : c.start;
    let to = c.end;
    if (on && c.n >= len) {
      const lastOne = c.l.filter(w => w.extra !== true).at(-1);
      to = later(lastOne ? addDays(lastOne.d, tail) : c.start, addDays(c.start, Math.max(0, days - 1)));
    } else if (on) to = later(today, addDays(c.start, Math.max(7, days) - 1));
    else if (!to) to = l.filter(deloaded).at(-1)?.d;
    if (to) out.push({ from, to: earlier(to, addDays(from, MAX - 1)) });
  }
  return out;
}

/** Every break, { from, to } with both days in it, oldest first; none without a deficit. */
export function breaksOf(S, today) {
  if (!inDeficit(S, Number(today.slice(0, 4)))) return [];
  const n = S.nutrition;
  const out = list(n.breaks).filter(b => isMap(b) && isDay(b.from) && isDay(b.to) && b.from <= b.to).map(b => ({ from: b.from, to: b.to }));
  if (isDay(n.breakDeload)) {
    for (const b of deloadDays(S, today)) {
      if (isDay(n.breakStop) && b.from <= n.breakStop) continue;
      const from = later(b.from, n.breakDeload);
      if (from <= b.to) out.push({ from, to: b.to });
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

/** How many days from `from` to `to`, both included, were a break day. */
export function breakDaysIn(breaks, from, to) {
  let n = 0;
  if (breaks.length) for (let d = from; d <= to; d = addDays(d, 1)) if (breaks.some(b => b.from <= d && d <= b.to)) n++;
  return n;
}
