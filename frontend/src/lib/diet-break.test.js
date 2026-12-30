import { describe, expect, it } from 'vitest'
import { breakHint, breakOn, breakState, breakWithDeloads, breaksOf, cancelBreak, deficitDays, endBreak, planBreak, putOffBreak, unsettled } from './diet-break.js'
import { breakTargets, dayTargets } from './food-day.js'
import { measured, proposal } from './expenditure.js'
import { metricsOf } from './nutrition-metrics.js'
import { closeCycle } from './cycle-history.js'
import { exitDeload, forceDeloadNext, forceDeloadNow } from './mesocycle.js'
import { shiftDay } from './food-log.js'

const T0 = '2026-12-14'   // a Monday
const at = n => shiftDay(T0, n)
const lift = (n, deload) => ({ id: 'w' + n, d: at(n), start: Date.parse(at(n)), routineId: 'a', name: 'A', entries: [], ...(deload ? { deload: 0.4 } : {}) })
// Three sessions a microcycle, seven days long, the running one opened on T0.
const S = (more = {}, n = {}) => ({
  unit: 'kg', body: 'male', bodyweight: [{ d: at(-1), w: 80 }], dayPlan: {}, week: {}, foodLog: [], workouts: [],
  routines: [{ id: 'a', name: 'A', ex: [] }], cycleLog: [],
  program: { on: true, strategy: 'full-body', anchor: T0, cycleStart: T0, seq: ['a', 'rest', 'a', 'rest', 'a', 'rest', 'rest'] },
  nutrition: { sex: 'male', birthYear: 1990, heightCm: 178, activity: 'low', goal: 'lose', ...n }, ...more,
})
const days = b => b && [b.from, b.to]
const eat = (from, to, k = 2000) => { const l = []; for (let i = from; i <= to; i++) l.push({ id: 'e' + i, d: at(i), t: 1, m: 'lunch', n: 'x', k, p: 170, c: 200, f: 60 }); return l }

describe('the target of a break day', () => {
  it('is what is spent, with the protein and fat of the deficit', () => {
    const s = S({}, { breaks: [{ from: at(2), to: at(8) }] })
    const off = dayTargets(s, at(1), T0), on = dayTargets(s, at(2), T0)
    expect(off.k).toBeLessThan(off.tdee - 300)
    expect(Math.abs(on.k - on.tdee)).toBeLessThanOrEqual(5)
    expect([on.p, on.f]).toEqual([off.p, off.f])
    expect(on.c).toBeGreaterThan(off.c + 80)
    expect(dayTargets(s, at(8), T0).k).toBe(on.k)
    expect(dayTargets(s, at(9), T0).k).toBe(off.k)
  })
  it('keeps the protein chosen, and drops calories typed by hand for the deficit', () => {
    const s = S({}, { breaks: [{ from: T0, to: at(6) }], proteinPerKg: 2.5, kcalOverride: 1700 })
    expect(dayTargets(s, at(7), T0)).toMatchObject({ k: 1700, p: 200 })
    expect(dayTargets(s, T0, T0).p).toBe(200)
    expect(dayTargets(s, T0, T0).k).toBeGreaterThan(2200)
  })
  it('there is none without a deficit or without knowing what is spent', () => {
    const breaks = [{ from: T0, to: at(6) }]
    expect(dayTargets(S({}, { breaks, goal: 'gain' }), T0, T0)).toEqual(dayTargets(S({}, { goal: 'gain' }), T0, T0))
    expect(breakTargets(S({}, { birthYear: 2011 }), T0, T0)).toBe(null)                      // a minor
    expect(breakTargets(S({}, { heightCm: null, kcalOverride: 1800 }), T0, T0)).toBe(null)
    expect(dayTargets(S({}, { heightCm: null, kcalOverride: 1800, breaks }), T0, T0).k).toBe(1800)
  })
})

