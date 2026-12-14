import { describe, it, expect } from 'vitest'
import {
  buildExport, exportRange, setRows, sessionRows, microcycleRows, microcycleVolumeRows, weekRows, weekGroupRows,
  exerciseRows, exerciseSessionRows, effortRows, exportContext, exportPrompt, toCSV, setE1rm, tally, STIMULUS_SETS,
} from './ai-export.js'
import { groupVolume, setCredit, VOLUME_GROUPS } from './volume.js'
import { EXDB } from './exercises.js'

// Loaded lifts: a bodyweight exercise reads `w` as added weight and gets no 1RM estimate.
const LIFT = EXDB.find(e => e.bp === 'chest' && e.eq === 'barbell').id
const ARM = EXDB.find(e => e.bp === 'upper arms' && e.eq === 'dumbbell').id
const TODAY = '2026-09-14'   // a Monday

const sets = (w, ...reps) => reps.map(r => ({ w, r, done: true }))
const session = (d, entries, extra = {}) => ({
  id: 'w' + d, d, start: Date.parse(d + 'T10:00:00'), end: Date.parse(d + 'T11:00:00'),
  routineId: 'r1', name: 'Push', entries, ...extra,
})
const base = (workouts, extra = {}) => ({
  unit: 'kg', exWeights: {}, bodyweight: [], targetW: null, program: null, meso: null,
  routines: [{ id: 'r1', name: 'Push', ex: [{ id: LIFT, sets: 3, reps: 12, repsMin: 8, weight: 40, prog: 'double' }] }],
  workouts, ...extra,
})
const all = S => exportRange(S, 0, TODAY)

describe('exportRange', () => {
  it('keeps the last N weeks, and everything with 0', () => {
    const S = base([session('2026-01-05', [{ id: LIFT, sets: sets(40, 10) }]), session('2026-09-01', [{ id: LIFT, sets: sets(40, 10) }])])
    const r12 = exportRange(S, 12, TODAY)
    expect(r12.to).toBe(TODAY)
    expect(r12.workouts.map(w => w.d)).toEqual(['2026-09-01'])
    expect(exportRange(S, 0, TODAY)).toMatchObject({ from: '2026-01-05', workouts: [{ d: '2026-01-05' }, { d: '2026-09-01' }] })
  })

  it('leaves out sessions dated after today', () => {
    const S = base([session('2026-09-20', [{ id: LIFT, sets: sets(40, 10) }])])
    expect(exportRange(S, 0, TODAY).workouts).toEqual([])
  })
})

describe('setRows', () => {
  it('lists work sets only, numbered, with RIR (RPE converted) and the effective / hard flags', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: [
      { w: 20, r: 10, done: true, phase: 'warmup' },
      { w: 40, r: 10, done: true, rir: 2 },
      { w: 40, r: 9, done: true, rpe: 5 },
      { w: 40, r: 8, done: true },
      { w: 40, r: 8, done: false },
    ] }])])
    const rows = setRows(S, all(S))
    expect(rows.map(r => [r.set, r.rir, r.effective, r.hard])).toEqual([[1, 2, 1, 1], [2, 5, 0, 0], [3, null, 1, 0]])
  })

  it('reads the load against the best e1RM of EARLIER sessions, not the session itself', () => {
    const S = base([
      session('2026-09-01', [{ id: LIFT, sets: sets(60, 10) }]),   // e1RM 80
      session('2026-09-08', [{ id: LIFT, sets: sets(70, 10) }]),   // 70 / 80 = 88 %, new best 93.3
      session('2026-09-10', [{ id: LIFT, sets: sets(70, 5) }]),    // 70 / 93.3 = 75 %
    ])
    const rows = setRows(S, all(S))
    expect(rows.map(r => r.e1rm)).toEqual([80, 93.3, 81.7])
    expect(rows.map(r => r.pct_prev_best)).toEqual([null, 88, 75])
  })

  it('uses sessions before the range for the previous best', () => {
    const S = base([session('2026-01-05', [{ id: LIFT, sets: sets(60, 10) }]), session('2026-09-08', [{ id: LIFT, sets: sets(60, 10) }])])
    const rows = setRows(S, exportRange(S, 12, TODAY))
    expect(rows).toHaveLength(1)
    expect(rows[0].pct_prev_best).toBe(75)
  })

  it('estimates unilateral work per side, rest-pause from its activation set, and nothing for body weight', () => {
    const S = base([session('2026-09-10', [
      { id: ARM, target: { side: true }, sets: sets(20, 16) },
      { id: LIFT, sets: [{ w: 50, r: 14, done: true, type: 'restpause', clusters: [{ r: 3 }, { r: 1 }] }] },
      { id: LIFT, target: { bodyweight: true }, sets: sets(10, 8) },
    ])])
    const rows = setRows(S, all(S))
    expect(rows[0]).toMatchObject({ reps: 16, per_side: 8, e1rm: 25.3 })        // 20 · (1 + 8/30)
    expect(rows[1]).toMatchObject({ kind: 'restpause', reps: 14, e1rm: 66.7, extra: 'bursts 3+1' })  // 50 · (1 + 10/30)
    expect(rows[2]).toMatchObject({ load: 10, e1rm: null })
  })

  it('spells out a drop-set\'s drops', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: [{ w: 40, r: 10, done: true, type: 'dropset', drops: [{ w: 30, r: 8 }, { w: 20, r: 6 }] }] }])])
    expect(setRows(S, all(S))[0]).toMatchObject({ kind: 'drop', extra: 'drops 30x8 20x6' })
  })

  it('shows timed sets as a duration', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, target: { mode: 'time' }, sets: [{ sec: 45, w: 0, done: true }] }])])
    expect(setRows(S, all(S))[0]).toMatchObject({ time: '45s', reps: null, e1rm: null })
  })
})

