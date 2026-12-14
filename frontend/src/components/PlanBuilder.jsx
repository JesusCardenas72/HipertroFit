import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { exOr } from '../lib/exercises.js'
import { strategyOf } from '../lib/microcycle.js'
import { emptyProgram } from '../lib/program.js'
import { planBalance, setCredit, VOLUME_GROUPS, volumeColor } from '../lib/volume.js'
import {
  builderSlots, assignSlot, removeSlot, moveSlot, createSession, seedSplit, slotCandidates,
  SESSION_KINDS, KIND_KEYS,
} from '../lib/plan-builder.js'
import { glyphOf } from '../lib/glyphs.js'
import { usePersistedToggle } from '../lib/use-persisted-toggle.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { exercisePicker, exConfigSheet, addExerciseToRoutine } from '../sheets.jsx'
import Icon from './Icon.jsx'
import ZoneBar from './ZoneBar.jsx'
import { Button, Segmented } from './ui.jsx'
import './PlanBuilder.css'

/* Plan ▸ the microcycle builder. One screen to design the block: pick a split, give each day of the
   microcycle its session (the same one again, an A/B variant, or any session at all), and fill the
   session picked with exercises and sets while the volume of the whole block is read live against
   the bands of Settings ▸ Training volume.

   Top to bottom: the split; the strip of slots D1…Dn (lib/plan-builder.js), a repeated slot drawn
   dashed; the block's volume per group (lib/volume.js planBalance) with what the other sessions plan
   striped and what this one adds in blue, so every set stepped here moves its groups' bars at once;
   then the session itself, sets stepped right on each row. A group short of its minimum opens the
   exercise picker on its body part. Nothing new is stored: slots are the sequence, sessions are
   routines — the full routine editor stays one tap away for warm-ups, supersets and progression. */

const SPLITS = [
  { value: 'full-body', label: 'Full body' },
  { value: 'upper-lower', label: 'Upper / Lower' },
  { value: 'ppl', label: 'PPL' },
  { value: 'custom', label: 'Custom' },
]
const SPLIT_NAME = { 'full-body': 'Full body', 'upper-lower': 'Upper / Lower', ppl: 'Push / Pull / Legs' }
// The picker's body part for a group short of sets (the catalogue's `bp` values).
const GROUP_BP = {
  chest: 'chest', back: 'back', 'upper-back': 'back', lats: 'back', erectors: 'back', delts: 'shoulders',
  biceps: 'upper arms', triceps: 'upper arms', abs: 'waist',
  legs: 'upper legs', quads: 'upper legs', hamstrings: 'upper legs', glutes: 'upper legs', calves: 'lower legs',
}
const PARENT_NAME = { back: 'Back muscles', legs: 'Legs' }
const ui = () => useUI.getState()
const workSets = r => ((r && r.ex) || []).reduce((n, e) => n + Math.max(1, Math.round(e.sets) || 1), 0)
const kindName = k => t(SESSION_KINDS[k] ? SESSION_KINDS[k].name : 'Session')

