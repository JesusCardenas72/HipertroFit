import { create } from 'zustand'
import { stampSets } from '../lib/file-workout.js'
import { api, setRemoteAuth } from '../lib/api.js'
import { localTZ } from '../lib/format.js'
import { registerCustom, registerMuscleEdits, registerPatternEdits } from '../lib/exercises.js'
import { registerExerciseLinks } from '../lib/exercise-links.js'
import { DEFAULT_SECONDARY, setSecondaryWeight } from '../lib/muscles.js'
import { setVolumeSplit, setVolumeMethod } from '../lib/volume.js'
import { DEMO, DEMO_SEEDED } from '../lib/demo.js'
import { guestAllowed } from '../lib/guest.js'
import { liveText, onlyLive, withLive } from '../lib/live-state.js'
import { MOBILE, initReminderSync, nativeLoad, nativeSave, syncReminder, writeAutoBackup } from '../lib/mobile.js'
import { loadRemote, chooseLocal, forgetRemote, connect } from '../lib/remote.js'
import { loadCoachDevice, saveCoachDevice, coachDeviceSettings } from '../lib/coach-device.js'
import { changedSince, fingerprint, mergeState } from '../lib/sync-merge.js'
import { loadDriveDevice, saveDriveDevice, scriptBackend, pullAction, syncRelevantChange, uploadJson, foodOnlyChange, foodWait, EMPTY_DEVICE } from '../lib/drive-sync.js'
import { googleBackend, googleToken, revokeGoogle, googleDriveSupported } from '../lib/gdrive.js'
import { todayISO } from '../lib/format.js'
import { BUDGET, joinLog, monthOf, monthsToMove, splitLog } from '../lib/cold-diary.js'
import { clearMonths, readMonths, writeMonths } from '../lib/diary-db.js'

