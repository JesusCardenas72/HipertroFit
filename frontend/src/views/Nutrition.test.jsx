// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.reject(new Error('offline'))), setRemoteAuth: vi.fn() }))

import Nutrition from './Nutrition.jsx'
import TabBar from '../components/TabBar.jsx'
import Modals from '../components/Modals.jsx'
import { bindUI } from '../components/ui.jsx'
import { useStore, DEF, hasData } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { shiftDay } from '../lib/food-log.js'

let root, box
const buttons = () => [...document.querySelectorAll('button,[role=button]')]
const byText = re => buttons().find(b => re.test(b.getAttribute('aria-label') || b.textContent))
const click = async el => { await act(async () => { el.click(); await new Promise(r => setTimeout(r, 0)) }) }
const type = (el, v) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const S = () => useStore.getState().S

beforeEach(async () => {
  bindUI(useUI)
  localStorage.clear()
  localStorage.setItem('gym_guest', '1')
  // No network: the products are missing and the everyday foods have to do.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  useUI.setState({ sheets: [] })
  useStore.setState({ S: { ...JSON.parse(JSON.stringify(DEF)), bodyweight: [{ d: '2026-12-01', w: 80 }] }, user: null })
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  await act(async () => root.render(<MemoryRouter><Nutrition /><TabBar onStart={() => {}} /><Modals /></MemoryRouter>))
})
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals() })

it('logs a food offline from search, and takes it off again', async () => {
  await click(byText(/^Add to Breakfast$/))
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  type(document.querySelector('.food-pick input'), 'hard-boiled egg')
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  await click([...document.querySelectorAll('.food-pick .lrow')][0])
  type(document.querySelector('.food-amt input'), '2')
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog).toHaveLength(1)
  expect(S().foodLog[0]).toMatchObject({ d: todayISO(), m: 'breakfast', q: 2 })
  expect(S().foodLog[0].k).toBeGreaterThan(100)
  expect(hasData({ foodLog: S().foodLog })).toBe(true)

  await act(async () => useUI.setState({ sheets: [] }))
  await click(document.querySelector('.food-e'))
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  await click(byText(/^Delete$/))
  expect(S().foodLog).toEqual([])
})

it('a quick add works out the calories from the macros, and can be edited in place', async () => {
  await click(byText(/^Add to Lunch$/))
  await click(byText(/^Quick add$/))
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  type(f('Protein'), '20'); type(f('Carbs'), '10')
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog[0]).toMatchObject({ m: 'lunch', src: 'q', k: 120, p: 20, c: 10 })
  const id = S().foodLog[0].id
  await act(async () => useUI.setState({ sheets: [] }))
  await click(document.querySelector('.food-e'))
  type(f('Calories'), '300')
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().foodLog).toHaveLength(1)
  expect(S().foodLog[0]).toMatchObject({ id, k: 300, p: 20 })
})

it('targets are saved from the sheet and show on the day', async () => {
  await click(byText(/^Nutrition targets$/))
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  type(f('Year of birth'), '1990'); type(f('Height'), '180')
  await click(byText(/^Gain muscle/))
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().nutrition).toMatchObject({ birthYear: 1990, heightCm: 180, goal: 'gain' })
  expect(box.querySelector('[data-testid=food-summary]').textContent).toMatch(/kcal left/)
})

it('switched off, the bar goes back to the exercise library', async () => {
  const tabs = () => document.getElementById('tabbar').textContent
  expect(tabs()).toMatch(/Nutrition/)
  await act(async () => useStore.getState().update(s => { s.modules = { nutrition: false } }))
  expect(tabs()).toMatch(/Exercises/)
  expect(tabs()).not.toMatch(/Nutrition/)
})

