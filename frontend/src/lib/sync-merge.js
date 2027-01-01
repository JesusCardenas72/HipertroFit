// Multi-device sync: a three-way merge of the app state.
//
// The server keeps one state blob per account. Two devices that both changed it since they last
// synced must not overwrite each other (a session logged offline on the phone, a setting changed
// on the desktop meanwhile). So every device remembers a *fingerprint* of the state it last
// agreed on with the server — hashes only, per top-level key and per item of the lists — and
// merges against it: whatever only one side changed is taken from that side, additions on either
// side are kept, a deletion is honoured unless the other side edited that same item, and only a
// true conflict (both sides edited the same item or setting) falls back to the newer side.
//
// Pure and framework-free; the store (store/useStore.js) wires it to the API.

// Never merged: the in-progress workout belongs to the device running it, and _ts/_rev are sync
// bookkeeping, not data.
const SKIP = new Set(['_ts', '_rev', 'active'])

// Lists of records merged item by item, by this field ('id' unless listed here).
const KEY_FIELD = { bodyweight: 'd' }

// Plain objects keyed by exercise/day/group id, merged entry by entry. Any other object
// (program, meso, reminder, planGen…) is one setting and is taken whole from one side, so a
// program's sequence never ends up glued to another program's start date.
const MAP_KEYS = new Set([
  'exWeights', 'exDefaults', 'exNames', 'exMuscles', 'exPatterns', 'exLinks', 'week', 'dayPlan', 'volumePriority',
  'foodPrefs', 'water', 'steps', 'stepsAuto',
])

// Lists kept in chronological order after a merge has interleaved both sides.
const SORT_KEY = {
  workouts: w => (typeof w.start === 'number' ? w.start : Date.parse(w.d) || 0),
  bodyweight: b => Date.parse(b.d) || 0,
  foodLog: e => (Date.parse(e.d) || 0) + (e.t || 0) % 86400000,
}

// FNV-1a, 32 bits, plus the length — a change detector, not a security boundary.
export function hashStr(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + '.' + s.length.toString(36)
}
const hashOf = v => hashStr(JSON.stringify(v) ?? 'undefined')

const isPlainObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const keyFieldOf = k => KEY_FIELD[k] || 'id'

// 'items' (records with a unique key), 'vals' (primitives), 'map', 'empty' (an empty list fits
// either list kind) or null (taken whole).
function kindOf(k, v) {
  if (Array.isArray(v)) {
    if (!v.length) return 'empty'
    if (v.every(x => x === null || typeof x !== 'object')) return 'vals'
    const f = keyFieldOf(k)
    const ids = new Set()
    for (const x of v) {
      if (!isPlainObj(x) || x[f] === undefined || x[f] === null || ids.has(String(x[f]))) return null
      ids.add(String(x[f]))
    }
    return 'items'
  }
  if (MAP_KEYS.has(k) && isPlainObj(v)) return 'map'
  return null
}

// What a device remembers about the state it last agreed on with the server.
export function fingerprint(S, rev = 0) {
  const keys = {}
  for (const k of Object.keys(S || {})) {
    if (SKIP.has(k) || S[k] === undefined) continue
    const v = S[k]
    const e = { h: hashOf(v) }
    const kind = kindOf(k, v)
    if (kind === 'items' || kind === 'empty') {
      const f = keyFieldOf(k)
      e.items = {}
      if (kind === 'items') for (const x of v) e.items[String(x[f])] = hashOf(x)
    }
    if (kind === 'vals' || kind === 'empty') e.vals = v.map(x => JSON.stringify(x))
    if (kind === 'map') {
      e.sub = {}
      for (const sk of Object.keys(v)) e.sub[sk] = hashOf(v[sk])
    }
    keys[k] = e
  }
  return { rev, keys }
}

// Whether S holds anything the fingerprinted state did not (ignoring bookkeeping keys).
export function changedSince(S, base) {
  if (!base) return true
  const seen = new Set()
  for (const k of Object.keys(S || {})) {
    if (SKIP.has(k) || S[k] === undefined) continue
    seen.add(k)
    if (!base.keys[k] || base.keys[k].h !== hashOf(S[k])) return true
  }
  return Object.keys(base.keys).some(k => !seen.has(k))
}

