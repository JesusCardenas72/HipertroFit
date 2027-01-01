import { describe, expect, it } from 'vitest'
import { foodDropIntent, lookUp, moveTo, pasteAt, recipeBehind, removeAt, saveToRecipe } from './food-move.js'
import { addFood, copyEntries, totals } from './food-log.js'
import { edited, mealRows } from './food-parts.js'
import { itemOf, recipeFood, saveRecipe } from './recipes.js'
import { mergeState, fingerprint } from './sync-merge.js'

const d = '2026-12-01'
const food = (n, k = 100) => ({ src: 'g:' + n, n, k, p: 10, c: 5, f: 1, por: {} })
const put = (s, n, m = 'lunch', t) => addFood(s, food(n), { d, m, q: 100, u: 'g' }, t)
const cooked = (s, n = 'Paella', more) => saveRecipe(s, { n, servings: 4, items: [itemOf(food('Arroz'), { q: 400, u: 'g' }), itemOf(food('Aceite', 900), { q: 40, u: 'g' })], ...more })
/** lunch: Pan, Paella (Arroz, Aceite), Atún; dinner: Yogur */
const setup = (more) => {
  const s = { foodLog: [], foodPrefs: {}, recipes: [] }
  const r = cooked(s, 'Paella', more), pan = put(s, 'Pan', 'lunch', 1000)
  const dish = addFood(s, recipeFood(r), { d, m: 'lunch', q: 1, u: 'serv' }, 2000)
  const tuna = put(s, 'Atún', 'lunch', 3000), yog = put(s, 'Yogur', 'dinner', 4000)
  return { s, r, pan, dish, tuna, yog }
}
const names = (s, m = 'lunch') => s.foodLog.filter(e => e.m === m).map(e => e.n)
const inDish = (s, id) => s.foodLog.find(e => e.id === id).items.map(i => i.n)
const grouped = s => { s.foodLog = s.foodLog.map(e => e.m === 'lunch' && !e.items ? { ...e, grp: { id: 'G', n: 'Usual', c: 2 } } : e) }

describe('among meals', () => {
  it('a food or a recipe takes its place in the same meal or another', () => {
    const { s, pan, dish, tuna, yog } = setup()
    expect(moveTo(s, pan.id, { d, m: 'lunch', after: tuna.id })).toEqual({ key: pan.id, changed: [] })
    expect(names(s)).toEqual(['Paella', 'Atún', 'Pan'])
    moveTo(s, dish.id, { d, m: 'dinner', after: null })
    expect(names(s, 'dinner')).toEqual(['Paella', 'Yogur'])
    moveTo(s, tuna.id, { d, m: 'snack' })
    expect([names(s), names(s, 'snack')]).toEqual([['Pan'], ['Atún']])
    expect(moveTo(s, yog.id, { d, m: 'dinner', after: yog.id })).toBe(null)
    expect(s.foodLog).toHaveLength(4)
  })
  it('the order holds when two devices put their diaries together', () => {
    const { s, tuna } = setup(), base = fingerprint(s), other = structuredClone(s)
    moveTo(s, tuna.id, { d, m: 'lunch', after: null })
    put(s, 'Queso', 'dinner', 9000); put(other, 'Kiwi', 'dinner', 8000)
    expect(names(mergeState(s, other, base))).toEqual(['Atún', 'Pan', 'Paella'])
  })
  it('one logged food by food moves whole, and its foods are still together', () => {
    const { s, dish, yog } = setup()
    grouped(s)
    moveTo(s, 'G', { d, m: 'dinner', after: yog.id })
    expect(names(s)).toEqual(['Paella'])
    expect(mealRows(s.foodLog.filter(e => e.m === 'dinner')).map(r => r.entries?.length || 1)).toEqual([1, 2])
    expect(moveTo(s, 'G', { rid: dish.id })).toBe(null)
  })
})

describe('in and out of a recipe', () => {
  it('a food goes in where it is let go, and another comes out', () => {
    const { s, pan, dish } = setup(), rice = dish.items[0], before = totals(s.foodLog).k
    const r = moveTo(s, pan.id, { rid: dish.id, after: dish.id + '/' + rice.id })
    expect(r.changed).toEqual([dish.id])
    expect(inDish(s, dish.id)).toEqual(['Arroz', 'Pan', 'Aceite'])
    expect(lookUp(s, r.key).n).toBe('Pan')
    const out = moveTo(s, dish.id + '/' + rice.id, { d, m: 'dinner' })
    expect(out.changed).toEqual([dish.id])
    expect(names(s, 'dinner')).toEqual(['Yogur', 'Arroz'])
    expect(lookUp(s, out.key)).toMatchObject({ kind: 'food', m: 'dinner' })
    expect(totals(s.foodLog).k).toBe(before)
  })
  it('from one recipe to another, both change; sorting one changes neither', () => {
    const { s, dish, r } = setup()
    const two = addFood(s, recipeFood(cooked(s, 'Otra')), { d, m: 'dinner', q: 1, u: 'serv' })
    expect(moveTo(s, dish.id + '/' + dish.items[1].id, { rid: two.id, after: null }).changed).toEqual([dish.id, two.id])
    expect([inDish(s, dish.id), inDish(s, two.id)]).toEqual([['Arroz'], ['Aceite', 'Arroz', 'Aceite']])
    const same = s.foodLog.find(e => e.id === two.id).items
    s.foodLog = s.foodLog.map(({ ed, ...e }) => e)
    expect(moveTo(s, two.id + '/' + same[1].id, { rid: two.id, after: null }).changed).toEqual([])
    expect(inDish(s, two.id)).toEqual(['Arroz', 'Aceite', 'Aceite'])
    expect(edited(s.foodLog.find(e => e.id === two.id))).toBe(false)
    expect(r.items).toHaveLength(2)
  })
  it('the last one takes the recipe with it, and there is nothing left to save', () => {
    const { s, dish } = setup()
    expect(removeAt(s, dish.id + '/' + dish.items[0].id)).toBe(dish.id)
    expect(moveTo(s, dish.id + '/' + dish.items[1].id, { d, m: 'dinner' }).changed).toEqual([])
    expect(names(s)).toEqual(['Pan', 'Atún'])
  })
  it('also with one logged food by food', () => {
    const { s, pan, tuna, yog } = setup()
    grouped(s)
    moveTo(s, yog.id, { rid: 'G', after: 'G/' + pan.id })
    expect(mealRows(s.foodLog)[0].entries.map(e => e.n)).toEqual(['Pan', 'Yogur', 'Atún'])
    expect(moveTo(s, 'G/' + tuna.id, { d, m: 'dinner' }).changed).toEqual(['G'])
    expect(s.foodLog.find(e => e.m === 'dinner')).not.toHaveProperty('grp')
  })
})

