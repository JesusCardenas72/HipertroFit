import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import {
  exKey, sameEx, idsOf, isRepeat, ofGroup, setOfGroup, weightOf, oneOfEach, entryIn, linkExercise, perId,
  linkCustoms, registerExerciseLinks,
} from './exercise-links.js'
import { MOVEKIT_NEW, MOVEKIT_SHARED, REPEATED } from './movekit-data.js'
import { SOURCE_LINKS } from './exercise-source-links.js'
import { EXDB } from './exercises-data.js'
import { EXIDX, allExercises, registerCustom, matchExercise } from './exercises.js'
import { musclesOf } from './muscles.js'
import { isPattern } from './movement-patterns.js'
import { lastEntryFor, bestWeightFor, workSetCounts, buildSets } from './history.js'
import { best1RM, e1rmSeries } from './onerm.js'
import { sessionsFor } from './progression.js'
import { exerciseProgress } from './exercise-progress.js'
import { exerciseRecap } from './exercise-recap.js'
import { strengthExerciseRows } from './strength-exercises.js'
import { previousRoutineConfig, applyGlobals } from './exercise-defaults.js'
import { favoriteMap, favoriteCount, mainExercises, toggleFavorite } from './favorites.js'
import { _setLangState, _setExerciseNameOptions, exerciseNameFor, exerciseNameSearchText } from './i18n-core.js'
import esNames from '../exercise-names/movekit/es.js'
import { keyOf, oneHistory } from '../../../api/coach/core/exercise-links.js'

// The lat pulldown: the catalogue's, and one imported from RepDB.
const LAT = '0198'
const IMPORTED = { id: 'cimp', n: 'Lat Pulldown (RepDB)', bp: 'back', eq: 'cable', custom: true, src: 'repdb:lat-pulldown' }
const MINE = { id: 'cmine', n: 'Jalón', bp: 'back', eq: 'custom', custom: true }

const set = (w, r, rir) => ({ w, r, rir, done: true })
const session = (d, id, sets) => ({ id: 'w' + d, d, start: Date.parse(d + 'T18:00:00'), entries: [{ id, target: { sets: sets.length, reps: 10 }, sets }] })
const stateOf = () => ({
  unit: 'kg', routines: [], customEx: [IMPORTED, MINE], exWeights: {}, exDefaults: {}, exNotes: {},
  workouts: [
    session('2026-10-01', 'cimp', [set(50, 10, 2), set(50, 9, 1)]),
    session('2026-10-08', LAT, [set(55, 10, 2), set(55, 8, 0)]),
    session('2026-10-15', 'cimp', [set(57.5, 9, 1)]),
  ],
})
const register = (customs = [], links = {}) => { registerCustom(customs); registerExerciseLinks(links) }

beforeEach(() => register([IMPORTED, MINE]))
afterAll(() => { register(); _setLangState('en'); _setExerciseNameOptions() })

describe('which ids are one exercise', () => {
  it('ties an imported exercise to the catalogue one through its source', () => {
    expect(exKey('cimp')).toBe(LAT)
    expect(sameEx('cimp', LAT)).toBe(true)
    expect(idsOf('cimp')).toEqual(['cimp', LAT, '0150'])   // 0150 is the old catalogue's own repeat of it
    expect(idsOf(LAT)).toEqual(expect.arrayContaining([LAT, 'cimp']))
  })

  it('leaves an exercise written by hand on its own until the user says what it is', () => {
    expect(exKey('cmine')).toBe('cmine')
    register([IMPORTED, MINE], { cmine: LAT })
    expect(sameEx('cmine', 'cimp')).toBe(true)
    expect(idsOf(LAT)).toHaveLength(4)
  })

  it("lets the user's word undo what the tables say, and take it back", () => {
    const s = {}
    linkExercise(s, 'cimp', '')
    expect(s.exLinks).toEqual({ cimp: '' })
    register([IMPORTED, MINE], s.exLinks)
    expect(sameEx('cimp', LAT)).toBe(false)
    linkExercise(s, 'cimp', LAT)
    expect(s.exLinks).toEqual({})
  })

  it('names a circle of links the same from every side', () => {
    register([], { a: 'b', b: 'c', c: 'a', d: 'b' })
    expect(new Set(['a', 'b', 'c', 'd'].map(exKey))).toEqual(new Set(['a']))
  })

  it('never ties ids that mean nothing', () => {
    expect(sameEx(undefined, undefined)).toBe(true)
    expect(sameEx(undefined, LAT)).toBe(false)
    expect(exKey('no-such')).toBe('no-such')
  })
})

