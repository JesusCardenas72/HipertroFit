// Regenerates src/lib/exercise-muscles.json — the reviewed primary/secondary muscles of every
// built-in exercise.
//
//   node scripts/audit-exercise-muscles.mjs           write the JSON
//   node scripts/audit-exercise-muscles.mjs --report  also print id|name|rule|primaries|secondaries|pattern
//
// The upstream dataset names a target muscle and a free-text secondary list that is often
// wrong for the movement (calf raises "working" the hamstrings, wrist curls the biceps,
// triceps extensions the shoulders, bench presses the biceps). Every exercise is matched to a
// movement family (muscle-families.mjs), most specific first; the family decides its muscles. IDS fixes the
// exercises a name pattern cannot read correctly.
//
// What counts as a secondary: a synergist that does real, trainable work through the range
// (the triceps in a bench press, the biceps in a row). Stabilisers that only hold position —
// the abs in a push-up, the calves in a squat, the forearms in a pushdown — are left out:
// every secondary adds fractional volume (lib/volume.js), so a stabiliser listed everywhere
// inflates its group with sets that never trained it.
//
// Vocabulary: the canonical slugs of lib/muscles.js MUSCLES, plus 'lats' and 'rear-delts',
// which the muscle map folds into upper-back / deltoids and the volume split keeps apart.

import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { EXDB } from '../src/lib/exercises-data.js'
import { VOCABULARY, family, patternOfFamily } from './muscle-families.mjs'

const OUT = fileURLToPath(new URL('../src/lib/exercise-muscles.json', import.meta.url))

