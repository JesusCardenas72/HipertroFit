// The food diary: S.foodLog is a flat list, one record per food eaten, so two devices that log the
// same day merge food by food (lib/sync-merge.js):
//   { id, d, t, m, src, n, b?, q, u, g, k, p, c, f, fb?, su?, sf?, sa?, items?, grp?, ed? }
// d day · t when it was logged · m meal id · src the food's id · q u the amount as entered ("2 unit")
// · g its grams · the rest what that amount contains. The values are a copy: correcting a food, or
// the catalogue changing under it, never rewrites what was eaten. src 'q' is a quick add, no food.
// items: what a logged recipe was made of, in the amounts eaten; its values are their sum. grp: the
// saved meal it was logged with, before they were all recipes. ed: changed since. All three are lib/food-parts.js.
//
// Pure: every function takes the state (or a store draft) and nothing reads the store.
import { uid, isoOf } from './format.js'
import { EXTRAS, MACROS, VALUES, per100, valuesFor } from './food-values.js'

/* ---------- meals ---------- */
// `n` is a name the user typed; without it the id's own name shows, translated.
export const MEAL_NAME = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' }
const DEFAULT_MEALS = Object.keys(MEAL_NAME).map(id => ({ id }))
export const mealsOf = S => {
  const l = S.nutrition?.meals
  return Array.isArray(l) && l.length ? l : DEFAULT_MEALS
}
export const mealName = (m, t) => m.n || t(MEAL_NAME[m.id] || 'Other')

/** The meal it probably is right now: the day split among the meals, from 5 to 24 h. */
export function mealNow(S, date = new Date()) {
  const l = mealsOf(S)
  if (l === DEFAULT_MEALS || l.every(m => MEAL_NAME[m.id])) {
    const h = date.getHours()
    const id = h < 5 ? 'dinner' : h < 12 ? 'breakfast' : h < 17 ? 'lunch' : h < 20 ? 'snack' : 'dinner'
    if (l.some(m => m.id === id)) return id
  }
  const h = Math.max(0, date.getHours() - 5)
  return l[Math.min(l.length - 1, Math.floor(h / 19 * l.length))].id
}

/* ---------- reading ---------- */
export const dayEntries = (S, d) => (S.foodLog || []).filter(e => e.d === d)

/** Values added up. An extra is only reported when some entry had it. */
export function totals(entries) {
  const out = { k: 0, p: 0, c: 0, f: 0 }
  for (const e of entries) for (const v of VALUES) if (typeof e[v] === 'number') out[v] = (out[v] || 0) + e[v]
  for (const v of Object.keys(out)) out[v] = v === 'k' ? Math.round(out[v]) : Math.round(out[v] * 10) / 10
  return out
}

/** What a meal brings of the day's protein, carbs and fat, in % of `day` (the targets, or without
 *  them what was eaten). null where the day has none to compare with. */
export const shareOfDay = (sum, day) =>
  Object.fromEntries(['p', 'c', 'f'].map(v => [v, day?.[v] > 0 ? Math.round((sum[v] || 0) / day[v] * 100) : null]))

/** The extras some of these foods say nothing about: their total is only "at least". */
export const partial = entries => {
  const all = entries.flatMap(e => e.items || [e])
  return EXTRAS.filter(v => all.some(e => typeof e[v] === 'number') && all.some(e => typeof e[v] !== 'number'))
}

/** The day by meal, in the user's order; entries of a meal since removed go last, on their own. */
export function dayByMeal(S, d) {
  const all = dayEntries(S, d)
  const meals = mealsOf(S)
  const known = new Set(meals.map(m => m.id))
  const out = meals.map(m => ({ meal: m, entries: all.filter(e => e.m === m.id) }))
  const rest = all.filter(e => !known.has(e.m))
  if (rest.length) out.push({ meal: { id: rest[0].m || 'other', gone: true }, entries: rest })
  return out
}

export const shiftDay = (iso, n) => {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}

