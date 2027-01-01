// Diet breaks: a week or two of a deficit eaten at maintenance (evidence.js 'breaks'). They do not
// speed fat loss up; they make the diet easier to keep, and a deload is the natural week for one.
//
// The goal stays "lose": a break is only days whose target is worked out as maintenance, with the
// deficit's protein (lib/food-day.js). S.nutrition holds them:
//   breaks: [{ from, to }]   the ones put on dates, both days included
//   breakDeload: iso         every deload microcycle from that day on is a break too. Its days are
//                            read from the microcycles (lib/cycle-history.js), never copied, so they
//                            follow the deload if it slips, is left early or is put off
//   breakStop: iso           the deload that had begun by that day has no break any more
//   breakAsked: iso          the last time the suggestion was put off
//
// Pure: takes the state, returns figures; the writers take a store draft.
import { cycleHistory } from './cycle-history.js'
import { isDeloadWorkout, mesoState } from './mesocycle.js'
import { cycleLayout, isExtra } from './microcycle.js'
import { isPartial } from './workout-parts.js'
import { isOn } from './modules.js'
import { shiftDay } from './food-log.js'
import { targets } from './nutrition-math.js'
import { todayISO } from './format.js'

/** What the targets sheet must not write back from its own copy. */
export const BREAK_KEYS = ['breaks', 'breakDeload', 'breakStop', 'breakAsked']
export const LENGTHS = [7, 14]
const MAX = 14             // no deload counts for longer, or one never closed would end the diet
const SETTLE = 7           // days after a break until the water it moved has gone
const ASK_DELOAD = 21      // days of deficit before a deload is worth a break (3 weeks to 1 in Peos 2021) …
const ASK_ALONE = 56       // … and before one is suggested without a deload. A habit, not a finding
const ASK_AGAIN = 28
const LOGGED = 4           // days with food in the last week for the diet to be under way

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000)
const later = (a, b) => (a > b ? a : b)
const earlier = (a, b) => (a < b ? a : b)

/** The days of each deload microcycle, those trained before it came down left out. */
function deloadDays(S, today) {
  const out = []
  for (const c of cycleHistory(S)) {
    if (!c.deload) continue
    const l = c.workouts.filter(w => !isExtra(w) && !isPartial(w))
    const on = c.current && mesoState(S).deload
    const first = l.findIndex(isDeloadWorkout)
    const before = (first < 0 ? l : l.slice(0, first)).at(-1)
    const from = before && (on || first >= 0) ? shiftDay(before.d, 1) : c.start
    let to = c.end
    if (c.current) {
      // Still being trained, it runs on for as long as its sessions take.
      to = on ? c.due || later(today, shiftDay(c.start, Math.max(7, cycleLayout(S).days) - 1)) : l.findLast(isDeloadWorkout)?.d
    }
    if (to) out.push({ from, to: earlier(to, shiftDay(from, MAX - 1)) })
  }
  return out
}

/** Every break, past, running or on a date, oldest first: { from, to, deload? }. None unless the
 *  goal is to lose fat. */
export function breaksOf(S, today = todayISO()) {
  const n = S?.nutrition
  if (n?.goal !== 'lose') return []
  const own = (n.breaks || []).filter(b => b?.from && b.from <= b.to).map(b => ({ from: b.from, to: b.to }))
  const deloads = !n.breakDeload ? [] : deloadDays(S, today).filter(b => !(n.breakStop && b.from <= n.breakStop))
    .map(b => ({ from: later(b.from, n.breakDeload), to: b.to, deload: true })).filter(b => b.from <= b.to)
  return [...own, ...deloads].sort((a, b) => a.from.localeCompare(b.from))
}
const covers = iso => b => b.from <= iso && iso <= b.to
/** The break day `iso` belongs to, or null. */
export const breakOn = (S, iso, today = todayISO()) => breaksOf(S, today).find(covers(iso)) || null

/** Whether the scale of day `iso` is under the effect of one of `breaks`: more carbohydrate holds
 *  more water, during it and for some days after. */
export const unsettled = (breaks, iso) => breaks.some(b => b.from <= iso && iso <= shiftDay(b.to, SETTLE))
/** The first day free of the breaks begun by `today`, '' without any. */
export const settledFrom = (breaks, today) => breaks.filter(b => b.from <= today).reduce((d, b) => later(d, shiftDay(b.to, SETTLE + 1)), '')

