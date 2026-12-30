// The week's calories as one account (S.nutrition.bank): what a day leaves uneaten is there for
// another day of the same week, and what a day goes over can be made up on the ones left. Off unless
// the user turns it on. It starts from zero every Monday, and it never moves a target: the day's
// own (lib/food-day.js) stays as it is, this only keeps the account beside it.
//
// What keeps it honest and safe:
//  - a day logged by halves would read as a big saving: only full days count (the rule of
//    lib/nutrition-stats.js), the others neither for nor against;
//  - today is still being eaten: it takes from the bank once over its target, and never adds;
//  - making up is spread, at most CUT of a day and never under the energy floor. What does not fit
//    is let go;
//  - none under 18 or with a BMI below 18.5: eating less to make up is a deficit;
//  - changing the targets midweek must not rewrite the days gone by, which would turn into savings
//    nobody made. saveGoals (lib/nutrition-goals.js) keeps theirs in S.nutrition.bankHeld, { iso: kcal }.
//
// Pure functions over the state.
import { dayTargets } from './food-day.js'
import { dayEntries, shiftDay, totals } from './food-log.js'
import { mondayOf, todayISO } from './format.js'
import { FLOOR, noDeficit, profileOf, sexOf } from './nutrition-math.js'
import { WINDOW, fullDays } from './nutrition-stats.js'

/** Less than this either way is being on target. */
export const EVEN = 50
/** The most a day gives up to make up for others, as a share of its target. */
export const CUT = 0.15

const yearOf = iso => Number(iso.slice(0, 4))
const to10 = n => Math.round(n / 10) * 10

/** Whether the account can be kept: there are targets, and eating less some day is no risk. */
export function canBank(S, today = todayISO()) {
  const pr = profileOf(S, yearOf(today))
  return !(pr && noDeficit(pr)) && !!dayTargets(S, today, today)
}

/** The targets of the days gone by of this week and the last, to keep them through a change. */
export function heldTargets(S, today = todayISO()) {
  const out = {}
  for (let d = shiftDay(mondayOf(today), -7); d < today; d = shiftDay(d, 1)) {
    const k = S.nutrition?.bankHeld?.[d] ?? dayTargets(S, d, today)?.k
    if (k) out[d] = k
  }
  return out
}

// `need` kcal shared out among days that can give up `room` each: as evenly as they allow.
function share(need, days) {
  const cut = new Map()
  let left = need
  ;[...days].sort((a, b) => a.room - b.room).forEach((x, i) => {
    const c = Math.min(x.room, left / (days.length - i))
    cut.set(x.iso, c)
    left -= c
  })
  return { cut, left }
}

/**
 * The account of the week of day `d`, or null when it is off, cannot be kept or the week is to come:
 * { days, bal, saved, eaten, total, over, open, each, undone, gaps }
 *   days    Monday to Sunday, { iso, state, t, k, diff, to }. state: 'full' counts · 'gap' its diary
 *           is short, so it does not · 'today' · 'ahead'. t target, k eaten, diff what it adds to
 *           the account. `to`, on the days left: with savings, the most it could have if they were
 *           all kept for it; owing, what it would have to make its part up
 *   bal     kcal in the bank; negative, over
 *   eaten, total   of the days that count and those to come
 *   over    what today has taken
 *   open    days left to use it or make it up; each, the kcal that is for one of them
 *   undone  what is over and better let go
 */
export function bankOf(S, d = todayISO(), today = todayISO()) {
  const mon = mondayOf(d)
  if (!S.nutrition?.bank || mon > today || !canBank(S, today)) return null
  const end = shiftDay(mon, 6), yesterday = shiftDay(today, -1), past = end < today
  const full = new Map(fullDays(S, shiftDay(mon, -WINDOW), past ? end : yesterday).map(x => [x.d, Math.round(x.k)]))
  const days = Array.from({ length: 7 }, (_, i) => {
    const iso = shiftDay(mon, i)
    const t = (iso < today && S.nutrition.bankHeld?.[iso]) || dayTargets(S, iso, today).k
    if (iso > today) return { iso, state: 'ahead', t, k: 0, diff: 0 }
    if (iso === today) { const { k } = totals(dayEntries(S, iso)); return { iso, state: 'today', t, k, diff: Math.min(0, t - k) } }
    return full.has(iso) ? { iso, state: 'full', t, k: full.get(iso), diff: t - full.get(iso) }
      : { iso, state: 'gap', t, k: totals(dayEntries(S, iso)).k, diff: 0 }
  })
  const add = (l, f) => l.reduce((a, x) => a + f(x), 0)
  const counted = days.filter(x => x.state !== 'gap')
  const bal = add(days, x => x.diff), over = Math.abs(days.find(x => x.state === 'today')?.diff || 0)
  const floor = FLOOR[sexOf(S)]
  const open = days.filter(x => x.state === 'ahead' || (x.state === 'today' && x.k < x.t))
    .map(x => ({ ...x, room: Math.max(0, Math.min(x.t * CUT, x.t - floor, x.t - x.k)) }))
  let each = 0, undone = 0
  if (bal >= EVEN) {
    each = open.length ? to10(bal / open.length) : 0
    for (const x of days) if (open.some(o => o.iso === x.iso)) x.to = x.t + bal
  } else if (bal <= -EVEN) {
    const { cut, left } = share(-bal, open)
    for (const x of days) if (cut.get(x.iso) >= 5) x.to = to10(x.t - cut.get(x.iso))
    each = open.length ? to10((-bal - left) / open.length) : 0
    undone = to10(left)
  }
  return { days, bal, saved: bal + over, eaten: add(counted, x => x.k), total: add(counted, x => x.t), over, open: open.length, each, undone, gaps: 7 - counted.length, past }
}
