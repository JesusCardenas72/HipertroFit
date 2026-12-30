// The food diary as averages: what the Stats trend, the mesocycle report, the stalled exercises,
// the AI analysis and the MCP server read. Nobody outside the diary itself sees a single food.
//
// A day logged by halves would read as a fast, so only full days are averaged, and today, still
// being eaten, never is. The rule for a full day needs no profile: at least half the median logged
// day and 800 kcal. api/coach/core/context.js nutritionOf repeats it for the Coach (the server has
// no access to this folder); api/test/coach-nutrition.test.js keeps the two in step.
//
// Pure functions over the state.
import { shiftDay } from './food-log.js'
import { addDays } from './microcycle.js'
import { currentTdee, latestKg, macroKg, targets } from './nutrition-math.js'
import { weightTrend } from './expenditure.js'
import { breakOn } from './diet-break.js'
import { isOn } from './modules.js'
import { mondayOf, todayISO } from './format.js'

/** The window every "lately" figure is about, in days, and the full days it takes to speak. */
export const WINDOW = 28
export const MIN_LOGGED = 14
/** Under this much protein, g per kg and day, growth is likely held back (Iraki et al. 2019). */
export const LOW_PROTEIN = 1.6
const MIN_WEEK = 3       // full days for a week or a microcycle to have an average
const KEYS = ['k', 'p', 'c', 'f']

const r1 = v => Math.round(v * 10) / 10
const dayNo = iso => Math.round(Date.parse(iso + 'T12:00:00Z') / 86400000)
const median = l => { const s = [...l].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 }

/** The full days from `from` to `to`, both included, oldest first: [{ d, k, p, c, f }]. */
export function fullDays(S, from, to) {
  const by = new Map()
  for (const e of S.foodLog || []) {
    if (!e || !(e.d >= from && e.d <= to)) continue
    const t = by.get(e.d) || { d: e.d, k: 0, p: 0, c: 0, f: 0 }
    for (const v of KEYS) t[v] += Number(e[v]) || 0
    by.set(e.d, t)
  }
  const l = [...by.values()], least = Math.max(800, median(l.map(x => x.k)) / 2)
  return l.filter(x => x.k >= least).sort((a, b) => (a.d < b.d ? -1 : 1))
}

const mean = (l, kg) => {
  const out = { logged: l.length }
  for (const v of KEYS) out[v] = Math.round(l.reduce((s, x) => s + x[v], 0) / l.length)
  if (kg) out.perKg = r1(out.p / kg)
  return out
}

/** The average day of a period: { days, logged, k, p, c, f, perKg? }, or null under `min` full days. */
export function average(S, from, to, min = MIN_WEEK) {
  const l = fullDays(S, from, to)
  return l.length >= Math.max(1, min) ? { days: dayNo(to) - dayNo(from) + 1, ...mean(l, latestKg(S)) } : null
}

/** One average day per calendar week (Monday), oldest first; weeks with too few full days left out. */
export function weeklyNutrition(S, from, today = todayISO()) {
  const by = new Map()
  for (const x of fullDays(S, from, shiftDay(today, -1))) {
    const w = mondayOf(x.d)
    by.set(w, [...(by.get(w) || []), x])
  }
  const kg = latestKg(S)
  return [...by].filter(([, l]) => l.length >= MIN_WEEK).map(([week, l]) => ({ week, ...mean(l, kg) }))
}

/** Whether the user lets the Coach, the AI analysis and the MCP server read these averages
 *  (api/coach/core/categories.js, off until switched on). Never with the figures hidden
 *  (lib/food-quiet.js): an assistant would answer in calories. */
export const nutritionShared = S => S?.coach?.share?.nutrition === true && isOn(S, 'nutrition') && S.nutrition?.quiet !== true

/** The last four weeks for an assistant, or null without enough days. Averages, never foods. */
export function nutritionDigest(S, today = todayISO()) {
  const a = average(S, shiftDay(today, -WINDOW), shiftDay(today, -1), 7)
  if (!a) return null
  const year = Number(today.slice(0, 4)), T = targets(S, year), spent = currentTdee(S, year)
  // Days eaten at maintenance on purpose: without them the average reads as straying from the target.
  let rest = 0
  if (T?.goal === 'lose' && T.tdee) for (let i = 1; i <= WINDOW; i++) if (breakOn(S, shiftDay(today, -i), today)) rest++
  return {
    goal: T?.goal || S.nutrition?.goal || null,
    window_days: a.days, days_logged: a.logged,
    kcal: a.k, protein_g: a.p, carbs_g: a.c, fat_g: a.f, ...(a.perKg ? { protein_g_per_kg: a.perKg } : {}),
    target: T ? { kcal: T.k, protein_g: T.p } : null,
    ...(rest ? { planned_diet_break_days: rest } : {}),
    expenditure: spent ? { kcal: spent, source: S.nutrition?.learned ? 'learned from diary and weigh-ins' : 'formula' } : null,
  }
}

/**
 * What about eating may be holding a stalled exercise back, over the last four weeks, or null when
 * nothing does or the diary cannot say: { gap, perKg } — `gap` the kcal a day under the
 * expenditure, `perKg` the protein, each only when it is a candidate. A possible cause, never a
 * diagnosis: with the weight going up there is no deficit, whatever the diary says.
 */
export function stallCauses(S, today = todayISO()) {
  if (!isOn(S, 'nutrition')) return null
  const from = shiftDay(today, -WINDOW)
  const a = average(S, from, shiftDay(today, -1), MIN_LOGGED)
  if (!a) return null
  const out = {}
  const spent = currentTdee(S, Number(today.slice(0, 4)))
  const lb = S.unit === 'lb' ? 0.45359237 : 1
  const pts = (S.bodyweight || []).filter(b => b.w > 0 && b.d >= from && b.d <= today)
    .map(b => ({ x: dayNo(b.d), y: b.w * lb })).sort((x, y) => x.x - y.x)
  const tr = weightTrend(pts)
  const rising = !!tr && tr.slope > tr.se
  if (spent && spent - a.k >= Math.max(150, spent * 0.07) && !rising) out.gap = Math.round((spent - a.k) / 10) * 10
  const kg = macroKg(S, Number(today.slice(0, 4))), perKg = kg ? r1(a.p / kg) : null
  if (perKg && perKg < LOW_PROTEIN) out.perKg = perKg
  return Object.keys(out).length ? out : null
}

/** What was eaten in a mesocycle: the average day of all of it and of each loading microcycle
 *  (null where too few days are logged), or null when the diary says nothing about it. */
export function mesoNutrition(S, { start, end, micros }, today = todayISO()) {
  if (!isOn(S, 'nutrition')) return null
  const upTo = d => (d && d < today ? d : addDays(today, -1))
  const all = start < today && average(S, start, upTo(end), 7)
  if (!all) return null
  return { ...all, micros: micros.map(c => (c.start < today ? average(S, c.start, upTo(c.end)) : null)) }
}
