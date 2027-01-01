import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout from './Workout.jsx'

const mocks = vi.hoisted(() => {
  const state = {
    S: null,
    timer: null,
    work: null,
    startRest: vi.fn(),
    stopRest: null,
    stopWork: null,
    confirmSheet: vi.fn(),
    topWeightSheet: vi.fn(),
    workoutCompleteSheet: vi.fn(),
    exercisePicker: vi.fn(),
    exConfigSheet: vi.fn(),
    toast: vi.fn(),
    scrollCalls: [],
    swapActiveWorkoutExercise: vi.fn(),
    pauseWorkout: vi.fn(),
    sheet: null,
  }
  state.openSheet = vi.fn((render, opts) => { state.sheet = { render, opts }; return { close: vi.fn() } })
  state.stopRest = vi.fn(() => { state.timer = null })
  state.stopWork = vi.fn(() => { state.work = null })
  // As the real one does with sound off: the rest between exercises starts as the sound would.
  state.endExercise = vi.fn((sec, idx) => { if (sec != null) state.startRest(sec, idx, 'exercise') })
  state.storeSnapshot = () => ({
    S: state.S,
    user: null,
    update: mut => {
      const next = structuredClone(state.S)
      mut(next)
      state.S = next
    },
  })
  state.uiSnapshot = () => ({
    timer: state.timer,
    work: state.work,
    startRest: state.startRest,
    endExercise: state.endExercise,
    stopRest: state.stopRest,
    stopWork: state.stopWork,
    shiftRestOwner: vi.fn(),
    startWork: vi.fn(),
    toast: state.toast,
    sheets: state.sheets || [],
    openSheet: state.openSheet,
    resumeId: state.resumeId || 0,
    resumePending: !!state.resumePending,
  })
  return state
})

vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector(mocks.storeSnapshot())
  useStore.getState = mocks.storeSnapshot
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const useUI = selector => selector ? selector(mocks.uiSnapshot()) : mocks.uiSnapshot()
  useUI.getState = mocks.uiSnapshot
  useUI.setState = patch => { Object.assign(mocks, patch) }
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
vi.mock('../sheets.jsx', () => ({
  startFlow: vi.fn(),
  exercisePicker: mocks.exercisePicker,
  exConfigSheet: mocks.exConfigSheet,
  exerciseDetailSheet: vi.fn(),
  topWeightSheet: mocks.topWeightSheet,
  finishWorkout: vi.fn(),
  workoutCompleteSheet: mocks.workoutCompleteSheet,
  confirmSheet: mocks.confirmSheet,
  swapActiveWorkoutExercise: mocks.swapActiveWorkoutExercise,
  // Both note sheets belong here even though the tests never open one: Workout.jsx reads
  // sessionNoteSheet during render, so a missing export is a render crash, not a no-op.
  exerciseNoteSheet: vi.fn(),
  sessionNoteSheet: vi.fn(),
  pauseWorkout: mocks.pauseWorkout,
  resumePausedWorkout: vi.fn(),
  discardPausedWorkout: vi.fn(),
}))
vi.mock('../components/Media.jsx', () => ({ default: () => null, Thumb: () => null }))
// api.js reads navigator.userAgent at module scope. This file installs its own DOM inside the
// tests rather than declaring a vitest environment, so it must not depend on an ambient one.
vi.mock('../lib/api.js', () => ({
  api: vi.fn(() => Promise.resolve({})),
  IS_APPLE: false, IS_ANDROID: false, BIO: 'biometrics',
}))

let dom
let root
let container

function exercise(id, sets, extra = {}) {
  return {
    id,
    target: { mode: 'reps', reps: 5, weight: 60, bodyweight: false },
    sets: sets.map(done => ({ w: 60, r: 5, done })),
    ...extra,
  }
}

function workout(entries, cur = 0, overrides = {}) {
  const { active: activeOverrides = {}, ...stateOverrides } = overrides
  return {
    unit: 'kg', restSec: 90, sound: false, effort: 'none', gifSize: 'full',
    workouts: [], exWeights: {}, routines: [],
    active: { id: 'active', name: 'Test workout', start: Date.now(), cur, entries, ...activeOverrides },
    ...stateOverrides,
  }
}

function installDom() {
  const parsed = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  dom = parsed.window
  globalThis.window = dom
  globalThis.document = dom.document
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
  for (const key of ['HTMLElement', 'Node', 'Element', 'Event', 'Blob']) globalThis[key] = dom[key]
  dom.Element.prototype.scrollIntoView = vi.fn(function (options) {
    mocks.scrollCalls.push({ node: this, options })
  })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.getElementById('root')
  root = createRoot(container)
}

async function mount(entries, cur = 0, overrides = {}) {
  mocks.S = workout(entries, cur, overrides)
  installDom()
  await act(async () => { root.render(React.createElement(Workout)) })
}

async function unmount() {
  if (!root) return
  await act(async () => { root.unmount() })
  root = null
  container = null
  dom = null
}

// Indexes the checkboxes that are *on screen*. The workout shows one set at a time (a superset
// round shows its linked sets together), so that is one checkbox per exercise of the current
// unit — not one per set of the session.
async function toggleSet(index) {
  const checkbox = container.querySelectorAll('[role="checkbox"]')[index]
  expect(checkbox).toBeTruthy()
  await act(async () => { checkbox.dispatchEvent(new dom.Event('click', { bubbles: true })) })
}

// Every set of the exercise is on the card, so counting checkboxes down the screen no longer
// says which set was ticked. The rows carry the entry and the set they are, which does.
async function toggleSetOf(entryIdx, setIdx) {
  const row = container.querySelector('[data-swipe-row="' + entryIdx + '"][data-swipe-set="' + setIdx + '"]')
  expect(row).toBeTruthy()
  const checkbox = row.querySelector('[role="checkbox"]')
  expect(checkbox).toBeTruthy()
  await act(async () => { checkbox.dispatchEvent(new dom.Event('click', { bubbles: true })) })
}

