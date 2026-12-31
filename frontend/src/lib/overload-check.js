// How hard to push an exercise the next time it comes up, judged from the last time it was done:
// the weights and reps, the RIR of its sets, and how its muscle answered (the star ratings asked
// when the session ended, muscle-feedback.js).
//
// It sits on top of the progression engine and never replaces it. nextPrescription (progression.js)
// still decides the step its policy owes — a plate, a rep, a set, a deload — from the reps alone;
// this file reads the rest of the session and turns that step into one of four verdicts:
//
//   accelerate — the sets had reps to spare against the target RIR, the work felt easy and the
//                muscle was not sore: a bigger step, sized from the RIR-adjusted 1RM estimate.
//   normal     — the engine's step as it is.
//   brake      — the step is held back: the sets went closer to failure than planned, the
//                performance dipped, or the muscle said hard or still sore. Same weight, no extra
//                reps or effort — consolidate before adding.
//   backoff    — the performance fell at the same or a heavier weight AND the session was hard
//                (feel, or well past the target RIR): one load step down (~5 %) to build up again.
//
// The rules follow what the evidence supports:
//   · RIR estimates are off by about one rep (more on long sets, Halperin 2022), so nothing moves
//     unless the gap to the target is past that — RIR_TOLERANCE, wider above HIGH_REPS.
//   · Autoregulating the load by RIR does at least as well as fixed loading (Graham & Cleather
//     2021, Hickmott 2022), so the RIR is the objective signal that sets the direction.
//   · Soreness tracks neither damage nor growth, and recovers on its own clock (Schoenfeld &
//     Contreras 2013, Nosaka 2002): a sore muscle may hold a step back, never take a load away by
//     itself. A load only comes down when the numbers fell too.
//   · Jumps stay within the usual 2-for-2 increments (≈5 % upper body, ≈10 % lower body), never
//     less than one real step of the exercise's plates or dumbbells (load-scale.js).
//
// Pure and derived like the engine: nothing is stored, so changing a rating or a logged set changes
// the next prescription at once.

import { wholeWorkouts } from './workout-parts.js'
import { nextPrescription, readSession, defaultIncrement, HEAVY_BP } from './progression.js'
import { modeOf, repStep } from './history.js'
import { isWarmupRow } from './workout-model.js'
import { rirOf } from './effort.js'
import { estimate1RM } from './onerm.js'
import { setCredit } from './volume.js'
import { feelOf, starsOf } from './muscle-feedback.js'
import { classifyExercise } from './exercise-class.js'
import { EXIDX } from './exercises.js'
import { ladderOf, snapLoad, stepLoad, minLoadOf } from './load-scale.js'
import { normalizeRepRange } from './rep-range.js'
import { withRirGoal } from './mesocycle.js'
import { entryIn } from './exercise-links.js'

/** The RIR a session is read against when it carried no target of its own: hard, short of failure. */
export const DEFAULT_RIR_GOAL = 2
/** Reps of RIR either side of the target that are estimation noise, not a signal. */
export const RIR_TOLERANCE = 1
/** …and on long sets, where the estimate is worse. */
export const RIR_TOLERANCE_LONG = 1.5
export const HIGH_REPS = 12
/** Change in the best set's RIR-adjusted 1RM estimate, session to session, that counts as a move. */
export const PERF_UP = 0.02
export const PERF_DOWN = -0.04
/** Workload or soreness at four stars or more holds a step back. */
export const BRAKE_AT = 8
/** A bigger step needs the workload at three stars or less. */
export const EASY_AT = 6
/** Past this many reps to failure (reps + RIR) an estimate of the 1RM says little. */
export const E1RM_REP_CAP = 15
/** The most one session may add: heavy lower-body / back compounds, everything else. */
export const CAP_HEAVY = 0.10
export const CAP_LIGHT = 0.05
/** Isolation work moves in steps, not percentages: a dumbbell or a pin at a time. */
export const CAP_ISOLATION_STEPS = 2
/** A back-off takes about this much off — and always at least one step. */
export const BACKOFF = 0.95

/** Whether the ratings and the RIR adjust the progression (Settings). On unless switched off. */
export const feelOverloadOn = S => !!S && S.feelOverload !== false

