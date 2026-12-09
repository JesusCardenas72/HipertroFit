// How each muscle group answered a session, and what that says about next microcycle's sets.
//
// The volume band (volume.js) is a population figure: 12–20 sets of chest suits most people, not
// necessarily you, and not in every week of a mesocycle. What tells the two apart is how the
// muscle responds. So, when a session ends, each group it trained gets three quick ratings, each
// on five stars in half-star steps — stored as whole numbers 1–10 (half-stars; 6 = 3★ = neutral):
//
//   pump  — how congested the muscle got:        1 none … 6 good … 10 huge
//   work  — how the session's workload felt:     1 very easy … 6 about right … 10 too much
//   sore  — how it arrived at this session:      1 never sore … 6 healed just in time … 10 very sore
//
// The workload rating is a session RPE for the muscle (the same 1–10 span as the CR-10 scale the
// session-RPE method uses); soreness is a recovery signal, not a growth one — DOMS tracks neither
// damage nor hypertrophy — so it weighs on the volume here and never lowers a load on its own
// (overload-check.js).
//
// They are stored on the finished workout (`w.feel = { chest: { pump, work, sore } }`). Workouts
// from before the stars carry the old three-option answers (`w.feedback`, 0·1·2) instead; those are
// read through LEGACY_SCALE, which puts each old option on the star it meant, so old sessions keep
// the exact score they always had. A new rating never goes into `w.feedback`: an older app would read
// a 1 or a 2 there as "good" or "too much".
//
// When the microcycle closes the answers of its sessions are read back per group into a step:
// more sets when the muscle recovers early and the work feels easy, fewer when it arrives still
// sore or the work was too much. The step becomes a proposal on the routines' set counts
// (ai-actions.js nudgeProposal), shown and applied only on the user's say-so.
//
// Recovery weighs more than pump: a great pump is a sign the dose already works, a muscle still
// sore when it is trained again is a sign the dose is beyond what it recovers from — and that is
// the one that costs growth.
//
// The volume ramp (Settings, `S.volumeRamp`, on unless switched off) is the default those answers
// modulate, the way a hypertrophy mesocycle is run: it starts low and climbs. Closing a loading
// microcycle adds one set to every group the plan trains, up to the top of its band, unless its
// answers say to hold or cut; answers asking for more still go up to the MRV. Closing the deload
// starts the next mesocycle again from the bottom of each band.

import { VOLUME_GROUPS, groupVolume, plannedVolume, targetOf } from './volume.js'
import { cycleWorkouts, isExtra, trainingSteps } from './microcycle.js'
import { mesoState } from './mesocycle.js'
import { nudgeProposal, nudgeBlocker, applyProposal } from './ai-actions.js'

export const FEEDBACK_FIELDS = ['pump', 'work', 'sore']

/** The rating scale: half-stars 1–10 (★ = value / 2), 6 — three stars — being the neutral answer. */
export const FEEL_MIN = 1
export const FEEL_MAX = 10
export const FEEL_NEUTRAL = 6
/** Half-stars → stars, for display (7 → 3.5). */
export const starsOf = v => v / 2

/**
 * Points each rating adds to a session's score (index = value − 1): positive asks for more sets,
 * negative for fewer. Monotonic, 0 at the neutral three stars, and equal to the old three-option
 * points at the stars LEGACY_SCALE puts those options on — so an old session scores as it did.
 * Recovery and workload weigh above pump: a great pump says the dose already works; a muscle still
 * sore when it is trained again says the dose is beyond what it recovers from.
 */
export const FEEDBACK_POINTS = {
  pump: [0.75, 0.6, 0.5, 0.35, 0.15, 0, -0.15, -0.3, -0.5, -0.6],
  work: [1.5, 1.25, 1, 0.6, 0.3, 0, -0.5, -1, -1.5, -2],
  sore: [1.25, 1, 0.75, 0.5, 0.25, 0, -0.75, -1.5, -2, -2.5],
}

