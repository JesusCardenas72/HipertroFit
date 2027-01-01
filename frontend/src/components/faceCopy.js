/* Pictures of a screen's DOM, for faces that are drawn bent round the cylinder (SetDrum's chambers,
   SlideDeck's screens).
   A bent face is cut into bands and every band shows its own part of the face, so each needs a copy
   of it — a copy of the *DOM*, which is all it takes: nothing in it is alive, no handlers, no ids, no
   focus. A face is only drawn this way while it is turning, and nobody presses a button on a face
   that is going by; the real one stays mounted and unseen, keeping its state, and the copies follow
   whenever it changes. */

/** Replaces what is in `host` with a copy of what is in `src`. `keepStyle` keeps the inline style of
 *  src's own children. `cuts` are the boxes this copy does not show (see bandCuts): they
 *  stay as empty boxes of the very same size, so nothing around them moves. */
export function copyFace(host, src, { keepStyle = false, cuts = [] } = {}) {
  // Put together outside the page, so what is cut never gets as far as being laid out.
  const copy = document.createDocumentFragment()
  for (const n of src.childNodes) {
    const c = n.cloneNode(true)
    if (c.nodeType === 1) {
      if (!keepStyle) c.removeAttribute('style')
      c.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'))
    }
    copy.appendChild(c)
  }
  // A copied field starts from its attribute, not from what has been typed into it.
  const from = src.querySelectorAll('input,textarea,select'), to = copy.querySelectorAll('input,textarea,select')
  from.forEach((e, k) => { if (to[k]) to[k].value = e.value })
  if (cuts.length) {
    const all = copy.querySelectorAll('*')   // in src's own order: the copy is still whole
    for (const { at, w, h } of cuts) {
      all[at].textContent = ''
      all[at].style.cssText += `;width:${w};height:${h};min-width:0;min-height:0;flex:none;visibility:hidden`
    }
  }
  host.replaceChildren(copy)
}

/**
 * The boxes inside `face`, a part of `src`, that a copy of src could leave empty: where each one is
 * down the face (`top`, `bottom`, px), its element `el`, its place `at` among all of src's elements
 * and `end`, the place after its last descendant. Parents before children. Only what is inside a
 * box taller than `tall` is looked into: a shorter one is left out whole or not at all.
 */
export function faceBoxes(src, face, tall = 0) {
  const place = new Map(), out = []
  src.querySelectorAll('*').forEach((e, k) => place.set(e, k))
  const down = el => {
    let y = 0
    for (let e = el; e && e !== src; e = e.offsetParent) y += e.offsetTop + (e === el ? 0 : e.clientTop)
    return y
  }
  const start = down(face)
  const look = el => {
    for (const e of el.children) {
      const height = e.offsetHeight   // a drawing has none, and no box worth keeping
      if (!(height > 0) || !e.childNodes.length) continue
      const at = place.get(e), top = down(e) - start
      out.push({ el: e, at, end: at + 1 + e.getElementsByTagName('*').length, top, bottom: top + height })
      if (height > tall) look(e)
    }
  }
  look(face)
  return out
}

/** Of those boxes, the largest ones that lie wholly outside `from`..`to`. */
export function cutsOutside(boxes, from, to) {
  const out = []
  let past = 0
  for (const b of boxes) {
    if (b.at < past || (b.bottom > from && b.top < to)) continue
    out.push(b)
    past = b.end
  }
  return out
}

/**
 * What each of `n` equal bands of the face leaves empty, with its exact size as CSS (`w`, `h`), for
 * copyFace. A band keeps `air` px past its own slice; the first and the last also keep whatever
 * sticks out past the face's ends. All reading and no writing: the copies come after, so the page
 * is laid out once.
 */
export function bandCuts(src, face, n, air) {
  const height = face.offsetHeight, slice = height / n
  if (!(height > 0)) return []
  const boxes = faceBoxes(src, face, slice + 2 * air)
  const sizes = new Map()
  const size = b => {
    if (!sizes.has(b)) {
      const { display, width: w, height: h } = getComputedStyle(b.el)
      // Text that flows in a line has no size of its own to keep: it stays.
      sizes.set(b, !/^(inline|contents)$/.test(display) && w.endsWith('px') && h.endsWith('px') ? { at: b.at, w, h } : null)
    }
    return sizes.get(b)
  }
  return Array.from({ length: n }, (_, j) =>
    cutsOutside(boxes, j ? j * slice - air : -Infinity, j < n - 1 ? (j + 1) * slice + air : Infinity).map(size).filter(Boolean))
}

/**
 * Runs `fill` now and again, at most once a frame, whenever `src` changes in a way that shows.
 * `attrs` are the attributes that count: not a style that changes with every frame of the turn.
 * Returns the function that stops it.
 */
export function followFace(src, fill, attrs) {
  fill()
  if (typeof MutationObserver === 'undefined') return () => {}
  let raf = 0
  const mo = new MutationObserver(() => {
    if (typeof requestAnimationFrame === 'undefined') { fill(); return }
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(fill)
  })
  mo.observe(src, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attrs })
  return () => { mo.disconnect(); if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(raf) }
}
