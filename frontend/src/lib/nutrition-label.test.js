import { describe, expect, it } from 'vitest'
import { readLabel } from './nutrition-label.js'

// Words as the reader gives them. Each row is a list of [text, x]; a text of several words is laid
// out word by word. `turn` rotates the picture, `bend` lowers the right side of every row.
const H = 20, CW = 10
function photo(rows, { turn = 0, bend = 0, gap = 32, shuffle = false } = {}) {
  const a = turn * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a)
  const out = []
  rows.forEach((cells, r) => cells.forEach(([text, x]) => {
    for (const t of text.split(' ')) {
      const w = t.length * CW, y = r * gap + bend * (x / 400) ** 2
      const p = [[x, y], [x + w, y], [x + w, y + H], [x, y + H]].flatMap(([px, py]) => [px * cos - py * sin, px * sin + py * cos])
      out.push({ t, p })
      x += w + CW
    }
  }))
  return shuffle ? out.sort((p, q) => p.t < q.t ? -1 : 1) : out
}

const SPANISH = [
  [['Información nutricional', 0]],
  [['Valores medios', 0], ['Por 100 g', 330], ['Por ración (30 g)', 480], ['%IR*', 700]],
  [['Valor energético', 0], ['1961 kJ / 468 kcal', 300], ['588 kJ / 140 kcal', 510], ['7 %', 700]],
  [['Grasas', 0], ['18 g', 340], ['5,4 g', 510], ['8 %', 700]],
  [['de las cuales saturadas', 0], ['8,2 g', 340], ['2,5 g', 510], ['12 %', 700]],
  [['Hidratos de carbono', 0], ['68 g', 340], ['20 g', 510], ['8 %', 700]],
  [['de los cuales azúcares', 0], ['25 g', 340], ['7,5 g', 510], ['8 %', 700]],
  [['Fibra alimentaria', 0], ['2,8 g', 340], ['0,8 g', 510]],
  [['Proteínas', 0], ['6,9 g', 340], ['2,1 g', 510], ['4 %', 700]],
  [['Sal', 0], ['0,73 g', 340], ['0,22 g', 510], ['4 %', 700]],
  [['*Ingesta de referencia de un adulto medio (8400 kJ / 2000 kcal)', 0]],
]
const READ = { k: 468, p: 6.9, c: 68, f: 18, fb: 2.8, su: 25, sf: 8.2, sa: 0.73 }

