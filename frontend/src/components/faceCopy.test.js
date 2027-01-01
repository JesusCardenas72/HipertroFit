// @vitest-environment happy-dom
// The copies a bent face is drawn with: whole, or with the rows a band does not show left empty.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bandCuts, copyFace, cutsOutside, faceBoxes } from './faceCopy.js'

const face = html => { const el = document.createElement('div'); el.innerHTML = html; document.body.append(el); return el }
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

describe('cutsOutside', () => {
  // A set 300 px tall: the card (0), a row of two columns (1 › 2, 4), a button (6).
  const boxes = [
    { at: 0, end: 8, top: 0, bottom: 300 },
    { at: 1, end: 6, top: 50, bottom: 200 },
    { at: 2, end: 4, top: 50, bottom: 110 },
    { at: 4, end: 6, top: 110, bottom: 200 },
    { at: 6, end: 8, top: 220, bottom: 300 },
  ]
  const at = (from, to) => cutsOutside(boxes, from, to).map(b => b.at)

  it('leaves out what the slice does not reach, and only the outermost of it', () => {
    expect(at(-Infinity, 40)).toEqual([1, 6])
    expect(at(205, 215)).toEqual([1, 6])
    expect(at(230, Infinity)).toEqual([1])
  })
  it('goes into a box it reaches in part', () => {
    expect(at(60, 100)).toEqual([4, 6])
    expect(at(100, 120)).toEqual([6])
  })
  it('the slices together leave nothing out of all of them', () => {
    const shown = new Set()
    for (let j = 0; j < 9; j++) {
      const cut = cutsOutside(boxes, j * 300 / 9, (j + 1) * 300 / 9)
      for (const b of boxes) if (!cut.some(c => b.at >= c.at && b.at < c.end)) shown.add(b.at)
    }
    expect([...shown].sort()).toEqual([0, 1, 2, 4, 6])
  })
})

describe('copyFace', () => {
  const HTML = '<div class="full"><p id="x">uno</p><p><input value="5"></p><p>tres</p></div>'

  it('copies whole by default, with what was typed and without ids', () => {
    const src = face(HTML), host = document.createElement('div')
    src.querySelector('input').value = '97,5'
    copyFace(host, src)
    expect(host.textContent).toBe('unotres')
    expect(host.querySelector('input').value).toBe('97,5')
    expect(host.querySelector('[id]')).toBe(null)
  })
  it('a cut keeps its box at its size, empty, and the rest is as it was', () => {
    const src = face(HTML), host = document.createElement('div')
    src.querySelector('input').value = '97,5'
    copyFace(host, src, { cuts: [{ at: 1, w: '100.5px', h: '20.25px' }, { at: 4, w: '100.5px', h: '21px' }] })
    const [a, b, c] = host.querySelectorAll('p')
    expect([a.textContent, c.textContent]).toEqual(['', ''])
    expect([a.style.width, a.style.height, a.style.visibility]).toEqual(['100.5px', '20.25px', 'hidden'])
    expect(b.querySelector('input').value).toBe('97,5')
    expect(src.textContent).toBe('unotres')   // the real one is never touched
  })
})

describe('the boxes of a face', () => {
  // 90 px: a row of 40 with a line of text in it, a gap, and another of 40 with two halves.
  const build = () => {
    const src = face('<i>cápsula</i><div class="full"><section><b>a</b></section><section><p>1</p><p>2</p></section><hr></div>')
    const set = (e, top, h, display = 'block') => {
      Object.defineProperties(e, { offsetTop: { value: top }, offsetHeight: { value: h }, offsetParent: { value: src } })
      e.style.cssText = `display:${display};width:200.5px;height:${h}.25px`
    }
    const [one, two] = src.querySelectorAll('section'), [p1, p2] = src.querySelectorAll('p')
    set(src.querySelector('.full'), 10, 90); set(one, 10, 40, 'flex'); set(two, 60, 40); set(src.querySelector('b'), 12, 20, 'inline')
    set(p1, 60, 20); set(p2, 80, 20)
    return { src, full: src.querySelector('.full') }
  }
  it('are placed down the face, and only tall ones are looked into', () => {
    const { src, full } = build(), at = tall => faceBoxes(src, full, tall).map(b => [b.at, b.end, b.top, b.bottom])
    expect(at(50)).toEqual([[2, 4, 0, 40], [4, 7, 50, 90]])
    expect(at(30)).toEqual([[2, 4, 0, 40], [3, 4, 2, 22], [4, 7, 50, 90], [5, 6, 50, 70], [6, 7, 70, 90]])
  })
  it('give each band what it does not show, at its exact size; a line of text stays', () => {
    const { src, full } = build()
    const size = h => ({ w: '200.5px', h })
    expect(bandCuts(src, full, 3, 0)).toEqual([
      [{ at: 4, ...size('40.25px') }],
      [{ at: 6, ...size('20.25px') }],
      [{ at: 2, ...size('40.25px') }],
    ])
  })
  it('without a layout nothing is cut', () => {
    const src = face('<div class="full"><p>a</p></div>')
    expect(bandCuts(src, src.firstChild, 3, 0)).toEqual([])
  })
})