async function pressProgression(index = 0) {
  // The rule's settings open from the gear in the exercise's tools (the chart is the progress
  // curve), which show once the exercise's header is opened.
  const pick = () => container.querySelectorAll('button[aria-label="Open progression settings"]')[index]
  if (!pick()) {
    for (const head of container.querySelectorAll('[aria-expanded="false"]')) {
      await act(async () => { head.dispatchEvent(new dom.Event('click', { bubbles: true })) })
      if (pick()) break
    }
  }
  const button = pick()
  expect(button).toBeTruthy()
  await act(async () => { button.dispatchEvent(new dom.Event('click', { bubbles: true })) })
  return button
}

async function requestDiscard() {
  const press = async button => {
    expect(button).toBeTruthy()
    await act(async () => { button.dispatchEvent(new dom.Event('click', { bubbles: true })) })
  }
  // Behind the header's "⋯", in its menu.
  await press(container.querySelector('button[aria-label="Workout options"]'))
  const host = document.body.appendChild(document.createElement('div'))
  const menu = createRoot(host)
  await act(async () => { menu.render(mocks.sheet.render(() => {})) })
  await press([...host.querySelectorAll('button')].find(b => b.textContent === 'Discard workout'))
  await act(async () => { menu.unmount() })
  host.remove()
}

async function rerender() {
  await act(async () => { root.render(React.createElement(Workout)) })
}

async function addExerciseThroughSheets(ex = { id: 'added-exercise' }, cfg = { mode: 'reps', sets: 1, reps: 5, weight: 0 }) {
  const addButton = [...container.querySelectorAll('button')]
    .find(button => button.textContent.trim() === 'Add exercise')
  expect(addButton).toBeTruthy()
  await act(async () => { addButton.dispatchEvent(new dom.Event('click', { bubbles: true })) })

  const pickerCall = mocks.exercisePicker.mock.calls.at(-1)
  expect(pickerCall?.[0]).toEqual(expect.any(Function))
  await act(async () => { pickerCall[0](ex) })

  const configCall = mocks.exConfigSheet.mock.calls.at(-1)
  expect(configCall?.[2]).toEqual(expect.any(Function))
  await act(async () => { configCall[2](cfg) })
}

async function rerenderAt(cur) {
  mocks.S.active.cur = cur
  await act(async () => { root.render(React.createElement(Workout)) })
}

// The centring scroll waits a beat (see Workout.jsx) so a closing sheet cannot cut it short.
const settleScroll = () => act(async () => { await new Promise(r => setTimeout(r, 400)) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.timer = null
  mocks.work = null
  mocks.sheets = []
  mocks.resumeId = 0
  mocks.resumePending = false
  mocks.scrollCalls.length = 0
})

afterEach(async () => {
  await unmount()
})