export default function PlanBuilder() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const strategy = strategyOf(S)
  const slots = builderSlots(S)
  const byId = id => S.routines.find(r => r.id === id)
  const [sel, setSel] = useState(0)
  const k = Math.min(sel, Math.max(0, slots.length - 1))
  const slot = slots[k]
  const routine = slot && byId(slot.routineId)

  const setStrategy = v => update(s => {
    if (!s.program) s.program = emptyProgram(todayISO())
    s.program.strategy = v
  })
  const seed = () => update(s => { seedSplit(s, strategy, t) })
  const openSlot = i => slotSheet(i, setSel)
  const empty = !slots.some(x => x.routineId)
  const balance = useBalance(S, routine)

  return <div className="pb">
    <h4 className="sec">{t('Split')}</h4>
    <Segmented className="pb-split" value={strategy} onChange={setStrategy}
      options={SPLITS.map(x => ({ value: x.value, label: t(x.label) }))} />

    <div className="pb-strip-hd">
      <h4 className="sec">{t('Microcycle')} · {t(slots.length === 1 ? '{0} session' : '{0} sessions', slots.length)}</h4>
    </div>
    <div className="pb-strip" role="list">
      {slots.map(x => {
        const r = byId(x.routineId)
        const label = r ? r.name : x.routineId ? t('Deleted routine') : x.kind ? kindName(x.kind) : t('Empty')
        return <button key={x.k} role="listitem" type="button"
          className={'pb-day' + (x.k === k ? ' sel' : '') + (x.repeat ? ' repeat' : '') + (!x.routineId ? ' empty' : '')}
          aria-pressed={x.k === k} aria-label={t('Day {0}', x.k + 1) + ': ' + label}
          onClick={() => (x.k === k || !x.routineId ? openSlot(x.k) : setSel(x.k))}>
          <span className="n">D{x.k + 1}{x.repeat && <Icon name="reset" className="rp" />}</span>
          <span className="lrow-i sm"><Icon name={r ? glyphOf(r.emoji) : x.kind ? glyphOf(SESSION_KINDS[x.kind].glyph) : 'plus'} /></span>
          <span className="r">{label}</span>
          <span className="s">{r ? t('{0} sets', workSets(r)) : x.routineId ? '' : t('Choose')}</span>
        </button>
      })}
      {strategy === 'custom' && <button type="button" className="pb-day add" aria-label={t('Add session')}
        onClick={() => openSlot(slots.length)}>
        <span className="lrow-i sm"><Icon name="plus" /></span><span className="r">{t('Add')}</span>
      </button>}
    </div>
    <div className="muted small pb-hint">
      {empty
        ? (strategy === 'custom' ? t('Add the sessions of your microcycle with +. You can mix any kind of session.') : t('Create the sessions of the split, or choose one for each day.'))
        : t('Tap a day to design its session; tap it again to change it or make it an A/B variant. A dashed day repeats an earlier session.')}
    </div>
    {empty && strategy !== 'custom' && <div className="row pb-seed">
      <Button variant="primary" icon="plus" onClick={seed}>{t('Create {0} sessions', t(SPLIT_NAME[strategy]))}</Button>
      <Button icon="sparkles" onClick={() => nav('/plan/generar')}>{t('With exercises')}</Button>
    </div>}

    {!empty && <PlanBalance routine={routine} balance={balance} />}
    {routine && <SessionPanel routine={routine} slot={slot} S={S} balance={balance} />}
  </div>
}

/* ---------------------------------------------------------- block volume -- */

// The block's balance with this session picked, and the step each group last moved by (`flash.d`,
// shown for a moment after a change) — read once, drawn by the full card and the session's strip.
function useBalance(S, routine) {
  const bal = planBalance(S, routine ? routine.id : null)
  // A change shows on the groups it moved: their step (+1, −0,4…) flashes beside the name.
  const prev = useRef({ id: null, totals: null })
  const [flash, setFlash] = useState({ n: 0, d: {} })
  const sig = bal.rows.map(r => r.total).join()
  useEffect(() => {
    const p = prev.current
    const id = routine ? routine.id : null
    if (p.id === id && p.totals) {
      const d = {}
      bal.rows.forEach(r => { const x = Math.round((r.total - p.totals[r.key]) * 10) / 10; if (x) d[r.key] = x })
      if (Object.keys(d).length) setFlash(f => ({ n: f.n + 1, d }))
    }
    prev.current = { id, totals: Object.fromEntries(bal.rows.map(r => [r.key, r.total])) }
  }, [sig, routine && routine.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!flash.n) return undefined
    const timer = setTimeout(() => setFlash(f => ({ ...f, d: {} })), 1400)
    return () => clearTimeout(timer)
  }, [flash.n])
  return { bal, flash }
}

// Open the exercise picker on the body part of a group short of sets, adding to this session.
function findFor(routine, row) {
  if (!routine) return
  exercisePicker(ex => addExerciseToRoutine(ex, routine, cfg => useStore.getState().update(s => {
    const r = s.routines.find(x => x.id === routine.id)
    if (r) r.ex.push({ id: ex.id, ...cfg })
  })), { routineId: routine.id, bp: GROUP_BP[row.key] })
}

const sayOf = row => (row.remaining ? t('{0} short', row.remaining) : row.excess ? t('+{0} over', row.excess) : t('In range'))

