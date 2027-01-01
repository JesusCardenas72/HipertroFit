import { useEffect, useLayoutEffect, useRef } from 'react'
import { autoScrollStep, createListEngine, listTargets, scrollHostFor } from './routineMagnets.js'
import { useStore } from '../store/useStore.js'
import { foodDropIntent, moveTo } from '../lib/food-move.js'
import { dayEntries } from '../lib/food-log.js'
import { vibrate } from '../lib/sound.js'
import { askToSave, openFoodMenu } from '../sheets-food-move.jsx'

/* The day's meals as one list to move things in: press and hold a food or a recipe to lift it, then
   drag it to another place, another meal or, a food, into a recipe and out of it. Let go without
   having moved it, its menu opens (sheets-food-move.jsx). The rows ride the springs of the plan
   editor and the Plan's routines (components/routineMagnets.js), with the same times; where a drop
   lands and what it does are lib/food-move.js.

   Whatever can be held, and the meals' headers, carry what `foodRow` gives. An open recipe is its
   header and, apart, each of its foods, so they give way one by one; while a recipe is what moves
   they all fold, since it cannot go into another. */
const LONG_PRESS_MS = 380
const SLOP = 8
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** What makes an element one of the rows: `kind` is 'meal', 'food', 'recipe' or 'part'. */
export const foodRow = (kind, key, meal, open) => ({ 'data-food-row': key, 'data-food-kind': kind, 'data-food-meal': meal, ...(open != null && { 'data-food-open': String(open) }) })