/* ---------- amounts ---------- */
/** Grams in one `u` of a food. */
export const unitGrams = (food, u) => (!u || u === 'g' ? 1 : food.por?.[u] || 0)
/** The units a food can be entered in, grams first. */
export const unitsOf = food => ['g', ...Object.keys(food.por || {})]

const r2 = x => Math.round(x * 100) / 100
/** The values of several foods as one record's: whole kcal, the rest to the hundredth. */
export function sumOf(items) {
  const out = { k: 0, p: 0, c: 0, f: 0 }
  for (const i of items) for (const v of VALUES) if (typeof i[v] === 'number') out[v] = (out[v] || 0) + i[v]
  for (const v of Object.keys(out)) out[v] = v === 'k' ? Math.round(out[v]) : r2(out[v])
  return out
}
/** `x` times a food as logged. Its kcal keep their decimals: a pinch taken back up to a spoonful
 *  must give what the spoonful had. */
export function scaleItem(item, x) {
  if (x === 1) return { ...item }
  const out = { ...item }
  for (const k of ['q', 'g', ...VALUES]) if (typeof out[k] === 'number') out[k] = r2(out[k] * x)
  if (item.src === 'q') out.k = Math.round(out.k)
  if (item.items) { out.items = item.items.map(i => scaleItem(i, x)); Object.assign(out, sumOf(out.items)) }
  return out
}
/** What `g` grams of a food contain. A dish (`food.of`, lib/recipes.js) brings its ingredients
 *  along in that proportion, and is worth exactly what they add up to. */
export function portionOf(food, g) {
  if (!(food.of?.g > 0) || !food.of.items.length) return valuesFor(food, g)
  // One level: a dish used as an ingredient of another is one more ingredient.
  const items = food.of.items.map(({ items: _, ed, grp, ...i }) => scaleItem(i, g / food.of.g))
  return { ...sumOf(items), items }
}

/** What to offer for a food: the amount used last time, else its serving or natural unit, else 100 g. */
export function startAmount(S, food) {
  const last = S.foodPrefs?.[food.src]
  if (last?.q > 0 && unitGrams(food, last.u)) return { q: last.q, u: last.u || 'g' }
  for (const u of ['serv', 'pot', 'can', 'scoop', 'u', 'um', 'ul']) if (food.por?.[u]) return { q: 1, u }
  return { q: 100, u: 'g' }
}

/** The amount a food was last eaten in, which adding it with one tap repeats: null if it never was. */
export function lastAmount(S, food) {
  const pref = S.foodPrefs?.[food.src]
  if (pref?.q > 0 && unitGrams(food, pref.u)) return { q: pref.q, u: pref.u || 'g' }
  let last = null
  for (const e of S.foodLog || []) if (e.src === food.src && e.g > 0 && (!last || (e.t || 0) >= (last.t || 0))) last = e
  if (!last) return null
  return last.q > 0 && last.u && unitGrams(food, last.u) ? { q: last.q, u: last.u } : { q: last.g, u: 'g' }
}

/* ---------- writing (on a store draft) ---------- */
export function makeEntry(food, { d, m, q, u = 'g' }, now = Date.now()) {
  const g = Math.round(q * unitGrams(food, u) * 10) / 10
  const e = { id: uid(), d, t: now, m, src: food.src, n: food.n, q, u, g, ...portionOf(food, g) }
  if (food.b) e.b = food.b
  return e
}

export function addFood(s, food, at, now = Date.now()) {
  const e = makeEntry(food, at, now)
  s.foodLog = [...(s.foodLog || []), e]
  rememberAmount(s, food.src, e.q, e.u, now)
  return e
}

function rememberAmount(s, src, q, u, now) {
  s.foodPrefs = { ...(s.foodPrefs || {}), [src]: { ...(s.foodPrefs?.[src] || {}), q, u, at: now } }
}

/** Bare energy, with macros if they are known: a restaurant meal nobody weighed. */
export function quickItem({ n, k, p, c, f }) {
  const e = { id: uid(), src: 'q', n: n || '', k: Math.round(k) || 0 }
  if (p > 0) e.p = p
  if (c > 0) e.c = c
  if (f > 0) e.f = f
  return e
}
export function quickAdd(s, { d, m, ...v }, now = Date.now()) {
  const e = { ...quickItem(v), d, t: now, m }
  s.foodLog = [...(s.foodLog || []), e]
  return e
}

