import { describe, expect, it } from 'vitest'
import {
  addFood, copyDay, dayByMeal, dayEntries, editEntry, favFoods, foodOfEntry, lastDayWith, mealNow, ownFoods, quickAdd,
  recentFoods, removeEntry, removeOwnFood, saveOwnFood, shareOfDay, shiftDay, startAmount, toggleFav, totals
} from './food-log.js'
import { per100, plausible, valuesFor } from './food-values.js'

const egg = { src: 'g:1', n: 'Huevo', k: 143, p: 12.6, c: 0.7, f: 9.5, fb: 0, por: { u: 50 } }
const oil = { src: 'g:2', n: 'Aceite', k: 884, p: 0, c: 0, f: 100, por: { tbsp: 10 } }
const S = () => ({ foodLog: [], foodPrefs: {}, myFoods: [] })
const at = (d, m = 'lunch', q = 100, u = 'g') => ({ d, m, q, u })

describe('logging', () => {
  it('keeps a copy of what the amount contained', () => {
    const s = S()
    const e = addFood(s, egg, at('2026-12-01', 'breakfast', 2, 'u'), 1)
    expect(e).toMatchObject({ d: '2026-12-01', m: 'breakfast', src: 'g:1', q: 2, u: 'u', g: 100, k: 143, p: 12.6, f: 9.5 })
    egg.k = 999
    expect(s.foodLog[0].k).toBe(143)
    egg.k = 143
  })
  it('offers next time the amount used last', () => {
    const s = S()
    expect(startAmount(s, egg)).toEqual({ q: 1, u: 'u' })
    expect(startAmount(s, { src: 'x', por: { ul: 46 } })).toEqual({ q: 1, u: 'ul' })
    expect(startAmount(s, { src: 'x', por: {} })).toEqual({ q: 100, u: 'g' })
    addFood(s, egg, at('2026-12-01', 'lunch', 3, 'u'))
    expect(startAmount(s, egg)).toEqual({ q: 3, u: 'u' })
    // The unit is gone from the food: not an amount of zero grams.
    expect(startAmount(s, { ...egg, por: {} })).toEqual({ q: 100, u: 'g' })
  })
  it('rescales on edit and can move to another meal, touching nothing else', () => {
    const s = S()
    const a = addFood(s, egg, at('2026-12-01', 'lunch', 1, 'u'))
    const b = addFood(s, oil, at('2026-12-01'))
    editEntry(s, a.id, { q: 150, u: 'g', m: 'dinner' }, foodOfEntry(a))
    expect(s.foodLog[0]).toMatchObject({ id: a.id, m: 'dinner', g: 150, u: 'g' })
    expect(s.foodLog[0].k).toBeCloseTo(215, -1)
    expect(s.foodLog[1]).toEqual(b)
    removeEntry(s, a.id)
    expect(s.foodLog).toEqual([b])
  })
  it('a quick add needs no food and is never offered as one', () => {
    const s = S()
    quickAdd(s, { d: '2026-12-01', m: 'lunch', n: 'Restaurante', k: 900.4, p: 30 })
    expect(s.foodLog[0]).toMatchObject({ src: 'q', k: 900, p: 30 })
    expect(totals(s.foodLog)).toEqual({ k: 900, p: 30, c: 0, f: 0 })
    expect(recentFoods(s)).toEqual([])
  })
})

describe('the day', () => {
  it('adds up, reporting an extra only when known', () => {
    const s = S()
    addFood(s, oil, at('2026-12-01', 'lunch', 1, 'tbsp'))
    expect(totals(s.foodLog)).toEqual({ k: 88, p: 0, c: 0, f: 10 })
    addFood(s, egg, at('2026-12-01'))
    expect(totals(s.foodLog)).toEqual({ k: 231, p: 12.6, c: 0.7, f: 19.5, fb: 0 })
  })
  it('still shows what was logged in a meal since removed', () => {
    const s = { ...S(), nutrition: { meals: [{ id: 'lunch' }] } }
    addFood(s, egg, at('2026-12-01', 'snack'))
    const l = dayByMeal(s, '2026-12-01')
    expect(l.map(x => [x.meal.id, x.entries.length])).toEqual([['lunch', 0], ['snack', 1]])
  })
  it('copies a meal or a day as new records', () => {
    const s = S()
    addFood(s, egg, at('2026-12-01', 'breakfast')); addFood(s, oil, at('2026-12-01', 'lunch'))
    expect(copyDay(s, '2026-12-01', '2026-12-02', 'lunch')).toBe(1)
    expect(copyDay(s, '2026-12-01', '2026-12-03')).toBe(2)
    expect(dayEntries(s, '2026-12-02').map(e => e.n)).toEqual(['Aceite'])
    expect(new Set(s.foodLog.map(e => e.id)).size).toBe(5)
  })
  it('finds the last day logged, before this one and not too far back', () => {
    const s = S()
    addFood(s, egg, at('2026-11-30', 'lunch')); addFood(s, egg, at('2026-12-02', 'dinner'))
    expect(lastDayWith(s, '2026-12-02', 'lunch')).toBe('2026-11-30')
    expect(lastDayWith(s, '2026-12-05')).toBe('2026-12-02')
    expect(lastDayWith(s, '2027-03-05')).toBe(null)
  })
  it('crosses months and the clock change', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2026-10-25', -1)).toBe('2026-10-24')
    expect(shiftDay('2026-03-29', 1)).toBe('2026-03-30')
  })
  it('guesses the meal from the clock', () => {
    const at = h => mealNow({}, new Date(2026, 11, 1, h))
    expect([2, 8, 14, 18, 21].map(at)).toEqual(['dinner', 'breakfast', 'lunch', 'snack', 'dinner'])
    const own = { nutrition: { meals: [{ id: 'a', n: '1' }, { id: 'b', n: '2' }] } }
    expect([0, 8, 23].map(h => mealNow(own, new Date(2026, 11, 1, h)))).toEqual(['a', 'a', 'b'])
  })
})

