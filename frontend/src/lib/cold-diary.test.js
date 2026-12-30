import { describe, expect, it } from 'vitest'
import { joinLog, monthsToMove, splitLog } from './cold-diary.js'

const e = (id, d) => ({ id, d, n: 'Rice' })
const log = [e('a', '2026-01-05'), e('b', '2026-01-06'), e('c', '2026-02-01'), e('d', '2026-11-30'), e('x', undefined), e('f', '2026-12-30')]
const json = m => JSON.stringify(log.filter(x => String(x.d).startsWith(m)))

describe('monthsToMove', () => {
  const months = (over, stored = new Map(), today = '2026-12-30') => [...monthsToMove(log, stored, over, today).keys()]
  it('takes the oldest first and only as many as needed', () => {
    expect(months(1)).toEqual(['2026-01'])
    expect(months(json('2026-01').length + 1)).toEqual(['2026-01', '2026-02'])
    expect(months(0)).toEqual([])
  })
  it('never this month, the one before, or a record without a day', () => {
    expect(months(1e9)).toEqual(['2026-01', '2026-02'])
    expect(months(1e9, new Map(), '2027-01-01')).toEqual(['2026-01', '2026-02', '2026-11'])
  })
  it('leaves alone those already there', () => expect(months(1e9, new Map([['2026-01', '']]))).toEqual(['2026-02']))
})

describe('splitLog', () => {
  it('leaves out a month only when the database has that very content', () => {
    const r = splitLog(log, new Map([['2026-01', json('2026-01')]]))
    expect(r.hot.map(x => x.id)).toEqual(['c', 'd', 'x', 'f'])
    expect(r.cold).toEqual({ '2026-01': 2 })
    expect(r.changed.size).toBe(0)
  })
  it('one edited comes back whole, and one emptied is emptied there too', () => {
    const r = splitLog(log, new Map([['2026-01', '[{"id":"a"}]'], ['2025-12', '[{"id":"z"}]'], ['2025-11', '[]']]))
    expect(r.hot).toBe(log)
    expect(r.cold).toEqual({})
    expect([...r.changed]).toEqual([['2026-01', json('2026-01')], ['2025-12', '[]']])
  })
})

it('joinLog puts the diary back, and what localStorage had wins', () => {
  const hot = [{ ...e('b', '2026-01-06'), n: 'Edited' }, e('f', '2026-12-30')]
  const r = joinLog(hot, [['2026-02', [e('c', '2026-02-01')]], ['2026-01', [e('a', '2026-01-05'), e('b', '2026-01-06')]]])
  expect(r.map(x => x.id)).toEqual(['a', 'c', 'b', 'f'])
  expect(r[2].n).toBe('Edited')
})
