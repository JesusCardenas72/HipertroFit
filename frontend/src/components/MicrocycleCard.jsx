import { useNavigate } from 'react-router-dom'
import { t } from '../lib/i18n.js'
import { todayISO, mondayOf, DAYS, fmtDate } from '../lib/format.js'
import { effectiveRoutine, nextSessionRoutine } from '../lib/history.js'
import { sequenceDays } from '../lib/sequence-days.js'
import { isPartial } from '../lib/workout-parts.js'
import { cyclePosition, isExtra, cycleEndOf } from '../lib/microcycle.js'
import { splitOf, splitLabel } from '../lib/plan-builder.js'
import { rirGoalOf } from '../lib/mesocycle.js'
import { goalLabel } from '../lib/effort.js'
import { mesoState, acceptDeload, postponeDeload, isDeloadWorkout, carriedBase, DELOAD_AFTER, DELOAD_MAX } from '../lib/mesocycle.js'
import { startNextCycle, closeMicrocycleSheet } from './MicrocycleActions.jsx'
import { DeloadBadge, DeloadStatus } from './Deload.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { dayOverrideSheet, startFlow, loadStarterPlan, resumePausedWorkout, Calendar, logExtraSheet } from '../sheets.jsx'
import { pausedList, pausedFor, pausedOn } from '../lib/paused-workout.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { glyphOf } from '../lib/glyphs.js'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'


