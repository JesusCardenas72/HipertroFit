// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Settings from './Settings.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null, user: null, drive: null }
  state.snapshot = () => ({
    S: state.S, user: state.user, drive: state.drive,
    update: mut => { const next = structuredClone(state.S); mut(next); state.S = next },
    replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(),
    signOut: vi.fn(), signOutAll: vi.fn(), resetDemo: vi.fn(), disconnectServer: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: vi.fn(), openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('../lib/api.js', () => ({
  api: vi.fn(), webauthnOK: () => true, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false,
}))
vi.mock('../lib/push.js', () => ({ pushSupported: () => false, enablePush: vi.fn(), disablePush: vi.fn(), sendTestPush: vi.fn() }))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => true }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, shareExport: vi.fn(), syncReminder: vi.fn() }))
vi.mock('../lib/gdrive.js', () => ({ googleDriveSupported: async () => false, FOLDER_NAME: 'HipertroFit' }))
vi.mock('./MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../sheets-nutrition.jsx', () => ({ openNutritionSettings: vi.fn() }))
vi.mock('../sheets.jsx', () => ({
  loadStarterPlan: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(),
  importFromHevy: vi.fn(), equipmentProfileSheet: vi.fn(),
}))
globalThis.__APP_VERSION__ ??= 'test'

let host, root
beforeEach(() => {
  mocks.S = {
    unit: 'kg', restSec: 90, restPauseSec: 15, sound: false, effort: 'none', gifSize: 'full',
    workouts: [], routines: [], exWeights: {},
    equipProfiles: [{ id: 'p1', name: 'Garage', equipment: ['barbell'] }], activeEquipId: 'p1',
  }
  mocks.user = { name: 'Alex' }
  mocks.drive = { on: false }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const open = path => act(async () => root.render(
  <MemoryRouter key={path} initialEntries={[path]}><Routes>
    <Route path="/settings/:page?" element={<Settings />} />
  </Routes></MemoryRouter>))
const titles = () => [...host.querySelectorAll('.lrow-t')].map(e => e.textContent)
const heading = () => host.querySelector('h1').textContent
const tap = title => act(async () => {
  [...host.querySelectorAll('button.lrow')].find(b => b.querySelector('.lrow-t').textContent === title).click()
})

// Every setting, on the page it belongs to. One that leaves its page has to turn up on another.
const WHERE = {
  'Alex': ['Alex', 'Pair the mobile app', 'Sign out', 'Sign out everywhere'],
  'During a workout': ['Effort per set', 'Exercise animations', 'Keep screen awake'],
  'Rest and sounds': ['Rest timer', 'Rest between exercises', 'Warm-up rest', 'Rest-pause rest',
    'Sounds', 'Rest-end sound', 'Exercise-end sound', 'Progression sound', 'Flash screen when timer ends'],
  'Progression and mesocycle': ['Ask how each muscle responded', 'Adjust weight and reps with your feedback and RIR',
    'Target RIR by microcycle', 'Volume ramp across the mesocycle'],
  'Training volume': ['Secondary muscle value', 'Split back', 'Split legs', 'Method'],
  'Equipment and plates': ['Filter by equipment', 'Active profile', 'Garage', 'Add equipment profile', 'Barbell weight'],
  'Appearance': ['Theme', 'Accent color', 'Body diagram', 'Interface and text size'],
  'Language and units': ['Language', 'Weight unit'],
  'Notifications': ['Not supported in this browser.'],
  'Data and backups': ['Sync with Google Drive', 'Drive sync setup', 'Export backup (JSON)', 'Import backup',
    'Import from another app', 'Import from Hevy', 'Load starter plan (PPL)', 'Reset everything'],
}

describe('Settings menu', () => {
  it('offers the topics in order, with the modules switched from the menu itself', async () => {
    await open('/settings')
    expect(titles()).toEqual(['Alex',
      'During a workout', 'Rest and sounds', 'Progression and mesocycle', 'Training volume', 'Equipment and plates',
      'Training and nutrition', 'Only training', 'Only nutrition', 'Nutrition settings', 'AI Coach',
      'Appearance', 'Language and units', 'Notifications', 'Data and backups',
      'In Safari: Share → Add to Home Screen'])
  })

  it('shows both main modules or one alone, and only its settings', async () => {
    const picked = () => [...host.querySelectorAll('button[aria-pressed="true"] .lrow-t')].map(e => e.textContent)
    await open('/settings')
    expect(picked()).toEqual(['Training and nutrition'])

    await tap('Only nutrition')
    await open('/settings#n')
    expect(picked()).toEqual(['Only nutrition'])
    expect(titles()).toEqual(['Alex', 'Training and nutrition', 'Only training', 'Only nutrition', 'Nutrition settings',
      'Appearance', 'Language and units', 'Data and backups', 'In Safari: Share → Add to Home Screen'])

    await tap('Only training')
    await open('/settings#t')
    expect(picked()).toEqual(['Only training'])
    expect(titles()).toEqual(expect.arrayContaining(['During a workout', 'AI Coach', 'Notifications']))
    expect(titles()).not.toContain('Nutrition settings')
  })

  it('does not hide training with a workout in progress', async () => {
    mocks.S.active = { id: 'w' }
    await open('/settings')
    await tap('Only nutrition')
    expect(mocks.S.modules).toBe(undefined)
  })

  for (const [title, rows] of Object.entries(WHERE)) {
    it(`opens “${title}” with its settings`, async () => {
      await open('/settings')
      await tap(title)
      expect(heading()).toBe(title === 'Alex' ? 'Account' : title)
      expect(titles()).toEqual(expect.arrayContaining(rows))
    })
  }

  it('leaves notifications out for a guest, and says the data is only here', async () => {
    mocks.user = null
    await open('/settings')
    expect(titles()).not.toContain('Notifications')
    expect(host.textContent).toContain('Guest mode — data lives only in this browser.')
    await tap('Account')
    expect(titles()).toEqual(['Create passkey profile', 'Sign in with passkey'])
  })

  it('goes back to the menu from a page, and from an address that is no page', async () => {
    await open('/settings/rest')
    await act(async () => { host.querySelector('.hdr .iconbtn').click() })
    expect(heading()).toBe('Settings')
    await open('/settings/constructor')
    expect(heading()).toBe('Settings')
  })
})