// Exercises a name pattern cannot place, or places wrongly: [primaries, secondaries].
const IDS = {
  '0012': [['abs', 'obliques'], ['hip-flexors']],                          // leg raise with lateral throw down
  '0020': [['quadriceps'], ['calves']],                                    // balance board
  '0040': [['chest', 'deltoids'], ['lats', 'triceps']],                    // barbell front raise and pullover
  '0100': [['deltoids'], ['trapezius']],                                   // barbell skier
  '0232': [['lats'], ['triceps']],                                         // cable standing pulldown: straight-arm, per its steps
  '0445': [['deltoids', 'trapezius'], ['triceps', 'upper-back']],          // ez anti gravity press: prone incline press
  '0459': [['abs', 'hip-flexors'], []],                                    // flutter kicks (supine)
  '0466': [['lats'], ['biceps', 'upper-back']],                            // gironda sternum chin
  '0467': [['lats', 'abs'], ['biceps', 'upper-back', 'hip-flexors']],      // gorilla chin: chin-up + knee raise
  '0517': [['obliques'], ['deltoids', 'gluteal', 'hamstring']],            // kettlebell advanced windmill
  '0524': [['deltoids', 'obliques'], ['triceps']],                         // kettlebell bent press
  '0530': [['obliques'], ['deltoids', 'gluteal', 'hamstring']],            // kettlebell double windmill
  '0532': [['obliques', 'abs'], ['gluteal', 'hamstring']],                 // kettlebell figure 8
  '0548': [['trapezius', 'deltoids'], ['gluteal', 'quadriceps', 'hamstring', 'adductors']], // kettlebell sumo high pull
  '0554': [['obliques'], ['deltoids', 'gluteal', 'hamstring']],            // kettlebell windmill
  '0555': [['quadriceps', 'hip-flexors'], ['abs']],                        // kick out sit: seated leg kicks
  '0562': [['obliques', 'abs'], ['deltoids']],                             // landmine 180
  '0609': [['upper-back', 'lats'], ['biceps', 'rear-delts']],              // london bridge: a rope row, per its steps
  '0624': [['quadriceps'], ['gluteal', 'hip-flexors']],                    // march sit (wall)
  '0640': [['lats', 'abs'], ['deltoids', 'triceps']],                      // one arm slam
  '0641': [['abs'], ['hip-flexors', 'deltoids']],                          // otis up
  '0642': [['chest'], ['triceps', 'deltoids', 'obliques']],                // outside leg kick push-up
  '0661': [['chest'], ['triceps', 'deltoids', 'obliques']],                // push-up inside leg kick
  '0664': [['chest', 'obliques'], ['triceps', 'deltoids', 'abs']],         // push-up to side plank
  '0680': [['lats', 'biceps'], ['upper-back', 'forearm']],                 // rope climb
  '0709': [['obliques'], ['abs']],                                         // side hip (on parallel bars)
  '0730': [['hamstring'], ['gluteal']],                                    // single leg platform slide
  '0756': [['gluteal'], ['hamstring']],                                    // smith hip raise: a hip thrust, per its steps
  '0776': [['gluteal', 'hamstring', 'quadriceps', 'trapezius'], ['lower-back']], // snatch pull
  '0777': [['obliques', 'abs'], ['deltoids']],                             // spell caster
  '0778': [['chest'], ['triceps', 'deltoids', 'obliques', 'hip-flexors']], // spider crawl push up
  '0786': [['quadriceps', 'gluteal', 'deltoids'], ['triceps', 'trapezius']], // squat jerk
  '0844': [['rear-delts'], ['trapezius', 'upper-back']],                   // weighted round arm: bent-over raise
  '0858': [['abs', 'hip-flexors'], []],                                    // wind sprints (lying)
  '1003': [['quadriceps', 'gluteal', 'upper-back'], ['lats', 'biceps', 'hamstring']], // band squat row
  '1010': [['hamstring', 'gluteal'], ['lower-back', 'adductors']],         // band straight leg deadlift
  '1294': [['chest', 'gluteal'], ['lats', 'triceps', 'hamstring']],        // pullover hip extension on ball
  '1297': [['chest'], []],                                                 // isometric chest squeeze
  '1332': [['upper-back', 'trapezius'], ['rear-delts', 'lower-back']],     // ball alternating arm ups (prone)
  '1338': [['lower-back'], []],                                            // exercise ball hug (stretch)
  '1343': [['gluteal'], ['hamstring', 'lower-back']],                      // exercise ball prone leg raise
  '1353': [['lats', 'abs'], ['deltoids', 'triceps']],                      // medicine ball catch and overhead throw
  '1354': [['lats', 'abs'], ['deltoids', 'triceps']],                      // medicine ball overhead slam
  '1355': [['lats'], []],                                                  // one arm against wall (lat stretch)
  '1362': [['lower-back'], []],                                            // sphinx (stretch)
  '1364': [['lower-back'], ['abs']],                                       // standing pelvic tilt
  '1366': [['abs', 'lower-back'], []],                                     // upward facing dog (stretch)
  '1374': [['quadriceps', 'calves'], ['gluteal']],                         // box jump down with one leg stabilisation
  '1416': [['gluteal'], ['lower-back', 'obliques']],                       // ball one leg prone lower body rotation
  '1496': [['obliques', 'abs'], ['deltoids', 'lats']],                     // sledge hammer
  '3546': [['deltoids'], ['triceps', 'trapezius']],                        // dumbbell seated alternate shoulder (press)
  '3662': [['chest', 'deltoids'], ['triceps', 'lower-back']],              // pike-to-cobra push-up
  '1418': [['lower-back', 'gluteal'], []],                                 // hug knees to chest (stretch)
  '1421': [['triceps', 'abs'], ['chest', 'deltoids']],                     // modified push up to lower arms
  '1471': [['abs'], ['deltoids', 'hamstring']],                            // inchworm
  '1687': [['quadriceps', 'gluteal'], ['abs']],                            // posterior step to overhead reach
  '1688': [['quadriceps', 'gluteal'], ['obliques', 'adductors', 'hamstring']], // lunge with twist
  '1689': [['chest', 'upper-back'], ['triceps', 'biceps']],                // push and pull bodyweight
  '1750': [['chest', 'triceps'], ['deltoids']],                            // medicine ball supine chest throw
  '1772': [['upper-back', 'rear-delts'], ['trapezius']],                   // elbow lift - reverse push-up
  '1774': [['gluteal'], ['obliques']],                                     // side bridge hip abduction
  '1775': [['adductors'], ['obliques']],                                   // side plank hip adduction
  '2139': [['deltoids'], ['chest', 'triceps', 'upper-back']],              // hands bike (arm ergometer)
  '2142': [['lats', 'triceps'], ['abs']],                                  // ski ergometer
  '2203': [['chest'], []],                                                 // roller shoulder flexor mobility
  '2209': [['chest'], []],                                                 // roller single leg shoulder flexor mobility
  '2271': [['deltoids', 'obliques'], ['chest']],                           // left hook (boxing)
  '2459': [['gluteal', 'quadriceps', 'hamstring'], ['lower-back', 'trapezius', 'triceps']], // tire flip
  '3119': [['quadriceps', 'gluteal'], ['adductors', 'hamstring']],         // potty squat
  '3145': [['chest', 'serratus'], ['triceps', 'deltoids']],                // push-up plus
  '3212': [['hamstring'], []],                                             // basic toe touch
  '3214': [['hamstring'], []],                                             // arms apart circular toe touch
  '3215': [['hamstring'], []],                                             // hands reversed clasped circular toe touch
  '3218': [['hamstring'], []],                                             // hands clasped circular toe touch
  '3231': [['hamstring'], []],                                             // two toe touch
  '3291': [['deltoids', 'abs'], ['triceps', 'hip-flexors']],               // stalder press (press to handstand)
  '3292': [['lower-back'], ['hamstring', 'gluteal']],                      // elevator: bodyweight good morning
  '3296': [['lats', 'abs'], ['upper-back', 'biceps']],                     // front lever (hold)
  '3298': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // straddle planche
  '3299': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // full planche
  '3300': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // lean planche
  '3301': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // frog planche
  '3302': [['deltoids'], ['triceps', 'trapezius']],                        // handstand (hold)
  '3303': [['obliques', 'lats'], ['deltoids', 'abs']],                     // human flag
  '3304': [['lats', 'abs'], ['biceps', 'deltoids']],                       // skin the cat
  '3314': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // straddle maltese
  '3315': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // full maltese
  '3327': [['deltoids', 'chest'], ['triceps', 'abs', 'serratus']],         // full planche push-up
  '3418': [['lats', 'abs'], ['biceps', 'upper-back', 'hip-flexors']],      // l-pull-up
  '3419': [['abs', 'hip-flexors'], ['triceps', 'quadriceps']],             // l-sit on floor
  '3433': [['lower-back', 'gluteal'], ['hamstring']],                      // swimmer kicks (prone)
  '3533': [['quadriceps', 'gluteal'], ['adductors', 'hamstring']],         // "quads": a bodyweight squat, per its steps
  '3552': [['calves', 'quadriceps'], []],                                  // quick feet
  '3641': [['deltoids'], ['chest']],                                       // weighted kneeling step with swing: front raise
  '3642': [['quadriceps', 'gluteal'], ['adductors', 'hamstring']],         // weighted stretch lunge
  '3645': [['gluteal'], ['hamstring']],                                    // single leg bridge with outstretched leg
  '3664': [['rear-delts', 'obliques'], ['trapezius', 'upper-back', 'abs']], // side plank with rear fly
  '3669': [['obliques'], ['upper-back']],                                  // standing archer: torso rotation, per its steps
  '3698': [['abs'], ['deltoids', 'hamstring']],                            // inchworm v. 2
}