/** Another amount (or meal) for a logged food: rescaled from the entry's own values. */
export function editEntry(s, id, { q, u, m }, food, now = Date.now()) {
  s.foodLog = (s.foodLog || []).map(e => {
    if (e.id !== id) return e
    const next = { ...e }
    // In another meal it is on its own, no longer part of the saved meal it came with.
    if (m && m !== e.m) { next.m = m; delete next.grp }
    if (q > 0 && food && unitGrams(food, u) && (q !== e.q || u !== e.u)) {
      for (const v of VALUES) delete next[v]
      const g = Math.round(q * unitGrams(food, u) * 10) / 10
      // The same unit of a dish scales it as it is; through its values per 100 g it would drift.
      const same = e.items && u === e.u && e.q > 0 && scaleItem(e, q / e.q)
      Object.assign(next, { q, u, g }, same ? { g: same.g, items: same.items, ...sumOf(same.items) } : portionOf(food, g))
      if (next.grp) next.ed = true
      rememberAmount(s, e.src, q, u, now)
    }
    return next
  })
}

export const removeEntry = (s, id) => { s.foodLog = (s.foodLog || []).filter(e => e.id !== id) }

/** These records again on day `d` (and in meal `m`), as new ones: returns them. A saved meal copied
 *  is another one, since editing or scaling it must not reach the first; and one of its foods copied
 *  without the rest is a food on its own. */
export function copyEntries(s, entries, { d, m = null }, now = Date.now()) {
  const log = s.foodLog || [], ids = {}
  const whole = gid => log.filter(e => e.grp?.id === gid).every(e => entries.some(x => x.id === e.id))
  const made = entries.map((e, i) => {
    const c = { ...e, id: uid(), d, t: now + i, m: m || e.m }
    if (e.grp && whole(e.grp.id)) c.grp = { ...e.grp, id: ids[e.grp.id] ||= uid() }
    // Without its saved meal, a change of amount is no longer a change to anything.
    else if (e.grp) { delete c.grp; if (!e.items) delete c.ed }
    return c
  })
  s.foodLog = [...log, ...made]
  return made
}

/** The same foods on another day. `meal` limits it to one meal. Returns how many. */
export const copyDay = (s, from, to, meal = null, now = Date.now()) =>
  copyEntries(s, dayEntries(s, from).filter(e => !meal || e.m === meal), { d: to }, now).length

/** The last day before `d` with anything logged (in that meal), looking back up to `max` days. */
export function lastDayWith(S, d, meal = null, max = 30) {
  const from = shiftDay(d, -max)
  let best = null
  for (const e of S.foodLog || []) if (e.d < d && e.d >= from && (!meal || e.m === meal) && (!best || e.d > best)) best = e.d
  return best
}

/** The next day after `d`, and before `end`, with anything logged; null without one. */
export function nextDayWith(S, d, end) {
  let best = null
  for (const e of S.foodLog || []) if (e.d > d && e.d < end && (!best || e.d < best)) best = e.d
  return best
}

/* ---------- foods to offer again ---------- */
/** A logged food as a food per 100 g; null for a quick add. Its unit comes along. */
export function foodOfEntry(e) {
  if (!e || e.src === 'q' || !(e.g > 0)) return null
  const f = { src: e.src, n: e.n, por: {}, ...per100(e) }
  if (e.b) f.b = e.b
  if (e.src.startsWith('o:')) f.ean = e.src.slice(2)
  if (e.u && e.u !== 'g' && e.q > 0) f.por[e.u] = Math.round(e.g / e.q * 100) / 100
  if (e.items) f.of = { g: e.g, items: e.items }
  return f
}