const round1 = v => Math.round(v * 10) / 10
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const workSets = entry => ((entry && entry.sets) || []).filter(s => s && s.done && !isWarmupRow(s))

/**
 * One set's 1RM estimate from the reps it could have done: Epley on reps + RIR, the same formula
 * onerm.js uses, so a set stopped at RIR 3 is not read as a weaker one taken to failure. A set with
 * no RIR is read as taken to failure (estimate1RM). Null when there is nothing honest to say.
 */
export function setE1rm(s) {
  const w = Number(s && s.w), r = Number(s && s.r)
  if (!(w > 0) || !(r >= 1)) return null
  const rir = rirOf(s)
  if (rir == null) return estimate1RM(w, r)
  const toFailure = Math.round(r + Math.max(0, rir))
  if (toFailure > E1RM_REP_CAP) return null
  return toFailure <= 1 ? w : round1(w * (1 + toFailure / 30))
}

const bestE1rm = entry => {
  const vs = workSets(entry).map(setE1rm).filter(v => v != null)
  return vs.length ? Math.max(...vs) : null
}
const topWeight = entry => Math.max(0, ...workSets(entry).map(s => Number(s.w) || 0))

/**
 * The latest sessions of an exercise the progression reads, newest last: sessions kept out of
 * progression (a deload) are skipped, as sessionsFor does, and so is one logged in another mode.
 */
export function lastSessions(S, cfg, n = 2) {
  const out = []
  const ws = wholeWorkouts(S)
  const mode = modeOf(cfg)
  for (let i = ws.length - 1; i >= 0 && out.length < n; i--) {
    const w = ws[i]
    if (!w || w.excludeFromProgression === true) continue
    const entry = entryIn(w, cfg.id)
    if (!entry || !workSets(entry).length) continue
    if (modeOf({ ...(entry.target || cfg), id: cfg.id }) !== mode) continue
    out.unshift({ w, entry })
  }
  return out
}

/**
 * How the exercise's muscle answered that session: the ratings of the group(s) it trains as a
 * primary mover (setCredit 1) — or, failing one, its strongest — taking the most cautious answer
 * when it trains several (the hardest workload, the sorest arrival). Null when none was rated.
 */
export function feelForEntry(w, entry) {
  const answers = feelOf(w)
  if (!Object.keys(answers).length) return null
  const credit = setCredit(entry)
  let keys = Object.keys(credit).filter(k => credit[k] >= 1)
  if (!keys.length) {
    const top = Math.max(0, ...Object.values(credit))
    keys = top > 0 ? Object.keys(credit).filter(k => credit[k] === top) : []
  }
  const rated = keys.filter(k => answers[k])
  if (!rated.length) return null
  const most = f => {
    const vs = rated.map(k => answers[k][f]).filter(v => v != null)
    return vs.length ? Math.max(...vs) : null
  }
  return { groups: rated, work: most('work'), sore: most('sore'), pump: most('pump') }
}

/**
 * Everything the verdict reads about the last session of an exercise, or null when it has none.
 *
 *   goal  — the RIR it aimed at (`w.rirGoal`, else DEFAULT_RIR_GOAL)
 *   rir   — the average RIR of its rated work sets, when at least half of them were rated
 *   gap   — rir − goal: positive is reps left over, negative is closer to failure than planned
 *   tol   — the noise band around the goal for these sets
 *   slack — the share of rated sets past the band on the easy side
 *   perf  — change of the best RIR-adjusted 1RM estimate against the session before, only when
 *           the load did not go down (a deliberate back-off is not a performance drop)
 *   e1rm  — the average estimate of its rated sets at the top weight, what a new load is sized from
 *   feel  — the muscle's ratings (feelForEntry)
 *   read  — readSession of it, as the engine judged it
 */
