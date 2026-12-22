// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import NutritionTrend from './NutritionTrend.jsx'
import StalledCard from './StalledCard.jsx'
import { shiftDay } from '../lib/food-log.js'
import { todayISO } from '../lib/format.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, box
beforeEach(() => { box = document.body.appendChild(document.createElement('div')); root = createRoot(box) })
afterEach(async () => { await act(async () => root.unmount()); box.remove() })
const show = async el => { await act(async () => root.render(el)); return box.textContent }

const ago = n => shiftDay(todayISO(), -n)
// Five flat microcycles of three sessions, one every other day, up to yesterday.
const S = more => ({
  unit: 'kg', body: 'male', meso: null, program: { strategy: 'full-body', seq: ['a'], cycleStart: ago(29) },
  workouts: Array.from({ length: 15 }, (_, i) => ({ id: 'w' + i, d: ago(29 - i * 2), start: i, routineId: 'a', entries: [{ id: 'bench', sets: [{ w: 100, r: 5, done: true }] }] })),
  foodLog: Array.from({ length: 28 }, (_, i) => ({ id: 'f' + i, d: ago(i + 1), k: 1800, p: 90, c: 200, f: 60 })),
  bodyweight: [{ d: ago(2), w: 80 }], nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'lose' }, ...more
})

it('the trend shows only with a diary and the module on', async () => {
  expect(await show(<NutritionTrend S={S()} />)).toMatch(/1,?800 kcal and 90 g of protein a day.*28 of 28 days/)
  expect(await show(<NutritionTrend S={S({ foodLog: [] })} />)).toBe('')
  expect(await show(<NutritionTrend S={S({ modules: { nutrition: false } })} />)).toBe('')
})

it('a stalled exercise mentions the deficit and the protein as a possible cause', async () => {
  const text = await show(<StalledCard S={S()} />)
  expect(text).toMatch(/A possible cause.*kcal a day less than you spend.*You averaged 1\.1 g of protein per kg/)
  expect(await show(<StalledCard S={S({ foodLog: [] })} />)).not.toMatch(/possible cause/)
})
