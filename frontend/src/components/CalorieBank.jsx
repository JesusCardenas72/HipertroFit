import { useMemo } from 'react'
import Icon from './Icon.jsx'
import { Switch } from './ui.jsx'
import { Why } from './Evidence.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, dateLocale } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { tracked } from '../lib/activity.js'
import { EVEN, bankOf } from '../lib/calorie-bank.js'
import { saveGoals } from '../lib/nutrition-goals.js'

// The week's calories as one account (lib/calorie-bank.js) on screen: the card of the diary, and the
// sheet with the week day by day.

const dayWord = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString(dateLocale(), o)
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtNum(Math.abs(n))

const EDGE = 4   // room for the dots at either end
/** A bar a day from the line of its target: up, what it left for the others; down, what it took. Over
 *  is stated, not scolded: a plain grey. */
function Bars({ b, h }) {
  const up = Math.max(0, ...b.days.map(x => x.diff)), down = Math.max(0, ...b.days.map(x => -x.diff))
  // At least 400 kcal from top to bottom, so that a small difference looks small.
  const span = Math.max(400, up + down), px = (h - 2 * EDGE) / span
  const line = EDGE + (span + up - down) / 2 * px
  return <div className="bank-bars" aria-hidden="true">
    {b.days.map(({ iso, state, diff }) => <div key={iso} className={'bank-d ' + state}>
      <div style={{ height: h }}><span style={{ top: line }} />
        {diff > 0 ? <i className="up" style={{ height: Math.max(3, diff * px), bottom: h - line }} />
          : diff < 0 ? <i className="down" style={{ height: Math.max(3, -diff * px), top: line }} /> : <em style={{ top: line }} />}</div>
      <b>{dayWord(iso, { weekday: 'narrow' })}</b>
    </div>)}
  </div>
}

const says = b => Math.abs(b.bal) < EVEN ? t('Right on target')
  : b.past ? (b.bal > 0 ? t('Not used that week') : t('Over that week'))
    : b.bal > 0 ? t('Saved for another day') : t('Over, to make up')
const Balance = ({ b }) => <span className={'bank-v' + (b.bal >= EVEN ? ' accent' : '')}><b>{signed(b.bal)}</b> kcal</span>
const Total = ({ b }) => b.past ? t('{0} of {1} kcal that week', fmtNum(b.eaten), fmtNum(b.total)) : t('{0} of {1} kcal this week', fmtNum(b.eaten), fmtNum(b.total))

const useBank = (S, d) => useMemo(() => bankOf(S, d), [S, d])

/** On the diary, the week of day `d`; a tap opens it. Nothing while it is off. */
export function BankCard({ S, d }) {
  const b = useBank(S, d)
  if (!b) return null
  return <button type="button" className="card halo bank-card" data-testid="calorie-bank" onClick={() => openBank(d)}>
    <span className="row between"><span><span className="bank-t">{t('Calorie bank')}</span><span className="small muted">{says(b)}</span></span>
      <span className="row bank-r"><Balance b={b} /><Icon name="chevronRight" /></span></span>
    <Bars b={b} h={46} />
    <span className="small muted bank-f">{Total({ b })}{b.over > 0 && b.saved > 0 && ' · ' + t('today has taken {0}', fmtNum(Math.min(b.over, b.saved)))}</span>
  </button>
}

/** What can be done with it, in a sentence. */
function advice(b) {
  if (b.past || Math.abs(b.bal) < EVEN) return null
  if (b.bal > 0) return b.open > 1 ? t('Keep it for the day you like, or share it out: some {0} kcal more a day until Sunday.', fmtNum(b.each)) : t('You can use it until Sunday.')
  if (!b.each) return t('There is no need to make it up: on Monday it starts from zero.')
  const l = t('To make it up: some {0} kcal less a day until Sunday.', fmtNum(b.each))
  return b.undone >= EVEN ? l + ' ' + t('The other {0} are better let go: eating much less is not worth it.', fmtNum(b.undone)) : l
}

function DayLine({ x, bal }) {
  const ahead = x.state === 'ahead' || (x.state === 'today' && x.diff === 0)
  return <div className={'bank-l ' + x.state}>
    <span className="bank-n">{dayWord(x.iso, { weekday: 'short', day: 'numeric' })}</span>
    <span className="grow">{x.state === 'ahead' ? fmtNum(x.t) : <>{fmtNum(x.k)}<span className="dim"> / {fmtNum(x.t)}</span></>}</span>
    {x.state === 'gap' ? <span className="dim small">{t('Does not count')}</span>
      : ahead ? <span className="muted small">{x.to ? (bal > 0 ? t('up to {0}', fmtNum(x.to)) : t('some {0}', fmtNum(x.to))) : x.state === 'today' ? t('Today') : ''}</span>
        : <b className={x.diff > 0 ? 'accent' : ''}>{signed(x.diff)}</b>}
  </div>
}

function BankSheet({ d }) {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const b = useBank(S, d), on = !!S.nutrition?.bank
  return <div data-testid="bank-sheet">
    <h3>{t('Calorie bank')} <Why topic="weekend" /></h3>
    {!b ? <p className="small muted" style={{ margin: '0 0 12px' }}>{t('What you leave uneaten one day is kept for another of the same week, such as the weekend. If you go over, you see how to make it up little by little.')}</p> : <>
      <div className="row between"><span className="muted">{says(b)}</span><Balance b={b} /></div>
      <Bars b={b} h={84} />
      <div className="food-bar big" aria-hidden="true"><i style={{ width: Math.min(100, b.eaten / b.total * 100) + '%', background: 'var(--acc)' }} /></div>
      <div className="small muted" style={{ marginTop: 6 }}>{Total({ b })}</div>
      {advice(b) && <p style={{ margin: '12px 0 0' }}>{advice(b)} <span className="muted">{t('Change carbs and fat; the protein stays the same.')}</span></p>}
      <div className="bank-days">{b.days.map(x => <DayLine key={x.iso} x={x} bal={b.bal} />)}</div>
      {b.gaps > 0 && <p className="small dim">{t('A day with its diary missing or half done counts neither for nor against.')}</p>}
      {!b.past && tracked(S) && !(S.nutrition.kcalOverride > 0) && <p className="small dim">{t('The days to come will also add the training you do.')}</p>}
    </>}
    <div className="sect-b"><div className="lrow">
      <span className="lrow-m"><span className="lrow-t">{t('Keep the account of the week')}</span><span className="lrow-s">{t('From Monday to Sunday. Each Monday it starts from zero.')}</span></span>
      <Switch checked={on} aria-label={t('Keep the account of the week')} onChange={v => update(s => saveGoals(s, { bank: v || null }))} /></div></div>
  </div>
}
export const openBank = (d = todayISO()) => useUI.getState().openSheet(() => <BankSheet d={d} />)

/** How it stands, in a line of the targets. */
export function bankSays(S) {
  const b = bankOf(S)
  return !b ? t('Switched off') : Math.abs(b.bal) < EVEN ? says(b) : `${signed(b.bal)} kcal · ${says(b)}`
}
