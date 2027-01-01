// S.recipes: { id, n, servings, weight?, items }, a named list of foods, logged by the serving or by
// weight. One with `kind: 'meal'` is a saved meal of before they were all recipes: it is read as a
// recipe of one serving, and loses the mark when it is saved again.
// An item is a diary entry without its day, meal and time (lib/food-log.js): a copy of the values,
// so neither the recipe nor what was logged from it changes behind the user's back.
import { uid } from './format.js'
import { VALUES } from './food-values.js'
import { makeEntry, totals } from './food-log.js'

const bare = ({ d, m, t, grp, ed, ...item }) => ({ ...item, id: uid() })
export const itemOf = (food, { q, u }) => bare(makeEntry(food, { q, u }))
export const itemsOf = entries => entries.map(bare)

const grams = r => r.items.reduce((s, x) => s + (x.g || 0), 0)
/** What the finished dish weighs: as weighed by the user, else what went into it. */
export const dishWeight = r => (r.weight > 0 ? r.weight : grams(r))

/** A recipe as a food per 100 g, its serving included; `of` is what the whole dish is made of, so
 *  the diary can show and change it (lib/food-parts.js). With nothing in it that has a weight (only
 *  quick adds) a serving counts as 100 g. null without foods. */
export function recipeFood(r) {
  const w = dishWeight(r) || (r.items.length ? 100 * (r.servings > 0 ? r.servings : 1) : 0)
  if (!(w > 0)) return null
  const sum = totals(r.items)
  const f = { src: 'r:' + r.id, n: r.n, por: { serv: Math.round(w / (r.servings > 0 ? r.servings : 1) * 10) / 10 }, of: { g: w, items: r.items } }
  for (const v of VALUES) if (typeof sum[v] === 'number') f[v] = Math.round(sum[v] * 1e4 / w) / 100
  return f
}
export const recipeFoods = S => (S.recipes || []).map(recipeFood).filter(Boolean)

/** Adds it, or replaces the one with its id. */
export function saveRecipe(s, r) {
  const rec = { id: r.id || uid(), n: String(r.n || '').trim(), items: r.items, servings: r.servings > 0 ? r.servings : 1 }
  if (r.weight > 0) rec.weight = r.weight
  const l = s.recipes || []
  s.recipes = l.some(x => x.id === rec.id) ? l.map(x => x.id === rec.id ? rec : x) : [...l, rec]
  // A favourite holds its own copy: keep it in step, as with the user's own foods.
  const src = 'r:' + rec.id, p = s.foodPrefs?.[src], food = p?.fav && recipeFood(rec)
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
