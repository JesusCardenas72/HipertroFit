import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.js'
import { exerciseNameFor, t } from '../lib/i18n.js'
import { fmtDate, fmtNum } from '../lib/format.js'
import { modeOf } from '../lib/history.js'
import { railItems, exerciseRecords, repMaxFor, sessionRoom } from '../lib/session-view.js'
import { LIFT_SCALE, useEntryDrag } from '../lib/use-entry-drag.js'
import { REP_CAP } from '../lib/onerm.js'
import Icon from './Icon.jsx'
import { Thumb } from './Media.jsx'

/* The exercise's two records and what its best estimate says it could lift for each rep count.
   Read from history only; nothing here is logged. Shown under the exercise's arrow, beside its
   tools and tags, never on the screen by itself. */
function Records({ exId }) {
  const workouts = useStore(s => s.S.workouts)
  const unit = useStore(s => s.S.unit)
  const { maxWeight, maxReps } = useMemo(() => exerciseRecords({ workouts }, exId), [workouts, exId])
  const rm = useMemo(() => repMaxFor({ workouts }, exId), [workouts, exId])
  // Folded to its title by default; once opened it stays open from one exercise to the next
  // for the rest of the visit (UI state, not saved).
  const rmOpen = useUI(s => !!s.sessionRepMaxOpen)
  const toggleRm = () => useUI.setState(s => ({ sessionRepMaxOpen: !s.sessionRepMaxOpen }))
  const recs = maxWeight || maxReps ? <div className="sf-recs">
    {maxWeight && <div className="sf-rec">
      <div className="k"><span>{t('Max weight')}</span><Icon name="dumbbell" /></div>
      <div className="d">{fmtDate(maxWeight.d, false, true)}</div>
      <div className="v">{fmtNum(maxWeight.w)} {unit} <small>({t('{0} reps', maxWeight.r)})</small></div>
    </div>}
    {maxReps && <div className="sf-rec">
      <div className="k"><span>{t('Max reps')}</span><Icon name="bolt" /></div>
      <div className="d">{fmtDate(maxReps.d, false, true)}</div>
      <div className="v">{t('{0} reps', maxReps.r)}{maxReps.w > 0 && <small> ({fmtNum(maxReps.w)} {unit})</small>}</div>
    </div>}
  </div> : null
  // Without an estimate there is no table to fold, so the two records stand on their own.
  if (!rm.length) return recs
  // The records open with the estimate: its title is the only line until it is tapped.
  return <div className="sf-rm">
    <button type="button" className="k" aria-expanded={rmOpen} onClick={toggleRm}>
      <span>{t('Rep max @ {0}', unit)}</span><Icon name={rmOpen ? 'chevronUp' : 'chevronDown'} />
    </button>
    {rmOpen && <>
      {recs}
      <div className="g">
        {rm.map(row => <span key={row.r} className={row.rough ? 'rough' : ''}
          title={row.rough ? t('Rough estimate past {0} reps', REP_CAP) : undefined}>
          {row.r} @ <b>{fmtNum(row.w)}</b>
        </span>)}
      </div>
    </>}
  </div>
}


/* The "Session" view: every exercise of the workout as a tab down the left — its thumbnail, with
   a coloured bar joining the members of each superset (the dock's colours) — and beside them the
   panel of the unit being worked, joined to its tabs. The tabs stay on screen while the panel
   scrolls; a tap on one moves the session there, as tapping it in the dock does, and the panel
   slides in from the side of the session it comes from. Tabs can be reordered the way the dock
   reorders them: press and hold to lift one, let go over another to join its superset, in a gap
   to take that place. The sets are the same ExerciseBlock the other views draw (`renderBlock`),
   so logging works the same in all of them. */
