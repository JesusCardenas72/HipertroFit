// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { finishWorkout, resumePausedWorkout } from './sheets.jsx'
import { EXDB } from './lib/exercises.js'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'

const clone = value => JSON.parse(JSON.stringify(value))
const id = EXDB[0].id

function install(doneFlags, extra = {}) {
  const S = clone(DEF)
  S.active = {
    id: 'finish-test', d: '2026-10-03', start: Date.now(), routineId: null,
    name: 'Finish test', bw: null, cur: 0,
    entries: [{ id, target: { mode: 'reps', sets: doneFlags.length, reps: 5, weight: 40 }, sets: doneFlags.map(done => ({ w: 40, r: 5, done })) }],
    ...extra,
  }
  useStore.setState({ S, user: null })
}

// Answer the "Finish early?" / "Nothing logged yet" confirmation with its confirm button.
function confirmTopSheet() {
  const sheet = useUI.getState().sheets.at(-1)
  sheet.render(sheet.close).props.onConfirm()
}

let endExercise
beforeEach(() => {
  localStorage.clear()
  endExercise = vi.fn()
  useUI.setState({ sheets: [], timer: null, work: null, endExercise })
})

// Cutting a session short ends it the way its last set would have: with the exercise-end sound.
describe('exercise-end sound when a workout is finished', () => {
  it('rings when the session is finished early', () => {
    install([true, false])
    finishWorkout()
    expect(endExercise).not.toHaveBeenCalled()   // not before the confirmation
    confirmTopSheet()
    expect(endExercise).toHaveBeenCalledOnce()
    expect(endExercise).toHaveBeenCalledWith(null)
    expect(useStore.getState().S.active).toBeNull()
  })

  it('rings when nothing was logged and it is finished anyway', () => {
    install([false, false])
    finishWorkout()
    confirmTopSheet()
    expect(endExercise).toHaveBeenCalledOnce()
  })

  it('does not ring again for a session its last set already finished', () => {
    install([true, true])
    finishWorkout()
    expect(endExercise).not.toHaveBeenCalled()
    expect(useStore.getState().S.active).toBeNull()
  })

  it('stays silent for a past workout being logged', () => {
    install([true, false], { backfill: { durationMin: 60, replaceId: null } })
    finishWorkout()
    confirmTopSheet()
    expect(endExercise).not.toHaveBeenCalled()
  })
})

// Cut short, a workout can be set aside instead: what was done counts and the rest waits.
describe('pausing instead of finishing early', () => {
  const ask = () => useUI.getState().sheets.at(-1).render(() => {}).props

  it('is offered first, and keeps the session waiting', () => {
    install([true, false])
    finishWorkout()
    ask().instead.onClick()
    const S = useStore.getState().S
    expect(S.active).toBeNull()
    expect(S.paused).toHaveLength(1)
    expect(S.workouts).toHaveLength(1)
    expect(endExercise).not.toHaveBeenCalled()
  })

  it('keeps in the final summary the records filed on pausing', () => {
    install([true, false])
    finishWorkout()
    ask().instead.onClick()
    resumePausedWorkout(useStore.getState().S.paused[0].id)
    useUI.setState({ sheets: [] })
    finishWorkout()
    confirmTopSheet()
    for (let i = 0; i < 2 && !ask().prs; i++) ask().then()   // past the muscle feedback
    expect(ask().prs).toEqual([id])
  })

  it('is not offered for a past workout, nor with nothing done', () => {
    install([true, false], { backfill: { durationMin: 60, replaceId: null } })
    finishWorkout()
    expect(ask().instead).toBeFalsy()
    install([false, false])
    finishWorkout()
    expect(ask().instead).toBeFalsy()
  })
})

// A session that changed its routine's plan asks, once filed, whether to keep that plan.
describe('replacing the routine with the session that was trained', () => {
  const other = EXDB[1].id
  function installRoutine(entries) {
    install([true])
    useStore.getState().update(s => {
      s.routines = [{ id: 'r1', name: 'Push', ex: [{ id, mode: 'reps', sets: 3, reps: 5, weight: 40 }] }]
      s.active.routineId = 'r1'
      s.active.entries = entries
    }, true)
  }
  const done = cfg => ({ id: cfg.id, target: { ...cfg }, sets: [{ w: 40, r: 5, done: true }] })
  // The prompt's buttons, found by their onClick in the element tree it renders.
  function buttons() {
    const sheet = useUI.getState().sheets.at(-1)
    const el = sheet.render(() => useUI.getState().closeSheet(sheet.id))
    const found = []
    const walk = node => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node || typeof node !== 'object') return
      if (node.props?.onClick) found.push(node.props.onClick)
      walk(node.props?.children)
    }
    walk(el.type(el.props))
    return found
  }

  it('does not ask when the plan was kept', () => {
    installRoutine([done({ id, mode: 'reps', sets: 3, reps: 5, weight: 40 })])
    finishWorkout()
    expect(useUI.getState().sheets).toHaveLength(1)
    expect(useStore.getState().S.routines[0].ex).toHaveLength(1)
  })

  it('replaces the routine on yes, and leaves it on no', () => {
    const added = { id: other, mode: 'reps', sets: 2, reps: 12 }
    installRoutine([done({ id, mode: 'reps', sets: 3, reps: 5, weight: 40 }), done(added)])
    finishWorkout()
    buttons()[1]()   // keep
    expect(useStore.getState().S.routines[0].ex.map(e => e.id)).toEqual([id])
    expect(useUI.getState().sheets).toHaveLength(1)   // on to the summary

    installRoutine([done({ id, mode: 'reps', sets: 3, reps: 5, weight: 40 }), done(added)])
    useUI.setState({ sheets: [] })
    finishWorkout()
    buttons()[0]()   // replace
    expect(useStore.getState().S.routines[0].ex).toEqual([{ id, mode: 'reps', sets: 3, reps: 5, weight: 40 }, added])
  })
})
