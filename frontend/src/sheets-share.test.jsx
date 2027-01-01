// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStore, DEF } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { openFoodTools, openShared } from './sheets-share.jsx'
import { buildFoodBundle } from './lib/food-share.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, host
const copy = x => JSON.parse(JSON.stringify(x))
const recipe = { id: 'r1', n: 'Porridge', servings: 1, items: [{ id: 'i', src: 'm:f1', n: 'Oats', q: 50, u: 'g', g: 50, k: 190, p: 6, c: 30, f: 3 }] }
const food = { id: 'f1', n: 'Oats', k: 380, p: 12, c: 60, f: 7, por: {} }
function Sheets() { return useUI(s => s.sheets).map(x => <div key={x.id}>{x.render(() => useUI.getState().closeSheet(x.id))}</div>) }
const press = text => act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent === text).click() })

beforeEach(async () => {
  useStore.setState({ S: { ...copy(DEF) } })
  useUI.setState({ sheets: [], toastMsg: '' })
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host)
  await act(async () => root.render(<Sheets />))
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks() })

it('shows what a file brings, adds it only when told to, and the second time has nothing to add', async () => {
  const text = JSON.stringify(buildFoodBundle({ recipes: [recipe], myFoods: [food] }, { recipes: ['r1'] }))
  await act(async () => { openShared(text) })
  expect(host.textContent).toContain('Porridge')
  expect(useStore.getState().S.recipes).toHaveLength(0)
  await press('Add to mine')
  expect(useStore.getState().S.recipes.map(r => r.n)).toEqual(['Porridge'])
  expect(useStore.getState().S.myFoods.map(f => f.n)).toEqual(['Oats'])
  await act(async () => { openShared(text) })
  expect(host.textContent).toContain('You already have it')
  expect([...host.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Close'])
})

it('opens a plan too, and adds its routines', async () => {
  await act(async () => { openShared(JSON.stringify({ opengym_plan: 1, name: 'Ana', week: { 1: 'a' }, routines: [{ id: 'a', name: 'Torso', ex: [{ id: '0025', sets: 3, reps: 8 }] }] })) })
  expect(host.textContent).not.toContain('Training is hidden')
  await press('Add to my plan')
  expect(useStore.getState().S.routines.map(r => r.name)).toContain('Torso')
})

it('says so when the file is none of ours', async () => {
  await act(async () => { expect(openShared('{}')).toBe(false) })
  expect(useUI.getState().sheets).toHaveLength(0)
  expect(useUI.getState().toastMsg).toContain('not a HipertroFit file')
})

it('sends only what is ticked', async () => {
  useStore.setState({ S: { ...copy(DEF), recipes: [recipe], myFoods: [food, { ...food, id: 'f2', n: 'Bread' }] } })
  let blob; vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { blob = b; return 'blob:x' })
  await act(async () => openFoodTools())
  const row = n => [...host.querySelectorAll('[role=checkbox]')].find(x => x.textContent === n)
  await act(async () => row('Bread').click())
  await act(async () => row('Porridge').click())
  expect(row('Bread').getAttribute('aria-checked')).toBe('false')
  await press('Share')
  const sent = JSON.parse(await blob.text())
  expect([sent.recipes.length, sent.foods.map(f => f.n)]).toEqual([0, ['Oats']])
})
