// Searching foods by name: what counts as a match and what comes first. Pure — the catalogue
// itself comes from lib/food-pack.js. Order: the user's own foods, what they ate lately, the
// everyday (USDA) foods, and then branded products, already sorted by how often they are scanned.

export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9%\u0370-\uffff]+/g, ' ').trim()

const STOP = new Set('de del la el los las a al con y en the of with and un una'.split(' '))

// The start a word shares with its plural, so "huevos" finds "huevo" and the other way round.
// A word may have two (nuez / nueces), hence the list.
function stems(w) {
  if (w.length < 4) return [w]
  if (w.endsWith('ces')) return [w.slice(0, -3) + 'z', w.slice(0, -1)]
  if (w.endsWith('z')) return [w, w.slice(0, -1) + 'ce']
  if (/[lrnd]es$/.test(w)) return [w.slice(0, -2)]
  if (w.endsWith('s')) return [w.slice(0, -1)]
  return [w]
}

/** The query as a list of words, each with the beginnings that count as that word. */
export function parseQuery(q) {
  const words = norm(q).split(' ').filter(Boolean)
  const kept = words.filter(w => !STOP.has(w))
  return (kept.length ? kept : words).map(stems)
}

const has = (hay, alts) => alts.some(a => hay.includes(' ' + a))

/** Whether every word of the query begins some word of `hay` (normalised, with a leading space). */
export const matches = (hay, words) => words.every(alts => has(hay, alts))

// How good a match is, higher first: the query's first word opening the name, words found in the
// name rather than in its synonyms, and short names over long ones ("Arroz blanco" over "Batido
// con sabor a arroz con leche"). `per` is how many letters cost a point.
function score(name, words, per = 8) {
  let s = 0
  words.forEach((alts, i) => {
    if (has(name, alts)) s += 10
    if (alts.some(a => name.startsWith(' ' + a))) s += i === 0 ? 12 : 6
    if (alts.some(a => (name + ' ').includes(' ' + a + ' ') || (name + ' ').includes(' ' + a + 's '))) s += 4
  })
  return s - Math.min(12, Math.floor(name.length / per))
}

export const hayOf = (...parts) => ' ' + parts.map(norm).filter(Boolean).join(' ')

/**
 * Ranked matches from a list of { food, name, hay } (name and hay as hayOf gives them). The lists
 * searched this way are already in a sensible order (the plain food before its variants), so length
 * barely counts, a name that is just the query goes first, a dish ("arroz con leche") after the food, and ties keep the list's order.
 */
export function searchIndex(index, words, limit = 40, boost = null) {
  if (!words.length) return []
  const out = []
  const just = name => words.some(alts => alts.some(a => name === ' ' + a || name === ' ' + a + 's')) ? 3 : 0
  for (let i = 0; i < index.length; i++) {
    const e = index[i]
    if (matches(e.hay, words)) out.push([score(e.name, words, 24) + just(e.name) - (/ (con|with) /.test(e.name) ? 2 : 0) + (boost ? boost(e.food) : 0), i])
  }
  return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, limit).map(x => index[x[1]].food)
}

/**
 * Matches among the products, given one normalised string per product, most scanned first.
 * Only the first `pool` hits are scored: past those nobody scrolls, and a word like "pan" has
 * thousands. Returns positions in the list.
 */
export function searchLines(hays, words, limit = 40, pool = 400) {
  if (!words.length) return []
  const hit = []
  for (let i = 0; i < hays.length && hit.length < pool; i++) if (matches(hays[i], words)) hit.push(i)
  return hit.map((i, rank) => [score(hays[i], words) - rank / 12, i])
    .sort((a, b) => b[0] - a[0]).slice(0, limit).map(x => x[1])
}

/** Own → recent → everyday → products, each food once. */
export function mergeResults(groups, limit = 60) {
  const seen = new Set(), out = []
  for (const g of groups) for (const f of g) {
    if (seen.has(f.src)) continue
    seen.add(f.src)
    out.push(f)
    if (out.length >= limit) return out
  }
  return out
}

/** A typed barcode (EAN-8, UPC-A, EAN-13, ITF-14), or null. */
export function asBarcode(q) {
  const s = String(q || '').replace(/[\s-]/g, '')
  return /^(\d{8}|\d{12,14})$/.test(s) ? s : null
}
