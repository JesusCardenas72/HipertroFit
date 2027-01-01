// @vitest-environment happy-dom
// A set ticked off writes only the running workout (lib/live-state.js). The app may be closed at any
// moment: what it opens with must be the last thing done, always.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({ api: vi.fn(async () => { throw new Error('offline') }), setRemoteAuth: vi.fn() }))

const KEY = 'gym_state_v1', LIVE = 'gym_live_v1'
let now = 1000
const open = async () => { vi.resetModules(); return (await import('./useStore.js')).useStore.getState }
const disk = () => [localStorage.getItem(KEY), localStorage.getItem(LIVE)]
const plain = S => JSON.parse(JSON.stringify(S))
const set = () => ({ w: 60, r: 8, done: false })
const begin = s => { s.active = { id: 'a', entries: [{ id: '0025', sets: [set(), set(), set()] }] } }
const tick = i => s => { s.active.entries[0].sets[i].done = true }
// A localStorage of our own: happy-dom's cannot be made to fail, nor be looked at between writes.
let refuse = () => false, wrote = () => {}
function storage() {
  const m = new Map()
  return {
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => { if (refuse(k)) throw new Error('quota'); m.set(k, String(v)); wrote() },
    removeItem: k => { m.delete(k); wrote() },
    clear: () => m.clear(),
  }
}
// Runs `fn` noting what each write leaves behind: every place it could be cut at.
function cuts(fn) {
  const seen = []
  wrote = () => seen.push(disk())
  fn(); wrote = () => {}
  return seen
}

beforeEach(() => { refuse = () => false; vi.stubGlobal('localStorage', storage()); localStorage.setItem('gym_guest', '1'); now = 1000; vi.spyOn(Date, 'now').mockImplementation(() => ++now) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('a tick leaves the history alone and is there on the next start', async () => {
  const st = await open()
  st().update(s => { s.workouts = Array.from({ length: 50 }, (_, i) => ({ id: 'w' + i, d: '2026-01-01', entries: [] })); begin(s) })
  const [whole] = disk()
  st().update(tick(0)); st().update(tick(1))
  expect(disk()[0]).toBe(whole)
  expect(disk()[1].length).toBeLessThan(600)
  const again = await open()
  expect(plain(again().S)).toEqual(plain(st().S))
  expect(again().S.active.entries[0].sets.map(s => s.done)).toEqual([true, true, false])
  again().update(tick(2))   // and goes on from there
  expect((await open())().S.active.entries[0].sets.every(s => s.done)).toBe(true)
})

it('closed between any two writes of a whole workout, the change is already there', async () => {
  const st = await open()
  const steps = [
    s => { s.routines = [{ id: 'r', name: 'A', ex: [] }] }, begin, tick(0), tick(1), s => { s.restSec = 120 }, tick(2),
    s => { s.active.entries[0].sets[2].done = false }, s => { s.bodyweight.push({ d: '2026-01-01', w: 80 }) }, tick(2),
    s => { s.workouts.push({ id: 'w', d: '2026-01-01', entries: s.active.entries }); s.active = null },
    begin, tick(0), s => { s.active = null }, s => { s.exWeights = { '0025': { w: 60 } } },
  ]
  let before = plain(st().S)
  for (const step of steps) {
    const all = cuts(() => st().update(step)), after = plain(st().S)
    expect(all.length).toBeGreaterThan(0)
    const keep = disk()
    for (const [i, [a, b]] of all.entries()) {
      localStorage.clear(); localStorage.setItem('gym_guest', '1')
      if (a != null) localStorage.setItem(KEY, a)
      if (b != null) localStorage.setItem(LIVE, b)
      const S = plain((await open())().S)
      // Saved by the first write already: what follows is only tidying up.
      expect(S, 'write ' + i + ' of ' + step).toEqual(after)
    }
    localStorage.setItem(KEY, keep[0]); keep[1] == null ? localStorage.removeItem(LIVE) : localStorage.setItem(LIVE, keep[1])
    expect(after).not.toEqual(before)
    before = after
  }
}, 30000)

it('with localStorage full, an old copy never mixes with a newer workout', async () => {
  const st = await open()
  st().update(begin); st().update(tick(0))
  const old = plain(st().S)
  refuse = k => k === KEY
  st().update(s => { s.restSec = 45 })   // does not fit
  st().update(tick(1))                   // so this cannot be written on its own either
  expect(plain((await open())().S)).toEqual(old)
  refuse = () => false
  st().update(tick(2))
  expect(plain((await open())().S)).toEqual(plain(st().S))
})

it('after another tab has written, a tick is saved whole again', async () => {
  const st = await open()
  st().update(begin)
  localStorage.setItem(KEY, JSON.stringify({ ...plain(st().S), restSec: 5, _ts: 5 }))
  window.dispatchEvent(Object.assign(new Event('storage'), { key: KEY }))
  st().update(tick(0))
  expect(plain((await open())().S)).toEqual(plain(st().S))
})

it('signing out leaves nothing of the workout behind', async () => {
  const st = await open()
  st().update(begin); st().update(tick(0))
  expect(disk()[1]).toBeTruthy()
  await st().signOut()
  expect(disk()[1]).toBe(null)
})
