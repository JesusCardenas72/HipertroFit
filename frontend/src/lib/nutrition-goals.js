// Saving the nutrition targets one part at a time (sheets-goals.jsx): each sheet sends only what it
// changed, and what follows from it is decided here. Also which of the three views of the module is
// used, S.nutrition.layout. On a store draft.
import { heldTargets } from './calorie-bank.js'
import { BREAK_KEYS } from './diet-break.js'
import { acceptProposal } from './expenditure.js'
import { MEAL_NAME } from './food-log.js'
import { sexOf } from './nutrition-math.js'
import { todayISO } from './format.js'

/** What the targets hold before anyone has said anything. */
export const goalBase = S => ({ sex: sexOf(S), activity: 'low', goal: 'keep', ...(S.nutrition || {}) })

/** `n` with the changes of `patch`; a null, or an emptied field, takes the key out. */
export function withPatch(n, patch) {
  const out = { ...n }
  for (const [k, v] of Object.entries(patch)) if (v == null || v === '') delete out[k]; else out[k] = v
  return out
}

// A learned expenditure belongs to the life it was measured in.
const LIFE = ['burn', 'effort', 'activity', 'sex', 'birthYear', 'heightCm']
// What moves the calories of a day: the days gone by keep the ones they had (lib/calorie-bank.js).
const CALORIES = [...LIFE, 'goal', 'rate', 'kcalOverride', 'split', 'learned']

export function saveGoals(s, patch, today = todayISO()) {
  const was = goalBase(s), fresh = !s.nutrition
  // The breaks have their own sheet and save on their own.
  const out = withPatch(was, Object.fromEntries(Object.entries(patch).filter(([k]) => !BREAK_KEYS.includes(k))))
  if (patch.meals) {
    out.meals = patch.meals.map(m => m.n?.trim() ? { ...m, n: m.n.trim() } : { id: m.id, ...(m.pct > 0 ? { pct: m.pct } : {}) }).filter(m => m.n || MEAL_NAME[m.id])
    if (!out.meals.length) delete out.meals
  }
  if (LIFE.some(k => was[k] !== out[k])) delete out.learned
  // A new goal's first week is mostly water.
  if (!fresh && was.goal !== out.goal) out.since = today
  // Breaks still to come were for the diet that is being left.
  if (out.goal !== 'lose' && out.breaks) out.breaks = out.breaks.filter(b => b.from <= today)
  if (!out.bank) delete out.bankHeld
  else if (was.bank && CALORIES.some(k => was[k] !== out[k])) out.bankHeld = heldTargets(s, today)
  s.nutrition = out
}

/** The expenditure proposed (lib/expenditure.js), taken as the user's own. */
export function acceptExpenditure(s, p, today = todayISO()) {
  if (s.nutrition.bank) s.nutrition = { ...s.nutrition, bankHeld: heldTargets(s, today) }
  acceptProposal(s, p, today)
}

/* ---------- which view ---------- */
/** a: the day as a list. b: four sections. c: the day on one screen. */
export const LAYOUTS = ['a', 'b', 'c']
export const layoutOf = S => (LAYOUTS.includes(S.nutrition?.layout) ? S.nutrition.layout : 'a')
export const setLayout = (s, v) => { s.nutrition = { ...(s.nutrition || {}), layout: v } }
