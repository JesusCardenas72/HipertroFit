// Builds src/lib/food-generics.js (the everyday foods bundled with the app) from
// scripts/generic-foods.txt and the three public-domain (CC0) USDA FoodData Central dumps:
//   node scripts/build-generic-foods.mjs <sr_legacy.json> <survey.json> <foundation.json> [--list]
// Downloads: https://fdc.nal.usda.gov/download-datasets
import { readFileSync, writeFileSync } from 'node:fs'
import { PORTIONS } from '../src/lib/food-portions.js'

const [sr, sv, fd] = process.argv.slice(2)
const list = process.argv.includes('--list')
if (!sr || !sv || !fd) { console.error('usage: build-generic-foods.mjs <sr> <survey> <foundation>'); process.exit(1) }
const load = p => Object.values(JSON.parse(readFileSync(p, 'utf8')))[0]
const clean = s => s.replace(/\u00a0/g, ' ')
const DB = { r: load(sr), n: load(sv), f: load(fd) }

const pick = (src, start) => DB[src]
  .filter(f => start.endsWith('$') ? clean(f.description).replace(/ \(Includes foods.*/, '') === clean(start.slice(0, -1)) : clean(f.description).startsWith(clean(start)))
  .sort((a, b) => a.description.length - b.description.length || a.fdcId - b.fdcId)[0]

const r1 = x => Math.round(x * 10) / 10
const r2 = x => Math.round(x * 100) / 100
function nutrients(f) {
  const m = {}
  for (const n of f.foodNutrients) if (n.amount != null) m[n.nutrient.id] = n.amount
  const p = m[1003], fat = m[1004] ?? m[1085], carb = m[1005] ?? m[1050]
  const fib = m[1079] ?? m[2033]
  if (p == null || fat == null || carb == null) return null
  const kcal = m[1008] ?? m[2047] ?? m[2048] ?? (4 * p + 4 * carb + 9 * fat)
  // USDA counts fibre inside carbohydrate; European labels (and Open Food Facts here) do not.
  // Everything in the diary uses the European meaning, or the two sources could not be added up.
  const net = Math.max(0, carb - (fib || 0))
  const sugar = m[2000] ?? m[1063], sat = m[1258], na = m[1093]
  return [Math.round(kcal), r1(Math.max(0, p)), r1(net), r1(Math.max(0, fat)),
    fib == null ? null : r1(fib), sugar == null ? null : r1(sugar), sat == null ? null : r1(sat),
    na == null ? null : r2(na * 2.5 / 1000)]
}

function portionCode(txt) {
  const s = txt.toLowerCase()
  if (/^(small)\b/.test(s)) return 'us'
  if (/^(medium)\b/.test(s)) return 'um'
  if (/^(large)\b/.test(s)) return 'ul'
  if (/^(tbsp|tablespoon)\b/.test(s)) return 'tbsp'
  if (/^(tsp|teaspoon)\b/.test(s)) return 'tsp'
  if (/^cup\b/.test(s)) return 'cup'
  if (/^(regular |thin |medium |large )?slice\b/.test(s)) return 'sl'
  if (/^(fruit|fillet|breast|thigh|drumstick|wing|egg|cookie|cracker|tortilla|bagel|croissant|roll|muffin|doughnut|waffle|pancake|cake|link|frankfurter|patty|pita|date|fig|pepper|potato|sweetpotato|carrot|olive|nugget|taco|burrito|sandwich|hamburger|cheeseburger|croquette|empanada|egg roll|sushi roll|piece|bar)\b/.test(s)) return 'u'
  return null
}
function portions(f, extra, solid) {
  const out = {}
  for (const q of f.foodPortions || []) {
    let txt = q.portionDescription || q.modifier || '', n = q.amount ?? q.value ?? 1
    if (q.measureUnit?.name && !['undetermined', 'RACC'].includes(q.measureUnit.name)) txt = q.measureUnit.name + ' ' + txt
    if (q.portionDescription) { const m = /^([\d.]+)\s+(.*)$/.exec(txt); if (!m) continue; n = +m[1]; txt = m[2] }
    const c = portionCode(txt.trim())
    if (!c || out[c] || !(n > 0) || !(q.gramWeight > 0)) continue
    const g = r1(q.gramWeight / n)
    // A whole turkey breast is not a serving, and nobody measures a steak in cups.
    if ((c === 'u' && g > 450) || (c === 'cup' && solid)) continue
    out[c] = g
  }
  for (const e of (extra || '').split(',').filter(Boolean)) {
    const [c, g] = e.split(':')
    if (!PORTIONS[c] || !(+g > 0)) throw new Error('bad portion ' + e)
    out[c] = +g
  }
  return out
}

// "Fish, cod, Atlantic, raw (Includes foods for…)" → what an English speaker needs to read.
const english = s => clean(s).replace(/\s*\((Includes foods|may contain|may have|includes boiling)[^)]*\)/gi, '')
  .replace(/, (without salt|unenriched|year round average|all commercial varieties|NFS|without added salt|all grades|choice)(?=,|$)/gi, '')
  .replace(/broilers? or fryers, /i, '').replace(/^Beverages, |^Alcoholic beverage, |^Nuts, /, '')
  .replace(/, trimmed to [\d/]+" fat/i, '').replace(/^./, c => c.toUpperCase())

let section = ''
const rows = [], seen = new Set(), bad = []
for (const line of readFileSync(new URL('./generic-foods.txt', import.meta.url), 'utf8').split('\n')) {
  if (line.startsWith('## ')) section = line.slice(3)
  if (!line.trim() || line.startsWith('#')) continue
  const [es, ref, alias = '', extra = ''] = line.split('|')
  const f = pick(ref[0], ref.slice(2))
  const n = f && nutrients(f)
  if (!n) { bad.push(es + ' → ' + ref + (f ? ' (no macros)' : ' (not found)')); continue }
  let id = 'g:' + f.fdcId
  if (seen.has(id)) id += 'b'
  if (seen.has(id)) { bad.push('duplicate ' + es); continue }
  seen.add(id)
  // kcal and macros must agree, alcohol aside: a wrong match usually shows up here first.
  const est = 4 * n[1] + 4 * n[2] + 9 * n[3] + 2 * (n[4] || 0)
  if (Math.abs(est - n[0]) > Math.max(25, n[0] * 0.2)) console.warn('check', es, n.slice(0, 5).join(' '), '≈', Math.round(est))
  if (list) console.log(es, '→', f.description, n.slice(0, 4).join('/'), JSON.stringify(portions(f, extra, /^(Carne|Pescado|Huevos)/.test(section) || /^Queso (?!cottage|crema)|^Chocolate/.test(es))))
  rows.push([id, es, english(f.description), alias.trim(), ...n, portions(f, extra, /^(Carne|Pescado|Huevos)/.test(section) || /^Queso (?!cottage|crema)|^Chocolate/.test(es))])
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1) }
writeFileSync(new URL('../src/lib/food-generics.js', import.meta.url),
  '// Generated by scripts/build-generic-foods.mjs — do not edit by hand.\n' +
  '// Source: USDA FoodData Central (CC0). Values per 100 g; carbohydrate without fibre.\n' +
  '// [id, es, en, aliases, kcal, protein, carbs, fat, fibre, sugars, saturates, salt, portions]\n' +
  'export default [\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]\n')
console.log(rows.length, 'foods')