const KEY = 'gym_state_v1'
const LIVE_KEY = 'gym_live_v1'   // the running workout since KEY was written (lib/live-state.js)
export const DEF = {
  unit: 'kg', restSec: 90, restPauseSec: 15, sound: true, timerFlash: false, keepAwake: true, lang: 'en',
  // Rest after finishing an exercise, before the next one: null = same as the rest between sets,
  // 0 = none, n = n seconds. A running workout can override it (S.active.restExSec). See
  // lib/rest-between.js.
  restExSec: null,
  // Rest after a warm-up set, in seconds (0 = none): its own clock, not restSec. See
  // lib/supersetFlow.js restSecAfterSet.
  warmupRestSec: 0,
  theme: 'dark', accent: 'lime', body: 'male', targetW: null,
  bodyweight: [], routines: [], week: {}, dayPlan: {},
  // Plan ▸ Routines folders ({ id, name, open }); a routine is filed by `routine.folder`. Purely a
  // view — schedules keep pointing at routine ids. See lib/folders.js.
  folders: [],
  // Plan ▸ the user's own splits ({ id, name, days }), each day a session kind or a name of its
  // own. See lib/plan-builder.js.
  splits: [],
  // Calendar programming: a repeating microcycle laid out as an ordered sequence of days
  // (routine ids and 'rest'), anchored to a start date. null = use the weekly plan (S.week).
  // See lib/program.js. `strategy` (full-body / upper-lower / ppl / custom) sizes the block
  // and `cycleStart` is the day sessions are counted from — the two together are what says
  // where a microcycle begins and ends (lib/microcycle.js). microcycleSessions is the older
  // manual window, kept as the fallback for profiles saved before strategies existed.
  program: null, microcycleSessions: 6,
  // Mesocycle bookkeeping: which microcycle indices are deloads, which suggestions were
  // postponed, and the last reduction the user chose. See lib/mesocycle.js.
  meso: null,
  // After each session, ask how every trained group responded (pump, workload, soreness, in half
  // stars); the answers adjust the sets when the microcycle closes. See lib/muscle-feedback.js.
  muscleFeedback: true,
  // Let the last session's RIR and star ratings speed up, hold back or back off the next step of
  // each exercise's progression. See lib/overload-check.js.
  feelOverload: true,
  // Aim the effort of the work sets at the mesocycle's RIR for this microcycle (3, 2, 1, 0 and
  // the deload's 4). See rirGoalOf in lib/mesocycle.js.
  rirPlan: true,
  // Climb the planned volume one set per group each loading microcycle and start every mesocycle
  // from the bottom of the band. See rampOn in lib/muscle-feedback.js.
  volumeRamp: true,
  // Android app: the running session as an ongoing notification. See lib/session-notice.js.
  sessionNotice: true,
  exWeights: {}, workouts: [], active: null, customEx: [], gifSize: 'full',
  // Sessions left paused instead of finished — each one the running session as it was, plus
  // `pausedAt`. What was done in them is already in `workouts`. See
  // lib/paused-workout.js.
  paused: [],
  // How the active workout draws its sets: 'drum' (one at a time, full size — components/SetDrum)
  // or 'list' (every set of the exercise down one card).
  setView: 'drum',
  // effort: which per-set effort scale is logged — 'none' | 'rir' | 'rpe'. null, not 'none', so
  // that a profile which never chose (loaded state is overlaid on DEF, on every path: local,
  // server pull, backup import) falls back to the `showRir` boolean this replaced, and without
  // it to RIR — the default, since volume, the target RIR and the feedback all read it. See effortOf.
  reminder: { on: false, time: '08:00', tz: null }, effort: null, autoBackup: false,
  // Equipment profiles (issue: filter Library/picker/routines by what you actually own —
  // e.g. "Home" vs "Gym" — building on the session-only equipment filter from issue #6).
  equipProfiles: [], activeEquipId: null, equipFilterOn: false,
  // Per-exercise defaults keyed by exercise id — the rep target, rest, bodyweight/per-side
  // flags, belt load, rep ceiling, intensifier and progression an exercise carries into every
  // routine that uses it. Sets and the working weight stay with the routine. See
  // lib/exercise-defaults.js.
  exDefaults: {},
  // Which exercise another one is, as the user said it: { id: the other's id, or '' = none }. They
  // share one history (lib/exercise-links.js).
  exLinks: {},
  // Naming: how a translated catalogue name is shown ('bilingual' = "press de banca (bench
  // press)", 'local' = translation only), plus per-exercise manual names keyed by exercise id.
  // Both are read by lib/i18n-core.js's exerciseNameFor — see lib/exercise-name.js.
  exNameStyle: 'bilingual', exNames: {}, exMuscles: {}, exPatterns: {},
  // Exercises taken out of the favourites by hand (ids). Favourites are otherwise what routines
  // and the log use; they are listed first wherever exercises are picked. See lib/favorites.js.
  favOff: [],
  // Plan ▸ Generate plan, between visits: split, level, equipment profile and the picks and set
  // counts changed by hand — choices only; the routines exist once "Create plan" is pressed.
  // See views/PlanGenerate.jsx planGenOf.
  planGen: null,
  // The freestyle session being planned before it starts — [{ id, sets, sg? }] — kept from one
  // visit of the planner to the next and dropped when that session starts. See lib/free-plan.js.
  freePlan: null,
  // What one set of an exercise's secondary muscles is worth as volume, 0…1 (a primary is
  // always 1). Feeds lib/muscles.js musclesOf, so it moves the home volume panel, the muscle
  // map and the recovery model together. See Settings ▸ Training volume.
  secondaryVolume: DEFAULT_SECONDARY,
  // Whether the volume panel shows Back and Legs as one group or split into their parts, each
  // on its own (lib/volume.js volumeGroups). See Settings ▸ Training volume.
  volumeSplit: { back: false, legs: false },
  // How each group's target band is set (lib/volume.js): 'classic' — the reference volume
  // landmarks per muscle — or 'simple', where the band follows the group's priority
  // (volumePriority: { groupKey: 'low' | 'medium' | 'high' }). See Settings ▸ Training volume.
  volumeMethod: 'classic',
  volumePriority: {},
  // Last AI analyses answered through the server (newest first, capped) — see lib/ai-report.js.
  aiReports: [],
  // Nutrition (lib/nutrition-math.js, lib/food-log.js): the profile and goal the daily targets are
  // worked out from (null = never set up), the diary, the user's own foods, and per food the last
  // amount and whether it is a favourite. The catalogue is not here: see lib/food-pack.js.
  // Recipes are lib/recipes.js; water, ml by day, lib/food-day.js.
  nutrition: null, foodLog: [], myFoods: [], foodPrefs: {}, recipes: [], water: {}, steps: {}, stepsAuto: {},
}
const clone = o => JSON.parse(JSON.stringify(o))

// `cold`: the months of the diary this copy left out (lib/cold-diary.js), never part of S.
function loadState() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const { _cold, ...S } = withLive(JSON.parse(raw), localStorage.getItem(LIVE_KEY))
      return { S: Object.assign(clone(DEF), S), cold: new Set(Object.keys(_cold || {})) }
    }
  } catch (e) { /* ignore */ }
  return { S: clone(DEF), cold: new Set() }
}

export const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length ||
  (st.foodLog || []).length || (st.myFoods || []).length || (st.recipes || []).length || Object.keys(st.water || {}).length || Object.keys(st.steps || {}).length)

// Fingerprint of the state this device last agreed on with the server (lib/sync-merge.js), per
// account: what a pull or a rejected push merges against, so neither device's changes are lost.
const BASE_KEY = 'gym_sync_base'
function loadBase(uid) {
  try {
    const b = JSON.parse(localStorage.getItem(BASE_KEY))
    return b && uid && b.uid === uid ? b : null
  } catch { return null }
}
function saveBase(uid, fp) {
  try { localStorage.setItem(BASE_KEY, JSON.stringify({ uid, ...fp })) } catch { /* quota — next sync merges without it */ }
}

// The server's copy overlaid on the defaults, the way every loaded state is, with its revision
// taken out (it lives in the base, not in the app state).
function normalizeRemote(remote) {
  const R = Object.assign(clone(DEF), remote)
  const rev = R._rev || 0
  delete R._rev
  delete R.active
  return { R, rev }
}

