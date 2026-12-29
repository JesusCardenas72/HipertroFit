// A session trained in several goes: each time it is paused, what was done is filed in history on
// the day it was done (lib/file-workout.js), so one session can be several workouts.
//
//   w.session   — the id of the session a part belongs to
//   w.partial   — it is not the part that finished the session. Its sets, volume and time count
//                 like any other's, but it is not a session of the microcycle: only the one that
//                 finishes it is, so a session counts once however many days it took.
//
// What decides the next loads asks "what did you do last time", and half an exercise is not an
// answer. Those readers go through wholeWorkouts, which puts a split exercise back together.

import { isWarmupRow } from './workout-model.js'

export const isPartial = w => !!w && w.partial === true
const sessionOf = w => w.session || null

/** The sets of a running or paused session that no workout holds yet, as a session. */
export const unfiledOf = p => ({
  ...p,
  entries: (p.entries || []).map(e => ({ ...e, sets: (e.sets || []).filter(s => !(s.done && s.fd)) })),
})

/**
 * S.workouts as the progression reads them: an exercise done in several parts of a session is one
 * entry, on the day of its last part. Left out are the running session's own parts — they are
 * today's work, not last time's — and an exercise a paused session still has work sets of.
 */
export function wholeWorkouts(S) {
  const list = (S && S.workouts) || []
  if (!list.some(sessionOf)) return list
  const active = S.active?.id
  const open = new Map((Array.isArray(S.paused) ? S.paused : []).filter(p => p && p.id).map(p => [p.id,
    new Set((p.entries || []).filter(e => (e.sets || []).some(s => !s.done && !isWarmupRow(s))).map(e => e.id))]))
  const out = []
  const feels = new Map()
  const held = new Map()   // session → its later parts' entries by exercise, walking newest first
  for (let i = list.length - 1; i >= 0; i--) {
    const w = list[i], id = sessionOf(w)
    if (!id) { out.push(w); continue }
    if (id === active) continue
    const later = held.get(id) || held.set(id, new Map()).get(id)
    const entries = []
    for (const e of w.entries || []) {
      if (open.get(id)?.has(e.id)) continue
      const into = later.get(e.id)
      if (into) { into.sets = [...e.sets, ...into.sets]; continue }
      const copy = { ...e }
      later.set(e.id, copy)
      entries.push(copy)
    }
    // How the muscles answered is asked once, when the session is finished: it is of all of it.
    if (w.feel) feels.set(id, w.feel)
    out.push({ ...w, entries, ...(feels.has(id) ? { feel: feels.get(id) } : {}) })
  }
  return out.reverse()
}
