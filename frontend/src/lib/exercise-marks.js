import { isBw, fmtSec, metricRowsForEntry, modeOf } from './history.js'
import { sameEx } from './exercise-links.js'
import { isDeloadWorkout } from './mesocycle.js'
import { wholeWorkouts } from './workout-parts.js'
import { fmtNum } from './format.js'

/**
 * What an exercise's past sessions say about its overload: each one summed up as
 * "sets × weight × reps, RIR", and whether it went over the one before. The board draws the last
 * ones as steps under the exercise's name, and its progress sheet lists them all.
 *
 * A session is summed up by the sets at its heaviest weight, `n` of them, with the reps they range
 * over and the hardest effort among them; `more` is how many lighter sets it had besides, so that
 * a pyramid never reads as three sets at its top weight. A timed hold counts all its sets, cardio
 * its minutes.
 */

const num = v => Number(v) || 0
const span = list => [Math.min(...list), Math.max(...list)]
const sum = list => list.reduce((a, b) => a + b, 0)

function markOf(sets, mode) {
  if (mode === 'cardio') {
    const min = sum(sets.map(s => num(s.min))), speed = Math.max(...sets.map(s => num(s.speed)))
    return { n: sets.length, more: 0, min, speed, keys: [min, speed] }
  }
  if (mode === 'time') {
    const sec = span(sets.map(s => num(s.sec))), w = Math.max(...sets.map(s => num(s.w)))
    return { n: sets.length, more: 0, sec, w, keys: [sec[1], w, sum(sets.map(s => num(s.sec)))] }
  }
  const w = Math.max(...sets.map(s => num(s.w)))
  const top = sets.filter(s => num(s.w) === w)
  const reps = top.map(s => num(s.r))
  return { n: top.length, more: sets.length - top.length, w, r: span(reps), ...effortOf(top), keys: [w, sum(reps)] }
}

// The set taken closest to failure speaks for the session.
function effortOf(sets) {
  const of = f => sets.map(s => s[f]).filter(v => v != null && v !== '').map(Number).filter(Number.isFinite)
  const rir = of('rir')
  if (rir.length) return { rir: Math.min(...rir) }
  const rpe = of('rpe')
  return rpe.length ? { rpe: Math.max(...rpe) } : {}
}

/**
 * Over (> 0), level with (0) or under (< 0) another session: the weight decides, then the reps done
 * with it across its sets, then the effort — the same work with more in reserve is progress too.
 * Effort only counts when both sessions logged it the same way.
 */
export function compareMarks(a, b) {
  for (let i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return a.keys[i] - b.keys[i]
  if (a.rir != null && b.rir != null) return a.rir - b.rir
  if (a.rpe != null && b.rpe != null) return b.rpe - a.rpe
  return 0
}

/**
 * Every past session of the exercise, newest first: `{ d, sets, target, tone, deload, … }`.
 * `tone` is 'up', 'same' or 'down' against the session before it, 'first' when there is none, and
 * 'deload' for one that was lighter on purpose: nothing is measured against those. `cfg` is today's
 * config for the exercise (its `mode`). The session being trained never counts.
 */
export function exerciseMarks(S, exId, cfg = null) {
  const mode = modeOf({ ...(cfg || {}), id: exId })
  const current = S?.active?.id
  const out = []
  let before = null
  for (const w of wholeWorkouts(S)) {
    if (current != null && w.id === current) continue
    const entries = (w.entries || []).filter(e => sameEx(e.id, exId))
    const sets = entries.flatMap(e => metricRowsForEntry(e, mode))
    if (!sets.length) continue
    const mark = { d: w.d, mode, sets, target: entries[0].target || null, deload: isDeloadWorkout(w), ...markOf(sets, mode) }
    if (mark.deload) mark.tone = 'deload'
    else {
      const diff = before ? compareMarks(mark, before) : null
      mark.tone = diff == null ? 'first' : diff > 0 ? 'up' : diff < 0 ? 'down' : 'same'
      before = mark
    }
    out.push(mark)
  }
  return out.reverse()
}

/**
 * How high each of these sessions stands among them, 0 to 1: its place from the weakest to the
 * strongest, not its kilos, so one more rep is a step as visible as another plate.
 */
export function markLevels(marks) {
  const under = marks.map(m => marks.filter(x => compareMarks(x, m) < 0).length)
  const top = Math.max(0, ...under)
  return under.map(n => (top ? n / top : 0.5))
}

const range = ([lo, hi], f = String) => (lo === hi ? f(hi) : `${f(lo)}–${f(hi)}`)

/** `{ text, effort }`: "3×80×8–10" and "R2" (reps in reserve) or "@8" (RPE), '' when not logged. */
export function markLabel(m, exId) {
  const effort = m.rir != null ? 'R' + fmtNum(m.rir) : m.rpe != null ? '@' + fmtNum(m.rpe) : ''
  if (m.mode === 'cardio') return { text: `${fmtNum(m.min)} min` + (m.speed ? ` · ${fmtNum(m.speed)}` : ''), effort: '' }
  if (m.mode === 'time') return { text: `${m.n}×${range(m.sec, fmtSec)}` + (m.w ? ` · ${fmtNum(m.w)}` : ''), effort }
  const bw = isBw({ ...(m.target || {}), id: exId })
  const load = bw ? (m.w > 0 ? `+${fmtNum(m.w)}×` : '') : `${fmtNum(m.w)}×`
  return { text: `${m.n}×${load}${range(m.r)}` + (m.more ? ` +${m.more}` : ''), effort }
}
