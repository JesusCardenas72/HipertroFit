import { describe, it, expect } from 'vitest'
import {
  setE1rm, lastSessions, feelForEntry, overloadSignals, overloadVerdict, overloadNotes, adjustForFeel,
  prescriptionFor, ceilingFor, feelOverloadOn, nextTimeFor, DEFAULT_RIR_GOAL,
} from './overload-check.js'
import { nextPrescription } from './progression.js'

// Inline exercise metadata (ids not in the catalogue, so the engine's increment is 2.5 kg).
const SQUAT = { id: 'x-squat', n: 'barbell full squat', tg: 'quads', bp: 'upper legs', eq: 'barbell' }
const BENCH = { id: 'x-bench', n: 'barbell bench press', tg: 'chest', sm: ['triceps'], bp: 'chest', eq: 'barbell' }
const CURL = { id: 'x-curl', n: 'dumbbell biceps curl', tg: 'biceps', bp: 'upper arms', eq: 'dumbbell' }
const PUSHUP = { id: 'x-push', n: 'push-up', tg: 'chest', bp: 'chest', eq: 'body weight', bw: true }

const linear = (ex, extra = {}) => ({ ...ex, reps: 5, sets: 3, prog: 'linear', ...extra })
const double = (ex, extra = {}) => ({ ...ex, repsMin: 8, reps: 12, sets: 3, prog: 'double', ...extra })

const sets = (w, reps, rir) => reps.map((r, i) => ({ w, r, done: true, ...(rir != null ? { rir: Array.isArray(rir) ? rir[i] : rir } : {}) }))
let n = 0
const workout = (cfg, rows, { feel, feedback, rirGoal = 2, d = '2026-10-0' + (++n % 9 + 1), extra = {} } = {}) => ({
  id: 'w' + (++n), d, start: Date.parse(d + 'T10:00:00'), routineId: 'A',
  entries: [{ ...cfg, target: cfg, sets: rows }],
  ...(rirGoal != null ? { rirGoal } : {}),
  ...(feel ? { feel } : {}),
  ...(feedback ? { feedback } : {}),
  ...extra,
})
const state = (cfg, workouts, extra = {}) => ({ unit: 'kg', routines: [{ id: 'A', name: 'A', ex: [cfg] }], workouts, ...extra })
const plan = (S, cfg, rirGoal = 2) => adjustForFeel(S, cfg, nextPrescription(S, cfg, S.routines[0]), rirGoal)

// Ratings in half-stars: 3★ = 6.
const EASY = { work: 4, sore: 4, pump: 6 }
const FINE = { work: 6, sore: 6, pump: 6 }

describe('setE1rm', () => {
  it('reads reps + RIR as the reps the set had in it', () => {
    expect(setE1rm({ w: 100, r: 5, rir: 2 })).toBe(123.3)          // 100 · (1 + 7/30)
    expect(setE1rm({ w: 100, r: 5, rpe: 8 })).toBe(123.3)          // RPE 8 = RIR 2
  })

  it('reads a set without RIR as taken to failure, and refuses what it cannot judge', () => {
    expect(setE1rm({ w: 100, r: 5 })).toBe(116.7)
    expect(setE1rm({ w: 40, r: 12, rir: 6 })).toBeNull()           // 18 reps to failure
    expect(setE1rm({ w: 0, r: 10, rir: 1 })).toBeNull()
    expect(setE1rm({ w: 100, r: 1, rir: 0 })).toBe(100)
  })
})

describe('the last session', () => {
  it('skips sessions kept out of progression, as the engine does', () => {
    const cfg = linear(SQUAT)
    const a = workout(cfg, sets(100, [5, 5, 5], 2))
    const deload = workout(cfg, sets(60, [5, 5, 5], 4), { extra: { excludeFromProgression: true } })
    const got = lastSessions(state(cfg, [a, deload]), cfg)
    expect(got.map(x => x.w.id)).toEqual([a.id])
  })

  it('takes the ratings of the muscle the exercise trains as a primary mover', () => {
    const w = workout(BENCH, sets(60, [10]), { feel: { chest: { work: 9, sore: 3 }, triceps: { work: 2 } } })
    expect(feelForEntry(w, w.entries[0])).toMatchObject({ groups: ['chest'], work: 9, sore: 3 })
  })

  it('reads the old three-option answers too', () => {
    const w = workout(BENCH, sets(60, [10]), { feedback: { chest: { pump: 1, work: 2, sore: 1 } } })
    expect(feelForEntry(w, w.entries[0])).toMatchObject({ work: 9, sore: 6 })
  })

  it('has no ratings to give when the muscle was not rated', () => {
    const w = workout(BENCH, sets(60, [10]), { feel: { biceps: FINE } })
    expect(feelForEntry(w, w.entries[0])).toBeNull()
  })
})

