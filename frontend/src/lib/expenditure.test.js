import { describe, expect, it } from 'vitest'
import { acceptProposal, declineProposal, measured, proposal, weightTrend } from './expenditure.js'
import { shiftDay } from './food-log.js'
import { targets, tdee } from './nutrition-math.js'

const TODAY = '2026-12-22'
const FORMULA = tdee({ sex: 'male', age: 36, kg: 80, cm: 180, activity: 'low' })
// A scale's wobble: the same every run, about half a kilo either way.
const noise = i => 0.45 * Math.sin(i * 2.4) + 0.2 * Math.cos(i * 5.1)

/** `days` days up to yesterday: eats `eat`, spends `spend`, weighs in every `every` days. */
function life({ days = 28, eat = 2800, spend = 2800, every = 1, w0 = 80, food, weigh, nutrition = {}, more = {} } = {}) {
  const S = { unit: 'kg', body: 'male', workouts: [], routines: [], week: {}, dayPlan: {}, foodLog: [], bodyweight: [],
    nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'keep', ...nutrition }, ...more }
  for (let i = 0; i < days; i++) {
    const d = shiftDay(TODAY, i - days)
    const k = food ? food(i, eat) : eat
    if (k) S.foodLog.push({ id: 'f' + i, d, k: k / 2 }, { id: 'g' + i, d, k: k / 2 })
    const w = w0 + (eat - spend) / 7700 * i + noise(i)
    const y = weigh ? weigh(i, w) : w
    if (i % every === 0 && y) S.bodyweight.push({ d, w: Math.round(y * 10) / 10 })
  }
  return S
}

describe('the weight trend', () => {
  const line = (n, slope, f = y => y) => Array.from({ length: n }, (_, x) => ({ x, y: f(80 + slope * x + noise(x), x) }))
  it('finds the slope through the wobble', () => {
    expect(weightTrend(line(28, -0.07)).slope).toBeCloseTo(-0.07, 1)
    expect(Math.abs(weightTrend(line(28, -0.07)).slope + 0.07)).toBeLessThan(0.012)
  })
  it('a typo does not move it', () => {
    const t = weightTrend(line(28, 0, (y, x) => x === 20 ? 88 : y))
    expect(t.n).toBe(27)
    expect(Math.abs(t.slope)).toBeLessThan(0.012)
  })
  it('a lasting jump is set apart from the slope', () => {
    const t = weightTrend(line(28, -0.05, (y, x) => x >= 15 ? y + 2 : y))
    expect(t.jump).toBeGreaterThan(1.5)
    expect(Math.abs(t.slope + 0.05)).toBeLessThan(0.025)
  })
  it('a steady loss is not taken for a jump', () => {
    expect(weightTrend(line(28, -0.12)).jump).toBe(0)
  })
  it('needs something to draw a line through', () => {
    expect(weightTrend([{ x: 0, y: 80 }])).toBe(null)
    expect(weightTrend([{ x: 3, y: 80 }, { x: 3, y: 81 }, { x: 3, y: 80 }])).toBe(null)
  })
})