describe('foods to use again', () => {
  it('recents: newest first, once each, back per 100 g', () => {
    const s = S()
    addFood(s, egg, at('2026-12-01', 'lunch', 2, 'u'), 1); addFood(s, oil, at('2026-12-01', 'lunch', 5), 2); addFood(s, egg, at('2026-12-02', 'lunch', 1, 'u'), 3)
    const r = recentFoods(s)
    expect(r.map(f => f.src)).toEqual(['g:1', 'g:2'])
    expect(r[0].por).toEqual({ u: 50 })
    expect(r[0].k).toBeCloseTo(143, -1)
    expect(r[1].f).toBeCloseTo(100, 0)
  })
  it('favourites live on without the catalogue', () => {
    const s = S()
    addFood(s, egg, at('2026-12-01', 'lunch', 3, 'u'))
    toggleFav(s, egg)
    expect(favFoods(s)).toEqual([egg])
    toggleFav(s, egg)
    expect(favFoods(s)).toEqual([])
    expect(startAmount(s, egg)).toEqual({ q: 3, u: 'u' })
  })
  it('own foods: saved, edited in place, deleted without touching the diary', () => {
    const s = S()
    const f = saveOwnFood(s, { n: ' Bizcocho ', k: 300, p: 6, por: { serv: 60 } })
    expect(f).toMatchObject({ n: 'Bizcocho', k: 300, p: 6, c: 0, f: 0 })
    addFood(s, f, at('2026-12-01', 'snack', 1, 'serv'))
    toggleFav(s, f)
    saveOwnFood(s, { ...s.myFoods[0], k: 350 })
    expect(ownFoods(s)).toHaveLength(1)
    expect(favFoods(s)[0].k).toBe(350)
    expect(s.foodLog[0].k).toBe(180)
    removeOwnFood(s, s.myFoods[0].id)
    expect([s.myFoods, s.foodPrefs, s.foodLog.length]).toEqual([[], {}, 1])
  })
})

describe('shareOfDay', () => {
  it('compares each macro with the day, and says nothing without a figure', () => {
    expect(shareOfDay({ k: 500, p: 45, c: 60, f: 30 }, { p: 160, c: 240, f: 0 })).toEqual({ p: 28, c: 25, f: null })
    expect(shareOfDay({ p: 200 }, { p: 160, c: 240, f: 70 })).toEqual({ p: 125, c: 0, f: 0 })
    expect(shareOfDay({ p: 10, c: 10, f: 10 }, null)).toEqual({ p: null, c: null, f: null })
  })
})

describe('values', () => {
  it('there and back', () => {
    expect(per100(valuesFor(egg, 100) && { ...valuesFor(egg, 200), g: 200 })).toEqual({ k: 143, p: 12.6, c: 0.7, f: 9.5, fb: 0 })
    expect(per100({ k: 5 })).toEqual({})
  })
  it('refuses what cannot be true', () => {
    expect(plausible({ k: 365, p: 7, c: 79, f: 0.7 })).toBe(true)
    expect(plausible({ k: 1527, p: 7, c: 79, f: 0.7 })).toBe(false)   // kilojoules
    expect(plausible({ k: 400, p: 60, c: 60, f: 0 })).toBe(false)     // 120 g in 100 g
    expect(plausible({ k: 100, p: 1, c: 1 })).toBe(false)
    expect(plausible({ k: -1, p: 1, c: 1, f: 1 })).toBe(false)
  })
})
