// @vitest-environment happy-dom
// The Drive folder sync, end to end through the store: two devices, one fake Apps Script.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupName, parseBackupName } from '../lib/backup-name.js'
import { fileExtraEntry } from '../lib/extra-log.js'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.reject(new Error('offline'))), setRemoteAuth: vi.fn() }))

const URL = 'https://script.google.com/macros/s/AKfyc-test/exec'
const TOKEN = 'secret'
let folder   // [{ name, data }], what drive-sync/Code.gs keeps in the Drive folder
let offline = false   // no network: every request to the script fails
let today = '2026-12-17'

// The script, as Code.gs answers it.
function script(req) {
  if (req.token !== TOKEN) return { ok: false, error: 'unauthorized' }
  const ours = folder.filter(f => parseBackupName(f.name)).sort((a, b) => parseBackupName(a.name).seq - parseBackupName(b.name).seq)
  const last = ours[ours.length - 1]
  const top = last ? parseBackupName(last.name).seq : 0
  if (req.action === 'head') return { ok: true, seq: top, name: last ? last.name : null }
  if (req.action === 'latest') return last ? { ok: true, seq: top, name: last.name, data: last.data } : { ok: true, seq: 0, name: null }
  if (req.action === 'save') {
    if (typeof req.baseSeq === 'number' && req.baseSeq < top) return { ok: false, conflict: true, seq: top, name: last.name }
    const name = backupName(top + 1, req.date)
    folder.push({ name, data: req.data })
    return { ok: true, seq: top + 1, name }
  }
  return { ok: false, error: 'unknown action' }
}

const workout = (id, d) => ({ id, d, start: Date.parse(d), end: Date.parse(d) + 3600e3, routineId: null, name: 'W ' + id, entries: [] })

// A device: its own copy of the store module, started the way App.jsx starts it.
async function device(S) {
  vi.resetModules()
  localStorage.clear()
  const { useStore, DEF } = await import('./useStore.js')
  useStore.setState({ S: Object.assign(JSON.parse(JSON.stringify(DEF)), S || {}), user: null })
  await useStore.getState().driveInit()
  return useStore
}
const enable = store => store.getState().setDriveConfig({ url: URL, token: TOKEN, on: true })
const names = () => folder.map(f => f.name)
const latestData = () => JSON.parse(folder[folder.length - 1].data)