function PlanBalance({ routine, balance: { bal, flash } }) {
  const [open, toggle] = usePersistedToggle('plan_balance_open', true)
  return <div className="card pb-vol">
    <button type="button" className="pb-vol-hd" aria-expanded={open} onClick={toggle}>
      <span className="grow">
        <span className="tt">{t('Microcycle volume')}</span>
        <span className="small muted">{t('{0} of {1} groups in range', bal.inRange, bal.rows.length)}</span>
      </span>
      <Icon name={open ? 'chevronUp' : 'chevronDown'} className="chev" />
    </button>
    {open && <>
      <div className="pb-legend small">
        <span><i className="plan" />{t('other sessions')}</span>
        {routine && <span><i className="add" />{t('this session')}</span>}
        <span><i className="zone ok" />{t('optimal range')}</span>
      </div>
      <div className="pb-rows">
        {bal.rows.map((row, i) => {
          const first = row.parent && (bal.rows[i - 1] || {}).parent !== row.parent
          const d = flash.d[row.key]
          const color = volumeColor(row.status)
          const say = sayOf(row)
          const short = row.remaining > 0 && routine
          return <Fragment key={row.key}>
            {first && <span className="vol-group-h">{t(PARENT_NAME[row.parent])}</span>}
            <div className={'pb-row' + (row.parent ? ' sub' : '') + (short ? ' tap' : '') + (d ? ' moved' : '')}
              key={row.key + (d ? ':' + flash.n : '')} data-group={row.key}
              {...(short ? tappable(() => findFor(routine, row)) : {})}
              title={short ? t('Find exercises for {0}', t(row.name)) : undefined}>
              <span className="nm">
                <span className="lbl">{t(row.short || row.name)}</span>
                {d ? <span className="dl">{(d > 0 ? '+' : '') + fmtNum(d)}</span> : null}
              </span>
              <ZoneBar done={0} planned={row.others} after={row.total} band={row.band} color={color} over={row.status === 'high'} />
              <span className="fig">
                <b style={{ color }}>{fmtNum(row.total)}</b><span className="rng">/{row.band.min}–{row.band.max}</span>
                <span className="say" style={{ color }}>{say}{short && <Icon name="magnifier" className="find" />}</span>
              </span>
            </div>
          </Fragment>
        })}
      </div>
      {routine && bal.rows.some(r => r.remaining) && <div className="small muted" style={{ marginTop: 6 }}>
        {t('Tap a group that is short to find exercises for it.')}
      </div>}
    </>}
  </div>
}

/* ------------------------------------------------------------- session -- */

function SessionPanel({ routine: r, slot, S, balance }) {
  const nav = useNavigate()
  const update = useStore(s => s.update)
  const times = builderSlots(S).filter(x => x.routineId === r.id).length
  const edit = fn => update(s => { const x = s.routines.find(y => y.id === r.id); if (x) fn(x.ex, x) })
  const step = (i, d) => edit(ex => {
    const n = Math.max(1, Math.round(ex[i].sets) || 1) + d
    if (n < 1) ex.splice(i, 1)
    else ex[i].sets = n
  })
  const configure = i => {
    const e = r.ex[i]
    exConfigSheet(exOr(e.id), e, cfg => edit(x => { x[i] = { id: x[i].id, sg: x[i].sg, ...cfg } }), () => edit(x => { x.splice(i, 1) }), r)
  }
  const add = () => exercisePicker(ex => addExerciseToRoutine(ex, r, cfg => edit(x => { x.push({ id: ex.id, ...cfg }) })), { routineId: r.id })

  return <div className="card pb-session">
    {/* Kept in view while the exercises below are stepped: every group, its total and what it lacks
        or has too much of, flashing as a set moves it. */}
    <div className="pb-mini" role="list" aria-label={t('Microcycle volume')}>
      {balance.bal.rows.map(row => {
        const d = balance.flash.d[row.key]
        const short = row.remaining > 0
        return <button type="button" role="listitem" key={row.key + (d ? ':' + balance.flash.n : '')}
          className={'pb-pill ' + row.status + (d ? ' moved' : '')} title={sayOf(row)}
          onClick={() => short && findFor(r, row)}>
          <span className="nm">{t(row.short || row.name)}</span>
          <b>{fmtNum(row.total)}</b>
          <span className="gap">{row.remaining ? '−' + row.remaining : row.excess ? '+' + row.excess : <Icon name="check" />}</span>
          {d ? <span className="dl">{(d > 0 ? '+' : '') + fmtNum(d)}</span> : null}
        </button>
      })}
    </div>
    <div className="row pb-session-hd">
      <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
      <div className="grow">
        <div className="tt">{r.name}</div>
        <div className="small muted">{t('Day {0}', slot.k + 1)}{slot.repeat ? ' · ' + t('repeats day {0}', slot.of + 1) : ''}</div>
      </div>
      <Button size="sm" variant="tinted" icon="pencil" onClick={() => nav('/plan/r/' + r.id)}>{t('Full editor')}</Button>
    </div>
    {times > 1 && <div className="pb-times small">
      <Icon name="reset" />{t('This session fills {0} days of the microcycle: each set counts {0} times.', times)}
    </div>}
    <div className="pb-ex">
      {r.ex.length ? r.ex.map((e, i) => {
        const ex = exOr(e.id)
        const credit = setCredit(e)
        const groups = VOLUME_GROUPS.filter(g => credit[g.key] > 0).sort((a, b) => credit[b.key] - credit[a.key])
        const n = Math.max(1, Math.round(e.sets) || 1)
        return <div key={i + ':' + e.id} className="pb-exr">
          <div className="grow" {...tappable(() => configure(i))}>
            <div className="tt">{ex ? exerciseNameFor(ex) : e.id}</div>
            <div className="pb-chips">{groups.map(g => <span key={g.key} className={'pb-chip' + (credit[g.key] < 1 ? ' minor' : '')}>
              {t(g.short || g.name)}{credit[g.key] < 1 ? ' ·' + fmtNum(credit[g.key]) : ''}</span>)}</div>
          </div>
          <div className="pb-step">
            <button className="iconbtn" onClick={() => step(i, -1)} aria-label={n > 1 ? t('One set less') : t('Remove')}>
              <Icon name={n > 1 ? 'minus' : 'trash'} /></button>
            <span className="v" aria-live="polite">{n}</span>
            <button className="iconbtn" onClick={() => step(i, 1)} aria-label={t('One set more')}><Icon name="plus" /></button>
          </div>
        </div>
      }) : <div className="small muted pb-ex-empty">{t('No exercises yet. Add one, or tap a group that is short of sets.')}</div>}
    </div>
    <Button icon="plus" onClick={add}>{t('Add exercise')}</Button>
  </div>
}