export function overloadSignals(S, cfg) {
  const [a, b] = lastSessions(S, cfg, 2)
  const last = b || a
  const prev = b ? a : null
  if (!last) return null
  const work = workSets(last.entry)
  const goal = last.w.rirGoal != null ? Number(last.w.rirGoal) : DEFAULT_RIR_GOAL
  const rated = work.filter(s => rirOf(s) != null)
  let rir = null, gap = null, tol = RIR_TOLERANCE, slack = 0
  if (rated.length && rated.length * 2 >= work.length) {
    rir = round1(mean(rated.map(rirOf)))
    gap = round1(rir - goal)
    if (rated.filter(s => (Number(s.r) || 0) > HIGH_REPS).length * 2 > rated.length) tol = RIR_TOLERANCE_LONG
    slack = rated.filter(s => rirOf(s) - goal >= tol + 1).length / rated.length
  }
  let perf = null
  if (prev && topWeight(last.entry) >= topWeight(prev.entry)) {
    const x = bestE1rm(prev.entry), y = bestE1rm(last.entry)
    if (x && y) perf = Math.round(((y - x) / x) * 1000) / 1000
  }
  const weight = topWeight(last.entry)
  const atTop = rated.filter(s => (Number(s.w) || 0) === weight).map(setE1rm).filter(v => v != null)
  return {
    d: last.w.d, goal, rir, gap, tol, slack, perf, weight,
    e1rm: atTop.length ? round1(mean(atTop)) : null,
    feel: feelForEntry(last.w, last.entry),
    read: readSession(last.entry, cfg),
  }
}

// The step a plan would take: more load, more reps, or the athlete's choice of either.
const raises = plan => plan.kind === 'up' || plan.kind === 'decide' || (plan.kind === 'hold' && plan.policy === 'double' && !plan.fatigue)

/** The verdict for a plan from the signals of the last session (see the top of the file). */
export function overloadVerdict(sig, plan) {
  if (!sig || !plan) return 'normal'
  const { gap, tol, slack, perf, feel, read } = sig
  const sore = !!feel && feel.sore != null && feel.sore >= BRAKE_AT
  const hard = !!feel && feel.work != null && feel.work >= BRAKE_AT
  const falling = perf != null && perf <= PERF_DOWN
  const tooClose = gap != null && gap <= -(tol + 0.5)
  if (falling && (sore || hard || (gap != null && gap <= -1.5))) return 'backoff'
  if (tooClose || falling || sore || hard) return raises(plan) ? 'brake' : 'normal'
  const complete = !!read && !read.fatigued && read.reps.length > 0 && read.reps.length >= (read.setCount || 0) &&
    read.reps.every(r => r > 0) && (plan.policy === 'double' || read.ok)
  const easy = !feel || feel.work == null || feel.work <= EASY_AT
  const spare = gap != null && gap >= tol + 1 && slack >= 0.5
  return spare && complete && easy && (perf == null || perf > PERF_DOWN) ? 'accelerate' : 'normal'
}

/**
 * What the last session showed, as short translatable notes `[template, ...args]` for the UI —
 * the effort against its target, the ratings that matter for the load, and the 1RM trend.
 */
export function overloadNotes(sig) {
  if (!sig) return []
  const out = []
  if (sig.rir != null) out.push(['RIR {0} (target {1})', sig.rir, sig.goal])
  if (sig.feel && sig.feel.work != null) out.push(['Workload {0}★', starsOf(sig.feel.work)])
  if (sig.feel && sig.feel.sore != null) out.push(['Soreness {0}★', starsOf(sig.feel.sore)])
  if (sig.perf != null && (sig.perf >= PERF_UP || sig.perf <= PERF_DOWN)) {
    out.push(['1RM estimate {0}%', { signed: round1(sig.perf * 100) }])   // shown as +5,3 / −4,5
  }
  return out
}

// The load scale the engine uses for this exercise: a ladder, or the increment (cfg.inc wins).
function scaleOf(cfg, unit) {
  const ladder = ladderOf(cfg)
  if (ladder) return ladder
  return cfg.inc > 0 ? cfg.inc : defaultIncrement(cfg.id, unit)
}

/** The heaviest load one session may move to from `w` (CAP_*), at least one step up. */
export function ceilingFor(cfg, w, scale) {
  const one = stepLoad(w, 1, scale)
  const ex = EXIDX[cfg.id] || cfg
  const cls = classifyExercise(ex)
  if (cls === 'isolation') {
    let v = w
    for (let i = 0; i < CAP_ISOLATION_STEPS; i++) v = stepLoad(v, 1, scale)
    return v
  }
  const pct = cls === 'compound' && HEAVY_BP.includes(ex.bp) ? CAP_HEAVY : CAP_LIGHT
  return Math.max(one, snapLoad(w * (1 + pct), scale, 'floor'))
}