describe('Workout set completion flow', () => {
  it('starts rest after a non-final ordinary set, but stops rest without restarting it on the final set', async () => {
    await mount([exercise('plain-bench', [false, false, false])])
    await toggleSet(0)

    expect(mocks.startRest).toHaveBeenCalledOnce()
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
    expect(mocks.stopRest).not.toHaveBeenCalled()

    await unmount()
    vi.clearAllMocks()
    await mount([exercise('plain-treadmill', [false], {
      target: { mode: 'cardio', min: 20, speed: 8 },
    })])
    await toggleSet(0)

    expect(mocks.stopRest).toHaveBeenCalledOnce()
    expect(mocks.startRest).not.toHaveBeenCalled()
  })

  // The closing set of an exercise rings the exercise-end sound, and the rest between exercises
  // comes with it; the session's last set rings it too, with no rest after.
  it('rings the exercise-end sound on the closing set only, with the rest between exercises', async () => {
    await mount([
      exercise('current', [false, false], { asked: true }),
      exercise('next', [false]),
    ], 0, { restExSec: 180 })
    await toggleSetOf(0, 0)
    expect(mocks.endExercise).not.toHaveBeenCalled()
    await rerender()
    await toggleSetOf(0, 1)
    expect(mocks.endExercise).toHaveBeenCalledOnce()
    expect(mocks.endExercise).toHaveBeenCalledWith(180, 0)
  })

  it('rings it on the last set of the session too, with no rest after', async () => {
    await mount([exercise('only', [true, false], { asked: true })])
    await toggleSetOf(0, 1)
    expect(mocks.endExercise).toHaveBeenCalledOnce()
    expect(mocks.endExercise).toHaveBeenCalledWith(null, 0)
    expect(mocks.startRest).not.toHaveBeenCalled()
  })

  it('rings it when the last round of a superset is done, not between rounds', async () => {
    await mount([
      exercise('a', [true, false], { asked: true, sg: 'g' }),
      exercise('b', [true, false], { asked: true, sg: 'g' }),
      exercise('next', [false]),
    ])
    await toggleSetOf(0, 1)
    expect(mocks.endExercise).not.toHaveBeenCalled()
    await rerender()
    await toggleSetOf(1, 1)
    expect(mocks.endExercise).toHaveBeenCalledOnce()
    expect(mocks.endExercise).toHaveBeenCalledWith(90, 1)
  })

  it('a re-check of finished work does not ring it again', async () => {
    await mount([
      exercise('current', [true, true], { asked: true }),
      exercise('next', [false]),
    ])
    await toggleSetOf(0, 1)
    await rerender()
    await toggleSetOf(0, 1)
    expect(mocks.endExercise).not.toHaveBeenCalled()
  })

  // A warm-up is the next set, not the recovery: finishing an exercise owes its rest whatever
  // the next one opens with. (Skipping it there lost the rest on most changes of exercise.)
  it.each(['warmup', 'warm-up', 'warm_up'])(
    'still starts the rest between exercises when the next one opens with a %s row',
    async phase => {
      await mount([
        exercise('current', [false], { asked: true }),
        exercise('next', [false, false], {
          asked: true,
          sets: [
            { w: 30, r: 5, done: false, phase },
            { w: 60, r: 5, done: false },
          ],
        }),
      ])

      await toggleSet(0)

      expect(mocks.S.active.cur).toBe(1)
      expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), 'exercise')
    },
  )

  it('still starts the rest between exercises when a completed superset advances to a warm-up', async () => {
    await mount([
      exercise('superset-a', [true], { sg: 'group', asked: true }),
      exercise('superset-b', [false], { sg: 'group', asked: true }),
      exercise('next', [false, false], {
        asked: true,
        sets: [
          { w: 30, r: 5, done: false, phase: 'warmup' },
          { w: 60, r: 5, done: false },
        ],
      }),
    ], 1)

    await toggleSet(1)

    expect(mocks.S.active.cur).toBe(2)
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), 'exercise')
  })

  // A warm-up set rests on its own clock (Settings ▸ Warm-up rest), none by default — never the
  // work sets' 90 s — and the work sets after it keep theirs.
  it('times the rest after a warm-up set with the warm-up rest', async () => {
    const warmed = () => exercise('warmed', [], {
      asked: true,
      sets: [
        { w: 20, r: 5, done: false, phase: 'warmup' },
        { w: 60, r: 5, done: false },
        { w: 60, r: 5, done: false },
      ],
    })
    await mount([warmed()])
    await toggleSetOf(0, 0)
    expect(mocks.startRest).toHaveBeenCalledWith(0, 0, 'sets')
    await rerender()
    await toggleSetOf(0, 1)
    expect(mocks.startRest).toHaveBeenLastCalledWith(90, 0, 'sets')

    await unmount()
    vi.clearAllMocks()
    await mount([warmed()], 0, { warmupRestSec: 30 })
    await toggleSetOf(0, 0)
    expect(mocks.startRest).toHaveBeenCalledWith(30, 0, 'sets')
  })

  it('keeps a superset on its warm-ups before handing over to the linked work sets', async () => {
    await mount([
      exercise('warmed', [false, false, false, false], {
        sg: 'group', asked: true,
        sets: [
          { w: 20, r: 5, done: false, phase: 'warmup' },
          { w: 40, r: 5, done: false, phase: 'warmup' },
          { w: 60, r: 5, done: false },
          { w: 60, r: 5, done: false },
        ],
      }),
      exercise('cold', [false, false], { sg: 'group', asked: true }),
    ], 0)

    // A warm-up never jumps to the other member's work set.
    await toggleSetOf(0, 0)
    expect(mocks.S.active.cur).toBe(0)
    await rerender()
    // The last warm-up hands over to the work phase, starting from the group's first member.
    await toggleSetOf(0, 1)
    expect(mocks.S.active.cur).toBe(0)
    await rerender()
    // From there the ordinary alternation applies.
    await toggleSetOf(0, 2)
    expect(mocks.S.active.cur).toBe(1)
  })

  it('still starts the rest before a warm-up while top-weight confirmation owns navigation', async () => {
    await mount([
      exercise('current-loaded', [false]),
      exercise('next', [false, false], {
        asked: true,
        sets: [
          { w: 30, r: 5, done: false, phase: 'warmup' },
          { w: 60, r: 5, done: false },
        ],
      }),
    ])

    await toggleSet(0)

    expect(mocks.topWeightSheet).toHaveBeenCalledWith(0)
    expect(mocks.S.active.cur).toBe(0)
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), 'exercise')
  })

  it('re-checking a completed unit before a warm-up still owes the rest it had not given', async () => {
    await mount([
      exercise('current', [true], { asked: true }),
      exercise('next', [false, false], {
        asked: true,
        sets: [
          { w: 30, r: 5, done: false, phase: 'warmup' },
          { w: 60, r: 5, done: false },
        ],
      }),
    ])

    await toggleSet(0)
    await rerender()
    await toggleSet(0)

    expect(mocks.S.active.cur).toBe(0)
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), 'exercise')
  })

  it('leaves a completed superset selected while its top-weight sheet owns the advance choice', async () => {
    const group = 'superset-1'
    await mount([
      exercise('superset-a', [true, true, true], { sg: group, asked: true }),
      exercise('superset-b', [true, true, false], { sg: group }),
      exercise('next-exercise', [false, false, false]),
    ], 1)
    // The one set of the group still to do: superset-a's third is done, superset-b's is not.
    await toggleSetOf(1, 2)

    expect(mocks.topWeightSheet).toHaveBeenCalledWith(1)
    expect(mocks.S.active.cur).toBe(1)
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
  })

  // Rest between exercises (lib/rest-between.js): once an exercise is finished and another one
  // follows, the break takes the workout's choice, else the Settings one, else the set rest.
  describe('rest between exercises', () => {
    it('uses the Settings time after the closing set of an exercise', async () => {
      await mount([
        exercise('current', [true, true, false], { asked: true }),
        exercise('next', [false, false]),
      ], 0, { restExSec: 180 })
      await toggleSetOf(0, 2)
      expect(mocks.S.active.cur).toBe(1)
      expect(mocks.startRest).toHaveBeenCalledWith(180, expect.any(Number), expect.any(String))
    })

    it('leaves the rest between two sets of the same exercise alone', async () => {
      await mount([
        exercise('current', [false, false, false], { asked: true }),
        exercise('next', [false, false]),
      ], 0, { restExSec: 180 })
      await toggleSet(0)
      expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
    })

    it('lets the running workout override Settings', async () => {
      await mount([
        exercise('current', [false], { asked: true }),
        exercise('next', [false]),
      ], 0, { restExSec: 180, active: { restExSec: 45 } })
      await toggleSet(0)
      expect(mocks.startRest).toHaveBeenCalledWith(45, expect.any(Number), expect.any(String))
    })

    it('lets a single exercise override the workout and Settings', async () => {
      await mount([
        exercise('current', [false], { asked: true, restExSec: 300 }),
        exercise('next', [false]),
      ], 0, { restExSec: 180, active: { restExSec: 45 } })
      await toggleSet(0)
      expect(mocks.startRest).toHaveBeenCalledWith(300, expect.any(Number), expect.any(String))
    })

    it('goes back to the between-sets rest when the workout chooses it over a Settings time', async () => {
      await mount([
        exercise('current', [false], { asked: true }),
        exercise('next', [false]),
      ], 0, { restExSec: 180, active: { restExSec: 'sets' } })
      await toggleSet(0)
      expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
    })

    it('applies when a superset is finished, but not between its rounds', async () => {
      await mount([
        exercise('superset-a', [true, true], { sg: 'g', asked: true }),
        exercise('superset-b', [true, false], { sg: 'g', asked: true }),
        exercise('next-exercise', [false]),
      ], 1, { restExSec: 200 })
      await toggleSetOf(1, 1)
      expect(mocks.S.active.cur).toBe(2)
      expect(mocks.startRest).toHaveBeenCalledWith(200, expect.any(Number), expect.any(String))

      await unmount()
      vi.clearAllMocks()
      await mount([
        exercise('superset-a', [true, false], { sg: 'g', asked: true }),
        exercise('superset-b', [false, false], { sg: 'g', asked: true }),
        exercise('next-exercise', [false]),
      ], 1, { restExSec: 200 })
      await toggleSetOf(1, 0)
      expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
    })

    it('shows the rests chip in every live session, lit once the session has changed a rest', async () => {
      await mount([exercise('a', [false]), exercise('b', [false])], 0, { restExSec: 120 })
      const chip = () => container.querySelector('[data-testid="rest-ex"]')
      expect(chip().textContent).toBe('Rests')
      expect(chip().className).toContain('plain')

      await unmount()
      await mount([exercise('only', [false])], 0, { active: { restSec: 60 } })
      expect(chip().textContent).toBe('Rests')
      expect(chip().className).not.toContain('plain')

      await unmount()
      await mount([exercise('only', [false])], 0, { active: { backfill: { durationMin: 60 } } })
      expect(chip()).toBe(null)
    })

    // Re-checking the closing set while the rest from the set before it is still counting: that
    // between-sets rest must not run out first and then add the between-exercises one on top.
    it('replaces a running between-sets rest when the closing set is re-checked', async () => {
      await mount([
        exercise('current', [true, true, true], { asked: true }),
        exercise('next', [false]),
      ], 0, { restExSec: 180 })
      mocks.timer = { left: 40, total: 90, endsAt: Date.now() + 40_000, forIdx: 0, kind: 'sets' }
      await toggleSetOf(0, 2)   // uncheck
      await rerender()
      await toggleSetOf(0, 2)   // check again
      expect(mocks.startRest).toHaveBeenCalledOnce()
      expect(mocks.startRest).toHaveBeenCalledWith(180, expect.any(Number), 'exercise')
    })

    it('leaves a running rest alone on a re-check when there is no separate time', async () => {
      await mount([
        exercise('current', [true, true, true], { asked: true }),
        exercise('next', [false]),
      ])
      mocks.timer = { left: 40, total: 90, endsAt: Date.now() + 40_000, forIdx: 0, kind: 'sets' }
      await toggleSetOf(0, 2)
      await rerender()
      await toggleSetOf(0, 2)
      expect(mocks.startRest).not.toHaveBeenCalled()
    })

    it('does not restart a between-exercises rest that is already counting', async () => {
      await mount([
        exercise('current', [true, true, true], { asked: true }),
        exercise('next', [false]),
      ], 0, { restExSec: 180 })
      mocks.timer = { left: 100, total: 180, endsAt: Date.now() + 100_000, forIdx: 0, kind: 'exercise' }
      await toggleSetOf(0, 2)
      await rerender()
      await toggleSetOf(0, 2)
      expect(mocks.startRest).not.toHaveBeenCalled()
    })

    it('tags the closing-set rest as between exercises and the others as between sets', async () => {
      await mount([
        exercise('current', [false, false], { asked: true }),
        exercise('next', [false]),
      ], 0, { restExSec: 180 })
      await toggleSetOf(0, 0)
      expect(mocks.startRest).toHaveBeenLastCalledWith(90, expect.any(Number), 'sets')
      await rerender()
      await toggleSetOf(0, 1)
      expect(mocks.startRest).toHaveBeenCalledTimes(2)
      expect(mocks.startRest).toHaveBeenLastCalledWith(180, expect.any(Number), 'exercise')
    })
  })

  it('skips completed intervening units and selects the next unfinished superset as one unit', async () => {
    await mount([
      exercise('current-hold', [false], { asked: true, target: { mode: 'time', sec: 30, weight: 0 } }),
      exercise('already-done', [true], { asked: true }),
      exercise('pending-a', [false], { sg: 'pending-group' }),
      exercise('pending-b', [false], { sg: 'pending-group' }),
    ])

    await toggleSet(0)

    expect(mocks.S.active.cur).toBe(2)
    expect(mocks.workoutCompleteSheet).not.toHaveBeenCalled()
    expect(mocks.toast).toHaveBeenCalledWith('Hold logged')
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
  })

  it('wraps to earlier unfinished work instead of showing a false completion prompt', async () => {
    await mount([
      exercise('pending-earlier', [false], { asked: true }),
      exercise('current-hold', [false], { asked: true, target: { mode: 'time', sec: 30, weight: 0 } }),
    ], 1)

    await toggleSet(0)

    expect(mocks.S.active.cur).toBe(0)
    expect(mocks.workoutCompleteSheet).not.toHaveBeenCalled()
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
  })

  it('keeps top-weight confirmation in control without declaring completion while work remains', async () => {
    await mount([
      exercise('current-loaded', [false]),
      exercise('pending', [false], { asked: true }),
    ])

    await toggleSet(0)

    expect(mocks.topWeightSheet).toHaveBeenCalledWith(0)
    expect(mocks.workoutCompleteSheet).not.toHaveBeenCalled()
    expect(mocks.S.active.cur).toBe(0)
  })

  it('shows workout completion only when no unfinished unit remains', async () => {
    await mount([
      exercise('already-done', [true], { asked: true }),
      exercise('final-hold', [false], { asked: true, target: { mode: 'time', sec: 30, weight: 0 } }),
    ], 1)

    await toggleSet(0)

    expect(mocks.workoutCompleteSheet).toHaveBeenCalledOnce()
    expect(mocks.startRest).not.toHaveBeenCalled()
  })
})

