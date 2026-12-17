import { describe, expect, it } from 'vitest'
import { pullAction, syncRelevantChange, uploadJson, validScriptUrl } from './drive-sync.js'
import { backupName, maxSeq, nextBackupName, parseBackupName, backupsToPrune } from './backup-name.js'

describe('backup names', () => {
  it('starts at 00001, then the date and the fixed tail', () => {
    expect(backupName(1, '2026-12-17')).toBe('00001.2026-12-17-hipertrofit.bckup.json')
    expect(backupName(42, '2027-01-03')).toBe('00042.2027-01-03-hipertrofit.bckup.json')
  })

  it('reads its own names back, and nothing else', () => {
    expect(parseBackupName('00042.2027-01-03-hipertrofit.bckup.json')).toEqual({ seq: 42, date: '2027-01-03' })
    for (const n of ['hipertrofit-backup-2026-12-16.json', '42.2027-01-03-hipertrofit.bckup.json',
      '00042.2027-01-03-hipertrofit.bckup (1).json', '00042.2027-01-03-hipertrofit.bckup.json.bak', null]) {
      expect(parseBackupName(n)).toBe(null)
    }
  })

  it('numbers the next copy after the highest one, whatever the dates or the listing order', () => {
    const names = [backupName(3, '2026-12-18'), 'hipertrofit-backup-2026-12-16.json', backupName(7, '2026-12-17'), backupName(5, '2026-12-19')]
    expect(maxSeq(names)).toBe(7)
    expect(nextBackupName(names, '2026-12-20')).toBe('00008.2026-12-20-hipertrofit.bckup.json')
    expect(nextBackupName([], '2026-12-17')).toBe('00001.2026-12-17-hipertrofit.bckup.json')
    expect(nextBackupName(['hipertrofit-backup-2026-12-16.json'], '2026-12-17')).toBe('00001.2026-12-17-hipertrofit.bckup.json')
  })

  it('prunes by number, not by date, the oldest first', () => {
    const names = [backupName(10, '2026-12-01'), backupName(9, '2026-12-30'), backupName(11, '2026-12-02')]
    expect(backupsToPrune(names, 2)).toEqual([backupName(9, '2026-12-30')])
  })
})

describe('pullAction', () => {
  it('does nothing while the folder has nothing newer', () => {
    expect(pullAction({ remoteSeq: 4, lastSeq: 4, dirty: true, active: false })).toBe('none')
    expect(pullAction({ remoteSeq: 0, lastSeq: 0, dirty: false, active: false })).toBe('none')
    expect(pullAction({ remoteSeq: 3, lastSeq: 4, dirty: false, active: false })).toBe('none')
  })

  it('takes the newer copy outright when nothing changed here', () => {
    expect(pullAction({ remoteSeq: 5, lastSeq: 4, dirty: false, active: false })).toBe('take')
    expect(pullAction({ remoteSeq: 1, lastSeq: 0, dirty: false, active: false })).toBe('take')
  })

  it('merges when this device has changes of its own', () => {
    expect(pullAction({ remoteSeq: 5, lastSeq: 4, dirty: true, active: false })).toBe('merge')
  })

  it('waits while a session is running here', () => {
    expect(pullAction({ remoteSeq: 5, lastSeq: 4, dirty: false, active: true })).toBe('wait')
  })
})

describe('syncRelevantChange', () => {
  const S = { _ts: 1, active: null, workouts: [{ id: 'a' }], restSec: 90 }

  it('ignores the running session and the save stamp', () => {
    expect(syncRelevantChange(S, { ...S, _ts: 2, active: { id: 'x' } })).toBe(false)
  })

  it('counts a setting or a logged workout', () => {
    expect(syncRelevantChange(S, { ...S, restSec: 120 })).toBe(true)
    expect(syncRelevantChange(S, { ...S, workouts: [...S.workouts, { id: 'b' }] })).toBe(true)
  })

  it('a key carried over as the same object is no change', () => {
    expect(syncRelevantChange(S, { ...S })).toBe(false)
  })
})

describe('uploadJson', () => {
  it('leaves the running session out of the uploaded copy', () => {
    expect(JSON.parse(uploadJson({ active: { id: 'x' }, restSec: 90 }))).toEqual({ active: null, restSec: 90 })
  })
})

describe('validScriptUrl', () => {
  it('accepts a deployed web app address, and nothing else', () => {
    expect(validScriptUrl('https://script.google.com/macros/s/AKfycbx-abc_123/exec')).toBe(true)
    expect(validScriptUrl(' https://script.google.com/macros/s/AKfycbx-abc_123/exec ')).toBe(true)
    expect(validScriptUrl('https://script.google.com/macros/s/AKfycbx-abc_123/dev')).toBe(false)
    expect(validScriptUrl('https://example.com/macros/s/x/exec')).toBe(false)
    expect(validScriptUrl('')).toBe(false)
  })
})