export default function SessionFlow({ entries, cur, renderBlock, onSelect, onReorder, disabled, onToggleHead, headOpen, bindExRef }) {
  const rail = railItems(entries, cur)
  const members = rail.filter(item => item.current).map(item => item.idx)
  const open = rail.find(item => item.current)
  const unit = open?.unit ?? 0
  // Which way the panel comes in: from below moving on through the session, from above going back.
  const lastUnit = useRef(unit)
  const dir = unit === lastUnit.current ? 0 : unit > lastUnit.current ? 1 : -1
  useEffect(() => { lastUnit.current = unit }, [unit])

  // The tabs stick under the session header, whose height changes as it folds; the panel is at
  // least as tall as the tabs, so the open tab always has a panel edge to join.
  // The page is only as long as its content, so the room under the panel (`--sf-room`) is what
  // lets the last card come up under the header as the others do (Workout scrolls the card in
  // front to the top). It is worked out from positions that do not include that room itself: what
  // lies under the session is read off the screen's own box (.app), never off the document, whose
  // height stops being the content's when a sheet pins the body (Modals.jsx) or the page is shorter
  // than the window. There the room would feed its own next measure and never settle.
  const railEl = useRef(null)
  const panelEl = useRef(null)
  const sflowEl = useRef(null)
  const [geom, setGeom] = useState({ top: 0, rail: 0, room: 0 })
  const measure = () => {
    const head = document.querySelector('.wtop')
    const top = head ? head.offsetHeight : 0
    const rail = railEl.current ? railEl.current.scrollHeight : 0
    const sflow = sflowEl.current, panel = panelEl.current, last = panel?.lastElementChild
    let room = 0
    if (sflow && panel && last) {
      const page = window.scrollY || 0
      room = sessionRoom({
        cardTop: last.getBoundingClientRect().top + page,
        panelBottom: panel.getBoundingClientRect().bottom + page,
        belowSession: (sflow.closest('.app') || document.body).getBoundingClientRect().bottom - sflow.getBoundingClientRect().bottom,
        viewport: window.innerHeight,
        header: top,
      })
    }
    const next = { top, rail, room: Math.ceil(room) }
    // A pixel of room is nothing to see, and letting it go means a measure that lands either side
    // of a whole number cannot redraw the session for ever.
    setGeom(g => (g.top === next.top && g.rail === next.rail && Math.abs(g.room - next.room) <= 1 ? g : next))
  }
  // Heights move with the sets (a drop, a folded head, a superset's partner): measured after each render.
  useLayoutEffect(() => { measure() })
  // One frame per superset: the run of consecutive tabs that share its colour, boxed with a little room.
  const [frames, setFrames] = useState([])
  const measureFrames = () => {
    const nav = railEl.current
    if (!nav) return
    const runs = []
    let run = null
    for (const tab of nav.querySelectorAll('.sf-tab')) {
      const hue = tab.style.getPropertyValue('--ss')
      if (tab.classList.contains('sup') && hue) {
        if (run && run.hue === hue) run.last = tab
        else { run = { hue, first: tab, last: tab }; runs.push(run) }
      } else run = null
    }
    // Boxed around the pictures themselves, kept inside the rail so the edge never gets clipped.
    // The frame is border-box with a 2px border drawn inside this box, so 6px leaves a 4px gap to the pictures.
    const PAD = 6
    const navBox = nav.getBoundingClientRect()
    const thumbBox = tab => {
      const r = tab.querySelector('.sf-th').getBoundingClientRect()
      return { left: r.left - navBox.left + nav.scrollLeft, right: r.right - navBox.left + nav.scrollLeft,
        top: r.top - navBox.top + nav.scrollTop, bottom: r.bottom - navBox.top + nav.scrollTop }
    }
    const next = runs.map(r => {
      const a = thumbBox(r.first), b = thumbBox(r.last)
      const left = Math.max(0, Math.min(a.left, b.left) - PAD)
      const top = Math.max(0, a.top - PAD)
      return { hue: r.hue, left, top, width: Math.max(a.right, b.right) + PAD - left, height: b.bottom + PAD - top }
    })
    const key = JSON.stringify(next)
    setFrames(f => JSON.stringify(f) === key ? f : next)
  }
  useLayoutEffect(() => { measureFrames() })
  // The picture of the selected tab grows with a transition, so the frame is measured again once each one ends.
  useEffect(() => {
    const nav = railEl.current
    if (!nav) return
    nav.addEventListener('transitionend', measureFrames)
    return () => nav.removeEventListener('transitionend', measureFrames)
  }, [])
  useLayoutEffect(() => {
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    for (const el of [document.querySelector('.wtop'), document.querySelector('.wfoot'), railEl.current, sflowEl.current]) {
      if (el) ro?.observe(el)
    }
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [entries.length])
  // A long session's tabs scroll on their own: keep the one being worked in sight.
  useEffect(() => {
    const box = railEl.current
    const tab = box?.querySelector('.sf-tab.cur')
    if (!box || !tab) return
    if (tab.offsetTop < box.scrollTop) box.scrollTop = tab.offsetTop - 4
    else if (tab.offsetTop + tab.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = tab.offsetTop + tab.offsetHeight - box.clientHeight + 4
  }, [cur])

  // Tabs are reordered the way the dock reorders its thumbnails (lib/use-entry-drag.js).
  const { drag, onClickCapture } = useEntryDrag({ listEl: railEl, entries, onReorder, disabled, item: '.sf-tab[data-exidx]' })

  return <div className="sflow" data-testid="session-flow" ref={sflowEl} onClickCapture={onClickCapture}
    style={{ '--sf-top': geom.top + 'px', '--sf-rail': geom.rail + 'px', '--sf-room': geom.room + 'px' }}>
    <nav className="sf-tabs" ref={railEl} aria-label={t('Exercises')}>
      {rail.map((item, k) => {
        const ex = exOr(entries[item.idx].id)
        const name = exerciseNameFor(ex)
        // The open tabs are one piece with the panel: the first and the last of them round off
        // and curve into its edge (.sf-cn), the ones between run straight on.
        const top = item.current && !rail[k - 1]?.current
        const bot = item.current && !rail[k + 1]?.current
        const lifted = !!drag?.lifted.includes(item.idx)
        const cls = 'sf-tab ' + item.pos + (item.current ? ' on' : '') + (top ? ' on-top' : '') + (bot ? ' on-bot' : '')
          + (item.idx === cur ? ' cur' : '') + (item.done ? ' done' : '')
          + (lifted ? ' lifted dragging' : '') + (drag?.join === item.idx ? ' magnet' : '')
          + (item.hue != null ? ' sup' : '')
        // The lifted tab follows the finger; the neighbours of the gap it would open lean toward it.
        const lean = drag?.leans?.[item.idx]
        const move = lifted ? `translateY(${drag.dy}px) scale(${LIFT_SCALE})` : lean ? `translateY(${lean}px)` : null
        const style = { ...(item.hue != null ? { '--ss': `hsl(${item.hue},70%,55%)` } : {}), ...(move ? { transform: move } : {}) }
        return <button key={item.idx} type="button" className={cls} data-exidx={item.idx} aria-label={name} title={name}
          aria-current={item.idx === cur ? 'step' : undefined} style={style}
          onClick={() => onSelect(item.idx)}>
          {top && k > 0 && <i className="sf-cn t" />}
          <span className="sf-th"><Thumb ex={ex} muscle /></span>
          {item.done && <span className="sf-ok"><Icon name="check" /></span>}
          {bot && <i className="sf-cn b" />}
        </button>
      })}
      {frames.map((f, i) => <div key={i} className="sf-frame" aria-hidden="true"
        style={{ top: f.top + 'px', left: f.left + 'px', width: f.width + 'px', height: f.height + 'px', '--ss': f.hue }} />)}
      {drag && drag.join == null && drag.markerY != null && <div className="sf-marker" data-testid="session-marker"
        aria-hidden="true" style={{ top: drag.markerY + 'px' }} />}
      {drag?.joinSpan && <div className="sf-join" data-testid="session-join" aria-hidden="true"
        style={{ top: drag.joinSpan.top + 'px', height: drag.joinSpan.bottom - drag.joinSpan.top + 'px', '--ss': `hsl(${drag.joinSpan.hue},70%,55%)` }} />}
    </nav>
    {/* Square where the open tab meets it at the very top, so the two read as one shape. */}
    <div key={members.join(',')} ref={panelEl} className={'sf-panel' + (rail[0]?.current ? ' flush' : '')} data-dir={dir}
      style={open?.hue != null ? { '--ss': `hsl(${open.hue},70%,55%)` } : undefined}>
      {members.map(idx => {
        const entry = entries[idx]
        const name = exerciseNameFor(exOr(entry.id))
        const reps = modeOf({ ...(entry.target || {}), id: entry.id }) === 'reps'
        return <div key={idx} className={'sf-card' + (idx === cur ? ' cur' : '')} data-exidx={idx} ref={el => bindExRef(entry, el)}>
          <div className="sf-head">
            <button type="button" className="exhead-tg" aria-expanded={headOpen(idx)} onClick={() => onToggleHead(idx)}>
              <span>{name}</span>
              <Icon name={headOpen(idx) ? 'chevronUp' : 'chevronDown'} className="exhead-chev" />
            </button>
          </div>
          {/* The records ride along with the arrow's tools and tags (see ExerciseBlock's `marks`),
              so they show only once that arrow is open, and only for a rep-based exercise. */}
          {renderBlock(idx, reps ? <Records exId={entry.id} /> : null)}
        </div>
      })}
    </div>
  </div>
}
