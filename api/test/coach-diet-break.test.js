/* The days the Coach takes for a diet break are the ones the app does (frontend/src/lib/diet-break.js):
   the rule is written twice, so it is run twice over a few thousand made-up logs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, breakDaysIn, breaksOf } from '../coach/core/diet-break.js';
import { nutritionOf } from '../coach/core/context.js';
import { breaksOf as appBreaks } from '../../frontend/src/lib/diet-break.js';
import { closeCycle } from '../../frontend/src/lib/cycle-history.js';
import { exitDeload, forceDeloadNow, forceDeloadNext } from '../../frontend/src/lib/mesocycle.js';
import { nutritionDigest } from '../../frontend/src/lib/nutrition-stats.js';

const START = '2026-10-05';
const at = n => addDays(START, n);
const plain = l => l.map(b => [b.from, b.to]);
const profile = { sex: 'male', birthYear: 1990, heightCm: 178, activity: 'low', goal: 'lose' };
const base = more => ({ unit: 'kg', workouts: [], routines: [], bodyweight: [{ d: START, w: 80 }], foodLog: [], nutrition: { ...profile }, ...more });

// A small generator with a seed, so a failure can be run again.
const dice = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const SEQS = [['a', 'rest', 'b', 'rest', 'a', 'rest', 'rest'], ['a', 'b', 'rest', 'a', 'b', 'rest', 'rest'], ['a', 'b', 'a', 'rest'], []];

/** Ten weeks lived a day at a time with the app's own writers. */
function live(seed) {
  const r = dice(seed), one = l => l[Math.floor(r() * l.length)];
  const S = base({ meso: {} });
  if (r() < 0.85) S.program = { on: true, strategy: one(['full-body', 'upper-lower', 'ppl', 'custom', undefined]), anchor: at(0), seq: one(SEQS), ...(r() < 0.7 ? { cycleStart: at(Math.floor(r() * 12)) } : {}) };
  if (r() < 0.3) S.microcycleSessions = one([2, 3, 4, 6]);
  if (r() < 0.4) S.cycleLog = [];
  if (r() < 0.9) S.nutrition.breakDeload = at(Math.floor(r() * 40));
  if (r() < 0.3) S.nutrition.breakStop = at(20 + Math.floor(r() * 50));
  if (r() < 0.4) S.nutrition.breaks = [{ from: at(30), to: at(36) }];
  const closes = r() < 0.6, n = 20 + Math.floor(r() * 50);
  for (let i = 0; i <= n; i++) {
    const x = r();
    if (x < 0.04) S.meso = forceDeloadNow(S);
    else if (x < 0.07) S.meso = forceDeloadNext(S);
    else if (x < 0.09) S.meso = exitDeload(S);
    else if (closes && x < 0.17) Object.assign(S, closeCycle(S, undefined, at(i)));
    if (r() < 0.55) S.workouts.push({ d: at(i), start: i * 10, routineId: r() < 0.85 ? one(['a', 'b']) : null, entries: [],
      ...(r() < 0.35 ? { deload: 0.4 } : {}), ...(r() < 0.08 ? { extra: true } : r() < 0.08 ? { partial: true } : {}) });
  }
  return { S, today: at(n) };
}

test('the same days as the app, over logs of every shape', () => {
  let some = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const { S, today } = live(seed), want = plain(appBreaks(S, today));
    assert.deepEqual(plain(breaksOf(S, today)), want, 'seed ' + seed);
    if (want.length) some++;
  }
  assert.ok(some > 2000, 'most of them have a break to compare: ' + some);
});

test('no deficit, no break: as the app counts them', () => {
  const breaks = [{ from: at(20), to: at(26) }], today = at(28);
  const foodLog = Array.from({ length: 28 }, (_, i) => ({ d: at(i), k: 2000, p: 150, c: 200, f: 60 }));
  const cases = [{}, { goal: 'keep' }, { birthYear: 2010 }, { birthYear: 2008 }, { heightCm: 215 }, { heightCm: null }, { birthYear: null }, { kcalOverride: 1800 }];
  const got = cases.map(c => {
    const S = base({ foodLog, nutrition: { ...profile, breaks, ...c } });
    const mine = nutritionOf(S, Date.parse(today + 'T12:00:00Z')).breakDays;
    assert.equal(mine, nutritionDigest(S, today).planned_diet_break_days, JSON.stringify(c));
    return mine || 0;
  });
  assert.deepEqual(got, [7, 0, 0, 7, 0, 0, 0, 7]);
});

test('the Coach is told how many, before and now, and that today is one', () => {
  const foodLog = Array.from({ length: 56 }, (_, i) => ({ d: at(i), k: 2000, p: 150, c: 200, f: 60 }));
  const S = base({ foodLog, nutrition: { ...profile, breaks: [{ from: at(10), to: at(16) }, { from: at(53), to: at(59) }] } });
  const n = nutritionOf(S, Date.parse(at(56) + 'T12:00:00Z'));
  assert.deepEqual([n.breakDays, n.before.breakDays, n.onBreak], [3, 7, true]);
  const none = nutritionOf(base({ foodLog }), Date.parse(at(56) + 'T12:00:00Z'));
  assert.ok(!('breakDays' in none) && !('onBreak' in none));
});

test('junk is no break', () => {
  assert.deepEqual(breaksOf(null, at(0)), []);
  assert.deepEqual(breaksOf(base({ workouts: [null, 3, { d: 5 }], cycleLog: 'x', meso: 4, program: { seq: 'a' },
    nutrition: { ...profile, breaks: [null, { from: 'x', to: 'y' }, { from: at(5), to: at(2) }], breakDeload: at(0) } }), at(9)), []);
  assert.equal(breakDaysIn([], at(0), at(9)), 0);
});
