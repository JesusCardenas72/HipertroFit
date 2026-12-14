// The Plan screen's microcycle builder: the block laid out as its training slots (D1…Dn), each
// one holding the routine — the session — that day trains.
//
// The slots are read straight from the sequence (S.program.seq), so nothing new is stored: the
// split chosen sets the strategy (lib/microcycle.js), and with it how many sessions close the
// block. A preset split counts its sessions whatever the sequence holds, wrapping around it — the
// same reading plannedVolume does — so a Push / Pull / Legs sequence under PPL (6) trains each
// routine twice. Those wrapped slots are `repeat`: the same session again, which is what "no A/B
// variants" means. Giving one of them another routine (a Push B) writes the sequence out up to that
// slot and puts it there; giving it the same routine again changes nothing. A custom split is the
// sequence itself, any mix of sessions, one slot per training step.
//
// Rest days stay where they are: the slots only number the training steps. A weekday sequence
// keeps its seven days, so a slot past its training days takes the first free day.

import { REST, SEQ_WEEK, programMode, emptyProgram } from './program.js'
import { microcycleLen, strategyOf, trainingSteps } from './microcycle.js'
import { DEFAULT_GLYPH } from './glyphs.js'
import { uid, todayISO } from './format.js'

/** The kinds of session a slot can be planned for, with the name and glyph a new one gets. */
export const SESSION_KINDS = {
  push: { name: 'Push', glyph: 'pushDay' },
  pull: { name: 'Pull', glyph: 'pullDay' },
  legs: { name: 'Legs', glyph: 'legDay' },
  upper: { name: 'Upper', glyph: 'upperDay' },
  full: { name: 'Full body', glyph: 'fullBody' },
  free: { name: 'Session', glyph: DEFAULT_GLYPH },
}
export const KIND_KEYS = Object.keys(SESSION_KINDS)

/** The kind of session each slot of a split is meant for, in order. Custom has no pattern. */
export const SPLIT_PATTERN = {
  'full-body': ['full', 'full', 'full'],
  'upper-lower': ['upper', 'legs', 'upper', 'legs'],
  ppl: ['push', 'pull', 'legs', 'push', 'pull', 'legs'],
  custom: [],
}

/** How many slots the builder shows: the strategy's sessions, or the custom sequence's own steps. */
export function slotCount(S) {
  const strategy = strategyOf(S)
  return strategy === 'custom' ? trainingSteps(S && S.program).length : microcycleLen(S)
}

/**
 * The block's slots: `routineId` (null while the sequence is empty), `repeat` when the slot is a
 * wrap-around of an earlier one (`of`, its index) rather than a step of its own, and `kind`, the
 * session the split plans there (null for custom).
 */
export function builderSlots(S) {
  const steps = trainingSteps(S && S.program)
  const pattern = SPLIT_PATTERN[strategyOf(S)] || []
  return Array.from({ length: slotCount(S) }, (_, k) => {
    const own = k < steps.length
    const of = own || !steps.length ? null : k % steps.length
    return { k, routineId: steps.length ? steps[k % steps.length] : null, repeat: of != null, of, kind: pattern[k] || null }
  })
}

/** How many slots of the block a routine fills: each of its sets counts that many times. */
export const timesInBlock = (S, routineId) => builderSlots(S).filter(x => x.routineId === routineId).length

// Index in seq of the k-th training step, or -1.
function seqIndexOf(seq, k) {
  let n = -1
  for (let i = 0; i < seq.length; i++) if (seq[i] && seq[i] !== REST && ++n === k) return i
  return -1
}

/* ---- mutations: run inside useStore.update on the draft state; each returns whether it changed ---- */

/**
 * Put `routineId` in slot `k`. A slot past the sequence's own steps first gets the sequence written
 * out up to it — the steps it already repeats, rests included — so the slots before it keep what they
 * train. Under a weekday sequence those go on the free days after the last one trained; with none
 * left it refuses.
 */
