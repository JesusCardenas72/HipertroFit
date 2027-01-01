import { describe, expect, it } from 'vitest'
import { compareMarks, exerciseMarks, markLabel, markLevels } from './exercise-marks.js'

const set = (w, r, rir, extra = {}) => ({ w, r, ...(rir == null ? {} : { rir }), done: true, ...extra })
const day = (n, sets, extra = {}, id = 'x') => ({ id: 'w' + n, d: `2026-08-${String(n).padStart(2, '0')}`, entries: [{ id, sets }], ...extra })
const three = (w, r, rir) => [set(w, r, rir), set(w, r, rir), set(w, r, rir)]
const text = m => { const l = markLabel(m, 'x'); return [l.text, l.effort].filter(Boolean).join(' ') }
const read = workouts => exerciseMarks({ workouts }, 'x', { mode: 'reps' })
const tones = workouts => read(workouts).map(m => m.tone).reverse()

describe('exerciseMarks', () => {
  it('sums a session up as sets × weight × reps and its effort, newest first', () => {
    expect(read([day(1, three(77.5, 8, 2)), day(3, three(80, 8, 2))]).map(text)).toEqual(['3×80×8 R2', '3×77.5×8 R2'])
  })
  it('gives the range of reps and the hardest effort when the sets differ', () => {
    expect(text(read([day(1, [set(80, 10, 3), set(80, 9, 2), set(80, 8, 1)])])[0])).toBe('3×80×8–10 R1')
  })
  it('never counts a lighter set as one at the top weight', () => {
    expect(text(read([day(1, [set(80, 8), set(90, 6), set(100, 5)])])[0])).toBe('1×100×5 +2')
  })
  it('leaves out warm-ups, sets not done and days without the exercise', () => {
    const marks = read([day(1, [set(40, 10, null, { warmup: true }), set(40, 10, null, { phase: 'warmup' }), set(80, 8), set(80, 8, null, { done: false })]),
      day(2, three(50, 5), {}, 'other')])
    expect(marks.map(text)).toEqual(['1×80×8'])
  })
  it('leaves out the session being trained', () => {
    const S = { workouts: [day(1, three(80, 8)), day(2, three(90, 8))], active: { id: 'w2', entries: [] } }
    expect(exerciseMarks(S, 'x', { mode: 'reps' })).toHaveLength(1)
  })
  it('reads the overload from the weight, then the reps, then the effort', () => {
    expect(tones([day(1, three(80, 8, 2)), day(2, three(82.5, 6, 2)), day(3, three(82.5, 7, 2)), day(4, three(82.5, 7, 3)),
      day(5, three(82.5, 7, 3)), day(6, three(82.5, 6, 3)), day(7, three(80, 12, 3))]))
      .toEqual(['first', 'up', 'up', 'up', 'same', 'down', 'down'])
  })
  it('sees one more rep in a single set, and ignores an effort only one session logged', () => {
    expect(tones([day(1, [set(80, 10), set(80, 9), set(80, 8)]), day(2, [set(80, 10), set(80, 10), set(80, 8)]), day(3, [set(80, 10, 1), set(80, 10, 1), set(80, 8, 1)])]))
      .toEqual(['first', 'up', 'same'])
  })
  it('sets a deload apart and measures the next session against the one before it', () => {
    expect(tones([day(1, three(80, 8)), day(2, three(60, 8), { deload: 0.25 }), day(3, three(80, 8))])).toEqual(['first', 'deload', 'same'])
  })
  it('reads timed holds and cardio in their own terms', () => {
    const hold = s => exerciseMarks({ workouts: s }, 'x', { mode: 'time' })
    const held = hold([day(1, [{ sec: 40, done: true }, { sec: 45, done: true }]), day(2, [{ sec: 50, done: true }, { sec: 50, done: true }])])
    expect(held.map(text)).toEqual(['2×0:50', '2×0:40–0:45'])
    expect(held[0].tone).toBe('up')
    const run = exerciseMarks({ workouts: [day(1, [{ min: 20, speed: 8.5, done: true }])] }, 'x', { mode: 'cardio' })
    expect(text(run[0])).toBe('20 min · 8.5')
  })
  it('writes a bodyweight set without a weight, and the belt as an addition', () => {
    const bw = w => ({ id: 'w', d: '2026-08-01', entries: [{ id: 'x', target: { bodyweight: true }, sets: three(w, 9, 1) }] })
    expect(text(read([bw(0)])[0])).toBe('3×9 R1')
    expect(text(read([bw(10)])[0])).toBe('3×+10×9 R1')
  })
  it('has nothing to say without history', () => {
    expect(exerciseMarks({ workouts: [] }, 'x')).toEqual([])
    expect(exerciseMarks({}, 'x')).toEqual([])
  })
})

describe('markLevels', () => {
  it('ranks the sessions shown from the weakest to the strongest', () => {
    const marks = read([day(1, three(80, 8)), day(2, three(80, 9)), day(3, three(60, 8)), day(4, three(82.5, 8))])
    expect(markLevels(marks)).toEqual([1, 0, 2 / 3, 1 / 3])
  })
  it('stands them all at half height when none went over another', () => {
    expect(markLevels(read([day(1, three(80, 8)), day(2, three(80, 8))]))).toEqual([0.5, 0.5])
    expect(markLevels([])).toEqual([])
  })
  it('agrees with the order the tones come from', () => {
    const [b, a] = read([day(1, three(80, 8, 1)), day(2, three(80, 8, 2))])
    expect(compareMarks(b, a)).toBeGreaterThan(0)
  })
})
