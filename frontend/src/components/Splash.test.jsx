// @vitest-environment happy-dom
// When the launch screen goes: as soon as the state and the language are there, and never later
// than its limit.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import { _setLangState } from '../lib/i18n-core.js'
import { setLang } from '../lib/i18n.js'
import Splash from './Splash.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root
const el = () => document.getElementById('splash')
const going = () => !el() || el().classList.contains('out')
const wait = ms => act(async () => { vi.advanceTimersByTime(ms) })
const open = async (ready, lang) => {
  useStore.setState(s => ({ ready, S: { ...s.S, lang } }))
  await act(async () => root.render(<Splash />))
}

beforeEach(() => {
  _setLangState('en')
  document.body.innerHTML = '<div id="splash"></div><div id="root"></div>'
  root = createRoot(document.getElementById('root'))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers() })

it('goes at once when everything is there, with no minimum time', async () => {
  await open(true, 'en')
  await wait(1)
  expect(going()).toBe(true)
  await wait(400)
  expect(el()).toBe(null)
})

it('waits for the state', async () => {
  await open(false, 'en')
  await wait(1000)
  expect(going()).toBe(false)
  await act(async () => useStore.setState({ ready: true }))
  await wait(1)
  expect(going()).toBe(true)
})

it('waits for the language, so the first screen is never in English by mistake', async () => {
  await open(true, 'es')
  await wait(500)
  expect(going()).toBe(false)
  await act(async () => { await setLang('es') })
  await wait(1)
  expect(going()).toBe(true)
})

it('a language the app does not have is English', async () => {
  await open(true, 'xx')
  await wait(1)
  expect(going()).toBe(true)
})

it('nothing keeps it past its limit', async () => {
  await open(false, 'es')
  await wait(4100)
  expect(going()).toBe(true)
})
