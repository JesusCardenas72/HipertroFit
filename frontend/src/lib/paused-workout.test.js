import { describe, it, expect } from 'vitest'
import { pausedList, pausedFor, pausedOn, pauseActive, resumePaused, discardPaused } from './paused-workout.js'
import { fileSession, stampSets } from './file-workout.js'
import { wholeWorkouts } from './workout-parts.js'
import { closeCycle } from './cycle-history.js'
import { cyclePosition, nextStepOf } from './microcycle.js'
import { cycleVolume } from './volume.js'
import { lastEntryFor } from './history.js'
import { sessionsFor } from './progression.js'
import { sequenceDays } from './sequence-days.js'
import { mergeState } from './sync-merge.js'
import { REST } from './program.js'

const at = (d, hh = '10:00') => new Date(d + 'T' + hh + ':00').getTime()
const MON = '2026-03-02', WED = '2026-03-04', NEXT = '2026-03-12'
const target = { sets: 3, reps: 8, mode: 'reps' }
const session = (d, routineId = 'pushA', over = {}) => ({
  id: 'a-' + routineId, d, start: at(d), routineId, name: routineId, bw: 80, cur: 1,
  entries: [
    { id: 'bench', target, sets: [1, 2, 3].map(() => ({ w: 60, r: 8, done: false })) },
    { id: 'ohp', target, sets: [1, 2, 3].map(() => ({ w: 40, r: 8, done: false })) },
  ],
  ...over,
})
const state = (over = {}) => ({
  workouts: [], cycleLog: [], active: null, paused: [], exWeights: {}, bodyweight: [], routines: [], dayPlan: {}, week: {}, unit: 'kg',
  program: { on: true, seq: ['pushA', 'pullA', REST], anchor: MON, cycleStart: MON, strategy: 'custom' },
  ...over,
})
// Ticks `n` more sets of an exercise at a moment, as the store does.
const lift = (S, id, n, when) => {
  const active = JSON.parse(JSON.stringify(S.active))
  let k = n
  active.entries.find(e => e.id === id).sets.forEach(s => { if (!s.done && k-- > 0) s.done = true })
  stampSets(active, when)
  return { ...S, active }
}
const pause = (S, when) => ({ ...S, ...pauseActive(S, when) })
const resume = (S, id, when, d) => ({ ...S, ...resumePaused(S, id, when, d) })
const finish = (S, when) => {
  const f = fileSession(S, S.active, { now: when, final: true })
  return { ...S, workouts: f.workouts, exWeights: f.exWeights, active: null, prs: f.prs }
}
const setsOf = w => w.entries.map(e => [e.id, e.sets.filter(s => s.done).length])
// Monday: the bench and one press, then paused.
const monday = () => pause(lift(lift(state({ active: session(MON) }), 'bench', 3, at(MON, '10:10')), 'ohp', 1, at(MON, '10:20')), at(MON, '10:25'))

describe('pausing', () => {
  it('files what was done on that day, and keeps the whole session for later', () => {
    const S = monday()
    expect(S.active).toBe(null)
    expect(S.workouts).toHaveLength(1)
    const w = S.workouts[0]
    expect(w).toMatchObject({ d: MON, start: at(MON), end: at(MON, '10:25'), session: 'a-pushA', partial: true, vol: 60 * 8 * 3 + 40 * 8 })
    expect(setsOf(w)).toEqual([['bench', 3], ['ohp', 1]])
    expect(JSON.stringify(w)).not.toMatch(/"at"|"fd"/)
    expect(S.paused[0].entries.map(e => e.sets.length)).toEqual([3, 3])
    expect(S.exWeights.bench).toEqual({ w: 60, d: MON })
  })
  it('counts its volume once, and is not a session of the microcycle yet', () => {
    const S = monday()
    expect(cyclePosition(S).sessions).toBe(0)
    expect(nextStepOf(S)).toBe('pushA')
    expect(cycleVolume(S).sessions).toBe(0)
    expect(cycleVolume(S).total).toBe(4)
  })
  it('files nothing when nothing was done', () => {
    const S = pause(state({ active: session(MON) }), at(MON, '10:05'))
    expect(S.workouts).toEqual([])
    expect(S.paused).toHaveLength(1)
  })
  it('has nothing to pause without a session, nor for a past workout being logged', () => {
    expect(pauseActive(state())).toBe(null)
    expect(pauseActive(state({ active: session(MON, 'pushA', { backfill: { durationMin: 60 } }) }))).toBe(null)
  })
  it('lets several wait at once, two of one routine included', () => {
    let S = pause({ ...monday(), active: session(WED, 'pullA') }, at(WED, '11:00'))
    S = pause({ ...S, active: session(WED, 'pushA', { id: 'b' }) }, at(WED, '12:00'))
    expect(pausedList(S).map(p => p.id)).toEqual(['b', 'a-pullA', 'a-pushA'])
  })
})

