// Google Drive, reached straight from the app (Android build): the token comes from Google Play
// services through GoogleDrivePlugin.java, and this calls the Drive REST API with plain fetch.
//
// It speaks the same three verbs as the Apps Script (drive-sync/Code.gs) so the store does not
// care which one it talks to: head (the newest copy's number and name), latest (the same with
// its content) and save (the next number; refused with `conflict` when the folder moved on).
//
// The scope is drive.file, so the app only sees what it created: its own folder, "HipertroFit"
// in the root of My Drive, and the copies in it. Every device of the same Google account sees
// that folder, since the grant is per app (the Google Cloud project), not per phone. The user
// may move or rename the folder in Drive; it is found again by its id, or by the appProperties
// tag it was created with.
//
// Numbering has no lock here, unlike the script: two devices saving in the same instant could
// both write number n+1. After each upload the folder is listed again, and when another copy
// carries the same number the later of the two (by creation time, then id) trashes its own and
// reports a conflict — the store then takes the other copy in, merges, and saves n+2.

import { MOBILE } from './mobile.js'
import { backupName, parseBackupName } from './backup-name.js'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
export const FOLDER_NAME = 'HipertroFit'
const TAG = { key: 'hipertrofit', value: 'sync' }
// Copies kept in the folder; older ones go to the Drive trash (recoverable for 30 days there).
export const DRIVE_KEEP = 100

/* ------------------------------ pure helpers ------------------------------ */

/** Our copies among a Drive listing ({ id, name, createdTime }), oldest number first. */
export function numbered(files) {
  return (files || [])
    .map(f => ({ ...f, seq: parseBackupName(f.name)?.seq || 0 }))
    .filter(f => f.seq > 0)
    .sort((a, b) => a.seq - b.seq || String(a.createdTime).localeCompare(String(b.createdTime)) || String(a.id).localeCompare(String(b.id)))
}

/**
 * Whether the copy `mine` just uploaded lost a race: another copy in `files` has its number and
 * was there first (earlier creation, or the same instant and a smaller id).
 */
export function lostRace(files, mine) {
  const seq = parseBackupName(mine.name)?.seq
  return (files || []).some(f => f.id !== mine.id && parseBackupName(f.name)?.seq === seq &&
    (String(f.createdTime) < String(mine.createdTime) || (String(f.createdTime) === String(mine.createdTime) && String(f.id) < String(mine.id))))
}

/** Which copies to trash so `keep` remain: the lowest numbers. */
export function toTrash(files, keep = DRIVE_KEEP) {
  const ours = numbered(files)
  return keep > 0 ? ours.slice(0, Math.max(0, ours.length - keep)) : []
}

/* ------------------------------ the token ------------------------------ */

// The Capacitor plugin proxy answers every property, `then` included, so it must never be the
// value of a promise or an async function: awaiting it calls GoogleDrive.then() on the native
// side, which rejects — and Settings never learned the app could connect (4.0.7). Everything
// here passes a box { p } around and unwraps it only to call a method.
let plugin = null
function drivePluginBox() {
  if (!MOBILE) return Promise.resolve(null)
  if (!plugin) {
    plugin = import('@capacitor/core')
      .then(core => (core.Capacitor.getPlatform() === 'android' ? { p: core.registerPlugin('GoogleDrive') } : null))
      .catch(() => null)
  }
  return plugin
}

/** Whether this build can sign in to Google Drive natively (the Android app). */
export async function googleDriveSupported() {
  return !!(await drivePluginBox())
}

let cached = { token: null, at: 0 }
const FRESH_MS = 40 * 60 * 1000   // access tokens live an hour; ask Play services again well before

/**
 * A Drive access token. `interactive` may show Google's account picker and consent screen (the
 * Settings "Connect" button); otherwise it only ever answers silently and rejects with code
 * CONSENT when the user has to connect again.
 */
export async function googleToken(interactive = false) {
  if (!interactive && cached.token && Date.now() - cached.at < FRESH_MS) return cached.token
  const box = await drivePluginBox()
  if (!box) throw new Error('Google Drive sign-in needs the Android app')
  const r = await box.p.authorize({ interactive })
  cached = { token: r.accessToken, at: Date.now() }
  return r.accessToken
}

export function forgetGoogleToken() {
  const t = cached.token
  cached = { token: null, at: 0 }
  return t
}

