import { describe, expect, it } from 'vitest'
import { chosenMetrics, DEFAULT_METRICS, METRICS, metricsOf, phaseReading } from './nutrition-metrics.js'
import { shiftDay } from './food-log.js'
import { macroKg, targets } from './nutrition-math.js'

const TODAY = '2026-12-22'          // a Tuesday
const ago = n => shiftDay(TODAY, -n)
const meals = (p, extra) => ['breakfast', 'lunch', 'dinner'].map((m, i) => ({ m, k: 800, p: p[i], c: 90, f: 27, ...extra }))
/** `days` full days up to yesterday, 80 kg moving `slope` kg a day. */
const S = ({ days = 28, eat = () => meals([50, 50, 50]), slope = 0, goal = 'keep', nutrition, ...more } = {}) => {
  const s = { unit: 'kg', body: 'male', workouts: [], routines: [], foodLog: [], bodyweight: [], measures: [],
    nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal, ...nutrition } }
  for (let i = days; i > 0; i--) {
    eat(i).forEach((e, j) => s.foodLog.push({ id: i + '-' + j, d: ago(i), n: 'x', src: 'g:1', ...e }))
    s.bodyweight.push({ d: ago(i), w: 80 - slope * i })
  }
  return { ...s, ...more }
}
const one = (s, id) => metricsOf(s, TODAY, [id])[0]

describe('the choice', () => {
  it('has a default, keeps the list’s order and drops what it does not know', () => {
    expect(chosenMetrics({})).toEqual(DEFAULT_METRICS)
    expect(chosenMetrics({ nutrition: { metrics: ['waist', 'gone', 'pace'] } })).toEqual(['pace', 'waist'])
    expect(chosenMetrics({ nutrition: { metrics: [] } })).toEqual([])
  })
  it('never breaks, with no data or no targets at all', () => {
    for (const s of [{}, { nutrition: null, foodLog: [], bodyweight: [] }]) {
      expect(metricsOf(s, TODAY, METRICS).every(m => m.state === 'none' && m.why)).toBe(true)
      expect(phaseReading(s, TODAY)).toBe(null)
    }
    const s = S({ nutrition: { birthYear: null, heightCm: null } })
    expect(one(s, 'near')).toMatchObject({ state: 'none', why: 'profile' })
    expect(one(s, 'balance')).toMatchObject({ state: 'none', why: 'profile' })
    expect(one(s, 'protein').state).toBe('in')
  })
})

describe('pace', () => {
  it('judges by goal, in % of body weight a week', () => {
    expect(one(S({ goal: 'lose', slope: -0.06 }), 'pace')).toMatchObject({ state: 'in', goal: 'lose' })
    expect(one(S({ goal: 'lose', slope: -0.06 }), 'pace').v).toBeCloseTo(-0.52, 1)
    expect(one(S({ goal: 'lose', slope: -0.2 }), 'pace').state).toBe('low')
    expect(one(S({ goal: 'lose', slope: 0.05 }), 'pace').state).toBe('high')
    expect(one(S({ goal: 'gain', slope: 0.12 }), 'pace').state).toBe('high')
    expect(one(S({ goal: 'gain', slope: -0.05 }), 'pace').state).toBe('low')
  })
  it('gives the margin the benefit of the doubt', () => {
    // Five weigh-ins leave a wide margin: 1.3 % a week is not surely over 1 %.
    const s = S({ goal: 'lose' })
    s.bodyweight = [21, 16, 11, 6, 1].map(i => ({ d: ago(i), w: 80 + 0.15 * i }))
    expect(one(s, 'pace')).toMatchObject({ state: 'in' })
    expect(one(s, 'pace').v).toBeLessThan(-1.2)
  })
  it('says nothing of few weigh-ins, nor of the first week of a goal', () => {
    expect(one(S({ bodyweight: [{ d: ago(20), w: 80 }, { d: ago(1), w: 79 }] }), 'pace').why).toBe('weight')
    expect(one(S({ goal: 'lose', slope: -0.2, nutrition: { since: ago(10) } }), 'pace').why).toBe('weight')
  })
  it('is the same in pounds', () => {
    const kg = S({ goal: 'lose', slope: -0.06 })
    const lb = { ...kg, unit: 'lb', bodyweight: kg.bodyweight.map(b => ({ ...b, w: b.w / 0.45359237 })) }
    expect(one(lb, 'pace').v).toBeCloseTo(one(kg, 'pace').v, 2)
  })
  it('follows the goal the targets use: a minor has no deficit', () => {
    expect(one(S({ goal: 'lose', nutrition: { birthYear: 2010 } }), 'pace').goal).toBe('keep')
  })
})

