import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { exOr } from '../lib/exercises.js'
import { planBalance, setCredit, VOLUME_GROUPS, volumeColor, volumeVerdict, volumeMethod } from '../lib/volume.js'
import { VERDICT } from './volume-verdict.js'
import {
  builderSlots, assignSlot, insertSlot, removeSlot, moveSlot, createSession, seedSplit, slotCandidates,
  splitOf, splitLabel, splitDays, chooseSplit, fillDaysBefore, splitsUsing, saveUserSplit, deleteUserSplit, daysOfBlock, dayName,
  SESSION_KINDS, KIND_KEYS, PRESET_SPLITS,
} from '../lib/plan-builder.js'
import { glyphOf, glyphOfMuscle } from '../lib/glyphs.js'
import { usePersistedToggle } from '../lib/use-persisted-toggle.js'
import { hold } from '../lib/use-hold.js'
import { holdExercise, holdRoutine } from '../sheets-hold.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { exercisePicker, exConfigSheet, addExerciseToRoutine, confirmSheet } from '../sheets.jsx'
import Icon from './Icon.jsx'
import ZoneBar from './ZoneBar.jsx'
import { Button, TextField } from './ui.jsx'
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

// The short names of the preset splits on their chips.
const SPLIT_SHORT = { 'full-body': 'Full body', 'upper-lower': 'Upper / Lower', ppl: 'PPL', custom: 'Custom' }
// The picker's body part for a group short of sets (the catalogue's `bp` values).
const GROUP_BP = {
  chest: 'chest', back: 'back', 'upper-back': 'back', lats: 'back', erectors: 'back', delts: 'shoulders',
  biceps: 'upper arms', triceps: 'upper arms', abs: 'waist',
  legs: 'upper legs', quads: 'upper legs', hamstrings: 'upper legs', glutes: 'upper legs', calves: 'lower legs',
}
const PARENT_NAME = { back: 'Back muscles', legs: 'Legs' }
const ui = () => useUI.getState()
const groupGlyph = g => {
  for (const m of g.muscles || []) { const k = glyphOfMuscle(m); if (k) return k }
  return null
}
const workSets = r => ((r && r.ex) || []).reduce((n, e) => n + Math.max(1, Math.round(e.sets) || 1), 0)
const kindName = k => t(SESSION_KINDS[k] ? SESSION_KINDS[k].name : 'Session')
// What a day of a split is called: its kind, or the name the user gave it.
const slotName = x => (x.day ? dayName(x.day, t) : x.kind ? kindName(x.kind) : '')