/** Where each old three-option answer (0·1·2, `w.feedback`) sits on the star scale. */
export const LEGACY_SCALE = {
  pump: [3, 6, 9],
  work: [3, 6, 9],
  sore: [2, 6, 8],
}

/**
 * The word shown beside a rating, one per whole star (1–5). Keys are the English source strings
 * the caller translates — chosen apart from look-alikes used elsewhere ("Hard", "None"), whose
 * translations agree with other nouns. The middle and the ends reuse the old options' words.
 */
export const FEEL_LABELS = {
  pump: ['Barely any', 'Mild', 'Good', 'Very good', 'Great'],
  work: ['Very easy', 'Easy', 'About right', 'Tough', 'Too much'],
  sore: ['Not sore', 'Slight', 'Healed in time', 'Still sore', 'Very sore'],
}
/** The whole star (1–5) a half-star value falls in: 7 (3.5★) reads as the fourth. */
export const zoneOf = v => Math.min(5, Math.max(1, Math.ceil(v / 2)))
/** The untranslated label for a field's rating, or null when it is not one. */
export const feelLabel = (f, v) => (FEEL_LABELS[f] && clean(v) != null ? FEEL_LABELS[f][zoneOf(v) - 1] : null)

// Below this many sets a group was only brushed by the session: asking about its pump is noise.
export const MIN_FEEDBACK_SETS = 1

const clean = v => (Number.isInteger(v) && v >= FEEL_MIN && v <= FEEL_MAX ? v : null)
const groupKeys = () => new Set(VOLUME_GROUPS.map(g => g.key))

/** One group's ratings, tidied: each field a whole 1–10 or left out. Null when nothing is left. */
export function normalizeAnswer(a) {
  if (!a || typeof a !== 'object') return null
  const out = {}
  for (const f of FEEDBACK_FIELDS) { const v = clean(a[f]); if (v != null) out[f] = v }
  return Object.keys(out).length ? out : null
}

/** One group's old three-option answers (0·1·2) on the star scale. Null when nothing is left. */
export function legacyAnswer(a) {
  if (!a || typeof a !== 'object') return null
  const out = {}
  for (const f of FEEDBACK_FIELDS) {
    const v = a[f]
    if (v === 0 || v === 1 || v === 2) out[f] = LEGACY_SCALE[f][v]
  }
  return Object.keys(out).length ? out : null
}

// Keep the known groups of a { group: answer } map, each answer read by `read`.
function tidy(fb, read) {
  const out = {}
  if (!fb || typeof fb !== 'object') return out
  const keys = groupKeys()
  for (const k in fb) {
    if (!keys.has(k)) continue
    const a = read(fb[k])
    if (a) out[k] = a
  }
  return out
}

/** A workout's ratings, tidied: unknown groups and empty answers dropped. */
export const normalizeFeedback = fb => tidy(fb, normalizeAnswer)

/**
 * What a finished workout says about each group, on the star scale: its star ratings (`w.feel`),
 * or — a workout from before them — its old answers (`w.feedback`) put on the stars.
 */
export function feelOf(w) {
  if (!w) return {}
  if (w.feel && typeof w.feel === 'object') return normalizeFeedback(w.feel)
  return tidy(w.feedback, legacyAnswer)
}

/**
 * The groups a finished workout trained enough to ask about, in panel order, with the sets each
 * got. Every done work set counts here, rated or not — the question is whether the muscle worked.
 */
export function feedbackGroups(w) {
  const { groups } = groupVolume(w ? [w] : [], () => true)
  return VOLUME_GROUPS
    .filter(g => (groups[g.key] || 0) >= MIN_FEEDBACK_SETS)
    .map(g => ({ key: g.key, name: g.name, sets: Math.round(groups[g.key] * 10) / 10 }))
}