describe('overloadSignals', () => {
  it('measures the effort against the target the session aimed at', () => {
    const cfg = linear(SQUAT)
    const sig = overloadSignals(state(cfg, [workout(cfg, sets(100, [5, 5, 5], [4, 4, 2]), { rirGoal: 1 })]), cfg)
    expect(sig).toMatchObject({ goal: 1, rir: 3.3, gap: 2.3, tol: 1, weight: 100 })
    // Two sets of three were two or more reps past the target (tolerance + 1).
    expect(sig.slack).toBeCloseTo(2 / 3)
  })

  it('falls back to RIR 2 without a target, and widens the noise band on long sets', () => {
    const cfg = double(CURL, { repsMin: 12, reps: 20 })
    const sig = overloadSignals(state(cfg, [workout(cfg, sets(12, [15, 15], 3), { rirGoal: null })]), cfg)
    expect(sig.goal).toBe(DEFAULT_RIR_GOAL)
    expect(sig.tol).toBe(1.5)
  })

  it('says nothing about effort when fewer than half the sets were rated', () => {
    const cfg = linear(SQUAT)
    const rows = [{ w: 100, r: 5, done: true, rir: 4 }, { w: 100, r: 5, done: true }, { w: 100, r: 5, done: true }]
    expect(overloadSignals(state(cfg, [workout(cfg, rows)]), cfg).gap).toBeNull()
  })

  it('compares performance only when the load did not come down', () => {
    const cfg = linear(SQUAT)
    const up = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 2)), workout(cfg, sets(102.5, [5, 5, 5], 3))])
    // 102.5 · (1 + 8/30) = 129.8 against 100 · (1 + 7/30) = 123.3: +5.3 %.
    expect(overloadSignals(up, cfg).perf).toBeCloseTo(0.053, 3)
    const down = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 2)), workout(cfg, sets(90, [5, 5, 5], 2))])
    expect(overloadSignals(down, cfg).perf).toBeNull()
  })
})

describe('linear progression', () => {
  const cfg = linear(SQUAT)

  it('takes a bigger step when every set had reps to spare and the work felt easy', () => {
    // 100 × 5 at RIR 5 on a target of 2: e1RM 133.3 → 5 reps at RIR 2 is 108.1 → 107.5 (10 % cap: 110).
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 5), { feel: { legs: EASY } })])
    expect(nextPrescription(S, cfg, S.routines[0]).weight).toBe(102.5)
    const p = plan(S, cfg)
    expect(p).toMatchObject({ kind: 'up', weight: 107.5, feel: { verdict: 'accelerate' } })
    expect(p.why[0]).toMatch(/reps to spare/)
  })

  it('never jumps past the cap for the lift', () => {
    expect(ceilingFor(cfg, 100, 2.5)).toBe(110)                     // heavy lower body: 10 %
    expect(ceilingFor(linear(BENCH), 100, 2.5)).toBe(105)           // upper body: 5 %
    expect(ceilingFor(linear(BENCH), 20, 2.5)).toBe(22.5)           // always one step
    expect(ceilingFor(double(CURL), 10, 2)).toBe(14)                // isolation: two steps
  })

  it('keeps the engine’s step while the effort is within a rep of the target', () => {
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 3), { feel: { legs: EASY } })])
    const p = plan(S, cfg)
    expect(p).toMatchObject({ kind: 'up', weight: 102.5, feel: { verdict: 'normal' } })
  })

  it('needs an easy workload to go faster: three and a half stars keeps the normal step', () => {
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 5), { feel: { legs: { ...EASY, work: 7 } } })])
    expect(plan(S, cfg)).toMatchObject({ weight: 102.5, feel: { verdict: 'normal' } })
  })

  it('holds the weight when the session felt very hard or the muscle arrived still sore', () => {
    const hard = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 2), { feel: { legs: { work: 9 } } })])
    expect(plan(hard, cfg)).toMatchObject({ kind: 'hold', weight: 100, fatigue: true, feel: { verdict: 'brake' } })
    const sore = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 2), { feel: { legs: { sore: 8 } } })])
    expect(plan(sore, cfg)).toMatchObject({ kind: 'hold', weight: 100, feel: { verdict: 'brake' } })
    expect(plan(sore, cfg).why[0]).toMatch(/still sore/)
  })

  it('holds the weight when the sets went closer to failure than planned', () => {
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 0), { rirGoal: 2 })])
    expect(plan(S, cfg)).toMatchObject({ kind: 'hold', weight: 100, feel: { verdict: 'brake' } })
  })

  it('never brakes a plan that was not going to add anything', () => {
    // Missed reps: the engine already repeats the weight.
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 3], 2), { feel: { legs: { sore: 9 } } })])
    const p = plan(S, cfg)
    expect(p).toMatchObject({ kind: 'hold', weight: 100, feel: { verdict: 'normal' } })
    expect(p.fatigue).toBeUndefined()
  })

  it('backs off a step when the performance fell on a hard session', () => {
    const S = state(cfg, [
      workout(cfg, sets(100, [5, 5, 5], 2)),
      workout(cfg, sets(100, [4, 4, 4], 1), { feel: { legs: { work: 9 } } }),
    ])
    const p = plan(S, cfg)
    expect(p).toMatchObject({ kind: 'deload', weight: 95, feel: { verdict: 'backoff' } })
    // The 1RM change goes out as a signed number, for the screen to format in the language.
    expect(overloadNotes(overloadSignals(S, cfg)).at(-1)).toEqual(['1RM estimate {0}%', { signed: -5.4 }])   // 116,7 vs 123,3
  })

  it('does not count a heavier day as a performance drop', () => {
    const S = state(cfg, [
      workout(cfg, sets(100, [5, 5, 5], 3)),
      workout(cfg, sets(110, [3, 3, 3], 1), { feel: { legs: { work: 9 } } }),
    ])
    expect(plan(S, cfg).feel.verdict).not.toBe('backoff')
  })

  it('soreness alone never takes weight off', () => {
    const S = state(cfg, [
      workout(cfg, sets(100, [5, 5, 5], 2)),
      workout(cfg, sets(100, [5, 5, 5], 2), { feel: { legs: { sore: 10 } } }),
    ])
    expect(plan(S, cfg)).toMatchObject({ weight: 100, feel: { verdict: 'brake' } })
  })

  it('reads old answers the same way', () => {
    const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 2), { feedback: { legs: { work: 2 } } })])
    expect(plan(S, cfg).feel.verdict).toBe('brake')
  })
})