describe('Workout add exercise flow', () => {
  it.each([
    ['freestyle', {}],
    ['planned', {
      active: { routineId: 'routine-1' },
      routines: [{ id: 'routine-1', ex: [] }],
    }],
  ])('inserts after the current unit and continues to pending work in a %s session', async (_label, overrides) => {
    await mount([
      exercise('current', [true], { asked: true }),
      exercise('pending', [false], { asked: true }),
    ], 0, overrides)

    await addExerciseThroughSheets(
      { id: 'inserted' },
      { mode: 'time', sets: 1, sec: 30, weight: 0 },
    )

    expect(mocks.S.active.entries.map(entry => entry.id)).toEqual(['current', 'inserted', 'pending'])
    expect(mocks.S.active.cur).toBe(1)

    await rerender()
    await toggleSet(0)

    expect(mocks.S.active.entries[1].sets[0].done).toBe(true)
    expect(mocks.S.active.cur).toBe(2)
    expect(mocks.workoutCompleteSheet).not.toHaveBeenCalled()
  })

  it('inserts after the complete current superset without splitting the group', async () => {
    await mount([
      exercise('current-a', [true], { sg: 'current-group', asked: true }),
      exercise('current-b', [true], { sg: 'current-group', asked: true }),
      exercise('pending', [false], { asked: true }),
    ])

    await addExerciseThroughSheets({ id: 'inserted' })

    expect(mocks.S.active.entries.map(entry => entry.id)).toEqual([
      'current-a', 'current-b', 'inserted', 'pending',
    ])
    expect(mocks.S.active.entries.slice(0, 2).map(entry => entry.sg)).toEqual([
      'current-group', 'current-group',
    ])
    expect(mocks.S.active.cur).toBe(2)
  })
})

