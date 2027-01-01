// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStore, DEF } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { hold } from './lib/use-hold.js'
import { holdExercise, holdFolder, holdRoutine } from './sheets-hold.jsx'
import { openShared } from './sheets-share.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, host, blob
const copy = x => JSON.parse(JSON.stringify(x))
const mine = { id: 'c1', n: 'Sled drag', bp: 'upper legs', eq: 'sled', custom: true }
function Sheets() { return useUI(s => s.sheets).map(x => <div key={x.id}>{x.render(() => useUI.getState().closeSheet(x.id))}</div>) }
const button = text => [...host.querySelectorAll('button')].find(b => b.textContent === text)
const press = text => act(async () => { button(text).click() })
const sent = async () => JSON.parse(await blob.text())
const S = () => useStore.getState().S

beforeEach(async () => {
  useStore.setState({ S: { ...copy(DEF), customEx: [mine], folders: [{ id: 'f', name: 'Block', open: true }], routines: [
    { id: 'a', name: 'Torso', folder: 'f', ex: [{ id: '0025', sets: 3, reps: 8 }] }, { id: 'b', name: 'Empty', ex: [] }, { id: 'c', name: 'Legs', ex: [{ id: 'c1', sets: 3, reps: 8 }] }] } })
  useUI.setState({ sheets: [], toastMsg: '' })
  vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { blob = b; return 'blob:x' })
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host)
  await act(async () => root.render(<Sheets />))
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.useRealTimers() })

it('shares a routine, its folder or the whole plan', async () => {
  await act(async () => holdRoutine('a'))
  await press('Share this routine')
  expect((await sent()).routines.map(r => r.name)).toEqual(['Torso'])
  await act(async () => holdFolder('f'))
  await press('Share the routines in this folder')
  expect(await sent()).toMatchObject({ name: 'Block', routines: [{ name: 'Torso' }] })
  await act(async () => holdRoutine('b'))
  expect(button('Share this routine').disabled).toBe(true)
  await press('Share the whole plan')
  expect((await sent()).routines).toHaveLength(3)
})

it('an exercise of one’s own arrives whole and goes into a routine with its set-up', async () => {
  await act(async () => holdExercise(mine, { id: 'c1', sets: 5, reps: 12 }))
  await press('Share')
  const text = await blob.text()
  await act(async () => useStore.setState({ S: { ...S(), customEx: [] } }))
  await act(async () => { expect(openShared(text)).toBe(true) })
  expect(host.textContent).toContain('Sled drag')
  await press('Only add it to my exercises')
  expect(S().customEx.map(x => x.n)).toEqual(['Sled drag'])
  await act(async () => { openShared(text) })
  expect(host.textContent).toContain('You already have this exercise.')
  await press('Add to a routine')
  await act(async () => [...host.querySelectorAll('.item')].find(x => x.textContent.startsWith('Empty')).click())
  await press('Add to routine')
  expect(S().customEx).toHaveLength(1)
  expect(S().routines[1].ex).toMatchObject([{ id: S().customEx[0].id, sets: 5, reps: 12 }])
})

it('opens on letting go of a hold, not on a tap, a scroll or a button inside', async () => {
  vi.useFakeTimers()
  const open = vi.fn(), tap = vi.fn()
  await act(async () => root.render(<div id="x" onClick={tap} {...hold(open)}><button>in</button></div>))
  const el = host.querySelector('#x')
  const fire = (type, target = el, o = {}) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: 5, clientY: 5, ...o }))
  const run = (ms, ...rest) => { fire('pointerdown', ...rest); vi.advanceTimersByTime(ms); fire('pointerup'); el.click(); vi.advanceTimersByTime(200) }
  run(100); expect([open.mock.calls.length, tap.mock.calls.length]).toEqual([0, 1])
  run(500, el.firstChild); expect([open.mock.calls.length, tap.mock.calls.length]).toEqual([0, 2])
  run(500); expect([open.mock.calls.length, tap.mock.calls.length]).toEqual([1, 2])
  el.firstChild.dataset.through = ''
  run(500, el.firstChild); expect([open.mock.calls.length, tap.mock.calls.length]).toEqual([2, 2])
  open.mockClear(); open()
  fire('pointerdown'); fire('pointermove', el, { clientY: 40 }); vi.advanceTimersByTime(500); fire('pointerup'); vi.advanceTimersByTime(200)
  expect(open).toHaveBeenCalledTimes(1)
  fire('pointerdown'); vi.advanceTimersByTime(500); fire('pointercancel'); vi.advanceTimersByTime(200)
  expect(open).toHaveBeenCalledTimes(1)
})
