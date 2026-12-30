// A photographed nutrition table → the values per 100 g that a food carries. Pure: the picture is
// taken and turned into words by lib/label-camera.js; here it is decided which number belongs to
// which nutrient. The reader knows nothing of tables (it hands over the names as one block of text
// and the numbers as another), so rows are rebuilt from where each word sits. What comes out is a
// proposal: it fills in a form the user checks against the packet, it is never saved by itself.
import { VALUES, plausible } from './food-values.js'

const flat = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/* ---------------------------- rows ---------------------------- */

/** Words with their position once the picture is turned upright: { t, x0, x1, y, h }. */
function upright(words) {
  const ws = words.filter(w => w?.t && w.p?.length === 8).map(({ t, p }) => ({
    t, dx: p[2] - p[0], dy: p[3] - p[1],
    cx: (p[0] + p[2] + p[4] + p[6]) / 4, cy: (p[1] + p[3] + p[5] + p[7]) / 4,
    w: Math.hypot(p[2] - p[0], p[3] - p[1]), h: Math.hypot(p[6] - p[0], p[7] - p[1]),
  }))
  // The direction the text runs in; long words count for more, a lone digit says little.
  const a = Math.atan2(ws.reduce((s, w) => s + w.dy * w.w, 0), ws.reduce((s, w) => s + w.dx * w.w, 0))
  const cos = Math.cos(a), sin = Math.sin(a)
  return ws.map(w => {
    const x = w.cx * cos + w.cy * sin
    return { t: w.t, x0: x - w.w / 2, x1: x + w.w / 2, y: w.cy * cos - w.cx * sin, h: w.h }
  })
}

/** The rows of the table, top to bottom, each from left to right. A word follows the row whose last
 *  word is level with it, so a line that bends round a jar still holds together. */
function rowsOf(words) {
  const rows = []
  for (const w of upright(words).sort((a, b) => a.x0 - b.x0)) {
    let best = null, off = Infinity
    for (const r of rows) {
      const last = r[r.length - 1]
      const d = Math.abs(last.y - w.y)
      if (d < off && d < 0.55 * Math.max(last.h, w.h) && w.x0 > last.x1 - 0.5 * w.h) { best = r; off = d }
    }
    if (best) best.push(w); else rows.push([w])
  }
  const level = r => r.reduce((s, w) => s + w.y, 0) / r.length
  return rows.sort((a, b) => level(a) - level(b)).map(clean)
}

// What the reader takes for something else inside a number: O for 0, l for 1, 9 for g.
function clean(row) {
  const out = []
  for (const w of row) {
    let s = flat(w.t)
    if (/\d/.test(s) || /^[<(]?o([.,]|\s?g\b)/.test(s)) s = s.replace(/o(?=[\d.,]|\s?g\b)|(?<=[\d.,])o/g, '0').replace(/(?<=[\d.,])[li|](?![a-z])|\b[li|](?=[\d.,])/g, '1')
    const prev = out[out.length - 1]
    if (s === '9' && prev && /\d$/.test(prev.s) && w.x0 - prev.x1 < 0.7 * w.h) s = 'g'
    out.push({ ...w, s })
  }
  return out
}

/* ---------------------------- names ---------------------------- */

// In the languages found on packets sold in Spain. The first that matches at a place wins, so what
// must not be mistaken for a nutrient goes first ('skip': its numbers belong to nobody).
const NAMES = [
  ['skip', /\w*insatur\w*|unsatur\w*|\w*ungesatt\w*|\btrans( fat)?\b|polialcohol\w*|poliol\w*|polyol\w*|almidon\w*|amido\b|amidon\b|starch|starke|anadid\w*|added|vitamin\w*|calci\w*|hierro|\biron\b|magnesi\w*|potasi\w*|potassi\w*|fosfor\w*|colesterol\w*|cholesterol\w*|ingesta\w* de referencia|reference intake|apports? de reference|adult\w*/],
  ['sf', /saturad\w*|saturat\w*( fat)?|satures?\b|saturi\b|gesattigt\w*|verzadigd\w*/],
  ['su', /azucar\w*|acucar\w*|sugar\w*|sucres?\b|zucker\w*|zuccher\w*|suiker\w*/],
  ['fb', /fibr\w*|fiber\w*|ballaststoff\w*|vezel\w*/],
  ['p', /protei\w*|eiwei\w*|eiwit\w*/],
  ['na', /sodio\b|sodium\b|natrium\b/],
  ['c', /hidratos|carbono|\w*carbohidrat\w*|carbohydrat\w*|carboidrat\w*|glucid\w*|kohlenhydrat\w*|koolhydrat\w*|\bcarbs?\b/],
  ['f', /grasas?\b|\bfat\b|lipid\w*|matieres? grasses?|gorduras?\b|grassi\b|\bfett\b|\bvet(ten)?\b/],
  ['sa', /\bsal\b|\bsalt\b|\bsel\b|\bsalz\b|\bsale\b|\bzout\b/],
  ['k', /energ\w*|calori\w*|brennwert/],
]
const NAME = new RegExp(NAMES.map(([, re]) => `(${re.source.replace(/\((?!\?)/g, '(?:')})`).join('|'), 'g')
const NUMBER = /(\d+(?: ?[.,] ?\d+)?)\s*(k\s?ca[li1|]?|k\s?[j)]|mg|[µu]g|mcg|g|ml|%)?/g
const KCAL = /^k\s?ca/, KJ = /^k\s?[j)]/