describe('amounts', () => {
  it('protein: per kg, with a higher ceiling in a deficit', () => {
    expect(one(S(), 'protein')).toMatchObject({ v: 1.9, g: 150, lo: 1.6, hi: 2.2, state: 'in' })
    expect(one(S({ eat: () => meals([30, 30, 30]) }), 'protein').state).toBe('low')
    const much = () => meals([70, 70, 70])
    expect(one(S({ eat: much }), 'protein').state).toBe('high')
    expect(one(S({ eat: much, goal: 'lose' }), 'protein').state).toBe('in')
  })
  it('protein: a high weight for the height is not asked for 1.6 of all of it', () => {
    const big = { bodyweight: [{ d: ago(2), w: 120 }] }
    expect(one(S(big), 'protein')).toMatchObject({ v: 1.3, lo: 1.2, state: 'in' })
    expect(one(S({ ...big, goal: 'lose' }), 'protein').hi).toBe(2.2)
    // 81 kg at a BMI of 25, and a quarter of the other 39.
    expect(one(S({ ...big, nutrition: { perKgOf: 'adjusted' } }), 'protein')).toMatchObject({ v: 1.7, lo: 1.6 })
  })
  it('meals that bring enough protein, more from 65 on', () => {
    expect(one(S(), 'meals')).toMatchObject({ v: 3, per: 20, state: 'in' })
    expect(one(S({ eat: () => meals([5, 45, 100]) }), 'meals')).toMatchObject({ v: 2, state: 'low' })
    expect(one(S({ eat: () => meals([25, 25, 60]), nutrition: { birthYear: 1950 } }), 'meals')).toMatchObject({ v: 1, per: 32, state: 'low' })
  })
  it('fat and carbs', () => {
    expect(one(S(), 'fat')).toMatchObject({ v: 30, state: 'in' })
    expect(one(S(), 'carbs')).toMatchObject({ v: 3.4, state: 'info' })
    expect(one(S({ goal: 'gain', eat: () => meals([50, 50, 50], { c: 60 }) }), 'carbs').state).toBe('low')
  })
  it('energy balance against the expenditure in use', () => {
    const learned = k => ({ learned: { k, at: ago(2) } })
    expect(one(S({ goal: 'lose', nutrition: learned(2800) }), 'balance')).toMatchObject({ v: -400, state: 'in' })
    expect(one(S({ goal: 'lose', nutrition: learned(3100) }), 'balance').state).toBe('low')
    expect(one(S({ goal: 'lose', nutrition: learned(2200) }), 'balance').state).toBe('high')
    expect(one(S({ goal: 'gain', nutrition: learned(2200) }), 'balance').state).toBe('in')
    expect(one(S({ goal: 'gain', nutrition: learned(1900) }), 'balance').state).toBe('high')
    expect(one(S({ nutrition: learned(2800) }), 'balance').state).toBe('info')
    // Much fat to lose: no 500 kcal limit.
    expect(one(S({ goal: 'lose', bodyweight: [{ d: ago(2), w: 120 }], nutrition: learned(3200) }), 'balance').state).toBe('in')
  })
  it('days near the target of each, from when the goal was set', () => {
    const s = S({ nutrition: { kcalOverride: 2500 }, eat: i => meals([50, 50, 50], { k: i <= 7 ? 1000 : 800 }) })
    expect(one(s, 'near')).toMatchObject({ v: 75, n: 21, of: 28, state: 'info' })
    s.nutrition.since = ago(10)
    expect(one(s, 'near')).toMatchObject({ n: 3, of: 10 })
  })
})

