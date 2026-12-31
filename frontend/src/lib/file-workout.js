// Filing what has been done in the running session: every set goes to history on the day it was
// done, whether the session is paused, resumed another day or finished.
//
// A finished set carries `at`, when it was ticked (stampSets). Once filed it carries `fd`:
// { w: the workout it is in, s: how it was filed }, so it is never filed twice and a correction
// made to it later in the session reaches history. Neither mark is written to history.
//
// Pure: takes the state, returns a patch.
import { buildCompletedWorkout } from './finish-workout.js'
import { insertChronological } from './backfill.js'
import { bestWeightFor, workoutVolume } from './history.js'
import { isWarmupRow } from './workout-model.js'
import { isoOf } from './format.js'
import { setOfGroup, weightOf } from './exercise-links.js'

const MIN = 60000
const LEAD = 3 * MIN         // a set's own time, before the tick
const LONG = 180 * MIN       // a first set this late: the session was opened and left

/** Notes when each set was ticked. `active` is the store's draft; a past workout has no clock. */
export function stampSets(active, now = Date.now()) {
  if (!active || active.backfill || !Array.isArray(active.entries)) return
  for (const e of active.entries) for (const s of (e && e.sets) || []) {
    if (s.done && !s.at) s.at = now
    else if (!s.done && s.at) delete s.at
  }
}

const clean = ({ at, fd, ...set }) => set
const sign = s => JSON.stringify(clean(s))
const topOf = e => Math.max(0, ...e.sets.filter(s => s.done && !isWarmupRow(s)).map(s => s.w || 0))
const withVolume = w => ({ ...w, vol: workoutVolume(w) })

// Sets filed before and corrected since: history follows, unless it was changed there too.
function reconcile(workouts, entries) {
  const changed = entries.flatMap(e => e.sets.filter(s => s.fd && !(s.done && sign(s) === s.fd.s)).map(s => ({ id: e.id, s })))
  if (!changed.length) return { workouts, entries }
  let list = workouts
  for (const { id, s } of changed) {
    list = list.flatMap(w => {
      if (w.id !== s.fd.w) return [w]
      let hit = false
      const es = w.entries.map(e => {
        const k = hit || e.id !== id ? -1 : e.sets.findIndex(x => JSON.stringify(x) === s.fd.s)
        if (k < 0) return e
        hit = true
        return { ...e, sets: s.done ? e.sets.map((x, i) => (i === k ? clean(s) : x)) : e.sets.filter((_, i) => i !== k) }
      }).filter(e => e.sets.some(x => x.done))
      return !hit ? [w] : es.length ? [withVolume({ ...w, entries: es })] : []
    })
  }
  return {
    workouts: list,
    entries: entries.map(e => ({
      ...e,
      sets: e.sets.map(s => {
        if (!s.fd) return s
        if (s.done) return { ...s, fd: { ...s.fd, s: sign(s) } }
        const { fd, ...rest } = s
        return rest
      }),
    })),
  }
}

// The same session on the same day is one workout: the new sets join it.
function join(rec, w) {
  const used = new Set()
  const entries = rec.entries.slice()
  for (const e of w.entries) {
    const k = rec.entries.findIndex((x, i) => x.id === e.id && !used.has(i))
    if (k < 0) { entries.push(e); continue }
    used.add(k)
    entries[k] = { ...entries[k], ...e, sets: [...entries[k].sets, ...e.sets] }
  }
  return {
    ...rec, ...w, id: rec.id, start: rec.start, end: rec.end + (w.end - w.start), entries,
    prs: [...new Set([...(rec.prs || []), ...(w.prs || [])])],
  }
}

/**
 * Files the sets of session `A` done and not filed yet. Returns { workouts, exWeights, active,
 * prs, added }: `active` is the session with those sets marked, `added` the sets just filed as
 * entries (what a record is judged on), `prs` the exercises with a new best weight.
 *
 * `final` finishes the session: the last part becomes the session itself — it takes its id and
 * drops `partial` — and carries the sets left undone, as a session finished early always has. A
 * session done in one go is written exactly as it always was.
 */
export function fileSession(S, A, { now = Date.now(), final = false, snapshotFor } = {}) {
  const today = isoOf(new Date(now))
  const fixed = reconcile(S.workouts || [], A.entries.map(e => ({ ...e, sets: e.sets || [] })))
  let workouts = fixed.workouts
  const entries = fixed.entries
  const exWeights = { ...(S.exWeights || {}) }
  const mine = w => w.session === A.id
  const dayOf = s => (s.at ? isoOf(new Date(s.at)) : A.d)
  const pending = entries.flatMap(e => e.sets.filter(s => s.done && !s.fd))
  const days = [...new Set(pending.map(dayOf))].sort()
  const since = A.start + (A.filedMs || 0)
  const prs = new Set(), added = []
  const split = !final || days.length > 1 || workouts.some(mine)

  days.forEach((d, n) => {
    const last = n === days.length - 1
    const at = pending.filter(s => dayOf(s) === d).map(s => s.at).filter(Boolean)
    const first = at.length ? Math.min(...at) : null
    const start = first != null && (n > 0 || first - since > LONG) ? first - LEAD : since
    const end = Math.max(start, last && (d === today || !at.length) ? now : Math.max(...at))
    const take = entries.map(e => {
      const own = e.sets.some(s => s.done && !s.fd && dayOf(s) === d)
      return { ...e, sets: !own ? [] : e.sets.filter(s => (s.done ? !s.fd && dayOf(s) === d : final && last)).map(clean) }
    })
    const w = buildCompletedWorkout({ ...A, d, start, entries: take }, { end, snapshotFor })
    for (const e of w.entries) {
      const mx = topOf(e)
      if (mx > 0 && mx > bestWeightFor({ workouts }, e.id)) { w.prs.push(e.id); prs.add(e.id) }
      const top = Math.max(mx, e.topW || 0), cur = weightOf({ exWeights }, e.id)
      if (top > 0 && (!cur || top > cur.w)) setOfGroup(exWeights, e.id, { w: top, d })
      added.push(e)
    }
    if (split) { w.id = A.id + '-' + d; w.session = A.id; w.partial = true }
    const same = workouts.find(x => mine(x) && x.d === d)
    workouts = same ? workouts.map(x => (x === same ? withVolume(join(x, w)) : x)) : insertChronological(workouts, withVolume(w))
    const id = same ? same.id : w.id
    entries.forEach(e => { e.sets = e.sets.map(s => (s.done && !s.fd && dayOf(s) === d ? { ...s, fd: { w: id, s: sign(s) } } : s)) })
  })

  if (final) {
    const parts = workouts.filter(mine)
    const end = parts[parts.length - 1]
    if (end) {
      const { partial, ...whole } = end
      workouts = workouts.map(w => (w === end ? { ...whole, id: A.id } : w))
    } else if (!days.length) {
      workouts = insertChronological(workouts, withVolume(buildCompletedWorkout(A, { end: now, snapshotFor })))
    }
  }
  return {
    workouts, exWeights, prs: [...prs], added,
    active: { ...A, entries, ...(days.length ? { filedMs: Math.max(0, now - A.start) } : {}) },
  }
}

/** The whole session, however many days it took, as one workout: what its summary shows. */
export const wholeSession = (A, now = Date.now()) => {
  const w = buildCompletedWorkout({ ...A, entries: A.entries.map(e => ({ ...e, sets: e.sets.map(clean) })) }, { end: now })
  return withVolume(w)
}
