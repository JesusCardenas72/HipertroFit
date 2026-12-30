// S.recipes, two things that are a named list of foods:
//   { id, n, servings, weight?, items }   a recipe: one dish, logged by the serving or by weight
//   { id, n, kind: 'meal', items }        a saved meal: its foods are logged one by one
// An item is a diary entry without its day, meal and time (lib/food-log.js): a copy of the values,
// so neither the recipe nor what was logged from it changes behind the user's back.
import { uid } from './format.js'
import { VALUES } from './food-values.js'
import { makeEntry, scaleItem, totals } from './food-log.js'

const bare = ({ d, m, t, grp, ed, ...item }) => ({ ...item, id: uid() })
export const itemOf = (food, { q, u }) => bare(makeEntry(food, { q, u }))
export const itemsOf = entries => entries.map(bare)

const grams = r => r.items.reduce((s, x) => s + (x.g || 0), 0)
/** What the finished dish weighs: as weighed by the user, else what went into it. */
export const dishWeight = r => (r.weight > 0 ? r.weight : grams(r))

/** A recipe as a food per 100 g, its serving included; `of` is what the whole dish is made of, so
 *  the diary can show and change it (lib/food-parts.js). null when nothing in it has a weight. */
export function recipeFood(r) {
  const w = dishWeight(r)
  if (!(w > 0)) return null
  const sum = totals(r.items)
  const f = { src: 'r:' + r.id, n: r.n, por: { serv: Math.round(w / (r.servings > 0 ? r.servings : 1) * 10) / 10 }, of: { g: w, items: r.items } }
  for (const v of VALUES) if (typeof sum[v] === 'number') f[v] = Math.round(sum[v] * 1e4 / w) / 100
  return f
}
export const recipeFoods = S => (S.recipes || []).filter(r => r.kind !== 'meal').map(recipeFood).filter(Boolean)
export const savedMeals = S => (S.recipes || []).filter(r => r.kind === 'meal')

/** Adds it, or replaces the one with its id. */
export function saveRecipe(s, r) {
  const rec = { id: r.id || uid(), n: String(r.n || '').trim(), items: r.items }
  if (r.kind === 'meal') rec.kind = 'meal'
  else {
    rec.servings = r.servings > 0 ? r.servings : 1
    if (r.weight > 0) rec.weight = r.weight
  }
  const l = s.recipes || []
  s.recipes = l.some(x => x.id === rec.id) ? l.map(x => x.id === rec.id ? rec : x) : [...l, rec]
  // A favourite holds its own copy: keep it in step, as with the user's own foods.
  const src = 'r:' + rec.id, p = s.foodPrefs?.[src], food = p?.fav && rec.kind !== 'meal' && recipeFood(rec)
  if (food) { const { src: _, of, ...fav } = food; s.foodPrefs = { ...s.foodPrefs, [src]: { ...p, fav } } }
  return rec
}
export function removeRecipe(s, id) {
  s.recipes = (s.recipes || []).filter(r => r.id !== id)
  if (s.foodPrefs?.['r:' + id]) {
    const { ['r:' + id]: _, ...rest } = s.foodPrefs
    s.foodPrefs = rest
  }
}

/** Logs a saved meal, `x` times the amounts it was saved with: one record per food, held together
 *  by `grp` (its id, `gid`; the meal's name; how many foods it had). Returns how many foods. */
export function logMeal(s, r, { d, m, x = 1, gid = uid() }, now = Date.now()) {
  const grp = { id: gid, n: r.n, c: r.items.length }
  const made = r.items.map((item, i) => ({ ...scaleItem(item, x), id: uid(), d, m, t: now + i, grp }))
  s.foodLog = [...(s.foodLog || []), ...made]
  return made.length
}
