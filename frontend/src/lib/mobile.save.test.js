// The phone's file: the whole state, and the running workout apart while nothing else changes. What
// is read back is always the last thing saved, whatever failed or was cut short on the way.
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ files: {}, writes: [], fail: null, hold: null }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' }, Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readFile: async ({ path }) => { if (!(path in h.files)) throw new Error('no file'); return { data: h.files[path] } },
    writeFile: async ({ path, data }) => {
      h.writes.push(path)
      if (h.hold) await h.hold
      if (h.fail === path) throw new Error('disk')
      h.files[path] = data
    },
  },
}))

const WHOLE = 'opengym-state.json', LIVE = 'opengym-live.json'
let m
const fresh = async () => { vi.resetModules(); m = await import('./mobile.js') }
beforeEach(async () => { Object.assign(h, { files: {}, writes: [], fail: null, hold: null }); await fresh() })

const workouts = [{ id: 'w1' }]
const at = (ts, n, more = {}) => ({ workouts, active: { n }, ...more, _ts: ts })

it('the whole state first, then only the workout', async () => {
  await m.nativeSave(at(1, 1)); await m.nativeSave(at(2, 2)); await m.nativeSave(at(3, 3))
  expect(h.writes).toEqual([WHOLE, LIVE, LIVE])
  await fresh()
  expect(await m.nativeLoad()).toEqual(at(3, 3))
})

it('anything else writes it whole, and the copy left behind is not read', async () => {
  await m.nativeSave(at(1, 1)); await m.nativeSave(at(2, 2))
  const done = { workouts: [...workouts, { id: 'w2' }], active: null, _ts: 3 }
  await m.nativeSave(done)
  expect(h.writes.at(-1)).toBe(WHOLE)
  expect(JSON.parse(h.files[LIVE]).active.n).toBe(2)
  expect(await m.nativeLoad()).toEqual(done)
})

it('a newly opened app starts with a whole one', async () => {
  await m.nativeSave(at(1, 1)); await fresh(); await m.nativeSave(at(2, 2))
  expect(h.writes).toEqual([WHOLE, WHOLE])
})

it('while the whole state is being written nothing is saved on top of it', async () => {
  let go; h.hold = new Promise(r => { go = r })
  const a = m.nativeSave(at(1, 1))
  await vi.waitFor(() => expect(h.writes).toHaveLength(1))
  const b = m.nativeSave(at(2, 2))
  await vi.waitFor(() => expect(h.writes).toEqual([WHOLE, WHOLE]))
  go(); h.hold = null
  await Promise.all([a, b])
  await m.nativeSave(at(3, 3))   // two at once: which one landed last is not known
  expect(h.writes.at(-1)).toBe(WHOLE)
  await m.nativeSave(at(4, 4))
  expect(h.writes.at(-1)).toBe(LIVE)
  expect(await m.nativeLoad()).toEqual(at(4, 4))
})

it('a write that fails makes the next one whole', async () => {
  await m.nativeSave(at(1, 1))
  h.fail = LIVE; await m.nativeSave(at(2, 2)); h.fail = null
  expect(await m.nativeLoad()).toEqual(at(1, 1))
  await m.nativeSave(at(3, 3))
  expect(h.writes.at(-1)).toBe(WHOLE)
  h.fail = WHOLE; await m.nativeSave(at(4, 4, { workouts: [] })); h.fail = null
  await m.nativeSave(at(5, 5, { workouts: [] }))
  expect(h.writes.at(-1)).toBe(WHOLE)
  expect(await m.nativeLoad()).toEqual(at(5, 5, { workouts: [] }))
})

it('a file from before this, and none at all', async () => {
  h.files[WHOLE] = JSON.stringify(at(1, 1))
  expect(await m.nativeLoad()).toEqual(at(1, 1))
  h.files = {}
  expect(await m.nativeLoad()).toBe(null)
})