it('a paste is a new record, and a recipe copied twice is two', () => {
  const { s, dish } = setup(), what = lookUp(s, dish.id)
  const a = pasteAt(s, what, { d: '2026-12-05', m: 'lunch' }), b = pasteAt(s, what, { d: '2026-12-05', m: 'lunch' })
  expect(new Set([dish.id, a.key, b.key]).size).toBe(3)
  expect(s.foodLog.filter(e => e.d === '2026-12-05').map(e => e.k)).toEqual([dish.k, dish.k])
  expect(pasteAt(s, what, { rid: dish.id })).toBe(null)
})

describe('to the recipe', () => {
  it('takes the foods in the amounts of the whole, and what had not changed as it was', () => {
    const { s, r, pan, dish } = setup({ weight: 880 })
    moveTo(s, pan.id, { rid: dish.id })
    expect(recipeBehind(s, dish.id).items).toHaveLength(2)
    const rec = saveToRecipe(s, dish.id)
    expect(rec.items.slice(0, 2)).toEqual(r.items)
    expect(rec.items[2]).toMatchObject({ n: 'Pan', q: 400, g: 400, k: 400 })
    expect(rec).toMatchObject({ id: r.id, servings: 4, weight: 1680 })
    expect(edited(s.foodLog.find(e => e.id === dish.id))).toBe(false)
    // Another serving of it is now what was eaten.
    expect(addFood(s, recipeFood(rec), { d, m: 'dinner', q: 1, u: 'serv' }).k).toBe(s.foodLog.find(e => e.id === dish.id).k)
  })
  it('logged by weight, the amounts come from the foods they share', () => {
    const { s, r } = setup(), e = addFood(s, recipeFood(r), { d, m: 'dinner', q: 220, u: 'g' })
    removeAt(s, e.id + '/' + e.items[1].id)
    expect(saveToRecipe(s, e.id).items).toEqual([r.items[0]])
  })
  it('one whose recipe is gone has nowhere to be saved', () => {
    const { s, dish } = setup()
    s.recipes = []
    expect([recipeBehind(s, dish.id), saveToRecipe(s, dish.id)]).toEqual([null, null])
    const [c] = copyEntries(s, [s.foodLog[0]], { d })
    expect(recipeBehind(s, c.id)).toBe(null)
  })
})

describe('where it is let go', () => {
  const rows = [
    { kind: 'meal', id: 'meal:a', meal: 'a', top: 0, bottom: 40 },
    { kind: 'food', id: 'x', meal: 'a', top: 50, bottom: 90 },
    { kind: 'recipe', id: 'R', meal: 'a', open: true, top: 100, bottom: 140, end: 300 },
    { kind: 'part', id: 'R/1', rid: 'R', meal: 'a', top: 150, bottom: 190 },
    { kind: 'part', id: 'R/2', rid: 'R', meal: 'a', top: 200, bottom: 240 },
    { kind: 'recipe', id: 'Q', meal: 'a', open: false, top: 310, bottom: 350 },
    { kind: 'meal', id: 'meal:b', meal: 'b', top: 400, bottom: 440 },
  ]
  const at = (y, kind = 'food', l = rows) => foodDropIntent(l, y, kind)
  it('between two rows, in a recipe open or closed, or in a meal with nothing', () => {
    expect(at(45).to).toEqual({ m: 'a', after: null })
    expect(at(95).to).toEqual({ m: 'a', after: 'x' })
    expect(at(145).to).toEqual({ rid: 'R', after: null })
    expect(at(195).to).toEqual({ rid: 'R', after: 'R/1' })
    expect(at(280).to).toEqual({ rid: 'R', after: 'R/2' })
    expect(at(305).to).toEqual({ m: 'a', after: 'R' })
    expect(at(330)).toMatchObject({ join: 5, to: { rid: 'Q' } })
    expect(at(360).to).toEqual({ m: 'a', after: 'Q' })
    expect(at(420)).toMatchObject({ join: 6, to: { m: 'b' } })
    expect(at(-20).to).toEqual({ m: 'a', after: null })
  })
  it('a recipe never goes into another', () => {
    expect(at(330, 'recipe')).toMatchObject({ join: null, to: { m: 'a' } })
    expect(at(195, 'recipe').to).toEqual({ m: 'a', after: 'R' })
  })
  it('a folded meal takes it at its end', () => {
    expect(at(470, 'food', [{ kind: 'meal', id: 'meal:b', meal: 'b', open: false, top: 400, bottom: 440 }]).to).toEqual({ m: 'b' })
  })
})