it('an unknown barcode is created from the label and recognised the next time, offline', async () => {
  const typeCode = async () => {
    await click(byText(/^Scan a barcode$/))
    type(document.querySelector('.scan-in input'), '4006381333931')
    await act(async () => {
      document.querySelector('.scan-in').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await new Promise(r => setTimeout(r, 30))
    })
  }
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  await typeCode()
  await click(byText(/^Create it from the label$/))
  type(document.querySelector('.sheet input[placeholder="Name"]'), 'Galletas')
  type(f('Carbs'), '70'); type(f('Protein'), '7'); type(f('Fat'), '15')
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().myFoods[0]).toMatchObject({ n: 'Galletas', ean: '4006381333931', k: 443 })
  await act(async () => useUI.setState({ sheets: [] }))
  await typeCode()
  expect(document.querySelector('.sheet h3').textContent).toBe('Galletas')
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog[0]).toMatchObject({ n: 'Galletas', src: 'm:' + S().myFoods[0].id })
})

const log = (id, more) => ({ id, d: todayISO(), t: 1, m: 'lunch', src: 'g:1', n: 'Rice', q: 100, u: 'g', g: 100, k: 360, p: 7, c: 78, f: 1, ...more })
const setS = patch => act(async () => useStore.getState().update(s => Object.assign(s, patch)))

it('a logged meal is saved and repeated with one tap', async () => {
  await setS({ foodLog: [log('a'), log('b', { src: 'q', n: 'Sauce', g: undefined, u: undefined, q: undefined, k: 50 })] })
  await click(byText(/^Save to repeat it$/))
  type(document.querySelector('.sheet input[aria-label="Name"]'), 'My lunch')
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().recipes[0]).toMatchObject({ n: 'My lunch', kind: 'meal' })
  await click(byText(/^Add to Dinner$/))
  await click(byText(/^Recipes$/))
  await click(byText(/^My lunch/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog.filter(e => e.m === 'dinner').map(e => e.k)).toEqual([360, 50])
})

it('a recipe takes its ingredients from the picker and is logged by the serving', async () => {
  await setS({ foodLog: [log('a')] })
  await click(byText(/^Add to Dinner$/))
  await click(byText(/^Recipes$/))
  await click(byText(/^New recipe$/))
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  type(f('Name'), 'Paella'); type(f('Servings'), '2')
  await click(byText(/^Add a food$/))
  const picker = [...document.querySelectorAll('.food-pick')].pop()
  await click(picker.querySelector('.lrow'))
  type([...document.querySelectorAll('.food-amt input')].pop(), '400')
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog).toHaveLength(1)   // the ingredient went to the recipe, not to the diary
  await click([...picker.querySelectorAll('button')].find(b => b.textContent === 'Done'))
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().recipes[0]).toMatchObject({ n: 'Paella', servings: 2 })
  await click([...document.querySelectorAll('.food-pick .lrow')].find(x => /Paella/.test(x.textContent)))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog[1]).toMatchObject({ n: 'Paella', m: 'dinner', u: 'serv', g: 200, k: 720 })
})

it('each meal shows its macros and share of the day, and the bar goes to it', async () => {
  await setS({ foodLog: [log('a'), log('b', { m: 'dinner', p: 21, c: 26, f: 0 })] })
  const meal = id => document.getElementById('food-meal-' + id)
  // Without targets, of what was eaten: 7 of 28 g of protein, 78 of 104 of carbs, all the fat.
  expect(meal('lunch').querySelector('.food-meal-m').textContent).toBe('Protein7 g · 25%Carbs78 g · 75%Fat1 g · 100%')
  expect(meal('breakfast').querySelector('.food-meal-m')).toBe(null)
  meal('dinner').scrollIntoView = vi.fn()
  await click(byText(/^Go to Dinner$/))
  expect(meal('dinner').scrollIntoView).toHaveBeenCalled()
})

it('water goes up and down', async () => {
  await click(byText(/^500 ml$/))
  await click(byText(/^Take away 100 ml$/))
  expect(S().water).toEqual({ [todayISO()]: 400 })
})