/** Foods logged lately, most recent first, each once. */
export function recentFoods(S, limit = 30) {
  const log = S.foodLog || []
  const seen = new Set(), out = []
  for (const e of [...log].sort((a, b) => (b.t || 0) - (a.t || 0))) {
    if (e.src === 'q' || seen.has(e.src)) continue
    seen.add(e.src)
    const f = foodOfEntry(e)
    if (f) out.push(f)
    if (out.length >= limit) break
  }
  return out
}

// A quick add is no food, so what is kept of it is its name and its totals, one per name.
const QUICK = 'q:'
export const quickKey = n => QUICK + String(n || '').trim().replace(/\s+/g, ' ').toLowerCase()
/** Keep a quick add ({ n, k, p?, c?, f? }) as a favourite, or bring the one of that name up to date.
 *  It needs a name to be found by. */
export function saveFavQuick(s, v) {
  const n = String(v.n || '').trim()
  if (!n) return
  const { id: _, src, ...fav } = quickItem({ ...v, n })
  const key = quickKey(n)
  s.foodPrefs = { ...(s.foodPrefs || {}), [key]: { ...(s.foodPrefs?.[key] || {}), fav } }
}
export function dropFavQuick(s, n) {
  const { [quickKey(n)]: _, ...rest } = s.foodPrefs || {}
  s.foodPrefs = rest
}
/** [{ src: 'q:…', n, k, p?, c?, f? }]: totals, not values per 100 g. */
export const favQuicks = S => Object.entries(S.foodPrefs || {}).filter(([src, p]) => p.fav && src.startsWith(QUICK))
  .map(([src, p]) => ({ ...p.fav, src })).sort((a, b) => String(a.n).localeCompare(String(b.n)))
export const isQuick = food => food.src.startsWith(QUICK)

export const isFav = (S, src) => !!S.foodPrefs?.[src]?.fav
/** Mark or unmark a favourite. The food goes along, so it still shows with no catalogue at hand. */
export function toggleFav(s, food) {
  const p = { ...(s.foodPrefs?.[food.src] || {}) }
  if (p.fav) delete p.fav
  else {
    const { src, por, of, ...rest } = food   // a dish's ingredients stay in S.recipes
    p.fav = { ...rest, por: por || {} }
  }
  s.foodPrefs = { ...(s.foodPrefs || {}), [food.src]: p }
}
export const favFoods = S => Object.entries(S.foodPrefs || {}).filter(([src, p]) => p.fav && !src.startsWith(QUICK))
  .map(([src, p]) => ({ src, por: {}, ...p.fav })).sort((a, b) => String(a.n).localeCompare(String(b.n)))

/* ---------- the user's own foods ---------- */
// S.myFoods: [{ id, n, b?, ean?, k, p, c, f, fb?, su?, sf?, sa?, por: { serv: grams } }], per 100 g.
export const ownFood = f => ({ ...f, src: 'm:' + f.id })
export const ownFoods = S => (S.myFoods || []).map(ownFood)

export function saveOwnFood(s, f) {
  const rec = { id: f.id || uid(), n: String(f.n || '').trim(), por: f.por || {} }
  if (f.b) rec.b = f.b
  if (f.ean) rec.ean = f.ean
  for (const v of VALUES) if (typeof f[v] === 'number') rec[v] = f[v]
  for (const v of MACROS) rec[v] ??= 0
  const l = s.myFoods || []
  s.myFoods = l.some(x => x.id === rec.id) ? l.map(x => x.id === rec.id ? rec : x) : [...l, rec]
  // A favourite holds its own copy of the food: keep it in step.
  const p = s.foodPrefs?.['m:' + rec.id]
  if (p?.fav) s.foodPrefs = { ...s.foodPrefs, ['m:' + rec.id]: { ...p, fav: rec } }
  return ownFood(rec)
}
/** Takes the food off the list; what was logged with it stays as it was. */
export function removeOwnFood(s, id) {
  s.myFoods = (s.myFoods || []).filter(f => f.id !== id)
  if (s.foodPrefs?.['m:' + id]) {
    const { ['m:' + id]: _, ...rest } = s.foodPrefs
    s.foodPrefs = rest
  }
}
