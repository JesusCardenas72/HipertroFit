// One day's targets: the general ones (lib/nutrition-math.js) with more carbohydrate on training
// days and less on rest days. Only carbohydrate moves, and what the training days gain the rest
// days give up, so the week adds up to the same. Off unless the user picks a difference.
//
// Also the day's water, S.water: { 'YYYY-MM-DD': ml }.
import { sequenceDays } from './sequence-days.js'
import { mondayOf } from './program.js'
import { mesoState } from './mesocycle.js'
import { todayISO } from './format.js'
import { activityOf, tracked } from './activity.js'
import { FLOOR, GOAL_DEFAULTS, profileOf, sexOf, targets } from './nutrition-math.js'
import { atMaintenance, breakOn } from './diet-break.js'
import { isOn } from './modules.js'

/** Training minus rest day, as a share of the daily energy. */
export const SPLITS = [0, 0.1, 0.2]
// Carbohydrate a rest day keeps, whatever the difference asked for.
const MIN_CARBS = 50

// A plan that is hidden with its module is not being followed: only what was trained counts.
const trains = (S, x) => x.state === 'done' || (x.state === 'planned' && isOn(S, 'training') && (S.routines || []).some(r => r.id === x.routineId))

/** The Monday-to-Sunday week of a day: [{ iso, train }], as trained and, from today on, as planned. */
export function weekTypes(S, iso, today = todayISO()) {
  return sequenceDays(S, 7, mondayOf(iso), today).map(x => ({ iso: x.iso, train: trains(S, x) || (x.iso === today && !!S.active) }))
}

/** What a day of a diet break asks for: maintenance, the protein of the deficit, and the rest in
 *  carbohydrate. null when there is no deficit, or no expenditure to go back to. */
export function breakTargets(S, iso, today = todayISO()) {
  const year = Number(today.slice(0, 4)), T = targets(S, year, iso, today)
  if (T?.goal !== 'lose' || !T.tdee) return null
  const B = targets(atMaintenance(S, GOAL_DEFAULTS.lose.protein), year, iso, today)
  return B.k > T.k ? { ...B, goal: T.goal } : T
}

/** The targets of day `iso`, as targets() gives them, plus `type`: 'train', 'rest' or null (every
 *  day alike). */
export function dayTargets(S, iso, today = todayISO()) {
  const T = (breakOn(S, iso, today) && breakTargets(S, iso, today)) || targets(S, Number(today.slice(0, 4)), iso, today)
  const share = S.nutrition?.split
  // A tracked day already has its own figure: moving carbs on top would count the training twice.
  if (!T || tracked(S) || !(share > 0) || !(T.c > 0)) return T && { ...T, type: null }
  const week = weekTypes(S, iso, today)
  const n = week.filter(x => x.train).length
  if (!n || n === 7) return { ...T, type: null }
  // A deload trains less: the days differ less, and the week still eats the same.
  const m = mesoState(S)
  let diff = Math.min(share, SPLITS[SPLITS.length - 1]) * T.k * (m.deload ? 1 - m.pct : 1)
  // Rest days give up diff·n/7: not below the carbohydrate floor nor the energy one.
  const room = Math.max(0, Math.min(4 * (T.c - MIN_CARBS), T.k - FLOOR[sexOf(S)]))
  diff = Math.min(diff, room * 7 / n)
  const train = week.find(x => x.iso === iso).train
  const move = Math.round((train ? diff * (7 - n) : -diff * n) / 7 / 4)
  return { ...T, k: T.k + 4 * move, c: T.c + move, type: train ? 'train' : 'rest' }
}

/**
 * What the calories of day `iso` (`T`, from dayTargets) are made of: { plan, move, steps, lift,
 * min, assumed }. `plan` is what the goal gives an inactive day; `move`, what the day's steps and weight
 * sessions add. With an activity level, or calories typed by hand, movement adds nothing of its own.
 */
export function energyParts(S, T, iso, today = todayISO()) {
  if (!T) return null
  const pr = tracked(S) && !(S.nutrition.kcalOverride > 0) ? profileOf(S, Number(today.slice(0, 4))) : null
  if (!pr) return { plan: T.k, move: 0, steps: 0, lift: 0, min: 0, assumed: false }
  const a = activityOf(S, iso, pr, today), move = Math.min(a.k, T.k)
  return { plan: T.k - move, move, steps: a.stepsKcal, lift: a.liftKcal, min: a.min, assumed: a.assumed }
}
/** How much of each part `eaten` has used: the plan's calories go first. */
export const spent = ({ plan, move }, eaten) => ({ plan: Math.min(eaten, plan), move: Math.min(Math.max(0, eaten - plan), move) })

/* ---------- water ---------- */
// EFSA's adequate intake is 2.5 l a day for men and 2.0 l for women from food and drink together,
// of which food brings about a fifth. What is counted here is drink.
export const waterGoal = S => S.nutrition?.waterMl ?? (sexOf(S) === 'female' ? 1600 : 2000)
export const waterOf = (S, d) => S.water?.[d] || 0
export function addWater(s, d, ml) {
  const v = Math.max(0, Math.min(20000, waterOf(s, d) + ml))
  const { [d]: _, ...rest } = s.water || {}
  s.water = v ? { ...rest, [d]: v } : rest
}
