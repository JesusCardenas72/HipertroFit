import { describe, expect, it } from 'vitest'
import { boardFocus, boardPick, boardScroll, boardSquares, boardUnits, setPending, squareLabel } from './board-view.js'

const set = (extra = {}) => ({ w: 100, r: 8, done: false, ...extra })
const entry = (sets, extra = {}) => ({ id: 'a', target: { sets: sets.length, reps: 8 }, sets, ...extra })

describe('setPending', () => {
  it('counts a ticked drop-set as pending until its drops are done', () => {
    expect(setPending(set())).toBe(true)
    expect(setPending(set({ done: true }))).toBe(false)
    expect(setPending(set({ done: true, type: 'dropset', drops: [{ w: 80, r: 8 }] }))).toBe(true)
    expect(setPending(set({ done: true, type: 'dropset', drops: [{ w: 80, r: 8, done: true }] }))).toBe(false)
  })
})

describe('boardUnits', () => {
  const entries = [entry([set({ done: true })], { sg: 'g' }), entry([set()], { sg: 'g' }), entry([set()])]
  it('boxes a superset together, with its colour and its letters in order', () => {
    const units = boardUnits(entries, 1)
    expect(units.map(u => u.members.map(m => [m.idx, m.pos]))).toEqual([[[0, 0], [1, 1]], [[2, 0]]])
    expect(units[0].hue).not.toBeNull()
    expect(units[1].hue).toBeNull()
  })
  it('knows the box and the exercise in front, and which are finished', () => {
    const units = boardUnits(entries, 1)
    expect(units.map(u => u.current)).toEqual([true, false])
    expect(units[0].members.map(m => [m.current, m.done])).toEqual([[false, true], [true, false]])
  })
  it('has nothing for a session without exercises', () => {
    expect(boardUnits([], 0)).toEqual([])
    expect(boardUnits(undefined, 0)).toEqual([])
  })
})

describe('boardSquares', () => {
  it('numbers warm-ups and work sets apart', () => {
    const sq = boardSquares(entry([set({ warmup: true, w: 40 }), set({ warmup: true, w: 60 }), set({ done: true }), set()]))
    expect(sq.map(q => [q.set, q.warm, q.num])).toEqual([[0, true, 1], [1, true, 2], [2, false, 1], [3, false, 2]])
    expect(sq.map(q => q.done)).toEqual([false, false, true, false])
  })
  it('counts the drops and bursts hanging off a set', () => {
    const [a, b] = boardSquares(entry([set({ type: 'dropset', drops: [{ w: 80, r: 8 }, { w: 60, r: 8 }] }), set({ type: 'restpause', clusters: [{ r: 3, restSec: 15 }] })]))
    expect([a.drops, a.bursts, b.drops, b.bursts]).toEqual([2, 0, 0, 1])
  })
})

describe('squareLabel', () => {
  it('says what each kind of set is made of', () => {
    expect(squareLabel(entry([]), set())).toBe('100×8')
    expect(squareLabel(entry([], { target: { mode: 'time' } }), { sec: 45 })).toBe('0:45')
    expect(squareLabel(entry([], { target: { mode: 'cardio' } }), { min: 20, speed: 8 })).toBe('20 min')
    expect(squareLabel(entry([], { target: { bodyweight: true } }), { w: 0, r: 12 })).toBe('×12')
    expect(squareLabel(entry([], { target: { bodyweight: true } }), { w: 10, r: 12 })).toBe('+10×12')
  })
})

describe('boardFocus', () => {
  const three = () => [entry([set({ done: true }), set(), set()])]
  it('stands on the next set to do, and on the last once all are done', () => {
    expect(boardFocus(three(), 0, null)).toBe(1)
    expect(boardFocus([entry([set({ done: true }), set({ done: true })])], 0, null)).toBe(1)
    expect(boardFocus([entry([])], 0, null)).toBe(-1)
    expect(boardFocus([], 0, null)).toBe(-1)
  })
  it('stays on a drop-set ticked off until its drops are done', () => {
    const e = [entry([set({ done: true, type: 'dropset', drops: [{ w: 80, r: 8 }] }), set()])]
    expect(boardFocus(e, 0, null)).toBe(0)
    e[0].sets[0].drops[0].done = true
    expect(boardFocus(e, 0, null)).toBe(1)
  })
  it('shows the set tapped, done or not, while its numbers change', () => {
    const e = three()
    const pick = boardPick(e, 0, 2)
    expect(boardFocus(e, 0, pick)).toBe(2)
    e[0].sets[2].w = 120
    expect(boardFocus(e, 0, pick)).toBe(2)
    expect(boardFocus(e, 0, boardPick(e, 0, 0))).toBe(0)
  })
  it('lets go of the tap once the set is ticked off', () => {
    const e = three()
    const pick = boardPick(e, 0, 2)
    e[0].sets[2].done = true
    expect(boardFocus(e, 0, pick)).toBe(1)
  })
  it('lets go when the sets shift, the exercise is swapped or another one is in front', () => {
    const e = [...three(), entry([set()])]
    const pick = boardPick(e, 0, 2)
    expect(boardFocus(e, 1, pick)).toBe(0)
    expect(boardFocus([{ ...e[0], id: 'z' }], 0, pick)).toBe(1)
    e[0].sets.unshift(set({ warmup: true }))
    expect(boardFocus(e, 0, pick)).toBe(0)
  })
  it('has nothing to remember for a set that is not there', () => {
    expect(boardPick(three(), 0, 9)).toBeNull()
    expect(boardPick(three(), 4, 0)).toBeNull()
  })
})

describe('boardScroll', () => {
  const at = (top, bottom) => ({ top, bottom })
  it('leaves the rows alone while the exercise is in sight', () => {
    expect(boardScroll({ box: at(100, 200), row: at(100, 150), scroll: 0, view: 300 })).toBeNull()
  })
  it('brings a whole superset up from below, or down from above', () => {
    expect(boardScroll({ box: at(300, 420), row: at(300, 350), scroll: 0, view: 300 })).toBe(126)
    expect(boardScroll({ box: at(100, 220), row: at(160, 220), scroll: 200, view: 300 })).toBe(94)
  })
  it('settles for the row when the superset does not fit, and for its top when it does not either', () => {
    expect(boardScroll({ box: at(0, 500), row: at(400, 500), scroll: 0, view: 200 })).toBe(306)
    expect(boardScroll({ box: at(0, 500), row: at(200, 500), scroll: 0, view: 200 })).toBe(194)
    expect(boardScroll({ box: at(0, 500), row: at(200, 500), scroll: 194, view: 200 })).toBeNull()
  })
  it('never asks for less than the top', () => {
    expect(boardScroll({ box: at(2, 50), row: at(2, 50), scroll: 20, view: 200 })).toBe(0)
    expect(boardScroll({ box: null, row: null, scroll: 0, view: 200 })).toBeNull()
  })
})
