import { describe, expect, it } from 'vitest'
import { buildFoodBundle, foodFileName, foodNews, mergeFood, parseFood, diaryBundle, foodBundle, mealBundle } from './food-share.js'
import { itemOf, recipeFood, saveRecipe } from './recipes.js'
import { ownFood, quickItem, saveOwnFood } from './food-log.js'
import { readShared } from './shared-file.js'
import { buildPlanBundle } from './plan-share.js'

const rice = { src: 'g:1', n: 'Arroz', k: 360, p: 7, c: 78, f: 1, por: { cup: 200 } }
const empty = () => ({ foodLog: [], foodPrefs: {}, recipes: [], myFoods: [] })
function sender() {
  const s = empty()
  const sauce = saveOwnFood(s, { n: 'Salsa', b: 'Casa', ean: '8412345678905', k: 120, p: 1, c: 9, f: 8, sa: 1.2, por: { serv: 30 } })
  const other = saveOwnFood(s, { n: 'Pan', k: 250, p: 8, c: 50, f: 2 })
  const r = saveRecipe(s, { n: 'Arroz con salsa', servings: 2, weight: 700, items: [
    itemOf(rice, { q: 1, u: 'cup' }), itemOf(ownFood(sauce), { q: 2, u: 'serv' }), quickItem({ n: 'Aceite', k: 90, f: 10 })] })
  return { s, sauce, other, r }
}
const sent = b => parseFood(JSON.parse(JSON.stringify(b)))

describe('sharing recipes and foods', () => {
  it('a recipe arrives worth the same, with the own foods it is made of and nothing else', () => {
    const { s, r, sauce } = sender(), to = empty()
    const b = buildFoodBundle(s, { recipes: [r.id] })
    expect(b.foods.map(f => f.n)).toEqual(['Salsa'])
    expect(mergeFood(to, sent(b))).toEqual({ recipes: 1, foods: 1 })
    const { src: _, of: a, ...was } = recipeFood(r), { src: __, of: c, ...now } = recipeFood(to.recipes[0])
    expect(now).toEqual(was)
    expect(c.g).toBe(a.g)
    expect(to.myFoods[0]).toMatchObject({ n: 'Salsa', b: 'Casa', ean: '8412345678905', k: 120, sa: 1.2, por: { serv: 30 } })
    // The ingredient points to the food as it is here, and every id is new.
    expect(to.myFoods[0].id).not.toBe(sauce.id)
    expect(to.recipes[0].items[1].src).toBe('m:' + to.myFoods[0].id)
    expect(to.recipes[0].id).not.toBe(r.id)
    expect(to.foodLog).toEqual([])
  })
  it('the same file twice adds nothing; one of the same name but different is added beside it', () => {
    const { s, r, other } = sender(), to = empty()
    const b = sent(buildFoodBundle(s, { recipes: [r.id], foods: [other.id] }))
    mergeFood(to, b)
    expect(foodNews(to, b).recipes[0].have).toBe(true)
    expect(mergeFood(to, b)).toEqual({ recipes: 0, foods: 0 })
    const mine = to.myFoods.find(f => f.n === 'Pan')
    expect(mergeFood(to, { recipes: [], foods: [{ ...other, k: 300 }] })).toEqual({ recipes: 0, foods: 1 })
    expect(to.myFoods.find(f => f.id === mine.id).k).toBe(250)
    expect(to.myFoods).toHaveLength(3)
  })
  it('sent back to its owner it is recognised', () => {
    const { s, r } = sender()
    expect(mergeFood(s, sent(buildFoodBundle(s, { recipes: [r.id] })))).toEqual({ recipes: 0, foods: 0 })
  })
  it('leaves out what cannot be read, and says how much', () => {
    const b = parseFood({ hipertrofit_food: 1, recipes: [
      { n: 'Bad', items: [{ src: 'g:1', n: 'x', k: 'many', g: 10 }] }, { n: 'None', items: [] }, null,
      { n: 'Good', servings: -3, items: [{ src: 'g:1', n: 'x', k: 10, g: 10, q: 1, u: '<b>', items: [{}], grp: { id: 1 } }] },
    ], foods: [{ n: 'Neg', k: -5 }, { n: 'Ok', k: 50, p: Infinity, por: { serv: 20, 'a b': 3, cup: -1 } }] })
    expect(b.dropped).toBe(4)
    expect(b.recipes).toEqual([{ n: 'Good', servings: 1, items: [{ src: 'g:1', n: 'x', k: 10, p: 0, c: 0, f: 0, g: 10, q: 10, u: 'g' }] }])
    expect(b.foods).toEqual([{ id: '', n: 'Ok', k: 50, por: { serv: 20 } }])
    expect(() => parseFood({ hipertrofit_food: 1, recipes: [{}] })).toThrow()
  })
  it('names the file after the only thing in it', () => {
    const { s, r, other } = sender()
    expect(foodFileName(buildFoodBundle(s, { recipes: [r.id] }))).toBe('hipertrofit-food-arroz-con-salsa.json')
    expect(foodFileName(buildFoodBundle(s, { foods: [other.id] }))).toBe('hipertrofit-food-pan.json')
    expect(foodFileName(buildFoodBundle(s, { foods: s.myFoods.map(f => f.id) }))).toMatch(/food-\d{4}-\d\d-\d\d\.json$/)
  })
})

