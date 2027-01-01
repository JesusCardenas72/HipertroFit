import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { exOr } from '../lib/exercises.js'
import { exerciseNameFor, t } from '../lib/i18n.js'
import { boardFocus, boardPick, boardScroll, boardSquares, boardUnits, rowAim } from '../lib/board-view.js'
import { useStore } from '../store/useStore.js'
import { LIFT_SCALE, useEntryDrag } from '../lib/use-entry-drag.js'
import ExerciseMarks from './ExerciseMarks.jsx'
import Icon from './Icon.jsx'
import { Thumb } from './Media.jsx'

const LETTERS = 'ABCDEFGH'

/* The "Board" view: the whole workout at a glance, over the wheels of the set in front (`renderNow`),
   which are the main part of the screen and never leave it. Every exercise is a row — its picture and
   name on the left, its sets as numbered squares on the right — with the members of a superset boxed
   together in the dock's colour. Only the one in front is drawn whole, with what each set is made of,
   the square that adds one, its last sessions as steps and its notes; the rest are a single thin line.
   A tap on a square puts that set on the wheels; a tap on an exercise moves the session to it, and on
   the one in front unfolds its tools (`renderBlock`, the header every other view has). Rows are reordered as in the dock: hold one by its name to lift it.
   `start` is the set the previous view was on ({ entry, set }), `onFocus` reports the one here. */