describe('the expenditure measured', () => {
  const near = (S, k, by = 120) => {
    const m = measured(S, TODAY)
    expect(m.ok, m.why).toBe(true)
    expect(Math.abs(m.k - k), `${m.k} for ${k}`).toBeLessThan(by)
    return m
  }
  it('stable, losing and gaining', () => {
    near(life({ eat: 2700, spend: 2700 }), 2700)
    near(life({ eat: 2300, spend: 2850 }), 2850)
    near(life({ eat: 3200, spend: 2900 }), 2900)
  })
  it('days without a log, or logged by halves, are not read as fasting', () => {
    const m = near(life({ eat: 2800, spend: 2800, food: (i, k) => i % 7 === 5 ? 0 : i === 3 ? 600 : k }), 2800)
    expect(m).toMatchObject({ days: 28, logged: 23, eaten: 2800 })
  })
  it('too many gaps: no figure', () => {
    expect(measured(life({ food: (i, k) => i % 3 ? k : 0 }), TODAY)).toMatchObject({ ok: false, why: 'days' })
    expect(measured(life({ days: 12 }), TODAY)).toMatchObject({ ok: false, why: 'days', logged: 12 })
  })
  it('gaps long ago do not spoil a good recent stretch', () => {
    const m = near(life({ food: (i, k) => i < 12 && i % 2 ? 0 : k }), 2800, 200)
    expect(m.days).toBeLessThan(28)
  })
  it('today, still being eaten, does not count', () => {
    const S = life()
    const before = measured(S, TODAY)
    S.foodLog.push({ id: 'x', d: TODAY, k: 5000 })
    expect(measured(S, TODAY)).toEqual(before)
  })
  it('jumps on the scale: a typo, and two kilos of water that stay', () => {
    near(life({ weigh: (i, w) => i === 24 ? w + 9 : w }), 2800)
    const m = near(life({ weigh: (i, w) => i >= 14 ? w + 2 : w }), 2800, 160)
    expect(m.jump).toBeGreaterThan(1.5)
  })
  it('weighs few or lopsided weigh-ins for what they are', () => {
    expect(measured(life({ every: 12 }), TODAY)).toMatchObject({ ok: false, why: 'weight' })
    expect(measured(life({ weigh: (i, w) => i < 10 ? w : null }), TODAY)).toMatchObject({ ok: false, why: 'weight' })
    // Weekly weigh-ins prove less than daily ones: the answer stays nearer the figure in use.
    const pull = every => Math.abs(measured(life({ eat: 2300, spend: 3200, every }), TODAY).k - FORMULA)
    expect(pull(7)).toBeLessThan(pull(1))
  })
  it('an impossible result is the diary\'s fault, not the body\'s', () => {
    expect(measured(life({ eat: 1500, spend: 1500 }), TODAY)).toMatchObject({ ok: false, why: 'odd' })
  })
  it('pounds and an unfinished profile', () => {
    const kg = life({ eat: 2400, spend: 2800 })
    const lb = { ...kg, unit: 'lb', bodyweight: kg.bodyweight.map(b => ({ ...b, w: b.w / 0.45359237 })) }
    expect(measured(lb, TODAY).k).toBe(measured(kg, TODAY).k)
    expect(measured({ ...kg, nutrition: {} }, TODAY)).toMatchObject({ ok: false, why: 'profile' })
  })
  it('the first week after changing the goal is left out', () => {
    const S = life({ nutrition: { since: shiftDay(TODAY, -24) } })
    expect(measured(S, TODAY).days).toBeLessThanOrEqual(17)
    S.nutrition.since = shiftDay(TODAY, -15)
    expect(measured(S, TODAY)).toMatchObject({ ok: false, why: 'days' })
  })
})

describe('the proposal', () => {
  it('moves the target as much as the expenditure, 200 kcal at most', () => {
    const S = life({ eat: 2600, spend: 3300 })
    const p = proposal(S, TODAY)
    expect(p.m.k - p.from).toBeGreaterThan(200)
    expect(Math.abs(p.to - p.from - 200)).toBeLessThanOrEqual(5)
    expect(p.next - p.target).toBeGreaterThan(180)
    expect(S.nutrition.learned).toBeUndefined()
    acceptProposal(S, p, TODAY)
    expect(targets(S, 2026).k).toBe(p.next)
    expect(targets(S, 2026).tdee).toBe(p.to)
  })
  it('says nothing over a small difference', () => {
    expect(proposal(life({ eat: FORMULA, spend: FORMULA }), TODAY)).toBe(null)
  })
  it('after an answer, either one, it waits a week', () => {
    const S = life({ eat: 2600, spend: 3300 })
    const yes = structuredClone(S), no = structuredClone(S)
    acceptProposal(yes, proposal(S, TODAY), shiftDay(TODAY, -3)); declineProposal(no, shiftDay(TODAY, -3))
    expect([proposal(yes, TODAY), proposal(no, TODAY)]).toEqual([null, null])
    declineProposal(no, shiftDay(TODAY, -7))
    expect(proposal(no, TODAY)).toBeTruthy()
  })
  it('keeps quiet during a deload and with the calories set by hand', () => {
    const o = { eat: 2600, spend: 3300 }
    expect(proposal(life({ ...o, more: { meso: { deloads: [0] } } }), TODAY)).toBe(null)
    expect(proposal(life({ ...o, nutrition: { kcalOverride: 2600 } }), TODAY)).toBe(null)
  })
  it('never brings back a deficit the profile rules out', () => {
    const S = life({ eat: 2600, spend: 3300, nutrition: { goal: 'lose', birthYear: 2010 } })
    const p = proposal(S, TODAY)
    if (p) acceptProposal(S, p, TODAY)
    expect(targets(S, 2026)).toMatchObject({ goal: 'keep' })
  })
})