function mergeItems(k, l, r, bItems, localWins) {
  const f = keyFieldOf(k)
  const idOf = x => String(x[f])
  const lm = new Map(l.map(x => [idOf(x), x]))
  const rm = new Map(r.map(x => [idOf(x), x]))
  const pick = id => {
    const li = lm.get(id), ri = rm.get(id)
    const bh = bItems ? bItems[id] : undefined
    if (li && ri) {
      const lh = hashOf(li), rh = hashOf(ri)
      if (lh === rh) return li
      if (bh !== undefined) {
        if (lh === bh) return ri
        if (rh === bh) return li
      }
      return localWins ? li : ri
    }
    const only = li || ri
    // In the base but gone on the other side: deleted there. Drop it unless this side edited it.
    if (bh !== undefined && hashOf(only) === bh) return null
    return only
  }
  const out = []
  const placed = new Set()
  for (const x of r) {
    const v = pick(idOf(x))
    if (v) { out.push(v); placed.add(idOf(x)) }
  }
  let interleaved = false
  for (let i = 0; i < l.length; i++) {
    const id = idOf(l[i])
    if (placed.has(id) || rm.has(id)) continue
    const v = pick(id)
    if (!v) continue
    // Right after its nearest preceding neighbour on the local side, so it lands where it was.
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const n = out.findIndex(o => idOf(o) === idOf(l[j]))
      if (n !== -1) { at = n + 1; break }
    }
    out.splice(at, 0, v)
    placed.add(id)
    interleaved = true
  }
  if (interleaved && SORT_KEY[k]) {
    const sk = SORT_KEY[k]
    return out.map((x, i) => [x, i]).sort((a, b) => (sk(a[0]) - sk(b[0])) || (a[1] - b[1])).map(p => p[0])
  }
  return out
}

function mergeVals(l, r, bVals) {
  const base = bVals ? new Set(bVals) : null
  const ls = new Set(l.map(x => JSON.stringify(x)))
  const rs = new Set(r.map(x => JSON.stringify(x)))
  const out = []
  const seen = new Set()
  const add = (x, j) => { if (!seen.has(j)) { seen.add(j); out.push(x) } }
  for (const x of r) {
    const j = JSON.stringify(x)
    if (ls.has(j) || !base || !base.has(j)) add(x, j)   // kept, or added remotely
  }
  for (const x of l) {
    const j = JSON.stringify(x)
    if (!rs.has(j) && (!base || !base.has(j))) add(x, j)  // added locally
  }
  return out
}

function mergeMap(l, r, bSub, localWins) {
  const out = {}
  for (const sk of new Set([...Object.keys(r), ...Object.keys(l)])) {
    const lv = l[sk], rv = r[sk]
    const bh = bSub ? bSub[sk] : undefined
    if (lv !== undefined && rv !== undefined) {
      const lh = hashOf(lv), rh = hashOf(rv)
      if (lh === rh || (bh !== undefined && rh === bh)) out[sk] = lv
      else if (bh !== undefined && lh === bh) out[sk] = rv
      else out[sk] = localWins ? lv : rv
      continue
    }
    const only = lv !== undefined ? lv : rv
    if (bh !== undefined && hashOf(only) === bh) continue   // removed on the other side
    out[sk] = only
  }
  return out
}

function mergeKey(k, l, r, b, localWins) {
  if (l === undefined) return r
  if (r === undefined) return l
  const lh = hashOf(l), rh = hashOf(r)
  if (lh === rh) return l
  if (b) {
    if (lh === b.h) return r
    if (rh === b.h) return l
  }
  const kl = kindOf(k, l), kr = kindOf(k, r)
  const kind = kl === 'empty' ? kr : kr === 'empty' ? kl : kl === kr ? kl : null
  if (kind === 'items' || (kind === 'empty' && b?.items)) return mergeItems(k, l, r, b?.items, localWins)
  if (kind === 'vals' || kind === 'empty') return mergeVals(l, r, b?.vals)
  if (kind === 'map') return mergeMap(l, r, b?.sub, localWins)
  return localWins ? l : r
}

// Merge the local state with the server's against the fingerprint of the last state both agreed
// on (null when this device never synced with this account: then nothing counts as deleted and
// lists are united). The local in-progress workout is carried over untouched.
export function mergeState(local, remote, base) {
  const localWins = (local._ts || 0) >= (remote._ts || 0)
  const out = {}
  for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    if (SKIP.has(k)) continue
    const v = mergeKey(k, local[k], remote[k], base?.keys?.[k], localWins)
    if (v !== undefined) out[k] = v
  }
  out.active = local.active ?? null
  out._ts = Math.max(local._ts || 0, remote._ts || 0)
  return out
}
