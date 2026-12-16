import { describe, it, expect } from 'vitest'
import { exerciseRecap } from './exercise-recap.js'

const set = (w, r, extra = {}) => ({ w, r, done: true, ...extra })
const wo = (d, routineId, entries) => ({ id: d, d, routineId, entries })

describe('exerciseRecap', () => {
  it('reads the exercise across every routine, not just one', () => {
    const S = { workouts: [
      wo('2026-01-01', 'A', [{ id: 'bench', sets: [set(60, 8), set(60, 7)] }]),
      wo('2026-01-03', 'B', [{ id: 'bench', sets: [set(70, 5)] }]),
      wo('2026-01-05', 'A', [{ id: 'squat', sets: [set(100, 5)] }]),
      wo('2026-01-07', null, [{ id: 'bench', sets: [set(62.5, 8)] }]),
      wo('2026-01-09', 'C', [{ id: 'bench', sets: [set(65, 6)] }]),
    ] }
    const r = exerciseRecap(S, 'bench')
    expect(r.record).toEqual({ set: set(70, 5), d: '2026-01-03' })
    expect(r.recent.map(x => [x.d, x.set.w, x.set.r])).toEqual([
      ['2026-01-09', 65, 6], ['2026-01-07', 62.5, 8], ['2026-01-03', 70, 5],
    ])
  })

  it('picks each session\'s top set by weight, then reps, and skips warm-ups and undone sets', () => {
    const S = { workouts: [wo('2026-02-01', 'A', [{ id: 'row', sets: [
      set(100, 3, { warmup: true }), set(80, 8), set(80, 10), { w: 90, r: 5, done: false },
    ] }])] }
    const r = exerciseRecap(S, 'row')
    expect(r.recent[0].set).toEqual(set(80, 10))
    expect(r.record.set).toEqual(set(80, 10))
  })

  it('keeps the newest of tied records', () => {
    const S = { workouts: [
      wo('2026-03-01', 'A', [{ id: 'x', sets: [set(50, 10)] }]),
      wo('2026-03-08', 'B', [{ id: 'x', sets: [set(50, 10)] }]),
    ] }
    expect(exerciseRecap(S, 'x').record.d).toBe('2026-03-08')
  })

  it('ranks bodyweight work by reps and timed holds by seconds', () => {
    const S = { workouts: [
      wo('2026-04-01', 'A', [{ id: 'pull', sets: [set(0, 8), set(0, 12)] }, { id: 'plank', sets: [{ sec: 60, done: true }, { sec: 45, w: 10, done: true }] }]),
    ] }
    expect(exerciseRecap(S, 'pull').record.set.r).toBe(12)
    expect(exerciseRecap(S, 'plank', { mode: 'time' }).record.set.sec).toBe(60)
  })

  it('never counts the workout being trained, even when a copy of it is already in history', () => {
    const S = {
      workouts: [
        wo('2026-05-01', 'A', [{ id: 'bench', sets: [set(60, 8)] }]),
        wo('2026-05-08', 'A', [{ id: 'bench', sets: [set(80, 8)] }]),
      ],
      active: { id: '2026-05-08', entries: [{ id: 'bench', sets: [set(80, 8)] }] },
    }
    const r = exerciseRecap(S, 'bench')
    expect(r.recent.map(x => x.d)).toEqual(['2026-05-01'])
    expect(r.record.set.w).toBe(60)
  })

  it('is empty without history', () => {
    expect(exerciseRecap({ workouts: [] }, 'bench')).toEqual({ mode: 'reps', record: null, recent: [] })
    expect(exerciseRecap(null, 'bench').record).toBe(null)
  })
})