describe('one history, whichever database it was logged from', () => {
  it('answers the same from every id', () => {
    const S = stateOf()
    for (const id of [LAT, 'cimp']) {
      expect(lastEntryFor(S, id).d).toBe('2026-10-15')
      expect(bestWeightFor(S, id)).toBe(57.5)
      expect(e1rmSeries(S, id).map(p => p.d)).toEqual(['2026-10-01', '2026-10-08', '2026-10-15'])
      expect(sessionsFor(S, id)).toHaveLength(3)
      expect(exerciseProgress(S.workouts, id).points.map(p => p.y)).toEqual([50, 55, 57.5])
      expect(exerciseRecap(S, id).recent.map(r => r.set.rir)).toEqual([1, 2, 2])
      expect(workSetCounts(S)[id]).toBe(5)
    }
    expect(best1RM(S, LAT)).toEqual(best1RM(S, 'cimp'))
  })

  it('starts the next session from the last one, logged under the other id', () => {
    const S = stateOf()
    expect(buildSets(S, { id: LAT, sets: 1, reps: 10 })[0].w).toBe(57.5)
  })

  it('shows one strength row, under the id last used', () => {
    const rows = strengthExerciseRows(stateOf(), Date.parse('2026-10-16'))
    expect(rows.map(r => r.id)).toEqual(['cimp'])
  })

  it('keeps every session as it was logged', () => {
    const S = stateOf(), before = JSON.stringify(S.workouts)
    lastEntryFor(S, LAT); workSetCounts(S); strengthExerciseRows(S, Date.now())
    expect(JSON.stringify(S.workouts)).toBe(before)
  })

  it('goes back to two histories when the user keeps them apart', () => {
    register([IMPORTED, MINE], { cimp: '' })
    const S = stateOf()
    expect(sessionsFor(S, LAT)).toHaveLength(1)
    expect(sessionsFor(S, 'cimp')).toHaveLength(2)
  })

  it('reads and writes what is kept by exercise for the whole group', () => {
    const notes = { cimp: 'seat 4' }
    expect(ofGroup(notes, LAT)).toBe('seat 4')
    expect(setOfGroup({ ...notes }, LAT, 'seat 5')).toEqual({ [LAT]: 'seat 5', cimp: 'seat 5' })
    expect(setOfGroup({ ...notes }, LAT, undefined)).toEqual({})
    expect(weightOf({ exWeights: { [LAT]: { w: 55 }, cimp: { w: 57.5 } } }, LAT).w).toBe(57.5)
    expect(oneOfEach(['cimp', '0025', LAT])).toEqual(['cimp', '0025'])
    expect(perId({ [LAT]: 3 })).toEqual({ [LAT]: 3, '0150': 3, cimp: 3 })
    expect(entryIn({ entries: [{ id: LAT, a: 1 }, { id: 'cimp', a: 2 }] }, 'cimp').a).toBe(2)
    expect(applyGlobals({ cimp: { reps: 8 } }, LAT, { reps: 12 }, 'reps').cimp.reps).toBe(12)
  })

  it('finds its routine config and its favourite star from either id', () => {
    const S = { ...stateOf(), routines: [{ id: 'r1', ex: [{ id: 'cimp', sets: 4, reps: 9 }] }] }
    expect(previousRoutineConfig(S.routines, LAT).cfg).toEqual({ sets: 4, reps: 9 })
    expect(favoriteMap(S)[LAT]).toBeGreaterThan(0)
    expect(favoriteCount(S)).toBe(1)
    toggleFavorite(S, LAT)
    expect(favoriteCount(S)).toBe(0)
    toggleFavorite(S, 'cimp')
    expect(S.favOff).toEqual([])
  })
})

