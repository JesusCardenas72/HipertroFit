import { vibrate } from './sound.js'

// Press and hold something that is not dragged, and let go: its menu opens (sheets-hold.jsx). The
// same times as the lists that are dragged, where a hold let go without moving opens it too
// (components/FoodDrag.jsx, views/Plan.jsx, views/RoutineEdit.jsx).
const HOLD_MS = 380
const SLOP = 8

let g = null   // the press in progress: one at a time

// A button inside keeps its own press, unless it covers what is held (`data-through`); the thing held
// may be a button itself.
const onControl = e => {
  const c = e.target.closest?.('button,a,input,textarea,select,[data-nodrag]')
  return !!c && c.dataset.through == null && c !== e.currentTarget && e.currentTarget.contains(c)
}

function end(open) {
  const was = g
  if (!was) return
  g = null
  window.clearTimeout(was.timer)
  delete was.el.dataset.held
  document.removeEventListener('pointermove', onMove)
  document.removeEventListener('pointerup', onUp)
  document.removeEventListener('pointercancel', onCancel)
  if (!was.held) return
  // The click that follows the release is not a tap on what was held.
  const mute = e => { e.preventDefault(); e.stopPropagation() }
  document.addEventListener('click', mute, { capture: true, once: true })
  window.setTimeout(() => document.removeEventListener('click', mute, true), 150)
  // Past that click too, or it would fall on the sheet's backdrop and close it.
  if (open) window.setTimeout(was.open, 40)
}
const onMove = e => { if (g && e.pointerId === g.id && Math.hypot(e.clientX - g.x, e.clientY - g.y) > SLOP) end(false) }
const onUp = e => { if (g && e.pointerId === g.id) end(true) }
const onCancel = e => { if (g && e.pointerId === g.id) end(false) }

/** What makes an element open something when it is held, or right-clicked. */
export const hold = open => ({
  'data-hold': '',
  onPointerDown: e => {
    if (g) { end(false); return }
    if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0) || onControl(e)) return
    const el = e.currentTarget
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, el, open, held: false }
    g.timer = window.setTimeout(() => { g.held = true; el.dataset.held = ''; vibrate(8) }, HOLD_MS)
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onUp)
    document.addEventListener('pointercancel', onCancel)
  },
  onContextMenu: e => {
    if (onControl(e)) return
    e.preventDefault()
    // A finger's is the phone's own long press: letting go is what opens it.
    if (!g && e.nativeEvent?.pointerType !== 'touch') open()
  },
})