// What a device should hold after seeing the server's state: the server's copy outright if this
// device has nothing of its own since the last sync, otherwise both merged. The local in-progress
// workout is always carried over — it belongs to the device running it.
export function reconcile(local, remote, base) {
  const { R, rev } = normalizeRemote(remote)
  const next = !hasData(local) || (base && !changedSince(local, base))
    ? Object.assign(R, { active: local.active ?? null })
    : Object.assign(clone(DEF), mergeState(local, R, base))
  return { next, baseFp: fingerprint(R, rev) }
}

const sameData = (a, b) => !changedSince(a, fingerprint(b)) && (a.active ?? null) === (b.active ?? null)

export const useStore = create((set, get) => {
  let pushTm = null
  let saveTm = null
  // Push and pull never run interleaved: each reads and rewrites the sync base.
  let syncChain = Promise.resolve()
  const serial = fn => {
    const run = syncChain.then(fn)
    syncChain = run.catch(() => {})
    return run
  }

  const loaded = loadState()

  initReminderSync(() => get().S)

  // Mobile build: mirror the state into a file in the app's data directory (survives WebView
  // storage eviction) and keep the native reminder schedule in step with the weekly plan.
  const nativePersist = () => {
    clearTimeout(saveTm)
    saveTm = setTimeout(() => { saveTm = null; mirror() }, 800)
  }
  // Never with a diary still missing months: the file is the copy they would be recovered from.
  const mirror = () => {
    if (!coldRead) { wholeDiary().then(mirror); return }
    nativeSave(get().S)
    syncReminder(get().S)
  }

  /* ---------------- Google Drive folder sync (lib/drive-sync.js) ----------------
     The device record (`drive`) says whether it is on, where the script is, the last numbered
     copy this device uploaded or took in, and whether it holds changes not uploaded yet. Any
     change but the running session marks it dirty and uploads a few seconds later; finishing or
     pausing a session uploads at once (autoBackupNow). Opening the app, or coming back to it,
     takes in a newer copy from the folder — merged with this device's own changes if it has any. */
  let drive = { ...EMPTY_DEVICE }
  let driveTm = null
  let driveApplying = false     // a copy from Drive being applied: not a change of this device's
  let driveEdits = 0            // bumped on every change, so an upload knows if more came in meanwhile
  let driveChain = Promise.resolve()
  let driveListening = false
  let driveLoaded = false
  const driveSerial = fn => { const run = driveChain.then(fn); driveChain = run.catch(() => {}); return run }
  const driveOn = () => !!(drive.on && (drive.mode === 'google' || (drive.url && drive.token)))
  // Where the copies go: Drive itself through the Android app's Google sign-in, or the Apps Script.
  const backend = () => drive.mode === 'google'
    ? googleBackend(drive, folderId => driveRecord({ folderId }))
    : scriptBackend(drive)
  const driveRecord = patch => {
    drive = saveDriveDevice({ ...drive, ...patch })
    const { token, base, ...shown } = drive
    set({ drive: { ...shown, hasToken: !!token } })
  }
  const DRIVE_DELAY = 8000
  const driveSchedule = (ms = DRIVE_DELAY) => {
    clearTimeout(driveTm)
    driveTm = setTimeout(() => { driveTm = null; get().drivePush().catch(() => {}) }, ms)
  }
  const driveChanged = (prev, S) => {
    driveEdits++
    // Meals are logged a food at a time, all day: on their own they go up at most once an hour, or
    // the folder's hundred copies would be a week of breakfasts (lib/drive-sync.js foodWait).
    const foodOnly = foodOnlyChange(prev, S) && (!drive.dirty || !!drive.foodOnly)
    if (!drive.dirty || !!drive.foodOnly !== foodOnly) driveRecord({ dirty: true, foodOnly })
    // A session under way waits for its pause or finish, which upload straight away.
    if (!S.active) driveSchedule(Math.max(DRIVE_DELAY, foodWait(drive)))
  }

  // The JSON of every top-level key of the state last written, so the next write re-serialises
  // only what changed. A key that comes out byte-identical keeps its previous object, which is
  // what lets memoised readers, React selectors and the registerX overlays below skip work —
  // logging a set no longer rebuilds the catalogue overlays or re-serialises years of history.
  let saved = { S: null, json: {} }
  let customRegistered = null
  // The state localStorage holds whole for certain, or null: then the next write is a whole one.
  let whole = null
  // Another tab wrote it, or it was cleared.
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) whole = null })
  const jsonOf = (S, k) => saved.S === S && k in saved.json ? saved.json[k] : JSON.stringify(S[k])

  /* ---------------- the diary's old months (lib/cold-diary.js) ---------------- */
  let stored = new Map()            // month → the JSON the database is known to hold
  let awaiting = loaded.cold        // months in the database that are not in S yet
  let coldRead = !awaiting.size     // false until wholeDiary() is through
  let coldLost = []                 // months that could not be read
  let coldRun = null
  let coldChain = Promise.resolve()
  let coldBusy = 0
  let coldOff = false               // the database refused a write: everything stays in localStorage
  let coldGen = 0                   // bumped when the state is replaced: work under way is void
  let split = { log: null, stored: null, json: '', cold: {} }

  const storeMonths = months => {
    if (!months.size || coldOff) return
    const gen = coldGen
    // What the database holds of them is uncertain from here until it answers.
    stored = new Map([...stored].filter(([m]) => !months.has(m)))
    coldBusy++
    coldChain = coldChain.then(async () => {
      if (gen !== coldGen) return
      await writeMonths(months)
      if (gen === coldGen) stored = new Map([...stored, ...months])
    }).catch(() => { coldOff = true }).then(() => {
      coldBusy--
      if (gen === coldGen) writeLocal()
    })
  }

  // The state as localStorage keeps it: whole, or without the months the database has.
  const writeLocal = () => {
    const { S, json } = saved
    if (!S) return
    const log = S.foodLog || []
    if (stored.size && (split.log !== log || split.stored !== stored)) {
      const r = splitLog(log, stored)
      storeMonths(r.changed)
      split = { log, stored, json: JSON.stringify(r.hot), cold: r.cold }
    }
    const cold = { ...Object.fromEntries([...awaiting].map(m => [m, 0])), ...(stored.size ? split.cold : {}) }
    let out = ''
    for (const k of Object.keys(S)) {
      const j = k === 'foodLog' && stored.size ? split.json : (json[k] ??= JSON.stringify(S[k]))
      if (j !== undefined) out += (out ? ',' : '{') + JSON.stringify(k) + ':' + j
    }
    if (Object.keys(cold).length) out += (out ? ',' : '{') + '"_cold":' + JSON.stringify(cold)
    out = out ? out + '}' : '{}'
    // A full localStorage (custom exercises carry their pictures, so a log can outgrow the
    // WebView's quota) must not stop the state from being applied: throwing here left the screen
    // on the old data — a restored backup simply did not show — and skipped the file mirror,
    // which on the mobile build is the durable copy boot() reads back anyway.
    // The older copy is left where it is: its older _ts loses to the file mirror on the next boot.
    whole = null
    try {
      localStorage.setItem(KEY, out)
      whole = S
      localStorage.removeItem(LIVE_KEY)   // only to tidy up: it is not this state's, so nobody reads it
    } catch (e) { /* quota — see above */ }
    if (out.length > BUDGET && !coldBusy && !coldOff) storeMonths(monthsToMove(log, new Set([...stored.keys(), ...awaiting]), out.length - BUDGET, todayISO()))
  }

  // A set ticked off: only the running workout is written, beside the whole state (lib/live-state.js).
  // False when there is more to write than that, or it did not fit.
  const writeLive = S => {
    if (!onlyLive(whole, S)) return false
    try { localStorage.setItem(LIVE_KEY, liveText(S, whole)); return true } catch (e) { return false }
  }

  // Bring the months in the database back into S. boot() waits for it, and so does anything that
  // sends the state elsewhere: a diary short of its old months would read as having deleted them.
  const wholeDiary = () => coldRun ||= (async () => {
    if (coldRead) return
    const gen = coldGen, months = [...awaiting]
    let got = null
    for (let i = 0; i < 2 && !got; i++) try { got = await readMonths(months) } catch { /* once more */ }
    const back = [], missing = []
    for (const m of months) {
      let l = null
      try { l = JSON.parse(got?.get(m) ?? 'null') } catch { /* unreadable */ }
      if (Array.isArray(l)) back.push([m, l]); else missing.push(m)
    }
    const read = new Map(back.map(([m]) => [m, got.get(m)]))
    // The phone's file has the diary whole.
    const file = missing.length && MOBILE ? await nativeLoad() : null
    if (gen !== coldGen) return
    for (const m of missing) {
      const l = (file?.foodLog || []).filter(e => monthOf(e) === m)
      if (l.length) back.push([m, l]); else coldLost.push(m)
    }
    const S = get().S
    const next = { ...S, foodLog: joinLog(S.foodLog || [], back) }
    const { foodLog: _, ...json } = saved.S === S ? saved.json : {}
    stored = new Map([...stored, ...read])
    // A database that would not open may do so next time, so its months stay noted; one that opened
    // without them has nothing more to give.
    awaiting = new Set(got ? [] : coldLost)
    // Short of some months, nothing missing here may count as deleted: the next sync unites.
    if (coldLost.length) localStorage.removeItem(BASE_KEY)
    coldRead = true
    saved = { S: next, json }
    set({ S: next })
    if (missing.length) writeLocal()
  })()

  // Another state takes this one's place: what was still to be read or confirmed is not its.
  const forgetCold = () => {
    coldGen++
    awaiting = new Set()
    coldRead = true
    coldLost = []
  }

  const persist = (S, push = true) => {
    const prev = get()?.S
    S._ts = Date.now()
    const json = {}
    for (const k of Object.keys(S)) {
      const j = k === '_ts' || !prev || S[k] !== prev[k] ? JSON.stringify(S[k]) : jsonOf(prev, k)
      if (j === undefined) continue
      if (prev && S[k] !== prev[k] && prev[k] !== undefined && j === jsonOf(prev, k)) S[k] = prev[k]
      json[k] = j
    }
    if (S.customEx !== customRegistered) { registerCustom(S.customEx); customRegistered = S.customEx }
    registerExerciseLinks(S.exLinks)
    registerMuscleEdits(S.exMuscles)
    registerPatternEdits(S.exPatterns)
    setSecondaryWeight(S.secondaryVolume)
    setVolumeSplit(S.volumeSplit)
    setVolumeMethod(S.volumeMethod, S.volumePriority)
    saved = { S, json }
    if (!writeLive(S)) writeLocal()
    set({ S })
    if (MOBILE) nativePersist()
    if (prev && !driveApplying && driveOn() && syncRelevantChange(prev, S)) driveChanged(prev, S)
    if (push && get().user) {
      clearTimeout(pushTm)
      pushTm = setTimeout(() => get().pushState(), 1500)
    }
  }

  // A setting changed right before switching away/closing the tab must not get lost mid-debounce
  // (e.g. setting the reminder time then immediately backgrounding to test it). On mobile the
  // same applies to the file mirror — backgrounding is often the last thing before the OS
  // kills the app.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return
    if (MOBILE && saveTm) {
      clearTimeout(saveTm)
      saveTm = null
      mirror()
    }
    if (pushTm) {
      clearTimeout(pushTm)
      pushTm = null
      get().pushState()
    }
    // Going to the background is often the last moment before the other device is picked up.
    if (driveOn() && drive.dirty && !foodWait(drive) && !get().S.active) { clearTimeout(driveTm); driveTm = null; get().drivePush().catch(() => {}) }
  })

  // Fold the server's copy into the local state and remember it as the new sync base.
  const adoptRemote = (remote, base) => {
    const S = get().S
    const { next, baseFp } = reconcile(S, remote, base)
    if (!sameData(next, S)) persist(next, false)
    saveBase(get().user?.id, baseFp)
  }

  const pushNow = async () => {
    if (!coldRead) await wholeDiary()
    for (let attempt = 0; attempt < 4; attempt++) {
      const user = get().user
      if (!user) return
      const S = get().S
      const base = loadBase(user.id)
      try {
        const r = await api('/api/data', { method: 'PUT', body: JSON.stringify({ state: S, baseRev: base ? base.rev : null }) })
        saveBase(user.id, fingerprint(S, r && typeof r.rev === 'number' ? r.rev : 0))
        localStorage.removeItem('gym_dirty')
        return
      } catch (e) {
        if (e.status === 409 && e.data && 'state' in e.data) {
          if (e.data.state) adoptRemote(e.data.state, base)
          else saveBase(user.id, { rev: e.data.rev ?? 0, keys: {} })
          continue
        }
        localStorage.setItem('gym_dirty', '1')
        return
      }
    }
    localStorage.setItem('gym_dirty', '1')
  }

  // Keep a signed-in device current with what the others save: pull whenever the app comes back
  // to the foreground (tab shown, window focused, native app resumed) and every minute while it is
  // on screen. Cheap when nothing changed — same revision, nothing merged. Started once, by boot().
  let autoSyncOn = false
  let lastPull = 0
  const startAutoSync = () => {
    if (autoSyncOn) return
    autoSyncOn = true
    const maybePull = (minGap) => {
      if (document.visibilityState === 'hidden' || !get().user) return
      if (Date.now() - lastPull < minGap) return
      lastPull = Date.now()
      get().pullState()
    }
    document.addEventListener('visibilitychange', () => maybePull(5000))
    window.addEventListener('focus', () => maybePull(5000))
    window.addEventListener('online', () => maybePull(0))
    setInterval(() => maybePull(55000), 60000)
    if (MOBILE) {
      import('@capacitor/app').then(({ App }) => {
        App.addListener('appStateChange', ({ isActive }) => { if (isActive) maybePull(5000) })
      }).catch(() => {})
    }
  }

  // Everything a sign-out leaves behind on this device, whichever way it was triggered.
  const clearLocalSession = () => {
    get().setUser(null)
    localStorage.removeItem('gym_guest')
    localStorage.removeItem('gym_dirty')
    localStorage.removeItem(BASE_KEY)
    localStorage.removeItem(KEY)
    localStorage.removeItem(LIVE_KEY)
    whole = null
    forgetCold()
    stored = new Map()
    coldChain = coldChain.then(clearMonths).catch(() => {})
    persist(clone(DEF), false)
  }

  return {
    S: (() => { const s = loaded.S; registerCustom(s.customEx); registerExerciseLinks(s.exLinks); registerMuscleEdits(s.exMuscles); registerPatternEdits(s.exPatterns); setSecondaryWeight(s.secondaryVolume); setVolumeSplit(s.volumeSplit); setVolumeMethod(s.volumeMethod, s.volumePriority); return s })(),
    user: (() => { try { return JSON.parse(localStorage.getItem('gym_user')) || null } catch { return null } })(),
    ready: false,
    needsMobileOnboarding: false,   // mobile build only — set true by boot() on a genuine first launch
    // Mobile build only: how the AI Coach runs on this phone — { mode: 'off'|'server'|'byok',
    // provider, model, baseUrl, limits } from lib/coach-device.js. Never the key, never a proposal.
    coachLocal: null,
    async setCoachLocal(patch) {
      set({ coachLocal: coachDeviceSettings(await saveCoachDevice(patch)) })
    },

    // Mutate a draft of S via producer fn, then persist + schedule sync.
    // The draft clones a key the first time the producer reaches for it; a key it never reads
    // or writes is carried over as is, unserialised.
    update(mut, push = true) {
      const prev = get().S
      const draft = {}
      for (const k of Object.keys(prev)) {
        const j = jsonOf(prev, k)
        if (j === undefined) continue
        const own = v => Object.defineProperty(draft, k, { value: v, writable: true, enumerable: true, configurable: true })
        Object.defineProperty(draft, k, {
          enumerable: true, configurable: true,
          get() { const v = JSON.parse(j); own(v); return v },
          set(v) { own(v) },
        })
      }
      mut(draft)
      // Every way of ticking a set goes through here; reading an untouched `active` would copy it.
      if ('value' in (Object.getOwnPropertyDescriptor(draft, 'active') || {})) stampSets(draft.active)
      const S = {}
      for (const k of Object.keys(draft)) {
        S[k] = Object.getOwnPropertyDescriptor(draft, k).get ? prev[k] : draft[k]
      }
      persist(S, push)
    },
    replaceState(S, push = false) { forgetCold(); persist(clone(S), push) },
    // Whether old months of the diary could not be read, nor came back with a sync.
    diaryGap: () => coldLost.some(m => !(get().S.foodLog || []).some(e => monthOf(e) === m)),

    // Fires after the moments where losing local data would actually hurt — a workout just
    // logged, a routine just edited — not on every keystroke. No-op off mobile or with the
    // setting off; the private file mirror (nativePersist, above) already covers every change.
    // With Drive sync on, these same moments upload to the Drive folder instead (right away
    // rather than after the usual few seconds) and the folder copy is not written.
    autoBackupNow() {
      const S = get().S
      if (driveOn()) {
        if (drive.dirty && !S.active) { clearTimeout(driveTm); driveTm = null; get().drivePush().catch(() => {}) }
        return
      }
      if (MOBILE && S.autoBackup) writeAutoBackup(S)
    },

    /* ---------------- Drive sync actions ---------------- */
    drive: null,   // what Settings shows: the device record without the secret and the fingerprint

    async driveInit() {
      if (!coldRead) await wholeDiary()
      if (!driveLoaded) {
        drive = await loadDriveDevice(); driveLoaded = true
        // As in wholeDiary(): with months missing here, the folder's copy is united, not overwritten.
        if (coldLost.length && driveOn()) driveRecord({ lastSeq: 0, base: null, dirty: true })
      }
      driveRecord({})
      if (!driveOn()) return
      await get().drivePull().catch(() => {})
      if (drive.dirty && !get().S.active) {
        if (foodWait(drive)) driveSchedule(foodWait(drive))
        else await get().drivePush().catch(() => {})
      }
      if (driveListening) return
      driveListening = true
      // Coming back to the app: take in what the other device saved meanwhile, at most every few seconds.
      let lastPull = Date.now()
      const back = () => {
        if (document.visibilityState === 'hidden' || !driveOn() || Date.now() - lastPull < 5000) return
        lastPull = Date.now()
        get().drivePull().then(() => { if (drive.dirty && !foodWait(drive) && !get().S.active) return get().drivePush() }).catch(() => {})
      }
      document.addEventListener('visibilitychange', back)
      window.addEventListener('focus', back)
      if (MOBILE) import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => { if (isActive) back() })).catch(() => {})
    },

    // Turn it on with a script and its secret, or off. Turning it on on a device that already has
    // data starts it out dirty with no base: the first look at the folder merges both sides
    // (nothing counts as deleted), so enabling the second device never wipes the first one's log.
    async setDriveConfig({ mode, url, token, on }) {
      const nextMode = mode || drive.mode || 'script'
      const fresh = on && (!drive.on || nextMode !== drive.mode || (nextMode === 'script' && url != null && url !== drive.url))
      const S = get().S
      const has = hasData(S)
      driveRecord({ mode: nextMode, url: url ?? drive.url, token: token ?? drive.token, on: !!on, error: null,
        ...(fresh ? { lastSeq: 0, lastName: null, base: null, dirty: has } : {}) })
      if (!on) { clearTimeout(driveTm); return }
      if (!driveListening) return get().driveInit()
      await get().driveSyncNow()
    },

    // The Android app connects on its own: at every start that finds sync off, ask Play services
    // for a token without showing anything (it answers once the account has granted access, e.g.
    // on the tablet after the phone did). Resolves 'connected', 'ask' (Google needs the user to
    // pick the account and agree — App.jsx offers that once) or 'skip'.
    async driveAuto() {
      if (driveOn() || drive.declined || !(await googleDriveSupported())) return 'skip'
      try { await googleToken(false) } catch { return 'ask' }
      await get().setDriveConfig({ mode: 'google', on: true })
      return 'connected'
    },
    driveDecline() { driveRecord({ declined: true }) },

    // The Android app: Google's account picker and consent screen (Play services), then sync on.
    async driveConnectGoogle() {
      await googleToken(true)
      driveRecord({ declined: false })
      await get().setDriveConfig({ mode: 'google', on: true })
    },

    // Off, and the grant handed back to Google. The folder and its copies stay in Drive.
    async driveDisconnectGoogle() {
      await get().setDriveConfig({ on: false })
      driveRecord({ mode: 'script', folderId: null, lastSeq: 0, lastName: null, base: null, error: null, declined: true })
      await revokeGoogle()
    },

    // Look at the folder and take in a newer copy (see pullAction for what "take in" means).
    drivePull() {
      return driveSerial(async () => {
        if (!driveOn()) return 'off'
        try {
          const api = backend()
          const head = await api.head()
          const local = get().S
          const act = pullAction({ remoteSeq: head.seq, lastSeq: drive.lastSeq, dirty: drive.dirty, active: !!local.active })
          if (act === 'none' || act === 'wait') { driveRecord({ error: null, at: Date.now() }); return act }
          const latest = await api.latest()
          const remote = JSON.parse(latest.data)
          if (!remote || !Array.isArray(remote.workouts) || !Array.isArray(remote.routines)) throw new Error('not an HipertroFit backup')
          const R = Object.assign(clone(DEF), remote)
          delete R._rev
          R.active = null
          const now = get().S
          const next = act === 'merge'
            ? Object.assign(clone(DEF), mergeState(now, R, drive.base || null))
            : Object.assign(R, { active: now.active ?? null })
          const editsBefore = driveEdits
          driveApplying = true
          try { persist(next, true) } finally { driveApplying = false }
          driveRecord({ lastSeq: latest.seq, lastName: latest.name, base: fingerprint(R), dirty: act === 'merge' || driveEdits !== editsBefore, foodOnly: act === 'merge' && !!drive.foodOnly, error: null, at: Date.now() })
          return act
        } catch (e) {
          driveRecord({ error: e.message || String(e) })
          throw e
        }
      })
    },

    // Upload this device's state as the folder's next number. Refused by the script when another
    // device saved meanwhile: that copy is taken in (merged) first, then it tries again.
    drivePush() {
      return driveSerial(async () => {
        if (!driveOn() || !drive.dirty || get().S.active) return
        try {
          const api = backend()
          for (let attempt = 0; attempt < 3; attempt++) {
            const S = get().S
            const editsBefore = driveEdits
            const res = await api.save({ date: todayISO(), baseSeq: drive.lastSeq || 0, data: uploadJson(S) })
            if (res.conflict) {
              // Not through drivePull(): this already runs inside the serial chain.
              const latest = await api.latest()
              const R = Object.assign(clone(DEF), JSON.parse(latest.data))
              delete R._rev
              R.active = null
              driveApplying = true
              try { persist(Object.assign(clone(DEF), mergeState(get().S, R, drive.base || null)), true) } finally { driveApplying = false }
              driveRecord({ lastSeq: latest.seq, lastName: latest.name, base: fingerprint(R) })
              continue
            }
            driveRecord({ lastSeq: res.seq, lastName: res.name, base: fingerprint(S), dirty: driveEdits !== editsBefore, foodOnly: false, upAt: Date.now(), error: null, at: Date.now() })
            return
          }
        } catch (e) {
          driveRecord({ error: e.message || String(e) })
          throw e
        }
      })
    },

    async driveSyncNow() {
      await get().drivePull()
      if (drive.dirty) await get().drivePush()
    },

    isGuest: () => localStorage.getItem('gym_guest') === '1',
    setGuest(v) { if (v) localStorage.setItem('gym_guest', '1'); else localStorage.removeItem('gym_guest'); set({}) },

    // Public config from /api/config (invite_only, allow_guest). null until the first successful
    // fetch — the login screen and boot both read it, so it is fetched once and cached here
    // rather than by each screen that happens to need it.
    config: null,
    async loadConfig() {
      if (get().config) return get().config
      return get().refreshConfig()
    },
    // Always asks: /api/config only carries the AI Coach's block to a signed-in caller, so the
    // copy cached before signing in says nothing about it (lib/use-coach-gate.js asks again).
    async refreshConfig() {
      try { const c = await api('/api/config'); set({ config: c }); return c }
      catch { return null }
    },

    setUser(u) {
      if (u) { localStorage.setItem('gym_user', JSON.stringify(u)); localStorage.removeItem('gym_guest') }
      else localStorage.removeItem('gym_user')
      set({ user: u })
    },

    // Never throws: offline, the change stays local, flagged gym_dirty, and goes up on the next
    // push or pull. A 409 means another device saved first — merge its copy in and try again.
    pushState() {
      if (!get().user) return Promise.resolve()
      clearTimeout(pushTm)
      pushTm = null
      return serial(() => pushNow())
    },
    // Fetch the account's state and fold it into this device's (lib/sync-merge.js), then push
    // whatever this device still has that the server doesn't.
    pullState() {
      return serial(async () => {
        if (!coldRead) await wholeDiary()
        let state
        try { ({ state } = await api('/api/data')) } catch (e) { return }   // offline — keep local
        const uid = get().user?.id
        const base = loadBase(uid)
        if (state) {
          // Same revision we last synced (and a server that versions at all): nothing new there.
          const rev = state._rev || 0
          if (!base || !rev || base.rev !== rev) adoptRemote(state, base)
        } else if (!hasData(get().S)) return
        if (changedSince(get().S, loadBase(uid))) await pushNow()
      })
    },

    async signOut() {
      try { await get().pushState(); await api('/api/logout', { method: 'POST', body: '{}' }) } catch (e) { /* */ }
      clearLocalSession()
    },

    // Mobile-only ("connect to my server" onboarding, see App.jsx's needsMobileOnboarding).
    // Picking local — even before there's any data — persists the choice so onboarding never
    // asks again.
    async chooseLocalMode() {
      await chooseLocal()
      set({ needsMobileOnboarding: false })
    },
    // Redeems the pairing code shown in the browser (Settings → "Pair the mobile app") and
    // switches this device over to that account, same as signing in on the web does.
    async connectToServer(url, code) {
      const user = await connect(url, code)   // throws on a bad URL/expired code — caller shows it
      get().setUser(user)
      await get().pullState()
      syncReminder(get().S)
      set({ needsMobileOnboarding: false })
    },
    // Leaves remote mode and drops cleanly back to local-only, without losing whatever was last
    // synced (signOut() already pushes before it clears).
    async disconnectServer() {
      await get().signOut()
      await forgetRemote()
      get().setGuest(true)
      set({ ready: true })
    },

    // "Sign out everywhere": the server bumps this profile's session version, which kills every
    // session it has on any device — this browser included, so the app has to end up exactly
    // where a normal signOut leaves it. Unlike signOut the request is NOT swallowed: if it fails
    // the sessions elsewhere are all still valid, and wiping this device's copy of the data
    // would sign the user out of the one place the bump didn't reach. Caller reports the error.
    async signOutAll() {
      await get().pushState()   // never throws — stores gym_dirty and moves on when offline
      await api('/api/logout/all', { method: 'POST', body: '{}' })
      clearLocalSession()
    },

    // Demo build only: drop the seeded example profile back in (Settings → "Reset demo data").
    // Dynamic import so the generator never ships in a self-hosted bundle.
    async resetDemo() {
      const { buildDemoState } = await import('../lib/demoSeed.js')
      localStorage.removeItem('gym_dirty')
      persist(Object.assign(clone(DEF), buildDemoState()), false)
    },

    // Boot: ask the server who we are, then pull.
    async boot() {
      if (!coldRead) await wholeDiary()
      // Mobile build: no backend by default — restore from the file mirror (the durable copy;
      // localStorage may have been evicted since the last run) and go straight in. Unless this
      // device was paired to a server ("connect to my server" mode, lib/remote.js), in which
      // case it behaves exactly like the signed-in web flow below, straight from here.
      if (MOBILE) {
        // The three files are asked for at once: the splash waits for them. None of them rejects but
        // the Coach's, whose failure only leaves it off.
        const reading = nativeLoad()
        const [remote, coach] = await Promise.all([loadRemote(), loadCoachDevice().catch(() => null)])
        // The phone's own Coach settings (a local model or a key of its own), from their file.
        if (coach) set({ coachLocal: coachDeviceSettings(coach) })
        if (remote?.mode === 'remote') {
          setRemoteAuth(remote.base, remote.token)
          try {
            const me = await api('/api/me')   // also catches a token revoked elsewhere (sign out everywhere)
            get().setUser(me.user)
            await get().pullState()
          } catch (e) {
            if (e.status === 401) { await forgetRemote(); get().setGuest(true) }
            else get().setUser(remote.user)   // offline — keep going from the last-synced local copy
          }
          syncReminder(get().S)
          startAutoSync()
          set({ ready: true })
          return
        }
        const saved = await reading
        const S = get().S
        if (saved && (!hasData(S) || (saved._ts || 0) >= (S._ts || 0))) {
          persist(Object.assign(clone(DEF), saved), false)
        } else if (hasData(S)) {
          nativeSave(S)   // first run after an update from a file-less version: seed the mirror
        }
        get().setGuest(true)
        syncReminder(get().S)
        startAutoSync()   // idle until "connect to my server" signs this device in
        // Only a genuinely first launch — nothing chosen yet and nothing to lose either — offers
        // the choice. Picking local (even with no data yet) persists that choice below and this
        // never asks again.
        set({ ready: true, needsMobileOnboarding: !remote && !hasData(get().S) })
        return
      }
      // Demo build (GitHub Pages): no backend at all — seed once, stay in guest mode.
      if (DEMO) {
        if (!localStorage.getItem(DEMO_SEEDED)) {
          localStorage.setItem(DEMO_SEEDED, '1')
          await get().resetDemo()
        }
        get().setGuest(true)
        set({ ready: true })
        return
      }
      // Guests never authenticate, so an instance that turned guest mode off has no request to
      // refuse — the only way the switch reaches someone already inside is here, on their next
      // boot. Ending the session needs a positive `allow_guest: false`; see lib/guest.js for why
      // an unreachable server must not be allowed to lock anyone out (#42).
      const cfg = await get().loadConfig()
      if (!guestAllowed(cfg)) get().setGuest(false)
      startAutoSync()
      try {
        const me = await api('/api/me')
        get().setUser(me.user)
        await get().pullState()
        // Re-stamp the reminder's timezone on every load — keeps it correct if you're travelling,
        // without needing to revisit Settings.
        const tz = localTZ()
        if (get().S.reminder?.on && get().S.reminder.tz !== tz) {
          get().update(s => { s.reminder = { ...s.reminder, tz } })
        }
      } catch (e) {
        if (e.status === 401) get().setUser(null)
      }
      set({ ready: true })
    }
  }
})

