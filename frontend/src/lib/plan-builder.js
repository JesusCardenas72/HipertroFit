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
//
// Any split takes days in or out, not only custom: a preset split asked for one more (or one less)
// writes its block out and goes on counted from the sequence (`strategy: 'custom'`), keeping the
// split it came from in `program.split` so it is still named and drawn as that split; back at the
// preset's own count it is the preset again. The user's own splits (`S.splits`, `{ id, name, days }`,
// each day a session kind or a name of its own) are custom blocks with a pattern of days. Every split
// keeps its own sequence (`program.splitSeqs`): switching away saves it, switching back restores it,
// and the sessions themselves are routines shared by all — any of them fits a day of any split.

import { REST, SEQ_WEEK, programMode, emptyProgram } from './program.js'
import { STRATEGIES, microcycleLen, strategyOf, trainingSteps } from './microcycle.js'
import { DEFAULT_GLYPH } from './glyphs.js'
import { uid, todayISO } from './format.js'
import { newFolder } from './folders.js'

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

/** The preset splits, in the order offered, and their names (to translate by the caller). */
export const PRESET_SPLITS = ['full-body', 'upper-lower', 'ppl']
export const SPLIT_NAME = { 'full-body': 'Full body', 'upper-lower': 'Upper / Lower', ppl: 'Push / Pull / Legs', custom: 'Custom' }
const isPreset = key => PRESET_SPLITS.includes(key)

/** One of the user's own splits by id, or null. */
export const userSplit = (S, id) => ((S && S.splits) || []).find(x => x && x.id === id) || null

/**
 * The split the block is planned as: a preset key, the id of one of the user's splits, or 'custom'.
 * A preset strategy is itself; a custom one is the split it carries in `program.split`, when that
 * still names a preset or an existing split of the user's.
 */
export function splitOf(S) {
  const strategy = strategyOf(S)
  if (strategy !== 'custom') return strategy
  const id = S && S.program && S.program.split
  return id && (isPreset(id) || userSplit(S, id)) ? id : 'custom'
}

/** The days a split plans, each a session kind or a name of the user's own. */
export const splitDays = (S, split = splitOf(S)) =>
  SPLIT_PATTERN[split] || (userSplit(S, split) || {}).days || []

/** A split's name, translated with `label` when it is one of the app's. */
export function splitLabel(S, split = splitOf(S), label = x => x) {
  if (SPLIT_NAME[split]) return label(SPLIT_NAME[split])
  const own = userSplit(S, split)
  return own ? own.name : label('Custom')
}

/** A day of a split as a session kind, and the name a new session for it gets. */
export const dayKind = day => (SESSION_KINDS[day] ? day : day ? 'free' : null)
export const dayName = (day, label = x => x) => (SESSION_KINDS[day] ? label(SESSION_KINDS[day].name) : day || label('Session'))

/**
 * How many slots the builder shows: a preset's sessions, or the sequence's own steps — at least the
 * days of the user's split it is planned as, those not given a session yet shown empty.
 */
export function slotCount(S) {
  if (strategyOf(S) !== 'custom') return microcycleLen(S)
  const steps = trainingSteps(S && S.program).length
  const split = splitOf(S)
  return isPreset(split) ? steps : Math.max(steps, splitDays(S, split).length)
}

/**
 * The block's slots: `routineId` (null while the sequence is empty), `repeat` when the slot is a
 * wrap-around of an earlier one (`of`, its index) rather than a step of its own, and `kind`, the
 * session the split plans there (null for custom).
 */