describe('Workout discard timer lifecycle', () => {
  it('preserves active timers while discard is awaiting confirmation', async () => {
    const timer = { left: 30, total: 90, endsAt: Date.now() + 30_000 }
    const work = { left: 20, total: 45, endsAt: Date.now() + 20_000, label: 'Plank' }
    mocks.timer = timer
    mocks.work = work
    await mount([exercise('timed-plank', [false])])

    await requestDiscard()

    expect(mocks.confirmSheet).toHaveBeenCalledOnce()
    expect(mocks.timer).toBe(timer)
    expect(mocks.work).toBe(work)
    expect(mocks.stopRest).not.toHaveBeenCalled()
    expect(mocks.stopWork).not.toHaveBeenCalled()
    expect(mocks.S.active).not.toBeNull()
  })

  it('clears rest and work timers only after discard is confirmed', async () => {
    mocks.timer = { left: 30, total: 90, endsAt: Date.now() + 30_000 }
    mocks.work = { left: 20, total: 45, endsAt: Date.now() + 20_000, label: 'Plank' }
    await mount([exercise('timed-plank', [false])])
    await requestDiscard()

    await act(async () => { mocks.confirmSheet.mock.calls[0][0].onConfirm() })

    expect(mocks.S.active).toBeNull()
    expect(mocks.timer).toBeNull()
    expect(mocks.work).toBeNull()
    expect(mocks.stopRest).toHaveBeenCalledOnce()
    expect(mocks.stopWork).toHaveBeenCalledOnce()
  })
})

describe('Workout pause', () => {
  it('sets a live session aside from the header, beside Finish', async () => {
    mocks.pauseWorkout.mockClear()
    await mount([exercise('plain-bench', [true, false])])
    const pause = container.querySelector('button[aria-label="Pause"]')
    expect(pause).toBeTruthy()
    expect(pause.nextElementSibling.getAttribute('aria-label')).toBe('Finish')
    await act(async () => { pause.dispatchEvent(new dom.Event('click', { bubbles: true })) })
    expect(mocks.pauseWorkout).toHaveBeenCalledOnce()
  })

  it('offers no pause while logging a past workout: it has no clock to stop', async () => {
    await mount([exercise('plain-bench', [false])], 0, { active: { d: '2026-01-05', backfill: { durationMin: 60, replaceId: null } } })
    expect(container.querySelector('button[aria-label="Pause"]')).toBe(null)
    expect(container.querySelector('button[aria-label="Finish"]')).toBeTruthy()
  })
})

