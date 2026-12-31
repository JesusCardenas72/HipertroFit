// The whole training history as one Markdown file an outside AI can read: a coaching prompt,
// the app's own context (rules, bands, findings) and the logged training as CSV tables.
//
// ai-digest.js is the short version — a few thousand tokens, 12 weeks, six sessions spelled out —
// built to be pasted into a chat. This is the long one, for a file attached to an assistant that
// reads files (ChatGPT, Gemini, Claude…): every work set in the chosen range.
//
// Same principle as the digest: the model interprets, it does not compute. Every figure a coach
// would need (effective sets per group and microcycle, frequency per group and week, RIR coverage,
// estimated 1RMs) is worked out here with the same helpers the screens use — setCredit for the
// per-group credit, isEffectiveSet / isHardSet for effort, cycleHistory for the microcycles — so
// what the assistant reads is what the app shows. One file, not several: the share sheet on the
// mobile build takes one, and the project adds no zip dependency.
//
// Anonymous like the digest: no profile name, account, ids or notes. Dates and routine names stay,
// as they do in the digest.

import { VOLUME_GROUPS, targetOf, volumeStatus, setCredit, isEffectiveSet, EFFECTIVE_RIR, volumeMethod } from './volume.js'
import { rirOf, isHardSet, HARD_RIR } from './effort.js'
import { isWarmupRow, modeForSet, dropsOf, clustersOf, isRestPauseSet } from './workout-model.js'
import { setKindOf } from './set-kind.js'
import { estimate1RM, REP_CAP } from './onerm.js'
import { cycleHistory } from './cycle-history.js'
import { addDays, strategyOf, microcycleLen, isExtra } from './microcycle.js'
import { isPartial } from './workout-parts.js'
import { isDeloadWorkout, DELOAD_AFTER, DELOAD_MAX, DELOAD_PCT } from './mesocycle.js'
import { classifyExercise } from './exercise-class.js'
import { isPerSide, isBw } from './history.js'
import { EXIDX } from './exercises.js'
import { mondayOf, todayISO } from './format.js'
import { nutritionShared, weeklyNutrition } from './nutrition-stats.js'
import { buildDigest } from './ai-digest.js'
import { LANGS } from './i18n-core.js'
import { exKey } from './exercise-links.js'

/** Look-back choices, in weeks; 0 is the whole history. */
export const EXPORT_RANGES = [12, 26, 52, 0]
export const EXPORT_DEFAULT = 12
/** A session "hits" a muscle group (frequency) when it credits it at least this many effective sets. */
export const STIMULUS_SETS = 1

const round1 = v => Math.round(v * 10) / 10
const byDate = (a, b) => String(a.d).localeCompare(String(b.d)) || (a.start || 0) - (b.start || 0)

// Catalogue name, else whatever the logged entry remembers, else the id (same as the digest's).
const defaultName = (id, entry) =>
  (EXIDX[id] && EXIDX[id].n) || (entry && (entry.muscleSnapshot?.n || entry.exercise?.n || entry.n)) || id

// The routine config a logged entry was trained with, with its id — what isPerSide / isBw read.
const cfgOf = e => ({ ...(e.target || {}), id: e.id })
const exerciseOf = (e, name) => EXIDX[e.id] || e.muscleSnapshot || e.exercise || { id: e.id, n: name }
const workSets = e => (e.sets || []).filter(s => s && s.done && !isWarmupRow(s))

/* ------------------------------------------------------------------ CSV ---- */

