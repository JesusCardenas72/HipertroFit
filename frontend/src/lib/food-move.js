// Moving what is in the diary: a food or a recipe to another place or another meal, and a food in
// and out of a recipe; by dragging it (components/FoodDrag.jsx) or by cutting and pasting it.
//
// Everything in the diary that can be held has a key:
//   '<id>'         a row: a food or a recipe (its record's id, or its `grp`'s: lib/food-parts.js)
//   '<id>/<id>'    a food inside a recipe: the recipe's row, then the food
// and there are two kinds of place to put it, both with `after` the key it goes after (null: first;
// left out: last):
//   { d, m, after }    in a meal
//   { rid, after }     inside a recipe, which only takes foods: a recipe never goes into another
//
// Pure, as lib/food-log.js.
import { uid } from './format.js'
import { removeEntry, scaleItem } from './food-log.js'
import { mealRows, partsOf, removeGroup, removePart, setParts } from './food-parts.js'
import { saveRecipe } from './recipes.js'

const DAY = 86400000
const split = key => String(key).split('/')
export const partKey = (rid, id) => rid + '/' + id
/** The recipe a food is in; null for a row. */
export const inside = key => split(key)[1] ? split(key)[0] : null

/* ---------- reading ---------- */
/** A row of the diary by its key: { e } or { grp, entries }, as mealRows gives them. */
function rowOf(S, id) {
  const log = S.foodLog || [], e = log.find(x => x.id === id && !x.grp)
  if (e) return { e }
  const entries = log.filter(x => x.grp?.id === id)
  return entries.length ? { grp: entries[0].grp, entries } : null
}
const idOf = row => row.grp ? row.grp.id : row.e.id
const recordsOf = row => row.grp ? row.entries : [row.e]
const foodsOf = (S, row) => row.grp ? row.entries : partsOf(S, row.e)

/** What has this key, to draw, copy or paste it: { key, kind: 'food' | 'recipe', n, d, m, entries },
 *  or null if it is no longer there. */
export function lookUp(S, key) {
  const [rid, pid] = split(key), row = rowOf(S, rid)
  if (!row) return null
  const { d, m } = recordsOf(row)[0]
  if (!pid) return { key, kind: foodsOf(S, row) ? 'recipe' : 'food', n: row.grp ? row.grp.n : row.e.n, d, m, entries: recordsOf(row) }
  const part = foodsOf(S, row)?.find(x => x.id === pid)
  return part ? { key, kind: 'food', n: part.n, d, m, entries: [part] } : null
}
/** How many foods a recipe of the diary has. */
export const countIn = (S, rid) => { const row = rowOf(S, rid); return (row && foodsOf(S, row)?.length) || 0 }

/* ---------- where it is let go ---------- */
/** Where what is held lands with its centre at `y`. `rows`: every row in sight but the one held, top
 *  to bottom: { kind: 'meal' | 'food' | 'recipe' | 'part', id, meal, rid?, open?, top, bottom }; an
 *  open recipe brings `end`, where its box ends. Over the middle of a closed recipe a food goes into
 *  it, and over that of a meal with nothing in sight, into that meal (`join`, the row). */
export function foodDropIntent(rows, y, kind) {
  const mid = o => (o.top + o.bottom) / 2
  const slot = rows.reduce((n, o) => n + (y > mid(o) ? 1 : 0), 0)
  const bare = i => rows[i].kind === 'meal' && (!rows[i + 1] || rows[i + 1].kind === 'meal')
  const join = rows.findIndex((o, i) => {
    const inset = (o.bottom - o.top) * 0.22
    return y >= o.top + inset && y <= o.bottom - inset && (bare(i) || (kind === 'food' && o.kind === 'recipe' && !o.open))
  })
  if (join >= 0) return { slot, join, to: rows[join].kind === 'meal' ? { m: rows[join].meal } : { rid: rows[join].id } }
  const above = rows[slot - 1]
  if (!above) return { slot, join: null, to: rows[0] ? { m: rows[0].meal, after: null } : null }
  const box = kind === 'food' && rows.find(o => o.kind === 'recipe' && o.open && y > mid(o) && y <= o.end)
  if (box) return { slot, join: null, to: { rid: box.id, after: above.kind === 'part' ? above.id : null } }
  return { slot, join: null, to: {
    m: above.meal, ...(above.kind !== 'meal' ? { after: above.rid || above.id } : above.open === false ? {} : { after: null }),
  } }
}

