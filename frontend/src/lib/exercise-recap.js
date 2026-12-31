import { modeOf } from './history.js'
import { isWarmupRow } from './workout-model.js'
import { sameEx } from './exercise-links.js'

/**
 * The one-line recap the running workout prints under an exercise's name: its record set and
 * the top set of each of the last `n` sessions it was logged in.
 *
 * Everything is read from the EXERCISE's whole history — every finished workout that holds it,
 * whichever routine it came from (or none). That is the same history the progression engine
 * reads (sessionsFor / lastEntryFor), so what you see is what the next prescription is built on.
 *
 * Only finished work sets count: warm-ups are prep, not a performance. A set's rank depends on
 * the mode — loaded reps by weight then reps, timed holds by seconds then weight, cardio by
 * minutes then speed — so a bodyweight lift (weight 0) ranks by reps on its own.
 *
 * `cfg` is today's config for the exercise (its `mode`): a plank trained for time ranks by
 * seconds even though the library calls it a rep exercise.
 *
 * The workout being trained right now never counts, even if a copy of it already sits in the
 * history (a past session reopened for editing): the line is about what came before today.
 * `S.active.id` names it.
 *
 * Returns `{ mode, record, recent }`: `record` is `{ set, d }` or null, `recent` newest first,
 * each `{ set, d }`.
 */
export function exerciseRecap(S, exId, cfg = null, n = 3) {
  const workouts = (S && S.workouts) || []
  const mode = modeOf({ ...(cfg || {}), id: exId })
  const better = betterFor(mode)
  const current = S && S.active ? S.active.id : null
  let record = null
  const recent = []
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i]
    if (current != null && (w.id === current || w.session === current)) continue
    let top = null
    ;(w.entries || []).forEach(e => {
      if (!sameEx(e.id, exId)) return
      ;(e.sets || []).forEach(s => {
        if (!s || !s.done || isWarmupRow(s)) return
        if (!top || better(s, top)) top = s
      })
    })
    if (!top) continue
    if (recent.length < n) recent.push({ set: top, d: w.d })
    // Walking newest to oldest, a tie keeps the newer set: the record is the latest time you did it.
    if (!record || better(top, record.set)) record = { set: top, d: w.d }
  }
  return { mode, record, recent }
}

const num = v => Number(v) || 0

function betterFor(mode) {
  if (mode === 'cardio') return (a, b) => num(a.min) > num(b.min) || (num(a.min) === num(b.min) && num(a.speed) > num(b.speed))
  if (mode === 'time') return (a, b) => num(a.sec) > num(b.sec) || (num(a.sec) === num(b.sec) && num(a.w) > num(b.w))
  return (a, b) => num(a.w) > num(b.w) || (num(a.w) === num(b.w) && num(a.r) > num(b.r))
}