export function builderSlots(S) {
  const steps = trainingSteps(S && S.program)
  const days = splitDays(S)
  // Counted from the sequence, a slot past its steps is a day still to fill, not a repeat.
  const counted = strategyOf(S) === 'custom'
  return Array.from({ length: slotCount(S) }, (_, k) => {
    const own = k < steps.length
    const of = own || !steps.length || counted ? null : k % steps.length
    const routineId = own ? steps[k] : of != null ? steps[of] : null
    return { k, routineId, repeat: of != null, of, kind: dayKind(days[k]), day: days[k] || null }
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
  // Counted from the sequence, any day past its steps is the next one: the sequence has no gaps.
  if (strategyOf(s) === 'custom') return writeOut(p, steps.length + 1, () => routineId, steps.length)
  // A repeat given its own routine back changes nothing.
  if (steps.length && steps[k % steps.length] === routineId) return false
  // The whole block is written out — every slot keeps what it trained, only slot k changes — or the
  // wrap would shift the slots after it onto other routines.
  const upto = steps.length ? Math.max(k + 1, slotCount(s)) : k + 1
  return writeOut(p, upto, j => (j === k ? routineId : steps[j % steps.length]), k)
}

// Write the sequence's training steps out up to `upto`, step j being `pick(j)`; steps up to `need`
// must fit or nothing is written. Under a weekday sequence they go on the free days after the last
// one trained — an earlier one would put a step before slots that already exist and shift every
// one after it; a cycle sequence repeats its own round, rests included.
function writeOut(p, upto, pick, need = upto - 1) {
  const steps = trainingSteps(p)
  const seq = p.seq.slice()
  if (programMode(p) === SEQ_WEEK) {
    let last = seq.reduce((at, step, i) => (step && step !== REST ? i : at), -1)
    for (let j = steps.length; j < upto; j++) {
      const free = seq.findIndex((step, i) => i > last && step === REST)
      if (free < 0) { if (j <= need) return false; break }
      seq[free] = pick(j)
      last = free
    }
  } else if (!steps.length) {
    for (let j = 0; j < upto; j++) seq.push(pick(j))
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

/**
 * Let a preset split's block change its number of days: write it out as the sequence and count it
 * from there (`strategy: 'custom'`), still the split it was (`program.split`). False when a weekday
 * sequence has no room for the days it repeats.
 */
export function unlockBlock(s) {
  const strategy = strategyOf(s)
  if (strategy === 'custom') return true
  if (!s.program) s.program = emptyProgram(todayISO())
  const p = s.program
  if (!Array.isArray(p.seq)) p.seq = []
  const steps = trainingSteps(p)
  const n = microcycleLen(s)
  if (steps.length && steps.length < n && !writeOut(p, n, j => steps[j % steps.length])) return false
  p.strategy = 'custom'
  p.split = strategy
  return true
}

// A preset split back at its own number of days is that preset again — the same slots either way.
function settleBlock(s) {
  const p = s.program
  if (!p || strategyOf(s) !== 'custom' || !isPreset(p.split)) return
  const preset = STRATEGIES.find(x => x.key === p.split)
  if (preset && trainingSteps(p).length === preset.sessions) p.strategy = p.split
}

/**
 * Before a day of the user's split is given a session while earlier days are still empty, those get
 * an empty session each, named after their day (one per distinct day), so the session lands on the
 * day it was picked for: the sequence has no gaps. Returns the sessions created.
 */
export function fillDaysBefore(s, k, label = x => x) {
  if (strategyOf(s) !== 'custom' || !s.program) return []
  const steps = trainingSteps(s.program)
  const days = splitDays(s)
  if (k <= steps.length || !days.length) return []
  const made = {}
  const ids = []
  for (let j = steps.length; j < k; j++) {
    const day = days[j] || 'free'
    if (!made[day]) made[day] = createSession(s, dayKind(day), label, dayName(day, label))
    ids.push(made[day].id)
  }
  if (!writeOut(s.program, k, j => ids[j - steps.length])) {
    const gone = new Set(Object.values(made).map(r => r.id))
    s.routines = s.routines.filter(r => !gone.has(r.id))
    return []
  }
  return Object.values(made)
}

/** Add a day at the end of the block, of any split; a preset one goes on counted from its sequence. */
export function insertSlot(s, routineId) {
  if (!routineId || !unlockBlock(s)) return false
  const ok = assignSlot(s, trainingSteps(s.program).length, routineId)
  settleBlock(s)
  return ok
}

/** Add a slot at the end of the block (custom: a new training step; a weekday sequence takes a free day). */
export function appendSlot(s, routineId) {
  if (!s.program) s.program = emptyProgram(todayISO())
  return assignSlot(s, trainingSteps(s.program).length, routineId)
}

/**
 * Take slot `k` out of the block: a weekday becomes a rest day, a cycle step is removed. A preset
 * split first writes its block out, so the block is a day shorter and every other day keeps what it
 * trains; with no room for that (a full week) only a day of its own can go, the old way.
 */
export function removeSlot(s, k) {
  const p = s.program
  if (!p || !Array.isArray(p.seq)) return false
  const before = { seq: p.seq, strategy: p.strategy, split: p.split }
  unlockBlock(s)
  const i = seqIndexOf(p.seq, k)
  if (i < 0) { Object.assign(p, before); return false }
  p.seq = programMode(p) === SEQ_WEEK ? p.seq.map((step, j) => (j === i ? REST : step)) : p.seq.filter((_, j) => j !== i)
  settleBlock(s)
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

/**
 * The folder the sessions of a split are filed in: the one made for it (`folder.split`), whatever the
 * user has renamed it to since, or a new one named after the split.
 */
export function folderForSplit(s, split = splitOf(s), label = x => x) {
  const found = (s.folders || []).find(f => f && f.split === split)
  if (found) return found.id
  const f = { ...newFolder(splitLabel(s, split, label)), split }
  s.folders = [...(s.folders || []), f]
  return f.id
}

/**
 * Create an empty session of a kind (its name already translated by the caller) and return it,
 * filed in the folder of the split the block is planned as.
 */
export function createSession(s, kind, label = x => x, base) {
  const k = SESSION_KINDS[kind] ? kind : 'free'
  const r = { id: uid(), name: nextSessionName(s.routines, base || label(SESSION_KINDS[k].name)), emoji: SESSION_KINDS[k].glyph, kind: k, ex: [], folder: folderForSplit(s, splitOf(s), label) }
  s.routines = [...(s.routines || []), r]
  return r
}

/**
 * Lay an empty block out for a split: one new session per kind of day it plans (Push, Pull, Legs…).
 * A preset wraps them, so its later days repeat them — no A/B variants until the user gives a day
 * its own; a split of the user's puts one on each of its days. Only for an empty sequence; returns
 * the sessions created.
 */
export function seedSplit(s, split, label = x => x) {
  if (!s.program) s.program = emptyProgram(todayISO())
  if (trainingSteps(s.program).length) return []
  const days = splitDays(s, split)
  const p = s.program
  if (isPreset(split)) { p.strategy = split; p.split = split } else { p.strategy = 'custom'; p.split = split }
  const made = {}
  for (const day of days) if (!made[day]) made[day] = createSession(s, dayKind(day), label, dayName(day, label))
  const ids = isPreset(split) ? Object.values(made).map(r => r.id) : days.map(d => made[d].id)
  if (programMode(p) === SEQ_WEEK) {
    const seq = Array.isArray(p.seq) && p.seq.length ? p.seq.slice() : Array(7).fill(REST)
    // One a day from Monday, a rest day between them while the week has room for it.
    const gap = ids.length * 2 <= seq.length ? 2 : 1
    ids.forEach((id, i) => { if (i * gap < seq.length) seq[i * gap] = id })
    p.seq = seq
  } else p.seq = [...(p.seq || []), ...ids]
  return Object.values(made)
}

/**
 * Plan the block as another split. The sequence of the split left is kept with it, and the one of
 * the split picked comes back as it was left — or an empty block, its days to fill, the first time.
 * The sessions stay: any of them can be put on a day of any split.
 */
export function chooseSplit(s, split) {
  if (!s.program) s.program = emptyProgram(todayISO())
  const p = s.program
  const cur = splitOf(s)
  if (cur === split) return false
  const mode = programMode(p)
  const kept = { ...(p.splitSeqs || {}) }
  kept[cur] = { seq: Array.isArray(p.seq) ? p.seq.slice() : [], strategy: strategyOf(s), mode }
  const back = kept[split]
  p.splitSeqs = kept
  p.seq = back && back.mode === mode ? back.seq.slice() : mode === SEQ_WEEK ? Array(7).fill(REST) : []
  if (isPreset(split)) p.strategy = back && back.mode === mode && back.strategy === 'custom' ? 'custom' : split
  else p.strategy = 'custom'
  p.split = split
  settleBlock(s)
  return true
}

/** The splits whose block puts a routine on some day — the one planned now and those kept aside. */
export function splitsUsing(S, routineId) {
  const p = (S && S.program) || {}
  const cur = splitOf(S)
  const out = []
  if (trainingSteps(p).includes(routineId)) out.push(cur)
  for (const [key, v] of Object.entries(p.splitSeqs || {})) {
    if (key === cur || !(isPreset(key) || key === 'custom' || userSplit(S, key))) continue
    if ((v && v.seq || []).includes(routineId)) out.push(key)
  }
  return out
}

/** Save one of the user's own splits (a new one without `id`); returns its id. */
export function saveUserSplit(s, { id, name, days }) {
  const clean = { name: String(name || '').trim() || 'Split', days: (days || []).filter(Boolean).slice(0, 14) }
  const list = (s.splits || []).slice()
  const i = id ? list.findIndex(x => x && x.id === id) : -1
  if (i >= 0) {
    const was = list[i].name
    list[i] = { ...list[i], ...clean }
    // Its folder follows the new name, unless the user named the folder otherwise.
    for (const f of s.folders || []) if (f && f.split === id && f.name === was) f.name = clean.name
  }
  else list.push({ id: id = uid(), ...clean })
  s.splits = list
  return id
}

/** Delete one of the user's splits; a block planned as it goes on as a custom one, sessions kept. */
export function deleteUserSplit(s, id) {
  s.splits = (s.splits || []).filter(x => x && x.id !== id)
  const p = s.program
  if (!p) return
  if (p.split === id) delete p.split
  if (p.splitSeqs && p.splitSeqs[id]) { const kept = { ...p.splitSeqs }; delete kept[id]; p.splitSeqs = kept }
}

/** The days of the block as planned now, to save it as a split of the user's own. */
export function daysOfBlock(S) {
  const byId = new Map(((S && S.routines) || []).map(r => [r.id, r]))
  return builderSlots(S).map(x => {
    const r = byId.get(x.routineId)
    if (!r) return x.day || 'free'
    return SESSION_KINDS[r.kind] && r.kind !== 'free' ? r.kind : String(r.name || '').replace(/ [A-J]$/, '') || 'free'
  })
}

// What a routine made before kinds existed is called, by kind (Leg Day, Pierna B, Torso…).
const KIND_WORDS = {
  push: /\b(push|empuje)/i, pull: /\b(pull|tir[oó]n)/i, legs: /\b(legs?|piernas?|lower)\b/i,
  upper: /\b(upper|torso)/i, full: /\bfull/i,
}

/** Routines to offer for a slot: those of the slot's kind first, then the rest, each once. */
export function slotCandidates(routines, kind, day) {
  const list = (routines || []).filter(Boolean)
  if (!kind) return list
  const glyph = SESSION_KINDS[kind] && SESSION_KINDS[kind].glyph
  // A day named by the user fits the sessions named after it (Arms → Arms A, Arms B).
  const named = day && !SESSION_KINDS[day] ? String(day).toLowerCase() : null
  const called = KIND_WORDS[kind]
  const fits = r => (named ? String(r.name || '').toLowerCase().startsWith(named)
    : r.kind === kind || (!r.kind && ((glyph && r.emoji === glyph) || (called && called.test(r.name || '')))))
  return [...list.filter(fits), ...list.filter(r => !fits(r))]
}
