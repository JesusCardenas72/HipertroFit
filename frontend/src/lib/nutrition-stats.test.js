import { describe, expect, it } from 'vitest'
import { average, fullDays, mesoNutrition, nutritionDigest, stallCauses, weeklyNutrition } from './nutrition-stats.js'
import { buildDigest } from './ai-digest.js'
import { buildPrompt } from './ai-prompt.js'
import { buildExport } from './ai-export.js'
import { shiftDay } from './food-log.js'

const TODAY = '2026-12-22'
const ago = n => shiftDay(TODAY, -n)
/** `days` days up to yesterday; k(i) is what was eaten i days ago (0: not logged). */
const S = ({ days = 28, k = () => 2500, p = 150, slope = 0, ...more } = {}) => {
  const s = { unit: 'kg', body: 'male', workouts: [], routines: [], foodLog: [], bodyweight: [],
    nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'keep' }, ...more }
  for (let i = days; i > 0; i--) {
    if (k(i)) s.foodLog.push({ id: 'f' + i, d: ago(i), n: 'Secret stew', k: k(i), p, c: 250, f: 80 })
    s.bodyweight.push({ d: ago(i), w: 80 - slope * i })
  }
  return s
}

describe('averages', () => {
  it('leave out empty days, half-logged ones and today', () => {
    const s = S({ k: i => i % 7 === 0 ? 0 : i === 3 ? 700 : 2500 })
    s.foodLog.push({ id: 'now', d: TODAY, k: 9000 })
    expect(average(s, ago(28), ago(1))).toEqual({ days: 28, logged: 23, k: 2500, p: 150, c: 250, f: 80, perKg: 1.9 })
    expect(fullDays(s, ago(3), ago(3))).toEqual([])
    expect(average(S({ days: 2 }), ago(28), ago(1))).toBe(null)
  })
  it('per week, from Monday, only weeks with enough days', () => {
    const w = weeklyNutrition(S({ days: 22 }), ago(60), TODAY)
    // Monday the 21st is a week of one day; the 30th of November opens the first one.
    expect(w.map(x => [x.week, x.logged])).toEqual([['2026-11-30', 7], ['2026-12-07', 7], ['2026-12-14', 7]])
  })
})

describe('a stall and what was eaten', () => {
  it('names a deficit and low protein, each only when there is one', () => {
    expect(stallCauses(S({ k: () => 1900 }), TODAY)).toMatchObject({ gap: expect.any(Number) })
    expect(stallCauses(S({ k: () => 1900 }), TODAY)).not.toHaveProperty('perKg')
    expect(stallCauses(S({ k: () => 2700, p: 100 }), TODAY)).toEqual({ perKg: 1.3 })
    expect(stallCauses(S({ k: () => 2700 }), TODAY)).toBe(null)
  })
  it('no deficit is claimed while the weight goes up', () => {
    expect(stallCauses(S({ k: () => 1900, slope: 0.05 }), TODAY)).toBe(null)
  })
  it('says nothing with few days, no profile to compare with, or the module off', () => {
    expect(stallCauses(S({ days: 12, k: () => 1900 }), TODAY)).toBe(null)
    expect(stallCauses(S({ k: () => 1900, nutrition: null }), TODAY)).toBe(null)
    expect(stallCauses(S({ k: () => 1900, modules: { nutrition: false } }), TODAY)).toBe(null)
  })
})

it('the mesocycle: all of it and each microcycle, the running one up to yesterday', () => {
  const s = S({ k: i => i > 14 ? 2400 : 2800 })
  const m = mesoNutrition(s, { start: ago(28), end: TODAY, micros: [{ start: ago(28), end: ago(15) }, { start: ago(14), end: null }, { start: ago(1), end: null }] }, TODAY)
  expect(m).toMatchObject({ days: 28, logged: 28, k: 2600 })
  expect(m.micros.map(x => x && x.k)).toEqual([2400, 2800, null])
  expect(mesoNutrition({ ...s, foodLog: [] }, { start: ago(28), end: TODAY, micros: [] }, TODAY)).toBe(null)
  expect(mesoNutrition(s, { start: TODAY, end: TODAY, micros: [] }, TODAY)).toBe(null)
})

describe('what an assistant reads', () => {
  const at = { today: TODAY, now: Date.parse(TODAY + 'T12:00:00Z') }
  it('nothing until switched on', () => {
    const d = buildDigest(S(), at)
    expect(d).not.toHaveProperty('nutrition')
    expect(buildPrompt(d) + buildExport(S(), at).text).not.toMatch(/nutrition/)
  })
  it('switched on: averages, target and expenditure, never a food', () => {
    const s = S({ coach: { share: { nutrition: true } } })
    const d = buildDigest(s, at), file = buildExport(s, at).text
    expect(d.nutrition).toEqual(nutritionDigest(s, TODAY))
    expect(d.nutrition).toMatchObject({ kcal: 2500, days_logged: 28, target: { kcal: expect.any(Number) }, expenditure: { source: 'formula' } })
    expect(buildPrompt(d)).toMatch(/no guilt/)
    expect(file).toMatch(/## nutrition_weeks[\s\S]*2026-12-14,7,2500,150,250,80/)
    expect(buildPrompt(d) + file).not.toMatch(/Secret stew/)
  })
  it('says how many of the days were a diet break, or the average would read as straying', () => {
    const cut = breaks => { const s = S(); s.nutrition = { ...s.nutrition, goal: 'lose', breaks }; return nutritionDigest(s, TODAY) }
    expect(cut([{ from: ago(10), to: ago(4) }]).planned_diet_break_days).toBe(7)
    expect(cut([{ from: ago(30), to: ago(27) }]).planned_diet_break_days).toBe(2)
    expect('planned_diet_break_days' in cut([])).toBe(false)
  })
})