describe('what labels do not always say', () => {
  const eat = (fb, share) => () => [{ m: 'lunch', k: 2400 * share, p: 100, c: 200, f: 60, fb }, { m: 'dinner', k: 2400 * (1 - share), p: 50, c: 70, f: 20 }]
  it('fibre is judged only when known for most of the energy, unless it is already enough', () => {
    expect(one(S({ eat: eat(28, 0.5) }), 'fibre')).toMatchObject({ v: 28, state: 'in', least: true })
    expect(one(S({ eat: eat(12, 0.5) }), 'fibre')).toMatchObject({ v: 12, state: 'none', why: 'label' })
    expect(one(S({ eat: eat(12, 0.9) }), 'fibre')).toMatchObject({ state: 'low' })
    // 23 g in nine tenths of the food: the rest probably brings the other two.
    expect(one(S({ eat: eat(23, 0.9) }), 'fibre')).toMatchObject({ state: 'in' })
  })
  it('a limit is broken however many foods keep silent, and is not met by silence', () => {
    const e = (v, share) => () => eat(0, share)().map((x, i) => (i ? x : { ...x, sa: v, sf: v * 4 }))
    expect(one(S({ eat: e(8, 0.3) }), 'salt')).toMatchObject({ v: 8, state: 'high' })
    expect(one(S({ eat: e(2, 0.3) }), 'salt')).toMatchObject({ state: 'none', why: 'label' })
    expect(one(S({ eat: e(2, 0.95) }), 'salt').state).toBe('in')
    expect(one(S({ eat: e(8, 0.95) }), 'satfat')).toMatchObject({ v: 12, state: 'high' })
  })
  it('a recipe speaks through its ingredients', () => {
    const items = [{ k: 2300, fb: 30 }, { k: 100 }]
    expect(one(S({ eat: () => [{ m: 'lunch', k: 2400, p: 150, c: 200, f: 60, fb: 30, items }] }), 'fibre')).toMatchObject({ v: 30, least: true })
  })
})

describe('habits', () => {
  it('weekend against weekdays, and what it adds to the average day', () => {
    const we = i => [0, 6].includes(new Date(ago(i) + 'T12:00:00').getDay())
    const s = S({ eat: i => meals([50, 50, 50], { k: we(i) ? 1000 : 800 }) })
    expect(one(s, 'weekend')).toMatchObject({ v: 600, daily: 170, state: 'high' })
    expect(one(S(), 'weekend')).toMatchObject({ v: 0, state: 'info' })
    expect(one(S({ days: 10 }), 'weekend').why).toBe('days')
  })
  it('days logged count from the first one', () => {
    expect(one(S(), 'coverage')).toMatchObject({ v: 100, state: 'in' })
    expect(one(S({ days: 10 }), 'coverage')).toMatchObject({ v: 100, n: 10, of: 10 })
    expect(one(S({ eat: i => (i % 2 ? [] : meals([50, 50, 50])) }), 'coverage').state).toBe('low')
    expect(one(S({ days: 3 }), 'coverage').why).toBe('days')
  })
  it('waist to height, in cm or inches, lately measured, for adults', () => {
    expect(one(S({ measures: [{ d: ago(5), waist: 84 }] }), 'waist')).toMatchObject({ v: 0.46, state: 'in' })
    expect(one(S({ measures: [{ d: ago(5), waist: 89.5 }] }), 'waist')).toMatchObject({ v: 0.49, state: 'in' })
    expect(one(S({ measures: [{ d: ago(5), waist: 90 }] }), 'waist')).toMatchObject({ v: 0.5, state: 'high' })
    expect(one(S({ measures: [{ d: ago(5), waist: 38 }], unit: 'lb' }), 'waist')).toMatchObject({ v: 0.53, state: 'high' })
    expect(one(S({ measures: [{ d: ago(200), waist: 84 }] }), 'waist').why).toBe('waist')
    expect(metricsOf(S({ nutrition: { birthYear: 2012 } }), TODAY, ['waist'])).toEqual([])
  })
  it('today, half eaten, is never in', () => {
    const s = S()
    s.foodLog.push({ id: 'now', d: TODAY, m: 'lunch', k: 5000, p: 500, c: 0, f: 0 })
    expect(one(s, 'protein').v).toBe(1.9)
  })
})

