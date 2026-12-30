// The measures of how eating is going, each against the range the literature gives (sources:
// lib/evidence.js). The user picks which ones to see: S.nutrition.metrics, a list of ids.
//
// All are averages of the full days of the last four weeks (lib/nutrition-stats.js), never of
// today. A measure speaks only when the data can hold it:
//  - the pace is out of range only when the whole margin of the trend is;
//  - fibre, saturates and salt are judged only when the foods that state them bring most of the
//    energy, since a food that says nothing would read as a zero;
//  - where no study gives a limit there is no verdict (state 'info'), just the figure.
//
// Pure functions over the state.
import { shiftDay } from './food-log.js'
import { bmiOf, BMI_ADJUST, currentTdee, latestKg, macroKg, profileOf, targets } from './nutrition-math.js'
import { dayTargets } from './food-day.js'
import { fullDays, WINDOW } from './nutrition-stats.js'
import { weightTrend } from './expenditure.js'
import { measuresOf } from './measures.js'
import { isDeloadWorkout } from './mesocycle.js'
import { bestSetOf } from './onerm.js'
import { breaksOf, unsettled } from './diet-break.js'
import { todayISO } from './format.js'

export const METRICS = ['pace', 'balance', 'near', 'protein', 'meals', 'fat', 'carbs', 'fibre', 'satfat', 'salt', 'weekend', 'coverage', 'waist']
export const DEFAULT_METRICS = ['pace', 'near', 'protein', 'meals', 'fibre', 'coverage']
/** The measures picked, in the list's own order. */
export const chosenMetrics = S => {
  const l = S.nutrition?.metrics
  return Array.isArray(l) ? METRICS.filter(id => l.includes(id)) : DEFAULT_METRICS
}

const MIN_DAYS = 7          // full days for an average to mean anything
const NEAR = 0.1            // "near the calories": within 10 % of the day's target
const KNOWN = 0.8           // energy that must come from foods stating a value to judge its total
const PER_MEAL = 0.25       // protein of a meal that counts, g/kg (ISSN 2017) …
const PER_MEAL_OLD = 0.4    // … and from 65 on (Moore 2015)
const WAIST_DAYS = 120      // a waist measured before this says nothing about now
const Z = 1.64              // the margin of a trend covers 90 %
const PHASE = 56            // days a phase is read over

const r1 = v => Math.round(v * 10) / 10
const r2 = v => Math.round(v * 100) / 100
const mean = l => l.reduce((a, b) => a + b, 0) / l.length
const median = l => { const s = [...l].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }
const dayNo = iso => Math.round(Date.parse(iso + 'T12:00:00Z') / 86400000)
const yearOf = iso => Number(iso.slice(0, 4))

/** The weigh-ins from `from` on, in kg, as the points weightTrend takes; those of a diet break, with
 *  its water, left out. */
function weighIns(S, from, today, breaks = []) {
  const lb = S.unit === 'lb' ? 0.45359237 : 1
  return (S.bodyweight || []).filter(b => b.w > 0 && b.d >= from && b.d <= today && !unsettled(breaks, b.d))
    .map(b => ({ x: dayNo(b.d), y: b.w * lb })).sort((a, b) => a.x - b.x)
}
/** The weight trend in % of body weight a week with its margin, { v, m }, or null with too little to go on. */
function paceOf(S, from, today, span, breaks = []) {
  const pts = weighIns(S, from, today, breaks)
  if (pts.length < 4 || pts[pts.length - 1].x - pts[0].x < span) return null
  const tr = weightTrend(pts), kg = median(pts.map(p => p.y))
  return tr && { v: tr.slope * 700 / kg, m: Z * tr.se * 700 / kg }
}

const none = (id, why, more) => ({ id, v: null, state: 'none', why, ...more })
const judge = (v, lo, hi, m = 0) => (lo != null && v + m < lo ? 'low' : hi != null && v - m > hi ? 'high' : 'in')