describe('with every deload', () => {
  const on = (more, n) => S(more, { breakDeload: at(-60), ...n })
  it('covers the days of the microcycle being deloaded, and nothing without the switch', () => {
    const s = on({ meso: { deloads: [0] } })
    expect(breaksOf(s, T0).map(days)).toEqual([[T0, at(6)]])
    expect(breaksOf(S({ meso: { deloads: [0] } }), T0)).toEqual([])
    expect(breaksOf(on({}), T0)).toEqual([])
  })
  it('runs on while its sessions slip, two weeks at most', () => {
    const s = on({ meso: { deloads: [0] }, workouts: [lift(0, true)] })
    expect(days(breakOn(s, at(9), at(9)))).toEqual([T0, at(9)])
    expect(breakOn(s, at(14), at(14))).toBe(null)
  })
  it('ends with its days once every session is done', () => {
    const s = on({ meso: { deloads: [0] }, workouts: [lift(0, true), lift(2, true), lift(4, true)] })
    expect(breaksOf(s, at(5)).map(days)).toEqual([[T0, at(6)]])
    expect(breakOn(s, at(7), at(7))).toBe(null)
  })
  it('brought in half-way, it starts after the last session at full load', () => {
    const s = on({ workouts: [lift(0)] })
    s.meso = forceDeloadNow(s)
    expect(breaksOf(s, at(1)).map(days)).toEqual([[at(1), at(6)]])
  })
  it('left early, it ends with the last session trained as a deload', () => {
    const s = on({ meso: { deloads: [0] }, workouts: [lift(0, true), lift(2, true)] })
    s.meso = exitDeload(s)
    expect(breaksOf(s, at(3)).map(days)).toEqual([[T0, at(2)]])
  })
  it('stays in the past when the microcycle is closed, and only from the day it was switched on', () => {
    const s = on({ meso: { deloads: [0] }, workouts: [lift(0, true), lift(2, true), lift(4, true)] })
    Object.assign(s, closeCycle(s, undefined, at(7)))
    expect(breaksOf(s, at(7)).map(days)).toEqual([[T0, at(6)]])
    s.nutrition.breakDeload = at(3)
    expect(breaksOf(s, at(7)).map(days)).toEqual([[at(3), at(6)]])
  })
})

describe('planning', () => {
  it('puts one on dates, over what it steps on, and takes it back', () => {
    const s = S()
    planBreak(s, at(10), 7); planBreak(s, at(30), 14); planBreak(s, at(12), 7)
    expect(s.nutrition.breaks).toEqual([{ from: at(12), to: at(18) }, { from: at(30), to: at(43) }])
    expect(days(breakState(s, T0).next)).toEqual([at(12), at(18)])
    cancelBreak(s, at(12))
    expect(days(breakState(s, T0).next)).toEqual([at(30), at(43)])
  })
  it('ended today, the days behind keep their target and those planned stay', () => {
    const s = S({}, { breaks: [{ from: at(-3), to: at(3) }, { from: at(30), to: at(36) }] })
    endBreak(s, T0)
    expect(s.nutrition.breaks).toEqual([{ from: at(-3), to: at(-1) }, { from: at(30), to: at(36) }])
    const first = S({}, { breaks: [{ from: T0, to: at(6) }] })
    endBreak(first, T0)
    expect(first.nutrition.breaks).toEqual([])
  })
  it('one that came with a deload can end before it, without losing the next ones', () => {
    const s = S({ meso: { deloads: [0] }, workouts: [lift(0, true), lift(2, true)] }, { breakDeload: at(-60) })
    endBreak(s, at(3))
    expect(breakOn(s, at(3), at(3))).toBe(null)
    expect(breakOn(s, at(5), at(5))).toBe(null)
    expect(days(breakOn(s, at(1), at(5)))).toEqual([T0, at(2)])
    s.workouts.push(lift(4, true))
    Object.assign(s, closeCycle(s, undefined, at(7)))
    s.meso = forceDeloadNow(s)
    expect(days(breakOn(s, at(8), at(8)))).toEqual([at(7), at(13)])
  })
  it('switched off, what was already eaten at maintenance stays so; switched on again, it counts from today', () => {
    const s = S({ meso: { deloads: [0] } }, { breakDeload: at(-60), breaks: [{ from: at(30), to: at(36) }] })
    breakWithDeloads(s, false, at(3))
    expect(breaksOf(s, at(3)).map(days)).toEqual([[T0, at(2)], [at(30), at(36)]])
    expect('breakDeload' in s.nutrition).toBe(false)
    breakWithDeloads(s, true, at(4))
    expect(breakOn(s, at(3), at(4))).toBe(null)
    expect(days(breakOn(s, at(4), at(4)))).toEqual([at(4), at(6)])
  })
})

