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