/**
 * The load for `reps` at `rir` from the RIR-adjusted 1RM estimate — the inverse of setE1rm —
 * floored onto the scale and kept between one step up and the ceiling. Null without an estimate.
 */
export function loadFor(sig, cfg, scale, reps, rir) {
  if (!sig || !(sig.e1rm > 0) || !(reps > 0)) return null
  const raw = sig.e1rm / (1 + (reps + Math.max(0, rir)) / 30)
  const ceil = ceilingFor(cfg, sig.weight, scale)
  return Math.min(ceil, snapLoad(raw, scale, 'floor'))
}

// Why a step was held back, the strongest reason first.
function brakeWhy(sig) {
  const { gap, tol, perf, feel, rir, goal } = sig
  if (gap != null && gap <= -(tol + 0.5)) return ['Closer to failure than planned (RIR {0}, target {1}) — same weight, no extra reps this time.', rir, goal]
  if (perf != null && perf <= PERF_DOWN) return ['Your 1RM estimate dipped {0}% — same weight, no extra reps this time.', round1(-perf * 100)]
  if (feel && feel.sore != null && feel.sore >= BRAKE_AT) return ['The muscle arrived still sore ({0}★) — same weight, no extra reps this time.', starsOf(feel.sore)]
  return ['The session felt very hard ({0}★) — same weight, no extra reps this time.', starsOf(feel ? feel.work : 0)]
}

/**
 * The engine's plan for an exercise, adjusted by the verdict on its last session. `rirGoal` is the
 * RIR the session being built aims at (the mesocycle's, or null) — the load a bigger step lands on
 * is sized for it, so a microcycle that moves one rep closer to failure is not counted twice.
 *
 * The plan comes back with `feel: { verdict, notes }` whenever the last session had something to
 * say; a plan that changed also gets its `why` rewritten. Policies off, first sessions, deloads and
 * timed or cardio work are returned untouched.
 */
