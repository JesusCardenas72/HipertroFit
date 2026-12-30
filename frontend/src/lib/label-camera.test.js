import { expect, it, vi } from 'vitest'
import { canReadLabel, photographLabel } from './label-camera.js'

const box = plugin => () => Promise.resolve({ plugin })
const word = (t, x, y) => ({ t, p: [x, y, x + t.length * 10, y, x + t.length * 10, y + 20, x, y + 20] })

it('is offered only where there is a reader, which is made ready on the way', async () => {
  const prepare = vi.fn(() => Promise.reject(new Error('no network')))
  expect(await canReadLabel(box({ prepare }))).toBe(true)
  expect(prepare).toHaveBeenCalled()
  expect(await canReadLabel(() => Promise.resolve(null))).toBe(false)
  expect(await canReadLabel()).toBe(false)
})

it('tells a reading from a cancelled photo, an illegible one and a reader still on its way', async () => {
  const words = [word('Grasas', 0, 0), word('12', 200, 0), word('g', 230, 0)]
  expect((await photographLabel(box({ capture: async () => ({ words }) }))).label.values).toEqual({ f: 12 })
  expect(await photographLabel(box({ capture: async () => ({ words: null }) }))).toBe(null)
  expect(await photographLabel(box({ capture: async () => ({ words: [] }) }))).toEqual({ problem: 'unread' })
  expect(await photographLabel(box({ capture: () => Promise.reject(Object.assign(new Error('x'), { code: 'DOWNLOADING' })) }))).toEqual({ problem: 'downloading' })
  expect(await photographLabel(box({ capture: () => Promise.reject(new Error('x')) }))).toEqual({ problem: 'failed' })
})
