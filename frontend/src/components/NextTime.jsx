import Icon from './Icon.jsx'
import { useStore } from '../store/useStore.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.js'
import { EXIDX } from '../lib/exercises.js'
import { goalLabel } from '../lib/effort.js'
import { rirGoalOf, DELOAD_RIR } from '../lib/mesocycle.js'
import { nextTimeFor } from '../lib/overload-check.js'

// The overload each exercise of a session just filed earns for the next time it comes up — what
// lib/overload-check.js makes of its weights, reps, RIR and the muscle's star ratings — shown in
// the session summary, and the same explanation on the workout's "Overload target" card.

// One argument in the language's number format; `{ signed: n }` carries its sign ("+5,3", "−4,5").
const arg = a => (typeof a === 'number' ? fmtNum(a)
  : a && typeof a.signed === 'number' ? (a.signed > 0 ? '+' : a.signed < 0 ? '−' : '') + fmtNum(Math.abs(a.signed))
    : a)

/** A translatable `[template, ...args]` as text, numbers in the language's format. */
export const whyText = arr => (Array.isArray(arr) && arr.length ? t(arr[0], ...arr.slice(1).map(arg)) : '')

/** The notes behind an adjusted plan ("RIR 4 (target 2) · Workload 2★"), or ''. */
export const feelNotes = plan => ((plan && plan.feel && plan.feel.notes) || []).map(whyText).join(' · ')

// How each verdict is marked: the adjusted ones say so, the rest show the engine's step.
const VERDICT = {
  accelerate: { icon: 'rocket', color: 'var(--green)', tag: 'Faster: reps to spare' },
  brake: { icon: 'pause', color: 'var(--orange)', tag: 'Held back by your feedback' },
  backoff: { icon: 'arrowDown', color: 'var(--orange)', tag: 'Backed off' },
}
const KIND = {
  up: { icon: 'arrowUp', color: 'var(--acc)' },
  decide: { icon: 'sparkles', color: 'var(--acc)' },
  deload: { icon: 'arrowDown', color: 'var(--orange)' },
  hold: { icon: 'dot', color: 'var(--label-3)' },
}

// "82,5 kg × 8 · RIR 1" — what the next session puts in the rows.
function targetText(S, { plan, cfg, weight }) {
  const unit = S.unit || 'kg'
  let s
  if (plan.kind === 'decide' && plan.choice) {
    s = t('{0} {1} or one more set', fmtNum(plan.choice.weight), unit)
  } else {
    const w = plan.weight != null ? plan.weight : weight
    const reps = plan.reps != null ? plan.reps : cfg.reps
    s = w > 0 ? fmtNum(w) + ' ' + unit : t('Bodyweight')
    if (reps > 0) s += ' × ' + reps
  }
  return plan.rirGoal != null ? s + ' · ' + goalLabel(S, plan.rirGoal) : s
}

export default function NextTime({ w }) {
  const S = useStore(s => s.S)
  // The next session's target RIR as things stand: a deload's is not a loading step to size for.
  const goal = rirGoalOf(S)
  const rows = nextTimeFor(S, w, goal === DELOAD_RIR ? null : goal)
  if (!rows.length) return null
  return <div style={{ textAlign: 'left', marginBottom: 12 }} data-testid="next-time">
    <h4 className="sec">{t('Next time')}</h4>
    <div className="list" style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map(row => {
        const { plan } = row
        const v = plan.feel && VERDICT[plan.feel.verdict]
        const look = v || KIND[plan.kind] || KIND.hold
        const notes = feelNotes(plan)
        return <div key={row.id} className="item" style={{ alignItems: 'flex-start' }}>
          <Icon name={look.icon} style={{ color: look.color, flex: 'none', marginTop: 2 }} />
          <div className="grow">
            <div className="tt"><span className="capitalize">{EXIDX[row.id] ? exerciseNameFor(EXIDX[row.id]) : row.id}</span> · <b>{targetText(S, row)}</b></div>
            {v && <div className="ss" style={{ color: look.color, fontWeight: 600 }}>{t(v.tag)}</div>}
            {plan.why && <div className="ss">{whyText(plan.why)}</div>}
            {notes && <div className="ss dim">{notes}</div>}
          </div>
        </div>
      })}
    </div>
    <div className="small dim" style={{ marginTop: 6 }}>{t('An estimate: it is worked out again when the session starts, with everything logged by then.')}</div>
  </div>
}
