import { describe, expect, it } from 'vitest'
import { activityOf, setSteps } from './activity.js'
import { autoSteps, connectPhoneSteps, phoneStepsStatus, readPhoneSteps, withPhoneSteps } from './phone-steps.js'

const today = '2026-03-20', body = { kg: 80, cm: 175 }
const box = plugin => async () => ({ plugin })

describe('steps from the phone', () => {
  it('fills the empty days and keeps its own up to date', () => {
    const s = {}
    Object.assign(s, withPhoneSteps(s, { '2026-03-19': 8000, [today]: 3000.4 }, today))
    expect(s).toEqual({ steps: { '2026-03-19': 8000, [today]: 3000 }, stepsAuto: { '2026-03-19': 1, [today]: 1 } })
    expect(withPhoneSteps(s, { '2026-03-19': 8000, [today]: 3000 }, today)).toBe(null)
    // Health Connect may also take some away, once it knows which were counted twice.
    expect(withPhoneSteps(s, { '2026-03-19': 7000, [today]: 5000 }, today).steps).toEqual({ '2026-03-19': 7000, [today]: 5000 })
  })
  it('never touches a day typed by hand, and takes it back once emptied', () => {
    const s = { steps: { '2026-03-18': 6000 }, stepsAuto: {} }
    expect(withPhoneSteps(s, { '2026-03-18': 9000 }, today)).toBe(null)
    Object.assign(s, withPhoneSteps(s, { [today]: 3000 }, today))
    setSteps(s, today, 4000)
    expect(s.stepsAuto).toEqual({})
    expect(withPhoneSteps(s, { [today]: 9000 }, today)).toBe(null)
    setSteps(s, today, null)
    expect(withPhoneSteps(s, { [today]: 9000 }, today).steps[today]).toBe(9000)
  })
  it('leaves out what is not a day of the last four weeks, and forgets old marks', () => {
    const s = { steps: { '2026-01-01': 5000 }, stepsAuto: { '2026-01-01': 1 } }
    expect(withPhoneSteps(s, { '2026-01-02': 5000, '2026-03-21': 10, [today]: 0 }, today)).toEqual({ steps: { '2026-01-01': 5000 }, stepsAuto: {} })
  })
  it('counts the usual steps today until the phone goes past them', () => {
    const S = { steps: { '2026-03-19': 8000, [today]: 1000 }, stepsAuto: { [today]: 1 }, workouts: [], nutrition: {} }
    expect(activityOf(S, today, body, today)).toMatchObject({ steps: 8000, assumed: true })
    S.steps[today] = 9000
    expect(activityOf(S, today, body, today)).toMatchObject({ steps: 9000, assumed: false })
    // Over, a day is what it was; and one typed is what was typed.
    S.steps[today] = 1000
    expect(activityOf(S, today, body, '2026-03-21')).toMatchObject({ steps: 1000, assumed: false })
    S.stepsAuto = {}
    expect(activityOf(S, today, body, today)).toMatchObject({ steps: 1000, assumed: false })
  })
  it('is only for who counts the movement apart', () => {
    expect(autoSteps({ nutrition: { autoSteps: true } })).toBe(false)
    expect(autoSteps({ nutrition: { autoSteps: true, burn: 'tracked' } })).toBe(true)
    expect(autoSteps({ nutrition: null })).toBe(false)
  })
  it('asks the phone for four weeks, and nothing without the permission', async () => {
    const asked = []
    const p = { status: async () => ({ supported: true, granted: true }), read: async o => { asked.push(o); return { days: { [today]: 1 } } } }
    expect(await readPhoneSteps(today, box(p))).toEqual({ days: { [today]: 1 } })
    expect(asked).toEqual([{ from: '2026-02-20', to: today }])
    expect(await readPhoneSteps(today, box({ ...p, status: async () => ({ supported: true, granted: false }) }))).toBe(null)
    expect(await readPhoneSteps(today, box({ ...p, read: async () => { throw new Error('x') } }))).toBe(null)
  })
  it('says it is not there on the web or in an older APK', async () => {
    const none = { supported: false, granted: false }
    expect(await phoneStepsStatus()).toEqual(none)
    expect(await phoneStepsStatus(box({ status: async () => { throw new Error('not implemented') } }))).toEqual(none)
    expect(await connectPhoneSteps(box({ connect: async () => { throw new Error('no') } }))).toEqual({ supported: true, granted: false })
  })
})