describe('progression guidance', () => {
  it('no longer spells the rule out on the card: it is behind the tools’ gear', async () => {
    await mount([exercise('plain-bench', [false, false, false], {
      plan: {
        policy: 'linear',
        kind: 'up',
        weight: 62.5,
        why: ['Every rep last time — {0} {1} more.', 2.5, 'kg'],
      },
    })], 0, { setView: 'table' })

    expect(container.querySelector('.progline')).toBe(null)
    await pressProgression()
    expect(mocks.exConfigSheet).toHaveBeenCalledOnce()
  })

  it('is a keyboard-accessible button that opens settings for the pressed grouped entry', async () => {
    const plan = {
      policy: 'linear', kind: 'up', weight: 62.5,
      why: ['Every rep last time — {0} {1} more.', 2.5, 'kg'],
    }
    const first = exercise('plain-bench', [false], { sg: 'group', plan })
    const second = exercise('plain-bench', [false], {
      sg: 'group', plan, target: { mode: 'reps', reps: 8, weight: 80, bodyweight: false },
    })
    await mount([first, second], 0, { setView: 'table' })
    const firstBefore = JSON.stringify(mocks.S.active.entries[0])

    const button = await pressProgression(1)

    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-label')).toBe('Open progression settings')
    expect(mocks.exConfigSheet).toHaveBeenCalledOnce()
    expect(mocks.exConfigSheet.mock.calls[0][1]).toBe(second.target)
    expect(mocks.exConfigSheet.mock.calls[0][4]).toBe(mocks.S.routines[0])

    mocks.exConfigSheet.mock.calls[0][2]({ ...second.target, prog: 'double', repsMin: 6 })
    expect(JSON.stringify(mocks.S.active.entries[0])).toBe(firstBefore)
    expect(mocks.S.active.entries[1].target.prog).toBe('double')
    expect(mocks.S.active.cur).toBe(0)
  })

  it('leaves the active entry unchanged when progression settings are cancelled', async () => {
    const entry = exercise('plain-bench', [true, false], {
      plan: {
        policy: 'linear', kind: 'up', weight: 62.5,
        why: ['Every rep last time — {0} {1} more.', 2.5, 'kg'],
      },
    })
    await mount([entry], 0, { setView: 'table' })
    const before = JSON.stringify(mocks.S.active.entries[0])

    await pressProgression()

    expect(JSON.stringify(mocks.S.active.entries[0])).toBe(before)
  })

  it('saves the active policy, preserves completed rows, and refreshes guidance immediately', async () => {
    const entry = exercise('plain-bench', [true, false], {
      plan: {
        policy: 'linear', kind: 'up', weight: 62.5,
        why: ['Every rep last time — {0} {1} more.', 2.5, 'kg'],
      },
    })
    await mount([entry], 0, { setView: 'table' })
    mocks.S.workouts = [{
      d: '2026-08-27',
      entries: [{
        id: entry.id,
        target: { sets: 2, reps: 5, weight: 60 },
        sets: [{ w: 60, r: 5, done: true }, { w: 60, r: 5, done: true }],
      }],
    }]
    const completed = mocks.S.active.entries[0].sets[0]
    await pressProgression()
    const save = mocks.exConfigSheet.mock.calls[0][2]

    await act(async () => {
      save({ ...entry.target, prog: 'double', repsMin: 3 })
      root.render(React.createElement(Workout))
    })

    const saved = mocks.S.active.entries[0]
    expect(saved.target.prog).toBe('double')
    expect(saved.sets[0]).toEqual(completed)
    expect(saved.sets[0]).toEqual({ w: 60, r: 5, done: true })
    // Double progression is semi-automatic: the top of the range asks instead of adding.
    expect(saved.sets[1]).toEqual({ w: 60, r: 5, done: false })
    expect(saved.plan.kind).toBe('decide')
    expect(mocks.S.active.entries[0].plan.policy).toBe('double')
    expect(container.querySelector('.dpask')).toBeTruthy()

    const persisted = JSON.parse(JSON.stringify(mocks.S))
    await unmount()
    mocks.S = persisted
    installDom()
    await act(async () => { root.render(React.createElement(Workout)) })
    expect(mocks.S.active.entries[0].plan.policy).toBe('double')

    // The reminder reopens the window: a locked centred sheet asking the question.
    mocks.openSheet.mockClear()
    await act(async () => { container.querySelector('.dpask').click() })
    expect(mocks.openSheet).toHaveBeenCalledTimes(1)
    expect(mocks.sheet.opts).toEqual({ kind: 'center', locked: true })
    const sheetHost = document.createElement('div')
    document.body.appendChild(sheetHost)
    const sheetRoot = createRoot(sheetHost)
    const close = vi.fn()
    await act(async () => { sheetRoot.render(mocks.sheet.render(close)) })
    expect(sheetHost.querySelector('.dpcele .dpchoice')).toBeTruthy()

    // Answering the question moves only the rows still to do: +2.5 kg, reps to the bottom.
    const apply = [...sheetHost.querySelectorAll('.dpchoice button')].find(b => b.textContent.includes('Apply'))
    await act(async () => { apply.click(); root.render(React.createElement(Workout)) })
    expect(close).toHaveBeenCalled()
    await act(async () => { sheetRoot.unmount() })
    const decided = mocks.S.active.entries[0]
    expect(decided.decided).toBe('weight')
    expect(decided.sets[0]).toEqual({ w: 60, r: 5, done: true })
    expect(decided.sets[1]).toEqual({ w: 62.5, r: 3, done: false })
    expect(container.querySelector('.dpask')).toBe(null)
  })
})

// Rests between sets picked during the session (lib/session-rest.js): an exercise's timer for
// that exercise (a superset's for the whole superset), the header's for every exercise.
describe('rest between sets picked during the session', () => {
  const heavy = { mode: 'reps', reps: 5, weight: 60, bodyweight: false, restSec: 180 }
  const openSheet = async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const sheetRoot = createRoot(host)
    const close = vi.fn()
    await act(async () => { sheetRoot.render(mocks.sheet.render(close)) })
    return { host, close, unmount: () => act(async () => { sheetRoot.unmount() }) }
  }
  const pick = async (host, label) => {
    const option = [...host.querySelectorAll('button.lrow')].find(b => b.querySelector('.lrow-t')?.textContent === label)
    expect(option).toBeTruthy()
    await act(async () => { option.click() })
  }

  it('rests an exercise at its own pick instead of the plan', async () => {
    await mount([exercise('picked', [false, false], { asked: true, target: heavy, restSec: 45 })])
    await toggleSetOf(0, 0)
    expect(mocks.startRest).toHaveBeenLastCalledWith(45, expect.any(Number), 'sets')
  })

  it('rests every exercise at the session’s pick, over the routine’s rest', async () => {
    await mount([exercise('heavy', [false, false], { asked: true, target: heavy })], 0, { active: { restSec: 120 } })
    await toggleSetOf(0, 0)
    expect(mocks.startRest).toHaveBeenLastCalledWith(120, expect.any(Number), 'sets')
  })

  it('lets an exercise’s pick beat the session’s', async () => {
    await mount([exercise('heavy', [false, false], { asked: true, target: heavy, restSec: 30 })], 0, { active: { restSec: 120 } })
    await toggleSetOf(0, 0)
    expect(mocks.startRest).toHaveBeenLastCalledWith(30, expect.any(Number), 'sets')
  })

  it('rests a superset’s rounds at its pick', async () => {
    await mount([
      exercise('superset-a', [true, false], { sg: 'g', asked: true, restSec: 50 }),
      exercise('superset-b', [false, false], { sg: 'g', asked: true }),
    ], 1)
    await toggleSetOf(1, 0)
    expect(mocks.startRest).toHaveBeenLastCalledWith(50, expect.any(Number), 'sets')
  })

  it('picks the rest between sets from the exercise’s timer, for this exercise only', async () => {
    await mount([exercise('a', [false]), exercise('b', [false])])
    await act(async () => { container.querySelector('.exhead-tg').click() })
    const timer = container.querySelector('[data-testid="ex-rest"]')
    expect(timer.getAttribute('aria-label')).toBe('Rest between sets')
    await act(async () => { timer.click() })
    const sheet = await openSheet()
    expect(sheet.host.querySelector('h3').textContent).toBe('Rest between sets of Unknown exercise (this workout)')
    // What it follows without a pick: Settings' 90 s, as the routine gives it none.
    expect(sheet.host.querySelector('.lrow-s').textContent).toBe('01:30')
    await pick(sheet.host, '00:45')
    expect(sheet.close).toHaveBeenCalled()
    expect(mocks.S.active.entries.map(e => e.restSec)).toEqual([45, undefined])
    await sheet.unmount()
  })

  it('picks it for the whole superset from any member’s timer, and drops it again', async () => {
    await mount([
      exercise('superset-a', [false], { sg: 'g' }),
      exercise('superset-b', [false], { sg: 'g' }),
    ])
    await act(async () => { container.querySelector('.exhead-tg').click() })
    await act(async () => { container.querySelector('[data-testid="ex-rest"]').click() })
    let sheet = await openSheet()
    expect(sheet.host.querySelector('h3').textContent).toBe('Rest between rounds of the superset (this workout)')
    await pick(sheet.host, '02:30')
    await sheet.unmount()
    expect(mocks.S.active.entries.map(e => e.restSec)).toEqual([150, 150])

    await rerender()
    await act(async () => { container.querySelector('[data-testid="ex-rest"]').click() })
    sheet = await openSheet()
    await pick(sheet.host, 'As planned')
    await sheet.unmount()
    expect(mocks.S.active.entries.some(e => 'restSec' in e)).toBe(false)
  })

  it('opens the session’s rests from the header: between sets always, between exercises with a next one', async () => {
    await mount([exercise('only', [false])])
    await act(async () => { container.querySelector('[data-testid="rest-ex"]').click() })
    let sheet = await openSheet()
    let rows = [...sheet.host.querySelectorAll('.lrow-t')].map(n => n.textContent)
    expect(rows).toEqual(['Between sets'])
    await sheet.unmount()

    await unmount()
    await mount([exercise('a', [false], { restSec: 60 }), exercise('b', [false])], 0, { active: { restSec: 120 } })
    await act(async () => { container.querySelector('[data-testid="rest-ex"]').click() })
    sheet = await openSheet()
    rows = [...sheet.host.querySelectorAll('.lrow-t')].map(n => n.textContent)
    expect(rows).toEqual(['Between sets', 'Between exercises'])
    expect(sheet.host.querySelector('.lrow-v').textContent).toBe('02:00')
    expect(sheet.host.textContent).toContain('1 exercise has a rest of its own')
    await sheet.unmount()
  })
})

