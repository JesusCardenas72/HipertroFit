import { describe, expect, it } from 'vitest'
import { dishWeight, itemOf, itemsOf, recipeFood, recipeFoods, removeRecipe, saveRecipe } from './recipes.js'
import { addFood, favFoods, foodOfEntry, partial, quickAdd, toggleFav } from './food-log.js'

const rice = { src: 'g:1', n: 'Arroz', k: 360, p: 7, c: 78, f: 1, por: { cup: 200 } }
const oil = { src: 'g:2', n: 'Aceite', k: 900, p: 0, c: 0, f: 100, por: { tbsp: 10 } }
const S = () => ({ foodLog: [], foodPrefs: {}, recipes: [] })
const dish = more => ({ n: ' Arroz ', servings: 4, items: [itemOf(rice, { q: 2, u: 'cup' }), itemOf(oil, { q: 4, u: 'tbsp' })], ...more })

describe('recipes', () => {
  it('a serving is its share of what went in, water or no water', () => {
    const s = S()
    const dry = recipeFood(saveRecipe(s, dish())), wet = recipeFood(saveRecipe(s, dish({ weight: 1200 })))
    expect([dry.por.serv, wet.por.serv]).toEqual([110, 300])
    const at = { d: '2026-12-01', m: 'lunch', q: 1, u: 'serv' }
    // 400 g of rice and 40 of oil: 1800 kcal in four.
    expect(addFood(s, dry, at)).toMatchObject({ k: 450, g: 110, n: 'Arroz' })
    expect(addFood(s, wet, at)).toMatchObject({ k: 450, g: 300 })
    expect(addFood(s, wet, { ...at, u: 'g', q: 600 }).k).toBe(900)
  })
  it('editing one leaves the diary and changes its favourite', () => {
    const s = S(), r = saveRecipe(s, dish())
    toggleFav(s, recipeFood(r))
    addFood(s, recipeFood(r), { d: '2026-12-01', m: 'lunch', q: 1, u: 'serv' })
    saveRecipe(s, { ...r, servings: 2 })
    expect(s.recipes).toHaveLength(1)
    expect(s.foodLog[0].k).toBe(450)
    expect(favFoods(s)[0].por.serv).toBe(220)
    expect(foodOfEntry(s.foodLog[0]).por.serv).toBe(110)
    expect(favFoods(s)[0]).not.toHaveProperty('of')
    removeRecipe(s, r.id)
    expect([s.recipes, favFoods(s), s.foodLog.length]).toEqual([[], [], 1])
  })
  it('with nothing in it, it is not a food', () => {
    expect(recipeFood({ id: 'x', items: [] })).toBe(null)
    expect(dishWeight({ items: [{ k: 100 }] })).toBe(0)
    expect(recipeFoods({})).toEqual([])
  })
})

describe('a saved meal of before they were all recipes', () => {
  it('is a recipe of one serving, quick adds included, and is kept as one once saved', () => {
    const s = S()
    addFood(s, rice, { d: '2026-12-01', m: 'lunch', q: 100, u: 'g' })
    quickAdd(s, { d: '2026-12-01', m: 'lunch', n: 'Salsa', k: 50 })
    const old = { id: 'R', n: 'Comida', kind: 'meal', items: itemsOf(s.foodLog) }
    expect(old.items[0]).not.toHaveProperty('d')
    s.recipes = [old]
    const [f] = recipeFoods(s)
    expect(addFood(s, f, { d: '2026-12-02', m: 'dinner', q: 1.5, u: 'serv' })).toMatchObject({ k: 615, g: 150, items: [{ n: 'Arroz', q: 150 }, { n: 'Salsa', k: 75 }] })
    expect(saveRecipe(s, old)).toEqual({ id: 'R', n: 'Comida', servings: 1, items: old.items })
  })
  it('with only quick adds it can still be logged', () => {
    const f = recipeFood({ id: 'R', n: 'Menú', kind: 'meal', items: [{ id: '1', src: 'q', n: 'Menú', k: 800 }] })
    expect(addFood(S(), f, { d: '2026-12-02', m: 'lunch', q: 1, u: 'serv' })).toMatchObject({ k: 800, items: [{ k: 800 }] })
  })
})

it('says which totals are only a minimum', () => {
  expect(partial([{ fb: 1, su: 1 }, { fb: 2 }])).toEqual(['su'])
  expect(partial([{ k: 1 }])).toEqual([])
})