describe('volume tables', () => {
  it('credits effective sets exactly as the volume panel does (groupVolume)', () => {
    const ws = [
      session('2026-09-07', [{ id: LIFT, sets: [...sets(40, 10, 10), { w: 40, r: 10, done: true, rir: 5 }] }, { id: ARM, sets: sets(15, 12, 12) }]),
      session('2026-09-09', [{ id: ARM, sets: [{ w: 15, r: 12, done: true, rir: 1 }] }]),
    ]
    const t = tally(ws)
    const ref = groupVolume(ws)
    for (const g of VOLUME_GROUPS) expect(t.groups[g.key].effective).toBeCloseTo(ref.groups[g.key], 6)
    expect(t).toMatchObject({ sets: 6, rated: 2, hard: 1 })
  })

  it('gives every microcycle a row per group and does not call a running one low', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }])])
    const vol = microcycleVolumeRows(S, all(S))
    expect(vol).toHaveLength(VOLUME_GROUPS.length)
    expect(new Set(vol.map(r => r.status))).toEqual(new Set(['running']))
    const micro = microcycleRows(S, all(S))
    expect(micro).toHaveLength(1)
    expect(micro[0]).toMatchObject({ micro: 1, end: null, work_sets: 1, rated_pct: 0 })
  })

  it('judges a closed microcycle against each group\'s own band', () => {
    const S = base([
      session('2026-09-01', [{ id: LIFT, sets: sets(40, 10, 10) }]),
      session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }]),
    ], { cycleLog: [{ start: '2026-09-01', end: '2026-09-07', n: 1, sessions: 1, len: 3, strategy: 'full-body', deload: false }], program: { cycleStart: '2026-09-08' } })
    const vol = microcycleVolumeRows(S, all(S))
    const first = vol.filter(r => r.micro === 1)
    expect(first.find(r => r.group === 'chest')).toMatchObject({ effective_sets: 2, status: 'low' })
    expect(microcycleRows(S, all(S)).map(r => [r.micro, r.start, r.end])).toEqual([[1, '2026-09-01', '2026-09-07'], [2, '2026-09-08', null]])
  })
})

describe('frequency tables', () => {
  it('lists every week of the range, empty ones included', () => {
    const S = base([session('2026-08-25', [{ id: LIFT, sets: sets(40, 10) }]), session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }])])
    const rows = weekRows(exportRange(S, 4, TODAY))
    expect(rows.map(r => [r.week, r.sessions])).toEqual([['2026-08-17', 0], ['2026-08-24', 1], ['2026-08-31', 0], ['2026-09-07', 1], ['2026-09-14', 0]])
  })

  it('counts a session as a hit only when it credits the group a whole effective set', () => {
    const credit = setCredit({ id: LIFT })
    const secondary = VOLUME_GROUPS.find(g => credit[g.key] > 0 && credit[g.key] < STIMULUS_SETS)
    const S = base([session('2026-09-08', [{ id: LIFT, sets: sets(40, 10) }]), session('2026-09-10', [{ id: LIFT, sets: sets(40, 10, 10, 10) }])])
    const rows = weekGroupRows(all(S))
    expect(rows.find(r => r.group === 'chest')).toEqual({ week: '2026-09-07', group: 'chest', sessions_hit: 2, effective_sets: 4 })
    if (secondary) {
      const n = Math.ceil(STIMULUS_SETS / credit[secondary.key])
      expect(rows.find(r => r.group === secondary.key).sessions_hit).toBe(n <= 3 ? 1 : 0)
    }
  })
})

describe('exerciseRows and sessionRows', () => {
  it('describe each exercise once, with its group credit and e1RM trend', () => {
    const S = base([session('2026-09-01', [{ id: LIFT, sets: sets(60, 10) }]), session('2026-09-08', [{ id: LIFT, sets: sets(70, 10) }])])
    const [row] = exerciseRows(S, all(S))
    expect(row).toMatchObject({ sessions: 2, work_sets: 2, unilateral: 0, bodyweight: 0, e1rm_first: 80, e1rm_last: 93.3, e1rm_change_pct: 16.6 })
    expect(row.groups).toMatch(/chest:1/)
  })

  it('flags deload and extra sessions and keeps the session weigh-in', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }], { deload: 0.4, extra: true, bw: 81, rirGoal: 3 })])
    expect(sessionRows(S, all(S))[0]).toMatchObject({ week: '2026-09-07', micro: 1, deload_pct: 40, extra: 1, bodyweight: 81, rir_goal: 3, minutes: 60, work_sets: 1 })
  })
})

