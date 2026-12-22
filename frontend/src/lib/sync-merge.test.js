import { describe, expect, it } from 'vitest'
import { changedSince, fingerprint, hashStr, mergeState } from './sync-merge.js'

const clone = v => JSON.parse(JSON.stringify(v))
const wk = (id, start, extra = {}) => ({ id, d: new Date(start).toISOString().slice(0, 10), start, entries: [], ...extra })
const ids = list => list.map(x => x.id)

const base = () => ({
  _ts: 10, unit: 'kg', restSec: 90,
  workouts: [wk('w1', 1000), wk('w2', 2000)],
  routines: [{ id: 'r1', name: 'Push' }, { id: 'r2', name: 'Pull' }],
  bodyweight: [{ d: '2026-01-01', w: 80 }],
  exWeights: { bench: 60, squat: 100 },
  favOff: ['curl'],
  program: { seq: ['r1', 'r2'], start: '2026-01-01' },
  active: null,
})

describe('hashStr', () => {
  it('is stable and tells different strings apart', () => {
    expect(hashStr('abc')).toBe(hashStr('abc'))
    expect(hashStr('abc')).not.toBe(hashStr('abd'))
  })
})

describe('changedSince', () => {
  it('ignores bookkeeping keys and the active workout', () => {
    const S = base()
    const fp = fingerprint(S, 3)
    expect(changedSince({ ...S, _ts: 99, _rev: 5, active: { id: 'x' } }, fp)).toBe(false)
    expect(changedSince({ ...S, restSec: 120 }, fp)).toBe(true)
    expect(changedSince(S, null)).toBe(true)
  })

  it('notices a key that disappeared', () => {
    const S = base()
    const fp = fingerprint(S)
    const T = clone(S); delete T.favOff
    expect(changedSince(T, fp)).toBe(true)
  })
})