// The IDS exercises lose their family; these are the ones that still belong to a slot.
const PATTERN_IDS = {
  '1010': 'hinge', '0232': 'straight_arm_pull', '0466': 'vertical_pull', '0467': 'vertical_pull', '3418': 'vertical_pull',
  '0756': 'hip_extension', '3645': 'hip_extension', '1688': 'lunge', '3642': 'lunge', '3145': 'horizontal_push',
  '1774': 'hip_abduction', '1775': 'hip_adduction',
}
const patternOf = (e, rule) => patternOfFamily(rule, e.n, rule === 'by id' ? PATTERN_IDS[e.id] : undefined)

for (const id of Object.keys(IDS)) if (!EXDB.some(e => e.id === id)) throw new Error(`IDS: no exercise ${id}`)
for (const id of Object.keys(PATTERN_IDS)) if (!IDS[id]) throw new Error(`PATTERN_IDS: ${id} is not in IDS`)

const out = {}
const report = []
for (const e of EXDB) {
  const f = IDS[e.id] ? { rule: 'by id', p: IDS[e.id][0], s: IDS[e.id][1] } : family(e)
  if (!f) { report.push(`${e.id}|${e.n}|cardio (dataset)|${e.tg}|${(e.sm || []).join(',')}`); continue }
  const primaries = [...new Set(f.p)]
  const secondaries = [...new Set(f.s)].filter(m => !primaries.includes(m))
  const unknown = [...primaries, ...secondaries].find(m => !VOCABULARY.has(m))
  if (unknown || !primaries.length) throw new Error(`${e.id} ${e.n}: ${unknown ? 'unknown muscle ' + unknown : 'no primary'}`)
  const pattern = patternOf(e, f.rule)
  out[e.id] = { primaries, secondaries, ...(pattern ? { pattern } : {}) }
  report.push(`${e.id}|${e.n}|${f.rule}|${primaries.join(',')}|${secondaries.join(',')}|${pattern || ''}`)
}

fs.writeFileSync(OUT, JSON.stringify(out, null, 0).replace(/\},"/g, '},\n"').replace(/^\{/, '{\n').replace(/\}$/, '\n}') + '\n')
if (process.argv.includes('--report')) console.log(report.join('\n'))
else console.log(`${Object.keys(out).length} exercises written to ${OUT}`)
