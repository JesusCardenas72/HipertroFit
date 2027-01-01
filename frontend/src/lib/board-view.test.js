import { describe, expect, it } from 'vitest'
import { boardFocus, boardPick, boardScroll, boardSquares, boardUnits, setPending, squareLabel, burstReps, partFocus, partPick, rowAim, setParts } from './board-view.js'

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

describe('rowAim', () => {
  it('says the next work set to do, past the warm-ups, and the last one once all are done', () => {
    const e = entry([set({ phase: 'warmup', w: 40 }), set({ done: true }), set({ w: 72.5, r: 9, rir: 2 })])
    expect(rowAim(e)).toBe('72.5 kg × 9 · RIR 2')
    e.sets[2].done = true
    expect(rowAim(e, 'lb')).toBe('72.5 lb × 9 · RIR 2')
    expect(rowAim(entry([]))).toBe('')
  })
  it('speaks of each kind of exercise in its own units', () => {
    expect(rowAim(entry([{ sec: 45, w: 10 }], { target: { mode: 'time' } }))).toBe('0:45 · 10 kg')
    expect(rowAim(entry([{ min: 20, speed: 8 }], { target: { mode: 'cardio' } }))).toBe('20 min · 8 km/h')
    expect(rowAim(entry([set({ w: 0, r: 12 })], { target: { bodyweight: true } }))).toBe('×12')
    expect(rowAim(entry([set({ w: 10, r: 12, rpe: 8 })], { target: { bodyweight: true } }))).toBe('+10 kg × 12 · RPE 8')
  })
})

describe('the parts of a set', () => {
  const drop = (o = {}) => set({ type: 'dropset', drops: [{ w: 80, r: 8 }, { w: 60, r: 6 }], ...o })
  it('lists the set and what hangs off it, a rest-pause without its bursts’ reps', () => {
    expect(setParts(set()).map(p => p.kind)).toEqual(['set'])
    expect(setParts(drop()).map(p => [p.kind, p.at, p.w, p.r])).toEqual([['set', 0, 100, 8], ['drop', 0, 80, 8], ['drop', 1, 60, 6]])
    const rp = set({ r: 15, type: 'restpause', clusters: [{ r: 4, restSec: 15 }, { r: 2, restSec: 15 }] })
    expect(burstReps(rp)).toBe(6)
    expect(setParts(rp).map(p => [p.kind, p.w, p.r])).toEqual([['set', 100, 9], ['burst', 100, 4], ['burst', 100, 2]])
  })
  it('goes from the set to the first drop waiting, and back to the set once all are ticked', () => {
    expect(partFocus(drop(), null)).toBe(0)
    expect(partFocus(drop({ done: true }), null)).toBe(1)
    expect(partFocus(drop({ done: true, drops: [{ w: 80, r: 8, done: true }, { w: 60, r: 6 }] }), null)).toBe(2)
    expect(partFocus(drop({ done: true, drops: [{ w: 80, r: 8, done: true }, { w: 60, r: 6, done: true }] }), null)).toBe(0)
  })
  it('stays on the part tapped while its numbers change, until something is ticked or removed', () => {
    const row = drop(), pick = partPick(row, 2)
    expect(partFocus(row, pick)).toBe(2)
    row.drops[1].w = 55
    expect(partFocus(row, pick)).toBe(2)
    row.done = true
    expect(partFocus(row, pick)).toBe(1)
    expect(partFocus(set(), pick)).toBe(0)
  })
})
