import { describe, expect, it } from 'vitest'
import { layoutOf, saveGoals, setLayout } from './nutrition-goals.js'

const TODAY = '2026-12-30'
const N = { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'lose', learned: { k: 2600, at: '2026-12-20' } }
const save = (n, patch) => { const s = { body: 'male', nutrition: n }; saveGoals(s, patch, TODAY); return s.nutrition }

describe('targets saved by parts', () => {
  it('a part changes only what it sends', () => {
    expect(save({ ...N, quiet: true, layout: 'c', metrics: ['salt'], tips: { a: '2026-12-01' } }, { waterMl: 2500 }))
      .toEqual({ ...N, quiet: true, layout: 'c', metrics: ['salt'], tips: { a: '2026-12-01' }, waterMl: 2500 })
    expect(save({ ...N, kcalOverride: 2000, rate: 0.7 }, { kcalOverride: null, rate: '' })).toEqual(N)
    expect(save({ ...N, waterMl: 2500 }, { waterMl: 0 }).waterMl).toBe(0)
  })
  it('the first one brings the defaults, without counting as a change of goal', () => {
    expect(save(null, { birthYear: 1990 })).toEqual({ sex: 'male', activity: 'low', goal: 'keep', birthYear: 1990 })
    expect(save(null, { goal: 'lose' }).since).toBeUndefined()
  })
  it('another way of living drops the learned expenditure; anything else keeps it', () => {
    for (const p of [{ burn: 'tracked' }, { effort: 'hard' }, { activity: 'active' }, { sex: 'female' }, { birthYear: 1991 }, { heightCm: 181 }]) expect(save(N, p).learned).toBeUndefined()
    for (const p of [{ activity: 'low' }, { goal: 'keep' }, { proteinPerKg: 2 }, {}]) expect(save(N, p).learned).toEqual(N.learned)
  })
  it('a new goal is dated, and drops only the breaks still to come', () => {
    const now = { from: '2026-12-28', to: '2027-01-03' }, next = { from: '2027-02-01', to: '2027-02-07' }
    const n = { ...N, breaks: [now, next] }
    expect(save(n, { goal: 'keep' })).toMatchObject({ since: TODAY, breaks: [now] })
    expect(save(n, { rate: 0.4 })).toEqual({ ...n, rate: 0.4 })
    expect(save(n, { breaks: null }).breaks).toEqual([now, next])
  })
  it('meals keep their names trimmed, and one without a name goes', () => {
    expect(save(N, { meals: [{ id: 'lunch', n: ' ', pct: 30 }, { id: 'x', n: ' Pre ' }, { id: 'y', n: '' }] }).meals).toEqual([{ id: 'lunch', pct: 30 }, { id: 'x', n: 'Pre' }])
    expect(save(N, { meals: [{ id: 'y', n: '' }] }).meals).toBeUndefined()
  })
})

it('the view: the first one unless another is picked', () => {
  const s = {}
  expect([layoutOf(s), layoutOf({ nutrition: { layout: 'z' } })]).toEqual(['a', 'a'])
  setLayout(s, 'c')
  expect(layoutOf(s)).toBe('c')
})
