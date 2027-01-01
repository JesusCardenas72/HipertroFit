// The day's movement, counted apart from the activity level (S.nutrition.burn === 'tracked'): the
// steps, S.steps = { 'YYYY-MM-DD': n }, typed or taken from the phone (lib/phone-steps.js), and the
// weight sessions logged here.
// Both are NET energy, on top of an inactive day's expenditure, so nothing is counted twice.
//
// Walking: about 0.5 kcal per kg and km above resting, with a step of 0.414 × height.
// Lifting: MET values of the Compendium of Physical Activities (3.5 multiple exercises, 5 squats and
// compounds, 6 vigorous), minus the 1 MET spent anyway, over the whole session, rests included.
// Both are estimates; lib/expenditure.js corrects the total with the scale.
import { shiftDay } from './food-log.js'

/** Steps an inactive day already has: they are inside the base expenditure. */
export const BASE_STEPS = 2500
export const MAX_STEPS = 100000
export const EFFORT = { light: 3.5, moderate: 5, hard: 6 }
export const WINDOW = 28
const MIN_WINDOW = 7
const MIN_PER_SET = 2.5      // a session without a clock
const MAX_PER_SET = 4        // more is a session left open
const MIN_CAP = 10

export const tracked = S => S?.nutrition?.burn === 'tracked'
export const stepsOf = (S, d) => S.steps?.[d] ?? null

/** Steps typed by hand: from then on the phone leaves that day alone, until the field is emptied. */
export function setSteps(s, d, n) {
  if (s.stepsAuto?.[d]) { const { [d]: _, ...auto } = s.stepsAuto; s.stepsAuto = auto }
  const { [d]: _, ...rest } = s.steps || {}
  s.steps = n > 0 ? { ...rest, [d]: Math.min(MAX_STEPS, Math.round(n)) } : rest
}

export const stepsKcal = (steps, kg, cm) =>
  Math.round(Math.max(0, steps - BASE_STEPS) * (cm * 0.414 / 100000) * kg * 0.5)

/** Minutes a finished session counts for. */
export function sessionMinutes(w) {
  const sets = (w.entries || []).reduce((n, e) => n + (e.sets || []).filter(x => x.done).length, 0)
  if (!sets) return 0
  const clock = w.end > w.start && w.start ? (w.end - w.start) / 60000 : null
  return Math.round(clock == null ? sets * MIN_PER_SET : Math.min(clock, Math.max(MIN_CAP, sets * MAX_PER_SET)))
}

export function lifting(S, d, kg) {
  const min = (S.workouts || []).filter(w => w.d === d).reduce((n, w) => n + sessionMinutes(w), 0)
  const met = EFFORT[S.nutrition?.effort] || EFFORT.moderate
  return { min, k: Math.round((met - 1) * kg * min / 60) }
}

/** The average of the days before `today` that have steps written down, or null. */
export function usualSteps(S, today) {
  const from = shiftDay(today, -WINDOW)
  const l = Object.entries(S.steps || {}).filter(([d, n]) => d >= from && d < today && n > 0)
  return l.length ? Math.round(l.reduce((a, [, n]) => a + n, 0) / l.length) : null
}

/**
 * What day `d` adds: { steps, assumed, stepsKcal, min, liftKcal, k }. A day without steps written
 * down takes the usual ones (assumed: true), so the morning's target is not an inactive day's. So
 * does today while the phone is still counting and has not got to them.
 */
export function activityOf(S, d, { kg, cm }, today) {
  const own = stepsOf(S, d), usual = usualSteps(S, d < today ? d : today) ?? 0
  const assumed = own == null ? usual > 0 : d === today && !!S.stepsAuto?.[d] && usual > own
  const steps = assumed ? usual : own ?? 0
  const walk = stepsKcal(steps, kg, cm), lift = lifting(S, d, kg)
  return { steps, assumed, stepsKcal: walk, min: lift.min, liftKcal: lift.k, k: walk + lift.k }
}

/** What an average day adds, over the last four weeks up to yesterday. */
export function averageActivity(S, { kg, cm }, today) {
  const from = shiftDay(today, -WINDOW)
  // Someone who started logging last week has not rested the three before it.
  const first = (S.workouts || []).reduce((a, w) => (!a || w.d < a ? w.d : a), null)
  let days = WINDOW
  while (days > MIN_WINDOW && (!first || shiftDay(today, -days) < first)) days--
  let lift = 0
  for (let i = 1; i <= days; i++) lift += lifting(S, shiftDay(today, -i), kg).k
  const usual = usualSteps(S, today) ?? stepsOf(S, today) ?? 0
  const logged = Object.entries(S.steps || {}).filter(([d, n]) => d >= from && d < today && n > 0)
  const walk = logged.length ? logged.reduce((a, [, n]) => a + stepsKcal(n, kg, cm), 0) / logged.length : stepsKcal(usual, kg, cm)
  return Math.round(walk + lift / days)
}
