import { describe, expect, it } from 'vitest'
import { estimate, mealHasProtein, proteinRich, proteinState, quiet, setQuiet } from './food-quiet.js'
import { nutritionShared } from './nutrition-stats.js'

const S = n => ({ unit: 'kg', body: 'male', bodyweight: [{ d: '2026-12-01', w: 80 }], workouts: [], routines: [],
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'keep', ...n } })

it('is off until switched on, and leaves the rest of the targets alone', () => {
  expect(quiet({})).toBe(false)
  expect(quiet({ nutrition: null })).toBe(false)
  const s = S({ rate: 0.5 })
  setQuiet(s, true)
  expect(quiet(s)).toBe(true)
  setQuiet(s, false)
  expect(s.nutrition).toEqual(S({ rate: 0.5 }).nutrition)
  const none = { nutrition: null }
  setQuiet(none, true)
  expect(quiet(none)).toBe(true)
})
it('hands no averages to an assistant, which would answer in calories', () => {
  const s = { ...S(), coach: { share: { nutrition: true } } }
  expect(nutritionShared(s)).toBe(true)
  setQuiet(s, true)
  expect(nutritionShared(s)).toBe(false)
})
it('calls a food rich in protein by its energy and its weight', () => {
  expect(proteinRich({ k: 110, p: 23 }, 100)).toBe(true)       // chicken
  expect(proteinRich({ k: 96, p: 6.8 }, 200)).toBe(true)       // a glass of milk
  expect(proteinRich({ k: 15, p: 1.4 }, 100)).toBe(false)      // lettuce
  expect(proteinRich({ k: 580, p: 21 }, 100)).toBe(false)      // almonds: mostly fat
  expect(proteinRich({ k: 300, p: 20 })).toBe(true)            // a quick add
  expect(proteinRich({ k: 20, p: 4 })).toBe(false)
  expect(proteinRich({ k: 0 }, 100)).toBe(false)
  expect(proteinRich(undefined)).toBe(false)
})
it('tells the day and the meal in steps', () => {
  expect([0, 10, 60, 110, 150, 400].map(p => proteinState(p, 160))).toEqual(['none', 'start', 'half', 'near', 'done', 'done'])
  expect(proteinState(50, null)).toBe(null)
  expect(mealHasProtein(S(), { p: 20 }, 2026)).toBe(true)
  expect(mealHasProtein(S(), { p: 19 }, 2026)).toBe(false)
  expect(mealHasProtein({ ...S(), bodyweight: [] }, { p: 40 }, 2026)).toBe(null)
})
describe('a meal told by its size', () => {
  const at = (o, n) => estimate(S({ kcalOverride: 2000, ...n }), { meal: 'lunch', ...o }, 2026)
  it('is that part of the day, and its macros add up to it', () => {
    const m = at({})
    expect(m.k).toBe(700)
    expect(Math.abs(m.p * 4 + m.c * 4 + m.f * 9 - m.k)).toBeLessThan(10)
    expect(at({ size: 'small' }).k).toBe(420)
    expect(at({ size: 'large' }).k).toBe(1050)
    expect(at({}, { meals: [{ id: 'lunch', pct: 50 }] }).k).toBe(1000)
    expect(at({ meal: 'x1' }, { meals: [{ id: 'x1', n: 'One' }, { id: 'x2', n: 'Two' }] }).k).toBe(1000)
  })
  it('with protein, always enough for its meal to count; without, clearly less', () => {
    for (const meal of ['breakfast', 'lunch', 'snack', 'dinner']) expect(at({ meal }).p).toBeGreaterThanOrEqual(20)
    expect(at({ protein: false }).p).toBeLessThan(at({}).p / 2)
    // Never more energy in protein than the meal has.
    const tiny = at({ meal: 'snack', size: 'small' })
    expect(tiny.c).toBeGreaterThanOrEqual(0)
  })
  it('works with nothing filled in', () => {
    expect(estimate({}, { meal: 'dinner' }, 2026)).toMatchObject({ k: 600, p: 30 })
  })
})