describe('superset flow survives an exercise being removed mid-session', () => {
  // removeActiveExercise splices A.entries, shifting every index above the removal down.
  // The high-water marks are index-keyed, so without re-baselining the shifted exercise
  // inherits its predecessor's mark and its next completed set reads as an uncheck/re-check
  // — no advance, and no rest at the end of the round.
  it('still advances and rests for sets completed after a removal', async () => {
    // warm(2 sets, both done) ahead of a bench/row superset with nothing done yet.
    await mount([
      exercise('warm', [true, true]),
      exercise('bench', [false, false], { sg: 'g1' }),
      exercise('row', [false, false], { sg: 'g1' }),
    ], 1)

    // Drop the first exercise: bench moves 1 -> 0, row moves 2 -> 1.
    // Stale marks would be [2, 0, 0] against entries that are now [bench, row].
    await act(async () => {
      mocks.S.active.entries.splice(0, 1)
      mocks.S.active.cur = 0
      root.render(React.createElement(Workout))
    })
    mocks.startRest.mockClear()

    // First member of the group: real progress, so the flow advances to the partner.
    await toggleSet(0)
    await act(async () => { root.render(React.createElement(Workout)) })
    expect(mocks.S.active.cur).toBe(1)

    // Partner closes the round (each still has a second set), which is what starts the rest.
    await toggleSetOf(1, 0)
    expect(mocks.startRest).toHaveBeenCalledWith(90, expect.any(Number), expect.any(String))
  })
})

describe('Resume', () => {
  it('centres the next set to do when the session opens', async () => {
    await mount([exercise('bench', [true, true, false])])
    await settleScroll()

    expect(mocks.scrollCalls).toEqual([
      { node: container.querySelector('.setrow.next'), options: { behavior: 'smooth', block: 'center' } },
    ])
    expect(mocks.scrollCalls[0].node.dataset.swipeSet).toBe('2')
  })

  it('goes back from a finished exercise to the next set to do', async () => {
    mocks.resumePending = true
    await mount([
      exercise('bench', [true, true]),
      exercise('row', [true, false]),
    ], 0)
    await rerenderAt(mocks.S.active.cur)
    await settleScroll()

    expect(mocks.S.active.cur).toBe(1)
    expect(mocks.resumePending).toBe(false)
    const next = container.querySelector('.setrow.next')
    expect(next.dataset.swipeSet).toBe('1')
    expect(mocks.scrollCalls.at(-1)).toEqual({ node: next, options: { behavior: 'smooth', block: 'center' } })
  })

  it('goes back from an unfinished exercise you browsed to, to the one you are doing', async () => {
    mocks.resumePending = true
    await mount([
      exercise('bench', [true, false], { resume: true }),
      exercise('row', [false, false]),
    ], 1)
    await rerenderAt(mocks.S.active.cur)
    await settleScroll()

    expect(mocks.S.active.cur).toBe(0)
    const next = container.querySelector('.setrow.next')
    expect(next.dataset.swipeSet).toBe('1')
    expect(mocks.scrollCalls.at(-1)).toEqual({ node: next, options: { behavior: 'smooth', block: 'center' } })
  })
})

