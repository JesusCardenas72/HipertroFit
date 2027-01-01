// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDemoState } from '../lib/demoSeed.js'
import { mesoState } from '../lib/mesocycle.js'
import { useStore } from '../store/useStore.js'
import { startFlow, logExtraSheet } from '../sheets.jsx'
import MicrocycleCard from './MicrocycleCard.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
vi.mock('../sheets.jsx', () => ({
  dayOverrideSheet: vi.fn(), startFlow: vi.fn(), loadStarterPlan: vi.fn(), resumePausedWorkout: vi.fn(),
  logExtraSheet: vi.fn(), Calendar: () => <div className="cal-grid" />,
}))

let host, root
beforeEach(() => {
  // A Saturday: the demo trains Monday, Wednesday and Friday, so today is never trained yet.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 8, 12, 10) })
  useStore.getState().update(s => { Object.assign(s, buildDemoState()); s.lang = 'en'; s.active = null })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.clearAllMocks() })

const draw = () => act(async () => root.render(<MemoryRouter><MicrocycleCard /></MemoryRouter>))
const q = sel => host.querySelector(sel)
const starts = () => [...host.querySelectorAll('.tag')].filter(e => e.textContent === 'Start').length

describe('Home card', () => {
  it('puts a deload that is due first, above the week and today', async () => {
    expect(mesoState(useStore.getState().S).suggest).toBe(true)
    await draw()
    expect(q('.card').firstElementChild).toBe(q('[data-testid="deload-due"]'))
  })

  it('offers a single Start, with freestyle and extra work still one tap away', async () => {
    await draw()
    expect(starts()).toBe(1)
    await act(async () => q('.today-row.main').click())
    expect(startFlow).toHaveBeenLastCalledWith(expect.any(String))
    await act(async () => q('[data-testid="home-free"]').click())
    expect(startFlow).toHaveBeenLastCalledWith(null)
    await act(async () => q('[data-testid="home-extra"]').click())
    expect(logExtraSheet).toHaveBeenCalledOnce()
  })

  it('shows the week, and the month only when asked for', async () => {
    await draw()
    const toggle = q('.month-toggle')
    expect(host.querySelectorAll('.prog-day').length).toBe(7)
    expect(q('.cal-grid')).toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await act(async () => toggle.click())
    expect(q('.cal-grid')).not.toBeNull()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await act(async () => toggle.click())
    expect(q('.cal-grid')).toBeNull()
  })

  it('with a session running, offers to resume it and no Start at all', async () => {
    useStore.getState().update(s => { s.active = { id: 'a', name: 'Push', routineId: s.routines[0].id, start: Date.now(), entries: [] } })
    await draw()
    expect(starts()).toBe(0)
    expect(q('.today-row.main').textContent).toContain('Resume')
    expect(q('[data-testid="home-free"]')).toBeNull()
  })
})
