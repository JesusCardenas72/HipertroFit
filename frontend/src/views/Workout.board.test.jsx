// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout from './Workout.jsx'
import Modals from '../components/Modals.jsx'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'

vi.mock('../lib/sound.js', () => ({
  beep: vi.fn(), vibrate: vi.fn(), playClips: vi.fn(), stopClips: vi.fn(), holdFocus: vi.fn(() => () => {}),
  clipsDuration: vi.fn(() => Promise.resolve(0)),
}))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const clone = value => JSON.parse(JSON.stringify(value))

let root
let container

const sets = (n, w = 10) => Array.from({ length: n }, () => ({ w, r: 10, done: false }))
// A superset of two, an exercise on its own and a timed hold.
const plan = () => [
  { id: 'a', sg: 'g1', target: { sets: 2, reps: 10 }, sets: sets(2) },
  { id: 'b', sg: 'g1', target: { sets: 2, reps: 10 }, sets: sets(2, 20) },
  { id: 'c', target: { sets: 3, reps: 10 }, sets: sets(3, 30) },
  { id: 'd', target: { mode: 'time', sets: 1, sec: 45 }, sets: [{ sec: 45, w: 0, done: false }] },
]

function renderWorkout({ cur = 0, entries = plan(), effort = 'none' } = {}) {
  const S = clone(DEF)
  S.setView = 'board'
  S.effort = effort
  S.active = { id: 'board-test', d: '2026-08-11', start: Date.now(), routineId: null, name: 'Board test', bw: null, cur, entries }
  useStore.setState({ S, user: null })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<MemoryRouter><Workout /><Modals /></MemoryRouter>))
}

