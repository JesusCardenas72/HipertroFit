// @vitest-environment happy-dom
// The start on the phone: its files are read at the same time, and what each one decides is the
// same whichever comes first.
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ asked: [], answer: {}, saved: null }))
const ask = vi.hoisted(() => name => { h.asked.push(name); return new Promise((ok, no) => { h.answer[name] = { ok, no } }) })
vi.mock('../lib/mobile.js', () => ({
  MOBILE: true, initReminderSync() {}, syncReminder() {}, writeAutoBackup() {},
  nativeLoad: () => ask('state'), nativeSave: async S => { h.saved = S },
  loadRemoteFile: () => ask('remote'), saveRemoteFile: async () => {}, readJsonFile: async () => null, writeJsonFile: async () => {},
}))
vi.mock('../lib/coach-device.js', async orig => ({ ...await orig(), loadCoachDevice: () => ask('coach') }))
vi.mock('../lib/api.js', () => ({ api: async () => { throw new Error('offline') }, setRemoteAuth: vi.fn() }))

const flush = () => new Promise(r => setTimeout(r, 0))
const weight = w => [{ d: '2026-12-01', w, t: 1 }]
async function start(local) {
  if (local) localStorage.setItem('gym_state_v1', JSON.stringify(local))
  vi.resetModules()
  const { useStore } = await import('./useStore.js')
  const done = useStore.getState().boot()
  await flush()
  return { st: useStore.getState, done }
}
beforeEach(() => { localStorage.clear(); Object.assign(h, { asked: [], answer: {}, saved: null }) })

it('asks for the three files without waiting for any', async () => {
  const { st, done } = await start()
  expect([...h.asked].sort()).toEqual(['coach', 'remote', 'state'])
  expect(st().ready).toBe(false)
  h.answer.state.ok({ bodyweight: weight(80), _ts: 5 })
  h.answer.coach.ok({ mode: 'byok', provider: 'x' })
  await flush()
  expect(st().ready).toBe(false)
  h.answer.remote.ok({ mode: 'local' })
  await done
  expect(st().ready).toBe(true)
  expect(st().S.bodyweight[0].w).toBe(80)
  expect(st().coachLocal.mode).toBe('byok')
})

it('the newer of the file and localStorage still wins', async () => {
  const { st, done } = await start({ bodyweight: weight(81), _ts: 9 })
  h.answer.remote.ok({ mode: 'local' }); h.answer.coach.ok({ mode: 'off' })
  h.answer.state.ok({ bodyweight: weight(80), _ts: 5 })
  await done
  expect(st().S.bodyweight[0].w).toBe(81)
  expect(h.saved.bodyweight[0].w).toBe(81)
})

it('a phone connected to a server does not take the file, and a broken Coach file only leaves it off', async () => {
  const { st, done } = await start({ bodyweight: weight(81), _ts: 1 })
  h.answer.coach.no(new Error('broken'))
  h.answer.remote.ok({ mode: 'remote', base: 'https://x.test', token: 't', user: { id: 'u' } })
  h.answer.state.ok({ bodyweight: weight(80), _ts: 5 })
  await done
  expect(st().ready).toBe(true)
  expect(st().user).toEqual({ id: 'u' })
  expect(st().S.bodyweight[0].w).toBe(81)
})
