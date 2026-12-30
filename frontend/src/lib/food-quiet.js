// The diary without figures (S.nutrition.quiet): the same records, shown as meals, protein in words
// and the trend, with no calories, grams of macros or percentages. For people whom counting does no
// good, or who are done with it. Nothing is lost: what is logged keeps its values, so switching it
// off brings every figure back.
//
// Pure functions over the state.
import { mealsOf } from './food-log.js'
import { mealProtein } from './nutrition-metrics.js'
import { targets } from './nutrition-math.js'

export const quiet = S => S?.nutrition?.quiet === true
/** On a store draft. */
export const setQuiet = (s, on) => {
  const { quiet: _, ...n } = s.nutrition || {}
  s.nutrition = on ? { ...n, quiet: true } : n
}

/** The measures that can be told in words (lib/nutrition-metrics.js); the choice made with figures stays saved. */
export const QUIET_METRICS = ['pace', 'protein', 'meals', 'fibre']

/** Whether a food is worth calling a source of protein: a fifth of its energy, as "high protein"
 *  means on an EU label (Regulation 1924/2006), and 3 g in 100 g, or lettuce would be one. `v`
 *  holds the values of `g` grams; without a weight (a quick add), 10 g in all. */
export function proteinRich(v, g) {
  const p = v?.p || 0
  return p > 0 && p * 4 >= 0.2 * (v.k || 0) && (g > 0 ? p / g * 100 >= 3 : p >= 10)
}

/** Whether a meal brings the protein that counts as a full serving. null without a body weight. */
export const mealHasProtein = (S, sum, year) => { const per = mealProtein(S, year); return per ? sum.p >= per : null }

/** How the day's protein is going: 'none' | 'start' | 'half' | 'near' | 'done', or null with no target. */
export function proteinState(p, target) {
  if (!(target > 0)) return null
  const x = (p || 0) / target
  return x >= 0.9 ? 'done' : x >= 0.65 ? 'near' : x >= 0.35 ? 'half' : x > 0 ? 'start' : 'none'
}

export const SIZES = { small: 0.6, normal: 1, large: 1.5 }
// What each meal usually is of the day, for whoever has not set it in the targets.
const PART = { breakfast: 25, lunch: 35, snack: 10, dinner: 30 }

/** A meal told by its size, with no figures asked: { k, p, c, f } from the user's own targets (or a
 *  plain 2000 kcal day). It is stored so that the diary and what is worked out from it do not read
 *  the meal as a fast. */
export function estimate(S, { meal, size = 'normal', protein = true }, year = new Date().getFullYear()) {
  const T = targets(S, year), day = T?.k || 2000, dayP = T?.p || day * 0.2 / 4
  const l = mealsOf(S), m = l.find(x => x.id === meal)
  const part = (m?.pct > 0 ? m.pct : PART[meal] || 100 / l.length) / 100
  const k = Math.round(day * part * (SIZES[size] || 1) / 10) * 10
  const usual = dayP * part * (SIZES[size] || 1)
  // Said to have protein, it has a full serving, however small the meal, as far as its energy goes.
  const p = Math.round(Math.min(k * 0.6 / 4, protein ? Math.max(usual, mealProtein(S, year) || 20) : usual * 0.4))
  const rest = k - p * 4
  return { k, p, c: Math.round(rest * 0.6 / 4), f: Math.round(rest * 0.4 / 9) }
}