// The microcycle as the home screen's unit of time, in place of the calendar week.
//
// The strip is the current week, Monday to Sunday: weekday, date and what each day holds. Days
// trained show the routine trained, in green with a check; days gone by without a session show
// faded. The days ahead are the Plan tab's sequence carried on from the last session — a session
// that was due and not trained moves on, with the rest of the sequence behind it
// (lib/sequence-days.js). Where the block stands in sessions is the "Session n of m" line under it, since
// sessions are what complete a microcycle; complete, it runs on through its rest days and, once
// they are over, asks to open the next one (lib/microcycle.js). Tapping a day opens its
// reschedule sheet — or, on a day with a session left paused (the pause glyph), resumes it.
export default function MicrocycleCard() {
  const S = useStore(s => s.S)
  const nav = useNavigate()
  const today = todayISO()
  const pos = cyclePosition(S)
  // History up to today, the sequence carried on from there (lib/sequence-days.js).
  const days = sequenceDays(S, 7, mondayOf(today), today)
  const meso = mesoState(S)
  const freeRow = <div className="today-row free" data-testid="home-free" {...tappable(() => startFlow(null))}>
    <div className="row" style={{ gap: 9, minWidth: 0 }}>
      <span className="lrow-i"><Icon name="freeWorkout" /></span>
      <div style={{ minWidth: 0 }}>
        <div className="ttl">{t('Freestyle workout')}</div>
        <div className="muted small">{t('Pick exercises as you go')}</div>
      </div>
    </div>
    <span className="tag">{t('Start')}</span>
  </div>
  const extraRow = <div className="today-row extra" data-testid="home-extra" {...tappable(logExtraSheet)}>
    <div className="row" style={{ gap: 9, minWidth: 0 }}>
      <span className="lrow-i"><Icon name="extraWork" /></span>
      <div style={{ minWidth: 0 }}>
        <div className="ttl">{t('Log extra work')}</div>
        <div className="muted small">{t('Sets done outside a session')}</div>
      </div>
    </div>
    <Icon name="plus" className="chev" />
  </div>
  // Complete, the block runs on through its rest days; past its last day it is over and waits
  // for the user to open the next one (lib/microcycle.js).
  const end = cycleEndOf(S)
  const over = !!end && end < today
  const routineOf = id => S.routines.find(r => r.id === id) || null
  // What today offers: the day's own plan as the strip lays it out (an override, or a session
  // the sequence — moved on past any missed day — puts here), else the next step of the
  // sequence: training a "rest" day just brings the next session forward.
  const todayDay = days.find(d => d.iso === today)
  const planned = todayDay ? (todayDay.state === 'planned' ? routineOf(todayDay.routineId) : null) : effectiveRoutine(S, today)
  const next = planned || nextSessionRoutine(S)
  // Loose extra work logged today is not today's session — the row keeps offering it.
  const doneToday = S.workouts.filter(w => w.d === today && !isExtra(w) && !isPartial(w)).at(-1) || null
  // The routine due, left paused: today resumes it. Any other paused session waits in a row of its
  // own, so it never stands in the way of starting the next one (lib/paused-workout.js).
  const pausedNow = S.active ? null : next && pausedFor(S, next.id)
  const pausedRest = S.active ? [] : pausedList(S).filter(p => p !== pausedNow && p.id !== pausedNow?.id)
  // The colour of the "Today" row, as its tag says it: running or paused, done, deload, to start.
  // Green to start, not the accent: with a blue accent it would melt into the blue tiles below.
  const mainTint = S.active || pausedNow ? 'var(--orange)' : doneToday ? 'var(--green)'
    : next ? (meso.deload ? 'var(--deload)' : 'var(--green)') : null
  const onToday = () => {
    if (S.active) { useUI.getState().resumeWorkout(); nav('/workout') }
    else if (pausedNow) resumePausedWorkout(pausedNow.id)
    else if (next) startFlow(next.id)
    else dayOverrideSheet(today)
  }

  if (!S.routines.length && !S.active) return <div className="card">
    <div className="row" style={{ gap: 10, marginBottom: 6 }}>
      <span className="lrow-i"><Icon name="sparkles" /></span>
      <div className="big" style={{ fontSize: 22 }}>{t('Welcome!')}</div>
    </div>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('Set up your weekly routine to get going — or load a ready-made Push / Pull / Legs plan.')}</div>
    <Button variant="primary" icon="sparkles" onClick={loadStarterPlan}>{t('Load starter plan (PPL)')}</Button>
    <div style={{ height: 8 }} /><Button onClick={() => nav('/plan')}>{t('Build my own plan')}</Button>
  </div>

  return <div className={'card halo' + (meso.deload ? ' deload' : '')}>
    <DeloadStatus />
    {/* The deload / close / programming buttons live in the row under this card (MicrocycleActions). */}
    <div className="row between" style={{ marginBottom: 8, flexWrap: 'nowrap', alignItems: 'center' }}>
      <div className="row" style={{ gap: 7, minWidth: 0, flex: '1 1 auto', flexWrap: 'nowrap' }}>
        <div className="small muted" style={{ fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(meso.deload ? { color: 'var(--deload)' } : {}) }}>
          {t('Microcycle')} #{meso.number} · {splitLabel(S, splitOf(S), t)}
        </div>
        {rirGoalOf(S) != null && <span className="chip nocap" style={{ flex: 'none', padding: '1px 8px', fontSize: 11 }}
          title={t('Target effort this microcycle')} data-testid="rir-goal">{t('Target')} {goalLabel(S, rirGoalOf(S))}</span>}
      </div>
    </div>

    <div className="prog-prev week7">
      {days.map(d => {
        const r = routineOf(d.routineId)
        // A session left paused on this day: two bars in place of its glyph, until it is finished.
        const paused = (d.state !== 'done' || isPartial(d.done)) && pausedOn(S, d.iso)
        const done = d.state === 'done' && !paused
        // A day reads as a deload when it was trained as one, or — not trained yet — when this
        // microcycle is the deload.
        const dl = done ? isDeloadWorkout(d.done) : meso.deload && d.state === 'planned'
        const label = done ? (d.done.name || r?.name || t('Workout done'))
          : paused ? t('{0} — paused', paused.name)
            : d.state === 'missed' ? t('Not trained — {0} moved on', r ? r.name : '—')
              : d.state === 'planned' && r ? r.name : t('Rest day')
        // A day gone by without a session is history, not a plan: shown faded.
        const past = !paused && (d.state === 'missed' || d.state === 'past')
        // A day trained without a routine (freestyle) shows the freestyle picture; a routine since
        // deleted, the plain dumbbell.
        // Today, while a freestyle session is under way, it shows that picture already.
        const freeNow = d.iso === today && !done && S.active && !S.active.routineId
        const glyph = freeNow ? 'freeWorkout' : done ? (r ? glyphOf(r.emoji) : !d.done.routineId ? 'freeWorkout' : 'dumbbell') : paused ? 'pause' : (d.state === 'planned' || d.state === 'missed') && r ? glyphOf(r.emoji) : 'moon'
        return <button key={d.iso} className={'prog-day' + (d.iso === today ? ' today' : '') + (past ? ' past' : '') + (done ? ' done' : '') + (paused ? ' paused' : '') + (dl ? ' deload' : '')}
          title={dl ? label + ' · ' + t('Deload') : label} aria-label={paused ? label : undefined}
          onClick={() => paused ? resumePausedWorkout(paused.id) : dayOverrideSheet(d.iso)}>
          <span className="wd">{t(DAYS[d.wd])}</span>
          <span className="dn">{d.dn}</span>
          <span className="lrow-i sm" style={paused ? { background: 'var(--surface-3)', color: 'var(--orange)' } : glyph === 'moon' ? { background: 'var(--surface-3)' } : null}>
            <Icon name={glyph} />
            {done && <span className="prog-check" aria-hidden="true"><Icon name="check" /></span>}
          </span>
        </button>
      })}
    </div>
    {meso.deload && <div className="small row" style={{ justifyContent: 'center', gap: 4, color: 'var(--deload)', fontWeight: 600, marginTop: 4 }}>
      <Icon name="arrowDown" />{t('Deload session')}
    </div>}
    <div className="muted small" style={{ textAlign: 'center', marginTop: 2 }}>
      {pos.complete
        ? <>{t('Complete — {0} of {1} sessions', pos.sessions, pos.len)}{!over && <> · {t('until {0}', fmtDate(end, true))}</>}</>
        : t('Session {0} of {1}', pos.step + 1, pos.len)}
      {meso.deload ? <b style={{ color: 'var(--deload)' }}> · {t('Deload')}</b> : ''}
    </div>

    {/* Once today's session is logged the row stops asking for it — the strip already knows.
        The main row of the three: tinted like the two tiles under it, in the colour of its state
        and a step stronger (.today-row.main); a rest day keeps the plain surface. */}
    <div className={'today-row' + (mainTint ? ' main' : '')} style={mainTint ? { '--main': mainTint } : undefined} {...tappable(onToday)}>
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: S.active || pausedNow ? 'var(--orange)' : doneToday ? 'var(--surface-3)' : next ? 'var(--acc)' : 'var(--surface-3)' }}>
          <Icon name={S.active ? 'timer' : pausedNow ? 'pause' : doneToday ? 'checkCircle' : next ? glyphOf(next.emoji) : 'moon'}
            style={doneToday && !S.active && !pausedNow ? { color: 'var(--green)' } : undefined} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="lbl2">{t('Today')}</div>
          <div className="ttl">{S.active ? t('{0} — in progress', S.active.name)
            : pausedNow ? t('{0} — paused', pausedNow.name)
            : doneToday ? (doneToday.name ? t('{0} — done', doneToday.name) : t('Workout done'))
            : next ? next.name : t('Rest day')}{!planned && next && !doneToday && !S.active && !pausedNow ? ' · ' + t('next in sequence') : ''}</div>
        </div>
      </div>
      {S.active || pausedNow ? <span className="tag" style={{ color: 'var(--orange)', background: 'color-mix(in srgb,var(--orange) 16%,transparent)' }}>{t('Resume')}</span>
        : doneToday ? <span className="tag" style={{ color: 'var(--green)', background: 'color-mix(in srgb,var(--green) 16%,transparent)' }}>{t('Done')}</span>
        : next && meso.deload ? <DeloadBadge>{t('Start deload')}</DeloadBadge>
        : next ? <span className="tag acc">{t('Start')}</span>
        : <Icon name="plus" className="chev" />}
    </div>
    {pausedRest.map(p => <div key={p.id} className="today-row" data-testid="paused-row" {...tappable(() => resumePausedWorkout(p.id))}>
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: 'var(--orange)' }}><Icon name="pause" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="lbl2">{fmtDate(p.d, true)}</div>
          <div className="ttl">{t('{0} — paused', p.name)}</div>
        </div>
      </div>
      <span className="tag" style={{ color: 'var(--orange)', background: 'color-mix(in srgb,var(--orange) 16%,transparent)' }}>{t('Resume')}</span>
    </div>)}
    {/* Under today's session, side by side: a session without routine (for a day off the plan)
        and the sets done outside a session, which show up in the Volume card below. With no
        session to start the freestyle tile goes and the other one takes the full row. */}
    {!S.active && next ? <div className="today-pair">{freeRow}{extraRow}</div> : extraRow}

    {/* Under today's rows: the month with its trained and planned days. */}
    <div style={{ marginTop: 14 }}>
      <Calendar />
    </div>

    {over && <CycleOverBanner S={S} number={meso.number} />}
    {meso.suggest && <DeloadBanner meso={meso} />}
  </div>
}

