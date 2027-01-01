import { useEffect, useState } from 'react'
import { Button, Row, Switch } from './ui.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { autoSteps, connectPhoneSteps, openHealthConnect, phoneStepsStatus, readPhoneSteps, withPhoneSteps } from '../lib/phone-steps.js'
import { saveGoals } from '../lib/nutrition-goals.js'

// Steps taken from the phone's Health Connect (lib/phone-steps.js): what keeps them up to date, and
// the sheet that connects them. It shows nothing where the phone cannot give them.

/** Reads the phone's steps into the diary. How many days had any, or null if they cannot be read. */
export async function syncPhoneSteps() {
  if (!autoSteps(useStore.getState().S)) return null
  const r = await readPhoneSteps()
  if (!r) return null
  const { S, update } = useStore.getState()
  // It may have been switched off, or a day typed by hand, while the phone answered.
  const next = autoSteps(S) && withPhoneSteps(S, r.days)
  if (next) update(s => { Object.assign(s, next) })
  return Object.keys(r.days).length
}

/** On opening the app, on coming back to it and every few minutes while it is in front. */
export function PhoneStepsWatcher() {
  const on = useStore(s => autoSteps(s.S))
  useEffect(() => {
    if (!on) return
    const look = () => { if (document.visibilityState !== 'hidden') syncPhoneSteps() }
    look()
    const tm = setInterval(look, 5 * 60000)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(tm); document.removeEventListener('visibilitychange', look) }
  }, [on])
  return null
}

/** { supported, granted }, asked again on coming back from Health Connect; null until it answers. */
function usePhoneSteps() {
  const [st, setSt] = useState(null)
  useEffect(() => {
    let gone = false
    const ask = () => { if (document.visibilityState !== 'hidden') phoneStepsStatus().then(x => { if (!gone) setSt(x) }) }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { gone = true; document.removeEventListener('visibilitychange', ask) }
  }, [])
  return [st, setSt]
}

const NOTE = { margin: '12px 2px' }

function PhoneStepsSheet() {
  const on = useStore(s => autoSteps(s.S)), update = useStore(s => s.update)
  const [st, setSt] = usePhoneSteps()
  const [found, setFound] = useState(null), [refused, setRefused] = useState(false)
  const working = on && st?.granted
  useEffect(() => {
    if (!working) return
    let gone = false
    syncPhoneSteps().then(n => { if (!gone) setFound(n) })
    return () => { gone = true }
  }, [working])
  const turn = async v => {
    if (!v) { update(s => saveGoals(s, { autoSteps: null })); setFound(null); return }
    const r = await connectPhoneSteps()
    setSt(r); setRefused(!r.granted)
    if (r.granted) update(s => saveGoals(s, { burn: 'tracked', autoSteps: true }))
  }
  return <div data-testid="phone-steps">
    <h3>{t('Steps from your watch')}</h3>
    {st && !st.supported ? <p className="muted">{t('It needs the Android app on a phone with Android 14 or later.')}</p> : <>
      <div className="sect-b"><Row icon="figureRun" title={t('Take my steps from the phone')} subtitle={t('Through Health Connect, which is part of Android')}>
        <Switch checked={!!working} disabled={!st} onChange={turn} aria-label={t('Take my steps from the phone')} />
      </Row></div>
      {working && found > 0 && <p className="small muted" style={NOTE}>{t('Working: {0} days with steps in the last four weeks.', found)}</p>}
      {working && found === 0 && <p className="small" style={{ ...NOTE, color: 'var(--orange)' }}>{t('Health Connect has no steps yet. Check that your watch’s app is sharing them.')}</p>}
      {working && found === null && <p className="small muted" style={NOTE}>{t('Reading your steps…')}</p>}
      {refused && !working && <p className="small" style={{ ...NOTE, color: 'var(--orange)' }}>{t('Without the permission they cannot be read. You can give it in Health Connect.')}</p>}
      <p className="small muted" style={NOTE}>{t('Your watch sends its steps to its own app (Mi Fitness, for a Redmi or Xiaomi). In that app’s settings, turn on Health Connect and let it share steps.')}</p>
      <p className="small muted" style={NOTE}>{t('What you type by hand stays as it is; empty the field to go back to the phone’s. Only steps are read, and nothing is written.')}</p>
      <Button variant="tinted" onClick={() => openHealthConnect()}>{t('Open Health Connect')}</Button>
    </>}
  </div>
}
export const openPhoneSteps = () => useUI.getState().openSheet(() => <PhoneStepsSheet />)

/** The way to that sheet from the settings and the targets. */
export function PhoneStepsRow() {
  const on = useStore(s => autoSteps(s.S)), [st] = usePhoneSteps()
  if (!st?.supported) return null
  return <Row icon="figureRun" title={t('Steps from your watch')} subtitle={on && st.granted ? t('On') : t('Instead of typing them each day')} accessory="chevron" onClick={openPhoneSteps} />
}

/** The line under the day's steps: where they come from, or the offer to stop typing them. */
export function PhoneStepsLine({ S, d }) {
  const [st] = usePhoneSteps()
  if (!st?.supported) return null
  if (!autoSteps(S) || !st.granted) return <button type="button" className="food-link small" onClick={openPhoneSteps}>{t('Take them from your watch')}</button>
  return S.stepsAuto?.[d] ? <div className="small dim">{t('From your phone')}</div> : null
}