export default function WorkoutBoard({ entries, cur, start, renderBlock, renderNow, onSelect, onReorder, onAddSet, onLift, onFocus, disabled, headOpen, onToggleHead, bindExRef }) {
  const weightUnit = useStore(s => s.S.unit)
  const units = boardUnits(entries, cur)
  const [pick, setPick] = useState(() => (start ? boardPick(entries, start.entry, start.set) : null))
  const set = boardFocus(entries, cur, pick)
  useEffect(() => { onFocus?.({ entry: cur, set }) }, [cur, set])
  const listEl = useRef(null)
  const { drag, onClickCapture } = useEntryDrag({ listEl, entries, onReorder, disabled, item: '.bd-row', handle: '.bd-ex', onLift })
  const open = units.find(u => u.current)

  // The exercise in front stays in sight: when the session moves on to it, when it unfolds, and
  // whenever the rows lose room — the rest timer comes up, the card grows a drop. Scrolling them by
  // hand is left alone.
  const dragging = !!drag
  const unfolded = headOpen(cur)
  const keepInSight = useRef(() => {})
  keepInSight.current = smooth => {
    const list = listEl.current
    const el = list?.querySelector('.bd-row.cur')
    if (!el || dragging || !list.clientHeight) return
    const span = x => ({ top: x.offsetTop, bottom: x.offsetTop + x.offsetHeight })
    const to = boardScroll({ box: span(el.parentElement), row: span(el), scroll: list.scrollTop, view: list.clientHeight })
    if (to != null) list.scrollTo?.({ top: to, behavior: smooth ? 'smooth' : 'auto' })
  }
  const settled = useRef(false)
  useLayoutEffect(() => { keepInSight.current(settled.current); settled.current = true }, [cur, unfolded, entries.length])
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => keepInSight.current(true))
    ro.observe(listEl.current)
    return () => ro.disconnect()
  }, [])
  const front = open?.members.find(m => m.current)

  const tapSet = (idx, i) => {
    if (idx !== cur) onSelect(idx)
    setPick(boardPick(entries, idx, i))
  }

  const row = (m, unit) => {
    const entry = entries[m.idx]
    const ex = exOr(entry.id)
    const linked = unit.members.length > 1
    const unfolded = headOpen(m.idx)
    const squares = boardSquares(entry)
    const lifted = !!drag?.lifted.includes(m.idx)
    // The lifted row follows the finger; the neighbours of the gap it would open lean toward it.
    const lean = drag?.leans?.[m.idx]
    const move = lifted ? `translateY(${drag.dy}px) scale(${1 + (LIFT_SCALE - 1) / 3})` : lean ? `translateY(${lean}px)` : null
    return <div key={m.idx} data-exidx={m.idx} ref={el => bindExRef(entry, el)} style={move ? { transform: move } : undefined}
      className={'bd-row' + (linked ? ' m' + (m.pos % 4) : '') + (m.current ? ' cur' : ' mini') + (m.done ? ' done' : '')
        + (lifted ? ' lifted' : '') + (drag?.join === m.idx ? ' magnet' : '')}>
      <div className="bd-line">
        <button type="button" className="bd-ex" data-exidx={m.idx} aria-expanded={unfolded} aria-current={m.current ? 'step' : undefined}
          onClick={() => (m.current ? onToggleHead(m.idx) : onSelect(m.idx))}>
          <span className="bd-th"><Thumb ex={ex} muscle />
            {linked && <b className="bd-let" aria-hidden="true">{LETTERS[m.pos]}</b>}
            {m.current && <span className="bd-chev"><Icon name={unfolded ? 'chevronUp' : 'chevronDown'} /></span>}
            {m.done && <span className="bd-ok"><Icon name="check" /></span>}
          </span>
          <span className="bd-nm">{exerciseNameFor(ex)}</span>
          {!m.current && <small className="bd-aim">{rowAim(entry, weightUnit)}</small>}
        </button>
        <div className={'bd-sqs' + (squares.length >= 4 ? ' tight' : '') + (squares.length >= 6 ? ' dense' : '')}>
          {squares.map(q => <button type="button" key={q.set} data-set={q.set}
            className={'bd-sq' + (q.warm ? ' warm' : '') + (q.done ? ' done' : '') + (q.fail ? ' fail' : '') + (m.current && q.set === set ? ' on' : '')}
            aria-current={m.current && q.set === set ? 'true' : undefined}
            aria-label={(q.warm ? t('Warm-up') + ' ' + q.num : t('Set {0}', q.num)) + ', ' + q.label + (q.done ? ', ' + t('Set done') : '')}
            onClick={() => tapSet(m.idx, q.set)}>
            <strong>{q.warm ? <Icon name="flame" /> : q.num}</strong>
            {m.current && <small>{q.label}</small>}
            {q.drops + q.bursts > 0 && <em className={q.drops ? 'drop' : 'burst'} aria-hidden="true">+{q.drops + q.bursts}</em>}
          </button>)}
          {m.current && <button type="button" className="bd-sq add" aria-label={t('Add set')} onClick={() => onAddSet(m.idx, unit.members.map(x => x.idx))}><Icon name="plus" /></button>}
        </div>
      </div>
      {m.current && <ExerciseMarks entry={entry} />}
      {/* The notes and the progression's question of the exercise in front, as under the name in the
          drum: here and not in the card, so the wheels stay where they are. */}
      {unfolded ? <div className="bd-open">{renderBlock(m.idx, true)}</div>
        : m.current && <div className="bd-notes">{renderBlock(m.idx, false)}</div>}
    </div>
  }

  return <div className="board" data-testid="workout-board">
    <div className="bd-list" ref={listEl} role="group" aria-label={t('Exercises')} onClickCapture={onClickCapture}>
      {units.map(unit => <div key={unit.key} className={'bd-unit' + (unit.hue != null ? ' ss' : '') + (unit.current ? ' act' : '')}
        style={unit.hue != null ? { '--ss': `hsl(${unit.hue},70%,55%)` } : undefined}>
        {unit.members.map(m => row(m, unit))}
      </div>)}
      {drag && drag.join == null && drag.markerY != null && <div className="bd-marker" data-testid="board-marker"
        aria-hidden="true" style={{ top: drag.markerY + 'px' }} />}
      {drag?.joinSpan && <div className="bd-join" data-testid="board-join" aria-hidden="true"
        style={{ top: drag.joinSpan.top + 'px', height: drag.joinSpan.bottom - drag.joinSpan.top + 'px', '--ss': `hsl(${drag.joinSpan.hue},70%,55%)` }} />}
    </div>
    {front && set >= 0 && renderNow({ entry: cur, set, member: front.pos, members: open.members.length })}
  </div>
}
