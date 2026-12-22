import { describe, expect, it } from 'vitest'
import { addWater, dayTargets, waterGoal, waterOf, weekTypes } from './food-day.js'
import { shiftDay } from './food-log.js'
import { targets } from './nutrition-math.js'

// Wednesday; its week runs from the 21st to the 27th.
const TODAY = '2026-12-23', MON = '2026-12-21'
const S = (more = {}, n = {}) => ({ unit: 'kg', body: 'male', bodyweight: [{ d: '2026-12-01', w: 80 }], workouts: [], dayPlan: {},
  routines: [{ id: 'a', name: 'A', exercises: [] }], week: { 1: 'a', 3: 'a', 5: 'a' }, program: null,
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'active', goal: 'keep', split: 0.2, ...n }, ...more })
const done = (id, d) => ({ id, d, start: Date.parse(d), end: Date.parse(d) + 1, routineId: 'a', entries: [] })
const week = s => Array.from({ length: 7 }, (_, i) => dayTargets(s, shiftDay(MON, i), TODAY))
const sum = (l, k) => l.reduce((a, x) => a + x[k], 0)

describe('training and rest days', () => {
  it('past days are what was trained, the coming ones what is planned', () => {
    // Monday was planned and not trained; Tuesday trained instead.
    expect(weekTypes(S({ workouts: [done('w', '2026-12-22')] }), TODAY, TODAY).map(x => x.train))
      .toEqual([false, true, true, false, true, false, false])
  })
  it('only carbohydrate moves and the week adds up to the same', () => {
    const s = S(), T = targets(s, 2026), w = week(s)
    expect(new Set(w.map(x => x.type))).toEqual(new Set(['train', 'rest']))
    expect(w.every(x => x.p === T.p && x.f === T.f)).toBe(true)
    expect(Math.abs(sum(w, 'k') - 7 * T.k)).toBeLessThanOrEqual(14)
    const [tr, re] = ['train', 'rest'].map(ty => w.find(x => x.type === ty))
    expect(Math.abs(tr.k - re.k - 0.2 * T.k)).toBeLessThanOrEqual(8)
  })
  it('all days alike when off, or when none or every day trains', () => {
    const T = targets(S(), 2026)
    for (const s of [S({}, { split: undefined }), S({ week: {} }), S({ week: { 0: 'a', 1: 'a', 2: 'a', 3: 'a', 4: 'a', 5: 'a', 6: 'a' }, workouts: [done('w', MON), done('v', '2026-12-22')] })]) {
      expect(dayTargets(s, TODAY, TODAY)).toMatchObject({ k: T.k, c: T.c, type: null })
    }
    expect(dayTargets({ bodyweight: [], nutrition: null }, TODAY, TODAY)).toBe(null)
  })
  it('a deload keeps the energy and the protein, and brings the days closer', () => {
    const gap = s => { const w = week(s); return w.find(x => x.type === 'train').k - w.find(x => x.type === 'rest').k }
    const deload = S({ meso: { deloads: [0], pct: 0.4 } })
    expect(Math.abs(sum(week(deload), 'k') - sum(week(S()), 'k'))).toBeLessThanOrEqual(28)
    expect(week(deload)[0].p).toBe(week(S())[0].p)
    expect(Math.abs(gap(deload) - 0.6 * gap(S()))).toBeLessThanOrEqual(8)
  })
  it('a rest day keeps some carbohydrate and never goes below the energy floor', () => {
    const low = week(S({}, { kcalOverride: 1560, proteinPerKg: 1.5 }))
    expect(Math.min(...low.map(x => x.k))).toBeGreaterThanOrEqual(1498)
    const lean = week(S({}, { kcalOverride: 1900, proteinPerKg: 2.4 }))
    expect(Math.min(...lean.map(x => x.c))).toBeGreaterThanOrEqual(49)
  })
  it('a session under way makes today a training day', () => {
    const s = S({ week: { 5: 'a' }, active: { entries: [] } })
    expect(dayTargets(s, TODAY, TODAY).type).toBe('train')
  })
})

it('water: added, taken back, never negative, and a goal by default', () => {
  const s = {}
  addWater(s, TODAY, 250); addWater(s, TODAY, 500)
  expect(waterOf(s, TODAY)).toBe(750)
  addWater(s, TODAY, -5000)
  expect(s.water).toEqual({})
  expect([waterGoal({ body: 'female' }), waterGoal({ body: 'male' }), waterGoal({ nutrition: { waterMl: 0 } })]).toEqual([1600, 2000, 0])
})
