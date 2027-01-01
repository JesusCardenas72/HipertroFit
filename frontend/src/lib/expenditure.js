// What the user really spends, learned from their own diary and scale:
//   expenditure = kcal eaten a day − weight change a day × 7700
// A formula can be off by a few hundred kcal for one person; three or four weeks of data are not.
//
// What makes that sum lie, and what is done about each:
//  - a day logged by halves reads as a fast: days under half the expected energy count as not
//    logged, and at least 80 % of the days must be;
//  - the scale moves a kilo with water: the trend is a line through every weigh-in, with typos left
//    out, and a sudden lasting jump (salt, creatine, carbs back) is told apart from the slope;
//  - a new goal or a deload moves water too: the week after changing the goal is not used, and
//    nothing is proposed during a deload. The weeks measured start once a diet break and its water
//    are over: with one in the middle, the line through the weights was off by some 300 kcal;
//  - a noisy fortnight proves little: the result is weighed against what was believed before, by
//    how precise it is, and moves 200 kcal at most each time.
// Nothing here is applied on its own: `proposal` is shown and the user says yes or no.
//
// Pure: takes the state, returns figures.
import { shiftDay } from './food-log.js'
import { KCAL_PER_KG, currentTdee, profileOf, targets } from './nutrition-math.js'
import { averageActivity, tracked } from './activity.js'
import { mesoState } from './mesocycle.js'
import { isOn } from './modules.js'
import { breaksOf, settledFrom, unsettled } from './diet-break.js'
import { todayISO } from './format.js'

export const MIN_DAYS = 14
export const MAX_DAYS = 28
export const COVERAGE = 0.8
const MIN_WEIGHINS = 4
const STEP = 200         // most one proposal moves, kcal
const WORTH = 75         // less than this is not worth asking about
const WAIT = 7           // days between one answer and the next question
const PRIOR_SD = 250     // how far off the figure in use may be, kcal
const SCALE_SD = 0.5     // day-to-day wobble of a scale, kg: the least noise ever assumed

const dayNo = iso => Math.round(Date.parse(iso + 'T12:00:00Z') / 86400000)
const mean = l => l.reduce((a, b) => a + b, 0) / l.length
const median = l => { const s = [...l].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }

/** The slope shared by the groups of points, each about its own mean, and what it leaves over. */
function commonSlope(groups) {
  let sxx = 0, sxy = 0
  for (const g of groups) {
    const mx = mean(g.map(p => p.x)), my = mean(g.map(p => p.y))
    for (const p of g) { sxx += (p.x - mx) ** 2; sxy += (p.x - mx) * (p.y - my) }
  }
  const slope = sxx ? sxy / sxx : 0
  let rss = 0
  for (const g of groups) {
    const mx = mean(g.map(p => p.x)), my = mean(g.map(p => p.y))
    for (const p of g) rss += (p.y - my - slope * (p.x - mx)) ** 2
  }
  return { slope, rss, sxx }
}

/**
 * The weight trend through [{ x: day, y: kg }] (sorted): { slope, se } in kg a day, { jump } when
 * a sudden change of level was set aside. null when no line can be drawn.
 */
export function weightTrend(points) {
  if (points.length < 3) return null
  // Typos and freak readings: far from the median line (Theil–Sen), which they cannot drag along.
  const slopes = []
  points.forEach((a, i) => points.slice(i + 1).forEach(b => { if (b.x > a.x) slopes.push((b.y - a.y) / (b.x - a.x)) }))
  if (!slopes.length) return null
  const ts = median(slopes)
  const mid = median(points.map(p => p.y - ts * p.x))
  const off = p => Math.abs(p.y - ts * p.x - mid)
  const limit = Math.max(1.5, 4 * median(points.map(off)))
  const l = points.filter(p => off(p) <= limit)
  if (l.length < 3) return null

  let fit = commonSlope([l]), params = 2, jump = 0
  if (!fit.sxx) return null
  // One lasting change of level, if it explains the points far better than a plain line does.
  let best = null
  for (let i = 3; i <= l.length - 3; i++) {
    const a = l.slice(0, i), b = l.slice(i), f = commonSlope([a, b])
    if (f.sxx && (!best || f.rss < best.f.rss)) best = { f, a, b }
  }
  if (best) {
    const { f, a, b } = best
    const step = mean(b.map(p => p.y)) - mean(a.map(p => p.y)) - f.slope * (mean(b.map(p => p.x)) - mean(a.map(p => p.x)))
    const gain = (fit.rss - f.rss) / Math.max(f.rss / Math.max(1, l.length - 3), 0.01)
    if (Math.abs(step) >= 0.01 * mean(l.map(p => p.y)) && gain >= 12) { fit = f; params = 3; jump = step }
  }
  const sd = Math.max(SCALE_SD, Math.sqrt(fit.rss / Math.max(1, l.length - params)))
  return { slope: fit.slope, se: sd / Math.sqrt(fit.sxx), n: l.length, jump }
}

