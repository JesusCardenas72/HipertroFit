// One exercise, one history, whichever database it came from.
//
// The app holds exercises from several databases: MoveKit (the main one), the ExerciseDB catalogue
// it always had, and what the user imported from RepDB, GymBells, LibreFit or Exercise API, or wrote
// by hand. The same lat pulldown can be in all of them, each with its own id. This module says which
// ids are one exercise, and everything that asks "what did I do last time" compares with it.
//
// A session keeps the id it was logged with: nothing is rewritten, so undoing a link gives both
// histories back as they were. What ties ids together, strongest first:
//   1. S.exLinks — what the user decided on the exercise's sheet: { id: the exercise it is, or '' for
//      "none, keep it apart" }.
//   2. An imported exercise's `src`, through the reviewed table of exercise-source-links.js.
//   3. The reviewed table between MoveKit and the old catalogue (movekit-data.js).
//
// Every group is named by one id, its key: the catalogue's exercise when there is one.

import { MOVEKIT_SHARED, REPEATED } from './movekit-data.js'
import { SOURCE_LINKS } from './exercise-source-links.js'

// id → key, for the catalogue's own repeats.
const CATALOGUE_KEY = new Map()
for (const { ids } of Object.values(MOVEKIT_SHARED)) for (const id of ids) CATALOGUE_KEY.set(id, ids[0])
for (const ids of REPEATED) for (const id of ids) CATALOGUE_KEY.set(id, ids[0])

/** Whether this catalogue row is another one written twice. */
export const isRepeat = id => (CATALOGUE_KEY.get(id) || id) !== id

let customs = new Map()   // custom id → its src, or ''
let userLinks = {}
let keys = new Map()      // id → key, filled as asked
let groups = null         // key → ids, built the first time a group is asked for

const reset = () => { keys = new Map(); groups = null }

/** The user's own exercises, so the imported ones find their catalogue twin. */
export function linkCustoms(list) {
  customs = new Map((list || []).filter(e => e && e.id).map(e => [e.id, e.src || '']))
  reset()
}

/** S.exLinks, pushed in by the store like the custom exercises. */
export function registerExerciseLinks(map) {
  const next = map && typeof map === 'object' ? map : {}
  if (next === userLinks) return
  userLinks = next
  reset()
}

// The next id towards the key, or null at the end of the way.
function step(id) {
  if (Object.prototype.hasOwnProperty.call(userLinks, id)) return userLinks[id] || null
  return SOURCE_LINKS[customs.get(id)] || CATALOGUE_KEY.get(id) || null
}

/** The id that names this exercise's group: the same for every id of one exercise. */
export function exKey(id) {
  const known = keys.get(id)
  if (known !== undefined) return known
  const seen = new Set([id])
  let at = id
  for (let next = step(at); next && !seen.has(next); next = step(at)) { seen.add(next); at = next }
  // Links in a circle (two devices, each linking the other way) name the group by its lowest id.
  const loop = step(at)
  if (loop && loop !== at) {
    const ring = [at]
    for (let next = loop; next && next !== at && ring.length <= seen.size; next = step(next)) ring.push(next)
    at = ring.sort()[0]
  }
  keys.set(id, at)
  return at
}

/** Whether two ids are the same exercise. */
export const sameEx = (a, b) => a === b || (!!a && !!b && exKey(a) === exKey(b))

function groupsOf() {
  if (groups) return groups
  groups = new Map()
  for (const id of new Set([...CATALOGUE_KEY.keys(), ...customs.keys(), ...Object.keys(userLinks)])) {
    const key = exKey(id)
    if (!groups.has(key)) groups.set(key, new Set([key]))
    groups.get(key).add(id)
  }
  return groups
}

/** Every id of this exercise's group, `id` first. */
export function idsOf(id) {
  const all = groupsOf().get(exKey(id))
  return all ? [id, ...[...all].filter(x => x !== id)] : [id]
}

/**
 * What a map keyed by exercise id (S.exDefaults, S.exNotes…) holds for this exercise: under its own
 * id, or else under another of its group.
 */
export function ofGroup(map, id) {
  if (!map) return undefined
  if (map[id] !== undefined) return map[id]
  for (const x of idsOf(id)) if (map[x] !== undefined) return map[x]
  return undefined
}

/**
 * Writes that value (undefined clears it) into the map itself: under `id` and wherever else the
 * group already had one, so no other id of the exercise is left answering with the old one.
 */
export function setOfGroup(map, id, value) {
  for (const x of idsOf(id)) {
    if (value === undefined) delete map[x]
    else if (x === id || map[x] !== undefined) map[x] = value
  }
  return map
}

/** The confirmed working weight { w, d } of an exercise: the heaviest of its group's. */
export function weightOf(S, id) {
  let best
  for (const x of idsOf(id)) {
    const cur = S?.exWeights?.[x]
    if (cur && (!best || cur.w > best.w)) best = cur
  }
  return best
}

/** `ids` with one id per exercise, the first of each group. */
export function oneOfEach(ids) {
  const seen = new Set()
  return (ids || []).filter(id => { const k = exKey(id); return !seen.has(k) && seen.add(k) })
}

/** The entry of this exercise in a workout: the one logged with that very id, or with a twin's. */
export function entryIn(workout, id) {
  const list = workout?.entries || []
  return list.find(e => e.id === id) || list.find(e => sameEx(e.id, id))
}

/**
 * Says in S.exLinks that `id` is the same exercise as `to` ('' = as no other). A link that only
 * repeats what the tables already say is dropped. Mutates `s`.
 */
export function linkExercise(s, id, to) {
  const links = { ...(s.exLinks || {}) }
  delete links[id]
  const own = customs.get(id)
  const base = SOURCE_LINKS[own] || CATALOGUE_KEY.get(id) || ''
  if ((to || '') !== (base === id ? '' : base)) links[id] = to || ''
  s.exLinks = links
}

/** A map keyed by group ({ [exKey]: value }) answering for every id of each group. */
export function perId(byKey) {
  const out = {}
  for (const key in byKey) for (const id of idsOf(key)) out[id] = byKey[key]
  return out
}
