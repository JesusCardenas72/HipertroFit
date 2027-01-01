import { dockItems } from './workout-dock.js'
import { isWarmupRow, dropsOf, clustersOf } from './workout-model.js'
import { fmtSec, isBw, modeOf } from './history.js'
import { fmtNum } from './format.js'

/**
 * The "Board" view of a running workout: every exercise as a row, with its sets as squares beside
 * it, and one card below for the set in front. Everything here only reads — the board logs through
 * the same handlers as the other views, so choosing it changes how the session looks, not what it does.
 */

/** Still to do: not ticked, or ticked with drops waiting (a drop-set is one set, drops included). */
export const setPending = s => !s?.done || dropsOf(s).some(d => !d.done)

/**
 * The board's boxes, in session order: one per exercise or superset, `{ key, hue, current, members }`.
 * `hue` is the dock's colour for the superset (null for an exercise on its own), and each member is
 * `{ idx, pos, current, done }`, `pos` being its place in the superset (its letter and colour).
 */
export function boardUnits(entries, cur) {
  const list = Array.isArray(entries) ? entries : []
  return dockItems(list).map(item => ({
    key: item.indices.join(','),
    hue: item.indices.length > 1 ? item.hue : null,
    current: item.indices.includes(cur),
    members: item.indices.map((idx, pos) => {
      const sets = list[idx]?.sets || []
      return { idx, pos, current: idx === cur, done: sets.length > 0 && !sets.some(setPending) }
    }),
  }))
}

/** What a square says under its number: "100×8", "12" with no weight, "0:45", "20 min". */
export function squareLabel(entry, row) {
  const cfg = { ...(entry?.target || {}), id: entry?.id }
  const mode = modeOf(cfg)
  if (mode === 'cardio') return `${fmtNum(row.min || 0)} min`
  if (mode === 'time') return fmtSec(row.sec)
  if (isBw(cfg)) return row.w > 0 ? `+${fmtNum(row.w)}×${row.r || 0}` : `×${row.r || 0}`
  return `${fmtNum(row.w || 0)}×${row.r || 0}`
}

/**
 * What an exercise that is not in front says under its name: the next work set to do (the last one
 * once all are done), as "70 kg × 10 · RIR 2", "+10 kg × 8", "×12", "0:45", "20 min · 8 km/h".
 */
export function rowAim(entry, unit = 'kg') {
  const sets = entry?.sets || []
  const work = sets.filter(s => !isWarmupRow(s))
  const s = work.find(setPending) || work[work.length - 1] || sets[sets.length - 1]
  if (!s) return ''
  const cfg = { ...(entry.target || {}), id: entry.id }
  const mode = modeOf(cfg)
  if (mode === 'cardio') return `${fmtNum(s.min || 0)} min` + (s.speed > 0 ? ` · ${fmtNum(s.speed)} km/h` : '')
  if (mode === 'time') return fmtSec(s.sec) + (s.w > 0 ? ` · ${fmtNum(s.w)} ${unit}` : '')
  const load = isBw(cfg) ? (s.w > 0 ? `+${fmtNum(s.w)} ${unit} ` : '') : `${fmtNum(s.w || 0)} ${unit} `
  const effort = s.rir != null ? ` · RIR ${fmtNum(s.rir)}` : s.rpe != null ? ` · RPE ${fmtNum(s.rpe)}` : ''
  return `${load}×${load ? ' ' : ''}${s.r || 0}${effort}`
}

/**
 * What the wheels can turn in one set: the set itself, then each of its drops or bursts, as
 * `{ kind: 'set' | 'drop' | 'burst', at, w, r, done }`. A rest-pause row logs the reps of the whole
 * set, so its own part is what is left without the bursts; a burst is ticked with its set.
 */
export function setParts(row) {
  const bursts = clustersOf(row)
  return [
    { kind: 'set', at: 0, w: row?.w, r: bursts.length ? Math.max(0, (row.r || 0) - burstReps(row)) : row?.r, done: !!row?.done },
    ...dropsOf(row).map((d, at) => ({ kind: 'drop', at, w: d.w, r: d.r, done: !!d.done })),
    ...bursts.map((c, at) => ({ kind: 'burst', at, w: row.w, r: c.r, done: !!row.done })),
  ]
}

/** The reps a rest-pause row's bursts add to its first part; 0 for any other. */
export const burstReps = row => clustersOf(row).reduce((n, c) => n + (c.r || 0), 0)

const partState = row => setParts(row).map(p => p.kind + (p.done ? '1' : '0')).join()

/** Remember the part of a set tapped on its card, with enough to tell later whether it still stands. */
export const partPick = (row, part) => ({ part, state: partState(row) })

/**
 * The part of the set the wheels are on: the one tapped until something of the set is ticked, added
 * or removed; else the first drop waiting once the set itself is ticked (they follow with no rest),
 * else the set.
 */
export function partFocus(row, pick) {
  const parts = setParts(row)
  if (pick && parts[pick.part] && pick.state === partState(row)) return pick.part
  return row?.done ? Math.max(0, parts.findIndex(p => p.kind === 'drop' && !p.done)) : 0
}

/**
 * One square per set: `{ set, num, warm, done, fail, label, drops, bursts }`. Numbering restarts
 * per phase, as in every other view: after two warm-ups the first work set is still 1.
 */
export function boardSquares(entry) {
  const count = { true: 0, false: 0 }
  return (entry?.sets || []).map((row, set) => {
    const warm = isWarmupRow(row)
    return {
      set, warm, num: ++count[warm], done: !setPending(row), fail: row.fail === true && !warm,
      label: squareLabel(entry, row), drops: dropsOf(row).length, bursts: clustersOf(row).length,
    }
  })
}

/**
 * How far the rows have to be scrolled for the exercise in front to be in sight: all of its box
 * (a superset whole) when there is room for it, else its own row, else that row's top. `null` when
 * nothing has to move. Every measure is in the list's own coordinates.
 */
export function boardScroll({ box, row, scroll, view, gap = 6 }) {
  const span = [box, row].find(s => s && s.bottom - s.top + 2 * gap <= view) || (row && { top: row.top, bottom: row.top })
  if (!span) return null
  const low = span.bottom + gap - view, high = Math.max(0, span.top - gap)
  if (scroll > high || span.bottom === span.top) return scroll === high ? null : high
  return scroll < low ? low : null
}

/** Remember a set tapped on the board, with enough to tell later whether it is still that set. */
export function boardPick(entries, idx, set) {
  const entry = entries?.[idx]
  if (!entry?.sets?.[set]) return null
  return { idx, set, id: entry.id, count: entry.sets.length, pending: setPending(entry.sets[set]) }
}

/**
 * The set the card shows for the exercise in front: the one tapped, while it still is the same set
 * in the same state, else the next one to do, else the last (all done: how it ended). Ticking the
 * tapped set off, adding or removing sets and moving to another exercise all let go of the tap, so
 * the card moves on by itself. -1 without sets.
 */
export function boardFocus(entries, cur, pick) {
  const entry = entries?.[cur]
  const sets = entry?.sets || []
  if (pick && pick.idx === cur && pick.id === entry?.id && pick.count === sets.length
    && sets[pick.set] && setPending(sets[pick.set]) === pick.pending) return pick.set
  const next = sets.findIndex(setPending)
  return next >= 0 ? next : sets.length - 1
}