/** The goal the targets are really worked out for: a deficit asked for by a minor is not one. */
const goalOf = (S, T) => T?.goal || S.nutrition?.goal || 'keep'

const PACE = { lose: [-1, -0.25], keep: [-0.25, 0.25], gain: [0.1, 0.5] }

/** The protein, in g, a meal needs to count as a full serving; null without a body weight. */
export function mealProtein(S, year) {
  const kg = macroKg(S, year)
  return kg ? Math.round(kg * (profileOf(S, year)?.age >= 65 ? PER_MEAL_OLD : PER_MEAL)) : null
}

/** What is worked out once and every measure reads. */
function context(S, today) {
  const year = yearOf(today), from = shiftDay(today, -WINDOW), to = shiftDay(today, -1)
  const days = fullDays(S, from, to)
  const set = new Set(days.map(x => x.d))
  const T = targets(S, year, null, today)
  return {
    S, today, from, days, T, year, goal: goalOf(S, T), pr: profileOf(S, year),
    entries: (S.foodLog || []).filter(e => e && set.has(e.d)),
    avg: v => mean(days.map(x => x[v])),
  }
}

// A total whose foods do not all state it: `most` is what it would be if the silent ones were like
// the rest. `floor` — the limit is a minimum (fibre); otherwise a maximum.
function stated(cx, key) {
  let sum = 0, known = 0, all = 0
  for (const e of cx.entries.flatMap(x => x.items || [x])) {
    all += e.k || 0
    if (typeof e[key] === 'number') { sum += e[key]; known += e.k || 0 }
  }
  const share = all ? known / all : 0
  return { v: sum / cx.days.length, share, most: share ? sum / share / cx.days.length : 0 }
}
function judgeStated(id, { v, share, most }, limit, isMin) {
  const out = { id, v: r1(v), ...(isMin ? { lo: limit } : { hi: limit }), least: share < 0.995 }
  const sure = isMin ? v >= limit : v > limit
  if (sure) return { ...out, state: isMin ? 'in' : 'high' }
  if (share < KNOWN) return { ...out, state: 'none', why: 'label' }
  return { ...out, state: isMin ? (most >= limit ? 'in' : 'low') : (most > limit ? 'high' : 'in') }
}

