import { useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import { Button, DateField, Segmented, Switch } from './ui.jsx'
import { Why } from './Evidence.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { shiftDay } from '../lib/food-log.js'
import { quiet } from '../lib/food-quiet.js'
import { isOn } from '../lib/modules.js'
import { targets } from '../lib/nutrition-math.js'
import { breakTargets } from '../lib/food-day.js'
import { LENGTHS, breakHint, breakOn, breakState, breakWithDeloads, cancelBreak, endBreak, planBreak, putOffBreak } from '../lib/diet-break.js'

// Diet breaks (lib/diet-break.js) on screen: the band of a day in one, the suggestion, the sheet
// that plans them, and the line a deload shows on Home.

const SOON = 7

/** On the diary: that day `d` is a break day, or, today, that one is close. */
export function BreakBand({ S, d }) {
  const today = todayISO(), b = breakOn(S, d, today)
  const soon = !b && d === today && breakState(S, today).next
  if (!b && !(soon && soon.from <= shiftDay(today, SOON))) return null
  return <section className="card food-tip" data-testid="diet-break">
    <Icon name="calendar" />
    <div className="grow">
      <b>{b ? t('Diet break') : t('Diet break from {0}', fmtDate(soon.from, true))}</b>
      <div className="small muted">{b ? t('Until {0} you eat to keep your weight, with the same protein.', fmtDate(b.to, true)) : t('That day your target goes up to what you spend.')}
        {b && d === today && ' ' + t('If the scale goes up a little, it is mostly water.')}</div>
      <Button size="sm" style={{ marginTop: 8 }} onClick={openBreaks}>{t('Manage')}</Button>
    </div>
  </section>
}

/** The suggestion, `h` as breakHint gives it. */
export function BreakHint({ h }) {
  const update = useStore(s => s.update)
  const deload = h.kind === 'deload'
  const accept = () => {
    if (!deload) return openBreaks()
    update(s => breakWithDeloads(s, true))
    useUI.getState().toast(t('Your deloads will be a diet break too'))
  }
  return <section className="card food-tip" data-testid="diet-break-hint">
    <Icon name="calendar" />
    <div className="grow">
      <b>{!deload ? t('A break from the diet?') : h.next ? t('A deload is next: rest from the diet too?') : t('You are on a deload: rest from the diet too?')} <Why topic="breaks" /></b>
      <div className="small muted">{t('You have been {0} weeks in a deficit. A week eating to keep your weight does not spoil what you have done: the diet lasts a week more and usually brings less hunger.', h.weeks)}</div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <Button size="sm" variant="tinted" onClick={accept}>{deload ? t('Yes, with my deloads') : t('Plan it')}</Button>
        <Button size="sm" variant="ghost" onClick={() => update(s => putOffBreak(s))}>{t('Not now')}</Button>
      </div>
    </div>
  </section>
}
export const useBreakHint = S => useMemo(() => breakHint(S), [S.nutrition, S.foodLog, S.bodyweight, S.meso, S.program, S.workouts, S.cycleLog])

/** Where the breaks stand, in a line. */
export function breakSays(S, today = todayISO()) {
  const { now, next, deload } = breakState(S, today)
  if (now) return t('Now, until {0}', fmtDate(now.to, true))
  if (next) return t('From {0} to {1}', fmtDate(next.from, true), fmtDate(next.to, true))
  if (S.nutrition?.breakDeload && isOn(S, 'training')) return deload === 'next' ? t('With your next microcycle, a deload') : t('With every deload')
  return t('None planned')
}

/** Beside a deload on Home, that the diet rests too. */
export function BreakWithDeload({ S }) {
  if (!isOn(S, 'nutrition') || !breakOn(S, todayISO())) return null
  return <div className="small" data-testid="deload-break">{t('Diet break too: these days you eat to keep your weight.')}</div>
}

function BreakSheet({ close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const today = todayISO()
  const [from, setFrom] = useState(today)
  const [days, setDays] = useState(LENGTHS[0])
  const { now } = breakState(S, today), hush = quiet(S)
  const T = targets(S, undefined, today, today), B = breakTargets(S, today, today)
  const planned = (S.nutrition?.breaks || []).filter(b => b.from > today)
  const range = b => t('From {0} to {1}', fmtDate(b.from, true), fmtDate(b.to, true))
  return <div data-testid="break-sheet">
    <h3>{t('Diet breaks')} <Why topic="breaks" /></h3>
    <p className="small muted" style={{ margin: '0 0 12px' }}>{t('A week or two eating to keep your weight, in the middle of a deficit. You do not lose fat any faster and the diet takes that much longer, but it gets easier: in a trial with people who trained there was less hunger.')}</p>
    {!B ? <p className="small" style={{ color: 'var(--orange)' }}>{T?.goal === 'keep' ? t('There is no deficit to rest from.') : t('To know what you spend, the targets need your year of birth, height and weight.')}</p> : <>
      {!hush && <p className="small" style={{ margin: '0 0 12px' }}>{t('In a break: about {0} kcal a day instead of {1}, with the same protein.', fmtNum(B.k), fmtNum(T.k))}</p>}
      {now && <div className="card" style={{ marginBottom: 12 }}>
        <b>{t('Now, until {0}', fmtDate(now.to, true))}</b>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <Button size="sm" onClick={() => { update(s => endBreak(s, today)); useUI.getState().toast(t('Back to the deficit from today')) }}>{t('End it today')}</Button>
        </div>
      </div>}
      {isOn(S, 'training') && <div className="sect-b"><div className="lrow">
        <span className="lrow-m"><span className="lrow-t">{t('With every deload')}</span><span className="lrow-s">{t('It starts and ends with the deload microcycle, two weeks at most.')}</span></span>
        <Switch checked={!!S.nutrition.breakDeload} aria-label={t('With every deload')} onChange={v => update(s => breakWithDeloads(s, v, today))} /></div></div>}
      {planned.length > 0 && <><h4 className="sec">{t('Planned')}</h4>
        <div className="sect-b">{planned.map(b => <div key={b.from} className="lrow">
          <span className="lrow-m"><span className="lrow-t">{range(b)}</span></span>
          <button className="iconbtn" aria-label={t('Delete: {0}', range(b))} onClick={() => update(s => cancelBreak(s, b.from))}><Icon name="trash" /></button></div>)}</div></>}
      <h4 className="sec">{t('On the dates you choose')}</h4>
      <DateField value={from} min={today} onChange={v => v && setFrom(v)} />
      <div style={{ margin: '10px 0' }}><Segmented value={days} onChange={setDays} options={LENGTHS.map(n => ({ value: n, label: n === 7 ? t('1 week') : t('2 weeks') }))} /></div>
      <Button variant="tinted" icon="plus" onClick={() => {
        update(s => planBreak(s, from, days))
        useUI.getState().toast(t('Break planned from {0}', fmtDate(from, true)))
      }}>{t('Plan the break')}</Button>
    </>}
    <Button variant="ghost" onClick={close} style={{ marginTop: 8 }}>{t('Done')}</Button>
  </div>
}
export const openBreaks = () => useUI.getState().openSheet(close => <BreakSheet close={close} />)
