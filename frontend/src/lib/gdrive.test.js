import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./mobile.js', () => ({ MOBILE: true }))
const authorize = vi.fn(async () => ({ accessToken: 'tk' }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  // Like Capacitor's proxy, the plugin answers `then` — and the native side rejects it. Awaiting
  // the plugin itself hid "Connect to Google Drive" in 4.0.7.
  registerPlugin: () => ({ authorize, then: (_ok, fail) => fail(new Error('"GoogleDrive.then()" is not implemented on android')) }),
}))

import { googleBackend, googleDriveSupported, googleToken, lostRace, numbered, toTrash, DRIVE_KEEP } from './gdrive.js'
import { backupName } from './backup-name.js'

/* A small Drive: files by id, the REST calls lib/gdrive.js makes, nothing more. */
let files, n, clock, onPut
const F = (o) => { const id = 'f' + (++n); files[id] = { id, trashed: false, createdTime: new Date(1e12 + (++clock) * 1000).toISOString(), parents: [], ...o }; return files[id] }
const json = (body, headers = {}) => ({ ok: true, status: 200, headers: { get: k => headers[k] ?? null }, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })

function drive(url, opts = {}) {
  expect(opts.headers?.Authorization).toBe('Bearer tk')
  const u = new URL(url)
  const m = opts.method || 'GET'
  const path = u.pathname
  const q = u.searchParams.get('q') || ''
  if (path === '/drive/v3/files' && m === 'GET') {
    let list = Object.values(files).filter(f => !f.trashed)
    const parent = /'([^']+)' in parents/.exec(q)
    if (parent) list = list.filter(f => f.parents.includes(parent[1]))
    else list = list.filter(f => f.mimeType === 'application/vnd.google-apps.folder' && f.appProperties?.hipertrofit === 'sync')
    return json({ files: list.map(({ id, name, createdTime }) => ({ id, name, createdTime })) })
  }
  if (path === '/drive/v3/files' && m === 'POST') return json({ id: F(JSON.parse(opts.body)).id })
  if (path === '/upload/drive/v3/files' && m === 'POST') return json({}, { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=' + encodeURIComponent(opts.body) })
  if (path === '/upload/drive/v3/files' && m === 'PUT') {
    onPut?.()
    const meta = JSON.parse(u.searchParams.get('upload_id'))
    const f = F({ ...meta, data: opts.body })
    return json({ id: f.id, name: f.name, createdTime: f.createdTime })
  }
  const id = path.split('/').pop()
  if (m === 'PATCH') { files[id].trashed = JSON.parse(opts.body).trashed; return json({ id }) }
  if (u.searchParams.get('alt') === 'media') return json(files[id].data)
  if (files[id]) return json({ id, trashed: files[id].trashed })
  return { ok: false, status: 404, json: async () => ({ error: { message: 'not found' } }) }
}

beforeEach(() => {
  files = {}; n = 0; clock = 0; onPut = null
  globalThis.fetch = vi.fn(async (url, opts) => drive(url, opts))
})

const ours = () => Object.values(files).filter(f => !f.trashed && f.name?.endsWith('.bckup.json')).map(f => f.name).sort()

describe('googleBackend', () => {
  it('makes its folder once, numbers from 00001 and reads the newest back', async () => {
    const seen = []
    const api = googleBackend({}, id => seen.push(id))
    expect(await api.head()).toEqual({ ok: true, seq: 0, name: null })
    expect(await api.save({ date: '2026-12-17', baseSeq: 0, data: '{"a":1}' })).toEqual({ ok: true, seq: 1, name: '00001.2026-12-17-hipertrofit.bckup.json' })
    expect(await api.save({ date: '2026-12-18', baseSeq: 1, data: '{"a":2}' })).toMatchObject({ ok: true, seq: 2 })
    expect(Object.values(files).filter(f => f.mimeType === 'application/vnd.google-apps.folder')).toHaveLength(1)
    expect(seen).toHaveLength(1)
    expect(await api.latest()).toEqual({ ok: true, seq: 2, name: '00002.2026-12-18-hipertrofit.bckup.json', data: '{"a":2}' })
  })

  it('a second device finds the same folder by its tag', async () => {
    await googleBackend({}).save({ date: '2026-12-17', baseSeq: 0, data: '{}' })
    const other = await googleBackend({}).head()
    expect(other.seq).toBe(1)
  })

  it('refuses to save over a newer copy', async () => {
    const api = googleBackend({})
    await api.save({ date: '2026-12-17', baseSeq: 0, data: '{}' })
    await api.save({ date: '2026-12-17', baseSeq: 1, data: '{}' })
    expect(await api.save({ date: '2026-12-17', baseSeq: 1, data: '{}' })).toMatchObject({ ok: false, conflict: true, seq: 2 })
    expect(ours()).toHaveLength(2)
  })

  it('losing a race for the same number trashes its own copy and reports a conflict', async () => {
    const api = googleBackend({})
    await api.save({ date: '2026-12-17', baseSeq: 0, data: '{}' })
    const folder = Object.values(files).find(f => f.mimeType === 'application/vnd.google-apps.folder').id
    // The other device's 00002 lands while this one is uploading its own 00002.
    onPut = () => { onPut = null; F({ name: backupName(2, '2026-12-17'), parents: [folder], data: '{"other":1}' }) }
    expect(await api.save({ date: '2026-12-17', baseSeq: 1, data: '{"mine":1}' })).toMatchObject({ ok: false, conflict: true })
    expect(ours()).toEqual([backupName(1, '2026-12-17'), backupName(2, '2026-12-17')])
    expect((await api.latest()).data).toBe('{"other":1}')
  })

  it('asks Play services for the token without any dialog', () => {
    expect(authorize).toHaveBeenCalledWith({ interactive: false })
  })
})

describe('pure helpers', () => {
  const f = (seq, t, id) => ({ id, name: backupName(seq, '2026-12-17'), createdTime: t })

  it('orders copies by number and ignores anything else', () => {
    expect(numbered([f(3, 'a', 'x'), { id: 'o', name: 'notes.txt' }, f(1, 'b', 'y')]).map(x => x.seq)).toEqual([1, 3])
  })

  it('the later of two copies with the same number is the one that lost', () => {
    const first = f(2, '2026-12-17T10:00:00Z', 'b'), second = f(2, '2026-12-17T10:00:01Z', 'a')
    expect(lostRace([first, second], second)).toBe(true)
    expect(lostRace([first, second], first)).toBe(false)
    const same = f(2, '2026-12-17T10:00:00Z', 'a')
    expect(lostRace([first, same], first)).toBe(true)   // same instant: the smaller id stays
  })

  it('trashes the lowest numbers beyond the ones kept', () => {
    const list = [1, 2, 3, 4].map(s => f(s, 't' + s, 'i' + s))
    expect(toTrash(list, 2).map(x => x.seq)).toEqual([1, 2])
    expect(toTrash(list, 0)).toEqual([])
    expect(DRIVE_KEEP).toBe(100)
  })
})

describe('the native plugin', () => {
  it('is found on Android even though the plugin proxy is a thenable', async () => {
    await expect(googleDriveSupported()).resolves.toBe(true)
  })
  it('asks the plugin for a token without awaiting the plugin itself', async () => {
    await expect(googleToken(true)).resolves.toBe('tk')
    expect(authorize).toHaveBeenCalledWith({ interactive: true })
  })
})
