import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { asBarcode, hayOf, matches, mergeResults, parseQuery, searchIndex, searchLines } from './food-search.js'
import { genericFood, indexProducts, productByCode, productFood, searchGenerics, searchProducts } from './food-pack.js'
import { MACROS, plausible } from './food-values.js'
import { PORTIONS } from './food-portions.js'
import rows from './food-generics.js'

const hit = (name, q) => matches(hayOf(name), parseQuery(q))

describe('matching', () => {
  it('ignores accents, case, filler words and plurals', () => {
    expect(hit('Plátano', 'platanos')).toBe(true)
    expect(hit('Huevos revueltos', 'HUEVO')).toBe(true)
    expect(hit('Yogur griego', 'yogures griegos')).toBe(true)
    expect(hit('Nueces', 'nuez')).toBe(true)
    expect(hit('Aceite de oliva', 'aceite oliva')).toBe(true)
  })
  it('needs every word, each at the start of a word', () => {
    expect(hit('Arroz blanco', 'arroz integral')).toBe(false)
    expect(hit('Empanada', 'pan')).toBe(false)
  })
  it('an empty or filler-only query does not match everything', () => {
    expect(searchIndex([{ food: {}, name: ' x', hay: ' x' }], parseQuery('  '))).toEqual([])
    expect(searchLines([' arroz'], parseQuery(''))).toEqual([])
    expect(hit('Arroz', 'de')).toBe(false)
  })
  it('puts the food itself before those that only mention it', () => {
    const idx = ['Batido con arroz', 'Arroz con leche', 'Arroz'].map(n => ({ food: n, name: hayOf(n), hay: hayOf(n) }))
    expect(searchIndex(idx, parseQuery('arroz'))[0]).toBe('Arroz')
  })
})

it('mergeResults keeps the first of each food', () => {
  expect(mergeResults([[{ src: 'a', n: 1 }], [{ src: 'a', n: 2 }, { src: 'b' }]])).toEqual([{ src: 'a', n: 1 }, { src: 'b' }])
})
it('asBarcode takes a typed code and nothing else', () => {
  expect(asBarcode('8480000 123456')).toBe('8480000123456')
  expect(asBarcode('12345678')).toBe('12345678')
  expect(asBarcode('123')).toBe(null)
  expect(asBarcode('arroz')).toBe(null)
})

describe('the everyday foods', () => {
  it('have unique ids, names and believable values', () => {
    expect(new Set(rows.map(r => r[0])).size).toBe(rows.length)
    expect(new Set(rows.map(r => r[1])).size).toBe(rows.length)
    // Drinks with alcohol, and bran and cocoa, whose energy USDA counts without most of the fibre.
    const known = /Cerveza|Vino|Licor|Sangría|Salvado|Cacao puro/
    const odd = rows.map(r => genericFood(r, 'es').food).filter(f => !plausible(f) && !known.test(f.n))
    expect(odd.map(f => f.n)).toEqual([])
  })
  it('only use measures the app can name', () => {
    for (const r of rows) for (const [u, g] of Object.entries(r[12])) {
      expect(PORTIONS[u], r[1]).toBeTruthy()
      expect(g, r[1]).toBeGreaterThan(0)
    }
  })
  it('read in English for everyone but Spanish speakers', () => {
    expect(genericFood(rows[0], 'es').food.n).toMatch(/^Pollo/)
    expect(genericFood(rows[0], 'de').food.n).toMatch(/^Chicken/)
  })
})

describe('the catalogue that ships', () => {
  let g, p
  beforeAll(async () => {
    g = { index: rows.map(r => genericFood(r, 'es')) }
    p = await indexProducts(gunzipSync(readFileSync(new URL('../../public/food/products-es.bin', import.meta.url))).toString(), async () => {})
  })
  it('has the products its header says, all usable', () => {
    expect(p.head.license).toMatch(/ODbL/)
    expect(p.lines.length).toBe(p.head.count)
    const bad = p.lines.map(productFood).filter(f => !f.n || MACROS.some(k => !(f[k] >= 0)))
    expect(bad).toEqual([])
  })
  it('finds a product by its barcode', () => {
    const f = productFood(p.lines[0])
    expect(productByCode(p, f.ean)).toEqual(f)
    expect(productByCode(p, '00000000')).toBe(null)
  })

  // What a day in Spain is made of: [what is typed, what has to be among the first five].
  const DAY = [
    ['pechuga de pollo', /^Pollo, pechuga/], ['pollo', /^Pollo/], ['muslo pollo', /^Pollo, muslo/], ['pavo', /pavo/i],
    ['ternera', /^Ternera/], ['carne picada', /carne picada/], ['solomillo cerdo', /^Cerdo, solomillo/], ['lomo', /lomo/i],
    ['jamon serrano', /^Jamón curado/], ['jamón york', /^Jamón cocido/], ['salmon', /^Salmón/], ['atun', /^Atún/],
    ['merluza', /^Merluza/], ['gambas', /^Gambas/], ['huevo', /^Huevo/], ['clara de huevo', /^Clara/], ['tortilla francesa', /^Tortilla francesa/],
    ['tortilla de patatas', /^Tortilla de patata/i], ['leche', /^Leche/], ['leche semidesnatada', /^Leche semi/i], ['yogur griego', /^Yogur griego/],
    ['queso fresco', /queso fresco/i], ['mozzarella', /^Mozzarella/], ['whey', /suero|whey/i], ['arroz', /^Arroz/], ['arroz integral', /^Arroz integral/],
    ['pasta', /^Pasta/], ['macarrones', /^Pasta|Macarr/], ['avena', /^Avena/], ['pan', /^Pan/], ['pan integral', /^Pan.*integral/], ['tostada', /tostad/i],
    ['patata', /^Patata/], ['boniato', /^Boniato/], ['lentejas', /^Lentejas/], ['garbanzos', /^Garbanzos/], ['plátano', /^Plátano/], ['manzana', /^Manzana/],
    ['naranja', /^Naranja/], ['fresas', /^Fresas/], ['aguacate', /^Aguacate/], ['tomate', /^Tomate/], ['lechuga', /^Lechuga/], ['brocoli', /^Brécol/],
    ['aceite de oliva', /^Aceite de oliva/], ['almendras', /^Almendras/], ['nueces', /^Nueces/], ['crema de cacahuete', /^Crema de cacahuete/],
    ['café con leche', /^Café con leche/], ['cerveza', /^Cerveza/], ['chocolate negro', /^Chocolate negro/], ['mayonesa', /^Mayonesa/], ['miel', /^Miel/],
    ['yogur hacendado', /yogur/i], ['nutella', /Nutella|avellanas/i], ['coca cola', /cola/i], ['cola cao', /cola ?cao/i]
  ]
  it('the plain food comes before its variants', () => {
    const first = q => searchGenerics(g, q, 5)[0].n
    expect(['huevo', 'manzana', 'plátano', 'arroz'].map(first)).toEqual(['Huevo entero, crudo', 'Manzana', 'Plátano', expect.stringMatching(/^Arroz blanco/)])
  })
  it.each(DAY)('"%s" is among the first five', (q, want) => {
    const five = mergeResults([searchGenerics(g, q, 15), searchProducts(p, q, 40)]).slice(0, 5).map(f => f.n)
    expect(five.some(n => want.test(n)), five.join(' | ')).toBe(true)
  })
})

it('a file of another version is refused, not misread', async () => {
  await expect(indexProducts('{"v":2}\nx')).rejects.toThrow('version')
})