const COMPUTE = {
  pace(cx) {
    // The first week of a new goal is mostly water.
    const since = cx.S.nutrition?.since ? shiftDay(cx.S.nutrition.since, 7) : ''
    const breaks = breaksOf(cx.S, cx.today)
    // A diet break moves water: not read from one end of it.
    if (unsettled(breaks, cx.today)) return none('pace', 'break')
    const from = since > cx.from ? since : cx.from
    const p = paceOf(cx.S, from, cx.today, 14, breaks)
    if (!p) return none('pace', 'weight')
    const [lo, hi] = PACE[cx.goal], state = judge(p.v, lo, hi, p.m)
    // With a break in between, going slower is what was planned.
    const rested = state === 'high' && cx.goal === 'lose' && breaks.some(b => b.to >= from && b.from <= cx.today)
    return { id: 'pace', v: r2(p.v), margin: r2(p.m), lo, hi, state: rested ? 'info' : state }
  },
  balance(cx) {
    const spent = currentTdee(cx.S, cx.year, null, cx.today)
    if (!spent) return none('balance', 'profile')
    const v = Math.round((cx.avg('k') - spent) / 10) * 10
    if (cx.goal === 'keep') return { id: 'balance', v, state: 'info' }
    // Someone with much fat to lose tolerates a larger deficit (ISSN 2017): no limit then.
    const [lo, hi] = cx.goal === 'gain' ? [0, Math.round(spent * 0.02) * 10] : [bmiOf(cx.pr) < BMI_ADJUST ? -500 : null, 0]
    return { id: 'balance', v, lo, hi, state: judge(v, lo, hi) }
  },
  near(cx) {
    if (!cx.T) return none('near', 'profile')
    const days = cx.days.filter(x => x.d >= (cx.S.nutrition?.since || ''))
    if (days.length < MIN_DAYS) return none('near', 'days')
    const n = days.filter(x => { const k = dayTargets(cx.S, x.d, cx.today).k; return Math.abs(x.k - k) <= NEAR * k }).length
    return { id: 'near', v: Math.round(n / days.length * 100), n, of: days.length, state: 'info' }
  },
  protein(cx) {
    const kg = macroKg(cx.S, cx.year)
    if (!kg) return none('protein', 'weight')
    // Per kg of a high body weight the general 1.2 is already plenty, and the 3.2 of a deficit is
    // for lean people who train (ISSN 2026).
    const heavy = cx.pr && bmiOf(cx.pr) >= BMI_ADJUST
    const v = r1(cx.avg('p') / kg), lo = heavy && cx.S.nutrition.perKgOf !== 'adjusted' ? 1.2 : 1.6
    const hi = cx.goal === 'lose' && !heavy ? 3.2 : 2.2
    return { id: 'protein', v, g: Math.round(cx.avg('p')), lo, hi, state: judge(v, lo, hi) }
  },
  meals(cx) {
    const per = mealProtein(cx.S, cx.year)
    if (!per) return none('meals', 'weight')
    const by = new Map()
    for (const e of cx.entries) by.set(e.d + ' ' + e.m, (by.get(e.d + ' ' + e.m) || 0) + (e.p || 0))
    const v = r1([...by.values()].filter(p => p >= per).length / cx.days.length)
    return { id: 'meals', v, per, lo: 3, state: Math.round(v) >= 3 ? 'in' : 'low' }
  },
  fat(cx) {
    const v = Math.round(cx.avg('f') * 900 / cx.avg('k'))
    return { id: 'fat', v, lo: 20, hi: 35, state: judge(v, 20, 35) }
  },
  carbs(cx) {
    const kg = latestKg(cx.S)
    if (!kg) return none('carbs', 'weight')
    const v = r1(cx.avg('c') / kg)
    return cx.goal === 'gain' ? { id: 'carbs', v, lo: 3, state: judge(v, 3) } : { id: 'carbs', v, state: 'info' }
  },
  fibre: cx => judgeStated('fibre', stated(cx, 'fb'), 25, true),
  satfat(cx) {
    const s = stated(cx, 'sf'), pct = 900 / cx.avg('k')
    return judgeStated('satfat', { v: s.v * pct, share: s.share, most: s.most * pct }, 10, false)
  },
  salt: cx => judgeStated('salt', stated(cx, 'sa'), 5, false),
  weekend(cx) {
    const isWe = x => [0, 6].includes(new Date(x.d + 'T12:00:00').getDay())
    const we = cx.days.filter(isWe), wd = cx.days.filter(x => !isWe(x))
    if (we.length < 3 || wd.length < 8) return none('weekend', 'days')
    const usual = mean(wd.map(x => x.k)), v = Math.round((mean(we.map(x => x.k)) - usual) / 10) * 10
    return { id: 'weekend', v, daily: Math.round(v * 2 / 70) * 10, state: v >= Math.max(150, usual * 0.1) ? 'high' : 'info' }
  },
  coverage(cx) {
    // Someone who began last week has not skipped the three before it.
    const first = (cx.S.foodLog || []).reduce((a, e) => (e && (!a || e.d < a) ? e.d : a), null)
    const of = first ? Math.min(WINDOW, dayNo(cx.today) - dayNo(first)) : 0
    if (of < MIN_DAYS) return none('coverage', 'days')
    const v = Math.round(cx.days.length / of * 100)
    return { id: 'coverage', v, n: cx.days.length, of, lo: 80, state: judge(v, 80) }
  },
  waist(cx) {
    const h = cx.S.nutrition?.heightCm
    const m = measuresOf(cx.S).filter(x => x.waist > 0 && x.d >= shiftDay(cx.today, -WAIST_DAYS) && x.d <= cx.today).pop()
    if (!(h > 0)) return none('waist', 'profile')
    if (!m) return none('waist', 'waist')
    const v = m.waist * (cx.S.unit === 'lb' ? 2.54 : 1) / h
    // Rounded down: 0.497 shown as 0.5 would read as over the limit it is under.
    return { id: 'waist', v: Math.floor(v * 100) / 100, d: m.d, hi: 0.5, state: v < 0.5 ? 'in' : 'high' }
  },
}
// These need no diary.
const NO_DIARY = ['pace', 'coverage', 'waist']

