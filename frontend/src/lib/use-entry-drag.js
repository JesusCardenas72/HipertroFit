import { useEffect, useRef, useState } from 'react'
import { tabDropIntent, unitDropIntent } from './session-view.js'
import { dockItems, joinHue } from './workout-dock.js'
import { vibrate } from './sound.js'

// Hold a tab this long and it lifts (the dock's press-and-hold); held on, a superset's whole unit
// lifts with it. Moving further than DRAG_SLOP first is a scroll of the list, not a drag.
const LONG_PRESS_MS = 380
const UNIT_PRESS_MS = 420
const DRAG_SLOP = 8
// How close to the list's top or bottom a drag has to get before the list scrolls itself along.
const EDGE = 44
const SCROLL_STEP = 12
export const LIFT_SCALE = 1.06

// Each tab's place in the list's own coordinates. offsetTop ignores the transforms a drag adds and
// does not move with the list's scroll, so the comparison holds wherever the list has been scrolled.
function spansOf(nav, item) {
  return [...nav.querySelectorAll(item)].map(el => ({
    index: Number(el.dataset.exidx), top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight,
  }))
}

/**
 * Reordering the exercises of a running workout by dragging them up and down a scrolling column:
 * the dock's gestures (press and hold to lift, longer for the whole superset), shared by the
 * "Session" tabs and the board's rows. `listEl` is the ref of the box that scrolls (it must be
 * the items' offset parent), `item` the selector of what moves and `handle` of where a press may
 * start; both carry `data-exidx`. `onReorder(index, intent)` gets what the dock would send, and
 * `onLift` tells when a press has become a drag. Returns the drag in progress, to draw it, and the
 * click handler that swallows the click a drag leaves behind.
 */
