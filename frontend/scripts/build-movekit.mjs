// Builds the primary exercise catalogue from MoveKit's open data and ties it to every other
// database of the app.
//
//   node scripts/build-movekit.mjs <checkout of github.com/movekit-dev/exercise-database>
//   node scripts/build-movekit.mjs <checkout> --report   also print id|name|rule|muscles|pattern
//
// Reads (reviewed by hand, in scripts/movekit/):
//   links.txt          MoveKit slug → ids of the catalogue the app always had
//   source-links.txt   ids of the import sources (RepDB, GymBells, LibreFit, Exercise API) → catalogue
//   names-es.txt       Spanish names MoveKit does not translate
//   pictures.txt       RepDB pictures for MoveKit exercises that have none here
//   muscles.txt        muscles and pattern of the exercises a name rule cannot read
// Writes:
//   src/lib/movekit-data.js              the exercises
//   src/lib/exercise-source-links.js     the ids of the import sources
//   src/exercise-names/movekit/es.js     Spanish names, search words and one-line descriptions
//
// An exercise MoveKit shares with the old catalogue keeps the old id, so whatever was logged with it
// stays its history; only its name changes. One that is new gets 'mk' + MoveKit's own number.
//
// Exercise data by MoveKit (https://movekit.com), licensed under CC BY 4.0. Its pictures and videos
// are not: they may not be shipped, so none is read here (see NOTICE.md).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXDB } from '../src/lib/exercises-data.js'
import { VOCABULARY, family, patternOfFamily } from './muscle-families.mjs'

const from = process.argv[2]
if (!from || from.startsWith('--')) throw new Error('usage: node scripts/build-movekit.mjs <checkout of movekit-dev/exercise-database> [--report]')
const here = path.dirname(fileURLToPath(import.meta.url))
const src = p => path.join(here, '..', 'src', p)
const json = p => JSON.parse(fs.readFileSync(path.join(from, 'data', p), 'utf8'))
// A reviewed table: "a | b | c" per line, '#' comments.
const table = name => fs.readFileSync(path.join(here, 'movekit', name), 'utf8').split(/\r?\n/)
  .filter(l => l.trim() && !l.startsWith('#')).map(l => l.split('|').map(x => x.trim()))

const movekit = json('exercises.json').exercises
const spanish = json('i18n/es.json').exercises
const bySlug = Object.fromEntries(movekit.map(m => [m.slug, m]))
const legacy = Object.fromEntries(EXDB.map(e => [e.id, e]))
const must = (ok, msg) => { if (!ok) throw new Error(msg) }

/* ------------------------------------------------ the same exercise in both catalogues ---- */
const linked = {}   // slug → old ids, the one it keeps first
const repeats = []  // old ids that are one exercise MoveKit does not have
const taken = new Set()
for (const [slug, ids] of table('links.txt')) {
  const list = ids.split(/\s+/)
  must(slug === '=' || bySlug[slug], `links.txt: MoveKit has no ${slug}`)
  for (const id of list) {
    must(legacy[id], `links.txt: no exercise ${id}`)
    must(!taken.has(id), `links.txt: ${id} is linked twice`)
    taken.add(id)
  }
  if (slug === '=') repeats.push(list)
  else linked[slug] = list
}
const idOf = slug => (linked[slug] ? linked[slug][0] : 'mk' + bySlug[slug].id)

/* ------------------------------------------ MoveKit's words in the catalogue's vocabulary ---- */
const TARGET = {
  Quadriceps: 'quads', Glutes: 'glutes', Core: 'abs', Adductors: 'adductors', Hamstrings: 'hamstrings', Biceps: 'biceps',
  Calves: 'calves', Shoulders: 'delts', Back: 'upper back', Chest: 'pectorals', Triceps: 'triceps', 'Lower Back': 'spine',
  Trapezius: 'traps', Forearms: 'forearms', Tibialis: 'calves', Neck: 'levator scapulae',
}
const BODY = {
  quads: 'upper legs', glutes: 'upper legs', hamstrings: 'upper legs', adductors: 'upper legs', abductors: 'upper legs',
  abs: 'waist', biceps: 'upper arms', triceps: 'upper arms', calves: 'lower legs', delts: 'shoulders', lats: 'back',
  'upper back': 'back', spine: 'back', traps: 'back', pectorals: 'chest', forearms: 'lower arms', 'levator scapulae': 'neck',
  'cardiovascular system': 'cardio',
}
const SLUG = {
  Quadriceps: 'quadriceps', Glutes: 'gluteal', Core: 'abs', Adductors: 'adductors', Hamstrings: 'hamstring', Biceps: 'biceps',
  Calves: 'calves', Shoulders: 'deltoids', Back: 'upper-back', Chest: 'chest', Triceps: 'triceps', 'Lower Back': 'lower-back',
  Trapezius: 'trapezius', Forearms: 'forearm', Tibialis: 'tibialis', Neck: 'trapezius',
}
// Cardio logs time and speed. MoveKit also files drills there that are counted in reps.
const CARDIO_IN_REPS = new Set(['box-step-over', 'slider-mountain-climber', 'suspension-burpee', 'three-minute-step-test'])
const isCardio = m => m.movementPattern.includes('Cardio') && !CARDIO_IN_REPS.has(m.slug)