/**
 * The expenditure the last weeks show, up to yesterday (today is still being eaten):
 * { ok: true, k, raw, days, logged, eaten, perWeek, weighins, jump } or { ok: false, why, logged }.
 * why: 'profile' — no figure to start from · 'days' — not enough days logged · 'weight' — too few
 * weigh-ins, or none near both ends · 'break' — on a diet break or just after one · 'odd' — so far from possible that the diary must be short.
 */
export function measured(S, today = todayISO()) {
  const now = currentTdee(S, Number(today.slice(0, 4)), null, today)
  if (!now) return { ok: false, why: 'profile', logged: 0 }
  const breaks = breaksOf(S, today)
  const kcal = new Map()
  const from = shiftDay(today, -MAX_DAYS)
  for (const e of S.foodLog || []) if (e.d >= from && e.d < today) kcal.set(e.d, (kcal.get(e.d) || 0) + (e.k || 0))
  const full = d => (kcal.get(d) || 0) >= Math.max(800, now / 2)
  // The first week of a new goal is mostly water and glycogen.
  const goalSince = S.nutrition?.since ? shiftDay(S.nutrition.since, 7) : '', rested = settledFrom(breaks, today)
  const since = rested > goalSince ? rested : goalSince
  const logged = [...kcal.keys()].filter(d => full(d) && d >= since).length

  if (unsettled(breaks, today)) return { ok: false, why: 'break', logged }

  let win = null
  for (let len = MAX_DAYS; len >= MIN_DAYS && !win; len--) {
    const start = shiftDay(today, -len)
    if (start < since || !full(start)) continue
    const days = Array.from({ length: len }, (_, i) => shiftDay(start, i))
    const got = days.filter(full)
    if (got.length >= COVERAGE * len) win = { start, len, got }
  }
  if (!win) return { ok: false, why: 'days', logged }

  const x0 = dayNo(win.start)
  const lb = S.unit === 'lb' ? 0.45359237 : 1
  const points = (S.bodyweight || []).filter(b => b.w > 0 && b.d >= win.start && b.d <= today)
    .map(b => ({ x: dayNo(b.d) - x0, y: b.w * lb })).sort((a, b) => a.x - b.x)
  if (points.length < MIN_WEIGHINS || points[0].x > 7 || points[points.length - 1].x < win.len - 7) return { ok: false, why: 'weight', logged }
  const tr = weightTrend(points)
  if (!tr) return { ok: false, why: 'weight', logged }

  const eaten = mean(win.got.map(d => kcal.get(d)))
  const raw = eaten - tr.slope * KCAL_PER_KG
  if (raw < now * 0.65 || raw > now * 1.45) return { ok: false, why: 'odd', logged }
  const varObs = (tr.se * KCAL_PER_KG) ** 2
  const trust = PRIOR_SD ** 2 / (PRIOR_SD ** 2 + varObs)
  return { ok: true, k: Math.round(now + trust * (raw - now)), raw: Math.round(raw), days: win.len, logged: win.got.length,
    eaten: Math.round(eaten), perWeek: Math.round(tr.slope * 700) / 100, weighins: tr.n, jump: Math.round(tr.jump * 10) / 10 }
}

const due = (iso, today) => !iso || shiftDay(iso, WAIT) <= today

/**
 * The change to put to the user, or null: { from, to, target, next, m } — expenditure in use and
 * proposed, the daily kcal now and after, and the measurement behind it.
 */
export function proposal(S, today = todayISO()) {
  const n = S.nutrition
  if (!n || n.kcalOverride > 0 || !due(n.learned?.at, today) || !due(n.askedAt, today)) return null
  // A deload left half way when training was hidden would hold this back for good.
  if (isOn(S, 'training') && mesoState(S).deload) return null
  const m = measured(S, today)
  if (!m.ok) return null
  const year = Number(today.slice(0, 4))
  const from = currentTdee(S, year, null, today)
  const diff = m.k - from
  if (Math.abs(diff) < WORTH) return null
  const to = Math.round((from + Math.max(-STEP, Math.min(STEP, diff))) / 10) * 10
  const act = tracked(S) ? averageActivity(S, profileOf(S, year), today) : null
  const learned = { k: to, at: today, ...(act != null ? { act } : {}) }
  const after = { ...S, nutrition: { ...n, learned } }
  return { from, to, act, target: targets(S, year, null, today).k, next: targets(after, year, null, today).k, m }
}

/* ---------- writing (on a store draft) ---------- */
export const acceptProposal = (s, p, today = todayISO()) => { s.nutrition = { ...s.nutrition, learned: { k: p.to, at: today, ...(p.act != null ? { act: p.act } : {}) } } }
export const declineProposal = (s, today = todayISO()) => { s.nutrition = { ...s.nutrition, askedAt: today } }
