import { afterEach, describe, expect, it } from 'vitest'
import { isOn, setUnavailableModules, showModules, shownModules } from './modules.js'
import { buildReminderNotifications } from './mobile.js'
import { dayTargets, weekTypes } from './food-day.js'
import { breakState } from './diet-break.js'
import { forceDeloadNow } from './mesocycle.js'
import { coachOff, trainingHidden } from '../../../api/coach/core/due.js'

afterEach(() => setUnavailableModules([]))

describe('the two main modules', () => {
  it('are both shown until someone picks one', () => {
    expect(shownModules({})).toBe('both')
    expect(shownModules({ modules: { nutrition: false } })).toBe('training')
  })

  it('keeps the other choices when one is picked, and goes back to both', () => {
    const s = { modules: { coach: true } }
    for (const which of ['nutrition', 'training', 'both']) {
      showModules(s, which)
      expect(shownModules(s)).toBe(which)
      expect(s.modules.coach).toBe(true)
    }
  })

  it('never leaves the app with nothing: with both off, training stays', () => {
    const S = { modules: { training: false, nutrition: false } }
    expect(shownModules(S)).toBe('training')
    expect(isOn(S, 'nutrition')).toBe(false)
    setUnavailableModules(['nutrition'])
    expect(shownModules({ modules: { training: false } })).toBe('training')
  })

  it('takes the Coach away with training, and the server agrees', () => {
    for (const modules of [undefined, { training: false }, { nutrition: false }, { coach: false }, { training: false, nutrition: false }]) {
      const S = { modules }
      expect(coachOff(S)).toBe(!isOn(S, 'coach'))
      expect(trainingHidden(S)).toBe(!isOn(S, 'training'))
    }
  })
})

describe('a plan hidden with training', () => {
  const S = modules => ({
    unit: 'kg', body: 'male', workouts: [], foodLog: [], bodyweight: [{ d: '2026-12-01', w: 80 }], modules,
    routines: [{ id: 'a', name: 'A', ex: [] }], week: { 1: 'a', 3: 'a', 5: 'a' }, dayPlan: {}, program: null,
    reminder: { on: true, time: '18:00' },
    nutrition: { birthYear: 1990, heightCm: 180, goal: 'keep', activity: 'low', split: 0.2 },
  })
  const day = '2027-01-04', only = { training: false }

  it('sends no reminders', () => {
    const now = new Date(2027, 0, 4, 8)
    expect(buildReminderNotifications(S(), now).length).toBeGreaterThan(0)
    expect(buildReminderNotifications(S(only), now)).toEqual([])
  })

  it('moves no carbohydrate to its training days', () => {
    expect(dayTargets(S(), day, day).type).toBe('train')
    expect(weekTypes(S(only), day, day).some(x => x.train)).toBe(false)
    expect(dayTargets(S(only), day, day).type).toBe(null)
  })

  it('has no deload for the diet to rest with', () => {
    const meso = forceDeloadNow(S())
    expect(breakState({ ...S(), meso }, day).deload).toBe('now')
    expect(breakState({ ...S(only), meso }, day).deload).toBe(null)
  })
})