describe('double progression', () => {
  it('moves the load now when the reps to spare already pay for a step', () => {
    // 60 × 9 at RIR 4 on a target of 1: e1RM 86 → 8 reps at RIR 1 is 66 → capped at 5 %: 62.5.
    const cfg = double(BENCH)
    const S = state(cfg, [workout(cfg, sets(60, [9, 9, 9], 4), { rirGoal: 1, feel: { chest: EASY } })])
    expect(nextPrescription(S, cfg, S.routines[0])).toMatchObject({ kind: 'hold', reps: 10 })
    const p = plan(S, cfg, 1)
    expect(p).toMatchObject({ kind: 'up', weight: 62.5, reps: 8, feel: { verdict: 'accelerate' } })
    expect(p.top).toBeUndefined()
  })

  it('adds an extra rep instead when no load step fits yet', () => {
    // 20 × 9 at RIR 3 on 1: 8 reps at RIR 1 is 21.5 → 20, short of 22.5.
    const cfg = double(CURL)
    const S = state(cfg, [workout(cfg, sets(20, [9, 9, 9], 3), { rirGoal: 1, feel: { biceps: EASY } })])
    expect(plan(S, cfg, 1)).toMatchObject({ kind: 'hold', weight: 20, reps: 11, feel: { verdict: 'accelerate' } })
  })

  it('repeats the aim instead of climbing when the feedback says hold', () => {
    const cfg = double(BENCH)
    const S = state(cfg, [workout(cfg, sets(60, [9, 9, 9], 2), { feel: { chest: { work: 8 } } })])
    expect(plan(S, cfg)).toMatchObject({ kind: 'hold', weight: 60, reps: 9, fatigue: true, feel: { verdict: 'brake' } })
  })

  it('at the top of the range, holds there before adding — or offers a bigger plate', () => {
    const cfg = double(BENCH)
    const top = rir => state(cfg, [workout(cfg, sets(100, [12, 12, 12], rir), { rirGoal: 1, feel: { chest: rir >= 3 ? EASY : { work: 9 } } })])
    expect(nextPrescription(top(2), cfg, top(2).routines[0]).kind).toBe('decide')
    const held = plan(top(2), cfg)
    expect(held).toMatchObject({ kind: 'hold', weight: 100, reps: 12, feel: { verdict: 'brake' } })
    expect(held.choice).toBeUndefined()
    // 100 × 12 at RIR 3 on a target of 1: e1RM 150 → 8 reps at RIR 2 is 112.5 → 5 % cap: 105.
    const fast = plan(top(3), cfg)
    expect(fast).toMatchObject({ kind: 'decide', choice: { weight: 105, inc: 5 }, feel: { verdict: 'accelerate' } })
  })

  it('cannot size a jump from sets too far from failure to estimate', () => {
    // 12 reps at RIR 4 is 16 reps to failure: past E1RM_REP_CAP, so the plate stays the engine's.
    const cfg = double(BENCH)
    const S = state(cfg, [workout(cfg, sets(100, [12, 12, 12], 4), { feel: { chest: EASY } })])
    expect(plan(S, cfg)).toMatchObject({ kind: 'decide', choice: { weight: 102.5 }, feel: { verdict: 'normal' } })
  })
})

