// Daily energy and macro targets. An estimate to start from, not medical advice.
//
// Energy expenditure: Institute of Medicine 2005, Dietary Reference Intakes (doi 10.17226/10490),
// the equations for adults of 19 and over. Gaining: Iraki et al. 2019 (0.25–0.5 % of body weight a
// week, protein 1.6–2.2 g/kg, fat 0.5–1.5 g/kg). Losing: Helms et al. 2014 (0.5–1 % a week, protein
// 2.3–3.1 g per kg of *lean* mass, which is about 2–2.6 g/kg of body weight at 15 % fat).
//
// Training energy is never added on top: the activity level already counts it.
const KCAL_PER_KG = 7700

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
const FLOOR = { male: 1500, female: 1200 }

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

/** The profile complete enough to calculate with, or null. */
export function profileOf(S, year = new Date().getFullYear()) {
  const n = S.nutrition || {}
  const kg = latestKg(S)
  const age = n.birthYear ? year - n.birthYear : null
  if (!(kg >= 30 && kg <= 350) || !(n.heightCm >= 120 && n.heightCm <= 230) || !(age >= 10 && age <= 110)) return null
  return { sex: n.sex === 'female' || n.sex === 'male' ? n.sex : S.body === 'female' ? 'female' : 'male',
    age, kg, cm: n.heightCm, activity: ACTIVITY.includes(n.activity) ? n.activity : 'low' }
}

/**
 * The day's targets: { k, p, c, f, tdee, notes } or null when there is nothing to go on.
 * notes: 'minor' and 'lowBmi' — a deficit was asked for and is not calculated; 'floor' — very low
 * energy; 'noCarbs' — protein and fat already take all of it.
 * A kcal figure typed by hand (kcalOverride) wins, and is enough without a height or an age.
 */
export function targets(S, year) {
  const n = S.nutrition || {}
  const pr = profileOf(S, year)
  const kg = latestKg(S)
  const notes = []
  let goal = GOALS.includes(n.goal) ? n.goal : 'keep'
  if (pr && goal === 'lose') {
    if (pr.age < 18) { goal = 'keep'; notes.push('minor') }
    else if (pr.kg / (pr.cm / 100) ** 2 < 18.5) { goal = 'keep'; notes.push('lowBmi') }
  }
  const def = GOAL_DEFAULTS[goal]
  const base = pr ? tdee(pr) : null
  let k = null
  if (n.kcalOverride > 0) k = Math.round(n.kcalOverride)
  else if (pr) {
    const rate = goal === 'keep' ? 0 : Math.min(def.max, Math.max(def.min, n.rate > 0 ? n.rate : def.rate))
    const daily = rate / 100 * pr.kg * KCAL_PER_KG / 7
    k = Math.round((base + (goal === 'lose' ? -daily : daily)) / 10) * 10
  }
  if (!k) return null
  const sex = pr?.sex || (n.sex === 'female' || (!n.sex && S.body === 'female') ? 'female' : 'male')
  if (k < FLOOR[sex]) notes.push('floor')
  if (!kg) return { k, p: null, c: null, f: null, tdee: base, goal, notes }
  const p = Math.round((n.proteinPerKg > 0 ? n.proteinPerKg : def.protein) * kg)
  const f = Math.round((n.fatPerKg > 0 ? n.fatPerKg : DEFAULT_FAT) * kg)
  const left = k - 4 * p - 9 * f
  if (left < 0) notes.push('noCarbs')
  return { k, p, c: Math.max(0, Math.round(left / 4)), f, tdee: base, goal, notes }
}