describe('a file that was opened', () => {
  it('is told apart by what it holds', () => {
    const { s, r } = sender()
    expect(readShared('\uFEFF' + JSON.stringify(buildFoodBundle(s, { recipes: [r.id] }))).kind).toBe('food')
    expect(readShared(JSON.stringify(buildPlanBundle({ routines: [{ id: 'a', name: 'A', ex: [] }], week: {} }))).kind).toBe('plan')
  })
  it('a backup or anything else is refused', () => {
    expect(() => readShared('{"workouts":[],"routines":[]}')).toThrow(/backup/)
    for (const x of ['', 'hello', 'null', '[]', '{"a":1}', '3']) expect(() => readShared(x)).toThrow(/HipertroFit file/)
  })
})

describe('from the diary and the search', () => {
  const oats = { id: 'f1', n: 'Oats', k: 380, p: 12, c: 60, f: 7, por: {} }
  const item = { id: 'i1', src: 'm:f1', n: 'Oats', q: 50, u: 'g', g: 50, k: 190, p: 6, c: 30, f: 3.5 }
  const egg = { id: 'e1', d: '2027-01-01', m: 'b', src: 'g:egg', n: 'Egg', q: 2, u: 'unit', g: 120, k: 180, p: 15, c: 1.2, f: 12 }
  const dish = { id: 'e2', d: '2027-01-01', m: 'b', src: 'r:r1', n: 'Porridge', q: 1, u: 'serv', g: 50, k: 190, p: 6, c: 30, f: 3.5, items: [item] }
  const quick = { id: 'e3', d: '2027-01-01', m: 'b', src: 'q', n: '', k: 90, p: 1, c: 2, f: 3 }
  const S = { myFoods: [oats], recipes: [{ id: 'r1', n: 'Porridge', servings: 2, items: [{ ...item, q: 100, g: 100, k: 380, p: 12, c: 60, f: 7 }] }], foodLog: [egg, dish, quick] }

  it('makes a food of the catalogue one of their own, per 100 g and with its portion', () => {
    const b = parseFood(diaryBundle(S, 'e1'))
    expect(b.recipes).toEqual([])
    expect(b.foods).toMatchObject([{ n: 'Egg', k: 150, p: 12.5, c: 1, f: 10, por: { unit: 60 } }])
  })
  it('sends the user’s recipe, or that day’s when it was changed there', () => {
    expect(parseFood(diaryBundle(S, 'e2')).recipes[0]).toMatchObject({ servings: 2, items: [{ g: 100 }] })
    const day = { ...S, foodLog: [{ ...dish, ed: true }] }
    expect(parseFood(diaryBundle(day, 'e2'))).toMatchObject({ recipes: [{ n: 'Porridge', servings: 1, items: [{ g: 50 }] }], foods: [{ n: 'Oats' }] })
  })
  it('sends a food inside a recipe, the user’s own by its record', () => {
    expect(parseFood(diaryBundle(S, 'e2/i1')).foods).toMatchObject([{ id: 'f1', n: 'Oats', k: 380 }])
  })
  it('sends a whole meal as one recipe, recipes opened, and a quick add in one', () => {
    expect(parseFood(mealBundle(S, 'Breakfast', S.foodLog)).recipes[0]).toMatchObject({ n: 'Breakfast', items: [{ n: 'Egg' }, { n: 'Oats' }, { k: 90 }] })
    expect(parseFood(diaryBundle(S, 'e3')).recipes[0]).toMatchObject({ n: 'Quick add', items: [{ k: 90 }] })
    expect(diaryBundle(S, 'gone')).toBeNull()
  })
  it('sends what the search lists', () => {
    expect(foodBundle(S, { ...oats, src: 'm:f1' }).foods).toHaveLength(1)
    expect(foodBundle(S, { src: 'r:r1', n: 'Porridge', k: 380 }).recipes).toHaveLength(1)
    expect(foodBundle(S, { src: 'q:Coffee', n: 'Coffee', k: 20, p: 1, c: 1, f: 1 }).recipes[0].n).toBe('Coffee')
    expect(foodBundle(S, { src: 'o:8412345678901', n: 'Milk', b: 'X', k: 45, p: 3, c: 5, f: 1.5, por: { serv: 200 } }).foods[0]).toMatchObject({ n: 'Milk', b: 'X', por: { serv: 200 } })
  })
})