it('the target is only corrected when the user says so', async () => {
  const days = Array.from({ length: 28 }, (_, i) => shiftDay(todayISO(), i - 28))
  await setS({
    nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'keep' },
    foodLog: days.map((d, i) => log('d' + i, { d, k: 2600 })),
    bodyweight: days.map((d, i) => ({ d, w: 82 - i * 0.09 }))
  })
  const box = () => document.querySelector('[data-testid=food-adjust]')
  expect(box().textContent).toMatch(/28 days/)
  expect(S().nutrition.learned).toBeUndefined()
  await click(byText(/^Change it$/))
  expect(S().nutrition.learned.k).toBeGreaterThan(2600)
  expect(box()).toBe(null)
})

it('counts steps and sessions once switched on', async () => {
  await act(async () => useStore.getState().update(s => { s.nutrition = { birthYear: 1990, heightCm: 175, activity: 'low', goal: 'keep' } }))
  await click(byText(/^Count them$/))
  expect(S().nutrition.burn).toBe('tracked')
  type(box.querySelector('input[aria-label="Steps"]'), '10000')
  expect(S().steps).toEqual({ [todayISO()]: 10000 })
  expect(box.querySelector('[data-testid=food-move]').textContent).toMatch(/Steps: 217 kcal/)
})

const item = more => { const { d, t, m, ...i } = log('x', more); return i }
const row = re => [...document.querySelectorAll('.food-cx')].find(x => re.test(x.querySelector('.food-n').textContent))

it('a saved meal unfolds in the diary once added, and its foods are changed there', async () => {
  const recipes = [{ id: 'R', n: 'My lunch', kind: 'meal', items: [item({ id: '1' }), item({ id: '2', src: 'g:2', n: 'Oil', q: 10, g: 10, k: 90, p: 0, c: 0, f: 10 })] }]
  await setS({ recipes })
  await click(byText(/^Add to Lunch$/))
  await click(byText(/^Recipes$/))
  await click(byText(/^My lunch/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  await act(async () => useUI.setState({ sheets: [] }))
  const box = row(/^My lunch/), head = box.querySelector('.food-e')
  expect(head.getAttribute('aria-expanded')).toBe('true')
  expect(box.querySelectorAll('.food-part')).toHaveLength(2)

  // Emptied and typed again, digit by digit.
  const f = box.querySelector('.food-part input')
  type(f, ''); expect(S().foodLog[0].q).toBe(100)
  type(f, '1'); type(f, '15'); type(f, '150')
  expect(S().foodLog[0]).toMatchObject({ q: 150, k: 540, p: 10.5 })
  expect(head.textContent).toMatch(/Changed/)
  await click(box.querySelector('[aria-label="Increase"]'))
  expect(S().foodLog[0].q).toBe(160)

  await click(byText(/^Remove Oil$/))
  expect(S().foodLog).toHaveLength(1)
  await click(byText(/^Undo$/))
  expect(S().foodLog.map(e => e.n)).toEqual(['Rice', 'Oil'])
  expect(S().recipes).toEqual(recipes)
  await click(head)
  expect(head.getAttribute('aria-expanded')).toBe('false')
})

it('an ingredient of a logged recipe is changed for another food', async () => {
  await setS({
    recipes: [{ id: 'P', n: 'Paella', servings: 2, items: [item({ id: '1', q: 200, g: 200, k: 720, p: 14, c: 156, f: 2 })] }],
    foodLog: [log('z', { d: shiftDay(todayISO(), -1), src: 'g:7', n: 'Beans', k: 100, p: 9, c: 14, f: 1 })]
  })
  await click(byText(/^Add to Dinner$/))
  await click(byText(/^Recipes$/))
  await click(byText(/^Paella/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  await act(async () => useUI.setState({ sheets: [] }))
  await click(byText(/^Change Rice for another food$/))
  await click(byText(/^Recent$/))
  await click([...document.querySelectorAll('.food-pick .lrow')].find(x => /Beans/.test(x.textContent)))
  expect(document.querySelector('.food-amt input').value).toBe('100')   // as much as there was
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(document.querySelector('.food-pick')).toBe(null)
  expect(S().foodLog[1]).toMatchObject({ n: 'Paella', k: 100, p: 9, items: [{ n: 'Beans', g: 100 }] })
  expect(S().recipes[0].items[0].n).toBe('Rice')
})