export function useEntryDrag({ listEl, entries, onReorder, disabled, item, handle = item, onLift }) {
  // A drag in progress: which tabs are lifted and how far, the tab a drop would join, the gap it
  // would open and how far the neighbours lean toward it. Null whenever nothing is dragged.
  const [drag, setDrag] = useState(null)
  const gestureRef = useRef(null)
  const suppressClick = useRef(false)
  const entriesRef = useRef(entries)
  const onReorderRef = useRef(onReorder)
  const disabledRef = useRef(disabled)
  const onLiftRef = useRef(onLift)
  entriesRef.current = entries
  onReorderRef.current = onReorder
  disabledRef.current = disabled
  onLiftRef.current = onLift

  // Press and hold a tab to lift it, drag it up or down the
  // list, and let go over another tab to join its superset or in a gap to take that place.
  // Listeners are attached once and read the latest props through refs.
  useEffect(() => {
    const nav = listEl.current
    if (!nav) return undefined
    let frame = null
    const stopFrame = () => { if (frame != null) window.cancelAnimationFrame(frame); frame = null }

    const finish = (g, commit) => {
      if (!g || gestureRef.current !== g) return
      window.clearTimeout(g.timer)
      window.clearTimeout(g.unitTimer)
      stopFrame()
      gestureRef.current = null
      if (!g.active) return
      setDrag(null)
      // The click that follows the release must not also count as a tap on the tab under the finger.
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 150)
      if (commit && g.intent && g.entries === entriesRef.current && !disabledRef.current) {
        onReorderRef.current?.(g.index, g.intent)
      }
    }
    // Where the held tab (or superset) is now, and what letting go would do there.
    const aim = g => {
      const spans = spansOf(nav, item)
      const y = g.lastClientY - nav.getBoundingClientRect().top + nav.scrollTop
      const aimed = g.mode === 'unit'
        ? unitDropIntent(entriesRef.current, g.unitIndices, y, spans)
        : tabDropIntent(entriesRef.current, g.index, y, spans)
      if (aimed.join != null && aimed.join !== g.join) vibrate(8)
      g.join = aimed.join
      g.intent = aimed.intent
      const dy = y - g.grabY
      // Joining shows the superset it would make: a bar in the colour the dock would give it,
      // running from the tab it is held over to the one being dragged.
      let joinSpan = null
      if (aimed.join != null && g.mode !== 'unit') {
        const target = spans.find(span => span.index === aimed.join)
        const own = spans.find(span => span.index === g.index)
        if (target && own) {
          const hue = joinHue(entriesRef.current, g.index, aimed.intent)
          joinSpan = { top: Math.min(target.top, own.top + dy), bottom: Math.max(target.bottom, own.bottom + dy), hue }
        }
      }
      setDrag({
        lifted: g.mode === 'unit' ? g.unitIndices : [g.index], dy,
        join: aimed.join, markerY: aimed.markerY, leans: aimed.leans, joinSpan,
      })
    }
    // Near either end of the list, keep scrolling it while the drag is held there.
    const scrollStep = g => {
      frame = null
      if (!g.active || gestureRef.current !== g) return
      const rect = nav.getBoundingClientRect()
      const max = nav.scrollHeight - nav.clientHeight
      let step = 0
      if (g.lastClientY < rect.top + EDGE && nav.scrollTop > 0) step = -SCROLL_STEP
      else if (g.lastClientY > rect.bottom - EDGE && nav.scrollTop < max) step = SCROLL_STEP
      if (!step) return
      nav.scrollTop += step
      aim(g)
      frame = window.requestAnimationFrame(() => scrollStep(g))
    }
    const liftUnit = g => {
      if (gestureRef.current !== g || !g.active) return
      g.mode = 'unit'
      vibrate(15)
      aim(g)
    }
    const lift = g => {
      if (gestureRef.current !== g) return
      g.active = true
      onLiftRef.current?.()
      g.mode = 'entry'
      g.grabClientY = g.lastClientY
      g.grabY = g.lastClientY - nav.getBoundingClientRect().top + nav.scrollTop
      g.unitIndices = dockItems(entriesRef.current).find(item => item.indices.includes(g.index))?.indices ?? [g.index]
      if (g.unitIndices.length > 1) g.unitTimer = window.setTimeout(() => liftUnit(g), UNIT_PRESS_MS)
      suppressClick.current = true
      vibrate(8)
      aim(g)
    }

    const onDown = event => {
      if (event.isPrimary === false || (event.pointerType === 'mouse' && event.button !== 0)) return
      if (gestureRef.current || disabledRef.current) return
      const el = event.target.closest?.(handle)
      if (!el || !nav.contains(el)) return
      const g = {
        pointerId: event.pointerId, index: Number(el.dataset.exidx), startY: event.clientY,
        lastClientY: event.clientY, active: false, mode: 'entry', entries: entriesRef.current,
        intent: null, join: null, grabY: 0, grabClientY: 0, unitIndices: [], timer: null, unitTimer: null,
      }
      g.timer = window.setTimeout(() => lift(g), LONG_PRESS_MS)
      gestureRef.current = g
    }
    const onMove = event => {
      const g = gestureRef.current
      if (!g || event.pointerId !== g.pointerId) return
      g.lastClientY = event.clientY
      if (!g.active) {
        // Moved before the hold completed: that was a scroll of the list, not a drag.
        if (Math.abs(event.clientY - g.startY) > DRAG_SLOP) {
          window.clearTimeout(g.timer)
          gestureRef.current = null
        }
        return
      }
      // Moving off before the longer hold settles it: the one tab travels, not its superset.
      if (g.unitTimer != null && Math.abs(event.clientY - g.grabClientY) > DRAG_SLOP) {
        window.clearTimeout(g.unitTimer)
        g.unitTimer = null
      }
      event.preventDefault()
      if (g.entries !== entriesRef.current) { finish(g, false); return }
      aim(g)
      const rect = nav.getBoundingClientRect()
      if (frame == null && (event.clientY < rect.top + EDGE || event.clientY > rect.bottom - EDGE)) {
        frame = window.requestAnimationFrame(() => scrollStep(g))
      }
    }
    const onUp = event => {
      const g = gestureRef.current
      if (!g || event.pointerId !== g.pointerId) return
      if (g.active) event.preventDefault()
      finish(g, g.active)
    }
    const onCancel = event => {
      const g = gestureRef.current
      if (g && event.pointerId === g.pointerId) finish(g, false)
    }
    const onKeyDown = event => {
      if (event.key !== 'Escape' || !gestureRef.current) return
      event.preventDefault()
      finish(gestureRef.current, false)
    }
    // Once a tab is lifted the browser must not also pan the list under the finger. Only a
    // non-passive listener can stop that, and only while a drag is running.
    const onTouchMove = event => { if (gestureRef.current?.active) event.preventDefault() }
    const onDragStart = event => { if (event.target.closest?.(handle)) event.preventDefault() }

    nav.addEventListener('pointerdown', onDown)
    nav.addEventListener('dragstart', onDragStart)
    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp, { passive: false })
    document.addEventListener('pointercancel', onCancel)
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    document.addEventListener('keydown', onKeyDown)
    return () => {
      const g = gestureRef.current
      window.clearTimeout(g?.timer)
      window.clearTimeout(g?.unitTimer)
      stopFrame()
      gestureRef.current = null
      nav.removeEventListener('pointerdown', onDown)
      nav.removeEventListener('dragstart', onDragStart)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onCancel)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  // A tap that ended a drag is not a tap on whatever tab the finger ended over.
  const onClickCapture = event => {
    if (!suppressClick.current) return
    suppressClick.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  return { drag, onClickCapture }
}
