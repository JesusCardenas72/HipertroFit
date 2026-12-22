// Open Food Facts, live: only when the user asks for it (a button), never while they type — the
// service allows ten searches and fifteen product reads a minute per address. What is sent is the
// barcode or the words typed, nothing about the user. Results are plain foods (lib/food-pack.js).
import { plausible } from './food-values.js'
import { mergeResults } from './food-search.js'

const FIELDS = 'code,product_name,brands,serving_quantity,nutriments'
const NUTRIENT = { k: 'energy-kcal', p: 'proteins', c: 'carbohydrates', f: 'fat', fb: 'fiber', su: 'sugars', sf: 'saturated-fat', sa: 'salt' }

const n = v => { const x = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(x) ? x : null }

const brandOf = p => String((Array.isArray(p.brands) ? p.brands[0] : p.brands) || '').split(',')[0].replace(/^[a-z]{2}:/, '').trim().slice(0, 40)

/** An API product as a food; null when it lacks a name or its macros, or they cannot be true. */
export function foodOfProduct(p) {
  if (!p || !p.code || !p.product_name) return null
  const f = { src: 'o:' + p.code, ean: String(p.code), n: String(p.product_name).trim().slice(0, 80), por: {} }
  for (const [k, id] of Object.entries(NUTRIENT)) {
    const v = n(p.nutriments?.[id + '_100g'])
    if (v != null && v >= 0) f[k] = k === 'k' ? Math.round(v) : Math.round(v * 100) / 100
  }
  const brand = brandOf(p)
  if (brand) f.b = brand
  const serving = n(p.serving_quantity)
  if (serving > 0 && serving <= 1000) f.por.serv = Math.round(serving * 10) / 10
  return f.n && plausible(f) ? f : null
}

// The windows OFF allows, kept on this side so a burst is refused here and not by a ban.
const LIMIT = { product: 12, search: 8 }
const calls = { product: [], search: [] }
export function allowed(kind, now = Date.now()) {
  calls[kind] = calls[kind].filter(at => now - at < 60000)
  if (calls[kind].length >= LIMIT[kind]) return false
  calls[kind].push(now)
  return true
}

const err = code => Object.assign(new Error(code), { code })
async function get(url, kind, fetcher) {
  if (!allowed(kind)) throw err('busy')
  const ctl = new AbortController()
  const tm = setTimeout(() => ctl.abort(), 12000)
  try {
    const r = await fetcher(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (r.status === 404) return null
    if (r.status === 429) throw err('busy')
    if (!r.ok) throw err('offline')
    return await r.json()
  } catch (e) {
    throw e.code === 'busy' ? e : err('offline')
  } finally { clearTimeout(tm) }
}

/** The product with this barcode: { food, name, b } — food null when it is there but its values are
 *  unusable, so its name can still be offered — or null. */
export async function productOnline(code, fetcher = fetch) {
  const j = await get(`https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`, 'product', fetcher)
  const p = j?.product
  return p ? { food: foodOfProduct({ code, ...p }), name: String(p.product_name || '').trim().slice(0, 80), b: brandOf(p) } : null
}

/** Foods matching a text. */
export async function searchOnline(q, lang = 'en', fetcher = fetch) {
  const langs = [...new Set([String(lang).slice(0, 2), 'en'])].join(',')
  const j = await get(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&langs=${langs}&page_size=40&fields=${FIELDS}`, 'search', fetcher)
  return mergeResults([(j?.hits || []).map(foodOfProduct).filter(Boolean)], 40)
}
