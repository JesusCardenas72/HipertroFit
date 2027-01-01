// What a recipe is made of once it is in the diary, and changing it there. It
// never touches S.recipes: what was eaten that day is one thing, the recipe another (what has been
// moved in or out can be taken to it, if the user says so: lib/food-move.js).
//
// - A recipe is one record (one dish) with its ingredients in `items`, in the amounts eaten. Its
//   values are always their sum, so everything that adds up the diary keeps reading one record.
// - One logged as a "saved meal", before they were all recipes, is one record per food, held
//   together by the same `grp`. None are made any more, but the days that have them keep them.
//
// Pure, as lib/food-log.js: takes the state (or a store draft), reads no store.
import { VALUES } from './food-values.js'
import { portionOf, removeEntry, scaleItem, sumOf } from './food-log.js'
import { recipeFood } from './recipes.js'

const r2 = x => Math.round(x * 100) / 100
const grams = items => items.reduce((a, i) => a + (i.g || 0), 0)

/** One meal's records as rows: { e } a food or dish, { grp, entries } a saved meal, where its first food is. */
export function mealRows(entries) {
  const out = [], by = new Map()
  for (const e of entries) {
    if (!e.grp) { out.push({ e }); continue }
    let row = by.get(e.grp.id)
    if (!row) { by.set(e.grp.id, row = { grp: e.grp, entries: [] }); out.push(row) }
    row.entries.push(e)
  }
  return out
}

/** The ingredients of a logged dish, or null if they are not known. One logged before they were
 *  kept takes them from its recipe, unless that has changed so much that they do not add up. */
export function partsOf(S, e) {
  if (e.items) return e.items
  if (!e.src?.startsWith('r:') || !(e.g > 0)) return null
  const r = (S.recipes || []).find(x => 'r:' + x.id === e.src)
  const food = r?.items?.length ? recipeFood(r) : null
  if (!food) return null
  const p = portionOf(food, e.g)
  return ['k', 'p', 'c', 'f'].every(v => Math.abs((p[v] || 0) - (e[v] || 0)) <= Math.max(v === 'k' ? 5 : 1, 0.02 * (e[v] || 0))) ? p.items : null
}

/** Whether it is no longer what the recipe said (a different portion of the same is not a change). */
export const edited = (e, entries) => entries ? entries.length !== entries[0]?.grp.c || entries.some(x => x.ed) : !!e.ed

/* ---------- amounts ---------- */
/** The same food in another amount of its unit. `base` is the food as it was before the amount
 *  began to change: working from it, passing through 1 g on the way to 150 loses nothing. */
export const withAmount = (base, q) => ({ ...scaleItem(base, q / base.q), q })

/** The next amount up or down: rounded steps, finer the smaller the amount; never down to nothing. */
export function nextAmount(q, u, dir) {
  const now = q > 0 ? q : 0
  const step = u && u !== 'g' ? 0.5 : dir > 0 ? (now < 10 ? 1 : now < 100 ? 5 : 10) : (now <= 10 ? 1 : now <= 100 ? 5 : 10)
  const n = dir > 0 ? (Math.floor(now / step + 1e-9) + 1) * step : (Math.ceil(now / step - 1e-9) - 1) * step
  return n > 0 ? r2(n) : now
}

/* ---------- a dish (on a store draft) ---------- */
// What it weighs follows what goes in, keeping the water it took up or lost when cooked.
export function setParts(s, id, change) {
  s.foodLog = (s.foodLog || []).flatMap(e => {
    if (e.id !== id) return [e]
    const was = partsOf(s, e)
    if (!was) return [e]
    const items = change(was).map(({ items: _, ...i }) => i)
    if (!items.length) return []
    const next = { ...e, items, ed: true }
    for (const v of VALUES) delete next[v]
    const a = grams(was), b = grams(items)
    if (a > 0 && b > 0) next.g = r2(e.g * b / a)
    if (next.u === 'g') next.q = next.g
    return [Object.assign(next, sumOf(items))]
  })
}
export const addPart = (s, id, item) => setParts(s, id, l => [...l, item])
/** Another amount, or another food in its place. */
export const replacePart = (s, id, part, item) => setParts(s, id, l => l.map(i => i.id === part ? { ...item, id: part } : i))
/** Without its last ingredient the dish leaves the diary. */
export const removePart = (s, id, part) => setParts(s, id, l => l.filter(i => i.id !== part))

/* ---------- a saved meal (on a store draft) ---------- */
export function addToGroup(s, gid, item, now = Date.now()) {
  const like = (s.foodLog || []).find(e => e.grp?.id === gid)
  if (like) s.foodLog = [...s.foodLog, { ...item, d: like.d, m: like.m, t: now, grp: like.grp, ed: true }]
}
/** Another amount, or another food in its place: same record, same moment. */
export function replaceEntry(s, id, item) {
  s.foodLog = (s.foodLog || []).map(e => e.id === id ? { ...item, id, d: e.d, m: e.m, t: e.t, ...(e.grp && { grp: e.grp }), ed: true } : e)
}
/** The whole of it: `x` times as much, or in another meal. */
export function changeGroup(s, gid, { x = 1, m }) {
  s.foodLog = (s.foodLog || []).map(e => e.grp?.id === gid ? { ...scaleItem(e, x), m: m || e.m } : e)
}
export const removeGroup = (s, gid) => { s.foodLog = (s.foodLog || []).filter(e => e.grp?.id !== gid) }

/** Takes one food out, of a dish (`dish` its record) or of a saved meal, and returns how to put it back. */
export function takeOut(s, dish, part) {
  const at = (s.foodLog || []).findIndex(e => e.id === (dish ? dish.id : part.id))
  const before = s.foodLog?.[at]
  if (!before) return null
  if (dish) removePart(s, dish.id, part.id); else removeEntry(s, part.id)
  return d => {
    const l = d.foodLog || []
    d.foodLog = l.some(e => e.id === before.id) ? l.map(e => e.id === before.id ? before : e) : [...l.slice(0, at), before, ...l.slice(at)]
  }
}