function targetOf(m) {
  if (isCardio(m)) return 'cardiovascular system'
  const n = m.name.toLowerCase()
  if (m.movementPattern.includes('Hip Abduction')) return 'abductors'
  const main = TARGET[m.primaryMuscles[0]]
  if (main === 'upper back' && /pull-?down|pull-?up|chin-?up|pullover|straight-arm|muscle-?up|\blats?\b/.test(n)) return 'lats'
  return main
}

function equipmentOf(m) {
  const s = m.slug, has = x => m.equipment.includes(x)
  if (/smith/.test(s)) return 'smith machine'
  if (/^elliptical/.test(s)) return 'elliptical machine'
  if (/stair-climber/.test(s)) return 'stepmill machine'
  if (/indoor-cycling|assault-bike/.test(s) || has('Bicycle')) return 'stationary bike'
  if (has('Cable Machine')) return 'cable'
  if (/leg-press|hack-squat/.test(s) || has('Sled')) return 'sled machine'
  if (has('Machine')) return 'leverage machine'
  if (/ez-bar/.test(s)) return 'ez barbell'
  if (/trap-bar|hex-bar/.test(s)) return 'trap bar'
  // A bar to hang from or lean on is not a load.
  if (has('Bodyweight') && has('Barbell')) return 'body weight'
  if (has('Barbell') || has('Landmine')) return 'barbell'
  if (has('Kettlebell')) return 'kettlebell'
  if (has('Dumbbell')) return 'dumbbell'
  if (has('Band')) return 'band'
  if (has('Medicine Ball')) return 'medicine ball'
  if (has('Stability Ball')) return 'stability ball'
  if (has('Battle Ropes')) return 'rope'
  if (has('Foam Roller')) return 'roller'
  if (has('Weight Plate') || has('Backpack') || has('Wrist Roller')) return 'weighted'
  return 'body weight'   // bars, boxes, straps, sliders, towels: what you lift is yourself
}

/* ------------------------------------------------------------- muscles and pattern ---- */
const fixed = Object.fromEntries(table('muscles.txt').map(([slug, p, s, pattern]) => {
  must(bySlug[slug] && !linked[slug], `muscles.txt: ${slug} is not one of MoveKit's own`)
  const list = x => (x ? x.split(/[\s,]+/) : [])
  return [slug, { rule: 'by hand', p: list(p), s: list(s), pattern: pattern || null }]
}))
// The rules that only repeat the target: MoveKit's own muscles say more than they do.
const VAGUE = new Set(['target', 'leg (target)', 'back', 'delts', 'abs', 'traps'])
const TEST = /\btest\b|range of motion|rotation range|endurance|smartphone/i
const isStretch = m => m.movementPattern.includes('Stretch') || (m.movementPattern.includes('Mobility') && m.movementPattern.length === 1)

function musclesOf(m, row) {
  if (row.tg === 'cardiovascular system') return null
  if (fixed[m.slug]) return fixed[m.slug]
  const own = list => [...new Set(list.map(x => SLUG[x]))]
  // A stretch or a mobility drill trains nothing beyond what it moves.
  if (isStretch(m)) return { rule: 'mobility', p: own(m.primaryMuscles), s: [], pattern: null }
  if (m.movementPattern.includes('Plyometric')) return { rule: 'plyometric', p: own(m.primaryMuscles), s: own(m.secondaryMuscles).filter(x => x !== 'abs'), pattern: null }
  const f = family({ ...row, n: row.n.replace(/machine/gi, 'lever').replace(/-/g, ' ').replace(/\b(sit|push|pull|chin|step) (up|down)/gi, '$1-$2') })
  // A test or a measurement is not something a routine slot asks for.
  const slot = TEST.test(m.name) ? null : patternOfFamily(f.rule, row.n)
  if (VAGUE.has(f.rule)) return { rule: 'MoveKit', p: own(m.primaryMuscles), s: own(m.secondaryMuscles).filter(x => x !== 'abs'), pattern: slot }
  return { ...f, pattern: slot }
}