/* ---------- writing (on a store draft) ---------- */
const putAfter = (list, made, after, idFn) => {
  if (after === undefined) return [...list, ...made]
  const at = after === null ? 0 : list.findIndex(x => idFn(x) === after) + 1
  return after !== null && !at ? [...list, ...made] : [...list.slice(0, at), ...made, ...list.slice(at)]
}

// Two devices' diaries are put together by time of day (SORT_KEY in lib/sync-merge.js): what has been
// moved takes one between its neighbours', or it would go back to its old place.
function inTime(list, moved) {
  const at = e => (e.t || 0) % DAY
  const out = [...list]
  out.forEach((e, i) => {
    if (!moved.has(e.id)) return
    const a = out[i - 1] && at(out[i - 1]), next = out.slice(i + 1).find(x => !moved.has(x.id)), b = next && at(next)
    if ((a === undefined || at(e) > a) && (b === undefined || at(e) < b)) return
    const k = a === undefined ? b - 1 : b === undefined ? a + 1 : a < b ? a + (b - a) / 2 : -1
    if (k >= 0 && k < DAY) out[i] = { ...e, t: (e.t || 0) - at(e) + k }
  })
  return out
}

/** Puts these records (already of that day and meal) in their place among the meal's rows. */
function putInMeal(s, records, { d, m, after }) {
  const ids = new Set(records.map(e => e.id))
  const log = (s.foodLog || []).filter(e => !ids.has(e.id))
  const here = e => e.d === d && e.m === m
  const rows = putAfter(mealRows(log.filter(here)), mealRows(records), after, idOf)
  const meal = inTime(rows.flatMap(recordsOf), ids)
  const first = log.findIndex(here), at = first < 0 ? log.length : first
  s.foodLog = [...log.slice(0, at), ...meal, ...log.slice(at).filter(e => !here(e))]
}

const bare = ({ d, m, t, grp, ed, items, ...food }) => food
/** Puts a food into a recipe of the diary; returns its key there. */
function putInRecipe(s, food, { rid, after }) {
  const row = rowOf(s, rid), id = uid()
  const last = after === undefined || after === null ? after : split(after)[1]
  const item = { ...bare(food), id }
  if (!row.grp) setParts(s, rid, l => putAfter(l, [item], last, x => x.id))
  else {
    const { d, m, t } = row.entries.at(-1), made = { ...item, d, m, t, grp: row.grp, ed: true }
    putFoods(s, rid, putAfter(row.entries, [made], last, x => x.id), new Set([id]))
  }
  return partKey(rid, id)
}
/** The records of a `grp`, in this order, where the first of them was. */
function putFoods(s, gid, entries, moved) {
  const list = inTime(entries, moved), log = s.foodLog, at = log.findIndex(e => e.grp?.id === gid)
  s.foodLog = [...log.slice(0, at), ...list, ...log.slice(at).filter(e => e.grp?.id !== gid)]
}

/** Takes out of the diary what has this key. A recipe left with nothing goes too. Returns the recipe
 *  it was in, if that is still there. */
export function removeAt(s, key) {
  const [rid, pid] = split(key), row = rowOf(s, rid)
  if (!row) return null
  if (!pid) { if (row.grp) removeGroup(s, rid); else removeEntry(s, rid); return null }
  if (row.grp) removeEntry(s, pid); else removePart(s, rid, pid)
  return rowOf(s, rid) ? rid : null
}

/** A copy of `what` (from lookUp), put in `to`. Returns { key, changed }: the key of the copy and
 *  the recipes of the diary that no longer have what they had. null if it cannot go there. */
export function pasteAt(s, what, to, now = Date.now()) {
  if (to.rid) {
    if (what.kind !== 'food' || !countIn(s, to.rid)) return null
    return { key: putInRecipe(s, what.entries[0], to), changed: [to.rid] }
  }
  const gid = uid(), whole = what.kind === 'recipe'
  const made = what.entries.map((e, i) => {
    const { grp, ed, ...rest } = e
    return { ...rest, id: uid(), d: to.d, m: to.m, t: now + i, ...(whole && { ...(grp && { grp: { ...grp, id: gid } }), ...(ed && { ed }) }) }
  })
  putInMeal(s, made, to)
  return { key: idOf(mealRows(made)[0]), changed: [] }
}

