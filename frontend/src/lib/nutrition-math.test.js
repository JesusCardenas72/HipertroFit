import { describe, expect, it } from 'vitest'
import { latestKg, profileOf, targets, tdee } from './nutrition-math.js'

const S = (n, w = 80, more = {}) => ({ unit: 'kg', body: 'male', bodyweight: w ? [{ d: '2026-12-01', w }] : [],
  nutrition: { sex: 'male', birthYear: 1996, heightCm: 180, activity: 'active', ...n }, ...more })

describe('expenditure', () => {
  it('is the IOM 2005 equation', () => {
    // 864 − 9.72·30 + 1.27·(14.2·80 + 503·1.8) and 387 − 7.31·30 + 1.27·(10.9·60 + 660.7·1.65)
    expect(tdee({ sex: 'male', age: 30, kg: 80, cm: 180, activity: 'active' })).toBe(3165)
    expect(tdee({ sex: 'female', age: 30, kg: 60, cm: 165, activity: 'active' })).toBe(2383)
  })
})

describe('targets', () => {
  it('maintenance spends what it eats, and the macros add up to it', () => {
    const T = targets(S({ goal: 'keep' }), 2026)
    expect(T.k).toBe(3170)
    expect(T.p).toBe(144)
    expect(Math.abs(4 * T.p + 4 * T.c + 9 * T.f - T.k)).toBeLessThan(5)
    expect(T.notes).toEqual([])
  })
  it('gaining and losing follow the weekly pace', () => {
    // 0.25 % and 0.5 % of 80 kg a week, at 7700 kcal per kg
    expect(targets(S({ goal: 'gain' }), 2026).k).toBe(3390)
    expect(targets(S({ goal: 'lose' }), 2026).k).toBe(2730)
    // A pace out of range is brought back to it.
    expect(targets(S({ goal: 'lose', rate: 9 }), 2026).k).toBe(targets(S({ goal: 'lose', rate: 1 }), 2026).k)
  })
  it('calculates no deficit for a minor or someone underweight', () => {
    const minor = targets(S({ goal: 'lose', birthYear: 2010 }), 2026)
    expect(minor.goal).toBe('keep')
    expect(minor.notes).toContain('minor')
    const thin = targets(S({ goal: 'lose' }, 55), 2026)
    expect(thin.goal).toBe('keep')
    expect(thin.notes).toContain('lowBmi')
  })
  it('warns when the energy is very low or leaves no room for carbs', () => {
    expect(targets(S({ kcalOverride: 1100 }), 2026).notes).toEqual(['floor', 'noCarbs'])
    expect(targets(S({ kcalOverride: 1100 }), 2026).c).toBe(0)
  })
  it('kcal typed by hand are enough on their own', () => {
    const T = targets({ unit: 'kg', bodyweight: [], nutrition: { kcalOverride: 2500 } }, 2026)
    expect(T).toMatchObject({ k: 2500, p: null, tdee: null })
  })
  it('nothing to go on: no targets', () => {
    expect(targets({ bodyweight: [], nutrition: null })).toBe(null)
    expect(targets(S({ heightCm: 18 }), 2026)).toBe(null)
    expect(targets(S({}, 0), 2026)).toBe(null)
  })
})

it('weight is the last weigh-in, in kg', () => {
  expect(latestKg({ unit: 'lb', bodyweight: [{ d: '2026-12-02', w: 200 }, { d: '2026-12-01', w: 100 }] })).toBeCloseTo(90.7, 1)
  expect(latestKg({})).toBe(null)
  expect(profileOf(S({ sex: undefined }, 80, { body: 'female' }), 2026).sex).toBe('female')
})