describe('resuming and finishing', () => {
  it('picks up any day, without the time spent paused on the clock', () => {
    const now = at(WED, '18:00')
    const S = resume(monday(), 'a-pushA', now, WED)
    expect(S.paused).toEqual([])
    expect(S.active).toMatchObject({ d: WED, cur: 1 })
    expect(S.active.pausedAt).toBeUndefined()
    expect(now - S.active.start).toBe(25 * 60000)
  })
  it('files the rest on the day it is done, and counts one session', () => {
    let S = resume(monday(), 'a-pushA', at(WED, '18:00'), WED)
    S = finish(lift(S, 'ohp', 2, at(WED, '18:08')), at(WED, '18:10'))
    expect(S.workouts.map(w => [w.d, w.id, !!w.partial, setsOf(w)])).toEqual([
      [MON, 'a-pushA-' + MON, true, [['bench', 3], ['ohp', 1]]],
      [WED, 'a-pushA', false, [['ohp', 2]]],
    ])
    expect(S.workouts[1]).toMatchObject({ start: at(WED, '18:00'), end: at(WED, '18:10') })
    expect(cyclePosition(S).sessions).toBe(1)
    expect(nextStepOf(S)).toBe('pullA')
    expect(cycleVolume(S)).toMatchObject({ total: 6, sessions: 1 })
    expect(sequenceDays(S, 1, MON, WED)[0].state).toBe('done')
  })
  it('paused and finished on one day, it is one workout without the pause in its time', () => {
    let S = resume(monday(), 'a-pushA', at(MON, '18:00'), MON)
    S = finish(lift(S, 'ohp', 2, at(MON, '18:08')), at(MON, '18:10'))
    expect(S.workouts).toHaveLength(1)
    expect(S.workouts[0]).toMatchObject({ id: 'a-pushA', d: MON, start: at(MON), end: at(MON, '10:35') })
    expect(S.workouts[0].partial).toBeUndefined()
    expect(setsOf(S.workouts[0])).toEqual([['bench', 3], ['ohp', 3]])
  })
  it('finished with nothing more done, the last part becomes the session', () => {
    const S = finish(resume(monday(), 'a-pushA', at(WED), WED), at(WED, '10:01'))
    expect(S.workouts).toHaveLength(1)
    expect(S.workouts[0]).toMatchObject({ id: 'a-pushA', d: MON })
    expect(cyclePosition(S).sessions).toBe(1)
  })
  it('another session can be done in between', () => {
    let S = { ...monday(), active: session(WED, 'pullA') }
    expect(resumePaused(S, 'a-pushA')).toBe(null)
    S = finish(lift(S, 'bench', 3, at(WED, '10:10')), at(WED, '10:30'))
    expect(S.paused).toHaveLength(1)
    expect(nextStepOf(S)).toBe('pushA')
    expect(resume(S, 'a-pushA', at(WED, '18:00'), WED).active.id).toBe('a-pushA')
  })
  it('outlives its microcycle, and is a session of the one it is finished in', () => {
    let S = monday()
    S = { ...S, ...closeCycle(S, 'custom', '2026-03-10') }
    expect(S.paused).toHaveLength(1)
    S = finish(lift(resume(S, 'a-pushA', at(NEXT), NEXT), 'ohp', 2, at(NEXT, '10:05')), at(NEXT, '10:06'))
    expect(cyclePosition(S)).toMatchObject({ start: '2026-03-10', sessions: 1 })
    expect(cycleVolume(S).total).toBe(2)
  })
  it('a session never paused is written as it always was', () => {
    const S = finish(lift(state({ active: session(MON) }), 'bench', 2, at(MON, '10:10')), at(MON, '10:30'))
    expect(S.workouts).toHaveLength(1)
    expect(S.workouts[0]).toMatchObject({ id: 'a-pushA', d: MON, start: at(MON), end: at(MON, '10:30'), prs: ['bench'] })
    expect(S.workouts[0].entries).toEqual([expect.objectContaining({ id: 'bench', sets: [
      { w: 60, r: 8, done: true }, { w: 60, r: 8, done: true }, { w: 60, r: 8, done: false }] })])
    expect(S.workouts[0]).not.toHaveProperty('session')
    expect(S.workouts[0]).not.toHaveProperty('partial')
  })
})