const cell = v => {
  if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return ''
  const s = String(v)
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

/** Rows of objects as CSV, in the order `columns` gives. Empty values stay empty. */
export function toCSV(columns, rows) {
  return [columns.join(','), ...rows.map(r => columns.map(c => cell(r[c])).join(','))].join('\n')
}

/* ---------------------------------------------------------------- range ---- */

/**
 * The days and sessions a look-back of `weeks` covers, ending today: { from, to, workouts }, the
 * workouts oldest first. `weeks` 0 (or anything not positive) is the whole history.
 */
export function exportRange(S, weeks = EXPORT_DEFAULT, today = todayISO()) {
  const all = ((S && S.workouts) || []).filter(w => w && w.d && String(w.d) <= today).sort(byDate)
  const from = weeks > 0 ? addDays(today, -weeks * 7 + 1) : (all[0] ? String(all[0].d) : today)
  return { from, to: today, workouts: all.filter(w => String(w.d) >= from) }
}

/* ------------------------------------------------------------- one set ---- */

// The reps a 1RM estimate may read off a set: per side for unilateral work (the log holds the
// total of both), and for a rest-pause row only the activation set (its `r` includes the bursts).
function estimateReps(s, perSide) {
  let r = Number(s.r) || 0
  if (isRestPauseSet(s)) r -= clustersOf(s).reduce((n, c) => n + (Number(c && c.r) || 0), 0)
  return perSide ? r / 2 : r
}

/** A work set's estimated 1RM, or null where an estimate would not be honest. */
export function setE1rm(s, cfg, target = cfg) {
  if (modeForSet(s, target) !== 'reps' || isBw(cfg)) return null
  return estimate1RM(s.w, estimateReps(s, isPerSide(cfg)))
}

function timeText(s, mode) {
  if (mode === 'time' && s.sec != null) return s.sec + 's'
  if (mode === 'cardio' && s.min != null) return s.min + 'min' + (s.speed ? '@' + s.speed + 'km/h' : '')
  return ''
}

function extraText(s) {
  const drops = dropsOf(s)
  if (drops.length) return 'drops ' + drops.map(d => (Number(d.w) || 0) + 'x' + (Number(d.r) || 0)).join(' ')
  const bursts = clustersOf(s)
  if (bursts.length) return 'bursts ' + bursts.map(c => Number(c.r) || 0).join('+')
  return ''
}

/* --------------------------------------------------------------- tables ---- */

// Every work set of the whole history as a set row, each with the workout it belongs to (`_w`).
// The whole history, because `pct_prev_best` reads the load against the best estimated 1RM of
// that exercise in the sessions *before* this one — so the set that sets a new best is not 100% of
// itself, and the first session of a range still has a previous best to be read against.
function scanSets(S, nameOf = defaultName) {
  const best = {}
  const rows = []
  for (const w of ((S && S.workouts) || []).slice().sort(byDate)) {
    const sessionBest = {}
    for (const e of w.entries || []) {
      const key = exKey(e.id)   // the same exercise from another database is the same lift
      const cfg = cfgOf(e)
      const target = e.target || {}
      const per = isPerSide(cfg)
      let n = 0
      for (const s of workSets(e)) {
        n++
        const est = setE1rm(s, cfg, target)
        if (est != null) sessionBest[key] = Math.max(sessionBest[key] || 0, est)
        const mode = modeForSet(s, target)
        const rir = rirOf(s)
        const prev = best[key]
        rows.push({
          _w: w,
          date: w.d,
          exercise: nameOf(e.id, e),
          set: n,
          kind: setKindOf(s),
          load: mode === 'cardio' ? null : Number(s.w) || 0,
          reps: mode === 'reps' ? Number(s.r) || 0 : null,
          per_side: mode === 'reps' && per ? round1((Number(s.r) || 0) / 2) : null,
          time: timeText(s, mode),
          rir,
          effective: isEffectiveSet(s) ? 1 : 0,
          hard: isHardSet(s) ? 1 : 0,
          e1rm: est,
          pct_prev_best: est != null && prev ? Math.round((Number(s.w) || 0) / prev * 100) : null,
          extra: extraText(s),
        })
      }
    }
    for (const id in sessionBest) best[id] = Math.max(best[id] || 0, sessionBest[id])
  }
  return rows
}

/** One row per work set in the range, with the microcycle it was trained in. */
export function setRows(S, range, nameOf = defaultName, micro = microOf(S), all = scanSets(S, nameOf)) {
  const inRange = new Set(range.workouts)
  return all.filter(r => inRange.has(r._w)).map(({ _w, ...r }) => ({ ...r, micro: micro.get(_w)?.micro ?? null }))
}
export const SET_COLUMNS = ['date', 'micro', 'exercise', 'set', 'kind', 'load', 'reps', 'per_side', 'time', 'rir', 'effective', 'hard', 'e1rm', 'pct_prev_best', 'extra']

// Which microcycle each workout belongs to (cycleHistory), as { micro, in_meso, cycle }.
function microOf(S) {
  const map = new Map()
  for (const c of cycleHistory(S)) {
    for (const w of c.workouts || []) map.set(w, { micro: c.id + 1, in_meso: c.n, cycle: c })
  }
  return map
}

/** One row per session in the range. */
export function sessionRows(S, range, micro = microOf(S)) {
  return range.workouts.map(w => {
    const m = micro.get(w)
    return {
      date: w.d,
      week: mondayOf(w.d),
      micro: m ? m.micro : null,
      routine: w.name || '',
      minutes: w.end && w.start ? Math.round((w.end - w.start) / 60000) : null,
      work_sets: (w.entries || []).reduce((n, e) => n + workSets(e).length, 0),
      deload_pct: isDeloadWorkout(w) ? Math.round(Number(w.deload) * 100) : null,
      extra: isExtra(w) ? 1 : 0,
      rir_goal: w.rirGoal != null ? w.rirGoal : null,
      bodyweight: Number(w.bw) > 0 ? Number(w.bw) : null,
    }
  })
}
export const SESSION_COLUMNS = ['date', 'week', 'micro', 'routine', 'minutes', 'work_sets', 'deload_pct', 'extra', 'rir_goal', 'bodyweight']

/**
 * Per muscle group across a set of workouts: effective sets, hard sets and the credit-weighted
 * RIR, credited exactly as groupVolume credits them (setCredit: strongest involvement per group,
 * secondary muscles at their fraction, direct-only groups only on a primary). Also the work sets,
 * how many were rated and the plain average RIR, for the coverage figures.
 */
export function tally(workouts) {
  const groups = {}
  for (const g of VOLUME_GROUPS) groups[g.key] = { effective: 0, hard: 0, rirSum: 0, rirWeight: 0 }
  let sets = 0, rated = 0, rirSum = 0, hard = 0
  for (const w of workouts || []) {
    for (const e of w.entries || []) {
      const credit = setCredit(e)
      for (const s of workSets(e)) {
        sets++
        const r = rirOf(s)
        const eff = isEffectiveSet(s)
        const isHard = isHardSet(s)
        if (r != null) { rated++; rirSum += r }
        if (isHard) hard++
        for (const key in credit) {
          const c = credit[key]
          if (!c || !groups[key]) continue
          if (eff) groups[key].effective += c
          if (isHard) groups[key].hard += c
          if (r != null) { groups[key].rirSum += r * c; groups[key].rirWeight += c }
        }
      }
    }
  }
  return { groups, sets, rated, hard, rirAvg: rated ? rirSum / rated : null }
}

const pctOf = (n, d) => (d ? Math.round(n / d * 100) : null)
const groupRir = g => (g.rirWeight ? round1(g.rirSum / g.rirWeight) : null)

/** The microcycles that hold any session in the range, oldest first. */
function cyclesIn(S, range) {
  return cycleHistory(S).slice().reverse()
    .filter(c => (c.workouts || []).some(w => String(w.d) >= range.from && String(w.d) <= range.to))
}

/**
 * One row per microcycle touching the range. Counted over the whole microcycle, even where the
 * range cuts into it, so the figures match the app's. The running one has no `end` yet.
 */
export function microcycleRows(S, range) {
  return cyclesIn(S, range).map(c => {
    const t = tally(c.workouts)
    return {
      micro: c.id + 1,
      in_meso: c.n,
      start: c.start,
      end: c.end || null,
      strategy: c.strategy,
      planned_sessions: c.len,
      sessions: c.sessions,
      extra_sessions: (c.workouts || []).filter(isExtra).length,
      deload: c.deload ? 1 : 0,
      work_sets: t.sets,
      rated_pct: pctOf(t.rated, t.sets),
      rir_avg: t.rated ? round1(t.rirAvg) : null,
      hard_pct: pctOf(t.hard, t.rated),
    }
  })
}
export const MICRO_COLUMNS = ['micro', 'in_meso', 'start', 'end', 'strategy', 'planned_sessions', 'sessions', 'extra_sessions', 'deload', 'work_sets', 'rated_pct', 'rir_avg', 'hard_pct']

/**
 * One row per microcycle and muscle group: effective and hard sets, credit-weighted RIR and the
 * status against the group's own band. A microcycle still running whose sessions are not all done
 * is 'running', not 'low' — a block half trained is not short of volume yet.
 */
export function microcycleVolumeRows(S, range) {
  const rows = []
  for (const c of cyclesIn(S, range)) {
    const t = tally(c.workouts)
    const judged = !c.current || c.sessions >= (c.len || microcycleLen(S))
    for (const g of VOLUME_GROUPS) {
      const v = t.groups[g.key]
      const eff = round1(v.effective)
      rows.push({
        micro: c.id + 1,
        group: g.key,
        effective_sets: eff,
        hard_sets: round1(v.hard),
        rir_avg: groupRir(v),
        status: judged ? volumeStatus(eff, targetOf(g)) : 'running',
      })
    }
  }
  return rows
}
export const MICRO_VOLUME_COLUMNS = ['micro', 'group', 'effective_sets', 'hard_sets', 'rir_avg', 'status']

// Every Monday from the week of `from` to the week of `to`, so a week without training shows up
// as a row of zeros instead of silently missing.
function mondays(from, to) {
  const out = []
  for (let d = mondayOf(from), end = mondayOf(to); d <= end; d = addDays(d, 7)) out.push(d)
  return out
}

/** One row per calendar week (Monday) in the range, empty weeks included. */
export function weekRows(range) {
  const byWeek = new Map(mondays(range.from, range.to).map(k => [k, []]))
  for (const w of range.workouts) { const k = mondayOf(w.d); if (byWeek.has(k)) byWeek.get(k).push(w) }
  return [...byWeek].map(([week, ws]) => {
    const t = tally(ws)
    return {
      week,
      sessions: ws.filter(w => !isExtra(w) && !isPartial(w)).length,
      extra_sessions: ws.filter(isExtra).length,
      work_sets: t.sets,
      rated_pct: pctOf(t.rated, t.sets),
      rir_avg: t.rated ? round1(t.rirAvg) : null,
      hard_pct: pctOf(t.hard, t.rated),
    }
  })
}
export const WEEK_COLUMNS = ['week', 'sessions', 'extra_sessions', 'work_sets', 'rated_pct', 'rir_avg', 'hard_pct']

/**
 * Frequency per muscle group and week: the sessions that hit the group (STIMULUS_SETS effective
 * sets or more in that session) and its effective sets that week. Pairs with no work at all are
 * left out; the prompt says a missing pair means zero.
 */
export function weekGroupRows(range) {
  const rows = []
  const byWeek = new Map()
  for (const w of range.workouts) { const k = mondayOf(w.d); (byWeek.get(k) || byWeek.set(k, []).get(k)).push(w) }
  for (const [week, ws] of [...byWeek].sort((a, b) => a[0].localeCompare(b[0]))) {
    const hits = {}, sets = {}
    for (const w of ws) {
      const t = tally([w])
      for (const g of VOLUME_GROUPS) {
        const eff = t.groups[g.key].effective
        sets[g.key] = (sets[g.key] || 0) + eff
        if (eff >= STIMULUS_SETS) hits[g.key] = (hits[g.key] || 0) + 1
      }
    }
    for (const g of VOLUME_GROUPS) {
      if (!sets[g.key]) continue
      rows.push({ week, group: g.key, sessions_hit: hits[g.key] || 0, effective_sets: round1(sets[g.key]) })
    }
  }
  return rows
}
export const WEEK_GROUP_COLUMNS = ['week', 'group', 'sessions_hit', 'effective_sets']

/**
 * One row per exercise trained in the range: its class, how it is logged, what one work set
 * credits each group, and the estimated-1RM trend over the range (best per session, as setRows
 * estimates it).
 */
export function exerciseRows(S, range, nameOf = defaultName) {
  const seen = new Map()
  for (const w of range.workouts) {
    for (const e of w.entries || []) {
      const sets = workSets(e)
      if (!sets.length) continue
      let x = seen.get(exKey(e.id))
      if (!x) {
        const name = nameOf(e.id, e)
        const cfg = cfgOf(e)
        const credit = setCredit(e)
        seen.set(exKey(e.id), x = {
          exercise: name,
          class: classifyExercise(exerciseOf(e, name)),
          mode: modeForSet(sets[0], e.target || {}),
          unilateral: isPerSide(cfg) ? 1 : 0,
          bodyweight: isBw(cfg) ? 1 : 0,
          groups: VOLUME_GROUPS.filter(g => credit[g.key] > 0).map(g => g.key + ':' + round1(credit[g.key])).join(' '),
          sessions: 0, work_sets: 0, points: [],
        })
      }
      x.sessions++
      x.work_sets += sets.length
      const cfg = cfgOf(e)
      const best = Math.max(0, ...sets.map(s => setE1rm(s, cfg, e.target || {}) || 0))
      if (best > 0) x.points.push(best)
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.work_sets - a.work_sets || a.exercise.localeCompare(b.exercise))
    .map(({ points, ...x }) => {
      if (!points.length) return x
      const first = points[0], last = points[points.length - 1]
      return { ...x, e1rm_first: first, e1rm_last: last, e1rm_best: Math.max(...points), e1rm_change_pct: points.length > 1 ? round1((last - first) / first * 100) : null }
    })
}
/**
 * One row per exercise and session in the range — the series a strength chart draws, already
 * reduced from the sets so a report does not have to carry every set: work sets, heaviest load,
 * total reps, best estimated 1RM and average RIR of that exercise that day.
 */
export function exerciseSessionRows(S, range, nameOf = defaultName, micro = microOf(S), all = scanSets(S, nameOf)) {
  const inRange = new Set(range.workouts)
  const byWorkout = new Map()
  for (const r of all) {
    if (!inRange.has(r._w)) continue
    const byEx = byWorkout.get(r._w) || byWorkout.set(r._w, new Map()).get(r._w)
    let x = byEx.get(r.exercise)
    if (!x) {
      byEx.set(r.exercise, x = {
        date: r.date, micro: micro.get(r._w)?.micro ?? null, exercise: r.exercise,
        work_sets: 0, top_load: null, total_reps: null, best_e1rm: null, rirSum: 0, rirN: 0,
      })
    }
    x.work_sets++
    if (r.load != null) x.top_load = Math.max(x.top_load ?? 0, r.load)
    if (r.reps != null) x.total_reps = (x.total_reps ?? 0) + r.reps
    if (r.e1rm != null) x.best_e1rm = Math.max(x.best_e1rm ?? 0, r.e1rm)
    if (r.rir != null) { x.rirSum += r.rir; x.rirN++ }
  }
  return [...byWorkout.values()].flatMap(m => [...m.values()])
    .map(({ rirSum, rirN, ...x }) => ({ ...x, rir_avg: rirN ? round1(rirSum / rirN) : null }))
}
export const EXERCISE_SESSION_COLUMNS = ['date', 'micro', 'exercise', 'work_sets', 'top_load', 'total_reps', 'best_e1rm', 'rir_avg']

/** Load zones of pct_prev_best, as [column, lower bound inclusive]. */
const LOAD_ZONES = [['load_85plus', 85], ['load_75_85', 75], ['load_60_75', 60], ['load_under_60', -Infinity]]

/**
 * How hard each microcycle was, as counts of work sets: by RIR (whole steps, 4 and more together,
 * as the Stats histogram bins them; unrated apart) and by relative load (pct_prev_best zones; sets
 * without an estimate apart). Counted over the whole microcycle, like the microcycles table.
 */
export function effortRows(S, range, nameOf = defaultName, all = scanSets(S, nameOf)) {
  return cyclesIn(S, range).map(c => {
    const inCycle = new Set(c.workouts)
    const row = { micro: c.id + 1, rir_0: 0, rir_1: 0, rir_2: 0, rir_3: 0, rir_4plus: 0, unrated: 0, load_under_60: 0, load_60_75: 0, load_75_85: 0, load_85plus: 0, load_no_estimate: 0 }
    for (const r of all) {
      if (!inCycle.has(r._w)) continue
      if (r.rir == null) row.unrated++
      else row[r.rir >= 4 ? 'rir_4plus' : 'rir_' + Math.max(0, Math.floor(r.rir))]++
      if (r.pct_prev_best == null) row.load_no_estimate++
      else row[LOAD_ZONES.find(([, min]) => r.pct_prev_best >= min)[0]]++
    }
    return row
  })
}
export const EFFORT_COLUMNS = ['micro', 'rir_0', 'rir_1', 'rir_2', 'rir_3', 'rir_4plus', 'unrated', 'load_under_60', 'load_60_75', 'load_75_85', 'load_85plus', 'load_no_estimate']

export const EXERCISE_COLUMNS = ['exercise', 'class', 'mode', 'unilateral', 'bodyweight', 'groups', 'sessions', 'work_sets', 'e1rm_first', 'e1rm_last', 'e1rm_best', 'e1rm_change_pct']

/* -------------------------------------------------------------- context ---- */

/**
 * What the tables cannot say on their own: the range, the rules and bands the app judges by, and
 * the digest's own reading (mesocycle, progression, findings…) for the same range.
 */
export function exportContext(S, range, { weeks, today, nameOf = defaultName } = {}) {
  const span = Math.max(1, Math.ceil((Date.parse(range.to + 'T12:00:00') - Date.parse(range.from + 'T12:00:00')) / (7 * 86400000)))
  const digest = buildDigest(S, { today, now: Date.parse(today + 'T23:59:59'), weeks: weeks > 0 ? weeks : span, nameOf })
  return {
    generated: today,
    unit: (S && S.unit) || 'kg',
    range: { from: range.from, to: range.to, weeks: weeks > 0 ? weeks : 'all', sessions: range.workouts.length },
    rules: {
      effective_set: `completed work set at RIR <= ${EFFECTIVE_RIR}; unrated sets count as effective; warm-ups never count`,
      hard_set: `RIR <= ${HARD_RIR}`,
      frequency_hit: `a session hits a group when it credits it at least ${STIMULUS_SETS} effective set`,
      volume_window: 'the microcycle (a number of sessions), not the calendar week',
      volume_method: volumeMethod(),
      deload: `suggested after ${DELOAD_AFTER} loading microcycles, required after ${DELOAD_MAX}; ${Math.round(DELOAD_PCT.min * 100)}–${Math.round(DELOAD_PCT.max * 100)}% less work`,
      e1rm: `Epley; per side for unilateral work; activation set only for rest-pause; none above ${REP_CAP} reps, for bodyweight, timed or cardio sets`,
    },
    microcycle: { strategy: strategyOf(S), sessions: microcycleLen(S) },
    groups: VOLUME_GROUPS.map(g => ({
      key: g.key,
      name: g.name,
      target: targetOf(g),
      ...(g.ref ? { reference: { maintenance: g.ref.mv, max_recoverable: g.ref.mrv, frequency_per_week: g.ref.freq, reps: g.ref.reps } } : {}),
      ...(g.priority ? { priority: g.priority } : {}),
      ...(g.direct ? { direct_sets_only: true } : {}),
    })),
    mesocycle: digest.mesocycle,
    adherence: digest.adherence,
    progression: digest.progression,
    bodyweight: digest.bodyweight,
    ...(digest.nutrition ? { nutrition: digest.nutrition } : {}),
    routines: digest.routines,
    findings: digest.findings,
  }
}

/* --------------------------------------------------------------- prompt ---- */

/** How the answer is asked for: an interactive HTML report (default) or plain text. */
export const REPORT_FORMATS = ['html', 'text']

// The deliverable when the answer is a report: one self-contained HTML file the assistant shows
// rendered (artifact / canvas) or hands over to be opened in a browser. Its data comes from the
// summary tables, which are small on purpose — a report that carried every set would not fit in
// one answer and would be cut off half-written. Charts are inline SVG, so it works offline and in
// sandboxes that block outside scripts.
function htmlReportSpec(language) {
  return [
    '## What to deliver: an interactive HTML report',
    'Deliver the whole analysis (sections 0 to 6) as ONE self-contained, interactive HTML file: a professional training dashboard I can open in a browser.',
    '',
    'Delivery',
    '- If this chat can show rendered HTML (an artifact, a canvas or a preview), create the report there so it opens rendered straight away. Otherwise reply with the complete file in a single ```html code block, followed by one line telling me to save it as "training-report.html" and open it in my browser.',
    '- One file and nothing else: HTML, CSS and JavaScript inline. No external libraries, fonts, images or network requests: draw every chart with inline SVG and plain JavaScript, so it works offline too.',
    '- Write the complete file. Never truncate it and never leave placeholders such as "...", "rest of the data" or "add more here". If space is tight, drop decoration before data and data before analysis: cap the strength section at the 8 exercises with the most work sets.',
    '',
    'Data',
    '- Embed the data the charts need as one JSON object in a <script> tag, copied from these tables: sessions, microcycles, microcycle_volume, effort_by_microcycle, weeks, week_groups, exercises and exercise_sessions (the main exercises), plus context.groups and context.findings. Do NOT embed the sets table: use it for your analysis only.',
    '- Every chart and table reads from that object. Never invent, smooth or fill in values; a missing value is shown as missing ("—"), never as zero.',
    `- Write all the text yourself (labels, summary, conclusions, recommendations) in ${language}, quoting the figures it relies on.`,
    '',
    'Layout, in this order',
    '1. Header: title, period, number of sessions, date generated, and a light / dark theme switch (dark by default).',
    '2. KPI cards: sessions per week, average effective sets per microcycle, hard-set share, average RIR with its rated coverage, best e1RM change among the main lifts, deload status. Each with a small sparkline of its trend and a colour verdict.',
    '3. Executive summary (5 lines) and the app\'s findings as badges.',
    '4. One section per area, reachable from a sticky navigation bar (tabs on narrow screens): Data quality, Frequency, Volume, Intensity, Strength, Interactions, Strengths & weaknesses, Recommendations. Each section opens with its conclusions in 2 to 4 lines, then the charts that prove them.',
    '',
    'Charts, all interactive',
    '- Volume: effective sets per group and microcycle as bars with each group\'s band drawn as a shaded range behind them; a heatmap group x microcycle coloured by status (low / ok / high / running); a switch between effective and hard sets.',
    '- Frequency: sessions per week as bars with the average line; a heatmap week x group of the sessions that hit each group; effective sets per hit, per group.',
    '- Intensity: RIR distribution per microcycle as stacked bars; average RIR and hard-set share per week as lines; load zones per microcycle as stacked bars.',
    '- Strength: e1RM over time with an exercise picker, the best mark highlighted and stalls marked; a sortable table of e1RM change per exercise.',
    '- Interactions: per group, effective sets per microcycle against average RIR (scatter); volume and RIR per microcycle on two axes.',
    '- Balance: ratio bars for push / pull, chest / back, quads / hamstrings and biceps / triceps against 1 : 1, wherever the groups exist in the data.',
    '',
    'Interaction',
    '- Global filters that update every chart at once: muscle groups (multi-select chips), microcycle range, and a switch to include or leave out deload microcycles.',
    '- Tooltips with the exact value, unit and period on hover and on tap; legends that show or hide a series on click; sortable tables; every control reachable by keyboard.',
    '- Recommendations as cards (priority, variable, change, why with its figure, how to check it in 4 weeks), filterable by variable: volume / frequency / intensity. Strengths and weaknesses as a table with coloured verdict badges.',
    '- At the end of the report, the questions you need me to answer to refine the plan.',
    '',
    'Design',
    '- Professional and attractive, like a premium analytics product: a clean grid, generous spacing, rounded cards with soft shadows, a system font stack, a clear typographic hierarchy and tabular numbers.',
    '- Colour with meaning: one consistent colour per muscle group in every chart; status colours green (ok), orange (low), red (high), grey (running or no data); good contrast in both themes.',
    '- Responsive from a 360 px phone to a wide desktop; charts resize with their container; it prints cleanly.',
    '- Subtle transitions only; nothing that animates on its own.',
    '',
  ]
}

/**
 * The coaching instructions that open the file. English like ai-prompt.js; the answer comes back
 * in `lang`. `report` 'html' asks for an interactive HTML dashboard, 'text' for a written review.
 */
export function exportPrompt({ lang = 'en', unit = 'kg', report = 'html', nutrition = false } = {}) {
  const language = LANGS[lang] || LANGS.en
  const html = report !== 'text'
  return [
    'You are an experienced personal trainer and strength and hypertrophy coach. Below is my training log, exported from HipertroFit, a gym tracker.',
    'Review it EXHAUSTIVELY, as a coach would, organised around the three training variables: VOLUME, FREQUENCY and INTENSITY.',
    '',
    'The data does not include my goal, training age, equipment, schedule or injuries. Analyse the data anyway; ask me for any of those only where a recommendation depends on it.',
    '',
    '## How the app trains (use these rules, do not replace them with others)',
    `- Volume is counted in effective sets: completed work sets at RIR <= ${EFFECTIVE_RIR}. Unrated sets count as effective. Warm-ups never count.`,
    '- One set is credited to every muscle group it trains: 1 for a primary muscle, a fraction for a secondary one (the "groups" column of the exercises table). Per group it is the strongest involvement, never a sum. Groups marked direct_sets_only count primary work only.',
    '- The volume window is the MICROCYCLE (a number of sessions, see context.microcycle), not the calendar week: it can span more than seven days.',
    '- Every group has its OWN target band of effective sets per microcycle (context.groups[].target). Judge each group against its band, never against a generic one.',
    `- Hard sets: RIR <= ${HARD_RIR}. A session "hits" a group (frequency) when it credits it at least ${STIMULUS_SETS} effective set.`,
    `- A deload microcycle (${Math.round(DELOAD_PCT.min * 100)}–${Math.round(DELOAD_PCT.max * 100)}% less work) is suggested after ${DELOAD_AFTER} loading microcycles and required after ${DELOAD_MAX}.`,
    '- Double progression: add reps within the range at the same weight; once every set reaches the top, add weight or a set. Reps falling from set to set mean fatigue: no overload next session.',
    '',
    '## Data notes',
    `- Loads are in ${unit}. For bodyweight exercises "load" is the ADDED weight (0 = body weight only).`,
    '- Unilateral exercises log "reps" as the total of both sides; "per_side" is the reps per side.',
    '- kind: normal, failure, drop ("extra" lists the drops as weight x reps), restpause ("reps" is the total including the bursts; "extra" lists the bursts).',
    '- rir is reps in reserve; sets logged in RPE were converted as RIR = 10 - RPE. Empty means not rated: check rated_pct before drawing conclusions about effort.',
    '- e1rm is the estimated 1RM of the set (rules in context.rules.e1rm). pct_prev_best is the load as a % of the best e1rm of that exercise in EARLIER sessions.',
    '- "micro" joins the tables (sessions, sets, microcycles, microcycle_volume, effort_by_microcycle, exercise_sessions). A microcycle without "end" is still running: its status is "running", do not call it low.',
    '- effort_by_microcycle and exercise_sessions are the sets already counted per microcycle and per exercise and session: use them for charts, and the sets table for detail.',
    '- week is the Monday of the calendar week. A (week, group) pair missing from week_groups means zero.',
    '- context.findings were computed by the app itself: treat them as facts and explain them, do not contradict them.',
    ...(nutrition ? ['- context.nutrition is the average day of the food diary over its window, full days only (days_logged of window_days); nutrition_weeks has it per week. Read it with the body-weight trend; a diary with gaps proves little. Carbohydrates exclude fibre. planned_diet_break_days, when present, were eaten at maintenance on purpose: target is that of the other days. Never advise a more aggressive deficit; no guilt, no moral words about food.'] : []),
    '',
    '## What to analyse, in this order',
    '0. DATA QUALITY: period, sessions, weeks without training, share of rated sets. Say plainly which conclusions the data cannot support.',
    '1. FREQUENCY',
    '   - Sessions per week: mean, median, min, max, regularity; adherence trend, streaks and breaks.',
    '   - Per muscle group: sessions that hit it per week (week_groups). Compare with context.groups[].reference.frequency_per_week where present; flag groups trained once a week or less.',
    '   - Distribution: days between sessions hitting the same group, effective sets per hit (too much crammed into one session?).',
    '2. VOLUME',
    '   - Effective sets per group and microcycle (microcycle_volume) against each group\'s band: low / ok / high, and for how many microcycles in a row.',
    '   - Trend across microcycles: rising, flat or falling; how deloads fit in; whether volume is being progressed or just repeated.',
    '   - Balance: push vs pull, chest vs back, quads vs hamstrings, biceps vs triceps, with ratios. Neglected groups.',
    '   - Exercise selection: compound / machine / isolation mix per group, redundant or missing movement patterns.',
    '3. INTENSITY',
    '   - Effort: RIR distribution of work sets (0, 1, 2, 3, 4+), hard-set share per week and per group, sets to failure. Too close to failure too often, or too far to drive adaptation?',
    '   - Relative load: pct_prev_best of the main lifts in zones (<60%, 60–75%, 75–85%, >85%); whether the rep ranges fit each exercise class.',
    '   - Strength: e1rm trend per exercise (exercises and exercise_sessions), best marks, stalls (3 or more sessions without a new best), drops.',
    '   - Fatigue: reps falling within a session or at the same load between sessions; RIR creeping down while load does not rise.',
    '4. HOW THE THREE INTERACT: did added volume come with progress or only with more fatigue (lower RIR, stalled e1rm)? Groups with high volume but low frequency, or high frequency but too little volume per hit? Is what is done what the routines plan?',
    '5. STRENGTHS AND WEAKNESSES: a table with area, evidence (a concrete figure from the data and its period), verdict (strength / neutral / weakness) and priority.',
    '6. RECOMMENDATIONS: at most 5, by impact. Each one: what to change (exercise, sets, reps, load, days), which variable it acts on, why (the figure), and how to check it worked in the next 4 weeks. Add a concrete 4-week adjustment if it helps.',
    '',
    ...(html ? htmlReportSpec(language) : []),
    '## Rules for your answer',
    '- Use only the numbers in the data. Never invent figures; if something cannot be judged from the data, say so.',
    '- Quote the figure and the period behind every important claim, and give your confidence (high / medium / low) from how much data supports it.',
    '- If you can run code, recompute the key figures from the sets table and check them against the summary tables; report any mismatch instead of picking one.',
    '- This is training guidance, not medical advice. If the data suggests pain or injury, recommend a professional.',
    html
      ? `- Everything in the report is in ${language}. Outside the report, write at most 3 lines: how to open it if it is not shown rendered.`
      : `- Answer in ${language}. Start with a 5-line executive summary, then sections 0 to 6, using tables where they help. End with the questions you need me to answer to refine the plan.`,
  ].join('\n')
}

/* ----------------------------------------------------------------- file ---- */

const section = (title, note, body) => ['## ' + title, note, '', '```csv', body, '```'].filter(x => x != null).join('\n')

/** The food diary per week, averages only. Written only when the user shares it. */
export const nutritionWeekRows = (S, range, today) => weeklyNutrition(S, range.from, today)
  .map(w => ({ week: w.week, days_logged: w.logged, kcal: w.k, protein_g: w.p, carbs_g: w.c, fat_g: w.f }))
export const NUTRITION_COLUMNS = ['week', 'days_logged', 'kcal', 'protein_g', 'carbs_g', 'fat_g']

/** The export file name for a day. */
export const exportFileName = (today = todayISO()) => `hipertrofit-ai-export-${today}.md`

/**
 * The whole file: prompt, context and the tables, as Markdown text. Also returns the counts the UI
 * shows before anything is saved: { text, sessions, sets }.
 *
 * `weeks` is one of EXPORT_RANGES (0 = everything); `nameOf(id, entry)` names an exercise (the UI
 * passes the translated name); `lang` the app language the answer should come back in; `report`
 * one of REPORT_FORMATS — the interactive HTML dashboard by default.
 */
export function buildExport(S, { weeks = EXPORT_DEFAULT, today = todayISO(), nameOf = defaultName, lang = 'en', report = 'html' } = {}) {
  const range = exportRange(S, weeks, today)
  const micro = microOf(S)
  const all = scanSets(S, nameOf)
  const sets = setRows(S, range, nameOf, micro, all)
  const context = exportContext(S, range, { weeks, today, nameOf })
  const food = nutritionShared(S) ? nutritionWeekRows(S, range, today) : []
  const text = [
    '# HipertroFit training export',
    '',
    exportPrompt({ lang, unit: context.unit, report, nutrition: !!(context.nutrition || food.length) }),
    '',
    '---',
    '',
    '## context',
    '',
    '```json',
    JSON.stringify(context, null, 1),
    '```',
    '',
    section('sessions', 'One row per session.', toCSV(SESSION_COLUMNS, sessionRows(S, range, micro))),
    '',
    section('microcycles', 'One row per microcycle with sessions in the range, counted over the whole microcycle.', toCSV(MICRO_COLUMNS, microcycleRows(S, range))),
    '',
    section('microcycle_volume', 'Effective and hard sets per muscle group and microcycle, with the status against the group\'s band.', toCSV(MICRO_VOLUME_COLUMNS, microcycleVolumeRows(S, range))),
    '',
    section('effort_by_microcycle', 'Work sets per microcycle by RIR and by relative load (pct_prev_best zones).', toCSV(EFFORT_COLUMNS, effortRows(S, range, nameOf, all))),
    '',
    section('weeks', 'One row per calendar week (Monday), weeks without training included.', toCSV(WEEK_COLUMNS, weekRows(range))),
    '',
    section('week_groups', 'Frequency per muscle group and week: sessions that hit it and its effective sets.', toCSV(WEEK_GROUP_COLUMNS, weekGroupRows(range))),
    '',
    ...(food.length ? [section('nutrition_weeks', 'Average day of the food diary per calendar week, full days only; weeks with fewer than 3 left out.', toCSV(NUTRITION_COLUMNS, food)), ''] : []),
    section('exercises', 'One row per exercise trained in the range; "groups" is what one work set credits each group.', toCSV(EXERCISE_COLUMNS, exerciseRows(S, range, nameOf))),
    '',
    section('exercise_sessions', 'One row per exercise and session: the series for strength charts.', toCSV(EXERCISE_SESSION_COLUMNS, exerciseSessionRows(S, range, nameOf, micro, all))),
    '',
    section('sets', 'One row per completed work set (warm-ups left out).', toCSV(SET_COLUMNS, sets)),
    '',
  ].join('\n')
  return { text, sessions: range.workouts.length, sets: sets.length }
}