/** One session's ratings for one group → its score. Unanswered fields count as neutral. */
export function answerScore(a) {
  const n = normalizeAnswer(a)
  if (!n) return null
  let s = 0
  for (const f of FEEDBACK_FIELDS) if (n[f] != null) s += FEEDBACK_POINTS[f][n[f] - 1]
  return Math.round(s * 100) / 100
}

// A field's average points across sessions must reach this to be named as a reason: half a set's
// worth, which a lone "slightly" rating never is.
const REASON_POINTS = 0.5

/** Average score → sets to add or remove next microcycle (−2…+2). */
export function stepOf(score) {
  if (score == null) return 0
  if (score >= 1.5) return 2
  if (score >= 0.5) return 1
  if (score <= -2) return -2
  if (score <= -1) return -1
  return 0
}

/**
 * What the ratings of a run of workouts say about one group: how many sessions answered, the
 * average score, the step it asks for, and the ratings that pushed it (for the "why" line) — each
 * field whose average points reach REASON_POINTS, as `low` (below the neutral three stars: an easy
 * workload, no soreness, a low pump) or `high` (above it).
 */
export function groupSignal(workouts, key) {
  const answers = (workouts || []).map(w => feelOf(w)[key]).filter(Boolean)
  if (!answers.length) return { sessions: 0, score: null, step: 0, reasons: [] }
  const score = Math.round(answers.reduce((s, a) => s + answerScore(a), 0) / answers.length * 100) / 100
  const reasons = []
  for (const f of FEEDBACK_FIELDS) {
    // Averaged over every answer: a field left out of one counts as neutral there.
    const pts = answers.reduce((s, a) => s + (a[f] != null ? FEEDBACK_POINTS[f][a[f] - 1] : 0), 0) / answers.length
    if (Math.abs(pts) >= REASON_POINTS) reasons.push({ f, v: pts > 0 ? 'low' : 'high' })
  }
  return { sessions: answers.length, score, step: stepOf(score), reasons }
}

/** Whether the volume ramp runs (Settings). On unless switched off. */
export const rampOn = S => !!S && S.volumeRamp !== false

// One set a microcycle: the ramp's step for a group with no answers, or answers that did not ask
// to hold (score 0 or better, rounded down to a hold by stepOf).
export const RAMP_STEP = 1

const round1 = v => Math.round((v || 0) * 10) / 10
const cloneRoutines = S => ({ ...S, routines: (S.routines || []).map(r => ({ ...r, ex: (r.ex || []).map(c => ({ ...c })) })) })

// The merged set changes between S and the trial copy it was walked on.
function changesBetween(S, trial) {
  const changes = []
  ;(S.routines || []).forEach((r, ri) => (r.ex || []).forEach((cfg, idx) => {
    const now = trial.routines[ri].ex[idx]
    const from = Math.max(1, Math.round(cfg && cfg.sets) || 1), to = Math.max(1, Math.round(now && now.sets) || 1)
    if (cfg && from !== to) changes.push({ routineId: r.id, routineName: r.name || '', idx, exId: cfg.id, from, to })
  }))
  return changes
}

// Walk `wanted` ({ g, sig, step, source, opts }) in order on a trial copy: each group's nudge sees
// the sets the earlier ones moved. Ramp-only groups that cannot move are left out — the ramp has
// nothing to say about them — while a group the user's answers asked about keeps its reason.
function walk(S, wanted, skip) {
  const trial = cloneRoutines(S)
  const before = plannedVolume(S).groups
  const groups = []
  for (const { g, sig, step, source, opts } of wanted) {
    const off = skip.includes(g.key)
    const p = off ? null : nudgeProposal(trial, g.key, step, opts)
    if (p) applyProposal(trial, p)
    const capped = !off && !p ? nudgeBlocker(trial, g.key, step) || (step > 0 ? 'max' : 'min') : false
    if (capped && source !== 'feedback') continue
    groups.push({ key: g.key, name: g.name, signal: { ...sig, step }, source, skipped: off, capped, changes: p ? p.changes : [] })
  }
  const after = plannedVolume(trial).groups
  for (const x of groups) {
    x.before = round1(before[x.key])
    x.after = x.skipped || x.capped ? x.before : round1(after[x.key])
  }
  return { groups, changes: changesBetween(S, trial) }
}