/** Moves what has this key to `to`. Returns what pasteAt does; null when nothing moves. */
export function moveTo(s, key, to, now = Date.now()) {
  const what = lookUp(s, key), [rid, pid] = split(key)
  if (!what || to.after === key) return null
  if (to.rid) {
    if (what.kind !== 'food' || to.rid === key || !countIn(s, to.rid)) return null
    // Another place in the same recipe: it still has the same foods.
    if (to.rid === rid) { sortInside(s, rid, pid, to.after); return { key, changed: [] } }
  } else if (!pid) {
    putInMeal(s, what.entries.map(e => ({ ...e, d: to.d, m: to.m })), to)
    return { key, changed: [] }
  }
  const made = pasteAt(s, what, to, now)
  if (!made) return null
  const left = removeAt(s, key)
  return { ...made, changed: [...(left ? [left] : []), ...made.changed] }
}
function sortInside(s, rid, pid, after) {
  const row = rowOf(s, rid), last = after ? split(after)[1] : after
  const sort = l => putAfter(l.filter(x => x.id !== pid), l.filter(x => x.id === pid), last, x => x.id)
  if (row.grp) putFoods(s, rid, sort(row.entries), new Set([pid]))
  else s.foodLog = s.foodLog.map(e => e.id === rid ? { ...e, items: sort(partsOf(s, e)) } : e)
}

/* ---------- from the diary to the recipe ---------- */
/** The recipe of the user's that a row of the diary comes from, or null. One logged food by food
 *  (`grp`) only kept the name. */
export function recipeBehind(S, rid) {
  const row = rowOf(S, rid), all = S.recipes || []
  if (!row) return null
  if (row.e) return all.find(r => 'r:' + r.id === row.e.src) || null
  const named = all.filter(r => r.n === row.grp.n)
  return named.length === 1 ? named[0] : null
}

// How many times what was eaten goes into the whole recipe.
function timesIn(r, row, foods) {
  if (row.e?.u === 'serv' && row.e.q > 0) return (r.servings > 0 ? r.servings : 1) / row.e.q
  // By weight, or logged food by food: what most of the foods they share say.
  const seen = foods.flatMap(f => {
    const i = r.items.find(x => x.id === f.id) || r.items.find(x => x.src === f.src && x.n === f.n)
    return i?.g > 0 && f.g > 0 ? [i.g / f.g] : i?.k > 0 && f.k > 0 ? [i.k / f.k] : []
  }).sort((a, b) => a - b)
  if (seen.length) return seen[Math.floor((seen.length - 1) / 2)]
  const w = r.weight || r.items.reduce((a, i) => a + (i.g || 0), 0)
  return row.e?.g > 0 && w > 0 ? w / row.e.g : 1
}

/** Leaves the recipe with the foods it has in the diary now, in the amounts of the whole recipe. */
export function saveToRecipe(s, rid) {
  const r = recipeBehind(s, rid), row = rowOf(s, rid), foods = row && foodsOf(s, row)
  if (!r || !foods) return null
  const x = timesIn(r, row, foods), grams = l => l.reduce((a, i) => a + (i.g || 0), 0)
  const left = [...r.items]
  const items = foods.map(f => {
    const was = left.find(i => i.id === f.id) || left.find(i => i.src === f.src && i.n === f.n)
    if (was) left.splice(left.indexOf(was), 1)
    const now = scaleItem(bare(f), x)
    // What has not changed stays as it was: the portion's amounts are rounded.
    const same = was && was.u === now.u && ['q', 'g', 'k'].every(v => Math.abs((was[v] || 0) - (now[v] || 0)) <= (v === 'k' ? 1 : 0.01) * Math.max(1, x))
    return same ? was : { ...now, id: uid() }
  })
  const a = grams(r.items), b = grams(items)
  const rec = saveRecipe(s, { ...r, items, ...(r.weight > 0 && a > 0 && b > 0 && { weight: Math.round(r.weight * b / a * 10) / 10 }) })
  s.foodLog = s.foodLog.map(e => {
    if (e.id !== rid && e.grp?.id !== rid) return e
    const { ed, ...rest } = e
    return e.grp ? { ...rest, grp: { ...e.grp, c: foods.length } } : rest
  })
  return rec
}
