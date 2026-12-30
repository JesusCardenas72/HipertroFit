/* What the Coach reads of the food diary: averages, only when switched on, and the same figures the
   app's own screens show (frontend/src/lib/nutrition-stats.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nutritionOf } from '../coach/core/context.js';
import { tempData } from './helpers.mjs';
import { average, nutritionShared } from '../../frontend/src/lib/nutrition-stats.js';

tempData();
const { build } = await import('../coach/core/payload.js');
const { shareOf } = await import('../coach/core/categories.js');

const NOW = Date.parse('2026-12-22T12:00:00Z');
const day = n => new Date(NOW - n * 86400000).toISOString().slice(0, 10);
// Eight weeks: some days empty, some logged by halves, today under way.
const state = more => {
  const foodLog = [{ id: 't', d: day(0), n: 'Secret stew', k: 300, p: 9 }];
  for (let i = 1; i <= 56; i++) {
    if (i % 9 === 0) continue;
    const k = i % 10 === 0 ? 900 : 2300 + (i % 5) * 60 + (i > 28 ? 200 : 0);
    foodLog.push({ id: 'a' + i, d: day(i), n: 'Secret stew', k: k / 2, p: 60, c: 100, f: 30 }, { id: 'b' + i, d: day(i), n: 'Secret stew', k: k / 2, p: 61, c: 120, f: 31 });
  }
  return { unit: 'kg', workouts: [], routines: [], foodLog, bodyweight: [{ d: day(3), w: 80 }], nutrition: { goal: 'lose', learned: { k: 2700, at: day(9) } }, ...more };
};

test('the same averages the app shows', () => {
  const n = nutritionOf(state(), NOW), a = average(state(), day(28), day(1));
  assert.deepEqual([n.logged, n.days, n.kcal, n.protein, n.carbs, n.fat, n.proteinPerKg], [a.logged, a.days, a.k, a.p, a.c, a.f, a.perKg]);
  const b = average(state(), day(56), day(29));
  assert.deepEqual([n.before.logged, n.before.kcal], [b.logged, b.k]);
  assert.equal(n.goal, 'lose');
  assert.equal(n.expenditure, 2700);
  const lb = state({ unit: 'lb', bodyweight: [{ d: day(3), w: 176.4 }] });
  assert.equal(nutritionOf(lb, NOW).proteinPerKg, average(lb, day(28), day(1)).perKg);
});

test('goes along only when switched on, without a single food, and not with the module off', () => {
  const opts = { handle: 'h'.repeat(16), kind: 'review', now: NOW };
  assert.equal(build(state(), opts).nutrition, undefined);
  const on = state({ coach: { share: { nutrition: true } } });
  assert.ok(build(on, opts).nutrition.kcal > 0);
  assert.ok(!JSON.stringify(build(on, opts)).includes('Secret stew'));
  assert.equal(build(on, { ...opts, kind: 'create' }).nutrition, undefined);
  const off = { ...on, modules: { nutrition: false } };
  assert.equal(build(off, opts).nutrition, undefined);
  assert.deepEqual([on, state()].map(nutritionShared), [on, state()].map(s => shareOf(s).nutrition));
  assert.equal(nutritionShared(off), false);
  // Figures hidden in the app: an assistant is not to bring them back.
  const hushed = { ...on, nutrition: { ...on.nutrition, quiet: true } };
  assert.equal(build(hushed, opts).nutrition, undefined);
  assert.equal(nutritionShared(hushed), false);
});

test('too few days, or junk, is nothing', () => {
  assert.equal(nutritionOf({ foodLog: [{ d: day(1), k: 2000 }] }, NOW), null);
  assert.equal(nutritionOf({ foodLog: 'x', nutrition: 4 }, NOW), null);
  assert.equal(nutritionOf(null, NOW), null);
});