describe('the MoveKit catalogue', () => {
  const old = new Set(EXDB.map(e => e.id))

  it('has valid rows: unique ids, muscles and patterns the app knows', () => {
    const ids = MOVEKIT_NEW.map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    const bodyParts = new Set(EXDB.map(e => e.bp)), equipment = new Set(EXDB.map(e => e.eq))
    for (const e of MOVEKIT_NEW) {
      expect(e.id).toMatch(/^mk\d+$/)
      expect([e.id, bodyParts.has(e.bp), equipment.has(e.eq)]).toEqual([e.id, true, true])
      if (e.pattern) expect([e.id, isPattern(e.pattern)]).toEqual([e.id, true])
      if (e.bp !== 'cardio') expect([e.id, Object.keys(musclesOf(EXIDX[e.id])).length > 0]).toEqual([e.id, true])
    }
  })

  it('links only ids that exist, each old id to one exercise', () => {
    const shared = Object.entries(MOVEKIT_SHARED)
    const all = [...shared.flatMap(([, x]) => x.ids), ...REPEATED.flat()]
    expect(all.filter(id => !old.has(id))).toEqual([])
    expect(new Set(all).size).toBe(all.length)
    for (const [id, x] of shared) expect(x.ids[0]).toBe(id)
    expect(Object.entries(SOURCE_LINKS).filter(([, id]) => !EXIDX[id])).toEqual([])
  })

  it('comes first in the lists, without its repeats, which still resolve', () => {
    const list = allExercises({ customEx: [] })
    const first = MOVEKIT_NEW.length + Object.keys(MOVEKIT_SHARED).length
    expect(list.slice(0, first).every(e => e.slug)).toBe(true)
    expect(list.slice(first).some(e => e.slug)).toBe(false)
    expect(new Set(list.map(e => exKey(e.id))).size).toBe(list.length)
    expect(isRepeat('1372')).toBe(true)
    expect(EXIDX['1372']).toBeTruthy()
  })

  it('is what gets listed, with your own exercises and the others you have used', () => {
    const other = EXDB.find(e => !EXIDX[e.id].slug && !isRepeat(e.id)).id
    const ids = S => new Set(mainExercises(S).map(e => e.id))
    expect(ids({ customEx: [MINE] }).has('cmine')).toBe(true)
    expect(ids({}).has(other)).toBe(false)
    const S = { routines: [], workouts: [session('2026-10-01', other, [set(20, 10, 2)])], favOff: [other] }
    expect(ids(S).has(other)).toBe(true)
  })

  it('is found by its name, its aliases and the name the old catalogue had', () => {
    const ex = EXIDX['0043']
    expect(ex.was).toBe('barbell full squat')
    expect(matchExercise(ex, 'full squat')).toBe(true)
    expect(matchExercise(ex, ex.n)).toBe(true)
    for (const a of ex.al) expect(matchExercise(ex, a)).toBe(true)
  })

  it('has a Spanish name for every new exercise, which a rename overrides', () => {
    expect(MOVEKIT_NEW.filter(e => !esNames[e.id]?.n).map(e => e.id)).toEqual([])
    _setLangState('es', {}, null, { '0043': 'nombre antiguo' }, esNames)
    _setExerciseNameOptions('local', { 1372: 'Mis gemelos' })
    expect(exerciseNameFor(EXIDX['0043'])).toBe(esNames['0043'].n)
    expect(exerciseNameSearchText(EXIDX['0043'])).toContain('nombre antiguo')
    expect(exerciseNameFor(EXIDX['0108'])).toBe('Mis gemelos')
  })
})

describe('the Coach and the MCP server agree', () => {
  const cases = [{}, { cmine: LAT }, { cimp: '' }, { a: 'b', b: 'c', c: 'a' }, { '1372': '' }]
  it('names every group as the app does', () => {
    for (const exLinks of cases) {
      register([IMPORTED, MINE], exLinks)
      const key = keyOf({ customEx: [IMPORTED, MINE], exLinks })
      for (const id of [...Object.keys(EXIDX), 'a', 'b', 'c', 'no-such']) expect([id, key(id)]).toEqual([id, exKey(id)])
    }
  })

  it("puts an exercise's sessions under one id: the one asked about, the plan's or the last used", () => {
    const S = stateOf()
    const ids = s => s.workouts.flatMap(w => w.entries.map(e => e.id))
    expect(ids(oneHistory(S))).toEqual(['cimp', 'cimp', 'cimp'])
    expect(ids(oneHistory({ ...S, routines: [{ id: 'r', ex: [{ id: LAT }] }] }))).toEqual([LAT, LAT, LAT])
    expect(ids(oneHistory(S, [LAT]))).toEqual([LAT, LAT, LAT])
    const both = { ...S, routines: [{ id: 'r', ex: [{ id: LAT }, { id: 'cimp' }] }] }
    expect(oneHistory(both)).toBe(both)
    expect(ids(S)).toEqual(['cimp', LAT, 'cimp'])
  })
})
