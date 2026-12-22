import { describe, expect, it, vi } from 'vitest'
import { canonCode, findByCode, isStoreCode, sameCode, validCode } from './barcode.js'
import { canScanWeb, scanNative, scanWeb } from './scanner.js'

const EAN = '8480000109217'

describe('codes', () => {
  it('checks the last digit', () => {
    expect(['4006381333931', '96385074', '036000291452'].map(validCode)).toEqual([true, true, true])
    expect(['4006381333932', '96385047', '123', '', null].map(validCode)).toEqual([false, false, false, false, false])
  })
  it('UPC-A and EAN-13 of the same product are one', () => {
    expect(canonCode('036000291452')).toBe('0036000291452')
    expect(sameCode('036000291452', '0036000291452')).toBe(true)
    expect(sameCode('', '')).toBe(false)
  })
  it('knows the codes a shop prints for what it weighs', () => {
    expect(isStoreCode('2312345012345')).toBe(true)
    expect(isStoreCode('20123451')).toBe(false)   // eight digits: a fixed own-brand code (Lidl)
    expect(isStoreCode(EAN)).toBe(false)
  })
})

describe('which food a code is', () => {
  const pack = async () => ({ lines: [`${EAN}\tYogur\tHacendado\t57\t3.6\t4.2\t2.9\t\t\t\t\t125`] })
  const none = vi.fn(async () => null)
  it('the user\'s own correction wins, then the catalogue, without asking anyone', async () => {
    const mine = { src: 'm:1', ean: EAN, n: 'Mío' }
    expect(await findByCode(EAN, { own: [mine], pack, online: none })).toEqual({ food: mine, from: 'own' })
    expect(await findByCode(EAN, { pack, online: none })).toMatchObject({ food: { n: 'Yogur', por: { serv: 125 } }, from: 'pack' })
    expect(none).not.toHaveBeenCalled()
  })
  it('then Open Food Facts, also when the catalogue cannot be read', async () => {
    const food = { src: 'o:1', n: 'X' }
    expect(await findByCode('96385074', { pack: async () => { throw new Error() }, online: async () => ({ food }) })).toEqual({ food, from: 'online' })
  })
  it('tells unknown, known only by name, and could not ask apart', async () => {
    expect(await findByCode('96385074', { pack, online: none })).toEqual({ missing: true, name: '', b: '' })
    expect(await findByCode('96385074', { pack, online: async () => ({ food: null, name: 'Pan', b: 'B' }) })).toEqual({ missing: true, name: 'Pan', b: 'B' })
    expect(await findByCode('96385074', { pack, online: async () => { throw Object.assign(new Error(), { code: 'busy' }) } })).toEqual({ error: 'busy' })
  })
})

describe('the camera', () => {
  it('in the app: the code, nothing when backed out, or why not', async () => {
    const box = scan => async () => ({ plugin: { scan } })
    expect(await scanNative(box(async () => ({ code: EAN })))).toEqual({ code: EAN })
    expect(await scanNative(box(async () => ({ code: null })))).toEqual({ code: null })
    expect(await scanNative(box(async () => { throw Object.assign(new Error(), { code: 'DOWNLOADING' }) }))).toEqual({ problem: 'downloading' })
    expect(await scanNative(box(async () => { throw new Error() }))).toEqual({ problem: 'failed' })
    expect(await scanNative(async () => null)).toBe(null)
  })

  const browser = (reads, getUserMedia) => {
    const track = { stop: vi.fn() }
    class BarcodeDetector {
      static getSupportedFormats = async () => ['ean_13', 'qr_code']
      detect = async () => reads.shift() || []
    }
    return { track, g: { BarcodeDetector, navigator: { mediaDevices: { getUserMedia: getUserMedia || (async () => ({ getTracks: () => [track] })) } } } }
  }
  const video = () => ({ play: async () => {} })
  it('in a browser: skips misreadings, reports once and lets the camera go', async () => {
    const { g, track } = browser([[], [{ rawValue: '4006381333932' }], [{ rawValue: '4006381333931' }]])
    expect(await canScanWeb(g)).toBe(true)
    const got = await new Promise((ok, no) => scanWeb(video(), ok, no, g))
    expect(got).toBe('4006381333931')
    expect(track.stop).toHaveBeenCalledTimes(1)
  })
  it('closed while permission is being asked: the camera does not stay on', async () => {
    let grant
    const { g, track } = browser([[{ rawValue: '4006381333931' }]], () => new Promise(r => { grant = r }))
    const onCode = vi.fn()
    const stop = scanWeb(video(), onCode, onCode, g)
    await vi.waitFor(() => expect(grant).toBeTruthy())
    stop()
    grant({ getTracks: () => [track] })
    await vi.waitFor(() => expect(track.stop).toHaveBeenCalled())
    expect(onCode).not.toHaveBeenCalled()
  })
  it('says when permission was refused, and that Safari cannot', async () => {
    const { g } = browser([], async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }) })
    expect(await new Promise((ok, no) => scanWeb(video(), no, ok, g))).toBe('denied')
    expect(await canScanWeb({ navigator: {} })).toBe(false)
  })
})