describe('mergeState', () => {
  it('keeps a session logged offline on one device and a setting changed on the other', () => {
    const B = base()
    const fp = fingerprint(B)
    const phone = clone(B); phone._ts = 20; phone.workouts.push(wk('w3', 3000))
    const desktop = clone(B); desktop._ts = 30; desktop.restSec = 120

    const merged = mergeState(phone, desktop, fp)
    expect(ids(merged.workouts)).toEqual(['w1', 'w2', 'w3'])
    expect(merged.restSec).toBe(120)
  })

  it('keeps sessions added on both sides in chronological order', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local.workouts.push(wk('late', 5000))
    const remote = clone(B); remote.workouts.push(wk('early', 3000))
    expect(ids(mergeState(local, remote, fp).workouts)).toEqual(['w1', 'w2', 'early', 'late'])
  })

  it('honours a deletion made on the other device', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B)
    const remote = clone(B); remote.workouts = remote.workouts.filter(w => w.id !== 'w1'); remote.restSec = 60
    local.unit = 'lb'   // local changed something else, so this is a real merge
    const merged = mergeState(local, remote, fp)
    expect(ids(merged.workouts)).toEqual(['w2'])
    expect(merged.unit).toBe('lb')
    expect(merged.restSec).toBe(60)
  })

  it('keeps an item edited on one side even though the other deleted it', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local.routines[0].name = 'Push A'
    const remote = clone(B); remote.routines = [remote.routines[1]]
    expect(mergeState(local, remote, fp).routines.map(r => r.name)).toEqual(['Push A', 'Pull'])
  })

  it('takes each item from the side that edited it', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local._ts = 50; local.routines[0].name = 'Push A'
    const remote = clone(B); remote._ts = 40; remote.routines[1].name = 'Pull B'
    expect(mergeState(local, remote, fp).routines.map(r => r.name)).toEqual(['Push A', 'Pull B'])
  })

  it('lets the newer side win a true conflict on the same item', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local._ts = 50; local.routines[0].name = 'Local'
    const remote = clone(B); remote._ts = 60; remote.routines[0].name = 'Remote'
    expect(mergeState(local, remote, fp).routines[0].name).toBe('Remote')
    expect(mergeState({ ...local, _ts: 70 }, remote, fp).routines[0].name).toBe('Local')
  })

  it('merges per-exercise maps entry by entry, deletions included', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local.exWeights.bench = 62.5; local.exWeights.row = 50
    const remote = clone(B); delete remote.exWeights.squat; remote.exWeights.ohp = 40
    expect(mergeState(local, remote, fp).exWeights).toEqual({ bench: 62.5, ohp: 40, row: 50 })
  })

  it('takes a structured setting whole instead of mixing both versions', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local._ts = 20; local.program = { seq: ['r1'], start: '2026-02-01' }
    const remote = clone(B); remote._ts = 30; remote.program = { seq: ['r2', 'r1'], start: '2026-03-01' }
    expect(mergeState(local, remote, fp).program).toEqual(remote.program)
  })

  it('merges plain value lists as sets', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local.favOff = ['curl', 'fly']
    const remote = clone(B); remote.favOff = []
    expect(mergeState(local, remote, fp).favOff).toEqual(['fly'])
  })

  it('merges body-weight entries by date', () => {
    const B = base()
    const fp = fingerprint(B)
    const local = clone(B); local.bodyweight.push({ d: '2026-01-03', w: 79.5 })
    const remote = clone(B); remote.bodyweight.push({ d: '2026-01-02', w: 79.8 })
    expect(mergeState(local, remote, fp).bodyweight.map(b => b.d)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03'])
  })

  it('without a base, unites both histories and resurrects nothing it cannot tell was deleted', () => {
    const local = { ...base(), workouts: [wk('a', 1000)], routines: [{ id: 'r1', name: 'Mine' }] }
    const remote = { ...base(), workouts: [wk('b', 2000)], routines: [{ id: 'r9', name: 'Theirs' }] }
    const merged = mergeState(local, remote, null)
    expect(ids(merged.workouts)).toEqual(['a', 'b'])
    expect(ids(merged.routines)).toEqual(['r1', 'r9'])   // local-only item keeps its local position
  })

  it('carries the local active workout and never takes the remote one', () => {
    const B = base()
    const local = { ...clone(B), active: { id: 'live' } }
    const remote = { ...clone(B), active: { id: 'stale' } }
    expect(mergeState(local, remote, fingerprint(B)).active).toEqual({ id: 'live' })
  })

  it('is a no-op when only one side changed', () => {
    const B = base()
    const fp = fingerprint(B)
    const remote = clone(B); remote.workouts.push(wk('w3', 3000)); remote.restSec = 75
    const merged = mergeState(clone(B), remote, fp)
    const strip = s => { const c = clone(s); delete c._ts; delete c.active; return c }
    expect(strip(merged)).toEqual(strip(remote))
  })
})

describe('the food diary', () => {
  const e = (id, d, t, k = 100) => ({ id, d, t, m: 'lunch', src: 'g:1', k })
  it('two devices logging the same day keep every food, in order', () => {
    const base = { foodLog: [e('a', '2026-12-01', 1000)], foodPrefs: { 'g:1': { q: 1, u: 'u' } } }
    const fp = fingerprint(base)
    const phone = { _ts: 2, foodLog: [...base.foodLog, e('p', '2026-12-01', 3000)], foodPrefs: { ...base.foodPrefs, 'g:2': { q: 5, u: 'g' } } }
    const tablet = { _ts: 1, foodLog: [...base.foodLog, e('t', '2026-12-01', 2000)], foodPrefs: { ...base.foodPrefs, 'g:3': { q: 9, u: 'g' } } }
    const m = mergeState(phone, tablet, fp)
    expect(m.foodLog.map(x => x.id)).toEqual(['a', 't', 'p'])
    expect(Object.keys(m.foodPrefs).sort()).toEqual(['g:1', 'g:2', 'g:3'])
  })
  it('one deletes and the other edits: the deletion stands, and an edit beats it', () => {
    const base = { foodLog: [e('a', '2026-12-01', 1), e('b', '2026-12-01', 2)] }
    const fp = fingerprint(base)
    const phone = { _ts: 2, foodLog: [] }
    const tablet = { _ts: 1, foodLog: [base.foodLog[0], e('b', '2026-12-01', 2, 250)] }
    expect(mergeState(phone, tablet, fp).foodLog).toEqual([e('b', '2026-12-01', 2, 250)])
  })
})
