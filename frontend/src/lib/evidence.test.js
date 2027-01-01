import { expect, it } from 'vitest'
import es from '../locales/es.js'
import { GUIDE, KINDS, LEVELS, REFS, TOPICS, refUrl } from './evidence.js'

const files = import.meta.glob(['../components/{Evidence,NutritionMetrics,FoodParts,FoodDay,FoodShelf,FoodTrends,StalledCard,DietBreak,CalorieBank}.jsx', '../views/Nutrition.jsx', '../sheets-{food,goals}.jsx', './nutrition-tips.js'], { query: '?raw', import: 'default', eager: true })

it('every topic has its texts, a level and real sources', () => {
  for (const [id, x] of Object.entries(TOPICS)) {
    expect(x.title && x.short && x.app && x.body.length, id).toBeTruthy()
    expect(LEVELS[x.level], id).toBeTruthy()
    expect(x.refs.length, id).toBeGreaterThan(0)
    for (const r of x.refs) expect(REFS[r], id + ' ' + r).toBeTruthy()
  }
})
it('every source is used, has a kind and a link that can work', () => {
  const used = new Set(Object.values(TOPICS).flatMap(x => x.refs))
  for (const [k, r] of Object.entries(REFS)) {
    expect(used.has(k), k).toBe(true)
    expect(KINDS[r[5]], k).toBeTruthy()
    expect(refUrl(r), k).toMatch(/^https:\/\/(doi\.org\/10\.\d{4,}\/\S+|www\.(who|efsa)\.\S+)$/)
    expect(r[1], k).toBeGreaterThan(1980)
  }
  const links = Object.values(REFS).map(r => r[4])
  expect(new Set(links).size).toBe(links.length)
})
it('the guide has every topic once', () => {
  expect(GUIDE.flatMap(([, ids]) => ids).sort()).toEqual(Object.keys(TOPICS).sort())
})
it('all of it is in Spanish', () => {
  const all = [...Object.values(TOPICS).flatMap(x => [x.title, x.short, x.app, ...x.body]), ...Object.values(LEVELS).flat(),
    ...Object.values(KINDS), ...GUIDE.map(g => g[0])]
  for (const [path, src] of Object.entries(files)) {
    for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) all.push(m[1].replace(/\\u2019/g, '’').replace(/\\'/g, "'"))
    if (/FoodDay/.test(path)) for (const m of src.matchAll(/(?:none|start|half|near|done): '([^']+)'/g)) all.push(m[1])
    if (/Evidence/.test(path)) for (const m of src.matchAll(/QUIET_SAYS = '([^']+)'/g)) all.push(m[1])
    // Names kept in a table and translated where they are shown.
    if (/goals|FoodShelf|views/.test(path)) for (const m of src.matchAll(/[[,:] ?'([A-Z][^'\n]*)'/g)) all.push(m[1])
    if (/sheets/.test(path)) for (const m of src.matchAll(/SIZE_NAME = \{ small: '([\w ]+)', normal: '([\w ]+)', large: '([\w ]+)'/g)) all.push(m[1], m[2], m[3])
    if (/NutritionMetrics/.test(path)) for (const m of src.matchAll(/'([A-Z][^'\n]* [^'\n]*)'/g)) all.push(m[1])
    if (/tips/.test(path)) for (const m of src.matchAll(/lead: '([^']+)'/g)) all.push(m[1])
  }
  expect(all.length).toBeGreaterThan(200)
  expect([...new Set(all)].filter(k => !(k in es))).toEqual([])
})
it('the placeholders survive the translation', () => {
  const holes = s => [...s.matchAll(/\{\d\}/g)].map(m => m[0]).sort().join()
  // a count has a form for one and another for the rest
  const texts = Object.entries(es).flatMap(([k, v]) => (typeof v === 'string' ? [v] : Object.values(v)).map(x => [k, x]))
  for (const [k, v] of texts) if (/\{\d\}/.test(k) && files) expect(holes(v), k).toBe(holes(k))
})
