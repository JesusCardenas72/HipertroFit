// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.reject(new Error('offline'))), setRemoteAuth: vi.fn() }))

// No camera, as in a browser, unless a test puts one.
const camera = vi.hoisted(() => ({ can: false, photo: null }))
vi.mock('../lib/label-camera.js', () => ({ canReadLabel: async () => camera.can, photographLabel: async () => camera.photo }))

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
const goals = async part => { await click(byText(/^Nutrition targets$/)); if (part) await click(byText(part)) }
const settings = async part => { await click(byText(/^Nutrition settings$/)); if (part) await click(byText(part)) }
const saveTop = () => click(buttons().filter(b => b.textContent === 'Save').pop())
const view = v => act(async () => useStore.getState().update(s => { s.nutrition = { ...(s.nutrition || {}), layout: v } }))

beforeEach(async () => {
  bindUI(useUI)
  localStorage.clear()
  localStorage.setItem('gym_guest', '1')
  // No network: the products are missing and the everyday foods have to do.
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  useUI.setState({ sheets: [], foodClip: null })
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
  // The first search loads the foods, which takes its time with every test file running at once.
  for (let i = 0; i < 60 && !document.querySelector('.food-pick .lrow'); i++) await act(async () => { await new Promise(r => setTimeout(r, 50)) })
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
  await goals(/^About you/)
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  type(f('Year of birth'), '1990'); type(f('Height'), '180')
  await saveTop()
  await click(byText(/^Goal/))
  await click(byText(/^Gain muscle$/))
  await saveTop()
  // The index says how each thing stands.
  expect(byText(/^Goal/).textContent).toMatch(/Gain muscle · 0.25 % of body weight a week/)
  expect(byText(/^About you/).textContent).toMatch(/1990 · 180 cm · 80 kg/)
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

it('an unknown barcode is filled in from a photo of its label, to be checked and saved', async () => {
  camera.can = true
  camera.photo = { label: { values: { k: 468, p: 6.9, c: 68, f: 18, su: 25, sf: 8.2 }, per: '100', serv: 30, doubt: false } }
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  try {
    await click(byText(/^Scan a barcode$/))
    type(document.querySelector('.scan-in input'), '4006381333931')
    await act(async () => {
      document.querySelector('.scan-in').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await new Promise(r => setTimeout(r, 30))
    })
    await click(byText(/^Photograph the label$/))
    await act(async () => { await new Promise(r => setTimeout(r, 10)) })
    expect([f('Calories').value, f('Saturates').value, f('Sugars').value, f('One serving (optional)').value]).toEqual(['468', '8.2', '25', '30'])
    expect(document.querySelector('.food-shot').textContent).toMatch(/check it against the label.*Not read: Salt\./)
    expect(S().myFoods || []).toEqual([])   // nothing is saved until the user says so

    // A photo that fails leaves what was there.
    camera.photo = { problem: 'unread' }
    await click(byText(/^Take another photo$/))
    expect(f('Calories').value).toBe('468')
    type(f('Salt'), '0.7')
    type(document.querySelector('.sheet input[placeholder="Name"]'), 'Galletas')
    await click(buttons().filter(b => b.textContent === 'Save').pop())
    expect(S().myFoods[0]).toMatchObject({ n: 'Galletas', ean: '4006381333931', k: 468, p: 6.9, c: 68, f: 18, su: 25, sf: 8.2, sa: 0.7, por: { serv: 30 } })
  } finally { camera.can = false }
})

it('a label that only gives a serving is worked out for 100 g from a sum', async () => {
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  const save = () => click(buttons().filter(b => b.textContent === 'Save').pop())
  await click(byText(/^Add to Breakfast$/))
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  await click(byText(/^New food$/))
  type(document.querySelector('.sheet input[placeholder="Name"]'), 'Tortillas')
  type(f('Calories'), '100'); type(f('Carbs'), '16'); type(f('Protein'), '2.5'); type(f('Fat'), '2.5')
  await click(byText(/^For one serving$/))
  await save()
  expect(S().myFoods || []).toEqual([])   // not without the weight of a serving

  // 250 g with 8 tortillas, the sign from the row of signs: a number keypad has none.
  await act(async () => f('One serving weighs').focus())
  type(f('One serving weighs'), '250')
  await click(byText(/^Divided by$/))
  expect(f('One serving weighs').value).toBe('250÷')
  expect(f('One serving weighs').selectionStart).toBe(4)   // the next digit goes after it
  type(f('One serving weighs'), '250÷8')
  expect(document.querySelector('.calc').textContent).toMatch(/= 31.25 g/)
  expect(f('Servings in 100 g').value).toBe('3.2')
  await act(async () => f('One serving weighs').blur())
  expect(f('One serving weighs').value).toBe('31.25')
  // The other way round, a figure that does not divide evenly is not rewritten while typing.
  type(f('Servings in 100 g'), '3')
  expect(f('Servings in 100 g').value).toBe('3')
  expect(f('One serving weighs').value).toBe('33.33')
  type(f('Servings in 100 g'), '8*100/250')
  await save()
  expect(S().myFoods[0]).toMatchObject({ n: 'Tortillas', k: 320, c: 51.2, p: 8, f: 8, por: { serv: 31.25 } })
  // And one serving is what is offered to log, with the values of the label.
  expect(document.querySelector('.food-vals').textContent).toMatch(/^100/)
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
  await click(byText(/^Options of Lunch$/))
  await click(byText(/^Save as a recipe/))
  type(document.querySelector('.sheet input[aria-label="Name"]'), 'My lunch')
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().recipes[0]).toMatchObject({ n: 'My lunch', servings: 1 })
  await click(byText(/^Add to Dinner$/))
  await click(byText(/^Recipes$/))
  await click(byText(/^My lunch/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(S().foodLog.filter(e => e.m === 'dinner')).toMatchObject([{ k: 410, items: [{ k: 360 }, { k: 50 }] }])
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

it('each meal shows its macros and share of the day', async () => {
  await setS({ foodLog: [log('a'), log('b', { m: 'dinner', p: 21, c: 26, f: 0 })] })
  const meal = id => document.getElementById('food-meal-' + id)
  // Without targets, of what was eaten: 7 of 28 g of protein, 78 of 104 of carbs, all the fat.
  expect(meal('lunch').querySelector('.food-meal-m').textContent).toBe('P 7 g 25 %C 78 g 75 %F 1 g 100 %')
  expect(meal('breakfast').querySelector('.food-meal-m')).toBe(null)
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
  // In the diary, a line that opens the whole of it.
  expect(box()).toBe(null)
  await click(document.querySelector('[data-testid=food-notice]'))
  expect(box().textContent).toMatch(/28 days/)
  expect(S().nutrition.learned).toBeUndefined()
  await click(byText(/^Change it$/))
  expect(S().nutrition.learned.k).toBeGreaterThan(2600)
  expect(box()).toBe(null)
})

it('counts steps and sessions once switched on', async () => {
  await act(async () => useStore.getState().update(s => { s.nutrition = { birthYear: 1990, heightCm: 175, activity: 'low', goal: 'keep' } }))
  const energy = () => box.querySelector('[data-testid=food-energy]')
  const arcs = () => [...box.querySelectorAll('.food-ring circle')].map(c => c.getAttribute('stroke'))
  expect(energy()).toBe(null)
  await click(byText(/^Add your steps and training$/))
  await click(byText(/^Steps and training$/))
  await saveTop()
  expect(S().nutrition.burn).toBe('tracked')
  expect(arcs().join()).not.toMatch(/--move/)
  type(box.querySelector('input[aria-label="Steps"]'), '10000')
  expect(S().steps).toEqual({ [todayISO()]: 10000 })
  // Told apart from the plan, in the ring and beside it, and both add up to the target.
  expect(energy().textContent).toMatch(/Your plan[\d,]+ kcalSteps\+217 kcal$/)
  const n = re => Number(box.querySelector('[data-testid=food-summary]').textContent.match(re)[1].replace(/\D/g, ''))
  expect(n(/Your plan([\d,]+) kcal/) + 217).toBe(n(/of ([\d,]+) kcal/))
  expect(arcs().filter(c => /--move/.test(c))).toHaveLength(1)
  // The plan's calories go first: only past them are the others used.
  await setS({ foodLog: [log('a', { k: n(/Your plan([\d,]+) kcal/) + 100 })] })
  expect(arcs()).toContain('var(--move)')
})

const item = more => { const { d, t, m, ...i } = log('x', more); return i }
const row = re => [...document.querySelectorAll('.food-cx')].find(x => re.test(x.querySelector('.food-n').textContent))

it('a saved meal of before is added as a recipe: it unfolds in the diary, and its foods are changed there', async () => {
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
  const foods = () => S().foodLog[0].items
  type(f, ''); expect(foods()[0].q).toBe(100)
  type(f, '1'); type(f, '15'); type(f, '150')
  expect(foods()[0]).toMatchObject({ q: 150, k: 540, p: 10.5 })
  expect(head.textContent).toMatch(/Changed/)
  await click(box.querySelector('[aria-label="Increase"]'))
  expect(foods()[0].q).toBe(160)

  await click(byText(/^Remove Oil$/))
  expect(foods()).toHaveLength(1)
  await click(byText(/^Undo$/))
  expect(foods().map(e => e.n)).toEqual(['Rice', 'Oil'])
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

it('a recent food is logged again with one tap, in its last amount, and taken back with another', async () => {
  const y = shiftDay(todayISO(), -1)
  await setS({ foodLog: [
    log('a', { d: y, t: 2, src: 'g:7', n: 'Beans', q: 150, g: 150, k: 150, p: 13, c: 21, f: 1 }),
    log('b', { d: y, t: 1, src: 'g:8', n: 'Plum', q: 50, g: 50, k: 23, p: 0, c: 6, f: 0 })
  ] })
  await click(byText(/^Add to Dinner$/))
  const names = () => [...document.querySelectorAll('.food-pick .lrow-t')].map(x => x.textContent)
  expect(names()).toEqual(['Beans', 'Plum'])
  const plum = byText(/^Add Plum, 50 g$/)
  await click(plum)
  await click(plum)   // a double tap is one
  expect(S().foodLog).toHaveLength(3)
  expect(S().foodLog[2]).toMatchObject({ d: todayISO(), m: 'dinner', n: 'Plum', g: 50, k: 23 })
  expect(names()).toEqual(['Beans', 'Plum'])
  expect(document.querySelector('.food-amt')).toBe(null)
  await act(async () => { await new Promise(r => setTimeout(r, 520)) })
  await click(byText(/^Undo: Plum$/))
  expect(S().foodLog.map(e => e.id)).toEqual(['a', 'b'])
  expect(byText(/^Add Plum, 50 g$/)).toBeTruthy()
})

/** Four weeks of full days for someone of 80 kg, with whatever else `n` sets in the targets. */
const month = (n, food) => act(async () => useStore.setState({ S: { ...S(),
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 180, activity: 'low', goal: 'keep', ...n },
  bodyweight: Array.from({ length: 28 }, (_, i) => ({ d: shiftDay(todayISO(), i - 28), w: n?.kg || 80 })),
  foodLog: Array.from({ length: 28 }, (_, i) => ['breakfast', 'lunch', 'dinner'].map(m => ({ id: i + m, d: shiftDay(todayISO(), -1 - i), m, src: 'g:1', n: 'x', q: 1, u: 'g', g: 100, k: 830, p: 30, c: 90, f: 27, fb: 9, ...food }))).flat() } }))

it('the measures: a verdict in words, and the science one tap away', async () => {
  await month({})
  expect(document.querySelector('[data-testid=food-measures]').textContent).toMatch(/^Trends4 of 5 within the reference/)
  await click(document.querySelector('[data-testid=food-measures]'))
  const row = id => document.querySelector(`[data-metric=${id}]`)
  expect(row('protein').dataset.state).toBe('low')
  expect(row('protein').textContent).toMatch(/1\.1 g\/kg.*Reference: 1\.6 to 2\.2.*Below what is advised/)
  expect(row('protein').querySelector('.nm-dot').getAttribute('aria-label')).toBe('Below the reference')
  // Grams a meal must bring are not a "at least" mark.
  expect(row('meals').textContent).toMatch(/3 a day/)
  expect(row('meals').textContent).not.toMatch(/≥/)
  await click(row('protein'))
  const links = [...document.querySelectorAll('[data-testid=evidence] .ev-refs a')]
  expect(links.length).toBeGreaterThan(2)
  expect(links.every(a => a.href.startsWith('https://') && a.target === '_blank' && a.rel === 'noreferrer')).toBe(true)
})

it('the measures can be picked, and the choice is kept', async () => {
  await month({})
  await click(document.querySelector('[data-testid=food-measures]'))
  await click(byText(/^Choose measures$/))
  await click(document.querySelector('[aria-label="Salt"]'))
  await click(document.querySelector('[aria-label="Fibre"]'))
  expect(S().nutrition.metrics).toEqual(['pace', 'near', 'protein', 'meals', 'salt', 'coverage'])
  expect(document.querySelector('[data-metric=salt]').dataset.state).toBe('none')
})

it('one tip in the diary, closed for good reason, and all of them off from the guide', async () => {
  // An expenditure learned today: its proposal would take the tip's place.
  await month({ learned: { k: 2490, at: todayISO() } })
  expect(document.querySelectorAll('[data-testid=food-notice]')).toHaveLength(1)
  await click(document.querySelector('[data-testid=food-notice]'))
  expect(document.querySelectorAll('[data-testid=food-tip]')).toHaveLength(1)
  await click(byText(/^Got it$/))
  expect(S().nutrition.tips).toEqual({ protein: todayISO() })
  expect(document.querySelector('[data-testid=food-tip]')).toBe(null)
  await click(byText(/^Nutrition guide$/))
  expect(document.querySelectorAll('[data-testid=nutrition-guide] .lrow').length).toBe(25)
  await click(document.querySelector('[aria-label="Tips in the diary"]'))
  expect(S().nutrition.tipsOff).toBe(true)
  await click(document.querySelector('[aria-label="Tips in the diary"]'))
  expect('tipsOff' in S().nutrition).toBe(false)
})

it('the adjusted weight is offered only when the weight is high for the height', async () => {
  await month({})
  await goals(/^Protein and fat/)
  expect(document.querySelector('[data-testid=per-kg-of]')).toBe(null)
  await act(async () => useUI.setState({ sheets: [] }))
  await month({ kg: 120 })
  await goals(/^Protein and fat/)
  expect(document.querySelector('[data-testid=per-kg-of]').textContent).toMatch(/The adjusted weight is 91 kg/)
  await click([...document.querySelectorAll('[data-testid=per-kg-of] button')].find(b => b.textContent === 'Adjusted weight'))
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(S().nutrition.perKgOf).toBe('adjusted')
})

/* ---------- without figures (lib/food-quiet.js) ---------- */
// Calories, grams of macros, percentages or g/kg. An amount eaten ("150 g") is not one.
const FIGURES = /kcal|\d\s?%|g\/kg|\d [PCF] ·|calories a day/i
const today1 = () => S().foodLog.filter(e => e.d === todayISO())

it('without figures: meals, protein in words and the trend, and no calories anywhere', async () => {
  await month({ quiet: true, goal: 'lose' })
  await act(async () => useStore.setState({ S: { ...S(), foodLog: [...S().foodLog,
    { id: 'now', d: todayISO(), m: 'lunch', src: 'g:1', n: 'Chicken', q: 200, u: 'g', g: 200, k: 330, p: 62, c: 0, f: 7 },
    { id: 'dish', d: todayISO(), m: 'dinner', src: 'r:1', n: 'Stew', q: 300, u: 'g', g: 300, k: 400, p: 30, c: 40, f: 12,
      items: [{ id: 'i1', src: 'g:2', n: 'Beef', q: 150, u: 'g', g: 150, k: 250, p: 28, c: 0, f: 12 }, { id: 'i2', src: 'g:3', n: 'Potato', q: 150, u: 'g', g: 150, k: 150, p: 2, c: 40, f: 0 }] }] } }))
  const sum = document.querySelector('[data-testid=food-summary]').textContent
  expect(sum).toMatch(/About halfway/)
  expect(sum).toMatch(/Trend.*Slower than planned/)
  expect(byText(/Chicken/).textContent).toMatch(/200 g.*Rich in protein/)
  await click(byText(/^Stew/))
  expect(document.body.textContent).not.toMatch(FIGURES)
  expect(document.querySelector('[data-testid=food-adjust]')).toBe(null)
  expect(document.querySelector('[data-testid=food-move]')).toBe(null)
  await click(document.querySelector('[data-testid=food-measures]'))
  expect(document.querySelectorAll('.sheet [data-metric]')).toHaveLength(4)
  expect(document.querySelector('.sheet').textContent).toMatch(/Below what is advised/)
  expect(document.querySelector('.sheet').textContent).not.toMatch(FIGURES)
})

it('without figures: finding a food and its amount show none', async () => {
  await month({ quiet: true })
  await click(byText(/^Add to Breakfast$/))
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  type(document.querySelector('.food-pick input'), 'hard-boiled egg')
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  expect(document.querySelector('.food-pick').textContent).toMatch(/Rich in protein/)
  expect(document.querySelector('.food-pick').textContent).not.toMatch(FIGURES)
  await click([...document.querySelectorAll('.food-pick .lrow')][0])
  expect(document.querySelector('.food-vals')).toBe(null)
  type(document.querySelector('.food-amt input'), '2')
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  // The record is the same as ever.
  expect(today1()[0].k).toBeGreaterThan(100)
})

it('without figures: a meal is added by its size, and keeps its values until another is picked', async () => {
  await month({ quiet: true })
  await click(byText(/^Add to Lunch$/))
  await click(byText(/^Quick add$/))
  expect(document.querySelector('.sheet input[aria-label="Calories"]')).toBe(null)
  type(document.querySelector('.sheet [aria-label^="What did you eat"]'), 'Paella')
  await click(byText(/^A big one$/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  const e = today1()[0]
  expect(e).toMatchObject({ src: 'q', n: 'Paella', m: 'lunch' })
  expect(e.k).toBeGreaterThan(900)
  expect(e.p).toBeGreaterThan(20)
  await act(async () => useUI.setState({ sheets: [] }))
  await click(byText(/^Paella/))
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(today1()[0]).toMatchObject({ k: e.k, p: e.p, n: 'Paella' })
  await click(byText(/^Paella/))
  await click(byText(/^A light one$/))
  await click(buttons().filter(b => b.textContent === 'Save').pop())
  expect(today1()[0].k).toBeLessThan(e.k / 2)
})

it('without figures: switched on from the settings or the guide, and off again with everything as it was', async () => {
  await month({ metrics: ['salt'], rate: 0.5, goal: 'lose' })
  const before = S().nutrition
  await settings()
  await click(document.querySelector('.sheet [aria-label="Mode without figures"]'))
  expect(document.querySelector('.sheet').textContent).not.toMatch(FIGURES)
  await click(byText(/^Meals/))
  expect([...document.querySelectorAll('.sheet')].pop().textContent).not.toMatch(FIGURES)
  await act(async () => useUI.setState({ sheets: [] }))
  await goals()
  expect(document.querySelector('.sheet').textContent).not.toMatch(FIGURES)
  for (const part of [/^Goal/, /^About you/, /^Activity/]) {
    await click(byText(part))
    expect([...document.querySelectorAll('.sheet')].pop().textContent, String(part)).not.toMatch(FIGURES)
    await act(async () => useUI.setState(s => ({ sheets: s.sheets.slice(0, 1) })))
  }
  expect(S().nutrition).toEqual({ ...before, quiet: true })
  await act(async () => useUI.setState({ sheets: [] }))
  await click(byText(/^Nutrition guide$/))
  await click(byText(/^If counting does you no good/))
  await click(document.querySelector('[data-testid=evidence] [aria-label="Mode without figures"]'))
  expect(S().nutrition).toEqual(before)
  expect(document.querySelector('[data-testid=food-summary]').textContent).toMatch(/kcal/)
})

/* ---------- one food again, and quick adds as favourites ---------- */
const past = n => shiftDay(todayISO(), -n)
const fill = l => act(async () => useStore.setState({ S: { ...S(), foodLog: l.map(e => ({ src: 'g:1', q: 100, u: 'g', g: 100, k: 200, p: 10, c: 20, f: 5, t: 1, ...e })) } }))
const inSheet = re => [...[...document.querySelectorAll('.sheet')].pop().querySelectorAll('button,[role=button]')].find(b => re.test(b.getAttribute('aria-label') || b.textContent))

it('copies one food of another day, takes it back, and walks the days that have something', async () => {
  await fill([{ id: 'a', d: past(1), m: 'lunch', n: 'Rice' }, { id: 'b', d: past(1), m: 'lunch', n: 'Tuna' }, { id: 'c', d: past(5), m: 'dinner', n: 'Soup' }])
  await click(byText(/^Choose what to copy to Lunch$/))
  await click(inSheet(/^Tuna/))
  expect(today1()).toHaveLength(1)
  expect(today1()[0]).toMatchObject({ n: 'Tuna', m: 'lunch', g: 100, k: 200 })
  expect(inSheet(/^Tuna/).getAttribute('aria-pressed')).toBe('true')
  await click(inSheet(/^Tuna/))
  expect(today1()).toEqual([])
  await click(inSheet(/^Previous day with food$/))
  expect(inSheet(/^Previous day with food$/).disabled).toBe(true)
  await click(inSheet(/^Soup/))
  expect(today1()[0]).toMatchObject({ n: 'Soup', m: 'lunch' })
  expect(S().foodLog).toHaveLength(4)
})

it('with foods in the meal already, another day is reached from the list of recents', async () => {
  await fill([{ id: 'n', d: todayISO(), m: 'lunch', n: 'Bread' }, { id: 'a', d: past(3), m: 'dinner', n: 'Tuna' }])
  await click(byText(/^Add to Lunch$/))
  await click(byText(/^Copy from another day$/))
  await click(inSheet(/^Tuna/))
  expect(today1().map(e => [e.n, e.m])).toEqual([['Bread', 'lunch'], ['Tuna', 'lunch']])
})

it('a food of a past day goes to today in the amount and meal picked, leaving that day alone', async () => {
  await fill([{ id: 'a', d: past(1), m: 'lunch', n: 'Tuna' }])
  await click(byText(/^Previous day$/))
  await click(byText(/^Tuna/))
  type(document.querySelector('.food-amt input'), '150')
  await click(inSheet(/^Dinner$/))
  await click(inSheet(/^Copy to today$/))
  expect(today1()).toHaveLength(1)
  expect(today1()[0]).toMatchObject({ m: 'dinner', g: 150, k: 300 })
  expect(S().foodLog[0]).toMatchObject({ id: 'a', d: past(1), g: 100, k: 200 })
})

it('a recipe logged food by food on a past day is copied whole', async () => {
  const grp = { id: 'G', n: 'Usual', c: 2 }
  await fill([{ id: 'a', d: past(1), m: 'lunch', n: 'Rice', grp }, { id: 'b', d: past(1), m: 'lunch', n: 'Tuna', grp }])
  await click(byText(/^Previous day$/))
  await click(byText(/^Usual/))
  await click(byText(/^Portion and meal$/))
  await click(inSheet(/^Copy to today$/))
  expect(today1()).toHaveLength(2)
  expect(today1()[0].grp.id).toBe(today1()[1].grp.id)
  expect(today1()[0].grp.id).not.toBe('G')
  expect(S().foodLog.filter(e => e.grp.id === 'G')).toHaveLength(2)
})

it('a quick add is starred by its name, found again, and dropped without logging it', async () => {
  const f = l => document.querySelector(`.sheet input[aria-label="${l}"]`)
  await click(byText(/^Add to Lunch$/))
  await click(byText(/^Quick add$/))
  await click(inSheet(/^Add to favourites$/))
  expect(Object.keys(S().foodPrefs)).toEqual([])          // nameless: there is nothing to find it by
  type(document.querySelector('.sheet input[placeholder="Name (optional)"]'), 'Set menu')
  type(f('Calories'), '800')
  await click(inSheet(/^Add to favourites$/))
  type(f('Protein'), '40')                                // still being filled in
  await click(inSheet(/^Add$/))
  expect(S().foodPrefs['q:set menu'].fav).toEqual({ n: 'Set menu', k: 800, p: 40 })
  await act(async () => { await new Promise(r => setTimeout(r, 400)) })
  await click(byText(/^Favourites$/))
  expect(inSheet(/^Set menu/).textContent).toMatch(/800kcal/)
  await click(inSheet(/^Set menu/))
  await click(inSheet(/^Add$/))
  expect(today1()).toHaveLength(2)
  expect(today1()[1]).toMatchObject({ src: 'q', n: 'Set menu', k: 800, p: 40, m: 'lunch' })
  await act(async () => { await new Promise(r => setTimeout(r, 400)) })
  type(document.querySelector('.food-pick input'), 'set me')
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  await click(inSheet(/^Set menu/))
  await click(inSheet(/^Remove from favourites$/))
  expect(S().foodPrefs).toEqual({})
  expect(today1()).toHaveLength(2)
})

/* ---------- diet breaks ---------- */
const dieting = (n = {}, more = {}) => act(async () => useStore.setState({ S: { ...S(),
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 178, activity: 'low', goal: 'lose', tipsOff: true, askedAt: todayISO(), ...n },
  foodLog: Array.from({ length: 60 }, (_, i) => ({ id: 'f' + i, d: past(60 - i), t: 1, m: 'lunch', src: 'q', n: 'Meal', k: 1900, p: 170, c: 180, f: 60 })), ...more } }))
const kcalLeft = () => Number(document.querySelector('.food-ringw b').textContent.replace(/\D/g, ''))

it('a diet break is suggested, planned, seen on its days and ended', async () => {
  await dieting()
  const deficit = kcalLeft()
  await click(box.querySelector('[data-testid=food-notice]'))
  expect(box.querySelector('[data-testid=diet-break-hint]').textContent).toMatch(/8 weeks in a deficit/)
  await click(byText(/^Plan it$/))
  expect(document.querySelector('[data-testid=break-sheet]').textContent).toMatch(/about [\d.,]+ kcal a day instead of/)
  await click(byText(/^2 weeks$/))
  await click(byText(/^Plan the break$/))
  expect(S().nutrition.breaks).toEqual([{ from: todayISO(), to: shiftDay(todayISO(), 13) }])
  expect(kcalLeft()).toBeGreaterThan(deficit + 300)
  expect(box.querySelector('[data-testid=diet-break]').textContent).toMatch(/Until/)
  expect(box.querySelector('[data-testid=diet-break-hint]')).toBe(null)
  await click(byText(/^End it today$/))
  expect(S().nutrition.breaks).toEqual([])
  expect(kcalLeft()).toBe(deficit)
})

it('put off, the suggestion goes; accepted on a deload, it comes with every one', async () => {
  await dieting({}, { meso: { deloads: [0] } })
  await click(box.querySelector('[data-testid=food-notice]'))
  await click(byText(/^Yes, with my deloads$/))
  expect(S().nutrition.breakDeload).toBe(todayISO())
  expect(box.querySelector('[data-testid=diet-break]')).not.toBe(null)
  await dieting()
  if (box.querySelector('[data-testid=food-notice]')) await click(box.querySelector('[data-testid=food-notice]'))
  await click(byText(/^Not now$/))
  expect(S().nutrition.breakAsked).toBe(todayISO())
  expect(box.querySelector('[data-testid=diet-break-hint]')).toBe(null)
})

it('the targets sheet does not write over a break planned from it, and another goal drops those to come', async () => {
  await dieting()
  await goals(/^Goal/)          // left open under the breaks, with something changed in it
  await click(byText(/^Diet breaks/))
  await click(byText(/^With every deload$/))
  await click(byText(/^Plan the break$/))
  await click(byText(/^Done$/))
  await act(async () => { await new Promise(r => setTimeout(r, 400)) })
  await saveTop()
  expect(S().nutrition).toMatchObject({ breakDeload: todayISO(), breaks: [{ from: todayISO() }] })
  await dieting({ breaks: [{ from: shiftDay(todayISO(), 9), to: shiftDay(todayISO(), 15) }] })
  await act(async () => useUI.setState({ sheets: [] }))
  await goals(/^Goal/)
  await click(byText(/^Maintain$/))
  await saveTop()
  expect(S().nutrition.breaks).toEqual([])
})

it('without figures a break shows none', async () => {
  await dieting({ quiet: true, breaks: [{ from: todayISO(), to: shiftDay(todayISO(), 6) }] })
  await click(byText(/^Manage$/))
  expect(box.textContent + document.querySelector('[data-testid=break-sheet]').textContent).not.toMatch(/kcal|\d ?g\b/)
})

/* ---------- the three views ---------- */
it('the view is picked in the settings, and nothing else changes', async () => {
  await month({ goal: 'lose' })
  const before = S().nutrition
  await settings(/^C · All on one screen/)
  expect(S().nutrition).toEqual({ ...before, layout: 'c' })
  // A part saved later keeps it.
  await click(byText(/^Water/))
  type([...document.querySelectorAll('.sheet input[aria-label="Drink a day"]')].pop(), '2500')
  await saveTop()
  expect(S().nutrition).toEqual({ ...before, layout: 'c', waterMl: 2500 })
})

it('four sections: the diary, the own foods, how it goes and the targets', async () => {
  await month({ layout: 'b' })
  await setS({ recipes: [{ id: 'R', n: 'My lunch', kind: 'meal', items: [item({ id: '1' })] }, { id: 'P', n: 'Paella', servings: 2, items: [item({ id: '1' })] }], myFoods: [{ id: 'M', n: 'Bread', k: 250, p: 9, c: 50, f: 1, por: {} }] })
  const tab = n => click([...box.querySelectorAll('.food-tabs button')].find(b => b.textContent === n))
  expect(box.querySelector('[data-testid=food-summary]')).not.toBe(null)
  await tab('Foods')
  const shelf = () => box.querySelector('[data-testid=food-shelf]').textContent
  expect(shelf()).toMatch(/^(?!.*Saved meals).*Recipes.*My lunch.*Paella.*Own foods.*Bread/)
  type(box.querySelector('[data-testid=food-shelf] input'), 'pael')
  expect(shelf()).not.toMatch(/Bread|My lunch/)
  type(box.querySelector('[data-testid=food-shelf] input'), '')
  await click(byText(/^Log My lunch$/))
  await click(buttons().filter(b => b.textContent === 'Add').pop())
  expect(today1()).toMatchObject([{ n: 'My lunch', items: [{ n: 'Rice' }] }])
  await click([...box.querySelectorAll('[data-testid=food-shelf] .lrow')].find(x => /Bread/.test(x.textContent)))
  expect(document.querySelector('.sheet input[placeholder="Name"]').value).toBe('Bread')
  await act(async () => useUI.setState({ sheets: [] }))
  await tab('Trends')
  expect(box.querySelector('[data-testid=food-trends] [data-metric=protein]')).not.toBe(null)
  await tab('Targets')
  expect(box.querySelector('[data-testid=goal-index]')).not.toBe(null)
})

it('one screen: a line per meal, one unfolded, and the rest behind its shortcuts', async () => {
  await month({ layout: 'c' })
  await setS({ foodLog: [log('a'), log('b', { m: 'dinner', n: 'Soup' })] })
  const line = id => document.getElementById('food-meal-' + id), head = id => line(id).querySelector('.food-line-h')
  if (head('lunch').getAttribute('aria-expanded') === 'true') await click(head('lunch'))
  expect(line('lunch').querySelector('.food-e')).toBe(null)
  expect(line('lunch').textContent).toMatch(/Rice/)
  await click(head('lunch'))
  expect(line('lunch').querySelector('.food-e')).not.toBe(null)
  expect(line('dinner').querySelector('.food-e')).toBe(null)
  await click(byText(/^Add to Dinner$/))          // the "+" does not unfold
  expect(head('lunch').getAttribute('aria-expanded')).toBe('true')
  expect(document.querySelector('.food-pick')).not.toBe(null)
  await act(async () => useUI.setState({ sheets: [] }))
  const tile = n => click([...box.querySelectorAll('.food-tile')].find(b => b.textContent.startsWith(n)))
  for (const [n, id] of [['Your foods', 'food-shelf'], ['Trends', 'food-trends'], ['Targets', 'goal-index']]) {
    await tile(n)
    expect(document.querySelector(`.sheet [data-testid=${id}]`), n).not.toBe(null)
    await act(async () => useUI.setState({ sheets: [] }))
  }
})

it('what the three views share looks the same in all of them', async () => {
  await month({})
  const seen = []
  for (const v of ['a', 'b', 'c']) {
    await view(v)
    const head = [...box.querySelectorAll('.food-hdr button')].slice(-2)
    expect(head.map(b => b.getAttribute('aria-label')), v).toEqual(['Nutrition guide', 'Nutrition settings'])
    await click(head[0])
    expect(document.querySelector('.sheet [data-testid=nutrition-guide]'), v).not.toBe(null)
    await act(async () => useUI.setState({ sheets: [] }))
    await click(head[1])
    const rows = [...document.querySelectorAll('.sheet [data-testid=nutrition-settings] .lrow-t')].map(x => x.textContent)
    await act(async () => useUI.setState({ sheets: [] }))
    seen.push([box.querySelector('.food-hdr h1').textContent, box.querySelector('.food-day').innerHTML, ...rows])
  }
  expect(seen[1]).toEqual(seen[0])
  expect(seen[2]).toEqual(seen[0])
})

it('without figures none of the three views shows any', async () => {
  await month({ quiet: true, goal: 'lose', burn: 'tracked' })
  await setS({ steps: { [todayISO()]: 9000 }, foodLog: [...S().foodLog, log('now')], myFoods: [{ id: 'M', n: 'Bread', k: 250, p: 9, c: 50, f: 1, por: {} }] })
  for (const v of ['a', 'b', 'c']) { await view(v); expect(box.textContent, v).not.toMatch(FIGURES) }
  await view('b')
  for (const b of [...box.querySelectorAll('.food-tabs button')]) { await click(b); expect(box.textContent, b.textContent).not.toMatch(FIGURES) }
})

it('the calorie bank: turned on in the targets, on the day in every view, and never without figures', async () => {
  const card = () => box.querySelector('[data-testid=calorie-bank]'), today = todayISO()
  await act(async () => useStore.getState().update(s => {
    s.nutrition = { sex: 'male', birthYear: 1990, heightCm: 180, goal: 'keep', kcalOverride: 2000 }
    s.foodLog = [{ id: 'x', d: today, m: 'lunch', src: 'q', n: 'Paella', k: 2300 }]
  }))
  expect(card()).toBe(null)
  await goals(/^Calorie bank/)
  await click(document.querySelector('.sheet [role=switch][aria-label="Keep the account of the week"]'))
  expect(S().nutrition.bank).toBe(true)
  expect(document.querySelector('[data-testid=bank-sheet]').textContent).toMatch(/−300 kcal.*2,300 \/ 2,000/)
  await act(async () => useUI.setState({ sheets: [] }))
  for (const v of ['a', 'b', 'c']) { await view(v); expect(card().textContent, v).toMatch(/Over, to make up−300 kcal/) }
  await click(card())
  expect(document.querySelector('[data-testid=bank-sheet]')).toBeTruthy()
  await act(async () => useStore.getState().update(s => { s.nutrition = { ...s.nutrition, quiet: true } }))
  expect(card()).toBe(null)
})

/* ---------- held: its menu, and moving it ---------- */
const diary = () => setS({
  recipes: [{ id: 'P', n: 'Paella', servings: 2, items: [item({ id: '1', q: 200, g: 200, k: 720, p: 14, c: 156, f: 2 }), item({ id: '2', src: 'g:2', n: 'Oil', q: 20, g: 20, k: 180, p: 0, c: 0, f: 20 })] }],
  foodLog: [
    log('z', { src: 'r:P', n: 'Paella', q: 1, u: 'serv', g: 110, k: 450, p: 7, c: 78, f: 11, items: [item({ id: '1' }), item({ id: '2', src: 'g:2', n: 'Oil', q: 10, g: 10, k: 90, p: 0, c: 0, f: 10 })] }),
    log('b', { n: 'Bread', src: 'g:5', t: 2 }),
  ],
})
const held = key => document.querySelector(`[data-food-row="${key}"]`)
const menu = key => act(async () => {
  const el = held(key)
  ;(el.querySelector('.food-e') || el).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
})
const names = m => S().foodLog.filter(e => e.m === m).map(e => e.n)

it('a recipe is deleted from its menu, and stays among the recipes', async () => {
  await diary()
  await menu('z')
  await click(inSheet(/^Delete$/))
  expect(names('lunch')).toEqual(['Paella', 'Bread'])   // asked first
  await click(buttons().filter(b => b.textContent === 'Delete').pop())
  expect(names('lunch')).toEqual(['Bread'])
  expect(S().recipes).toHaveLength(1)
})

it('a food is cut and pasted in a recipe, which is only saved if told to', async () => {
  await diary()
  await menu('b')
  expect(inSheet(/^Paste$/).disabled).toBe(true)
  await click(inSheet(/^Cut$/))
  expect(held('b').className).toMatch(/food-cut/)
  await menu('z')
  await click(inSheet(/^Paste Bread in this recipe$/))
  expect(names('lunch')).toEqual(['Paella'])
  expect(S().foodLog[0].items.map(i => i.n)).toEqual(['Rice', 'Oil', 'Bread'])
  expect(S().recipes[0].items).toHaveLength(2)
  await click(byText(/^Save in the recipe$/))
  // Half of what was cooked was eaten: twice as much in the whole.
  expect(S().recipes[0].items.map(i => [i.n, i.g])).toEqual([['Rice', 200], ['Oil', 20], ['Bread', 200]])
})

it('a copy goes to an empty meal from its own button', async () => {
  await diary()
  await menu('z/2')
  await click(inSheet(/^Copy$/))
  await click([...document.getElementById('food-meal-dinner').querySelectorAll('button')].find(b => /^Paste Oil here$/.test(b.textContent)))
  expect(names('dinner')).toEqual(['Oil'])
  expect(S().foodLog[0].items).toHaveLength(2)
  await click(byText(/^Stop pasting$/))
  expect(byText(/^Paste Oil here$/)).toBe(undefined)
})

it('says by how much a macro goes over its target, and nothing when it does not', async () => {
  const day = c => act(async () => useStore.getState().update(s => {
    s.nutrition = { sex: 'm', birthYear: 1990, heightCm: 178, activity: 'low', goal: 'keep' }
    s.foodLog = [{ id: 'x', d: todayISO(), t: 1, m: 'lunch', src: 'q', n: 'x', k: 500, p: 10, c, f: 5 }]
  }))
  await day(20)
  expect(box.querySelector('.food-bar.over')).toBe(null)
  await day(900)
  expect(box.querySelectorAll('.food-bar.over')).toHaveLength(1)
  expect(box.querySelector('[data-testid=food-summary]').textContent).toMatch(/\d+ g over/)
})
