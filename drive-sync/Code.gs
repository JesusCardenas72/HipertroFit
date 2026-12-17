/**
 * HipertroFit ⇄ Google Drive — the bridge the app syncs through (see docs/DRIVE_SYNC.md).
 *
 * Deployed by you, in your own Google account, as a web app that runs as you: it is the only
 * thing that touches Drive, and only the one folder below. The app never sees a Google password
 * or an OAuth token — it sends a shared secret (TOKEN, a Script Property) with every request.
 *
 * Every save writes a new file into FOLDER_ID named
 *
 *   00001.2026-12-17-hipertrofit.bckup.json
 *
 * — a five-digit running number (the highest is the newest), the date, a fixed tail. The number
 * is taken here, under a lock, so two devices saving at once never get the same one. Same
 * pattern as frontend/src/lib/backup-name.js: keep them in step.
 *
 * Requests: POST, body = JSON text { token, action, ... }.
 *   action 'head'  → { ok, seq, name }               the newest copy (seq 0 / name null: none yet)
 *   action 'latest'→ { ok, seq, name, data }         the same, with its content (the JSON as text)
 *   action 'save'  → { ok, seq, name }               writes data as the next number
 *                    { ok: false, conflict: true, seq, name } when baseSeq is behind the folder
 */

// The folder the copies go to: the id at the end of its Drive address
// (https://drive.google.com/drive/folders/<FOLDER_ID>).
var FOLDER_ID = 'PEGA_AQUI_EL_ID_DE_LA_CARPETA'

// How many numbered copies the folder keeps; older ones go to the Drive trash (recoverable there
// for 30 days). 0 keeps every copy.
var KEEP = 100

var NAME_RE = /^(\d{5})\.(\d{4}-\d{2}-\d{2})-hipertrofit\.bckup\.json$/

function doPost(e) {
  var req
  try { req = JSON.parse(e.postData.contents) } catch (err) { return out({ ok: false, error: 'bad request' }) }
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN')
  if (!token || req.token !== token) return out({ ok: false, error: 'unauthorized' })
  try {
    if (req.action === 'head') return out(head(false))
    if (req.action === 'latest') return out(head(true))
    if (req.action === 'save') return out(save(req))
    return out({ ok: false, error: 'unknown action' })
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) })
  }
}

// A browser opening the address shows this instead of an error: handy to check the deployment.
function doGet() {
  return out({ ok: true, app: 'hipertrofit-drive-sync' })
}

function ours() {
  var list = []
  var it = DriveApp.getFolderById(FOLDER_ID).getFiles()
  while (it.hasNext()) {
    var f = it.next()
    var m = NAME_RE.exec(f.getName())
    if (m) list.push({ seq: Number(m[1]), file: f })
  }
  list.sort(function (a, b) { return a.seq - b.seq })
  return list
}

function head(withData) {
  var list = ours()
  var last = list[list.length - 1]
  if (!last) return { ok: true, seq: 0, name: null }
  var res = { ok: true, seq: last.seq, name: last.file.getName() }
  if (withData) res.data = last.file.getBlob().getDataAsString('UTF-8')
  return res
}

function save(req) {
  if (typeof req.data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(req.date || '')) return { ok: false, error: 'bad save' }
  var lock = LockService.getScriptLock()
  lock.waitLock(30000)
  try {
    var list = ours()
    var top = list.length ? list[list.length - 1].seq : 0
    // Another device saved since this one last looked: it has to take that copy in first.
    if (typeof req.baseSeq === 'number' && req.baseSeq < top) {
      return { ok: false, conflict: true, seq: top, name: list[list.length - 1].file.getName() }
    }
    var seq = top + 1
    var name = ('0000' + seq).slice(-5) + '.' + req.date + '-hipertrofit.bckup.json'
    DriveApp.getFolderById(FOLDER_ID).createFile(name, req.data, 'application/json')
    if (KEEP > 0) {
      for (var i = 0; i < list.length + 1 - KEEP; i++) list[i].file.setTrashed(true)
    }
    return { ok: true, seq: seq, name: name }
  } finally {
    lock.releaseLock()
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}

// Run once from the editor (Run ▸ setup) to create the secret the app will ask for: it is written
// to the log (View ▸ Logs) and kept in the Script Properties. Running it again makes a new one,
// and every device then needs the new value.
function setup() {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '')
  PropertiesService.getScriptProperties().setProperty('TOKEN', token)
  DriveApp.getFolderById(FOLDER_ID).getName()   // asks for the Drive permission now, not on the first save
  Logger.log('TOKEN: ' + token)
}
