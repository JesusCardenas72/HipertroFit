// Builds public/food/products-es.bin, the branded products the food search reads offline, from
// the Open Food Facts CSV export (1.6 GB, streamed, nothing is kept on disk):
//   curl -sL https://openfoodfacts-ds.s3.eu-west-3.amazonaws.com/en.openfoodfacts.org.products.csv.gz \
//     | node scripts/build-food-pack.mjs [--country en:spain] [--min-scans 1]
//
// The result is a derived database of Open Food Facts and stays under the ODbL (see NOTICE.md);
// it is a file of its own on purpose, never mixed with the USDA list or with the user's foods.
// Format: gzipped text (named .bin because Android's packager unpacks and renames .gz assets).
// Line 1 is a JSON header; each other line is tab-separated:
//   code, name, brand, kcal, protein, carbs, fat, fibre, sugars, saturates, salt, serving g
// with values per 100 g/ml and the most scanned products first — the order is the ranking.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip, gzipSync } from 'node:zlib'
import { plausible } from '../src/lib/food-values.js'

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d }
const country = arg('--country', 'en:spain')
const minScans = Number(arg('--min-scans', 1))
const file = arg('--in', null)
const out = new URL('../public/food/products-es.bin', import.meta.url)

const ENT = { '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&apos;': "'" }
const text = (s, n) => s.replace(/&(quot|amp|lt|gt|apos|#39);/g, m => ENT[m]).replace(/\s+/g, ' ').trim().slice(0, n).trim()
const num = s => { const v = parseFloat(s); return Number.isFinite(v) ? v : null }
const r1 = v => v == null ? '' : String(Math.round(v * 10) / 10)

const src = (file ? createReadStream(file) : process.stdin).pipe(createGunzip())
let ix = null
const n = { rows: 0, country: 0, incomplete: 0, implausible: 0, unscanned: 0, duplicate: 0 }
const best = new Map()
for await (const line of createInterface({ input: src, crlfDelay: Infinity })) {
  const c = line.split('\t')
  if (!ix) { ix = Object.fromEntries(c.map((k, i) => [k, i])); continue }
  n.rows++
  const get = k => c[ix[k]] || ''
  if (!get('countries_tags').split(',').includes(country)) continue
  n.country++
  const name = text(get('product_name'), 80), code = get('code')
  const [k, p, ch, f, fb, su, sf, sa] = ['energy-kcal', 'proteins', 'carbohydrates', 'fat', 'fiber', 'sugars', 'saturated-fat', 'salt']
    .map(x => num(get(x + '_100g')))
  if (!name || !/^\d{8,14}$/.test(code) || [k, p, ch, f].includes(null)) { n.incomplete++; continue }
  if (!plausible({ k, p, c: ch, f })) { n.implausible++; continue }
  const scans = num(get('unique_scans_n')) || 0
  if (scans < minScans) { n.unscanned++; continue }
  const brand = text(get('brands').split(',')[0], 40)
  const serving = num(get('serving_quantity'))
  const ok = v => v != null && v >= 0 && v <= 100 ? v : null
  const row = [code, name, brand, Math.round(k), r1(p), r1(ch), r1(f), r1(ok(fb)), r1(ok(su)), r1(ok(sf)), r1(ok(sa)),
    serving > 0 && serving <= 1000 ? r1(serving) : ''].join('\t')
  // The same product under several codes (sizes, regional labels): the most scanned one stays.
  const key = [name.toLowerCase(), brand.toLowerCase(), Math.round(k), Math.round(p)].join('|')
  const had = best.get(key)
  if (had) n.duplicate++
  if (!had || had.scans < scans) best.set(key, { scans, code, row })
}
const rows = [...best.values()].sort((a, b) => b.scans - a.scans || (a.code < b.code ? -1 : 1))
const head = JSON.stringify({ v: 1, date: new Date().toISOString().slice(0, 10), country, count: rows.length,
  source: 'Open Food Facts', license: 'ODbL 1.0', url: 'https://world.openfoodfacts.org' })
const gz = gzipSync([head, ...rows.map(r => r.row)].join('\n'), { level: 9 })
mkdirSync(new URL('.', out), { recursive: true })
writeFileSync(out, gz)
console.log(n, 'kept', rows.length, (gz.length / 1e6).toFixed(2) + ' MB')