describe('superset actionable-set centring', () => {
  it('centres the newly active exercise first incomplete set row', async () => {
    await mount([
      exercise('bench', [true, false], { sg: 'g1' }),
      exercise('row', [true, false, false], { sg: 'g1' }),
    ])
    mocks.scrollCalls.length = 0

    await rerenderAt(1)
    await settleScroll()

    // Every set of the exercise is on the card; the first one still to do is the one centred.
    const rows = container.querySelector('[data-exidx="1"]').querySelectorAll('.setrow')
    expect(rows).toHaveLength(3)
    expect(mocks.scrollCalls).toEqual([
      { node: rows[1], options: { behavior: 'smooth', block: 'center' } },
    ])
  })

  it('centres the last set row when the newly active exercise is complete', async () => {
    await mount([
      exercise('bench', [true, false], { sg: 'g1' }),
      exercise('row', [true, true], { sg: 'g1' }),
    ])
    mocks.scrollCalls.length = 0

    await rerenderAt(1)
    await settleScroll()

    // Nothing left to do in it, so the last set — the one worth correcting — is centred.
    const rows = container.querySelector('[data-exidx="1"]').querySelectorAll('.setrow')
    expect(rows).toHaveLength(2)
    expect(mocks.scrollCalls).toEqual([
      { node: rows[1], options: { behavior: 'smooth', block: 'center' } },
    ])
  })

  it('centres the exercise wrapper when the newly active exercise has no set row', async () => {
    await mount([
      exercise('bench', [true, false], { sg: 'g1' }),
      exercise('row', [], { sg: 'g1' }),
    ])
    mocks.scrollCalls.length = 0

    await rerenderAt(1)
    await settleScroll()

    const wrapper = container.querySelector('[data-exidx="1"]')
    expect(mocks.scrollCalls).toEqual([
      { node: wrapper, options: { behavior: 'smooth', block: 'center' } },
    ])
  })

  it('centres the first set still to do when moving on to an ordinary exercise', async () => {
    await mount([
      exercise('bench', [true, true]),
      exercise('row', [true, false, false]),
    ])
    mocks.scrollCalls.length = 0

    await rerenderAt(1)
    await settleScroll()

    const rows = container.querySelectorAll('.setrow')
    expect(rows).toHaveLength(3)
    expect(mocks.scrollCalls).toEqual([
      { node: rows[1], options: { behavior: 'smooth', block: 'center' } },
    ])
  })

  it('follows the next set down the exercise when a set is completed', async () => {
    await mount([exercise('bench', [true, false, false])])
    mocks.scrollCalls.length = 0

    await toggleSetOf(0, 1)
    await rerenderAt(0)
    await settleScroll()

    const rows = container.querySelectorAll('.setrow')
    expect(mocks.scrollCalls).toEqual([
      { node: rows[2], options: { behavior: 'smooth', block: 'center' } },
    ])
    // Only the set to do next carries the mark.
    expect([...rows].map(r => r.classList.contains('next'))).toEqual([false, false, true])
  })

  it('does not scroll when a set is unchecked', async () => {
    await mount([exercise('bench', [true, true, false])])
    await settleScroll()
    mocks.scrollCalls.length = 0

    await toggleSetOf(0, 1)
    await rerenderAt(0)
    await settleScroll()

    expect(mocks.scrollCalls).toEqual([])
  })

  it('waits for an open sheet to close before centring', async () => {
    await mount([
      exercise('bench', [true, false], { sg: 'g1' }),
      exercise('row', [true, false], { sg: 'g1' }),
    ])
    mocks.scrollCalls.length = 0

    // The move happens under the top-weight sheet: nothing may scroll while it is open.
    mocks.sheets = [{ id: 1 }]
    await rerenderAt(1)
    await settleScroll()
    expect(mocks.scrollCalls).toEqual([])

    mocks.sheets = []
    await rerenderAt(1)
    await settleScroll()
    const rows = container.querySelector('[data-exidx="1"]').querySelectorAll('.setrow')
    expect(mocks.scrollCalls).toEqual([
      { node: rows[1], options: { behavior: 'smooth', block: 'center' } },
    ])
  })
})

describe('active workout foot', () => {
  const action = label => container.querySelector(`button[aria-label="${label}"]`)

  it('has no move up / down: the order is changed by dragging in the dock', async () => {
    await mount([exercise('first', [false]), exercise('second', [false]), exercise('third', [false])], 1)

    expect(action('Move up')).toBeNull()
    expect(action('Move down')).toBeNull()
    expect(action('Add exercise')).not.toBeNull()
    expect(action('Workout options')).not.toBeNull()
  })

  // The page is drawn at the largest of its sizes that leaves nothing to scroll to; there is no
  // layout here, so the foot's place is faked: `base` px at the roomiest size, less `per` for each step.
  const fitTo = async (base, per, { drum = true, open = false } = {}) => {
    await mount([exercise('first', [false]), exercise('second', [false])], 0, drum ? { setView: 'drum' } : {})
    const page = container.querySelector('.narrow')
    const foot = container.querySelector('.wfoot')
    if (open) await act(async () => { container.querySelector('[data-testid="workout-top"]').dispatchEvent(new dom.Event('click', { bubbles: true })) })
    window.innerHeight = 700
    foot.getBoundingClientRect = () => ({ height: 50, bottom: base - per * Number(page.dataset.fit) })
    await act(async () => {
      window.dispatchEvent(new dom.Event('resize'))
      await new Promise(r => setTimeout(r, 60))
    })
    return page.dataset.fit
  }

  it('keeps the roomiest size when everything fits', async () => {
    expect(await fitTo(600, 60)).toBe('0')
  })

  it('shrinks the page just enough for it to fit', async () => {
    expect(await fitTo(730, 60)).toBe('1')
    expect(await fitTo(850, 60)).toBe('3')
  })

  it('goes no smaller than its tightest size, however tall the page', async () => {
    expect(await fitTo(2000, 60)).toBe('4')
  })

  it('never shrinks the list of sets: it scrolls', async () => {
    expect(await fitTo(2000, 60, { drum: false })).toBe('0')
  })

  it('with the header open, shrinks only the foot, and only as far as it takes', async () => {
    expect(await fitTo(600, 60, { open: true })).toBe('0')
    expect(await fitTo(730, 60, { open: true })).toBe('1')
    expect(await fitTo(2000, 60, { open: true })).toBe('2')
  })
})

describe('active exercise swap control', () => {
  it('opens the swap flow for the selected duplicate occurrence', async () => {
    await mount([exercise('bench', [false]), exercise('bench', [false]), exercise('row', [false])], 1)

    // The swap lives in the exercise's own header, behind its name.
    const head = container.querySelector('.exhead-tg')
    await act(async () => { head.dispatchEvent(new dom.Event('click', { bubbles: true })) })
    const swap = container.querySelector('button[aria-label="Swap exercise"]')
    expect(swap).toBeTruthy()
    await act(async () => { swap.dispatchEvent(new dom.Event('click', { bubbles: true })) })

    expect(mocks.swapActiveWorkoutExercise).toHaveBeenCalledOnce()
    expect(mocks.swapActiveWorkoutExercise).toHaveBeenCalledWith(1)
  })
})
