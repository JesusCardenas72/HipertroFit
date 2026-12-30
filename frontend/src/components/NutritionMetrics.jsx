import { useMemo } from 'react'
import Icon from './Icon.jsx'
import { Button, Row, Switch } from './ui.jsx'
import { openEvidence } from './Evidence.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { dateLocale, t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.js'
import { isOn } from '../lib/modules.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { QUIET_METRICS, quiet } from '../lib/food-quiet.js'
import { METRICS, chosenMetrics, metricsOf, phaseReading } from '../lib/nutrition-metrics.js'

// How eating is going, measure by measure (lib/nutrition-metrics.js): the whole list in Stats and
// in a sheet, and one line in the diary that opens it. A measure out of range is stated with a
// word and what to do, never scolded, and each opens the science behind its range.

// The pace and the waist ratio are told apart by their second decimal.
const fmt2 = v => (Math.round(v * 100) / 100).toLocaleString(dateLocale())
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt2(Math.abs(v))
const pct = v => signed(v) + ' %'
/** name, unit, evidence topic, and how a limit of its range is written. */
const LOOK = {
  pace: ['Weight pace', '{0} % a week', 'weighing', pct],
  balance: ['Energy balance', '{0} kcal a day', 'energy', v => signed(v) + ' kcal'],
  near: ['Days near your calories', '{0} %', 'logging'],
  protein: ['Protein', '{0} g/kg', 'protein'],
  meals: ['Meals with protein', '{0} a day', 'meals'],
  fat: ['Fat', '{0} % of the energy', 'fat', v => v + ' %'],
  carbs: ['Carbs', '{0} g/kg', 'carbs'],
  fibre: ['Fibre', '{0} g a day', 'fibre', v => v + ' g'],
  satfat: ['Saturates', '{0} % of the energy', 'limits', v => v + ' %'],
  salt: ['Salt', '{0} g a day', 'limits', v => v + ' g'],
  weekend: ['Weekend against weekdays', '{0} kcal a day', 'weekend'],
  coverage: ['Days logged', '{0} %', 'logging', v => v + ' %'],
  waist: ['Waist to height', '{0}', 'waist'],
}
const SIGNED = ['pace', 'balance', 'weekend']
const topicOf = (m, goal) => (m.id === 'pace' && goal === 'lose' ? 'loss' : m.id === 'pace' && goal === 'gain' ? 'gain' : LOOK[m.id][2])

const SAY = {
  pace: { lose: ['Faster than advised: muscle is at risk.', 'Slower than planned, or not going down.'],
    gain: ['You are hardly gaining.', 'Faster than advised: more of it is fat.'], keep: ['You are losing weight.', 'You are gaining weight.'] },
  balance: { lose: ['A deficit over 500 kcal a day holds muscle gain back.', 'According to your diary there is no deficit.'],
    gain: ['According to your diary there is no surplus.', 'A large surplus: most of it turns into fat.'] },
  protein: ['Below what is advised for gaining or keeping muscle.', 'More than you need: it does no more for muscle.'],
  fat: ['Low: raise it if it goes on for weeks.', 'High: it leaves less room for carbs and protein.'],
  carbs: ['Below the usual advice for gaining muscle.'],
  fibre: ['Short of fibre: pulses, whole grains, fruit and vegetables bring it.'],
  satfat: [null, 'Over the health limit.'], salt: [null, 'Over the health limit.'],
  coverage: ['With gaps, the averages say less.'],
  waist: [null, 'Half your height or more: worth asking a health professional.'],
}
const WHY = {
  days: 'It takes {0} full days.', weight: 'Log your weight a few times a week.', profile: 'Fill in your targets.',
  waist: 'Log your waist in Measurements.', label: 'Too few foods state it.',
  break: 'A diet break moves water: the pace is read again a week after it.',
}
const STATE = { in: 'Within the reference', low: 'Below the reference', high: 'Above the reference', info: 'No reference', none: 'Not enough data' }

