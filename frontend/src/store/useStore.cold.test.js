// @vitest-environment happy-dom
// The diary's old months in the database (lib/cold-diary.js), through the store: moving, editing,
// restarting, and everything that can go wrong on the way.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ db: new Map(), fail: { read: false, write: false }, gate: null, mobile: false, file: null, api: null }))
vi.mock('../lib/diary-db.js', () => ({
  readMonths: async ms => { if (h.fail.read) throw new Error('no db'); return new Map(ms.filter(m => h.db.has(m)).map(m => [m, h.db.get(m)])) },
  writeMonths: async ms => { if (h.gate) await h.gate; if (h.fail.write) throw new Error('no db'); for (const [m, j] of ms) h.db.set(m, j) },
  clearMonths: async () => { h.db.clear() },
}))
vi.mock('../lib/mobile.js', () => ({
  get MOBILE() { return h.mobile }, initReminderSync() {}, syncReminder() {}, writeAutoBackup() {},
  nativeLoad: async () => h.file && JSON.parse(h.file), nativeSave: async S => { h.file = JSON.stringify(S) },
  loadRemoteFile: async () => ({ mode: 'local' }), saveRemoteFile: async () => {}, readJsonFile: async () => null, writeJsonFile: async () => {},
}))
vi.mock('../lib/api.js', () => ({ api: (...a) => h.api(...a), setRemoteAuth: vi.fn() }))

const PAD = 'x'.repeat(1000)
// 2,000 records, 2 MB: past the budget, with January to October old enough to go.
const diary = () => Array.from({ length: 2000 }, (_, i) => ({ id: 'e' + i, d: `2026-${String(1 + Math.floor(i / 200)).padStart(2, '0')}-10`, t: i, m: 'lunch', n: PAD, k: 100 }))
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)) }
const local = () => JSON.parse(localStorage.getItem('gym_state_v1'))
const ids = S => S.foodLog.map(e => e.id).sort()

// The app opened: a fresh store over whatever the device holds.
async function open({ boot = true } = {}) {
  vi.resetModules()
  const { useStore, DEF } = await import('./useStore.js')
  if (boot) await useStore.getState().boot()
  return { st: useStore.getState, DEF }
}
async function filled() {
  const a = await open()
  a.st().update(s => { s.foodLog = diary() })
  await flush()
  return a
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00') })
  localStorage.clear()
  localStorage.setItem('gym_guest', '1')
  Object.assign(h, { db: new Map(), fail: { read: false, write: false }, gate: null, mobile: false, file: null, api: async () => { throw new Error('offline') } })
})
afterEach(() => vi.useRealTimers())

it('a small diary stays where it was', async () => {
  const { st } = await open()
  st().update(s => { s.foodLog = diary().slice(0, 100) })
  await flush()
  expect(h.db.size).toBe(0)
  expect(local().foodLog).toHaveLength(100)
  expect('_cold' in local()).toBe(false)
})

it('past the budget the oldest months move, and the next start has the diary whole', async () => {
  const { st } = await filled()
  expect([...h.db.keys()].sort()).toEqual(['2026-01', '2026-02', '2026-03'])
  expect(localStorage.getItem('gym_state_v1').length).toBeLessThan(1_500_000)
  expect(Object.keys(local()._cold)).toHaveLength(3)
  expect(st().S.foodLog).toHaveLength(2000)
  const b = await open()
  expect(b.st().S.foodLog).toEqual(st().S.foodLog)
  expect('_cold' in b.st().S).toBe(false)
  expect(b.st().diaryGap()).toBe(false)
})

it('nothing leaves localStorage before the database confirms it', async () => {
  let go; h.gate = new Promise(r => { go = r })
  const { st } = await filled()
  expect(local().foodLog).toHaveLength(2000)
  go(); await flush()
  expect(local().foodLog.length).toBeLessThan(2000)
  expect(st().S.foodLog).toHaveLength(2000)
})

it('a database that refuses to write changes nothing', async () => {
  h.fail.write = true
  await filled()
  expect(local().foodLog).toHaveLength(2000)
  expect((await open()).st().S.foodLog).toHaveLength(2000)
})

it('an old month edited is back in localStorage at once, even if the app dies before it is confirmed', async () => {
  const { st } = await filled()
  h.gate = new Promise(() => {})
  st().update(s => { s.foodLog.find(e => e.id === 'e5').k = 777; s.foodLog = s.foodLog.filter(e => e.id !== 'e6') })
  const b = await open()                       // the write never landed
  expect(b.st().S.foodLog.find(e => e.id === 'e5').k).toBe(777)
  expect(b.st().S.foodLog.some(e => e.id === 'e6')).toBe(false)
  expect(b.st().S.foodLog).toHaveLength(1999)
})

it('and changed back while that write is under way, it is not taken for the old copy', async () => {
  const { st } = await filled()
  let go; h.gate = new Promise(r => { go = r })
  st().update(s => { s.foodLog.find(e => e.id === 'e5').k = 777 })
  st().update(s => { s.foodLog.find(e => e.id === 'e5').k = 100 })
  expect(local().foodLog.some(e => e.id === 'e5')).toBe(true)
  go(); await flush()
  expect((await open()).st().S.foodLog.find(e => e.id === 'e5').k).toBe(100)
})

