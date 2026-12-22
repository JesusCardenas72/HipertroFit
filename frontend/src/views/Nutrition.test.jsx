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
