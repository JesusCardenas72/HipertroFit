// The day's steps from the phone's Health Connect, where a watch's own app leaves them (Mi Fitness,
// Samsung Health, Fitbit…). Android 14 or later, in the app only (StepsPlugin.java); everywhere else
// they are typed.
//
// S.nutrition.autoSteps is the user's switch. They land in S.steps like typed ones, and
// S.stepsAuto = { 'YYYY-MM-DD': 1 } says which days came from the phone: those follow it, and a
// figure typed by hand is never touched. Emptying the field hands the day back.
import { WINDOW, MAX_STEPS, tracked } from './activity.js'
import { shiftDay } from './food-log.js'
import { todayISO } from './format.js'
import { lazyAndroidPlugin } from './mobile.js'
import { isOn } from './modules.js'

let plugin = null
const native = () => (plugin ||= lazyAndroidPlugin('Steps'))()
const NONE = { supported: false, granted: false }

/** Whether the phone's steps are wanted: switched on, and the movement counted apart. */
export const autoSteps = S => tracked(S) && !!S.nutrition.autoSteps && isOn(S, 'nutrition')

/** The changes the phone's `days` make to what is saved, { steps, stepsAuto }, or null if none. */
export function withPhoneSteps(S, days, today = todayISO()) {
  const steps = { ...(S.steps || {}) }, was = S.stepsAuto || {}, auto = {}
  const from = shiftDay(today, -WINDOW)
  // Days too old to be read again need no mark.
  for (const d in was) if (d >= from && steps[d] > 0) auto[d] = 1
  let changed = Object.keys(auto).length !== Object.keys(was).length
  for (const [d, v] of Object.entries(days || {})) {
    const n = Math.min(MAX_STEPS, Math.round(v))
    if (!(n > 0) || d < from || d > today || (steps[d] > 0 && !auto[d]) || (steps[d] === n && auto[d])) continue
    steps[d] = n; auto[d] = 1; changed = true
  }
  return changed ? { steps, stepsAuto: auto } : null
}

/** { supported, granted } */
export async function phoneStepsStatus(box = native) {
  const p = (await box())?.plugin
  if (!p) return NONE
  try { return await p.status() } catch { return NONE /* older APK without the plugin */ }
}

/** Asks for the permission and resolves like phoneStepsStatus. */
export async function connectPhoneSteps(box = native) {
  const p = (await box())?.plugin
  if (!p) return NONE
  try { return await p.connect() } catch { return { supported: true, granted: false } }
}

export async function openHealthConnect(box = native) {
  const p = (await box())?.plugin
  try { await p?.openSettings(); return !!p } catch { return false }
}

/** { days } of the last four weeks, or null when they cannot be read. */
export async function readPhoneSteps(today = todayISO(), box = native) {
  const p = (await box())?.plugin
  if (!p) return null
  try {
    if (!(await p.status()).granted) return null
    return { days: (await p.read({ from: shiftDay(today, -WINDOW), to: today })).days || {} }
  } catch { return null }
}
