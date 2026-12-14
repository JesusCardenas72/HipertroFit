import { describe, it, expect } from 'vitest'
import {
  builderSlots, slotCount, timesInBlock, assignSlot, appendSlot, removeSlot, moveSlot,
  nextSessionName, createSession, seedSplit, slotCandidates,
} from './plan-builder.js'
import { planBalance, plannedVolume, VOLUME_GROUPS } from './volume.js'
import { REST } from './program.js'

const R = (id, ex = [], extra = {}) => ({ id, name: id, emoji: 'x', ex, ...extra })
const state = (strategy, seq, routines = [], mode) => ({
  routines, program: { seq, anchor: '2026-12-14', strategy, ...(mode ? { mode } : {}) },
})

describe('builderSlots', () => {
  it('wraps a PPL sequence of three routines into six slots, the last three repeats', () => {
    const S = state('ppl', ['push', 'pull', 'legs'])
    const slots = builderSlots(S)
    expect(slots.map(x => x.routineId)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs'])
    expect(slots.map(x => x.repeat)).toEqual([false, false, false, true, true, true])
    expect(slots[4].of).toBe(1)
    expect(slots.map(x => x.kind)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs'])
    expect(timesInBlock(S, 'push')).toBe(2)
  })

  it('skips rest days when numbering slots', () => {
    const S = state('upper-lower', ['up', REST, 'lo', REST])
    expect(builderSlots(S).map(x => x.routineId)).toEqual(['up', 'lo', 'up', 'lo'])
  })

  it('an empty sequence still shows the split slots, with no routine', () => {
    const slots = builderSlots(state('full-body', []))
    expect(slots).toHaveLength(3)
    expect(slots.every(x => x.routineId === null && !x.repeat)).toBe(true)
  })

  it('a custom split is the sequence itself', () => {
    const S = state('custom', ['a', REST, 'b', 'c'])
    expect(slotCount(S)).toBe(3)
    expect(builderSlots(S).map(x => x.kind)).toEqual([null, null, null])
  })
})

describe('assignSlot', () => {
  it('replaces a slot of its own', () => {
    const S = state('ppl', ['push', REST, 'pull'])
    expect(assignSlot(S, 1, 'other')).toBe(true)
    expect(S.program.seq).toEqual(['push', REST, 'other'])
    expect(assignSlot(S, 1, 'other')).toBe(false)
  })

  it('turns a repeat into a variant, writing the sequence out up to it', () => {
    const S = state('ppl', ['pushA', 'pull', 'legs'])
    expect(assignSlot(S, 3, 'pushB')).toBe(true)
    expect(S.program.seq).toEqual(['pushA', 'pull', 'legs', 'pushB', 'pull', 'legs'])
    expect(builderSlots(S).map(x => x.routineId)).toEqual(['pushA', 'pull', 'legs', 'pushB', 'pull', 'legs'])
  })

  it('keeps rest days when writing a cycle out', () => {
    const S = state('ppl', ['a', REST, 'b', REST, 'c', REST])
    assignSlot(S, 4, 'x')
    expect(S.program.seq).toEqual(['a', REST, 'b', REST, 'c', REST, 'a', REST, 'x', REST, 'c'])
  })

  it('a repeat given its own routine back changes nothing', () => {
    const S = state('ppl', ['a', 'b', 'c'])
    expect(assignSlot(S, 4, 'b')).toBe(false)
    expect(S.program.seq).toEqual(['a', 'b', 'c'])
  })

  it('a weekday sequence fills free days and refuses with none left', () => {
    const S = state('upper-lower', ['a', REST, 'b', REST, REST, REST, REST], [], 'week')
    expect(assignSlot(S, 3, 'x')).toBe(true)
    // after the last trained day, never before it: D2 stays b
    expect(S.program.seq).toEqual(['a', REST, 'b', 'a', 'x', REST, REST])
    expect(builderSlots(S).map(x => x.routineId)).toEqual(['a', 'b', 'a', 'x'])
    const late = state('upper-lower', ['a', REST, REST, REST, REST, 'b', REST], [], 'week')
    expect(assignSlot(late, 3, 'x')).toBe(false)
    const full = state('ppl', ['a', 'b', 'c', 'd', 'e', 'f', 'g'], [], 'week')
    expect(assignSlot(full, 7, 'x')).toBe(false)
  })

  it('creates the program when there is none', () => {
    const S = { routines: [] }
    expect(appendSlot(S, 'a')).toBe(true)
    expect(S.program.seq).toEqual(['a'])
  })
})

describe('removeSlot / moveSlot', () => {
  it('removes a cycle step, or rests a weekday', () => {
    const S = state('custom', ['a', REST, 'b'])
    expect(removeSlot(S, 1)).toBe(true)
    expect(S.program.seq).toEqual(['a', REST])
    const W = state('custom', ['a', 'b', REST, REST, REST, REST, REST], [], 'week')
    removeSlot(W, 0)
    expect(W.program.seq).toEqual([REST, 'b', REST, REST, REST, REST, REST])
    expect(removeSlot(W, 5)).toBe(false)
  })

  it('swaps two slots and leaves the rest days in place', () => {
    const S = state('custom', ['a', REST, 'b', 'c'])
    expect(moveSlot(S, 0, 1)).toBe(true)
    expect(S.program.seq).toEqual(['b', REST, 'a', 'c'])
    expect(moveSlot(S, 2, 1)).toBe(false)
  })
})

describe('sessions', () => {
  it('names a new session with the first free letter', () => {
    expect(nextSessionName([{ name: 'Push A' }], 'Push')).toBe('Push B')
    expect(nextSessionName([], 'Legs')).toBe('Legs A')
  })

  it('creates an empty session of a kind', () => {
    const s = { routines: [] }
    const r = createSession(s, 'pull', x => 'T:' + x)
    expect(r).toMatchObject({ name: 'T:Pull A', kind: 'pull', emoji: 'pullDay', ex: [] })
    expect(s.routines).toEqual([r])
  })

  it('seeds an empty block with one session per kind of the split, repeated by the wrap', () => {
    const s = { routines: [], program: { seq: [], anchor: '2026-12-14', strategy: 'ppl' } }
    const made = seedSplit(s, 'ppl')
    expect(made.map(r => r.kind)).toEqual(['push', 'pull', 'legs'])
    expect(builderSlots(s).filter(x => x.repeat)).toHaveLength(3)
    expect(seedSplit(s, 'ppl')).toEqual([])
  })

  it('offers the routines of the slot kind first', () => {
    const list = [R('a', [], { kind: 'pull' }), R('b', [], { kind: 'push' }), { id: 'c', emoji: 'pushDay' }]
    expect(slotCandidates(list, 'push').map(r => r.id)).toEqual(['b', 'c', 'a'])
    expect(slotCandidates(list, null).map(r => r.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('planBalance', () => {
  const curl = n => ({ id: 'curl', tg: 'biceps', sets: n })
  const press = n => ({ id: 'press', tg: 'pectorals', sm: ['triceps'], sets: n })

  it('splits the plan into this session and the others, counting each slot it fills', () => {
    const S = state('ppl', ['a', 'b', 'c'], [R('a', [curl(3)]), R('b', [curl(2)]), R('c', [])])
    const bal = planBalance(S, 'a')
    const biceps = bal.rows.find(r => r.key === 'biceps')
    expect(bal.times).toBe(2)
    expect(biceps.mine).toBe(6)
    expect(biceps.others).toBe(4)
    expect(biceps.total).toBe(10)
  })

  it('agrees with plannedVolume on the whole block', () => {
    const S = state('ppl', ['a', REST, 'b'], [R('a', [press(4)]), R('b', [curl(3), press(1)])])
    const bal = planBalance(S, 'b')
    const plan = plannedVolume(S)
    for (const row of bal.rows) expect(row.total).toBeCloseTo(plan.groups[row.key], 5)
  })

  it('says what each group lacks or has too much of', () => {
    const S = state('custom', ['a'], [R('a', [curl(30)])])
    const biceps = planBalance(S, 'a').rows.find(r => r.key === 'biceps')
    expect(biceps.status).toBe('high')
    expect(biceps.excess).toBe(30 - biceps.band.max)
    const chest = planBalance(S, 'a').rows.find(r => r.key === 'chest')
    expect(chest.remaining).toBe(chest.band.min)
  })

  it('plans nothing without a sequence', () => {
    const bal = planBalance(state('ppl', []), null)
    expect(bal.sessions).toBe(0)
    expect(bal.rows).toHaveLength(VOLUME_GROUPS.length)
    expect(bal.rows.every(r => r.total === 0)).toBe(true)
  })
})
