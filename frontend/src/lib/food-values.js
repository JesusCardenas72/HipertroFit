// The nutrition values every food carries, whatever it came from, and what can be trusted.
// k kcal · p protein · c carbohydrate (without fibre) · f fat · fb fibre · su sugars ·
// sf saturates · sa salt. On a food they are per 100 g (or ml); on a diary entry, of what was eaten.
export const MACROS = ['k', 'p', 'c', 'f']
export const EXTRAS = ['fb', 'su', 'sf', 'sa']
export const VALUES = [...MACROS, ...EXTRAS]

const num = v => typeof v === 'number' && Number.isFinite(v)

/** kcal the macros add up to (fibre at 2, as European labels count it). */
export const kcalOf = v => 4 * (v.p || 0) + 4 * (v.c || 0) + 9 * (v.f || 0) + 2 * (v.fb || 0)

/**
 * Whether values per 100 g can be true: nothing negative, no more than 100 g of macros in 100 g,
 * no more energy than pure fat, and energy that agrees with the macros within a margin. Alcohol
 * and sweeteners carry energy no macro shows, so the margin is wide; what it catches is
 * kilojoules typed as kcal, values per packet and slipped decimals.
 */
export function plausible(v) {
  if (!MACROS.every(k => num(v[k]) && v[k] >= 0)) return false
  if (v.k > 950 || v.p + v.c + v.f > 105) return false
  const est = 4 * v.p + 4 * v.c + 9 * v.f
  return Math.abs(est - v.k) <= Math.max(40, 0.25 * Math.max(est, v.k))
}
const r2 = x => Math.round(x * 100) / 100

/** The values of `g` grams of a food given per 100 g; unknown ones are left out. */
export function valuesFor(food, g) {
  const out = {}
  for (const k of VALUES) if (num(food[k])) out[k] = k === 'k' ? Math.round(food[k] * g / 100) : r2(food[k] * g / 100)
  return out
}

/** The way back: an entry's values as a food per 100 g (what "eat this again" starts from). */
export function per100(entry) {
  const out = {}
  if (!(entry.g > 0)) return out
  for (const k of VALUES) if (num(entry[k])) out[k] = r2(entry[k] * 100 / entry.g)
  return out
}