describe('the suggestion', () => {
  const dieting = (from, more, n) => S({ foodLog: eat(from, -1), ...more }, { since: at(from), ...n })
  it('comes with a deload after three weeks of deficit', () => {
    const s = dieting(-22, { meso: { deloads: [0] } })
    expect(breakHint(s, T0)).toEqual({ kind: 'deload', next: false, weeks: 3 })
    expect(breakHint(dieting(-15, { meso: { deloads: [0] } }), T0)).toBe(null)
    const next = dieting(-30)
    next.meso = forceDeloadNext(next)
    expect(breakHint(next, T0)).toMatchObject({ kind: 'deload', next: true })
  })
  it('without a deload, after eight', () => {
    expect(breakHint(dieting(-40), T0)).toBe(null)
    expect(breakHint(dieting(-60), T0)).toEqual({ kind: 'alone', next: false, weeks: 8 })
  })
  it('the count starts over after a break, and stops with the diary', () => {
    expect(deficitDays(dieting(-60, {}, { breaks: [{ from: at(-20), to: at(-14) }] }), T0)).toBe(13)
    expect(deficitDays(S({ foodLog: eat(-80, -20) }), T0)).toBe(0)
  })
  it('keeps quiet when it is answered, planned, or there is no deficit', () => {
    const deload = { meso: { deloads: [0] } }
    const s = dieting(-60, deload)
    putOffBreak(s, T0)
    expect(breakHint(s, at(20))).toBe(null)
    expect(breakHint({ ...s, foodLog: eat(-60, 28) }, at(28))).not.toBe(null)
    expect(breakHint(dieting(-60, deload, { breakDeload: T0 }), T0)).toBe(null)
    expect(breakHint(dieting(-60, {}, { breaks: [{ from: at(9), to: at(15) }] }), T0)).toBe(null)
    expect(breakHint(dieting(-60, {}, { goal: 'keep' }), T0)).toBe(null)
    expect(breakHint(dieting(-60, {}, { birthYear: 2011 }), T0)).toBe(null)
  })
})

describe('what is read from the scale', () => {
  // 0.4 kg a week down at 2000 kcal; a break holds the weight and 1 kg of water, gone in a week.
  const run = (breaks, to) => {
    const bodyweight = [], foodLog = []
    let kg = 82
    for (let i = -45; i <= to; i++) {
      const on = breaks.some(b => at(i) >= b.from && at(i) <= b.to)
      const wet = breaks.some(b => at(i) >= shiftDay(b.from, 2) && at(i) <= shiftDay(b.to, 3))
      if (!on) kg -= 0.4 / 7
      bodyweight.push({ d: at(i), w: Math.round((kg + (wet ? 1 : 0)) * 100) / 100 })
      if (i < to) foodLog.push(...eat(i, i, on ? 2440 : 2000))
    }
    return S({ bodyweight, foodLog }, { breaks })
  }
  const breaks = [{ from: at(-14), to: at(-8) }]
  it('nothing during a break nor the week after', () => {
    expect(unsettled(breaks, at(-14)) && unsettled(breaks, at(-1))).toBe(true)
    expect(unsettled(breaks, at(-15)) || unsettled(breaks, T0)).toBe(false)
    expect(measured(run(breaks, -10), at(-10))).toMatchObject({ ok: false, why: 'break' })
    expect(proposal(run(breaks, -3), at(-3))).toBe(null)
    expect(metricsOf(run(breaks, -3), at(-3), ['pace'])[0]).toMatchObject({ state: 'none', why: 'break' })
  })
  it('the expenditure is measured from clean weeks only, and comes out right', () => {
    expect(measured(run(breaks, 6), at(6))).toMatchObject({ ok: false, why: 'days' })
    const m = measured(run(breaks, 14), at(14))
    expect(m).toMatchObject({ ok: true, days: 14 })
    expect(Math.abs(m.raw - 2440)).toBeLessThan(60)
  })
  it('the pace is that of the weeks around it, and slower is not judged as a fault', () => {
    const [p] = metricsOf(run(breaks, 4), at(4), ['pace'])
    expect(p.v).toBeGreaterThan(-0.55)      // −0.5 % a week in the deficit, −0.37 % with the break in
    expect(p.v).toBeLessThan(-0.3)
    const [slow] = metricsOf(run([{ from: at(-21), to: at(-8) }], 6), at(6), ['pace'])
    expect(['in', 'info']).toContain(slow.state)
  })
})