// All the days of the microcycle have gone by: the next one opens when the user says so.
function CycleOverBanner({ S, number }) {
  const next = carriedBase(S) + 1
  return <div style={{ marginTop: 12, borderTop: 'var(--hair) solid var(--sep)', paddingTop: 12 }}>
    <div className="row" style={{ gap: 8, marginBottom: 4 }}>
      <Icon name="flag" style={{ color: 'var(--orange)' }} />
      <b>{t('Microcycle #{0} is over', number)}</b>
    </div>
    <div className="muted small" style={{ marginBottom: 10 }}>
      {t('All its days, rest days included, have passed. Start microcycle #{0}?', next)}
    </div>
    <div className="row" style={{ gap: 8 }}>
      <Button variant="primary" icon="flag" onClick={startNextCycle}>{t('Start microcycle #{0}', next)}</Button>
      <Button icon="target" onClick={closeMicrocycleSheet}>{t('Change strategy')}</Button>
    </div>
  </div>
}

// Three loading microcycles in, the deload is offered; five in, it stops being a suggestion.
// Postponing pushes it exactly one microcycle, where it is raised again.
function DeloadBanner({ meso }) {
  const accept = () => useStore.getState().update(s => { s.meso = acceptDeload(s) })
  const postpone = () => useStore.getState().update(s => { s.meso = postponeDeload(s) })
  const color = meso.mandatory ? 'var(--red)' : 'var(--yellow)'
  return <div style={{ marginTop: 12, borderTop: 'var(--hair) solid var(--sep)', paddingTop: 12 }}>
    <div className="row" style={{ gap: 8, marginBottom: 4 }}>
      <Icon name="flame" style={{ color }} />
      <b>{meso.mandatory ? t('Time to deload') : t('Deload suggested')}</b>
    </div>
    <div className="muted small" style={{ marginBottom: 10 }}>
      {meso.mandatory
        ? t('{0} loading microcycles in a row — {1} is the most before a deload.', meso.streak, DELOAD_MAX)
        : t('{0} loading microcycles done. Make the next one a deload?', meso.streak)}
    </div>
    <div className="row" style={{ gap: 8 }}>
      <Button variant="primary" icon="check" onClick={accept}>{t('Deload next')}</Button>
      {!meso.mandatory && <Button onClick={postpone}>{t('Not yet')}</Button>}
    </div>
    {meso.streak >= DELOAD_AFTER && !meso.mandatory && <div className="dim small" style={{ marginTop: 8 }}>
      {t('Asked again next microcycle.')}
    </div>}
  </div>
}
