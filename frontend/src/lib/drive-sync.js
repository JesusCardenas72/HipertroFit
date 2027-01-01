// Sync through a Google Drive folder: every device uploads a numbered copy of its state after a
// change, and takes in the newest copy when it opens or comes back to the foreground — so a phone
// and a tablet stay in step with no server of our own.
//
// Drive is reached through a small Apps Script the user deploys in their own account
// (drive-sync/Code.gs, docs/DRIVE_SYNC.md): it holds the Drive permission, numbers the files and
// hands back the newest one. This device only keeps the script's address and its shared secret.
// That pairing, and where this device stands (the last number it saw, whether it holds changes
// not uploaded yet, a fingerprint of the copy it last agreed on), are per device: kept in
// localStorage and, on the mobile build, in a file beside the state mirror — never inside S, which
// is exactly what gets uploaded.
//
// The decisions are the pure functions at the top, each pinned by drive-sync.test.js; the I/O
// below them is thin, and store/useStore.js wires both to the app's state.

import { MOBILE, readJsonFile, writeJsonFile } from './mobile.js'

/* ------------------------------ pure decisions ------------------------------ */

// Bookkeeping, not data: a change to these alone uploads nothing. The running session is the
// device's own — it reaches Drive once it is paused or finished.
const LOCAL_ONLY = new Set(['_ts', '_rev', 'active'])

/**
 * Whether going from `prev` to `next` changed anything worth uploading. By reference: the store's
 * persist() hands a key whose content did not change its previous object back, so a different
 * object is a real change — and logging a set never re-serialises the whole exercise library.
 */
export function syncRelevantChange(prev, next) {
  if (!prev || !next) return false
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (LOCAL_ONLY.has(k)) continue
    if (prev[k] !== next[k]) return true
  }
  return false
}

/* The food diary changes many times a day, a few bytes each, and every upload is a full copy of
   everything in a folder that keeps the last hundred. */
const FOOD_KEYS = new Set(['foodLog', 'myFoods', 'foodPrefs', 'recipes', 'water', 'steps', 'stepsAuto'])
export const FOOD_GAP = 60 * 60 * 1000

/** Whether nothing but the food diary changed from `prev` to `next`. */
export function foodOnlyChange(prev, next) {
  if (!prev || !next) return false
  let any = false
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    if (LOCAL_ONLY.has(k) || prev[k] === next[k]) continue
    if (!FOOD_KEYS.has(k)) return false
    any = true
  }
  return any
}

/** How long, in ms, this device's pending changes should still wait: only food, and only while the
 *  last upload is under an hour old. */
export const foodWait = (dev, now = Date.now()) =>
  dev.foodOnly ? Math.max(0, Math.min(FOOD_GAP, (dev.upAt || 0) + FOOD_GAP - now)) : 0

/**
 * What to do on seeing the folder's newest number:
 *   'none'  — nothing newer than what this device already has,
 *   'wait'  — newer, but a session is running here: taken in once it is paused or finished,
 *   'take'  — newer, and nothing changed here since: the folder's copy replaces this one,
 *   'merge' — newer, and this device changed things too: both are merged, then uploaded.
 */
export function pullAction({ remoteSeq, lastSeq, dirty, active }) {
  if (!(remoteSeq > (lastSeq || 0))) return 'none'
  if (active) return 'wait'
  return dirty ? 'merge' : 'take'
}

/** The state as uploaded: everything but the session running on this device. */
export function uploadJson(S) {
  return JSON.stringify({ ...S, active: null })
}

/** A deployed Apps Script web app address (…/macros/s/<id>/exec). */
export function validScriptUrl(url) {
  return typeof url === 'string' && /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(url.trim())
}

/* ------------------------------ device record ------------------------------ */

const KEY = 'gym_drive'
const FILE = 'hipertrofit-drive.json'

// mode: 'google' (the Android app's own Google sign-in, lib/gdrive.js) or 'script' (the Apps
// Script bridge — the web build, which cannot sign in to Google by itself).
export const EMPTY_DEVICE = { on: false, mode: 'script', url: '', token: '', folderId: null, lastSeq: 0, lastName: null, dirty: false, base: null, at: 0, error: null, declined: false }

export async function loadDriveDevice() {
  let rec = null
  try { rec = JSON.parse(localStorage.getItem(KEY)) } catch { /* none */ }
  if (MOBILE) {
    const f = await readJsonFile(FILE)
    // The file outlives a WebView storage eviction; whichever of the two was written last wins.
    if (f && (!rec || (f.savedAt || 0) >= (rec.savedAt || 0))) rec = f
  }
  return { ...EMPTY_DEVICE, ...(rec || {}) }
}

export function saveDriveDevice(rec) {
  const out = { ...rec, savedAt: Date.now() }
  try { localStorage.setItem(KEY, JSON.stringify(out)) } catch { /* the file copy still has it */ }
  if (MOBILE) writeJsonFile(FILE, out)
  return out
}

/* ------------------------------ the script ------------------------------ */

/**
 * One request to the Apps Script. A plain-text POST: no CORS preflight, which the script's
 * redirect could not answer. Resolves to its JSON answer; throws on a network failure, a refused
 * secret or any other error — except a save conflict, which is an answer the caller acts on.
 */
export async function driveCall(rec, body) {
  const res = await fetch(rec.url.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: rec.token.trim(), ...body }),
    redirect: 'follow',
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  let data
  try { data = await res.json() } catch { throw new Error('not the HipertroFit script') }
  if (!data.ok && !data.conflict) throw new Error(data.error || 'error')
  return data
}

/** The Apps Script as the store's backend: the same head / latest / save as lib/gdrive.js. */
export function scriptBackend(rec) {
  return {
    head: () => driveCall(rec, { action: 'head' }),
    latest: () => driveCall(rec, { action: 'latest' }),
    save: body => driveCall(rec, { action: 'save', ...body }),
  }
}