function noteOf(m, goal) {
  if (m.state === 'none') return t(WHY[m.why], m.id === 'weekend' ? 14 : 7)
  if (m.id === 'near') return t('{0} of {1} days within 10 %', m.n, m.of)
  if (m.id === 'meals') return t('Meals with {0} g of protein or more.', m.per)
  if (m.id === 'weekend') return m.state === 'high' ? t('It adds {0} kcal a day to your week’s average.', fmtNum(m.daily)) : null
  if (m.id === 'pace' && m.state === 'info') return t('Slower on average, with a diet break in between.')
  const say = Array.isArray(SAY[m.id]) ? SAY[m.id] : SAY[m.id]?.[goal]
  const s = m.state === 'low' ? say?.[0] : m.state === 'high' ? say?.[1] : null
  return s ? t(s) : m.id === 'coverage' ? t('{0} of {1} days logged in full', m.n, m.of) : null
}
function rangeOf(m) {
  const f = LOOK[m.id][3] || fmtNum
  if (m.id === 'waist') return t('Reference: under {0}', fmt2(m.hi || 0.5))
  if (m.lo != null && m.hi != null) return t('Reference: {0} to {1}', f(m.lo), f(m.hi))
  if (m.lo != null) return t('Reference: {0} or more', f(m.lo))
  return m.hi != null ? t('Reference: {0} or less', f(m.hi)) : null
}

// Without figures (lib/food-quiet.js) a measure is told in words alone.
const WORDS = {
  pace: { lose: 'Your weight is going down at a good pace.', keep: 'Your weight holds steady.', gain: 'Your weight is going up at a good pace.' },
  protein: 'You are getting enough protein.', meals: 'Your protein is well spread over the day.', fibre: 'You are getting enough fibre.',
}
const FEW = { days: 'It takes a week of diary.', weight: WHY.weight, profile: WHY.profile, label: WHY.label, break: WHY.break }
/** A measure in a sentence, or null for one that only a figure tells. */
export function wordsOf(m) {
  if (m.state === 'none') return t(FEW[m.why] || 'Not enough data')
  if (m.state === 'in') { const w = WORDS[m.id]; return w ? t(w[m.goal] || w) : null }
  return m.id === 'meals' ? t('Few of your meals bring enough protein.') : noteOf(m, m.goal)
}

function MetricRow({ m, hush }) {
  const [name, unit] = LOOK[m.id], { goal } = m
  const v = m.v == null ? '—' : (m.least ? '≥ ' : '') + t(unit, SIGNED.includes(m.id) ? signed(m.v) : fmt2(m.v))
  const range = hush || m.state === 'none' ? null : rangeOf(m), note = hush ? wordsOf(m) : noteOf(m, goal)
  return <div className="lrow tap nm" data-metric={m.id} data-state={m.state} {...tappable(() => openEvidence(topicOf(m, goal)))}>
    <span className={'nm-dot ' + m.state} role="img" aria-label={t(STATE[m.state])}>
      {m.state === 'in' ? <Icon name="check" /> : m.state === 'low' ? <Icon name="arrowDown" /> : m.state === 'high' ? <Icon name="arrowUp" /> : <Icon name="minus" />}</span>
    <span className="lrow-m">
      <span className="nm-h"><span>{t(name)}</span>{!hush && <b>{v}</b>}</span>
      {range && <span className="lrow-s">{range}{m.margin != null && ' · ' + t('margin ±{0}', fmt2(m.margin))}</span>}
      {note && <span className="lrow-s nm-note">{note}</span>}
    </span>
  </div>
}