/**
 * A new mesocycle opening after the deload: every group the plan takes above the bottom of its
 * band comes back down to it, never below, so the ramp has room to climb again.
 */
export function mesoStartPlan(S, { skip = [] } = {}) {
  if (!trainingSteps(S && S.program).length) return { blocked: 'noplan', groups: [], changes: [], kind: 'start' }
  const planned = plannedVolume(S).groups
  const wanted = []
  for (const g of VOLUME_GROUPS) {
    const min = targetOf(g).min
    const over = Math.floor((planned[g.key] || 0) - min)
    if (over >= 1) wanted.push({ g, sig: { sessions: 0, score: null, reasons: [] }, step: -over, source: 'start', opts: { floor: min } })
  }
  return { blocked: null, kind: 'start', ...walk(S, wanted, skip) }
}

/**
 * The set changes the running microcycle's feedback proposes for the next one.
 *
 * `blocked` says why nothing is proposed at all: 'deload' when this microcycle or the next is a
 * deload (the deload already decides the next block's volume, and a deload's answers say nothing
 * about the loading dose), 'none' when no session answered, 'noplan' when there is no calendar
 * programming to hold a planned microcycle — then `groups` still lists what each group asks for,
 * to act on by hand. Otherwise `groups` lists every group that asked for a step — with what it
 * moves the plan from and to, or `capped` with the reason no exercise could take it
 * (nudgeBlocker: 'max', 'min', 'noexercise') — and `changes` the merged set changes of the groups
 * not in `skip`, ready for applyProposal.
 *
 * Groups are walked in panel order on a trial copy, so a later group sees the sets an earlier one
 * already added; only primary movers are touched (nudgeProposal), so they rarely meet.
 */
export function feedbackPlan(S, { skip = [] } = {}) {
  const empty = { blocked: null, groups: [], changes: [] }
  const m = mesoState(S)
  const ramp = rampOn(S)
  if (m.next) return { ...empty, blocked: 'deload' }
  if (m.deload) return ramp ? mesoStartPlan(S, { skip }) : { ...empty, blocked: 'deload' }
  const ws = cycleWorkouts(S).filter(w => !isExtra(w))
  const signals = VOLUME_GROUPS.map(g => ({ g, sig: groupSignal(ws, g.key) }))
  const asked = signals.filter(x => x.sig.sessions > 0)
  const planned = plannedVolume(S).groups
  const wanted = []
  for (const { g, sig } of signals) {
    const band = targetOf(g)
    if (sig.sessions > 0) {
      // Answers asking for more go up to the MRV (nudgeProposal's default); the ramp's own set
      // only to the top of the band.
      if (sig.step) wanted.push({ g, sig, step: sig.step, source: 'feedback' })
      else if (ramp && sig.score >= 0 && (planned[g.key] || 0) >= 1) wanted.push({ g, sig, step: RAMP_STEP, source: 'ramp', opts: { ceil: band.max } })
    } else if (ramp && (planned[g.key] || 0) >= 1) {
      wanted.push({ g, sig, step: RAMP_STEP, source: 'ramp', opts: { ceil: band.max } })
    }
  }
  if (!asked.length && !wanted.length) return { ...empty, blocked: 'none' }
  if (!trainingSteps(S && S.program).length) {
    const groups = wanted.filter(x => x.source === 'feedback')
      .map(({ g, sig }) => ({ key: g.key, name: g.name, signal: sig, source: 'feedback', skipped: false, capped: 'noplan', changes: [] }))
    return { ...empty, blocked: 'noplan', groups, asked: asked.length }
  }
  return { blocked: null, ...walk(S, wanted, skip), asked: asked.length }
}
