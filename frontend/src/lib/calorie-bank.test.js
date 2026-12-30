import { describe, expect, it } from 'vitest'
import { bankOf, canBank, heldTargets } from './calorie-bank.js'
import { dayTargets } from './food-day.js'
import { shiftDay } from './food-log.js'
import { acceptExpenditure, saveGoals } from './nutrition-goals.js'

// Thursday; its week runs from the 21st to the 27th.
const TODAY = '2026-12-24', MON = '2026-12-21'
const eat = o => Object.entries(o).map(([d, k], i) => ({ id: 'e' + i, d, m: 'lunch', src: 'q', k }))
// A month at the target behind, so the rule of a full day has something to compare with.
const before = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [shiftDay(MON, -1 - i), 2000]))
const S = (days = {}, n = {}, more = {}) => ({ unit: 'kg', body: 'male', bodyweight: [{ d: '2026-12-01', w: 80 }], workouts: [], routines: [], week: {}, dayPlan: {}, program: null,
  foodLog: eat({ ...before, ...Object.fromEntries(Object.entries(days).map(([i, k]) => [shiftDay(MON, +i), k])) }),
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'lose', kcalOverride: 2000, bank: true, ...n }, ...more })
const bank = (s, d = TODAY) => bankOf(s, d, TODAY)

describe('the account of the week', () => {
  it('adds what each day left and takes what it went over', () => {
    const b = bank(S({ 0: 1700, 1: 1800, 2: 2150, 3: 900 }))
    expect(b.days.map(x => x.diff)).toEqual([300, 200, -150, 0, 0, 0, 0])
    expect(b.days.map(x => x.state)).toEqual(['full', 'full', 'full', 'today', 'ahead', 'ahead', 'ahead'])
    expect(b).toMatchObject({ bal: 350, saved: 350, over: 0, eaten: 6550, total: 14000, open: 4, each: 90, undone: 0, gaps: 0, past: false })
    // Kept whole for Saturday.
    expect(b.days[5].to).toBe(2350)
    expect(b.days[0].to).toBeUndefined()
  })
  it('today takes once over its target, and never adds before it ends', () => {
    expect(bank(S({ 0: 1600, 3: 0 }))).toMatchObject({ bal: 400, over: 0, open: 4 })
    expect(bank(S({ 0: 1600, 3: 2300 }))).toMatchObject({ bal: 100, saved: 400, over: 300, open: 3 })
  })
  it('a day not logged, or by halves, is no saving', () => {
    const b = bank(S({ 0: 1700, 1: 600 }))
    expect(b.days.map(x => x.state).slice(0, 3)).toEqual(['full', 'gap', 'gap'])
    expect(b).toMatchObject({ bal: 300, gaps: 2, eaten: 1700, total: 10000 })
  })
  it('starts from zero on Monday, and a past week is read as it ended', () => {
    const s = S({ '-1': 1500, 0: 2000 })
    expect(bank(s).bal).toBe(0)
    expect(bank(s, shiftDay(MON, -1))).toMatchObject({ bal: 500, past: true, open: 0, each: 0 })
    expect(bank(s, shiftDay(MON, 7))).toBe(null)
  })
})

describe('making it up', () => {
  it('is shared out among the days left', () => {
    const b = bank(S({ 0: 2400, 1: 2000, 2: 2000 }))
    expect(b).toMatchObject({ bal: -400, each: 100, undone: 0 })
    expect(b.days.slice(3).map(x => x.to)).toEqual([1900, 1900, 1900, 1900])
  })
  it('at most 15 % of a day, and the rest is let go', () => {
    const b = bank(S({ 0: 4000, 1: 2000, 2: 2000 }))
    expect(b).toMatchObject({ bal: -2000, each: 300, undone: 800 })
    expect(Math.min(...b.days.slice(3).map(x => x.to))).toBe(1700)
  })
  it('never under the energy floor', () => {
    const b = bank(S({ 0: 2200, 1: 1550, 2: 1550 }, { kcalOverride: 1550 }))
    expect(b.days.slice(3).map(x => x.to)).toEqual([1500, 1500, 1500, 1500])
    expect(b).toMatchObject({ each: 50, undone: 450 })
    const low = bank(S({ 0: 1900 }, { kcalOverride: 1400 }))
    expect(low).toMatchObject({ bal: -500, each: 0, undone: 500 })
    expect(low.days.some(x => x.to)).toBe(false)
  })
  it('today gives up only what it has not eaten yet', () => {
    const b = bank(S({ 0: 2400, 1: 2000, 2: 2000, 3: 1950 }))
    expect(b.days[3].to).toBe(1950)
    expect(b.undone).toBe(0)
    expect(b.days[4].to).toBe(1880)
  })
})

describe('when there is no account', () => {
  it('off, without targets, under 18 or with a low weight', () => {
    expect(bank(S({}, { bank: undefined }))).toBe(null)
    expect(bank(S({}, { kcalOverride: undefined, heightCm: undefined }))).toBe(null)
    expect(canBank(S({}, { birthYear: 2010 }), TODAY)).toBe(false)
    expect(canBank(S({}, { goal: 'keep' }, { bodyweight: [{ d: '2026-12-01', w: 55 }] }), TODAY)).toBe(false)
    expect(canBank(S(), TODAY)).toBe(true)
  })
})

describe('changing the targets midweek', () => {
  it('the days gone by keep the ones they had', () => {
    const s = S({ 0: 1900, 1: 2000, 2: 2000 })
    saveGoals(s, { kcalOverride: 2600 }, TODAY)
    expect(bank(s).bal).toBe(100)
    expect(bank(s).days.map(x => x.t)).toEqual([2000, 2000, 2000, 2600, 2600, 2600, 2600])
    // A second change does not move them either, and one of something else holds nothing.
    saveGoals(s, { kcalOverride: 1800 }, TODAY)
    expect(bank(s).days.slice(0, 4).map(x => x.t)).toEqual([2000, 2000, 2000, 1800])
    const other = S(); saveGoals(other, { waterMl: 1500 }, TODAY)
    expect(other.nutrition.bankHeld).toBeUndefined()
  })
  it('nor does accepting another expenditure', () => {
    const s = S({}, { kcalOverride: undefined }), was = dayTargets(s, MON, TODAY).k
    acceptExpenditure(s, { to: 3400 }, TODAY)
    expect(s.nutrition.learned.k).toBe(3400)
    expect([bank(s).days[0].t, bank(s).days[3].t > was]).toEqual([was, true])
  })
  it('only this week and the last are kept, and none once it is off', () => {
    const s = S({}, { bankHeld: { '2026-11-01': 1 } })
    expect(Object.keys(heldTargets(s, TODAY))).toEqual(Array.from({ length: 10 }, (_, i) => shiftDay(MON, i - 7)))
    saveGoals(s, { bank: null }, TODAY)
    expect([s.nutrition.bank, s.nutrition.bankHeld]).toEqual([undefined, undefined])
  })
})