/* ------------------------------------------------------------ slot sheet -- */

// What a day of the microcycle trains: a new session (of the kind the split plans there first, any
// other kind to mix), an existing one — the same again or another variant — and, for a day of its
// own, moving or taking it out. `k` past the last slot adds one (custom split).
export const slotSheet = (k, onPick) => ui().openSheet(close => <SlotSheet k={k} close={close} onPick={onPick} />)

function SlotSheet({ k, close, onPick }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const slots = builderSlots(S)
  const slot = slots[k] || { k, routineId: null, repeat: false, kind: null }
  const isNew = k >= slots.length
  const own = !isNew && !slot.repeat && !!slot.routineId
  const kinds = slot.kind ? [slot.kind, ...KIND_KEYS.filter(x => x !== slot.kind)] : KIND_KEYS
  const done = () => { onPick && onPick(k); close() }
  // A weekday sequence with no free day left after the last one trained has nowhere to put it.
  const full = () => ui().toast(t('No free day left in the week after the last session. Free one in the day sequence.'))
  const put = id => {
    let ok = true
    if (id !== slot.routineId) update(s => { ok = assignSlot(s, k, id) })
    if (!ok) full()
    done()
  }
  const make = kind => {
    let ok = true
    update(s => {
      const r = createSession(s, kind, t)
      if (!assignSlot(s, k, r.id)) { ok = false; s.routines = s.routines.filter(x => x.id !== r.id) }
    })
    if (!ok) full()
    done()
  }
  const move = d => { update(s => { moveSlot(s, k, d) }); onPick && onPick(k + d); close() }
  const remove = () => { update(s => { removeSlot(s, k) }); onPick && onPick(Math.max(0, k - 1)); close() }
  const cur = S.routines.find(r => r.id === slot.routineId)
  const ownCount = slots.filter(x => !x.repeat && x.routineId).length

  return <div className="pb-sheet">
    <h3>{isNew ? t('New day') : t('Day {0}', k + 1)}{slot.kind ? ' · ' + kindName(slot.kind) : ''}</h3>
    {slot.repeat && cur && <div className="muted small" style={{ marginBottom: 10 }}>
      {t('This day repeats {0} (day {1}). Give it another session to make a variant — for example {2} B.', cur.name, slot.of + 1, kindName(slot.kind || cur.kind || 'free'))}
    </div>}

    <h4 className="sec">{t('New session')}</h4>
    <div className="prog-add">
      {kinds.map(kind => <button key={kind} className={'chip' + (kind === slot.kind ? ' on' : '')} onClick={() => make(kind)}>
        <Icon name={glyphOf(SESSION_KINDS[kind].glyph)} />{kindName(kind)}</button>)}
    </div>

    {S.routines.length > 0 && <>
      <h4 className="sec" style={{ marginTop: 16 }}>{t('Use a session')}</h4>
      <div className="list">
        {slotCandidates(S.routines, slot.kind).map(r => <div key={r.id} className="item" {...tappable(() => put(r.id))}>
          <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
          <div className="grow"><div className="tt">{r.name}</div><div className="ss">{t('{0} sets', workSets(r))}</div></div>
          {r.id === slot.routineId && <Icon name="check" className="chev" />}
        </div>)}
      </div>
    </>}

    {own && <div className="row pb-sheet-actions">
      {k > 0 && <Button size="sm" icon="chevronLeft" onClick={() => move(-1)}>{t('Earlier')}</Button>}
      {k < ownCount - 1 && <Button size="sm" trailingIcon="chevronRight" onClick={() => move(1)}>{t('Later')}</Button>}
      <span className="grow" />
      <Button size="sm" variant="danger" icon="trash" onClick={remove}>{t('Remove day')}</Button>
    </div>}
  </div>
}