it('a food logged before the old months are read is kept with them', async () => {
  await filled()
  const { st } = await open({ boot: false })
  expect(st().S.foodLog.length).toBeLessThan(2000)
  st().update(s => { s.foodLog = [...s.foodLog, { id: 'new', d: '2026-12-30', t: 1, m: 'lunch', n: 'Rice', k: 1 }] })
  await st().boot()
  expect(st().S.foodLog).toHaveLength(2001)
  expect((await open()).st().S.foodLog).toHaveLength(2001)
})

it('a database that does not open this time loses nothing for the next', async () => {
  await filled()
  h.fail.read = true
  const { st } = await open()
  expect(st().diaryGap()).toBe(true)
  // Enough in that very month to pass the budget again: what the database has of it is not overwritten.
  const more = Array.from({ length: 300 }, (_, i) => ({ id: 'new' + i, d: '2026-01-10', t: i, m: 'lunch', n: PAD, k: 1 }))
  st().update(s => { s.foodLog = [...s.foodLog, ...more] })
  await flush()
  h.fail.read = false
  const b = await open()
  expect(b.st().S.foodLog).toHaveLength(2300)
  expect(b.st().diaryGap()).toBe(false)
})

it('emptied by the browser, the phone recovers it from its file', async () => {
  h.mobile = true
  const { st } = await filled()
  h.file = JSON.stringify({ ...st().S, _ts: 1 })      // older than localStorage, which wins otherwise
  h.db.clear()
  const b = await open()
  expect(ids(b.st().S)).toEqual(ids(st().S))
  await flush()
  expect((await open()).st().S.foodLog).toHaveLength(2000)
})

it('signed in, months that cannot be read come back from the server instead of being deleted there', async () => {
  const user = { id: 'u1' }
  let server = null
  h.api = async (path, opt) => {
    if (path === '/api/me') return { user }
    if (path !== '/api/data') return {}
    if (!opt) return { state: server && JSON.parse(server) }
    const body = JSON.parse(opt.body), rev = server ? JSON.parse(server)._rev : 0
    if (server && body.baseRev !== rev) throw Object.assign(new Error('conflict'), { status: 409, data: { rev, state: JSON.parse(server) } })
    server = JSON.stringify({ ...body.state, _rev: rev + 1 })
    return { ok: true, rev: rev + 1 }
  }
  const { st } = await filled()
  await st().pushState()
  expect(JSON.parse(server).foodLog).toHaveLength(2000)
  h.db.clear()
  const b = await open()
  expect(b.st().S.foodLog).toHaveLength(2000)
  expect(b.st().diaryGap()).toBe(false)
  expect(JSON.parse(server).foodLog).toHaveLength(2000)
  // And a sync asked for before the start has read them waits for them.
  const c = await open({ boot: false })
  c.st().setUser(user)
  c.st().update(s => { s.unit = 'lb' })
  await c.st().pushState()
  expect(JSON.parse(server)).toMatchObject({ unit: 'lb' })
  expect(JSON.parse(server).foodLog).toHaveLength(2000)
})

it('a reset leaves nothing behind, and signing out empties the database', async () => {
  const { st, DEF } = await filled()
  st().replaceState(JSON.parse(JSON.stringify(DEF)))
  await flush()
  expect([...h.db.values()]).toEqual(['[]', '[]', '[]'])
  expect((await open()).st().S.foodLog).toEqual([])
  const b = await filled()
  await b.st().signOut()
  await flush()
  expect(h.db.size).toBe(0)
  expect('_cold' in local()).toBe(false)
})

it('a backup restored over it is what stays', async () => {
  const { st } = await filled()
  const backup = { ...JSON.parse(JSON.stringify(st().S)), foodLog: diary().slice(0, 300) }
  st().replaceState(backup, true)
  await flush()
  expect((await open()).st().S.foodLog).toHaveLength(300)
})

it('with Drive sync, months that cannot be read are united from the folder, not uploaded as gone', async () => {
  const URL = 'https://script.google.com/macros/s/AKfyc-test/exec'
  const folder = []
  vi.stubGlobal('fetch', async (_, opt) => {
    const req = JSON.parse(opt.body), seq = folder.length
    const r = req.action === 'save'
      ? (req.baseSeq < seq ? { ok: false, conflict: true, seq } : (folder.push(req.data), { ok: true, seq: seq + 1, name: 'n' + (seq + 1) }))
      : { ok: true, seq, name: 'n' + seq, data: folder[seq - 1] }
    return { ok: true, json: async () => r }
  })
  try {
    const { st } = await filled()
    await st().setDriveConfig({ url: URL, token: 'x', on: true })
    expect(JSON.parse(folder.at(-1)).foodLog).toHaveLength(2000)
    h.db.clear()
    const b = await open()
    expect(b.st().S.foodLog.length).toBeLessThan(2000)
    await b.st().driveInit()
    expect(b.st().S.foodLog).toHaveLength(2000)
    expect(JSON.parse(folder.at(-1)).foodLog).toHaveLength(2000)
    expect(b.st().diaryGap()).toBe(false)
  } finally { vi.unstubAllGlobals() }
})