describe('bodyweight', () => {
  it('adds one more rep with reps to spare, and repeats when the muscle says hold', () => {
    const cfg = { ...PUSHUP, reps: 15, sets: 3, prog: 'linear' }
    const easy = state(cfg, [workout(cfg, sets(0, [15, 15, 15], 5), { feel: { chest: EASY } })])
    expect(nextPrescription(easy, cfg, easy.routines[0])).toMatchObject({ kind: 'up', reps: 16 })
    expect(plan(easy, cfg)).toMatchObject({ kind: 'up', reps: 17, feel: { verdict: 'accelerate' } })
    const sore = state(cfg, [workout(cfg, sets(0, [15, 15, 15], 2), { feel: { chest: { sore: 9 } } })])
    expect(plan(sore, cfg)).toMatchObject({ kind: 'hold', reps: 15, feel: { verdict: 'brake' } })
  })
})

describe('adjustForFeel', () => {
  const cfg = linear(SQUAT)
  const S = state(cfg, [workout(cfg, sets(100, [5, 5, 5], 5), { feel: { legs: EASY } })])

  it('is on unless switched off', () => {
    expect(feelOverloadOn({})).toBe(true)
    const off = { ...S, feelOverload: false }
    expect(plan(off, cfg)).toEqual(nextPrescription(off, cfg, off.routines[0]))
  })

  it('leaves first sessions, deloads, policies off and timed work alone', () => {
    for (const p of [{ kind: 'first' }, { kind: 'deload', weight: 90 }, { kind: 'off' }]) expect(adjustForFeel(S, cfg, p, 2)).toBe(p)
    const timed = { ...SQUAT, mode: 'time', sec: 30, prog: 'time' }
    const tp = { policy: 'time', kind: 'up', sec: 35 }
    expect(adjustForFeel(S, timed, tp, 2)).toBe(tp)
  })

  it('returns the plan as it was when the last session had nothing to say', () => {
    const quiet = state(cfg, [workout(cfg, sets(100, [5, 5, 5]))])
    const base = nextPrescription(quiet, cfg, quiet.routines[0])
    expect(adjustForFeel(quiet, cfg, base, 2)).toBe(base)
  })

  it('notes what it read, for the screen', () => {
    expect(overloadNotes(overloadSignals(S, cfg))).toEqual([
      ['RIR {0} (target {1})', 5, 2], ['Workload {0}★', 2], ['Soreness {0}★', 2],
    ])
    expect(overloadVerdict(null, { kind: 'up' })).toBe('normal')
  })

  it('prescriptionFor carries the session’s target RIR on the adjusted plan', () => {
    expect(prescriptionFor(S, cfg, S.routines[0], 2)).toMatchObject({ weight: 107.5, rirGoal: 2, feel: { verdict: 'accelerate' } })
    // Further from failure, a lighter load: 5 reps at RIR 3 is 105.3 → 105.
    expect(prescriptionFor(S, cfg, S.routines[0], 3)).toMatchObject({ weight: 105, rirGoal: 3 })
  })
})

describe('nextTimeFor', () => {
  it('lists what each exercise of a finished session earned, with the routine’s config', () => {
    const cfg = linear(SQUAT)
    const w = workout(cfg, sets(100, [5, 5, 5], 5), { feel: { legs: EASY } })
    const S = state(cfg, [w])
    const rows = nextTimeFor(S, w, 2)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'x-squat', weight: 100, plan: { weight: 107.5, rirGoal: 2, feel: { verdict: 'accelerate' } } })
  })

  it('says nothing after a deload, or for timed work', () => {
    const cfg = linear(SQUAT)
    const deload = workout(cfg, sets(60, [5, 5, 5], 4), { extra: { excludeFromProgression: true } })
    expect(nextTimeFor(state(cfg, [deload]), deload, 2)).toEqual([])
    const plank = { id: 'x-plank', n: 'plank', tg: 'abs', mode: 'time', sec: 30, prog: 'time' }
    const held = workout(plank, [{ sec: 30, done: true }])
    expect(nextTimeFor(state(plank, [held]), held, 2)).toEqual([])
  })
})
