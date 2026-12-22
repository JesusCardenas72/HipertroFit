import { describe, expect, it, vi } from 'vitest'
import { allowed, foodOfProduct, productOnline, searchOnline } from './off.js'

const P = { code: '8480000109217', product_name: 'Yogur natural', brands: 'Hacendado,Mercadona', serving_quantity: '125',
  nutriments: { 'energy-kcal_100g': 57, proteins_100g: 3.6, carbohydrates_100g: 4.2, fat_100g: 2.9, 'saturated-fat_100g': '1.9' } }
const res = (body, status = 200) => vi.fn(async () => ({ ok: status < 400, status, json: async () => body }))

describe('a product', () => {
  it('becomes a food per 100 g', () => {
    expect(foodOfProduct(P)).toEqual({ src: 'o:8480000109217', ean: '8480000109217', n: 'Yogur natural', b: 'Hacendado',
      k: 57, p: 3.6, c: 4.2, f: 2.9, sf: 1.9, por: { serv: 125 } })
    expect(foodOfProduct({ ...P, brands: ['xx:hacendado'] }).b).toBe('hacendado')
  })
  it('is refused without a name or with values that cannot be true', () => {
    expect(foodOfProduct({ ...P, product_name: '' })).toBe(null)
    expect(foodOfProduct({ ...P, nutriments: { ...P.nutriments, 'energy-kcal_100g': 239 } })).toBe(null)
    expect(foodOfProduct({ ...P, nutriments: { proteins_100g: 3 } })).toBe(null)
    expect(foodOfProduct(null)).toBe(null)
  })
})

describe('asking', () => {
  it('sends the code alone, with no credentials', async () => {
    const f = res({ product: P })
    expect((await productOnline('8480000109217', f)).food.n).toBe('Yogur natural')
    expect(f.mock.calls[0][0]).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v3\/product\/8480000109217\.json\?fields=/)
    expect(f.mock.calls[0][1]).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
  })
  it('tells "not there" from "cannot be reached"', async () => {
    expect(await productOnline('1', res({}, 404))).toBe(null)
    await expect(productOnline('1', res({}, 500))).rejects.toMatchObject({ code: 'offline' })
    await expect(productOnline('1', vi.fn(async () => { throw new TypeError('net') }))).rejects.toMatchObject({ code: 'offline' })
    await expect(searchOnline('x', 'es', res({}, 429))).rejects.toMatchObject({ code: 'busy' })
  })
  it('keeps the name of a product whose values are unusable', async () => {
    expect(await productOnline('1', res({ product: { ...P, nutriments: {} } }))).toEqual({ food: null, name: 'Yogur natural', b: 'Hacendado' })
  })
  it('search drops the unusable and the repeated', async () => {
    const l = await searchOnline('yogur & fruta', 'es', res({ hits: [P, P, { code: '1' }] }))
    expect(l).toHaveLength(1)
  })
  it('stops before the service would', () => {
    const now = Date.now() + 1e6
    const ok = Array.from({ length: 20 }, () => allowed('search', now)).filter(Boolean).length
    expect(ok).toBe(8)
    expect(allowed('search', now + 60001)).toBe(true)
  })
})