/** Names and numbers of a row in reading order: { key, i } and { v, u, raw, x, i }. */
function partsOf(row) {
  let text = ''
  const at = []
  for (const w of row) {
    at.push({ i: text.length, w })
    text += w.s + ' '
  }
  const xOf = i => {
    const { i: from, w } = at.findLast(a => a.i <= i)
    return w.x0 + (w.x1 - w.x0) * Math.min(1, (i - from) / w.s.length)
  }
  const out = []
  for (const m of text.matchAll(NAME)) out.push({ key: NAMES[m.slice(1).findIndex(Boolean)][0], i: m.index, end: m.index + m[0].length })
  // "1 046 kJ": the space only parts thousands when energy follows.
  const spaced = text.replace(/\b(\d) (\d{3})(?=\s*k\s?[j)])/g, '$1.$2')
  for (const m of spaced.matchAll(NUMBER)) {
    if (out.some(o => m.index >= o.i && m.index < o.end)) continue   // the 12 of "vitamina12"
    const raw = m[1].replace(/ /g, '').replace(',', '.')
    out.push({ v: +raw, raw, u: (m[2] || '').replace(/\s/g, ''), x: (xOf(m.index) + xOf(m.index + m[1].length)) / 2, i: m.index })
  }
  return { text, parts: out.sort((a, b) => a.i - b.i) }
}

/* ---------------------------- columns ---------------------------- */

const SERVING = /(?:porcion|racion|porcao|dose|portion|serving|unidad|envase|barrita|vaso)[^%]{0,30}?(?<![\d.,])(\d+(?:[.,]\d+)?)\s?(?:g|ml|9)\b/g

/** What the columns are per: where "100 g" stands, and the weight of a serving when it is given. */
function columnsOf(rows) {
  const heads = [], text = rows.map(r => r.text).join(' ')
  let serv = null
  for (const m of text.matchAll(SERVING)) {
    const g = parseFloat(m[1].replace(',', '.'))
    if (g !== 100 && g > 0 && g <= 1000) { serv = g; break }
  }
  for (const r of rows) {
    for (const p of r.parts) if (p.v === 100 && /^(g|ml)$/.test(p.u)) heads.push(p.x)
    // "100 9" and "1009" are what a small "100 g" is often read as.
    for (const p of r.parts) if (!p.u && p.raw === '1009') heads.push(p.x)
  }
  return { heads, serv }
}

/* ---------------------------- values ---------------------------- */

const near = (list, x) => x == null ? list[0] : list.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a)

/** kcal among the numbers of the energy row(s), which print kJ too, in either order. */
function energyOf(nums, x) {
  const ns = nums.filter(n => n.u !== '%').map(n => ({ ...n, v: /^\d{1,2}\.\d{3}$/.test(n.raw) ? +n.raw.replace('.', '') : n.v }))
  // The two units give each other away: a kcal is 4.184 kJ.
  const pairs = ns.filter(b => !KJ.test(b.u) && b.v >= 10 && ns.some(a => a !== b && !KCAL.test(a.u) && a.v / b.v > 4.08 && a.v / b.v < 4.28))
  if (pairs.length) return near(pairs, x).v
  const kcal = ns.filter(n => KCAL.test(n.u))
  if (kcal.length) return near(kcal, x).v
  const kj = ns.filter(n => KJ.test(n.u))
  if (kj.length) return Math.round(near(kj, x).v / 4.184)
  const bare = ns.filter(n => !n.u && n.v <= 950)
  return bare.length ? near(bare, x).v : null
}

const r2 = x => Math.round(x * 100) / 100
const MACRO = ['p', 'c', 'f']

/** Without its last 9 when that can be the "g" misread: 129 → 12, 0.59 → 0.5. */
const less9 = n => !n.u && /\d9$/.test(n.raw) ? +n.raw.slice(0, -1) : null

/**
 * The values of a label: { values, per, serv, doubt }, or null when no table could be made out.
 * `values` are per 100 g and hold only what was read. `per`: '100' when the label says so,
 * 'serving' when they had to be worked out from a serving of `serv` grams, null when it does not
 * say. `doubt`: the numbers contradict each other, so one of them is probably misread.
 */