describe('readLabel', () => {
  it('reads the column per 100 g of a Spanish table, and the weight of a serving', () => {
    expect(readLabel(photo(SPANISH))).toEqual({ values: READ, per: '100', serv: 30, doubt: false })
  })

  it('does not depend on the order of the words nor on the angle of the phone', () => {
    for (const turn of [-90, -12, 7, 90, 180]) expect(readLabel(photo(SPANISH, { turn, shuffle: true })).values).toEqual(READ)
  })

  it('follows rows that bend round a jar', () => {
    expect(readLabel(photo(SPANISH, { bend: 14 })).values).toEqual(READ)
  })

  it('takes the 100 g column also when the serving comes first', () => {
    const swapped = SPANISH.map(r => r.map(([s, x]) => [s, x === 0 || x === 700 ? x : x < 480 ? x + 200 : x - 200]))
    expect(readLabel(photo(swapped)).values).toEqual(READ)
  })

  it('reads names in several languages and energy on two lines', () => {
    const r = readLabel(photo([
      [['por/per/pour 100 ml', 300]],
      [['Energia / Energy / Énergie', 0], ['197 kJ', 320]],
      [['47 kcal', 320]],
      [['Lípidos / Fat / Matières grasses', 0], ['1,6 g', 360]],
      [['dos quais saturados / of which saturates', 0], ['1,0 g', 420]],
      [['Glucides / Carbohydrate', 0], ['4,8 g', 320]],
      [['dont sucres / of which sugars', 0], ['4,8 g', 340]],
      [['Protéines / Protein', 0], ['3,2 g', 320]],
      [['Sel / Salt', 0], ['0,13 g', 320]],
    ]))
    expect(r).toEqual({ values: { k: 47, p: 3.2, c: 4.8, f: 1.6, su: 4.8, sf: 1, sa: 0.13 }, per: '100', serv: null, doubt: false })
  })

  it('reads a table written as running text', () => {
    const r = readLabel(photo([
      [['Información nutricional por 100 g: Valor energético 1046 kJ/250 kcal;', 0]],
      [['Grasas 12 g, de las cuales saturadas 3 g; Hidratos de carbono 30 g, de los', 0]],
      [['cuales azúcares 5 g; Fibra 2 g; Proteínas', 0]],
      [['4,5 g; Sal 1,2 g.', 0]],
    ]))
    expect(r).toEqual({ values: { k: 250, p: 4.5, c: 30, f: 12, fb: 2, su: 5, sf: 3, sa: 1.2 }, per: '100', serv: null, doubt: false })
  })

  it('unsaturated fats, polyols and vitamins are nobody\'s value', () => {
    const v = readLabel(photo([
      [['por 100 g', 300]],
      [['Energía', 0], ['1690 kJ/404 kcal', 300]],
      [['Grasas', 0], ['20 g', 300]],
      [['monoinsaturadas', 0], ['9 g', 300]],
      [['poliinsaturadas', 0], ['4 g', 300]],
      [['Saturadas', 0], ['7 g', 300]],
      [['Hidratos de carbono', 0], ['50 g', 300]],
      [['polialcoholes', 0], ['11 g', 300]],
      [['Proteínas', 0], ['6 g', 300]],
      [['Vitamina B12', 0], ['2,5 µg', 300]],
    ])).values
    expect(v).toEqual({ k: 404, p: 6, c: 50, f: 20, sf: 7 })
  })

  it('undoes the usual slips of the reader: g as 9, 0 as O, 1 as l', () => {
    const v = readLabel(photo([
      [['Por 100 9', 300]],
      [['Valor energético', 0], ['1.046 kJ/25O kcal', 300]],
      [['Grasas', 0], ['12 9', 300]],
      [['de las cuales saturadas', 0], ['0,59', 300]],
      [['Hidratos de carbono', 0], ['3l g', 300]],
      [['de los cuales azúcares', 0], ['O,5 g', 300]],
      [['Proteínas', 0], ['59', 300]],
      [['Sal', 0], ['<0,01 g', 300]],
    ])).values
    expect(v).toEqual({ k: 250, p: 5, c: 31, f: 12, sf: 0.5, su: 0.5, sa: 0.01 })
  })

  it('works out 100 g from a serving when there is nothing else', () => {
    const r = readLabel(photo([
      [['Serving size 2/3 cup (50 g)', 0]],
      [['Calories 200', 0]],
      [['Total Fat 8 g', 0], ['10 %', 300]],
      [['Saturated Fat 1 g', 20], ['5 %', 300]],
      [['Trans Fat 0 g', 20]],
      [['Sodium 160 mg', 0], ['7 %', 300]],
      [['Total Carbohydrate 30 g', 0], ['11 %', 300]],
      [['Dietary Fiber 4 g', 20], ['14 %', 300]],
      [['Total Sugars 12 g', 20]],
      [['Includes 10 g Added Sugars', 40], ['20 %', 340]],
      [['Protein 3 g', 0]],
    ]))
    expect(r).toEqual({ values: { k: 400, p: 6, c: 52, f: 16, fb: 8, su: 24, sf: 2, sa: 0.8 }, per: 'serving', serv: 50, doubt: false })
  })

  it('gives only what it could read, and says when it does not add up', () => {
    const some = readLabel(photo([[['Grasas', 0], ['12 g', 300]], [['Proteínas', 0], ['7 g', 300]]]))
    expect(some).toEqual({ values: { p: 7, f: 12 }, per: null, serv: null, doubt: false })
    // 1,8 read as 18: the calories do not follow.
    const off = SPANISH.map(r => r.map(([s, x]) => [s === '18 g' ? '88 g' : s, x]))
    expect(readLabel(photo(off)).doubt).toBe(true)
  })

  it('takes calories from kilojoules when they come alone', () => {
    expect(readLabel(photo([[['por 100 g', 300]], [['Energía', 0], ['1046 kJ', 300]], [['Grasas', 0], ['12 g', 300]]])).values).toEqual({ k: 250, f: 12 })
  })

  it('reads what Google\'s reader really gave for a photo taken at an angle: 50g as 509, 4,1g as 4,19', () => {
    const words = [
      ['Información', 199, 318, 305, 318, 305, 337, 199, 337], ['nutricional', 313, 318, 408, 318, 408, 337, 313, 337],
      ['100g', 426, 318, 467, 318, 467, 337, 426, 337], ['Energia', 202, 354, 265, 354, 265, 373, 202, 373],
      ['Grasas', 206, 422, 263, 422, 263, 436, 206, 436], ['saturadas', 208, 455, 286, 455, 286, 469, 208, 469],
      ['Hidratos', 211, 485, 275, 486, 274, 502, 210, 501], ['de', 283, 487, 300, 487, 299, 502, 282, 502],
      ['carbono', 308, 487, 371, 488, 370, 503, 307, 502], ['azúcares', 213, 518, 282, 519, 281, 534, 212, 533],
      ['Fibra', 215, 548, 253, 549, 252, 564, 214, 563], ['alimentaria', 261, 549, 346, 551, 345, 566, 260, 564],
      ['Proteinas', 217, 582, 290, 582, 290, 595, 217, 595], ['Sal', 226, 611, 239, 611, 239, 625, 226, 625],
      ['2230kJ/', 425, 353, 490, 353, 490, 368, 425, 368], ['536kcal', 426, 386, 488, 387, 487, 403, 425, 402],
      ['33g', 427, 422, 455, 422, 455, 438, 427, 438], ['2,9g', 427, 454, 461, 455, 460, 473, 426, 472],
      ['509', 429, 487, 456, 490, 453, 506, 426, 503], ['0,5g', 428, 518, 461, 522, 458, 538, 425, 534],
      ['4,19', 429, 551, 461, 555, 458, 570, 426, 566], ['6,2g', 428, 582, 461, 583, 460, 601, 427, 600],
      ['1,3g', 431, 616, 462, 616, 462, 632, 431, 632], ['25g', 531, 318, 563, 318, 563, 337, 531, 337],
      ['558kJ/', 531, 353, 587, 353, 587, 368, 531, 368], ['134kcal', 532, 388, 595, 388, 595, 403, 532, 403],
      ['8,3g', 530, 423, 565, 423, 565, 440, 530, 440], ['0.79', 532, 451, 566, 457, 562, 476, 528, 470],
      ['139', 534, 487, 559, 492, 555, 507, 530, 502], ['<0,59', 531, 517, 573, 522, 570, 539, 528, 534],
      ['1,0g', 530, 554, 562, 554, 562, 572, 530, 572], ['1,6g', 530, 586, 562, 586, 562, 603, 530, 603],
      ['0,33g', 528, 615, 571, 616, 570, 633, 527, 632], ['%IR', 631, 317, 667, 317, 667, 333, 631, 333],
      ['7%', 629, 388, 654, 388, 654, 403, 629, 403], ['12%', 628, 423, 663, 423, 663, 437, 628, 437], ['4%', 626, 457, 651, 457, 651, 471, 626, 471],
      ['5%', 625, 490, 650, 490, 650, 504, 625, 504], ['<1%', 624, 523, 660, 523, 660, 537, 624, 537], ['3%', 621, 587, 646, 587, 646, 600, 621, 600],
      ['6%', 620, 618, 644, 618, 644, 631, 620, 631],
    ].map(([t, ...p]) => ({ t, p }))
    expect(readLabel(words)).toEqual({ values: { k: 536, p: 6.2, c: 50, f: 33, fb: 4.1, su: 0.5, sf: 2.9, sa: 1.3 }, per: '100', serv: null, doubt: false })
  })

  it('a picture of something else is no table', () => {
    expect(readLabel(photo([[['Consumir preferentemente antes del 12 03 2027', 0]], [['Peso neto 500 g', 0]]]))).toBe(null)
    expect(readLabel([])).toBe(null)
    expect(readLabel(null)).toBe(null)
  })
})