/** S as a break day is worked out: maintenance with the protein of the deficit. A figure typed by
 *  hand is the deficit's, so it is left out. */
export const atMaintenance = (S, protein) => {
  const { kcalOverride: _, ...n } = S.nutrition
  return { ...S, nutrition: { ...n, goal: 'keep', proteinPerKg: n.proteinPerKg > 0 ? n.proteinPerKg : protein } }
}

/** Where the breaks stand: { now, next, deload: 'now' | 'next' | null }. `next` is one on a date. With
 *  training hidden no deload is under way, whatever its microcycle was left at. */
export function breakState(S, today = todayISO()) {
  const l = breaksOf(S, today), m = mesoState(S)
  return { now: l.find(covers(today)) || null, next: l.find(b => b.from > today) || null, deload: !isOn(S, 'training') ? null : m.deload && !m.complete ? 'now' : m.next ? 'next' : null }
}

/** Days of deficit in a row up to today, since the goal, the diary or the last break; 0 with the
 *  diary abandoned. */
export function deficitDays(S, today = todayISO()) {
  const days = [...new Set((S.foodLog || []).map(e => e.d))].filter(d => d <= today).sort()
  if (days.filter(d => d >= shiftDay(today, -7)).length < LOGGED) return 0
  const last = breaksOf(S, today).filter(b => b.to < today).at(-1)
  const from = [S.nutrition?.since, last && shiftDay(last.to, 1)].reduce((a, b) => (b && b > a ? b : a), days[0])
  return Math.max(0, daysBetween(from, today))
}

/**
 * A break worth suggesting today, or null: { kind: 'deload' | 'alone', next, weeks }. 'deload': one
 * is being trained, or (`next`) marked for the next microcycle. Not while one is running or planned.
 */
export function breakHint(S, today = todayISO()) {
  const n = S?.nutrition
  if (n?.goal !== 'lose' || (n.breakAsked && shiftDay(n.breakAsked, ASK_AGAIN) > today)) return null
  const T = targets(S, Number(today.slice(0, 4)), null, today)
  // Under 18, or with a low weight, there is no deficit to rest from.
  if (T?.goal !== 'lose' || !T.tdee) return null
  const { now, next, deload } = breakState(S, today)
  if (now || next || (deload && n.breakDeload)) return null
  const days = deficitDays(S, today), weeks = Math.floor(days / 7)
  if (deload && days >= ASK_DELOAD) return { kind: 'deload', next: deload === 'next', weeks }
  return days >= ASK_ALONE ? { kind: 'alone', next: false, weeks } : null
}

/* ---------- writing (on a store draft) ---------- */
const write = (s, patch) => {
  const n = { ...s.nutrition, ...patch }
  for (const k of BREAK_KEYS) if (n[k] == null) delete n[k]
  s.nutrition = n
}
// The days already spent at maintenance stay so, whatever is decided from now on.
const spent = (breaks, today) => {
  const until = shiftDay(today, -1)
  return breaks.filter(b => b.from <= until).map(b => ({ from: b.from, to: earlier(b.to, until) }))
}

/** A break of `days` days from `from`; one on dates it steps on gives way. */
export function planBreak(s, from, days) {
  const to = shiftDay(from, days - 1)
  write(s, { breaks: [...(s.nutrition.breaks || []).filter(b => b.to < from || b.from > to), { from, to }].sort((a, b) => a.from.localeCompare(b.from)) })
}
export const cancelBreak = (s, from) => write(s, { breaks: (s.nutrition.breaks || []).filter(b => b.from !== from) })
/** Back to the deficit today. */
export const endBreak = (s, today = todayISO()) => write(s, {
  breaks: [...spent(breaksOf(s, today), today), ...(s.nutrition.breaks || []).filter(b => b.from > today)],
  ...(s.nutrition.breakDeload ? { breakStop: today } : {}),
})
/** Whether deloads bring a break with them, from today on. */
export const breakWithDeloads = (s, on, today = todayISO()) => on
  ? write(s, { breakDeload: today, breakStop: null })
  : write(s, { breaks: [...spent(breaksOf(s, today).filter(b => b.deload), today), ...(s.nutrition.breaks || [])], breakDeload: null, breakStop: null })
export const putOffBreak = (s, today = todayISO()) => write(s, { breakAsked: today })