describe('the day a set is done', () => {
  it('splits a session left open overnight, never paused', () => {
    let S = lift(state({ active: session(MON) }), 'bench', 3, at(MON, '10:10'))
    S = finish(lift(S, 'ohp', 3, at(WED, '09:00')), at(WED, '09:05'))
    expect(S.workouts.map(w => [w.d, !!w.partial, w.end])).toEqual([[MON, true, at(MON, '10:10')], [WED, false, at(WED, '09:05')]])
    expect(cyclePosition(S).sessions).toBe(1)
  })
  it('finished a day late, it stays on the day it was done, without the wait in its time', () => {
    const S = finish(lift(state({ active: session(MON) }), 'bench', 3, at(MON, '10:10')), at(WED, '09:00'))
    expect(S.workouts).toHaveLength(1)
    expect(S.workouts[0]).toMatchObject({ d: MON, end: at(MON, '10:10') })
  })
  it('a filed set corrected later is corrected in history, and one taken back leaves it', () => {
    let S = resume(monday(), 'a-pushA', at(WED), WED)
    S.active.entries[0].sets[0].r = 10
    S.active.entries[1].sets[0].done = false
    stampSets(S.active, at(WED))
    S = pause(S, at(WED, '10:05'))
    expect(setsOf(S.workouts[0])).toEqual([['bench', 3]])
    expect(S.workouts[0].entries[0].sets[0].r).toBe(10)
    expect(S.workouts[0].vol).toBe(60 * 26)
    // Ticked again, it is that day's.
    S = pause(lift(resume(S, 'a-pushA', at(WED, '11:00'), WED), 'ohp', 1, at(WED, '11:01')), at(WED, '11:02'))
    expect(S.workouts.map(w => [w.d, setsOf(w)])).toEqual([[MON, [['bench', 3]]], [WED, [['ohp', 1]]]])
  })
})

describe('what the progression reads', () => {
  const before = { id: 'w0', d: '2026-02-26', start: at('2026-02-26'), end: at('2026-02-26', '11:00'), routineId: 'pushA',
    entries: ['bench', 'ohp'].map(id => ({ id, target, sets: [1, 2, 3].map(() => ({ w: 35, r: 8, done: true })) })) }
  it('an exercise left halfway is not last time yet; a finished one is', () => {
    const S = { ...monday() }; S.workouts = [before, ...S.workouts]
    expect(lastEntryFor(S, 'bench')).toMatchObject({ d: MON })
    expect(lastEntryFor(S, 'ohp')).toMatchObject({ d: '2026-02-26' })
  })
  it('the running session is not its own last time', () => {
    const S = resume({ ...monday() }, 'a-pushA', at(WED), WED); S.workouts = [before, ...S.workouts]
    expect(lastEntryFor(S, 'bench')).toMatchObject({ d: '2026-02-26' })
  })
  it('an exercise split over two days is judged whole', () => {
    let S = resume(monday(), 'a-pushA', at(WED), WED)
    S = finish(lift(S, 'ohp', 2, at(WED, '10:05')), at(WED, '10:06'))
    const ohp = sessionsFor(S, 'ohp')
    expect(ohp).toHaveLength(1)
    expect(ohp[0]).toMatchObject({ d: WED, reps: [8, 8, 8], ok: true })
    expect(sessionsFor(S, 'bench')[0]).toMatchObject({ d: MON, ok: true })
    S.workouts[1].feel = { chest: { pump: 8 } }
    expect(wholeWorkouts(S)[0].feel).toEqual({ chest: { pump: 8 } })
  })
  it('history without parts is read as it is', () => {
    const S = state({ workouts: [before] })
    expect(wholeWorkouts(S)).toBe(S.workouts)
  })
})

describe('dropping one, and finding them', () => {
  it('what was done stays in history', () => {
    const S = monday(), after = { ...S, ...discardPaused(S, 'a-pushA') }
    expect(after.paused).toEqual([])
    expect(after.workouts).toEqual(S.workouts)
  })
  it('one paused before pausing filed anything goes to the day it was paused', () => {
    const old = session(MON, 'pushA', { pausedAt: at(MON, '10:25') })
    old.entries[0].sets.forEach(s => { s.done = true })
    const S = state({ paused: [old] })
    expect(cycleVolume(S).total).toBe(3)
    expect(resume(S, old.id, at(WED), WED).workouts.map(w => [w.d, w.end])).toEqual([[MON, at(MON, '10:25')]])
    expect(discardPaused(S, old.id).workouts.map(w => w.d)).toEqual([MON])
  })
  it('by routine and by day, never a freestyle one by routine', () => {
    const S = pause({ ...monday(), active: session(WED, null, { id: 'free' }) }, at(WED, '11:00'))
    expect(pausedFor(S, 'pushA').id).toBe('a-pushA')
    expect(pausedFor(S, 'pullA')).toBe(null)
    expect(pausedFor(S, null)).toBe(null)
    expect(pausedOn(S, WED).id).toBe('free')
    expect(pausedOn(S, '2026-03-05')).toBe(null)
  })
  it('drops malformed entries and reads a profile saved before pausing existed', () => {
    expect(pausedList({ paused: [null, { id: 'x' }] })).toEqual([])
    expect(pausedList({})).toEqual([])
  })
  it('paused on one device and finished on another, it is there once', () => {
    const phone = { ...monday(), _ts: 1 }
    const done = { ...finish(lift(resume(phone, 'a-pushA', at(WED), WED), 'ohp', 2, at(WED, '10:05')), at(WED, '10:06')), _ts: 2 }
    expect(mergeState(phone, done, null).workouts.map(w => w.id)).toEqual(['a-pushA-' + MON, 'a-pushA'])
  })
})