export function adjustForFeel(S, cfg, plan, rirGoal = null) {
  if (!plan || !cfg || !feelOverloadOn(S)) return plan
  if (plan.kind === 'off' || plan.kind === 'first' || plan.kind === 'deload') return plan
  if (modeOf(cfg) !== 'reps') return plan
  const sig = overloadSignals(S, cfg)
  if (!sig) return plan
  const notes = overloadNotes(sig)
  const verdict = overloadVerdict(sig, plan)
  const tag = v => ({ verdict: v, notes })
  const same = () => (notes.length ? { ...plan, feel: tag('normal') } : plan)
  if (verdict === 'normal') return same()

  const unit = S.unit || 'kg'
  const scale = scaleOf(cfg, unit)
  const w = sig.weight
  const read = sig.read
  const step = repStep(cfg)
  const goalNext = rirGoal != null ? rirGoal : DEFAULT_RIR_GOAL
  const range = normalizeRepRange(cfg.reps || read.goal || 10, cfg.repsMin, step)
  const top = range.reps, bottom = range.repsMin
  const clamp = r => Math.min(top, Math.max(bottom, r))
  const gapR = sig.gap != null ? sig.gap : 0

  if (verdict === 'accelerate') {
    // Bodyweight: no plate to add, one more stride of reps instead.
    if (w <= 0) {
      if (plan.kind !== 'up' || !(plan.reps > 0) || plan.sets) return same()
      const reps = plan.reps + step
      return { ...plan, reps, feel: tag('accelerate'), why: ['Bodyweight with reps to spare ({0} over the target RIR) — go for {1} this time.', gapR, reps] }
    }
    if (plan.kind === 'up') {
      const target = loadFor(sig, cfg, scale, plan.reps || cfg.reps || read.goal, goalNext)
      if (!(target > plan.weight)) return same()
      return { ...plan, weight: target, feel: tag('accelerate'), why: ['Every rep with {0} reps to spare over the target RIR — {1} {2} instead of {3}.', gapR, target, unit, plan.weight] }
    }
    if (plan.kind === 'decide') {
      const target = loadFor(sig, cfg, scale, bottom, goalNext)
      const choice = plan.choice || {}
      if (!(target > (choice.weight || 0))) return same()
      return { ...plan, choice: { ...choice, weight: target, inc: round1(target - w) }, feel: tag('accelerate'), why: ['Top of the range with reps to spare — the weight option jumps to {0} {1}.', target, unit] }
    }
    if (plan.kind === 'hold' && plan.policy === 'double') {
      const target = loadFor(sig, cfg, scale, bottom, goalNext)
      if (target != null && target >= stepLoad(w, 1, scale)) {
        const { top: _t, stride: _s, ...rest } = plan
        return { ...rest, kind: 'up', weight: target, reps: bottom, feel: tag('accelerate'), why: ['Reps to spare ({0} over the target RIR) — up to {1} {2}, back to {3} reps.', gapR, target, unit, bottom] }
      }
      const reps = clamp((plan.reps || read.low) + step)
      if (!(reps > (plan.reps || 0))) return same()
      return { ...plan, reps, feel: tag('accelerate'), why: ['Reps to spare ({0} over the target RIR) — aim for {1} reps.', gapR, reps] }
    }
    return same()
  }

  // brake and backoff both cancel the step the plan was about to take.
  const hold = why => {
    if (plan.policy === 'double' && w > 0) {
      const aim = plan.kind === 'decide' ? top : clamp(read.aim > 0 ? read.aim : read.low)
      const { choice: _c, ...rest } = plan
      return { ...rest, kind: 'hold', weight: w, reps: aim, fatigue: true, feel: tag('brake'), why }
    }
    if (w <= 0) {
      const { sets: _x, ...rest } = plan
      return { ...rest, kind: 'hold', weight: 0, reps: read.goal || plan.reps, fatigue: true, feel: tag('brake'), why }
    }
    return { ...plan, kind: 'hold', weight: w, fatigue: true, feel: tag('brake'), why }
  }

  if (verdict === 'backoff' && w > 0) {
    const down = Math.max(minLoadOf(scale), Math.min(stepLoad(w, -1, scale), snapLoad(w * BACKOFF, scale)))
    if (down < w) {
      const { choice: _c, top: _t, stride: _s, ...rest } = plan
      return {
        ...rest, kind: 'deload', weight: down, ...(plan.policy === 'double' ? { reps: bottom } : {}),
        feel: tag('backoff'),
        why: ['Your 1RM estimate fell {0}% on a hard session — back off to {1} {2} and build up again.', round1(-sig.perf * 100), down, unit],
      }
    }
  }
  return hold(brakeWhy(sig))
}

/**
 * The prescription a session builds an exercise with: the engine's plan, adjusted by the last
 * session's effort and ratings, carrying the session's target RIR. The one entry point for every
 * place that used to call withRirGoal(nextPrescription(…)).
 */
export const prescriptionFor = (S, cfg, routine, rirGoal = null) =>
  withRirGoal(adjustForFeel(S, cfg, nextPrescription(S, cfg, routine), rirGoal), rirGoal)

/**
 * What the next session of each exercise in a finished workout will ask for — the "Next time"
 * list of the session summary — as `{ id, cfg, plan, weight }`, `weight` being the top weight it
 * was done at. Each exercise is read with its config in the workout's routine (or the one the
 * workout carried), whichever routine it comes up in next, aiming at `rirGoal` (the target the
 * next session is expected to carry, rirGoalOf). Reps work with a plan that decides something;
 * a deload, or a routine kept out of progression, says nothing about the next step.
 */
export function nextTimeFor(S, w, rirGoal = null) {
  if (!S || !w || w.excludeFromProgression === true) return []
  const routine = (S.routines || []).find(r => r.id === w.routineId) || null
  if (routine && routine.excludeFromProgression === true) return []
  const out = []
  for (const e of w.entries || []) {
    if (!e || !workSets(e).length || out.some(x => x.id === e.id)) continue
    const cfg = (routine && (routine.ex || []).find(c => c && c.id === e.id)) || { ...(e.target || {}), id: e.id }
    if (modeOf(cfg) !== 'reps') continue
    const plan = prescriptionFor(S, cfg, routine, rirGoal)
    if (!plan || plan.kind === 'off' || plan.kind === 'first') continue
    out.push({ id: e.id, cfg, plan, weight: topWeight(e) })
  }
  return out
}
