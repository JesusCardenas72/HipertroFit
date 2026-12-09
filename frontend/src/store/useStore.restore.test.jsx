// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({ api: vi.fn() }))

import { api } from '../lib/api.js'
import { fingerprint } from '../lib/sync-merge.js'
import { DEF, reconcile, useStore } from './useStore.js'

const clone = value => JSON.parse(JSON.stringify(value))
const routine = id => ({ id, name: id, ex: [] })
const user = { id: 'user-1' }
const setBase = (S, rev) => localStorage.setItem('gym_sync_base', JSON.stringify({ uid: user.id, ...fingerprint(S, rev) }))
const base = () => JSON.parse(localStorage.getItem('gym_sync_base'))
const conflict = state => Object.assign(new Error('conflict'), { status: 409, data: { error: 'conflict', rev: state._rev, state } })
const pushedBody = call => JSON.parse(call[1].body)

beforeEach(() => {
  localStorage.clear()
  api.mockReset()
  useStore.setState({ S: clone(DEF), user: null, ready: false })
})

afterEach(() => {
  localStorage.clear()
  useStore.setState({ S: clone(DEF), user: null, ready: false })
})

describe('reconcile', () => {
  it('overlays defaults and carries the device-local active workout', () => {
    const active = { id: 'active-1', routineId: 'local', entries: [] }
    const { next, baseFp } = reconcile({ ...clone(DEF), active }, { _ts: 20, _rev: 4, routines: [routine('remote')] }, null)

    expect(next.routines.map(r => r.id)).toEqual(['remote'])
    expect(next.active).toEqual(active)
    expect(next.restSec).toBe(90)
    expect(next._rev).toBeUndefined()
    expect(baseFp.rev).toBe(4)
  })
})

