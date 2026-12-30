import { describe, expect, it } from 'vitest'
import { addPart, addToGroup, changeGroup, edited, mealRows, nextAmount, partsOf, removeGroup, removePart, replaceEntry, replacePart, takeOut, withAmount } from './food-parts.js'
import { addFood, copyDay, editEntry, foodOfEntry, partial, quickAdd, totals } from './food-log.js'
import { itemOf, itemsOf, logMeal, recipeFood, saveRecipe } from './recipes.js'

const rice = { src: 'g:1', n: 'Arroz', k: 360, p: 7, c: 78, f: 1, por: { cup: 200 } }
const oil = { src: 'g:2', n: 'Aceite', k: 900, p: 0, c: 0, f: 100, por: { tbsp: 10 } }
const tuna = { src: 'g:3', n: 'Atún', k: 110, p: 25, c: 0, f: 1, sa: 1, por: {} }
const at = { d: '2026-12-01', m: 'lunch', q: 1, u: 'serv' }
const S = () => ({ foodLog: [], foodPrefs: {}, recipes: [] })
// 400 g of rice and 40 of oil in four servings, 1200 g once cooked.
const cooked = s => saveRecipe(s, { n: 'Arroz', servings: 4, weight: 1200, items: [itemOf(rice, { q: 400, u: 'g' }), itemOf(oil, { q: 4, u: 'tbsp' })] })
const sums = e => { for (const v of ['p', 'c', 'f']) expect(e[v]).toBeCloseTo(e.items.reduce((a, i) => a + (i[v] || 0), 0), 1) }

describe('a recipe in the diary', () => {
  it('brings its ingredients in the amounts of the portion', () => {
    const s = S(), e = addFood(s, recipeFood(cooked(s)), at)
    expect(e).toMatchObject({ k: 450, g: 300 })
    expect(e.items).toMatchObject([{ n: 'Arroz', q: 100, g: 100, k: 360 }, { n: 'Aceite', q: 1, u: 'tbsp', g: 10, k: 90 }])
    sums(e)
    expect(edited(e)).toBe(false)
  })
  it('changing one changes the dish that day, and never the recipe', () => {
    const s = S(), r = cooked(s), before = JSON.stringify(s.recipes), e = addFood(s, recipeFood(r), at)
    replacePart(s, e.id, e.items[1].id, withAmount(e.items[1], 0.5))
    expect(s.foodLog[0]).toMatchObject({ id: e.id, k: 405, f: 6, q: 1, u: 'serv', ed: true })
    replacePart(s, e.id, e.items[0].id, itemOf(tuna, { q: 100, u: 'g' }))
    expect(s.foodLog[0]).toMatchObject({ k: 155, p: 25, c: 0, sa: 1 })
    addPart(s, e.id, itemOf(rice, { q: 50, u: 'g' }))
    expect(s.foodLog[0]).toMatchObject({ k: 335, c: 39 })
    sums(s.foodLog[0])
    removePart(s, e.id, e.items[0].id)
    expect(s.foodLog[0]).toMatchObject({ k: 225 })
    expect(s.foodLog[0].sa).toBeUndefined()
    expect(JSON.stringify(s.recipes)).toBe(before)
    for (const i of s.foodLog[0].items) removePart(s, e.id, i.id)
    expect(s.foodLog).toEqual([])
  })
  it('its weight follows what goes in, with the water of cooking', () => {
    const s = S(), e = addFood(s, recipeFood(cooked(s)), { ...at, q: 300, u: 'g' })
    replacePart(s, e.id, e.items[0].id, withAmount(e.items[0], 210))   // 220 g raw, was 110
    expect(s.foodLog[0]).toMatchObject({ g: 600, q: 600, u: 'g' })
  })
  it('another portion keeps the changes', () => {
    const s = S(), e = addFood(s, recipeFood(cooked(s)), at)
    replacePart(s, e.id, e.items[0].id, withAmount(e.items[0], 50))
    editEntry(s, e.id, { q: 2, u: 'serv', m: 'lunch' }, foodOfEntry(s.foodLog[0]))
    expect(s.foodLog[0]).toMatchObject({ q: 2, k: 540, ed: true })
    expect(s.foodLog[0].items.map(i => i.g)).toEqual([100, 20])
  })
  it('one logged before ingredients were kept takes them from its recipe, if it still matches', () => {
    const s = S(), r = cooked(s), e = addFood(s, recipeFood(r), at)
    const { items: _, ...old } = e
    s.foodLog = [old]
    const parts = partsOf(s, old)
    expect(parts.map(i => i.g)).toEqual([100, 10])
    expect(partsOf(s, old).map(i => i.id)).toEqual(parts.map(i => i.id))   // same ids each time: they are React keys
    replacePart(s, old.id, parts[1].id, withAmount(parts[1], 2))
    expect(s.foodLog[0].k).toBe(540)
    s.foodLog = [old]
    saveRecipe(s, { ...r, servings: 4, items: r.items.slice(0, 1) })
    expect(partsOf(s, old)).toBe(null)
    expect(partsOf({ ...s, recipes: [] }, old)).toBe(null)
  })
  it('a dish inside another is one ingredient, and only what is unknown counts as partial', () => {
    const s = S(), inner = itemOf(recipeFood(cooked(s)), { q: 1, u: 'serv' })
    const r = saveRecipe(s, { n: 'Bol', servings: 1, items: [inner, itemOf(tuna, { q: 100, u: 'g' })] })
    const e = addFood(s, recipeFood(r), at)
    expect(e.items).toHaveLength(2)
    expect(e.items[0]).not.toHaveProperty('items')
    expect(e.k).toBe(560)
    expect(partial([e])).toEqual(['sa'])
  })
})