export default function FoodDrag({ d, children }) {
  const listRef = useRef(null), markRef = useRef(null)
  const engineRef = useRef(null)
  const landed = useRef(null)     // what the last drop moved, until the list shows it in its place
  const day = useRef(d)
  day.current = d

  // Once the list is drawn in its new order, everything glides from where it was.
  useLayoutEffect(() => { const f = landed.current; landed.current = null; f?.() })

  useEffect(() => {
    const list = listRef.current, mark = markRef.current
    let g = null, frame = null, mute = false, muteTimer = null, menuTimer = null
    const scrollBy = (host, dy) => { if (host === window) window.scrollBy(0, dy); else host.scrollTop += dy }

    // The rows in sight, numbered for the engine.
    let rows = []
    const readRows = whole => {
      list.querySelectorAll('[data-ex-index]').forEach(n => { delete n.dataset.exIndex })
      rows = [...list.querySelectorAll('[data-food-row]')].flatMap(node => {
        const { foodRow: id, foodKind: kind, foodMeal: meal, foodOpen } = node.dataset
        if (kind === 'part' && (whole || node.closest('[inert]'))) return []
        const open = foodOpen === 'true' && !(whole && kind === 'recipe')
        return [{ id, kind, meal, open, box: node, node: kind === 'recipe' && open ? node.querySelector('.food-e') : node, ...(kind === 'part' && { rid: id.split('/')[0] }) }]
      })
      rows.forEach((r, i) => { r.node.dataset.exIndex = i })
      return rows
    }
    const flat = () => {
      list.querySelectorAll('[data-food-row],.food-e').forEach(n => { n.style.transform = '' })
      list.classList.remove('routine-live')
    }
    const dress = () => {
      list.querySelectorAll('.is-dragging,.magnet').forEach(n => n.classList.remove('is-dragging', 'magnet'))
      mark.hidden = true
    }
    const fold = () => {
      const at = g.row.box.getBoundingClientRect().top
      list.style.minHeight = list.offsetHeight + 'px'
      list.dataset.folded = ''
      scrollBy(g.host, g.row.box.getBoundingClientRect().top - at)
      g.folded = true
    }
    const measure = () => {
      const b = engineRef.current.remeasure(), top = list.getBoundingClientRect().top
      // An open recipe ends where its box does, past its last food.
      for (const r of rows) if (r.kind === 'recipe' && r.open) r.end = (r.box.getBoundingClientRect().bottom - top) / (b.zoom || 1)
      return b.valid && !!b.byIndex.get(g.index)
    }

    const finish = (commit, x = g?.x) => {
      const was = g
      if (!was) return
      window.clearTimeout(was.timer)
      if (frame != null) window.cancelAnimationFrame(frame)
      frame = null; g = null
      if (!was.active) return
      try { was.target.releasePointerCapture?.(was.pointerId) } catch { /* already released */ }
      // The click that follows the release is not a tap on the row.
      mute = true
      window.clearTimeout(muteTimer)
      muteTimer = window.setTimeout(() => { mute = false }, 150)
      dress()
      list.classList.remove('is-reordering')
      const engine = engineRef.current, key = was.row.id
      engine.release()
      if (commit && !was.moved) {
        // Past that click too, or it would fall on the sheet's backdrop and close it.
        menuTimer = window.setTimeout(() => openFoodMenu(key), 40)
        return
      }
      const settle = now => {
        if (was.folded) {
          // Everything unfolds at once: no glide from so far, the page is what follows what was moved.
          delete list.dataset.folded
          list.style.minHeight = ''
          engine.destroy(); flat()
          const row = [...list.querySelectorAll('[data-food-row]')].find(n => n.dataset.foodRow === now)
          if (row) scrollBy(was.host, row.getBoundingClientRect().top - (was.y - was.grab))
          return
        }
        if (engineRef.current !== engine) return
        if (now !== key) engine.rekey(key + '#1', now + '#1')
        engine.relayout()
      }
      const rect = list.getBoundingClientRect(), S = useStore.getState().S
      // A finger taken off to the side calls it off, as in the Plan.
      if (commit && was.to && x >= rect.left && x <= rect.right && S.foodLog === was.log) {
        const to = was.to.rid ? was.to : { ...was.to, d: day.current }
        // Tried on a copy first, so a drop back where it was saves nothing.
        const dry = { ...S }, r = moveTo(dry, key, to)
        if (r && JSON.stringify(dayEntries(dry, day.current)) !== JSON.stringify(dayEntries(S, day.current))) {
          landed.current = () => settle(r.key)
          useStore.getState().update(s => { s.foodLog = dry.foodLog })
          if (r.changed.length) menuTimer = window.setTimeout(() => askToSave(r.changed), 320)
          return
        }
      }
      settle(key)
    }

    const drag = (x, y, schedule = true) => {
      if (useStore.getState().S.foodLog !== g.log || !g.row.node.isConnected) { finish(false); return }
      g.x = x; g.y = y
      if (!g.moved) {
        if (Math.hypot(x - g.liftX, y - g.liftY) <= SLOP) return
        g.moved = true
        if (g.kind === 'recipe' && rows.some(r => r.kind === 'recipe' && r.box.dataset.foodOpen === 'true')) { fold(); if (!measure()) { finish(false); return } }
      }
      const b = engineRef.current.base, src = b.byIndex.get(g.index)
      // The finger is in screen pixels, the rows in the list's own (UI zoom, see routineMagnets).
      const raw = (y - list.getBoundingClientRect().top - g.grab) / (b.zoom || 1) - src.top
      const over = src.h / 2
      g.dy = clamp(raw, -src.top - over, Math.max(-src.top - over, b.height - src.bottom + over))
      const others = b.rows.filter(r => r !== src)
      const at = foodDropIntent(others.map(r => ({ ...rows[r.index], top: r.top, bottom: r.bottom })), src.cy + g.dy, g.kind)
      const join = at.join == null ? null : others[at.join].index
      if (g.intent && join !== g.intent.join) vibrate(8)
      g.intent = { slot: at.slot, join }
      g.to = at.to
      list.querySelector('.magnet')?.classList.remove('magnet')
      if (join != null) rows[join].node.classList.add('magnet')
      // Under the last food of an open recipe there is still the rest of its box: in it, or past it.
      const above = others[at.slot - 1], below = others[at.slot], r = above && rows[above.index]
      const end = r && !at.to?.rid && rows.find(o => o.id === (r.rid || r.id) && o.end)?.end
      const line = !above ? (below?.top ?? src.top) - 4 : end ? end + 4 : !below || below.top - above.bottom > 24 ? above.bottom + 4 : (above.bottom + below.top) / 2
      mark.hidden = join != null
      mark.style.top = clamp(line, 0, b.height) + 'px'
      mark.classList.toggle('in', !!at.to?.rid)
      if (schedule && frame == null) frame = window.requestAnimationFrame(autoScroll)
    }
    function autoScroll() {
      frame = null
      if (!g?.moved) return
      const step = autoScrollStep(g.host, g.y)
      if (!step) return
      scrollBy(g.host, step)
      drag(g.x, g.y, false)
      if (g) frame = window.requestAnimationFrame(autoScroll)
    }

    const lift = () => {
      const { foodRow: id, foodKind } = g.held.dataset
      g.kind = foodKind === 'recipe' ? 'recipe' : 'food'
      // Springs of an earlier drop may still be settling, on rows cut another way.
      engineRef.current?.destroy()
      flat()
      const whole = g.kind === 'recipe'
      readRows(whole)
      g.index = rows.findIndex(r => r.id === id)
      g.row = rows[g.index]
      if (!g.row || !g.held.isConnected) { g = null; return }
      engineRef.current = createListEngine({ list, svg: null, goo: null, rowSelector: '[data-ex-index]', getEntries: () => readRows(whole) })
      if (!measure()) { g = null; return }
      g.host = scrollHostFor(list)
      g.grab = g.y - g.row.node.getBoundingClientRect().top
      g.liftX = g.x; g.liftY = g.y; g.log = useStore.getState().S.foodLog
      g.active = true
      try { g.target.setPointerCapture?.(g.pointerId) } catch { /* unsupported */ }
      vibrate(8)
      list.classList.add('is-reordering')
      g.row.node.classList.add('is-dragging')
      const held = g
      engineRef.current.drive((b, rest) => listTargets(held, b, rest))
    }

    const onDown = e => {
      mute = false
      if (g) { if (e.pointerId !== g.pointerId) finish(false); return }
      if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return
      const held = heldBy(e.target)
      if (!held) return
      g = { pointerId: e.pointerId, target: e.target, held, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, dy: 0, mode: 'entry', intent: null }
      g.timer = window.setTimeout(lift, LONG_PRESS_MS)
    }
    /** The row a press on `el` holds: none on a control, or on a recipe anywhere but its header. */
    const heldBy = el => {
      if (!el?.closest || el.closest('button,a,input,textarea,select,[data-nodrag]')) return null
      const row = el.closest('[data-food-row]')
      if (!row || !list.contains(row) || row.dataset.foodKind === 'meal') return null
      return row.dataset.foodKind === 'recipe' && !el.closest('.food-e') ? null : row
    }
    const onMove = e => {
      if (!g || e.pointerId !== g.pointerId) return
      if (g.active) { e.preventDefault(); drag(e.clientX, e.clientY); return }
      // Moved before the hold was done: a scroll, not a drag.
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > SLOP) { window.clearTimeout(g.timer); g = null } else { g.x = e.clientX; g.y = e.clientY }
    }
    const onUp = e => {
      if (!g || e.pointerId !== g.pointerId) return
      if (g.active) e.preventDefault()
      finish(true, e.clientX)
    }
    const onCancel = e => { if (g && e.pointerId === g.pointerId) finish(false) }
    // Only losing the capture this gesture took ends it (see usePlanReorder in views/Plan.jsx).
    const onLost = e => { if (g?.active && e.pointerId === g.pointerId && e.target === g.target) finish(false) }
    const stop = () => finish(false)
    const onKey = e => { if (e.key === 'Escape' && g) { e.preventDefault(); stop() } }
    const onHide = () => { if (document.visibilityState === 'hidden') stop() }
    const onTouchMove = e => { if (g?.active) e.preventDefault() }
    // A right click, or the menu key of a keyboard; during a hold it is the phone's own long press.
    const onMenu = e => {
      if (g) { e.preventDefault(); return }
      const held = heldBy(e.target)
      if (held) { e.preventDefault(); openFoodMenu(held.dataset.foodRow) }
    }
    const onDragStart = e => { if (heldBy(e.target)) e.preventDefault() }
    const onClick = e => { if (mute) { mute = false; e.preventDefault(); e.stopPropagation() } }

    list.addEventListener('pointerdown', onDown)
    list.addEventListener('contextmenu', onMenu)
    list.addEventListener('dragstart', onDragStart)
    list.addEventListener('click', onClick, true)
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    document.addEventListener('pointermove', onMove, { passive: false })
    document.addEventListener('pointerup', onUp, { passive: false })
    document.addEventListener('pointercancel', onCancel)
    document.addEventListener('lostpointercapture', onLost)
    document.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('blur', stop)
    return () => {
      window.clearTimeout(g?.timer); window.clearTimeout(muteTimer); window.clearTimeout(menuTimer)
      if (frame != null) window.cancelAnimationFrame(frame)
      g = null
      engineRef.current?.destroy(); engineRef.current = null
      list.removeEventListener('pointerdown', onDown)
      list.removeEventListener('contextmenu', onMenu)
      list.removeEventListener('dragstart', onDragStart)
      list.removeEventListener('click', onClick, true)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
      document.removeEventListener('pointercancel', onCancel)
      document.removeEventListener('lostpointercapture', onLost)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('blur', stop)
    }
  }, [])

  return <div ref={listRef} className="food-drag">{children}
    <div ref={markRef} className="routine-drop-indicator" aria-hidden="true" hidden /></div>
}