async function gfetch(url, opts = {}, retry = true) {
  const token = await googleToken()
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } })
  if (res.status === 401 && retry) { forgetGoogleToken(); return gfetch(url, opts, false) }
  if (!res.ok) {
    let msg = null
    try { msg = (await res.json()).error?.message } catch { /* not JSON */ }
    throw new Error(msg || 'Drive HTTP ' + res.status)
  }
  return res
}

const q = s => encodeURIComponent(s)

/* ------------------------------ the folder ------------------------------ */

/** The app's folder id: the remembered one while it is still there, else found by tag, else made. */
export async function ensureFolder(knownId) {
  if (knownId) {
    try {
      const f = await (await gfetch(`${API}/files/${knownId}?fields=id,trashed`)).json()
      if (f && !f.trashed) return f.id
    } catch { /* gone, or no longer ours — look for it again */ }
  }
  const query = `mimeType='${FOLDER_MIME}' and trashed=false and appProperties has { key='${TAG.key}' and value='${TAG.value}' }`
  const found = await (await gfetch(`${API}/files?q=${q(query)}&fields=files(id,createdTime)&orderBy=createdTime&pageSize=10`)).json()
  if (found.files && found.files.length) return found.files[0].id
  const made = await (await gfetch(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, appProperties: { [TAG.key]: TAG.value } }),
  })).json()
  return made.id
}

async function listFolder(folderId) {
  const files = []
  let page = ''
  do {
    const url = `${API}/files?q=${q(`'${folderId}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name,createdTime)&pageSize=1000${page ? '&pageToken=' + q(page) : ''}`
    const r = await (await gfetch(url)).json()
    files.push(...(r.files || []))
    page = r.nextPageToken || ''
  } while (page)
  return files
}

async function upload(folderId, name, data) {
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' })
  // Resumable: a single request is capped at 5 MB, and custom exercise pictures make a log grow.
  const init = await gfetch(`${UPLOAD}/files?uploadType=resumable`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' },
    body: meta,
  })
  const session = init.headers.get('Location')
  if (session) {
    return (await gfetch(session + (session.includes('?') ? '&' : '?') + 'fields=id,name,createdTime', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: data,
    })).json()
  }
  // A WebView that does not expose the Location header: one multipart request instead.
  const boundary = 'hipertrofit' + Math.random().toString(36).slice(2)
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${data}\r\n--${boundary}--`
  return (await gfetch(`${UPLOAD}/files?uploadType=multipart&fields=id,name,createdTime`, {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
  })).json()
}

const trash = id => gfetch(`${API}/files/${id}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ trashed: true }),
})

/* ------------------------------ the backend ------------------------------ */

/**
 * The store's view of Drive for a device record ({ folderId }). `onFolder` is told the folder id
 * when it is first found or made, so the record keeps it.
 */
export function googleBackend(rec, onFolder) {
  let folderId = rec.folderId || null
  const folder = async () => {
    const id = await ensureFolder(folderId)
    if (id !== folderId) { folderId = id; onFolder?.(id) }
    return id
  }
  const newest = async () => numbered(await listFolder(await folder())).at(-1) || null
  return {
    async head() {
      const last = await newest()
      return { ok: true, seq: last ? last.seq : 0, name: last ? last.name : null }
    },
    async latest() {
      const last = await newest()
      if (!last) return { ok: true, seq: 0, name: null }
      const data = await (await gfetch(`${API}/files/${last.id}?alt=media`)).text()
      return { ok: true, seq: last.seq, name: last.name, data }
    },
    async save({ date, baseSeq, data }) {
      const id = await folder()
      const before = numbered(await listFolder(id))
      const top = before.length ? before.at(-1).seq : 0
      if (typeof baseSeq === 'number' && baseSeq < top) return { ok: false, conflict: true, seq: top, name: before.at(-1).name }
      const name = backupName(top + 1, date)
      const mine = await upload(id, name, data)
      const after = await listFolder(id)
      if (lostRace(after, mine)) {
        await trash(mine.id).catch(() => {})
        return { ok: false, conflict: true, seq: top + 1, name }
      }
      for (const old of toTrash(after)) await trash(old.id).catch(() => { /* pruned next time */ })
      return { ok: true, seq: top + 1, name }
    },
  }
}

/** Hand the grant back to Google (Settings "Disconnect"). Best effort. */
export async function revokeGoogle() {
  const t = forgetGoogleToken()
  if (!t) return
  try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }) } catch { /* offline */ }
}