beforeEach(() => {
  folder = [{ name: 'hipertrofit-backup-2026-12-16.json', data: '{}' }]   // an old dated copy: ignored
  offline = false
  vi.stubGlobal('fetch', vi.fn(async (url, opts) => {
    if (offline) throw new TypeError('Failed to fetch')
    expect(url).toBe(URL)
    expect(opts.method).toBe('POST')
    const body = script(JSON.parse(opts.body))
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) }
  }))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(today + 'T10:00:00'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Drive folder sync', () => {
  it('the first device with data uploads 00001, and the second one takes it in', async () => {
    const phone = await device({ workouts: [workout('a', '2026-12-14'), workout('b', '2026-12-16')], routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await enable(phone)
    expect(names()).toContain('00001.2026-12-17-hipertrofit.bckup.json')
    expect(latestData().workouts.map(w => w.id)).toEqual(['a', 'b'])

    const tablet = await device()
    await enable(tablet)
    expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(['a', 'b'])
    expect(tablet.getState().drive.lastSeq).toBe(1)
    expect(names().filter(n => parseBackupName(n))).toHaveLength(1)   // nothing changed there: no upload
  })

  it('a change uploads the next number a few seconds later; a running session waits for its pause', async () => {
    const phone = await device({ routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await enable(phone)
    expect(phone.getState().drive.lastSeq).toBe(1)

    phone.getState().update(s => { s.restSec = 150 })
    expect(phone.getState().drive.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(phone.getState().drive.lastName).toBe('00002.2026-12-17-hipertrofit.bckup.json')
    expect(latestData().restSec).toBe(150)

    // A set logged mid-session is the device's own until the session is paused or finished.
    phone.getState().update(s => { s.active = { id: 'x', entries: [] } })
    phone.getState().update(s => { s.restSec = 160 })
    await vi.advanceTimersByTimeAsync(20000)
    expect(phone.getState().drive.lastSeq).toBe(2)
    phone.getState().update(s => { s.paused = [{ ...s.active, pausedAt: 1 }]; s.active = null })
    phone.getState().autoBackupNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(phone.getState().drive.lastSeq).toBe(3)
    expect(latestData().active).toBe(null)
    expect(latestData().paused.map(p => p.id)).toEqual(['x'])
  })

  it('opening the app takes in what the other device saved meanwhile', async () => {
    const phone = await device({ routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await enable(phone)
    const tablet = await device()
    await enable(tablet)

    // Back on the phone: a workout finished and uploaded.
    phone.getState().update(s => { s.workouts.push(workout('c', '2026-12-17')) })
    phone.getState().autoBackupNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(phone.getState().drive.lastSeq).toBe(2)

    await tablet.getState().drivePull()
    expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(['c'])
    expect(tablet.getState().drive.dirty).toBe(false)
  })

  it('both devices changed: the second upload is refused, merged, and nothing is lost', async () => {
    const phone = await device({ routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await enable(phone)
    const tablet = await device()
    await enable(tablet)

    phone.getState().update(s => { s.workouts.push(workout('p', '2026-12-17')) })
    phone.getState().autoBackupNow()
    await vi.advanceTimersByTimeAsync(0)
    tablet.getState().update(s => { s.bodyweight.push({ d: '2026-12-17', w: 80 }) })
    tablet.getState().autoBackupNow()
    await vi.advanceTimersByTimeAsync(0)

    expect(tablet.getState().drive.lastSeq).toBe(3)
    expect(latestData().workouts.map(w => w.id)).toEqual(['p'])
    expect(latestData().bodyweight).toEqual([{ d: '2026-12-17', w: 80 }])
    expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(['p'])
  })

  it('a newer copy is not applied over a session running here', async () => {
    const phone = await device({ routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await enable(phone)
    const tablet = await device()
    await enable(tablet)
    tablet.getState().update(s => { s.active = { id: 'run', entries: [] } })

    phone.getState().update(s => { s.restSec = 200 })
    phone.getState().autoBackupNow()
    await vi.advanceTimersByTimeAsync(0)

    expect(await tablet.getState().drivePull()).toBe('wait')
    expect(tablet.getState().S.active.id).toBe('run')
    expect(tablet.getState().S.restSec).not.toBe(200)
  })

  it('a wrong secret is reported, and nothing is applied', async () => {
    const phone = await device({ routines: [{ id: 'r', name: 'Push', ex: [] }] })
    await phone.getState().setDriveConfig({ url: URL, token: 'nope', on: true })
    expect(phone.getState().drive.error).toBe('unauthorized')
    expect(names().filter(n => parseBackupName(n))).toHaveLength(0)
  })
  // The user's case (2026-12-18): yesterday the tablet finished a workout that never reached Drive;
  // today the phone logged extra work and uploaded it. Neither copy holds both — the sync merges
  // them into one history, uploads that, and the phone takes it in.
  describe('two copies with different data are merged, not overwritten', () => {
    const extra = (S, iso) => fileExtraEntry(S.workouts, { id: 'curl', sets: [{ r: 12, w: 14, done: true }], topW: null, target: { mode: 'reps', sets: 1 } },
      { iso, today: iso, now: Date.parse(iso + 'T18:00:00'), id: 'x-' + iso, name: 'Extra' })

    it('the tablet went offline after its workout', async () => {
      const phone = await device({ workouts: [workout('a', '2026-12-14')], routines: [{ id: 'r', name: 'Push', ex: [] }] })
      await enable(phone)
      const tablet = await device()
      await enable(tablet)

      // Yesterday on the tablet, no network: the finished workout stays waiting to upload.
      offline = true
      tablet.getState().update(s => { s.workouts.push(workout('t', '2026-12-17')); s.restSec = 120 })
      tablet.getState().autoBackupNow()
      await vi.advanceTimersByTimeAsync(0)
      expect(tablet.getState().drive.dirty).toBe(true)
      expect(latestData().workouts.map(w => w.id)).toEqual(['a'])

      // Today on the phone: extra work logged and uploaded.
      offline = false
      vi.setSystemTime(new Date('2026-12-18T18:00:00'))
      phone.getState().update(s => { s.workouts = extra(s, '2026-12-18') })
      phone.getState().autoBackupNow()
      await vi.advanceTimersByTimeAsync(0)
      expect(latestData().workouts.map(w => w.id)).toEqual(['a', 'x-2026-12-18'])

      // The tablet opens the app: both sides in one history, uploaded as the next copy.
      await tablet.getState().driveInit()
      const both = ['a', 't', 'x-2026-12-18']
      expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(both)
      expect(tablet.getState().S.restSec).toBe(120)
      expect(tablet.getState().drive.dirty).toBe(false)
      expect(latestData().workouts.map(w => w.id)).toEqual(both)
      expect(latestData().restSec).toBe(120)
      expect(latestData().workouts.find(w => w.extra).entries[0].sets).toHaveLength(1)

      // And the phone takes the merged copy in.
      await phone.getState().drivePull()
      expect(phone.getState().S.workouts.map(w => w.id)).toEqual(both)
      expect(phone.getState().S.restSec).toBe(120)
    })

    it('the tablet connects for the first time with a workout Drive never saw', async () => {
      const phone = await device({ workouts: [workout('a', '2026-12-14')], routines: [{ id: 'r', name: 'Push', ex: [] }] })
      await enable(phone)
      phone.getState().update(s => { s.workouts = extra(s, '2026-12-18') })
      phone.getState().autoBackupNow()
      await vi.advanceTimersByTimeAsync(0)

      const tablet = await device({ workouts: [workout('a', '2026-12-14'), workout('t', '2026-12-17')], routines: [{ id: 'r', name: 'Push', ex: [] }] })
      await enable(tablet)
      const both = ['a', 't', 'x-2026-12-18']
      expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(both)
      expect(latestData().workouts.map(w => w.id)).toEqual(both)
    })
  })

  it('meals go up at most once an hour, and anything else takes them along at once', async () => {
    const phone = await device({ workouts: [workout('a', '2026-12-16')] })
    await enable(phone)
    const n = folder.length
    const eat = id => phone.getState().update(s => { s.foodLog = [...s.foodLog, { id, d: today, t: Date.now(), m: 'lunch', src: 'q', n: id, k: 100 }] })
    eat('1')
    await vi.advanceTimersByTimeAsync(20000)
    eat('2')
    await vi.advanceTimersByTimeAsync(20000)
    expect(folder.length).toBe(n)
    await vi.advanceTimersByTimeAsync(3600e3)
    expect(folder.length).toBe(n + 1)
    expect(latestData().foodLog.map(e => e.id)).toEqual(['1', '2'])

    eat('3')
    phone.getState().update(s => { s.restSec = 77 })
    await vi.advanceTimersByTimeAsync(9000)
    expect(folder.length).toBe(n + 2)
    expect(latestData().foodLog).toHaveLength(3)
  })

  it('a device with nothing but meals is merged, not replaced', async () => {
    const phone = await device({ workouts: [workout('a', '2026-12-16')] })
    await enable(phone)
    const tablet = await device({ foodLog: [{ id: 'x', d: today, t: 1, m: 'lunch', src: 'q', k: 100 }] })
    await enable(tablet)
    expect(tablet.getState().S.foodLog.map(e => e.id)).toEqual(['x'])
    expect(tablet.getState().S.workouts.map(w => w.id)).toEqual(['a'])
  })
})
