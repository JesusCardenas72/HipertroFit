// Daily energy and macro targets. An estimate to start from, not medical advice.
//
// Energy expenditure: Institute of Medicine 2005, Dietary Reference Intakes (doi 10.17226/10490),
// the equations for adults of 19 and over. Gaining: Iraki et al. 2019 (0.25–0.5 % of body weight a
// week, protein 1.6–2.2 g/kg, fat 0.5–1.5 g/kg). Losing: Helms et al. 2014 (0.5–1 % a week, protein
// 2.3–3.1 g per kg of *lean* mass, which is about 2–2.6 g/kg of body weight at 15 % fat).
//
// Training energy is never added on top of an activity level, which already counts it. With
// S.nutrition.burn === 'tracked' the level is left out: an inactive day, plus the day's own steps
// and weight sessions (lib/activity.js).
import { activityOf, averageActivity, tracked } from './activity.js'
import { todayISO } from './format.js'

export const KCAL_PER_KG = 7700

export const ACTIVITY = ['sedentary', 'low', 'active', 'very']
// The physical-activity coefficient of each level, by the equation's sex.
const PA = {
  male: { sedentary: 1, low: 1.12, active: 1.27, very: 1.54 },
  female: { sedentary: 1, low: 1.14, active: 1.27, very: 1.45 },
}
export const GOALS = ['lose', 'keep', 'gain']
/** Per goal: weekly change in % of body weight (default and range) and default protein g/kg. */
export const GOAL_DEFAULTS = {
  lose: { rate: 0.5, min: 0.25, max: 1, protein: 2.2 },
  keep: { rate: 0, min: 0, max: 0, protein: 1.8 },
  gain: { rate: 0.25, min: 0.1, max: 0.5, protein: 1.8 },
}
export const PROTEIN_RANGE = [1.2, 3]
export const FAT_RANGE = [0.5, 1.5]
export const DEFAULT_FAT = 0.9
export const FLOOR = { male: 1500, female: 1200 }

/** Total daily expenditure, kcal. */
export function tdee({ sex, age, kg, cm, activity }) {
  const s = sex === 'female' ? 'female' : 'male'
  const pa = PA[s][activity] || PA[s].low
  const m = cm / 100
  return Math.round(s === 'male'
    ? 864 - 9.72 * age + pa * (14.2 * kg + 503 * m)
    : 387 - 7.31 * age + pa * (10.9 * kg + 660.7 * m))
}

export const latestKg = S => {
  const l = S.bodyweight || []
  let last = null
  for (const b of l) if (b.w > 0 && (!last || b.d > last.d)) last = b
  if (!last) return null
  return S.unit === 'lb' ? last.w * 0.45359237 : last.w
}

export const sexOf = S => {
  const x = S.nutrition?.sex
  return x === 'female' || x === 'male' ? x : S.body === 'female' ? 'female' : 'male'
}

export const bmiOf = pr => pr.kg / (pr.cm / 100) ** 2
/** Why nobody should eat less than they spend with this profile: 'minor', 'lowBmi' or null. */
export const noDeficit = pr => (pr.age < 18 ? 'minor' : bmiOf(pr) < 18.5 ? 'lowBmi' : null)
/** From here on, grams per kg of the whole body weight ask for more protein and fat than anyone
 *  needs: the targets sheet offers the adjusted weight instead. */
export const BMI_ADJUST = 30

/** The profile complete enough to calculate with, or null. */
export function profileOf(S, year = new Date().getFullYear()) {
  const n = S.nutrition || {}
  const kg = latestKg(S)
  const age = n.birthYear ? year - n.birthYear : null
  if (!(kg >= 30 && kg <= 350) || !(n.heightCm >= 120 && n.heightCm <= 230) || !(age >= 10 && age <= 110)) return null
  return { sex: sexOf(S), age, kg, cm: n.heightCm, activity: ACTIVITY.includes(n.activity) ? n.activity : 'low' }
}

/** The weight protein and fat are counted per kg of: the scale's, or with S.nutrition.perKgOf
 *  'adjusted' the adjusted weight used in dietetics, the weight at a BMI of 25 plus a quarter of
 *  what is above it. */
export function macroKg(S, year) {
  const kg = latestKg(S)
  const pr = S.nutrition?.perKgOf === 'adjusted' ? profileOf(S, year) : null
  if (!pr) return kg
  const ref = 25 * (pr.cm / 100) ** 2
  return kg > ref ? ref + (kg - ref) / 4 : kg
}

/** The expenditure in use: the one learned from the user's own data (lib/expenditure.js), else the
 *  formula's. With the movement tracked it is that of day `iso`, or of an average day without one.
 *  null without a complete profile. */
export function currentTdee(S, year, iso, today = todayISO()) {
  const pr = profileOf(S, year)
  if (!pr) return null
  const l = S.nutrition?.learned
  if (!tracked(S)) return l?.k > 0 ? l.k : tdee(pr)
  // Learned is the whole average day, with what movement added to it then (act).
  const base = l?.k > 0 && l.act >= 0 ? l.k - l.act : tdee({ ...pr, activity: 'sedentary' })
  return base + (iso ? activityOf(S, iso, pr, today).k : averageActivity(S, pr, today))
}

/**
 * The day's targets: { k, p, c, f, tdee, notes } or null when there is nothing to go on.
 * notes: 'minor' and 'lowBmi' — a deficit was asked for and is not calculated; 'floor' — very low
 * energy; 'noCarbs' — protein and fat already take all of it.
 * A kcal figure typed by hand (kcalOverride) wins, and is enough without a height or an age.
 */
export function targets(S, year, iso, today) {
  const n = S.nutrition || {}
  const pr = profileOf(S, year)
  const kg = latestKg(S)
  const notes = []
  let goal = GOALS.includes(n.goal) ? n.goal : 'keep'
  const no = pr && goal === 'lose' && noDeficit(pr)
  if (no) { goal = 'keep'; notes.push(no) }
  const def = GOAL_DEFAULTS[goal]
  const base = currentTdee(S, year, iso, today)
  let k = null
  if (n.kcalOverride > 0) k = Math.round(n.kcalOverride)
  else if (pr) {
    const rate = goal === 'keep' ? 0 : Math.min(def.max, Math.max(def.min, n.rate > 0 ? n.rate : def.rate))
    const daily = rate / 100 * pr.kg * KCAL_PER_KG / 7
    k = Math.round((base + (goal === 'lose' ? -daily : daily)) / 10) * 10
  }
  if (!k) return null
  if (k < FLOOR[sexOf(S)]) notes.push('floor')
  if (!kg) return { k, p: null, c: null, f: null, tdee: base, goal, notes }
  const per = macroKg(S, year)
  const p = Math.round((n.proteinPerKg > 0 ? n.proteinPerKg : def.protein) * per)
  const f = Math.round((n.fatPerKg > 0 ? n.fatPerKg : DEFAULT_FAT) * per)
  const left = k - 4 * p - 9 * f
  if (left < 0) notes.push('noCarbs')
  return { k, p, c: Math.max(0, Math.round(left / 4)), f, tdee: base, goal, notes }
}