describe('the phase', () => {
  const lifts = pct => ['a', 'b', 'c'].flatMap(id => [40, 10].map((n, i) => ({ id: id + n, d: ago(n), start: i, entries: [{ id, sets: [{ w: 100 * (i ? 1 + pct / 100 : 1), r: 5, done: true }] }] })))
  const read = ({ slope = 0, pct = 0, waist }) => phaseReading(S({ days: 50, slope, workouts: lifts(pct),
    measures: waist == null ? [] : [{ d: ago(45), waist: 85 }, { d: ago(3), waist: 85 + waist }] }), TODAY)
  it('reads scale, tape and strength together', () => {
    expect(read({ slope: -0.06, pct: 2 })).toMatchObject({ key: 'lossGood', waist: null, strength: 2 })
    expect(read({ slope: -0.06, pct: -5 }).key).toBe('lossRisk')
    expect(read({ slope: 0.05, pct: 4 }).key).toBe('gainGood')
    expect(read({ slope: 0.05, pct: 4, waist: 2 }).key).toBe('gainBoth')
    expect(read({ slope: 0.05, pct: 0, waist: 2 }).key).toBe('gainFat')
    expect(read({ slope: 0.05, pct: 0 }).key).toBe('gainStall')
    expect(read({ pct: 1.5, waist: -2 })).toMatchObject({ key: 'recomp', waist: -2 })
    expect(read({ pct: 3 }).key).toBe('steadyUp')
    expect(read({}).key).toBe('steady')
  })
  it('keeps quiet without training or weigh-ins, and leaves deloads out', () => {
    expect(phaseReading(S({ days: 50 }), TODAY)).toBe(null)
    expect(phaseReading(S({ days: 50, bodyweight: [], workouts: lifts(3) }), TODAY)).toBe(null)
    expect(phaseReading(S({ days: 50, workouts: lifts(3).map(w => ({ ...w, deload: 0.5 })) }), TODAY)).toBe(null)
  })
})

describe('the adjusted weight', () => {
  const s = S({ bodyweight: [{ d: ago(2), w: 120 }], goal: 'lose' })
  const adj = { ...s, nutrition: { ...s.nutrition, perKgOf: 'adjusted' } }
  it('changes protein and fat, never the calories', () => {
    expect(macroKg(s, 2026)).toBe(120)
    expect(macroKg(adj, 2026)).toBeCloseTo(90.75)
    const a = targets(s, 2026), b = targets(adj, 2026)
    expect([a.p, b.p, b.f]).toEqual([264, 200, 82])
    expect(b.k).toBe(a.k)
    expect(b.c).toBeGreaterThan(a.c)
  })
  it('is the body weight itself under a BMI of 25, or without a height', () => {
    expect(macroKg({ ...adj, bodyweight: [{ d: ago(2), w: 75 }] }, 2026)).toBe(75)
    expect(macroKg({ ...adj, nutrition: { perKgOf: 'adjusted' } }, 2026)).toBe(120)
  })
})
