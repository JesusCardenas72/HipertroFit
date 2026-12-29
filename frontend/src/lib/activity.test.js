import { describe, expect, it } from 'vitest'
import { BASE_STEPS, activityOf, averageActivity, sessionMinutes, setSteps, stepsKcal, usualSteps } from './activity.js'
import { currentTdee, targets, tdee, profileOf } from './nutrition-math.js'
import { dayTargets } from './food-day.js'
import { acceptProposal } from './expenditure.js'

const today = '2026-03-20'
const body = { kg: 80, cm: 175 }
const set = { done: true }
// An hour with 18 work sets.
const session = d => ({ d, start: 1000, end: 1000 + 3600000, entries: [{ sets: Array(18).fill(set) }] })
const state = over => ({
  unit: 'kg', body: 'male', bodyweight: [{ d: '2026-03-01', w: 80 }], workouts: [], steps: {},
  nutrition: { burn: 'tracked', birthYear: 1990, heightCm: 175, activity: 'very', goal: 'keep' }, ...over,
})

describe('movement', () => {
  it('counts only the steps above an inactive day', () => {
    expect(stepsKcal(BASE_STEPS, 80, 175)).toBe(0)
    expect(stepsKcal(10000, 80, 175)).toBe(217)
  })
  it('caps a session left open and estimates one without a clock', () => {
    expect(sessionMinutes(session(today))).toBe(60)
    expect(sessionMinutes({ ...session(today), end: 1000 + 10 * 3600000 })).toBe(72)
    expect(sessionMinutes({ entries: [{ sets: [set, set, set, set, { done: false }] }] })).toBe(10)
    expect(sessionMinutes({ start: 1, end: 9e6, entries: [] })).toBe(0)
  })
  it('adds the day’s steps and session, net of resting', () => {
    const S = state({ workouts: [session(today)], steps: { [today]: 10000 } })
    expect(activityOf(S, today, body, today)).toEqual({ steps: 10000, assumed: false, stepsKcal: 217, min: 60, liftKcal: 320, k: 537 })
  })
  it('takes the usual steps for a day without them', () => {
    const S = state({ steps: { '2026-03-18': 8000, '2026-03-19': 10000 } })
    expect(usualSteps(S, today)).toBe(9000)
    expect(activityOf(S, today, body, today)).toMatchObject({ steps: 9000, assumed: true })
  })
  it('writes and clears steps', () => {
    const s = {}
    setSteps(s, today, 5000.4)
    expect(s.steps).toEqual({ [today]: 5000 })
    setSteps(s, today, null)
    expect(s.steps).toEqual({})
  })
})

describe('targets with the movement tracked', () => {
  const base = S => tdee({ ...profileOf(S, 2026), activity: 'sedentary' })
  it('leaves the activity level out and adds the day', () => {
    const S = state({ workouts: [session(today)], steps: { [today]: 10000 } })
    expect(currentTdee(S, 2026, today, today)).toBe(base(S) + 537)
    expect(dayTargets(S, today, today).tdee).toBe(base(S) + 537)
    expect(dayTargets(S, '2026-03-19', today).tdee).toBeLessThan(base(S) + 537)
  })
  it('does not move carbs a second time on training days', () => {
    const S = state({ workouts: [session(today)] })
    S.nutrition.split = 0.2
    expect(dayTargets(S, today, today)).toEqual({ ...targets(S, 2026, today, today), type: null })
  })
  it('keeps a learned average and lets each day move around it', () => {
    const S = state({ workouts: [session('2026-02-01'), session('2026-03-19')] })
    const act = averageActivity(S, body, today)
    expect(act).toBe(Math.round(320 / 28))
    acceptProposal(S, { to: 2600, act }, today)
    expect(currentTdee(S, 2026, null, today)).toBe(2600)
    expect(currentTdee(S, 2026, '2026-03-19', today)).toBe(2600 - act + 320)
  })
  it('changes nothing for an activity level', () => {
    const S = state({ workouts: [session(today)], steps: { [today]: 20000 } })
    delete S.nutrition.burn
    expect(currentTdee(S, 2026, today, today)).toBe(tdee(profileOf(S, 2026)))
  })
})