describe('buildExport', () => {
  it('is anonymous: no profile identity, ids or notes', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10), note: 'left shoulder clicks' }], { note: 'knee hurt, call Ana' })],
      { name: 'Jane Doe', uid: 'u-123', email: 'jane@example.com' })
    const { text } = buildExport(S, { today: TODAY })
    expect(text).not.toMatch(/Jane|u-123|example\.com|knee hurt|shoulder clicks|w2026/)
  })

  it('holds the prompt, the context and every table, and counts what it holds', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10, 10) }])])
    const out = buildExport(S, { today: TODAY, lang: 'es' })
    expect(out).toMatchObject({ sessions: 1, sets: 2 })
    for (const h of ['## context', '## sessions', '## microcycles', '## microcycle_volume', '## effort_by_microcycle', '## weeks', '## week_groups', '## exercises', '## exercise_sessions', '## sets']) expect(out.text).toContain(h)
    expect(out.text).toContain('interactive HTML report')
    expect(out.text).toContain('Everything in the report is in Español')
    const json = out.text.match(/```json\n([\s\S]*?)\n```/)[1]
    expect(JSON.parse(json).range).toMatchObject({ weeks: 12, sessions: 1, to: TODAY })
  })

  it('exports an empty history without failing', () => {
    expect(buildExport(base([]), { today: TODAY, weeks: 0 })).toMatchObject({ sessions: 0, sets: 0 })
  })
})

describe('context and prompt', () => {
  it('gives each group its own band, not a shared 10–20', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }])])
    const ctx = exportContext(S, all(S), { weeks: 0, today: TODAY })
    const delts = ctx.groups.find(g => g.key === 'delts')
    expect(delts.target).toEqual({ min: 8, max: 12 })
    expect(ctx.range.weeks).toBe('all')
    expect(ctx.findings).toBeInstanceOf(Array)
  })

  it('states the unit and the answer language', () => {
    const p = exportPrompt({ lang: 'de', unit: 'lb', report: 'text' })
    expect(p).toContain('Loads are in lb')
    expect(p).toContain('Answer in Deutsch')
  })

  it('asks for one self-contained interactive HTML report by default, fed from the summary tables only', () => {
    const p = exportPrompt({ lang: 'es' })
    expect(p).toContain('ONE self-contained, interactive HTML file')
    expect(p).toMatch(/No external libraries/)
    expect(p).toMatch(/Do NOT embed the sets table/)
    expect(p).toContain('Everything in the report is in Español')
    expect(exportPrompt({ report: 'text' })).not.toContain('HTML')
  })
})

describe('chart-ready tables', () => {
  it('sum each exercise per session: sets, top load, reps, best e1RM and RIR', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: [{ w: 60, r: 10, done: true, rir: 2 }, { w: 70, r: 6, done: true, rir: 1 }, { w: 20, r: 10, done: true, phase: 'warmup' }] }])])
    expect(exerciseSessionRows(S, all(S))).toEqual([{ date: '2026-09-10', micro: 1, exercise: expect.any(String), work_sets: 2, top_load: 70, total_reps: 16, best_e1rm: 84, rir_avg: 1.5 }])
  })

  it('count every microcycle\'s work sets by RIR step and by load zone', () => {
    const S = base([
      session('2026-09-01', [{ id: LIFT, sets: sets(60, 10) }]),                     // e1RM 80, no previous best
      session('2026-09-08', [{ id: LIFT, sets: [
        { w: 70, r: 5, done: true, rir: 0 },      // 88 %
        { w: 60, r: 5, done: true, rir: 2.5 },    // 75 %
        { w: 50, r: 5, done: true, rir: 6 },      // 63 %
        { w: 40, r: 5, done: true },              // 50 %, unrated
      ] }]),
    ])
    expect(effortRows(S, all(S))).toEqual([{
      micro: 1, rir_0: 1, rir_1: 0, rir_2: 1, rir_3: 0, rir_4plus: 1, unrated: 2,
      load_under_60: 1, load_60_75: 1, load_75_85: 1, load_85plus: 1, load_no_estimate: 1,
    }])
  })

  it('tag every set with its microcycle', () => {
    const S = base([session('2026-09-10', [{ id: LIFT, sets: sets(40, 10) }])])
    expect(setRows(S, all(S))[0].micro).toBe(1)
  })
})

describe('toCSV', () => {
  it('quotes commas, quotes and newlines and leaves missing values empty', () => {
    expect(toCSV(['a', 'b', 'c'], [{ a: 'Bench Press, Close Grip', b: 'say "hi"', c: null }, { a: 1, b: NaN }]))
      .toBe('a,b,c\n"Bench Press, Close Grip","say ""hi""",\n1,,')
  })
})

describe('setE1rm', () => {
  it('refuses above the rep cap and for cardio', () => {
    expect(setE1rm({ w: 40, r: 15, done: true }, { id: LIFT })).toBeNull()
    expect(setE1rm({ min: 20, speed: 8, done: true }, { id: LIFT })).toBeNull()
  })
})
