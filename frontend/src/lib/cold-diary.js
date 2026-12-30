// The old months of the food diary, out of localStorage.
//
// The diary grows about 1 MB a year and localStorage holds some 5 MB for everything, so once the
// saved state passes BUDGET its oldest months move to IndexedDB (lib/diary-db.js). In memory
// nothing changes: S.foodLog is always whole, and so is what is synced, exported and mirrored to
// the phone's file. Only the copy in localStorage is short, with a `_cold` note of what it left out.
//
// The rule that keeps it safe: a month leaves localStorage only once the database has confirmed
// that very content, and one that is edited goes back to localStorage until it is confirmed again.
// Whatever is in localStorage therefore always wins. Pure; store/useStore.js wires it.

export const BUDGET = 1_500_000   // characters

const MONTH = /^\d{4}-\d\d$/
export const monthOf = e => String(e?.d ?? '').slice(0, 7)

function byMonth(log) {
  const out = new Map()
  for (const e of log) {
    const m = monthOf(e)
    if (!out.has(m)) out.set(m, [])
    out.get(m).push(e)
  }
  return out
}

/**
 * What localStorage keeps, given the months the database holds (`stored`: month → its JSON):
 * `hot`, the entries to write there; `cold`, { month: how many } left out; `changed`, the months
 * whose content in the database is no longer this one ('[]' for one emptied, so nothing deleted
 * stays behind).
 */
export function splitLog(log, stored) {
  const months = byMonth(log), cold = {}, changed = new Map()
  for (const [m, json] of stored) {
    const l = months.get(m) || [], now = JSON.stringify(l)
    if (now !== json) changed.set(m, now)
    else if (l.length) cold[m] = l.length
  }
  return { hot: Object.keys(cold).length ? log.filter(e => !(monthOf(e) in cold)) : log, cold, changed }
}

/** The oldest months to move so that `over` characters are freed: month → JSON. This month and the
 *  one before never move, being the ones still written to. */
export function monthsToMove(log, stored, over, today) {
  const [y, m] = today.split('-').map(Number)
  const keep = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  const out = new Map()
  const months = byMonth(log)
  for (const k of [...months.keys()].filter(k => MONTH.test(k) && k < keep && !stored.has(k)).sort()) {
    if (over <= 0) break
    const json = JSON.stringify(months.get(k))
    out.set(k, json)
    over -= json.length
  }
  return out
}

/** The whole diary again: the months read back ([[month, entries]]), then what localStorage had,
 *  which wins when both hold the same record. */
export function joinLog(hot, months) {
  const ids = new Set(hot.map(e => e.id))
  return [...months.slice().sort((a, b) => a[0].localeCompare(b[0])).flatMap(([, l]) => l.filter(e => !ids.has(e.id))), ...hot]
}
