// A workout left paused instead of finished.
//
// Pausing takes the running session (S.active) off the screen and keeps it whole in `S.paused`:
// its sets, their order and the one it was on. What was done in it is filed in history there and
// then, on the day it was done (lib/file-workout.js), marked as part of a session not finished yet
// (lib/workout-parts.js); what is left waits.
//
// It can be taken up again any day, for as long as it is there — other sessions, or a new
// microcycle, may come in between. Only finishing it makes it a session of the microcycle, the one
// running that day. Several can be paused at once; resuming needs the running one out of the way
// first, so there is still only one session on screen at a time.

import { fileSession } from './file-workout.js'
import { unfiledOf } from './workout-parts.js'
import { todayISO } from './format.js'

/** Every well-formed paused session, the most recently paused first. */
export const pausedList = S =>
  (Array.isArray(S && S.paused) ? S.paused : [])
    .filter(p => p && p.id && typeof p.d === 'string' && Array.isArray(p.entries))
    .sort((a, b) => (b.pausedAt || 0) - (a.pausedAt || 0))

/** The paused session of a routine, or null. A freestyle session (no routine) has none. */
export const pausedFor = (S, routineId) =>
  (routineId && pausedList(S).find(p => p.routineId === routineId)) || null

/** The session paused on `iso`, the most recently paused when there are several. */
export const pausedOn = (S, iso) => pausedList(S).find(p => p.d === iso) || null

/** The sets paused sessions hold that history does not: those paused before pausing filed them. */
export const unfiledPaused = S => pausedList(S).map(unfiledOf)

const without = (S, id) => pausedList(S).filter(p => p.id !== id)

/**
 * What pausing the running session writes, as a patch for S — or null when there is nothing to
 * pause. A past workout being logged has no clock to stop and is not paused.
 */
export function pauseActive(S, now = Date.now(), snapshotFor) {
  const A = S && S.active
  if (!A || A.backfill || !Array.isArray(A.entries)) return null
  const { active, workouts, exWeights } = fileSession(S, A, { now, snapshotFor })
  return { active: null, workouts, exWeights, paused: [...without(S, A.id), { ...active, pausedAt: now }] }
}

// A session paused before its sets were filed on pausing: they go to the day it was paused on.
const settled = (S, p, snapshotFor) => fileSession(S, p, { now: Number(p.pausedAt) || Date.now(), snapshotFor })

/**
 * What resuming a paused session writes, as a patch for S — or null when it cannot be: no such
 * session, or another one already on screen.
 *
 * It comes back as the running session with the time it had been trained for: its clock is set so
 * the time it spent paused does not count. From here on its sets are today's.
 */
export function resumePaused(S, id, now = Date.now(), today = todayISO(), snapshotFor) {
  if (!S || S.active) return null
  const p = pausedList(S).find(x => x.id === id)
  if (!p) return null
  const { active, workouts, exWeights } = settled(S, p, snapshotFor)
  const { pausedAt, ...session } = active
  const trained = Math.max(0, (Number(pausedAt) || now) - (Number(p.start) || now))
  return { active: { ...session, d: today, start: now - trained }, workouts, exWeights, paused: without(S, id) }
}

/** What dropping a paused session writes, as a patch for S: what was left to do goes, what was
 *  done stays in history. */
export function discardPaused(S, id, snapshotFor) {
  const p = pausedList(S).find(x => x.id === id)
  if (!p) return { paused: without(S, id) }
  const { workouts, exWeights } = settled(S, p, snapshotFor)
  return { workouts, exWeights, paused: without(S, id) }
}
