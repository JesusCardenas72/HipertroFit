import { describe, expect, it } from 'vitest'
import { dishWeight, itemOf, itemsOf, logMeal, recipeFood, recipeFoods, removeRecipe, savedMeals, saveRecipe } from './recipes.js'
import { addFood, favFoods, foodOfEntry, partial, quickAdd, toggleFav, totals } from './food-log.js'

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
  it('with nothing that weighs it is not a food', () => {
    expect(recipeFood({ id: 'x', items: [] })).toBe(null)
    expect(dishWeight({ items: [{ k: 100 }] })).toBe(0)
    expect(recipeFoods({})).toEqual([])
  })
})

describe('saved meals', () => {
  it('keep their foods apart, also in another amount, and take quick adds', () => {
    const s = S()
    addFood(s, rice, { d: '2026-12-01', m: 'lunch', q: 100, u: 'g' })
    quickAdd(s, { d: '2026-12-01', m: 'lunch', n: 'Salsa', k: 50 })
    const r = saveRecipe(s, { n: 'Comida', kind: 'meal', items: itemsOf(s.foodLog) })
    expect(r.items[0]).not.toHaveProperty('d')
    expect(savedMeals(s)).toHaveLength(1)
    expect(recipeFoods(s)).toEqual([])
    expect(logMeal(s, r, { d: '2026-12-02', m: 'dinner', x: 1.5 }, 5)).toBe(2)
    const l = s.foodLog.slice(2)
    expect(l[0]).toMatchObject({ d: '2026-12-02', m: 'dinner', t: 5, q: 150, g: 150, k: 540, src: 'g:1' })
    expect(totals(l).k).toBe(615)
    expect(new Set(s.foodLog.map(e => e.id)).size).toBe(4)
  })
})

it('says which totals are only a minimum', () => {
  expect(partial([{ fb: 1, su: 1 }, { fb: 2 }])).toEqual(['su'])
  expect(partial([{ k: 1 }])).toEqual([])
})