/**
 * The measures `ids`: [{ id, v, state, lo?, hi?, … }]. state: 'in' the reference range, 'low' or
 * 'high' out of it, 'info' a figure with no reference, 'none' nothing to say, with `why`: 'days',
 * 'weight', 'profile', 'waist' (what is missing), 'break' (on a diet break, or just after) or 'label' (too few foods state it). `goal` is the
 * one the targets are worked out for.
 */
export function metricsOf(S, today = todayISO(), ids = chosenMetrics(S)) {
  const cx = context(S, today)
  return ids.filter(id => COMPUTE[id] && !(id === 'waist' && cx.pr?.age < 18))
    .map(id => ({ ...(cx.days.length < MIN_DAYS && !NO_DIARY.includes(id) ? none(id, 'days') : COMPUTE[id](cx)), goal: cx.goal }))
}

/** The median change of the estimated 1RM, in %, between the two halves of the period; null under
 *  three exercises trained in both. */
function strengthChange(S, from, today) {
  const half = shiftDay(from, PHASE / 2), best = [new Map(), new Map()]
  for (const w of S.workouts || []) {
    if (!(w.d >= from && w.d <= today) || isDeloadWorkout(w)) continue
    const m = best[w.d < half ? 0 : 1]
    for (const e of w.entries || []) { const b = bestSetOf(e); if (b && b.est > (m.get(e.id) || 0)) m.set(e.id, b.est) }
  }
  const l = [...best[0]].filter(([id]) => best[1].has(id)).map(([id, v]) => (best[1].get(id) / v - 1) * 100)
  return l.length >= 3 ? r1(median(l)) : null
}

/**
 * What the last eight weeks add up to, reading scale, tape and strength together, since the scale
 * alone cannot tell muscle from fat: { key, weight, waist, strength } — % of body weight a week, cm
 * (null when not measured) and % of estimated 1RM — or null without weigh-ins or enough training.
 * The thresholds (0.1 % a week, 1 cm, +1 / −2 %) are this app's, set above the usual noise.
 */
export function phaseReading(S, today = todayISO()) {
  const from = shiftDay(today, -PHASE)
  const p = paceOf(S, from, today, 21), strength = strengthChange(S, from, today)
  if (!p || strength == null) return null
  const ms = measuresOf(S).filter(x => x.waist > 0 && x.d >= from && x.d <= today)
  const a = ms[0], b = ms[ms.length - 1]
  const waist = a && dayNo(b.d) - dayNo(a.d) >= 14 ? r1((b.waist - a.waist) * (S.unit === 'lb' ? 2.54 : 1)) : null
  const wide = waist != null && waist >= 1, thin = waist != null && waist <= -1
  const up = strength >= 1, down = strength <= -2
  const moves = Math.abs(p.v) >= 0.1 && Math.abs(p.v) > p.m
  const key = !moves ? (thin && !down ? 'recomp' : up ? 'steadyUp' : 'steady')
    : p.v < 0 ? (down ? 'lossRisk' : 'lossGood')
      : up ? (wide ? 'gainBoth' : 'gainGood') : wide ? 'gainFat' : 'gainStall'
  return { key, weight: r2(p.v), waist, strength }
}
