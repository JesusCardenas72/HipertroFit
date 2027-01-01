// Share recipes and foods of one's own, as lib/plan-share.js does with a plan: a small file with
// those and nothing else (no diary, no targets), that whoever receives it ADDS to theirs.
//
// A recipe brings the own foods it is made of, so they can be used on their own at the other end;
// each ingredient also carries a copy of its values (lib/recipes.js), so nothing depends on them.
import { uid, todayISO } from './format.js'
import { t } from './i18n-core.js'
import { MACROS, VALUES } from './food-values.js'
import { saveOwnFood } from './food-log.js'
import { saveRecipe } from './recipes.js'

export const FOOD_FMT = 1
const OWN = 'm:'

/* ---------- what a file may hold ---------- */
// It is someone else's data: what is not recognised is left out rather than trusted.
const num = (v, max = 1e5) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
const text = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : ''
const UNIT = /^[a-z]{1,12}$/i
const values = x => Object.fromEntries(VALUES.filter(v => num(x[v])).map(v => [v, x[v]]))

function cleanFood(f) {
  const n = text(f?.n, 80)
  if (!n || !MACROS.some(v => num(f[v]))) return null
  const o = { id: text(f.id, 60), n, ...values(f), por: {} }
  for (const [u, g] of Object.entries(f.por || {})) if (UNIT.test(u) && num(g) && g > 0) o.por[u] = g
  if (text(f.b, 40)) o.b = text(f.b, 40)
  if (/^\d{6,14}$/.test(f.ean)) o.ean = String(f.ean)
  return o
}

function cleanItem(i) {
  if (!i || !num(i.k)) return null
  const o = { src: 'q', n: text(i.n, 80), ...values(i) }
  const src = text(i.src, 80)
  // Without a weight it can only be figures with a name: a quick add.
  if (src && src !== 'q' && num(i.g) && i.g > 0) {
    Object.assign(o, { src, g: i.g }, num(i.q) && i.q > 0 && UNIT.test(i.u) ? { q: i.q, u: i.u } : { q: i.g, u: 'g' })
    for (const v of MACROS) o[v] ??= 0
    if (text(i.b, 40)) o.b = text(i.b, 40)
  }
  return o
}

function cleanRecipe(r) {
  const n = text(r?.n, 60)
  if (!n || !Array.isArray(r.items)) return null
  const items = r.items.map(cleanItem)
  // One ingredient short it would be another recipe, with other values.
  if (!items.length || items.includes(null)) return null
  return { n, servings: num(r.servings) && r.servings > 0 ? r.servings : 1, ...(num(r.weight) && r.weight > 0 ? { weight: r.weight } : {}), items }
}

/* ---------- out ---------- */
/** The file with these recipes and own foods (by id). */
export function buildFoodBundle(S, { recipes = [], foods = [] }) {
  const out = (S.recipes || []).filter(r => recipes.includes(r.id)).map(cleanRecipe).filter(Boolean)
  const used = new Set(out.flatMap(r => r.items.map(i => i.src)))
  return {
    hipertrofit_food: FOOD_FMT, exported: todayISO(), recipes: out,
    foods: (S.myFoods || []).filter(f => foods.includes(f.id) || used.has(OWN + f.id)).map(cleanFood).filter(Boolean)
  }
}

/** hipertrofit-food-arroz-con-pollo.json for one thing alone, else with the date. */
export function foodFileName(bundle) {
  const one = bundle.recipes.length === 1 ? bundle.recipes[0] : !bundle.recipes.length && bundle.foods.length === 1 ? bundle.foods[0] : null
  const slug = one && one.n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `hipertrofit-food-${slug || todayISO()}.json`
}

/* ---------- in ---------- */
/** Checks a file's content. `dropped`: how many of its recipes and foods could not be read. */
export function parseFood(data) {
  if (!data?.hipertrofit_food) throw new Error(t('this is not a file of recipes and foods'))
  const list = l => Array.isArray(l) ? l : []
  const recipes = list(data.recipes).map(cleanRecipe), foods = list(data.foods).map(cleanFood)
  const out = { recipes: recipes.filter(Boolean), foods: foods.filter(Boolean) }
  out.dropped = recipes.length + foods.length - out.recipes.length - out.foods.length
  if (!out.recipes.length && !out.foods.length) throw new Error(t('there are no recipes or foods in it'))
  return out
}

const low = x => String(x || '').trim().toLowerCase()
const foodKey = f => JSON.stringify([low(f.n), low(f.b), ...VALUES.map(v => f[v] || 0), f.por?.serv || 0])
const recipeKey = r => JSON.stringify([low(r.n), r.servings > 0 ? r.servings : 1, r.weight || 0,
  r.items.map(i => [low(i.n), i.g || 0, ...VALUES.map(v => i[v] || 0)])])

/** The same bundle, each thing with `have` when an identical one is already here. */
export function foodNews(S, bundle) {
  const foods = new Set((S.myFoods || []).map(foodKey)), recipes = new Set((S.recipes || []).map(recipeKey))
  return {
    recipes: bundle.recipes.map(r => ({ ...r, have: recipes.has(recipeKey(r)) })),
    foods: bundle.foods.map(f => ({ ...f, have: foods.has(foodKey(f)) }))
  }
}

/** Adds to a store draft what is not already there, with ids of its own: nothing of the user's is
 *  changed, and opening the same file twice adds nothing. Returns how many of each. */
export function mergeFood(s, bundle) {
  const ids = {}, added = { recipes: 0, foods: 0 }
  for (const { id, ...f } of bundle.foods) {
    const key = foodKey(f)
    let mine = (s.myFoods || []).find(x => foodKey(x) === key)
    if (!mine) { mine = saveOwnFood(s, f); added.foods++ }
    if (id) ids[OWN + id] = OWN + mine.id
  }
  for (const r of bundle.recipes) {
    const key = recipeKey(r)
    if ((s.recipes || []).some(x => recipeKey(x) === key)) continue
    saveRecipe(s, { ...r, items: r.items.map(i => ({ ...i, id: uid(), src: Object.hasOwn(ids, i.src) ? ids[i.src] : i.src })) })
    added.recipes++
  }
  return added
}
