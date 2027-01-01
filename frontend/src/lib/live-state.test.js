import { describe, expect, it } from 'vitest'
import { liveText, onlyLive, withLive } from './live-state.js'

const workouts = [{ id: 'w' }]
const S = { workouts, restSec: 90, active: { id: 'a', n: 1 }, _ts: 10 }
const ticked = { ...S, active: { id: 'a', n: 2 }, _ts: 11 }

describe('onlyLive', () => {
  it('a change in the running workout alone', () => expect(onlyLive(S, ticked)).toBe(true))
  it('anything else that changed, came or went is not', () => {
    expect(onlyLive(S, { ...ticked, restSec: 60 })).toBe(false)
    expect(onlyLive(S, { ...ticked, workouts: [{ id: 'w' }] })).toBe(false)
    expect(onlyLive(S, { ...ticked, extra: 1 })).toBe(false)
    const { restSec: _, ...less } = ticked
    expect(onlyLive(S, less)).toBe(false)
  })
  it('without a state known to be written, or without its stamp, is not', () => {
    expect(onlyLive(null, ticked)).toBe(false)
    expect(onlyLive({ ...S, _ts: undefined }, ticked)).toBe(false)
  })
})

describe('withLive', () => {
  it('brings the whole state up to date, also when the workout is gone', () => {
    expect(withLive(S, liveText(ticked, S))).toEqual(ticked)
    expect(withLive(S, liveText({ ...ticked, active: undefined }, S)).active).toBe(null)
  })
  it('a copy of another state, one cut short or none leaves it as it was', () => {
    const text = liveText(ticked, S)
    expect(withLive({ ...S, _ts: 12 }, text)).toEqual({ ...S, _ts: 12 })
    for (let n = 0; n < text.length; n++) expect(withLive(S, text.slice(0, n))).toBe(S)
    for (const bad of [null, 'null', '{}', '[]', '{"base":10}', '{"base":10,"_ts":11}']) expect(withLive(S, bad)).toBe(S)
  })
})