export function readLabel(words) {
  const rows = rowsOf(words || []).map(partsOf)
  const found = {}, heading = []
  let open = null   // the nutrient the next numbers belong to
  for (const r of rows) {
    // A name keeps waiting for its number on the next line (long names wrap), and energy prints
    // its second unit there.
    const units = r.parts.some(p => KCAL.test(p.u) || KJ.test(p.u))
    if (!(open && (!open.nums.length || (open.key === 'k' && units)))) open = null
    const own = r.parts.some(p => p.key)
    if (!own && !open) heading.push(r)
    // A heading between a name and its numbers ("Energy" · "per 100 g") is not its value.
    else if (!own && r.parts.some(p => p.v === 100 && /^(g|ml)$/.test(p.u)) && !units) { heading.push(r); continue }
    const named = new Set(r.parts.filter(p => p.key && p.key !== 'skip').map(p => p.key)).size
    for (const p of r.parts) {
      if (p.key) {
        if (open?.key === p.key) continue   // "hidratos de carbono", "Grasas / Fat / Lípidos"
        // Read before with its numbers: what comes now is a footnote or the same in other words.
        open = { key: found[p.key] ? 'skip' : p.key, nums: [], line: named > 1 }
        if (open.key !== 'skip') found[open.key] = open
      } else if (open) open.nums.push(p)
    }
    for (const k of Object.keys(found)) if (!found[k].nums.length && found[k] !== open) delete found[k]
  }
  for (const k of Object.keys(found)) if (!found[k].nums.length) delete found[k]

  // "Información nutricional por 100 g" and the energy in one line leave the heading in that row.
  const { heads, serv } = columnsOf([...heading, ...rows.filter(r => !heading.includes(r) && r.parts.some(p => p.key === 'k'))])
  const xs = Object.values(found).filter(f => !f.line).flatMap(f => f.nums.map(n => n.x))
  const wide = xs.length ? 0.15 * (Math.max(...xs) - Math.min(...xs)) : 0
  // A title says "per 100 g" too, on the left: only what stands over the numbers is a column.
  const x = heads.filter(h => h >= Math.min(...xs) - wide && h <= Math.max(...xs) + wide).sort((a, b) => a - b)[0]

  const picked = {}
  for (const [key, f] of Object.entries(found)) {
    if (key === 'k') continue
    const ns = f.nums.filter(n => /^(g|mg|)$/.test(n.u))
    if (ns.length) picked[key] = near(ns, f.line ? null : x)
  }
  const values = {}
  const k = found.k ? energyOf(found.k.nums.filter(n => !/^(g|ml)$/.test(n.u)), found.k.line ? null : x) : energyAlone(rows, x)
  if (k != null) values.k = k
  const withUnit = Object.values(picked).filter(n => n.u).length
  for (const [key, n] of Object.entries(picked)) {
    const short = less9(n)
    // Nobody prints "0,59 g" of fat in a table where every other figure carries its g.
    const cut = short != null && (n.v > 100 || (/\.\d9$/.test(n.raw) && withUnit * 2 > Object.keys(picked).length))
    values[key] = (cut ? short : n.v) / (n.u === 'mg' ? 1000 : 1)
  }
  // American labels give the sodium; the salt is what the app keeps.
  if (values.sa == null && values.na != null) values.sa = values.na * 2.5
  delete values.na
  if (!MACRO.some(m => values[m] != null)) return null

  // A lone "59" may be 5 g or 59: the calories tell, when only one reading agrees with them.
  if (complete(values) && !plausible(values)) {
    const alt = MACRO.filter(m => less9(picked[m]) != null)
    let best = null
    for (let bits = 1; bits < 1 << alt.length; bits++) {
      const v = { ...values }
      alt.forEach((m, i) => { if (bits & 1 << i) v[m] = less9(picked[m]) })
      const off = Math.abs(4 * v.p + 4 * v.c + 9 * v.f - v.k)
      if (plausible(v) && (!best || off < best.off)) best = { v, off }
    }
    if (best) Object.assign(values, best.v)
  }

  const per = heads.length ? '100' : serv ? 'serving' : null
  const by = per === 'serving' ? 100 / serv : 1
  // Carbohydrate already leaves the fibre out on European labels, not on American ones.
  if (/total (carb|fat)/.test(rows.map(r => r.text).join(' ')) && values.c != null && values.fb != null) values.c = Math.max(0, values.c - values.fb)
  const out = {}
  for (const v of VALUES) {
    if (values[v] == null) continue
    const n = values[v] * by
    if (n <= (v === 'k' ? 950 : 100)) out[v] = v === 'k' ? Math.round(n) : r2(n)
  }
  const doubt = (complete(out) && !plausible(out)) || out.sf > out.f || out.su > out.c
  return { values: out, per, serv, doubt }
}

const complete = v => ['k', ...MACRO].every(m => v[m] != null)

/** The kcal of a table whose word for energy was not legible. */
function energyAlone(rows, x) {
  const r = rows.find(r => !r.parts.some(p => p.key === 'skip') && r.parts.some(p => KCAL.test(p.u) && p.v > 0 && p.v <= 950))
  return r ? energyOf(r.parts.filter(p => p.v != null && !/^(g|ml)$/.test(p.u)), x) : null
}
