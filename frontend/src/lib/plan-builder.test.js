import { describe, it, expect } from 'vitest'
import {
  builderSlots, slotCount, timesInBlock, assignSlot, appendSlot, removeSlot, moveSlot,
  nextSessionName, createSession, seedSplit, slotCandidates,
  splitOf, splitLabel, insertSlot, fillDaysBefore, folderForSplit, chooseSplit, splitsUsing, saveUserSplit, deleteUserSplit, daysOfBlock,
} from './plan-builder.js'
import { microcycleLen } from './microcycle.js'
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

describe('days in or out of any split', () => {
  it('a day added to PPL writes the block out and counts seven, still named PPL', () => {
    const S = state('ppl', ['push', 'pull', 'legs'])
    expect(insertSlot(S, 'arms')).toBe(true)
    expect(S.program.seq).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs', 'arms'])
    expect(S.program.strategy).toBe('custom')
    expect(splitOf(S)).toBe('ppl')
    expect(microcycleLen(S)).toBe(7)
    expect(builderSlots(S).map(x => x.repeat)).toEqual(Array(7).fill(false))
    expect(builderSlots(S).map(x => x.kind)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs', null])
  })

  it('removing that day again makes it the PPL preset once more', () => {
    const S = state('ppl', ['push', 'pull', 'legs'])
    insertSlot(S, 'arms')
    expect(removeSlot(S, 6)).toBe(true)
    expect(S.program.strategy).toBe('ppl')
    expect(builderSlots(S).map(x => x.routineId)).toEqual(['push', 'pull', 'legs', 'push', 'pull', 'legs'])
  })

  it('a repeated day of a preset can be taken out, the others keeping what they train', () => {
    const S = state('upper-lower', ['up', 'lo'])
    expect(removeSlot(S, 2)).toBe(true)
    expect(builderSlots(S).map(x => x.routineId)).toEqual(['up', 'lo', 'lo'])
    expect(splitOf(S)).toBe('upper-lower')
    expect(microcycleLen(S)).toBe(3)
  })

  it('a full week that cannot write the block out still removes a day of its own', () => {
    const S = state('ppl', ['a', REST, 'b', REST, 'c', REST, REST], [], 'week')
    expect(removeSlot(S, 1)).toBe(true)
    expect(S.program.strategy).toBe('ppl')
    expect(S.program.seq).toEqual(['a', REST, REST, REST, 'c', REST, REST])
  })
})

describe('splits of the user', () => {
  const mine = () => {
    const S = { routines: [], program: { seq: [], anchor: '2026-12-14', strategy: 'custom' }, splits: [] }
    const id = saveUserSplit(S, { name: 'Arnold', days: ['Chest back', 'Shoulders arms', 'legs'] })
    return { S, id }
  }

  it('shows the days of the split, empty until given a session', () => {
    const { S, id } = mine()
    chooseSplit(S, id)
    expect(splitOf(S)).toBe(id)
    expect(splitLabel(S)).toBe('Arnold')
    const slots = builderSlots(S)
    expect(slots.map(x => x.kind)).toEqual(['free', 'free', 'legs'])
    expect(slots.every(x => !x.routineId && !x.repeat)).toBe(true)
  })

  it('seeds one session per day, named after it, and fills the days in order', () => {
    const { S, id } = mine()
    chooseSplit(S, id)
    const made = seedSplit(S, id)
    expect(made.map(r => r.name)).toEqual(['Chest back A', 'Shoulders arms A', 'Legs A'])
    expect(builderSlots(S).map(x => x.routineId)).toEqual(made.map(r => r.id))
    expect(slotCandidates(S.routines, 'free', 'Shoulders arms')[0].name).toBe('Shoulders arms A')
  })

  it('assigning any empty day of a custom block appends it: the sequence has no gaps', () => {
    const { S, id } = mine()
    chooseSplit(S, id)
    expect(assignSlot(S, 2, 'x')).toBe(true)
    expect(S.program.seq).toEqual(['x'])
    expect(assignSlot(S, 2, 'x')).toBe(true)
    expect(S.program.seq).toEqual(['x', 'x'])
  })

  it('a session picked for a later day fills the empty days before it, so it lands on its own day', () => {
    const { S, id } = mine()
    chooseSplit(S, id)
    const made = fillDaysBefore(S, 2)
    expect(made.map(r => r.name)).toEqual(['Chest back A', 'Shoulders arms A'])
    assignSlot(S, 2, 'legs1')
    expect(builderSlots(S).map(x => x.routineId)).toEqual([made[0].id, made[1].id, 'legs1'])
    expect(fillDaysBefore(S, 1)).toEqual([])
  })

  it('deleting the split keeps the block as a custom one', () => {
    const { S, id } = mine()
    chooseSplit(S, id)
    seedSplit(S, id)
    deleteUserSplit(S, id)
    expect(S.splits).toEqual([])
    expect(splitOf(S)).toBe('custom')
    expect(builderSlots(S)).toHaveLength(3)
  })

  it('routines made before kinds existed fit a day by their name', () => {
    const list = [R('a', [], { name: 'Push Day' }), R('b', [], { name: 'Leg Day' })]
    expect(slotCandidates(list, 'legs').map(r => r.id)).toEqual(['b', 'a'])
  })

  it('daysOfBlock reads the kinds and names of the block back for a new split', () => {
    const S = state('custom', ['p', 'a'], [R('p', [], { kind: 'push' }), R('a', [], { name: 'Arms B', kind: 'free' })])
    expect(daysOfBlock(S)).toEqual(['push', 'Arms'])
  })
})

describe('chooseSplit', () => {
  it('each split keeps its own sequence, and the sessions stay for any split', () => {
    const S = state('ppl', ['push', 'pull', 'legs'], [R('push'), R('pull'), R('legs')])
    expect(chooseSplit(S, 'upper-lower')).toBe(true)
    expect(S.program.seq).toEqual([])
    expect(S.program.strategy).toBe('upper-lower')
    assignSlot(S, 0, 'push')
    expect(splitsUsing(S, 'push').sort()).toEqual(['ppl', 'upper-lower'])
    chooseSplit(S, 'ppl')
    expect(S.program.seq).toEqual(['push', 'pull', 'legs'])
    expect(S.program.strategy).toBe('ppl')
    chooseSplit(S, 'upper-lower')
    expect(S.program.seq).toEqual(['push'])
  })

  it('a preset left with days added comes back with them', () => {
    const S = state('full-body', ['f'])
    insertSlot(S, 'g')
    chooseSplit(S, 'ppl')
    chooseSplit(S, 'full-body')
    expect(splitOf(S)).toBe('full-body')
    expect(S.program.seq).toEqual(['f', 'f', 'f', 'g'])
    expect(microcycleLen(S)).toBe(4)
  })

  it('a weekday block starts the new split on an empty week', () => {
    const S = state('ppl', ['a', REST, 'b', REST, 'c', REST, REST], [], 'week')
    chooseSplit(S, 'full-body')
    expect(S.program.seq).toEqual(Array(7).fill(REST))
  })
})

describe('a folder per split', () => {
  it('files the sessions a split creates in one folder named after it, made once', () => {
    const S = state('ppl', [])
    const made = seedSplit(S, 'ppl')
    expect(S.folders).toHaveLength(1)
    expect(S.folders[0]).toMatchObject({ name: 'Push / Pull / Legs', split: 'ppl' })
    expect(made.every(r => r.folder === S.folders[0].id)).toBe(true)
    createSession(S, 'push')
    expect(S.folders).toHaveLength(1)
  })

  it('keeps a folder the user renamed, and a split renamed renames its folder', () => {
    const S = { routines: [], folders: [], splits: [], program: { seq: [], anchor: '2026-12-14', strategy: 'custom' } }
    const id = saveUserSplit(S, { name: 'Arnold', days: ['legs'] })
    chooseSplit(S, id)
    seedSplit(S, id)
    expect(S.folders.map(f => f.name)).toEqual(['Arnold'])
    saveUserSplit(S, { id, name: 'Arnold 2', days: ['legs'] })
    expect(S.folders.map(f => f.name)).toEqual(['Arnold 2'])
    S.folders[0].name = 'Mine'
    expect(folderForSplit(S, id)).toBe(S.folders[0].id)
    saveUserSplit(S, { id, name: 'Arnold 3', days: ['legs'] })
    expect(S.folders[0].name).toBe('Mine')
  })
})
