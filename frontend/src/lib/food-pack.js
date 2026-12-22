// The food catalogue on this device: the everyday foods bundled with the app (USDA, CC0) and the
// file of branded products (Open Food Facts, ODbL) in public/food. Both load the first time they
// are needed and stay out of S: the catalogue is not the user's data, so it is neither synced nor
// in the backups. A diary entry keeps its own copy of the values (lib/food-log.js).
import { hayOf, norm, parseQuery, searchIndex, searchLines } from './food-search.js'

const V = ['k', 'p', 'c', 'f', 'fb', 'su', 'sf', 'sa']

/* ---------- everyday foods ---------- */
let generics = null
export function genericFood(row, lang) {
  const [src, es, en, alias] = row
  const f = { src, n: lang === 'es' ? es : en, usda: en, por: row[12] || {} }
  V.forEach((k, i) => { if (row[4 + i] != null) f[k] = row[4 + i] })
  return { food: f, name: hayOf(f.n), hay: lang === 'es' ? hayOf(es, alias) : hayOf(en) }
}
export async function loadGenerics(lang) {
  if (generics?.lang !== lang) {
    const rows = (await import('./food-generics.js')).default
    const index = rows.map(r => genericFood(r, lang))
    generics = { lang, index, by: new Map(index.map(e => [e.food.src, e.food])) }
  }
  return generics
}

/* ---------- branded products ---------- */
/** One line of the file as a food. */
export function productFood(line) {
  const c = line.split('\t')
  const f = { src: 'o:' + c[0], ean: c[0], n: c[1], por: +c[11] > 0 ? { serv: +c[11] } : {} }
  if (c[2]) f.b = c[2]
  V.forEach((k, i) => { if (c[3 + i] !== '' && c[3 + i] != null) f[k] = +c[3 + i] })
  return f
}

async function gunzip(buf) {
  const b = new Uint8Array(buf)
  // A server or packager may already have unpacked it on the way.
  if (b[0] !== 0x1f || b[1] !== 0x8b) return new TextDecoder().decode(b)
  if (typeof DecompressionStream === 'undefined') throw new Error('unsupported')
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** The unpacked file as { head, lines, hays }, indexed a slice at a time so typing stays fluid. */
export async function indexProducts(txt, pause = () => new Promise(r => setTimeout(r, 0))) {
  const lines = txt.split('\n')
  const head = JSON.parse(lines.shift())
  if (head.v !== 1) throw new Error('version')
  if (lines[lines.length - 1] === '') lines.pop()
  const hays = new Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], a = l.indexOf('\t'), b = l.indexOf('\t', a + 1), c = l.indexOf('\t', b + 1)
    hays[i] = ' ' + norm(l.slice(a + 1, c))
    if (i % 4000 === 3999) await pause()
  }
  return { head, lines, hays }
}

let products = null, loading = null
export function loadProducts() {
  if (products) return Promise.resolve(products)
  loading ||= fetch(import.meta.env.BASE_URL + 'food/products-es.bin')
    .then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer() })
    .then(gunzip).then(t => indexProducts(t))
    .then(p => { products = p; return p })
    .finally(() => { loading = null })   // a failed load is tried again next time
  return loading
}

/** The product with this barcode, or null. UPC-A is an EAN-13 without its leading zero. */
export function productByCode(p, code) {
  const alts = [code, code.length === 12 ? '0' + code : null, code.replace(/^0+(?=\d{12}$)/, '')].filter(Boolean)
  const line = p.lines.find(l => alts.some(a => l.startsWith(a + '\t')))
  return line ? productFood(line) : null
}

export const searchGenerics = (g, q, limit, boost) => searchIndex(g.index, parseQuery(q), limit, boost)
export const searchProducts = (p, q, limit) => searchLines(p.hays, parseQuery(q), limit).map(i => productFood(p.lines[i]))
