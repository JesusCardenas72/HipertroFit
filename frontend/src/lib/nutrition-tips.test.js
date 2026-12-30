import { expect, it } from 'vitest'
import { closeTip, tipOf } from './nutrition-tips.js'
import { TOPICS } from './evidence.js'
import { shiftDay } from './food-log.js'

const TODAY = '2026-12-22'
const ago = n => shiftDay(TODAY, -n)
const S = (nutrition, { days = 28, p = 50 } = {}) => ({ unit: 'kg', body: 'male', workouts: [], routines: [],
  bodyweight: Array.from({ length: 28 }, (_, i) => ({ d: ago(28 - i), w: 80 })),
  foodLog: Array.from({ length: days }, (_, i) => ['breakfast', 'lunch', 'dinner'].map(m => ({ id: i + m, d: ago(i + 1), m, k: 800, p, c: 90, f: 27, fb: 9 }))).flat(),
  nutrition: nutrition && { sex: 'male', birthYear: 1990, heightCm: 180, goal: 'keep', ...nutrition } })

it('shows one at a time, the caution about a deficit first', () => {
  const s = S({ goal: 'lose' }, { days: 5 })
  expect(tipOf(s, TODAY)).toMatchObject({ id: 'wellbeing', topic: 'wellbeing' })
  closeTip(s, 'wellbeing', TODAY)
  expect(tipOf(s, TODAY).id).toBe('logging')
  closeTip(s, 'logging', TODAY)
  expect(tipOf(s, TODAY)).toBe(null)
  expect(tipOf(s, shiftDay(TODAY, 400))?.id).not.toBe('wellbeing')
})
it('follows the data, and rests eight weeks once closed', () => {
  const s = S({}, { p: 30 })
  expect(tipOf(s, TODAY)).toMatchObject({ id: 'protein', topic: 'protein' })
  closeTip(s, 'protein', TODAY)
  expect(tipOf(s, TODAY)).toBe(null)
  s.nutrition.tips.protein = ago(56)
  expect(tipOf(s, TODAY).id).toBe('protein')
  s.nutrition.tipsOff = true
  expect(tipOf(s, TODAY)).toBe(null)
})
it('says nothing when all is well, or before the targets are set', () => {
  expect(tipOf(S({}), TODAY)).toBe(null)
  expect(tipOf(S(null), TODAY)).toBe(null)
})
it('a new goal explains the first week, and every tip has its topic', () => {
  const tip = tipOf(S({ since: ago(2) }), TODAY)
  expect(tip.id).toBe('goal')
  expect(TOPICS[tip.topic]).toBeTruthy()
  expect(tipOf(S({ since: ago(7) }), TODAY)).toBe(null)
})