describe('a saved meal in the diary', () => {
  const lunch = () => {
    const s = S()
    addFood(s, rice, { ...at, q: 100, u: 'g' }); addFood(s, oil, { ...at, u: 'tbsp' }); quickAdd(s, { ...at, n: 'Salsa', k: 50 })
    const r = saveRecipe(s, { n: 'Comida', kind: 'meal', items: itemsOf(s.foodLog) })
    s.foodLog = []
    logMeal(s, r, { d: '2026-12-02', m: 'lunch', gid: 'G' })
    return s
  }
  it('is one row, wherever its foods are in the diary', () => {
    const s = lunch()
    addFood(s, tuna, { ...at, d: '2026-12-02', q: 50, u: 'g' })
    addToGroup(s, 'G', itemOf(tuna, { q: 100, u: 'g' }))
    const rows = mealRows(s.foodLog)
    expect(rows.map(r => r.entries?.length ?? r.e.n)).toEqual([4, 'Atún'])
    expect(s.foodLog.at(-1)).toMatchObject({ d: '2026-12-02', m: 'lunch', k: 110 })
    expect(edited(null, rows[0].entries)).toBe(true)
  })
  it('each food is changed, replaced or moved on its own', () => {
    const s = lunch(), [a, b] = s.foodLog
    expect(edited(null, s.foodLog)).toBe(false)
    replaceEntry(s, a.id, withAmount(a, 150))
    expect(s.foodLog[0]).toMatchObject({ id: a.id, t: a.t, k: 540, grp: { id: 'G' }, ed: true })
    editEntry(s, b.id, { q: b.q, u: b.u, m: 'dinner' }, foodOfEntry(b))
    expect(s.foodLog[1]).not.toHaveProperty('grp')
    expect(s.foodLog[1].k).toBe(b.k)
  })
  it('is scaled, moved and deleted whole; a copy is another one', () => {
    const s = lunch()
    copyDay(s, '2026-12-02', '2026-12-03')
    const copy = s.foodLog[3].grp.id
    expect(new Set(s.foodLog.map(e => e.grp.id)).size).toBe(2)
    changeGroup(s, 'G', { x: 0.5, m: 'dinner' })
    expect(totals(s.foodLog.slice(0, 3)).k).toBe(250)
    expect(mealRows(s.foodLog.filter(e => e.m === 'dinner'))).toHaveLength(1)
    expect(edited(null, s.foodLog.slice(0, 3))).toBe(false)
    removeGroup(s, 'G')
    expect(s.foodLog.map(e => e.grp.id)).toEqual([copy, copy, copy])
  })
})

it('what is taken out goes back where it was', () => {
  const s = S(), e = addFood(s, recipeFood(cooked(s)), at)
  addFood(s, tuna, { ...at, q: 100, u: 'g' })
  const before = JSON.stringify(s.foodLog)
  const [undoPart] = [takeOut(s, e, e.items[0])]
  expect(s.foodLog[0].k).toBe(90)
  undoPart(s)
  expect(JSON.stringify(s.foodLog)).toBe(before)
  const undoFood = takeOut(s, null, s.foodLog[0])
  expect(s.foodLog).toHaveLength(1)
  undoFood(s)
  expect(JSON.stringify(s.foodLog)).toBe(before)
})

describe('amounts', () => {
  it('passing through a tiny amount loses nothing', () => {
    const garlic = itemOf({ src: 'g:9', n: 'Ajo', k: 149, p: 6.4, c: 31, f: 0.5, por: {} }, { q: 10, u: 'g' })
    withAmount(garlic, 1)
    expect(withAmount(garlic, 10)).toEqual(garlic)
    expect(withAmount(garlic, 1).k).toBeCloseTo(1.5, 1)
  })
  it('steps are rounded, finer for small amounts, and never reach zero', () => {
    expect([nextAmount(31.25, 'g', 1), nextAmount(31.25, 'g', -1), nextAmount(100, 'g', 1), nextAmount(100, 'g', -1)]).toEqual([35, 30, 110, 95])
    expect([nextAmount(3, 'g', 1), nextAmount(1, 'g', -1), nextAmount(10, 'g', -1)]).toEqual([4, 1, 9])
    expect([nextAmount(1, 'u', 1), nextAmount(0.5, 'u', -1), nextAmount(1.33, 'u', -1)]).toEqual([1.5, 0.5, 1])
  })
})