export default function PlanBuilder() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const split = splitOf(S)
  const slots = builderSlots(S)
  const byId = id => S.routines.find(r => r.id === id)
  const [sel, setSel] = useState(0)
  const k = Math.min(sel, Math.max(0, slots.length - 1))
  const slot = slots[k]
  const routine = slot && byId(slot.routineId)
  const own = (S.splits || []).filter(x => x && x.id)

  const pick = v => {
    if (v === split) { if (!PRESET_SPLITS.includes(v) && v !== 'custom') splitSheet(v); return }
    update(s => { chooseSplit(s, v) })
    setSel(0)
  }
  const seed = () => update(s => { seedSplit(s, split, t) })
  const openSlot = i => slotSheet(i, setSel)
  const empty = !slots.some(x => x.routineId)
  const full = slots.length > 0 && slots.every(x => x.routineId)
  const canSeed = empty && splitDays(S, split).length > 0
  const balance = useBalance(S, routine)
  const chips = [...PRESET_SPLITS.map(v => ({ v, label: t(SPLIT_SHORT[v]) })),
    ...own.map(x => ({ v: x.id, label: x.name, mine: true })), { v: 'custom', label: t('Custom') }]

  return <div className="pb">
    <h4 className="sec">{t('Split')}</h4>
    <div className="pb-splits" role="radiogroup" aria-label={t('Split')}>
      {chips.map(c => <button key={c.v} type="button" role="radio" aria-checked={c.v === split}
        className={'pb-split-chip' + (c.v === split ? ' on' : '') + (c.mine ? ' mine' : '')} onClick={() => pick(c.v)}>
        {c.label}{c.mine && c.v === split && <Icon name="pencil" className="ed" />}
      </button>)}
      <button type="button" className="pb-split-chip add" onClick={() => splitSheet(null)} aria-label={t('New split')}>
        <Icon name="plus" />{t('New split')}
      </button>
    </div>

    <div className="pb-strip-hd">
      <h4 className="sec">{t('Microcycle')} · {t(slots.length === 1 ? '{0} session' : '{0} sessions', slots.length)}</h4>
    </div>
    <div className="pb-strip" role="list">
      {slots.map(x => {
        const r = byId(x.routineId)
        const label = r ? r.name : x.routineId ? t('Deleted routine') : slotName(x) || t('Empty')
        return <button key={x.k} role="listitem" type="button"
          className={'pb-day' + (x.k === k ? ' sel' : '') + (x.repeat ? ' repeat' : '') + (!x.routineId ? ' empty' : '')}
          aria-pressed={x.k === k} aria-label={t('Day {0}', x.k + 1) + ': ' + label}
          onClick={() => (x.k === k || !x.routineId ? openSlot(x.k) : setSel(x.k))} {...(r ? hold(() => holdRoutine(r.id)) : {})}>
          <span className="n">D{x.k + 1}{x.repeat && <Icon name="reset" className="rp" />}</span>
          <span className="lrow-i sm"><Icon name={r ? glyphOf(r.emoji) : x.kind ? glyphOf(SESSION_KINDS[x.kind].glyph) : 'plus'} /></span>
          <span className="r">{label}</span>
          <span className="s">{r ? t('{0} sets', workSets(r)) : x.routineId ? '' : t('Choose')}</span>
        </button>
      })}
      {(full || !slots.length) && <button type="button" className="pb-day add" aria-label={t('Add day')}
        onClick={() => openSlot(slots.length)}>
        <span className="lrow-i sm"><Icon name="plus" /></span><span className="r">{t('Add day')}</span>
      </button>}
    </div>
    <div className="muted small pb-hint">
      {empty
        ? (canSeed ? t('Create the sessions of the split, or choose one for each day — any saved session fits.') : t('Add the sessions of your microcycle with +. You can mix any kind of session.'))
        : t('Tap a day to design its session; tap it again to change it, make it an A/B variant or take it out. A dashed day repeats an earlier session. + adds a day to any split.')}
    </div>
    {canSeed && <div className="row pb-seed">
      <Button variant="primary" icon="plus" onClick={seed}>{t('Create {0} sessions', splitLabel(S, split, t))}</Button>
      {PRESET_SPLITS.includes(split) && <Button icon="sparkles" onClick={() => nav('/plan/generar')}>{t('With exercises')}</Button>}
    </div>}
    {!empty && split === 'custom' && <div className="pb-save-split">
      <Button size="sm" variant="tinted" icon="plus" onClick={() => splitSheet(null, daysOfBlock(S))}>{t('Save as my own split')}</Button>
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

// Drawn like the volume of Home (VolumeGroupBars): each group its name with the share of its minimum
// the plan covers and its muscle artwork, the line that says where it stands (the same phrases,
// volumeVerdict read as a plan) with the figures at its right, then the zoned bar across the full
// width — what the other sessions plan striped, what this one adds in blue.
function PlanBalance({ routine, balance: { bal, flash } }) {
  const [open, toggle] = usePersistedToggle('plan_balance_open', true)
  const [info, setInfo] = useState(false)
  return <div className="card pb-vol">
    <button type="button" className="pb-vol-hd" aria-expanded={open} onClick={toggle}>
      <span className="grow">
        <h2 style={{ margin: 0 }}>{t('Microcycle volume')}</h2>
        <span className="small muted">{t('{0} of {1} groups in range', bal.inRange, bal.rows.length)}</span>
      </span>
      <Icon name={open ? 'chevronUp' : 'chevronDown'} className="chev" />
    </button>
    {open && <>
      <div className="vol-hd">
        <h4 className="sec">{t('Planned effective sets')}</h4>
        <button className={'iconbtn vol-info' + (info ? ' on' : '')} onClick={() => setInfo(v => !v)}
          aria-expanded={info} aria-label={t('How to read this')} title={t('How to read this')}><Icon name="info" /></button>
      </div>
      {info && <div className="vol-help small">
        <div>{volumeMethod() === 'simple'
          ? t('Each muscle group has its own target range of effective sets per microcycle, set by its priority (Settings ▸ Training volume).')
          : t('Each muscle group has its own target range of effective sets per microcycle: minimum effective to maximum adaptive volume.')}</div>
        <div className="vol-legend">
          <span><i className="zone low" />{t('under the minimum')}</span>
          <span><i className="zone ok" />{t('in range')}</span>
          <span><i className="zone high" />{t('over the maximum')}</span>
          <span><i className="plan" />{t('other sessions')}</span>
          {routine && <span><i className="add" />{t('this session')}</span>}
        </div>
        <div>{t('Each block is one set of the microcycle; a session that fills several days counts its sets once per day.')}</div>
        <div>{t('The percentage beside each group is the share of its minimum the plan covers.')}</div>
        {routine && <div>{t('Tap a group that is short to find exercises for it.')}</div>}
      </div>}
      <div className="vol-bars">
        {bal.rows.map((row, i) => {
          const first = row.parent && (bal.rows[i - 1] || {}).parent !== row.parent
          const d = flash.d[row.key]
          const color = volumeColor(row.status)
          const verdict = volumeVerdict({ remaining: row.remaining, excess: row.excess, min: row.band.min },
            { done: row.total, left: 0, max: row.band.max, isPlan: true })
          const [sayFn, sayColor] = VERDICT[verdict.kind]
          const say = sayFn(verdict.n)
          const short = row.remaining > 0 && routine
          const pct = row.band.min > 0 ? Math.round(row.total / row.band.min * 100) : null
          const glyph = groupGlyph(row)
          return <Fragment key={row.key}>
            {first && <span className="vol-group-h">{t(PARENT_NAME[row.parent])}</span>}
            <div className={'vol-bar-row pb-vrow' + (row.parent ? ' sub' : '') + (short ? ' tap' : '') + (d ? ' moved' : '')}
              key={row.key + (d ? ':' + flash.n : '')} data-group={row.key}
              {...(short ? tappable(() => findFor(routine, row)) : {})}
              title={short ? t('Find exercises for {0}', t(row.name)) : undefined}>
              <div className="vol-name">
                <span className="nm" title={t(row.name)}>{t(row.short || row.name)}</span>
                {pct != null && <span className="vol-pct" title={t('Planned of the minimum')}>{pct}%</span>}
                {d ? <span className="pb-dl">{(d > 0 ? '+' : '') + fmtNum(d)}</span> : null}
                {glyph && <Icon name={glyph} className="vol-glyph" />}
              </div>
              <span className="v">
                <span className="say" style={{ color: sayColor }}>{say}{short && <Icon name="magnifier" className="pb-find" />}</span>
                <span className="fig">
                  <b style={{ color }}>{fmtNum(row.total)}</b>
                  {routine && row.mine > 0 && <span className="pb-mine">{' (+' + fmtNum(row.mine) + ')'}</span>}
                  <span className="sep">{' · '}</span>
                  <span className="rng">{row.band.min}–{row.band.max}</span>
                </span>
              </span>
              <ZoneBar done={0} planned={row.others} after={row.total} band={row.band} color={color} over={row.status === 'high'} />
            </div>
          </Fragment>
        })}
      </div>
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
          <div className="grow" {...tappable(() => configure(i))} {...hold(() => holdExercise(exOr(e.id), e))}>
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
// other kind to mix), any saved session — the same again, another variant, one made for another
// split — and moving or taking the day out. `k` past the last slot adds a day, in any split.
export const slotSheet = (k, onPick) => ui().openSheet(close => <SlotSheet k={k} close={close} onPick={onPick} />)

function SlotSheet({ k, close, onPick }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const slots = builderSlots(S)
  const slot = slots[k] || { k, routineId: null, repeat: false, kind: null, day: null }
  const isNew = k >= slots.length
  const own = !isNew && !slot.repeat && !!slot.routineId
  const named = slot.day && !SESSION_KINDS[slot.day] ? slot.day : null
  const kinds = slot.kind && !named ? [slot.kind, ...KIND_KEYS.filter(x => x !== slot.kind)] : KIND_KEYS
  const done = at => { onPick && onPick(at); close() }
  // A weekday sequence with no free day left after the last one trained has nowhere to put it.
  const full = () => ui().toast(t('No free day left in the week after the last session. Free one in the day sequence.'))
  const place = (s, id) => {
    if (isNew) return insertSlot(s, id)
    fillDaysBefore(s, k, t)
    return assignSlot(s, k, id)
  }
  const put = id => {
    let ok = true
    if (isNew || id !== slot.routineId) update(s => { ok = place(s, id) })
    if (!ok) full()
    done(isNew ? slots.length : k)
  }
  const make = (kind, base) => {
    let ok = true
    update(s => {
      const r = createSession(s, kind, t, base)
      if (!place(s, r.id)) {
        ok = false
        s.routines = s.routines.filter(x => x.id !== r.id)
        // A split's folder made just for it goes too, while nothing else is filed there.
        s.folders = (s.folders || []).filter(f => !f.split || f.id !== r.folder || s.routines.some(x => x.folder === f.id))
      }
    })
    if (!ok) full()
    done(isNew ? slots.length : k)
  }
  const move = d => { update(s => { moveSlot(s, k, d) }); onPick && onPick(k + d); close() }
  const remove = () => {
    let ok = true
    update(s => { ok = removeSlot(s, k) })
    if (!ok) full()
    onPick && onPick(Math.max(0, k - 1)); close()
  }
  const cur = S.routines.find(r => r.id === slot.routineId)
  const ownCount = slots.filter(x => !x.repeat && x.routineId).length
  const usedIn = r => splitsUsing(S, r.id).map(v => splitLabel(S, v, t))

  return <div className="pb-sheet">
    <h3>{isNew ? t('New day') : t('Day {0}', k + 1)}{slotName(slot) ? ' · ' + slotName(slot) : ''}</h3>
    {slot.repeat && cur && <div className="muted small" style={{ marginBottom: 10 }}>
      {t('This day repeats {0} (day {1}). Give it another session to make a variant — for example {2} B.', cur.name, slot.of + 1, kindName(slot.kind || cur.kind || 'free'))}
    </div>}

    <h4 className="sec">{t('New session')}</h4>
    <div className="prog-add">
      {named && <button className="chip on" onClick={() => make('free', named)}><Icon name={glyphOf(SESSION_KINDS.free.glyph)} />{named}</button>}
      {kinds.map(kind => <button key={kind} className={'chip' + (kind === slot.kind && !named ? ' on' : '')} onClick={() => make(kind)}>
        <Icon name={glyphOf(SESSION_KINDS[kind].glyph)} />{kindName(kind)}</button>)}
    </div>

    {S.routines.length > 0 && <>
      <h4 className="sec" style={{ marginTop: 16 }}>{t('Saved sessions')}</h4>
      <div className="list">
        {slotCandidates(S.routines, slot.kind, slot.day).map(r => {
          const used = usedIn(r)
          return <div key={r.id} className="item" {...tappable(() => put(r.id))} {...hold(() => holdRoutine(r.id))}>
            <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
            <div className="grow">
              <div className="tt">{r.name}</div>
              <div className="ss">{t('{0} sets', workSets(r))}{used.length ? ' · ' + t('in {0}', used.join(', ')) : ''}</div>
            </div>
            {r.id === slot.routineId && <Icon name="check" className="chev" />}
          </div>
        })}
      </div>
    </>}

    {!isNew && slot.routineId && <div className="row pb-sheet-actions">
      {own && k > 0 && <Button size="sm" icon="chevronLeft" onClick={() => move(-1)}>{t('Earlier')}</Button>}
      {own && k < ownCount - 1 && <Button size="sm" trailingIcon="chevronRight" onClick={() => move(1)}>{t('Later')}</Button>}
      <span className="grow" />
      <Button size="sm" variant="danger" icon="trash" onClick={remove}>{t('Remove day')}</Button>
    </div>}
  </div>
}

/* ----------------------------------------------------------- split sheet -- */

// A split of the user's own: its name and its days, each a kind of session or a name of its own
// (Arms, Chest & back…). `id` null makes a new one, seeded with `days` when given (the block as it
// is); saving a new one plans the block as it, from an empty sequence.
export const splitSheet = (id, days) => ui().openSheet(close => <SplitSheet id={id} seedDays={days} close={close} />)

function SplitSheet({ id, seedDays, close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const cur = id ? (S.splits || []).find(x => x.id === id) : null
  const [name, setName] = useState(cur ? cur.name : '')
  const [days, setDays] = useState(cur ? cur.days.slice() : (seedDays || []).slice())
  const [other, setOther] = useState('')
  const label = d => dayName(d, t)
  const addOther = () => { const v = other.trim(); if (v) { setDays(d => [...d, v]); setOther('') } }
  const save = () => {
    if (!days.length) return
    update(s => {
      const sid = saveUserSplit(s, { id, name: name.trim() || t('My split'), days })
      if (!id) { if (seedDays) { s.program.split = sid } else chooseSplit(s, sid) }
    })
    close()
  }
  const del = () => {
    confirmSheet({
      title: t('Delete the split {0}?', cur.name),
      message: t('Its sessions stay saved. If the microcycle is planned as it, it goes on as a custom one.'),
      confirmText: t('Delete'), danger: true,
      onConfirm: () => { update(s => { deleteUserSplit(s, id) }); close() },
    })
  }

  return <div className="pb-sheet pb-split-sheet">
    <h3>{cur ? t('Edit split') : t('New split')}</h3>
    <TextField placeholder={t('Name, e.g. Arnold split')} value={name} maxLength={40} onChange={e => setName(e.target.value)} />

    <h4 className="sec" style={{ marginTop: 14 }}>{t('Days of the microcycle')}</h4>
    {days.length ? <div className="list">
      {days.map((d, i) => <div key={i + ':' + d} className="item">
        <span className="n pb-dn">D{i + 1}</span>
        <span className="lrow-i sm"><Icon name={glyphOf((SESSION_KINDS[d] || SESSION_KINDS.free).glyph)} /></span>
        <div className="grow tt">{label(d)}</div>
        {i > 0 && <button className="iconbtn" aria-label={t('Earlier')}
          onClick={() => setDays(x => { const y = x.slice(); [y[i - 1], y[i]] = [y[i], y[i - 1]]; return y })}><Icon name="chevronUp" /></button>}
        <button className="iconbtn" aria-label={t('Remove')} onClick={() => setDays(x => x.filter((_, j) => j !== i))}><Icon name="trash" /></button>
      </div>)}
    </div> : <div className="small muted">{t('Add the days below, in order.')}</div>}

    <h4 className="sec" style={{ marginTop: 14 }}>{t('Add a day')}</h4>
    <div className="prog-add">
      {KIND_KEYS.filter(x => x !== 'free').map(kind => <button key={kind} className="chip" onClick={() => setDays(d => [...d, kind])}>
        <Icon name={glyphOf(SESSION_KINDS[kind].glyph)} />{kindName(kind)}</button>)}
    </div>
    <div className="row pb-other">
      <TextField placeholder={t('Another day, e.g. Arms')} value={other} maxLength={30}
        onChange={e => setOther(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addOther() }} />
      <Button icon="plus" onClick={addOther} disabled={!other.trim()}>{t('Add')}</Button>
    </div>

    <div className="row pb-sheet-actions">
      {cur && <Button size="sm" variant="danger" icon="trash" onClick={del}>{t('Delete')}</Button>}
      <span className="grow" />
      <Button variant="primary" onClick={save} disabled={!days.length}>{cur ? t('Save') : t('Create split')}</Button>
    </div>
  </div>
}