const $ = sel => container.querySelector(sel) || document.querySelector(sel)
const $$ = sel => [...container.querySelectorAll(sel)]
const click = node => act(() => node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
const active = () => useStore.getState().S.active
const row = i => $(`.bd-row[data-exidx="${i}"]`)
const squares = i => [...row(i).querySelectorAll('.bd-sq:not(.add)')]
const now = () => $('[data-testid="board-now"]')
const front = () => $$('.bd-sq.on').map(el => [Number(el.closest('.bd-row').dataset.exidx), Number(el.dataset.set)])
const sheetButton = label => [...document.querySelectorAll('.setsheet button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label)

beforeEach(() => {
  localStorage.clear()
  useUI.setState({ sheets: [], toastMsg: '', timer: null, work: null })
  useStore.setState({ S: clone(DEF), user: null })
})

afterEach(() => {
  vi.useRealTimers()
  if (root) act(() => root.unmount())
  if (container) container.remove()
  root = null
  container = null
})

describe('the board', () => {
  it('shows every exercise with a numbered square per set, supersets boxed together', () => {
    renderWorkout()
    expect($$('.bd-unit').map(u => u.querySelectorAll('.bd-row').length)).toEqual([2, 1, 1])
    expect($$('.bd-unit').map(u => u.classList.contains('ss'))).toEqual([true, false, false])
    expect(squares(2).map(q => q.querySelector('strong').textContent)).toEqual(['1', '2', '3'])
    expect(squares(2)[0].querySelector('small').textContent).toBe('30×10')
    expect([...$$('.bd-let')].map(n => n.textContent)).toEqual(['A', 'B'])
  })

  it('takes the place of the dock and of prev / next, and keeps the foot', () => {
    renderWorkout()
    expect($('.wdock')).toBeNull()
    expect($('.wnav')).toBeNull()
    expect($$('.wfoot .wtool')).toHaveLength(3)
  })

  it('opens on the next set of the exercise in front', () => {
    renderWorkout({ cur: 2 })
    expect(front()).toEqual([[2, 0]])
    expect(now().textContent).toContain('Set 1')
    expect(now().querySelector('.bd-vals').textContent).toBe('30kg10reps')
  })

  it('opens the wheels on the square tapped, of any exercise, and moves the session to it', () => {
    renderWorkout()
    click(squares(2)[1])
    expect(active().cur).toBe(2)
    expect(front()).toEqual([[2, 1]])
    expect(document.querySelectorAll('.setsheet .wheel')).toHaveLength(2)
    expect($('.setsheet h3').textContent).toBe('Set 2')
  })

  it('opens the same wheels from a value of the card', () => {
    renderWorkout({ cur: 2 })
    click(now().querySelector('.bd-vals button'))
    expect($('.setsheet h3').textContent).toBe('Set 1')
  })

  it('takes a superset round by round, resting once it is whole', () => {
    renderWorkout()
    click(now().querySelector('.dh-go'))
    expect(front()).toEqual([[1, 0]])
    expect(useUI.getState().timer).toBeNull()
    click(now().querySelector('.dh-go'))
    expect(front()).toEqual([[0, 1]])
    expect(useUI.getState().timer).not.toBeNull()
    expect(squares(0)[0].classList.contains('done')).toBe(true)
  })

  it('ticks a set of another exercise off from its sheet, then moves on to that exercise’s next', () => {
    renderWorkout()
    click(squares(2)[0])
    click(sheetButton('Complete set'))
    expect(active().entries[2].sets.map(s => s.done)).toEqual([true, false, false])
    expect(document.querySelector('.setsheet')).toBeNull()
    expect(active().cur).toBe(2)
    expect(front()).toEqual([[2, 1]])
  })

  it('adds a warm-up from the sheet, ahead of the work sets', () => {
    renderWorkout()
    click(squares(2)[0])
    click(sheetButton('Add warm-up set'))
    expect(active().entries[2].sets).toHaveLength(4)
    expect(squares(2)[0].classList.contains('warm')).toBe(true)
    expect(front()).toEqual([[2, 0]])
  })

  it('waits on a drop-set until its drops are ticked', () => {
    renderWorkout({ cur: 2 })
    click(squares(2)[0])
    click(sheetButton('Drop'))
    expect(active().entries[2].sets[0].drops).toHaveLength(1)
    click(sheetButton('Done'))
    expect(squares(2)[0].querySelector('em.drop').textContent).toBe('+1')
    click(now().querySelector('.dh-go'))
    expect(front()).toEqual([[2, 0]])
    expect(squares(2)[0].classList.contains('done')).toBe(false)
    click(now().querySelector('.bd-int .st-ck'))
    expect(squares(2)[0].classList.contains('done')).toBe(true)
    expect(front()).toEqual([[2, 1]])
  })

  it('adds a set with the dashed square, and asks how far on a superset', () => {
    renderWorkout()
    click(row(2).querySelector('.bd-sq.add'))
    expect(active().entries[2].sets).toHaveLength(4)
    click(row(0).querySelector('.bd-sq.add'))
    expect(active().entries[0].sets).toHaveLength(2)
    expect(document.body.textContent).toContain('Every exercise in the superset')
  })

  it('moves to an exercise by its name, and unfolds the tools of the one in front', () => {
    renderWorkout()
    click(row(2).querySelector('.bd-ex'))
    expect(active().cur).toBe(2)
    expect(row(2).querySelector('[data-testid="ex-tools"]')).toBeNull()
    click(row(2).querySelector('.bd-ex'))
    const labels = [...row(2).querySelectorAll('[data-testid="ex-tools"] button')].map(b => b.getAttribute('aria-label'))
    expect(labels).toEqual(['Note', 'Details', 'Rest between sets', 'Open progression settings', 'Exercise progress', 'Swap exercise', 'Make superset', 'Remove exercise'])
  })

  it('unpairs a superset from its tools', () => {
    renderWorkout()
    click(row(0).querySelector('.bd-ex'))
    click(row(0).querySelector('[aria-label="Unpair"]'))
    expect($$('.bd-unit')).toHaveLength(4)
  })

  it('keeps the note of the exercise in front in sight, in its card', () => {
    const entries = plan()
    entries[2].target.note = 'Slow on the way down'
    renderWorkout({ cur: 2, entries })
    expect(now().querySelector('.bd-notes').textContent).toContain('Slow on the way down')
  })

  it('times a hold from the card', () => {
    renderWorkout({ cur: 3 })
    expect(squares(3)[0].querySelector('small').textContent).toBe('0:45')
    click(now().querySelector('.dh-play'))
    expect(useUI.getState().work).not.toBeNull()
    act(() => useUI.getState().stopWork())
  })

  it('shows the effort only where it is logged', () => {
    renderWorkout({ cur: 2, effort: 'rir' })
    expect(now().querySelectorAll('.bd-vals button')).toHaveLength(3)
  })

  it('lifts a row held by its name, never by its squares', () => {
    renderWorkout()
    vi.useFakeTimers()
    const pointer = (type, target) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { pointerId: 7, clientX: 10, clientY: 100, isPrimary: true, pointerType: 'touch', button: 0 })
      act(() => { target.dispatchEvent(event) })
    }
    pointer('pointerdown', squares(2)[0])
    act(() => { vi.advanceTimersByTime(400) })
    expect(row(2).classList.contains('lifted')).toBe(false)
    pointer('pointerup', squares(2)[0])
    pointer('pointerdown', row(2).querySelector('.bd-ex'))
    act(() => { vi.advanceTimersByTime(400) })
    expect(row(2).classList.contains('lifted')).toBe(true)
    pointer('pointercancel', row(2).querySelector('.bd-ex'))
    expect(row(2).classList.contains('lifted')).toBe(false)
  })

  it('hands the set in front over to the drum, and takes it from the session', () => {
    renderWorkout({ cur: 2 })
    click(squares(2)[2])
    act(() => useUI.setState({ sheets: [] }))
    click($('[data-testid="set-view"]'))
    expect(useStore.getState().S.setView).toBe('drum')
    expect($('.drum-ch.hero .dh-kind').textContent).toContain('Set 3')
  })
})

describe('the last sessions under an exercise', () => {
  const past = (n, entries, extra) => ({ id: 'p' + n, d: `2026-08-0${n}`, entries, ...extra })
  const did = (w, r, rir) => Array.from({ length: 3 }, () => ({ w, r, rir, done: true }))
  const withHistory = workouts => {
    renderWorkout()
    act(() => useStore.getState().update(s => { s.workouts = workouts }))
  }
  const steps = i => [...row(i).querySelectorAll('.bd-step')]

  it('shows each one as a step with sets × weight × reps and RIR, coloured by how it went', () => {
    withHistory([past(1, [{ id: 'c', sets: did(25, 10, 2) }]), past(3, [{ id: 'c', sets: did(27.5, 10, 2) }]), past(5, [{ id: 'c', sets: did(27.5, 9, 1) }])])
    expect(steps(2).map(s => s.textContent)).toEqual(['3×27.5×9R1', '3×27.5×10R2', '3×25×10R2'])
    expect(steps(2).map(s => s.className.split(' ')[1])).toEqual(['down', 'up', 'first'])
    expect(row(0).querySelector('.bd-marks')).toBeNull()
  })

  it('opens the whole history with a tap, without moving the session', () => {
    withHistory(Array.from({ length: 9 }, (_, i) => past(i + 1, [{ id: 'c', sets: did(20 + i, 10, 2) }])))
    expect(steps(2)).toHaveLength(6)
    click(row(2).querySelector('.bd-marks'))
    expect(document.querySelectorAll('.exmarks li')).toHaveLength(9)
    expect(document.querySelector('.exmarks li b').textContent).toBe('3×28×10R2')
    expect(active().cur).toBe(0)
  })
})