const PHASE = {
  lossGood: 'You are losing weight and keeping your strength: a good sign for your muscle.',
  lossRisk: 'Your weight and your strength are going down. Check the pace, the protein and your sleep.',
  gainGood: 'Your weight and your strength are going up: the surplus is being put to use.',
  gainBoth: 'You are gaining strength, and waist too. A slightly slower pace would add less fat.',
  gainFat: 'Your weight and your waist go up, but not your strength. Lower the pace and check your training.',
  gainStall: 'Your weight goes up but your strength does not yet. Check effort, volume and rest.',
  recomp: 'Your weight holds and your waist shrinks: probably less fat and the same muscle or more.',
  steadyUp: 'Your weight holds and your strength goes up: a sign of progress at maintenance.',
  steady: 'Weight and strength hold steady.',
}
function Phase({ p, hush }) {
  return <div className="nm-phase" data-testid="phase" {...tappable(() => openEvidence('phase'))}>
    <div className="small dim">{t('Your last 8 weeks')}</div>
    <div>{t(PHASE[p.key])}</div>
    {!hush && <div className="small muted">{[t('weight {0} % a week', signed(p.weight)), p.waist != null && t('waist {0} cm', signed(p.waist)), t('strength {0} %', signed(p.strength))].filter(Boolean).join(' · ').replace(/ %/g, '\u00a0%')}</div>}
  </div>
}

function PickSheet() {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const on = chosenMetrics(S)
  const flip = (id, v) => update(s => { s.nutrition = { ...(s.nutrition || {}), metrics: METRICS.filter(x => (x === id ? v : on.includes(x))) } })
  return <>
    <h3>{t('Choose measures')}</h3>
    <p className="muted small" style={{ margin: '0 0 10px' }}>{t('Pick the ones that help you. Fewer is often better.')}</p>
    <div className="sect-b">{METRICS.map(id => <Row key={id} title={t(LOOK[id][0])}>
      <Switch checked={on.includes(id)} aria-label={t(LOOK[id][0])} onChange={v => flip(id, v)} /></Row>)}</div>
  </>
}
const openPick = () => useUI.getState().openSheet(() => <PickSheet />)

// What the measures are worked out from: a set ticked in the workout screen is not in it.
const deps = S => [S.foodLog, S.bodyweight, S.nutrition, S.measures, S.workouts, S.steps, S.unit, S.body, S.program, S.meso, S.week, S.dayPlan, S.routines]
const useMetrics = S => useMemo(() => metricsOf(S, undefined, quiet(S) ? QUIET_METRICS : undefined), deps(S))

function List({ S }) {
  const l = useMetrics(S), hush = quiet(S), phase = useMemo(() => phaseReading(S), [S.bodyweight, S.measures, S.workouts, S.unit])
  return <>
    {phase && <Phase p={phase} hush={hush} />}
    {l.length ? <div className="nm-list">{l.map(m => <MetricRow key={m.id} m={m} hush={hush} />)}</div> : <p className="muted">{t('No measure picked.')}</p>}
    <p className="small dim" style={{ margin: '8px 0' }}>{hush ? t('From your full days of the last 4 weeks. Tapping one opens the science behind it, which does have figures.') : t('Averages of your full days of the last 4 weeks. Tap a measure to see where its reference comes from.')}</p>
    {!hush && <Button size="sm" icon="list" onClick={openPick}>{t('Choose measures')}</Button>}
  </>
}

function MetricsSheet() {
  const S = useStore(s => s.S)
  return <><h3>{quiet(S) ? t('How you are doing') : t('Your measures')}</h3><List S={S} /></>
}
export const openMetrics = () => useUI.getState().openSheet(() => <MetricsSheet />)

/** Stats ▸ the measures, once there is a diary. */
export default function NutritionMetrics({ S }) {
  if (!isOn(S, 'nutrition') || !(S.foodLog || []).length) return null
  return <div className="card" data-testid="nutrition-metrics">
    <h2>{t('Measures')} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {t('last 4 weeks')}</span></h2>
    <List S={S} />
  </div>
}

/** The diary's line: how many are in range, and the way into all of them. */
export function MetricsLine({ S }) {
  const l = useMetrics(S)
  const judged = l.filter(m => ['in', 'low', 'high'].includes(m.state)), hush = quiet(S)
  return <section className="card nm-line" data-testid="food-measures" {...tappable(openMetrics)}>
    <span className="grow"><b>{hush ? t('How you are doing') : t('Your measures')}</b>
      <span className="small muted">{hush ? t('Your last weeks, in words') : judged.length ? t('{0} of {1} within the reference', judged.filter(m => m.state === 'in').length, judged.length) : t('Not enough data')}</span></span>
    <Icon name="chevronRight" className="lrow-c" />
  </section>
}
