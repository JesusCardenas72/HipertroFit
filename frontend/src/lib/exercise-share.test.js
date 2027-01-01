import { expect, it } from 'vitest'
import { buildExerciseBundle, exerciseHere, mergeExercise, parseExercise } from './exercise-share.js'
import { buildPlanBundle } from './plan-share.js'
import { readShared } from './shared-file.js'

const sent = b => readShared(JSON.stringify(b))
const mine = { id: 'c1', n: 'Sled drag', bp: 'upper legs', eq: 'sled', primaries: ['quadriceps'], credit: 'Someone, CC BY', custom: true }

it('sends a library exercise with the set-up of the routine, without its superset', () => {
  const r = sent(buildExerciseBundle({}, '0025', { id: '0025', sets: 4, reps: 8, weight: 60, sg: 'sgx', note: 'slow' }))
  expect(r).toEqual({ kind: 'exercise', bundle: { id: '0025', custom: null, cfg: { sets: 4, reps: 8, weight: 60, note: 'slow' } } })
  expect(exerciseHere({ customEx: [] }, r.bundle).id).toBe('0025')
  expect(sent(buildExerciseBundle({}, '0025')).bundle.cfg).toBeNull()
})

it('brings the user’s own exercise whole, and adds it once', () => {
  const { bundle } = sent(buildExerciseBundle({ customEx: [mine, { ...mine, id: 'c2', n: 'Other' }] }, 'c1'))
  const s = { customEx: [] }
  expect(exerciseHere(s, bundle)).toBeNull()
  const id = mergeExercise(s, bundle)
  expect(id).not.toBe('c1')
  expect(s.customEx).toEqual([{ ...mine, id }])
  expect(mergeExercise(s, bundle)).toBe(id)
  expect(s.customEx).toHaveLength(1)
})

it('refuses an exercise it does not know', () => {
  expect(() => sent({ hipertrofit_ex: 1, ex: { id: 'nope' } })).toThrow('library')
  expect(() => sent({ hipertrofit_ex: 1 })).toThrow('library')
  expect(() => sent({ hipertrofit_ex: 1, ex: { id: 'x' }, customEx: [{ id: 'x', n: 5 }] })).toThrow('library')
})

it('shares some routines without the week, and only the exercises they use', () => {
  const S = { week: { 1: 'a' }, customEx: [mine], routines: [{ id: 'a', name: 'A', ex: [{ id: 'c1', sets: 3 }] }, { id: 'b', name: 'B', ex: [{ id: '0025', sets: 3 }] }] }
  const b = buildPlanBundle(S, 'B', ['b'])
  expect([b.routines.map(r => r.name), b.week, b.customEx]).toEqual([['B'], {}, []])
  expect(buildPlanBundle(S, '').week).toEqual({ 1: 'a' })
})