/* -------------------------------------------------------------------------- rows ---- */
const pictures = Object.fromEntries(table('pictures.txt'))
const report = []
const own = [], shared = {}
for (const m of movekit) {
  const id = idOf(m.slug)
  const al = [...new Set(m.aliases)].filter(a => a.toLowerCase() !== m.name.toLowerCase())
  if (linked[m.slug]) { shared[id] = { slug: m.slug, n: m.name, al, ids: linked[m.slug] }; continue }
  const tg = targetOf(m)
  const row = { id, slug: m.slug, n: m.name, al, bp: BODY[tg], tg, eq: equipmentOf(m) }
  const f = musclesOf(m, row)
  if (f) {
    const primaries = [...new Set(f.p)], secondaries = [...new Set(f.s)].filter(x => !primaries.includes(x))
    must(primaries.length && [...primaries, ...secondaries].every(x => VOCABULARY.has(x)), `${m.slug}: bad muscles ${primaries}/${secondaries}`)
    Object.assign(row, { primaries, secondaries }, f.pattern ? { pattern: f.pattern } : {})
  }
  if (pictures[m.slug]) row.img = pictures[m.slug]
  own.push(row)
  report.push([id, m.name, row.eq, row.tg, f ? f.rule : 'cardio', (row.primaries || []).join(','), (row.secondaries || []).join(','), row.pattern || '', m.primaryMuscles.join('+') + '/' + m.secondaryMuscles.join('+')].join('|'))
}
for (const slug of Object.keys(pictures)) must(bySlug[slug] && !linked[slug], `pictures.txt: ${slug} is not one of MoveKit's own`)

/* ------------------------------------------------------- the ids of the import sources ---- */
const sources = {}
for (const [key, to] of table('source-links.txt')) {
  must(!sources[key], `source-links.txt: ${key} twice`)
  must(legacy[to] || bySlug[to], `source-links.txt: ${key} points at nothing (${to})`)
  sources[key] = legacy[to] ? to : idOf(to)
}

/* ------------------------------------------------------------------- Spanish names ---- */
const typed = Object.fromEntries(table('names-es.txt'))
const names = {}, missing = []
for (const m of movekit) {
  const es = spanish[m.slug], n = typed[m.slug] || (es && es.name)
  if (!n) { if (!linked[m.slug]) missing.push(`${m.slug} | ${m.name}`); continue }
  const row = { n }
  const al = [...new Set((es && es.aliases) || [])].filter(a => a.toLowerCase() !== n.toLowerCase())
  if (al.length) row.al = al
  if (!linked[m.slug] && es && es.description) row.d = es.description
  names[idOf(m.slug)] = row
}
must(!missing.length, `names-es.txt lacks:\n${missing.join('\n')}`)

const rows = o => JSON.stringify(o).replace(/\},"/g, '},\n"').replace(/\},\{/g, '},\n{')
const CREDIT = '// Exercise data by MoveKit (https://movekit.com), licensed under CC BY 4.0. Changes: muscles, targets\n// and equipment in this app\'s vocabulary, and the ids. No MoveKit picture or video is used.\n'
const HEAD = '// GENERATED by scripts/build-movekit.mjs — do not edit.\n'
fs.writeFileSync(src('lib/movekit-data.js'), HEAD + CREDIT + `
/** MoveKit's exercises that the old catalogue also has, by the id they keep: { slug, n, al, ids }. */
export const MOVEKIT_SHARED = ${rows(shared)}

/** MoveKit's exercises that are new here. */
export const MOVEKIT_NEW = ${rows(own)}

/** Rows of the old catalogue that are one exercise written twice, without a MoveKit one. */
export const REPEATED = ${JSON.stringify(repeats)}
`)
fs.writeFileSync(src('lib/exercise-source-links.js'), HEAD + `
/** The catalogue exercise each imported one is: { '<source>:<id there>': catalogue id }. */
export const SOURCE_LINKS = ${JSON.stringify(sources).replace(/,"/g, ',\n"')}
`)
fs.mkdirSync(src('exercise-names/movekit'), { recursive: true })
fs.writeFileSync(src('exercise-names/movekit/es.js'), HEAD + CREDIT + `
/** Spanish names: { id: { n: name, al: other names, d: description } }. */
export default ${rows(names)}
`)
if (process.argv.includes('--report')) console.log(report.join('\n'))
console.log(`${Object.keys(shared).length} shared + ${own.length} new exercises, ${Object.keys(sources).length} source links, ${Object.keys(names).length} Spanish names`)