export function assignSlot(s, k, routineId) {
  if (!routineId || k < 0) return false
  if (!s.program) s.program = emptyProgram(todayISO())
  const p = s.program
  if (!Array.isArray(p.seq)) p.seq = []
  const steps = trainingSteps(p)
  if (k < steps.length) {
    const i = seqIndexOf(p.seq, k)
    if (p.seq[i] === routineId) return false
    p.seq = p.seq.map((step, j) => (j === i ? routineId : step))
    return true
  }
  // A repeat given its own routine back changes nothing.
  if (steps.length && steps[k % steps.length] === routineId) return false
  // The whole block is written out — every slot keeps what it trained, only slot k changes — or the
  // wrap would shift the slots after it onto other routines.
  const upto = steps.length ? Math.max(k + 1, slotCount(s)) : k + 1
  const pick = j => (j === k ? routineId : steps[j % steps.length])
  const seq = p.seq.slice()
  if (programMode(p) === SEQ_WEEK) {
    // Only the free days after the last one trained: an earlier one would put the new slot before
    // slots that already exist and shift every one after it.
    let last = seq.reduce((at, step, i) => (step && step !== REST ? i : at), -1)
    for (let j = steps.length; j < upto; j++) {
      const free = seq.findIndex((step, i) => i > last && step === REST)
      if (free < 0) { if (j <= k) return false; break }
      seq[free] = pick(j)
      last = free
    }
  } else if (!steps.length) {
    seq.push(routineId)
  } else {
    const round = p.seq.slice()
    let count = steps.length
    for (let i = 0; count < upto; i++) {
      const step = round[i % round.length]
      if (step && step !== REST) { seq.push(pick(count)); count++ } else seq.push(step)
    }
  }
  p.seq = seq
  return true
}

/** Add a slot at the end of the block (custom: a new training step; a weekday sequence takes a free day). */
export function appendSlot(s, routineId) {
  if (!s.program) s.program = emptyProgram(todayISO())
  return assignSlot(s, trainingSteps(s.program).length, routineId)
}

/** Take slot `k` out of the sequence: a weekday becomes a rest day, a cycle step is removed. */
export function removeSlot(s, k) {
  const p = s.program
  if (!p || !Array.isArray(p.seq)) return false
  const i = seqIndexOf(p.seq, k)
  if (i < 0) return false
  p.seq = programMode(p) === SEQ_WEEK ? p.seq.map((step, j) => (j === i ? REST : step)) : p.seq.filter((_, j) => j !== i)
  return true
}

/** Swap slot `k` with the one `dir` (±1) away, both steps of their own; rest days stay put. */
export function moveSlot(s, k, dir) {
  const p = s.program
  if (!p || !Array.isArray(p.seq)) return false
  const a = seqIndexOf(p.seq, k), b = seqIndexOf(p.seq, k + dir)
  if (a < 0 || b < 0) return false
  const seq = p.seq.slice()
  ;[seq[a], seq[b]] = [seq[b], seq[a]]
  p.seq = seq
  return true
}

/** The name for a new session of a kind: its base name with the first free letter — Push A, Push B… */
export function nextSessionName(routines, base) {
  const names = new Set((routines || []).map(r => r && r.name))
  for (const letter of 'ABCDEFGHIJ') if (!names.has(base + ' ' + letter)) return base + ' ' + letter
  return base
}

/** Create an empty session of a kind (its name already translated by the caller) and return it. */
export function createSession(s, kind, label = x => x) {
  const k = SESSION_KINDS[kind] ? kind : 'free'
  const r = { id: uid(), name: nextSessionName(s.routines, label(SESSION_KINDS[k].name)), emoji: SESSION_KINDS[k].glyph, kind: k, ex: [] }
  s.routines = [...(s.routines || []), r]
  return r
}

/**
 * Lay an empty block out for a split: one new session per kind it plans (Push, Pull, Legs…), in
 * order, so the wrapped slots repeat them — no A/B variants until the user gives a slot its own.
 * Only for an empty sequence; returns the sessions created.
 */
export function seedSplit(s, split, label = x => x) {
  if (trainingSteps(s.program).length) return []
  const kinds = [...new Set(SPLIT_PATTERN[split] || [])]
  const made = kinds.map(kind => createSession(s, kind, label))
  if (!s.program) s.program = emptyProgram(todayISO())
  const p = s.program
  if (programMode(p) === SEQ_WEEK) {
    const seq = Array.isArray(p.seq) && p.seq.length ? p.seq.slice() : Array(7).fill(REST)
    // One a day from Monday, a rest day between them while the week has room for it.
    const gap = made.length * 2 <= seq.length ? 2 : 1
    made.forEach((r, i) => { if (i * gap < seq.length) seq[i * gap] = r.id })
    p.seq = seq
  } else p.seq = [...(p.seq || []), ...made.map(r => r.id)]
  return made
}

/** Routines to offer for a slot: those of the slot's kind first, then the rest, each once. */
export function slotCandidates(routines, kind) {
  const list = (routines || []).filter(Boolean)
  if (!kind) return list
  const glyph = SESSION_KINDS[kind] && SESSION_KINDS[kind].glyph
  const fits = r => r.kind === kind || (!r.kind && glyph && r.emoji === glyph)
  return [...list.filter(fits), ...list.filter(r => !fits(r))]
}