describe('saved workout state sync', () => {
  it('adopts the server state when this device changed nothing since the last sync, keeping the active workout', async () => {
    const active = { id: 'active-1', d: '2026-08-29', routineId: 'local', name: 'Local', entries: [] }
    const synced = { ...clone(DEF), _ts: 10, routines: [routine('local')] }
    setBase(synced, 1)
    useStore.setState({ S: { ...synced, active }, user, ready: true })
    api.mockResolvedValue({ state: { ...clone(DEF), _ts: 20, _rev: 2, routines: [routine('remote')], active: null } })

    await useStore.getState().pullState()

    expect(useStore.getState().S.routines.map(r => r.id)).toEqual(['remote'])
    expect(useStore.getState().S.active).toEqual(active)
    expect(JSON.parse(localStorage.getItem('gym_state_v1')).active).toEqual(active)
    expect(base().rev).toBe(2)
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('merges both sides when both changed, then pushes the result on the server revision', async () => {
    const synced = { ...clone(DEF), _ts: 10, routines: [routine('a')] }
    setBase(synced, 1)
    const local = { ...clone(synced), _ts: 30, routines: [routine('a'), routine('local')] }
    const remote = { ...clone(synced), _ts: 20, _rev: 2, routines: [routine('a'), routine('remote')] }
    useStore.setState({ S: local, user, ready: true })
    api.mockResolvedValueOnce({ state: remote }).mockResolvedValueOnce({ ok: true, rev: 3 })

    await useStore.getState().pullState()

    expect(useStore.getState().S.routines.map(r => r.id)).toEqual(['a', 'local', 'remote'])
    expect(api).toHaveBeenCalledTimes(2)
    const body = pushedBody(api.mock.calls[1])
    expect(body.baseRev).toBe(2)
    expect(body.state.routines.map(r => r.id)).toEqual(['a', 'local', 'remote'])
    expect(base().rev).toBe(3)
  })

  it('unites the data of a device that never synced with this account instead of overwriting either', async () => {
    const local = { ...clone(DEF), _ts: 20, routines: [routine('local')] }
    const remote = { ...clone(DEF), _ts: 10, _rev: 5, routines: [routine('remote')] }
    useStore.setState({ S: local, user, ready: true })
    api.mockResolvedValueOnce({ state: remote }).mockResolvedValueOnce({ ok: true, rev: 6 })

    await useStore.getState().pullState()

    expect(useStore.getState().S.routines.map(r => r.id).sort()).toEqual(['local', 'remote'])
    expect(pushedBody(api.mock.calls[1]).baseRev).toBe(5)
  })

  it('only pushes when the server has nothing new since the last sync', async () => {
    const synced = { ...clone(DEF), _ts: 10, routines: [routine('a')] }
    setBase(synced, 7)
    useStore.setState({ S: { ...clone(synced), restSec: 120 }, user, ready: true })
    api.mockResolvedValueOnce({ state: { ...synced, _rev: 7 } }).mockResolvedValueOnce({ ok: true, rev: 8 })

    await useStore.getState().pullState()

    expect(api).toHaveBeenCalledTimes(2)
    expect(pushedBody(api.mock.calls[1])).toMatchObject({ baseRev: 7, state: { restSec: 120 } })
    expect(base().rev).toBe(8)
  })

  it('does nothing when neither side changed', async () => {
    const synced = { ...clone(DEF), _ts: 10, routines: [routine('a')] }
    setBase(synced, 7)
    useStore.setState({ S: clone(synced), user, ready: true })
    api.mockResolvedValueOnce({ state: { ...synced, _rev: 7 } })

    await useStore.getState().pullState()

    expect(api).toHaveBeenCalledTimes(1)
  })

  it('on a rejected push, merges what the other device saved and retries', async () => {
    const synced = { ...clone(DEF), _ts: 10, workouts: [] }
    setBase(synced, 1)
    const mine = { id: 'w-phone', d: '2026-12-01', start: 1000, entries: [] }
    const theirs = { id: 'w-desk', d: '2026-12-02', start: 2000, entries: [] }
    useStore.setState({ S: { ...clone(synced), _ts: 30, workouts: [mine] }, user, ready: true })
    api.mockRejectedValueOnce(conflict({ ...clone(synced), _ts: 20, _rev: 2, workouts: [theirs] }))
      .mockResolvedValueOnce({ ok: true, rev: 3 })

    await useStore.getState().pushState()

    expect(api).toHaveBeenCalledTimes(2)
    expect(pushedBody(api.mock.calls[0]).baseRev).toBe(1)
    const retry = pushedBody(api.mock.calls[1])
    expect(retry.baseRev).toBe(2)
    expect(retry.state.workouts.map(w => w.id)).toEqual(['w-phone', 'w-desk'])
    expect(useStore.getState().S.workouts.map(w => w.id)).toEqual(['w-phone', 'w-desk'])
    expect(localStorage.getItem('gym_dirty')).toBeNull()
  })

  it('flags the state dirty when the push fails offline', async () => {
    useStore.setState({ S: { ...clone(DEF), routines: [routine('a')] }, user, ready: true })
    api.mockRejectedValue(new Error('offline'))

    await useStore.getState().pushState()

    expect(localStorage.getItem('gym_dirty')).toBe('1')
  })

  it('restores a remote state over defaults when the local profile is empty', async () => {
    const remote = { _ts: 30, routines: [routine('remote')], workouts: [] }
    api.mockResolvedValue({ state: remote })

    await useStore.getState().pullState()

    expect(useStore.getState().S.routines.map(r => r.id)).toEqual(['remote'])
    expect(useStore.getState().S.restSec).toBe(90)
    expect(useStore.getState().S.lang).toBe('en')
  })

  it('keeps the local saved state when the restore request fails', async () => {
    const local = { ...clone(DEF), _ts: 10, routines: [routine('local')] }
    useStore.setState({ S: local, user, ready: true })
    api.mockRejectedValue(new Error('offline'))

    await useStore.getState().pullState()

    expect(useStore.getState().S.routines.map(r => r.id)).toEqual(['local'])
    expect(api).toHaveBeenCalledTimes(1)
  })
})
