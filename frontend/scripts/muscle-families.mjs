// The movement families that decide an exercise's muscles and pattern from its name (and, where the
// name is ambiguous, its target, equipment or body part). Shared by the two scripts that write
// reviewed muscles: audit-exercise-muscles.mjs (the built-in catalogue; the criteria are explained
// there) and build-movekit.mjs (MoveKit's own exercises).

// lib/muscles.js MUSCLES (not imported: it pulls in the catalogue this script writes).
// exercise-muscles.test.js checks the output against the real list.
export const MUSCLES = [
  'trapezius', 'deltoids', 'chest', 'upper-back', 'serratus', 'biceps', 'triceps', 'forearm',
  'abs', 'obliques', 'lower-back', 'gluteal', 'quadriceps', 'hamstring', 'adductors', 'hip-flexors',
  'calves', 'tibialis',
]

export const VOCABULARY = new Set([...MUSCLES, 'lats', 'rear-delts'])

// Family -> [primaries, secondaries]. Tested in order against the lower-cased name (and, where
// the name is ambiguous, the dataset target `tg`, equipment `eq` or body part `bp`).
const has = (n, re) => re.test(n)

export function family(e) {
  const n = e.n.toLowerCase()
  const tg = e.tg
  const eq = e.eq
  const R = (rule, p, s = []) => ({ rule, p, s })

  if (tg === 'cardiovascular system') return null // cardio logs time; left as the dataset has it

  // ---- stretches & mobility: the stretched muscle, nothing assisting
  if (has(n, /\bstretch|yoga pose|\bpose\b|circles? knee|ankle circles|neck side|rotation of neck|side push neck|chin tuck|wrist circles|finger stretch|piriformis|^(?:hug|kneeling) (?:knees?|hip)/) && !has(n, /band .*stretch.* (?:curl|row|press)/))
    return R('stretch', stretchTarget(e, n))

  // ---- neck
  if (tg === 'levator scapulae' || has(n, /neck (?:flexion|extension|side|rotation)|side push neck|head (?:raise|lift)/)) return R('neck', ['trapezius'])

  // ---- olympic / full-body power
  if (has(n, /thruster|squat (?:to |and )?(?:overhead )?press|wall ball/)) return R('thruster', ['quadriceps', 'gluteal', 'deltoids'], ['triceps', 'trapezius'])
  if (has(n, /snatch/)) return R('snatch', ['gluteal', 'hamstring', 'quadriceps', 'deltoids', 'trapezius'], ['lower-back', 'triceps'])
  if (has(n, /clean and (?:press|jerk)|clean (?:to|&) press|power clean.*press/)) return R('clean & press', ['gluteal', 'hamstring', 'quadriceps', 'deltoids', 'trapezius'], ['triceps', 'lower-back'])
  if (has(n, /\bclean\b|\bhigh pull\b/) && !has(n, /clean[- ]grip/)) return R('clean', ['gluteal', 'hamstring', 'quadriceps', 'trapezius'], ['lower-back', 'deltoids', 'calves'])
  if (has(n, /swing/) && (eq === 'kettlebell' || eq === 'dumbbell')) return R('swing', ['gluteal', 'hamstring'], ['lower-back', 'deltoids'])
  if (has(n, /farmer|suitcase carry|carry\b|walk\b.*(?:dumbbell|kettlebell)/) && !has(n, /lunge/)) return R('carry', ['forearm', 'trapezius'], ['obliques', 'abs'])
  if (has(n, /turkish get.?up/)) return R('get-up', ['deltoids', 'abs', 'obliques'], ['gluteal', 'triceps'])

  // ---- calves & shins
  // The catalogue's "reverse calf raise" and "toe raise" are heel raises by their own steps (up
  // onto the balls of the feet), so they stay calf work; a real tibialis raise names itself.
  if (has(n, /tibialis raise|dorsiflex/)) return R('tibialis raise', ['tibialis'])
  if (tg === 'calves' && has(n, /calf|calves|heel raise|tiptoe|toe press|ankle|jump rope|hop/)) return R('calf raise', ['calves'])

  // ---- forearms / wrists
  if (has(n, /wrist|finger curl|pronation|supination|wrist roller|grip|gripper|hand (?:grip|squeeze)|rotate\b|forearm/) && !has(n, /curl to|press/) && (tg === 'forearms' || has(n, /wrist curl/)))
    return R('wrist', ['forearm'])

  // ---- abs & core
  if (tg === 'abs' || tg === 'spine' && has(n, /crunch|twist/)) return absFamily(n, e)

  // ---- traps
  if (has(n, /shrug/)) return R('shrug', ['trapezius'], ['forearm'])
  if (has(n, /upright row/)) return R('upright row', ['deltoids', 'trapezius'], ['biceps'])

  // ---- rear delts / face pulls / reverse flys
  if (has(n, /face pull/)) return R('face pull', ['rear-delts'], ['trapezius', 'upper-back'])
  if (has(n, /rear delt|rear lateral|reverse fly|revers fly|rear fly|reverse flye|deltoid rear|rear deltoid|t-raise|bent[- ]over lateral|lateral bent-over|bent arm lateral|seated rear|incline rear|y-raise|y raise|prone .*raise/) && !has(n, /leg raise/))
    return has(n, /row/)
      ? R('rear-delt row', ['rear-delts', 'upper-back'], ['trapezius', 'biceps'])
      : R('rear-delt raise', ['rear-delts'], ['trapezius', 'upper-back'])

  // ---- shoulder rotation (rotator cuff, drawn as the deltoids)
  if (has(n, /external rotation|internal rotation|shoulder rotation|cuban/) && !has(n, /\bhip\b/)) return has(n, /cuban/)
    ? R('cuban press', ['deltoids', 'rear-delts'], ['trapezius'])
    : R('rotator cuff', ['deltoids'])

  // ---- lateral / front raises
  if (has(n, /lateral raise|side raise|lateral to front|full can|lateral raise|^.*\braise\b.*lateral|iron cross|scaption|l-raise|w-raise|lu raise/) && tg === 'delts')
    return R('lateral raise', ['deltoids'], ['trapezius'])
  if (has(n, /front raise|forward raise|front shoulder raise|front plate raise|plate front|raise over head|front lateral raise/) && tg === 'delts')
    return R('front raise', ['deltoids'], ['chest'])

  // ---- serratus
  if (tg === 'serratus anterior') return R('serratus', ['serratus'], ['chest', 'deltoids'])

  // ---- triceps
  if (tg === 'triceps') return tricepsFamily(n, e)

  // ---- biceps
  if (tg === 'biceps') return bicepsFamily(n, e)

  // ---- chest
  if (tg === 'pectorals') return chestFamily(n, e)

  // ---- overhead press & other delt work
  if (tg === 'delts') return deltFamily(n, e)

  // ---- back
  if (tg === 'lats' || tg === 'upper back' || tg === 'traps') return backFamily(n, e)
  if (tg === 'spine') return R('back extension', ['lower-back'], ['gluteal', 'hamstring'])

  // ---- lower body
  if (['glutes', 'quads', 'hamstrings', 'adductors', 'abductors'].includes(tg)) return legFamily(n, e)

  return R('target', [tg])
}

function stretchTarget(e, n) {
  const map = {
    pectorals: 'chest', lats: 'lats', 'upper back': 'upper-back', delts: 'deltoids', traps: 'trapezius',
    biceps: 'biceps', triceps: 'triceps', forearms: 'forearm', abs: 'abs', spine: 'lower-back',
    glutes: 'gluteal', quads: 'quadriceps', hamstrings: 'hamstring', adductors: 'adductors',
    abductors: 'gluteal', calves: 'calves', 'levator scapulae': 'trapezius', 'serratus anterior': 'serratus',
  }
  // The dataset files some stretches under a neighbouring target; the name says what stretches.
  if (has(n, /quad|rectus femoris|hip flexor|psoas|lunge stretch/)) return has(n, /hip flexor|psoas|rectus femoris|lunge/) ? ['hip-flexors', 'quadriceps'] : ['quadriceps']
  if (has(n, /hamstring/)) return ['hamstring']
  if (has(n, /calf|calves|achilles|soleus/)) return ['calves']
  if (has(n, /glute|piriformis|figure.?four/)) return ['gluteal']
  if (has(n, /adductor|groin|butterfly|inner thigh|straddle/)) return ['adductors']
  if (has(n, /pec|chest/)) return ['chest']
  if (has(n, /lat\b|lats|latissimus/)) return ['lats']
  if (has(n, /tricep/)) return ['triceps']
  if (has(n, /bicep/)) return ['biceps']
  if (has(n, /shoulder|delt/)) return ['deltoids']
  if (has(n, /neck|trap/)) return ['trapezius']
  if (has(n, /wrist|finger|forearm/)) return ['forearm']
  if (has(n, /lower back|spine|cat|cobra|child/)) return ['lower-back']
  if (has(n, /abdominal|abs\b|side bend|oblique/)) return ['abs']
  return [map[e.tg] || 'abs']
}

function absFamily(n) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (has(n, /side plank|side bridge/)) return R('side plank', ['obliques'], ['abs'])
  if (has(n, /plank|hollow|bird dog|dead bug|stir the pot|body saw|bear crawl hold/)) return R('plank', ['abs'], ['obliques'])
  if (has(n, /roll.?out|rollerout|fallout|wheel|ab roller|walkout|jack.?knife on ball|pike on ball|stability ball pike/)) return R('rollout', ['abs'], ['lats', 'obliques'])
  if (has(n, /pallof|anti.?rotation/)) return R('anti-rotation', ['obliques', 'abs'])
  if (has(n, /twist|russian|side bend|side bent|side crunch|oblique|woodchop|wood chop|chop\b|judo flip|standing lift|windshield|heel touch|bicycle|cross body|crossbody|elbow to knee|elbow-to-knee|alternate.*crunch|twisting|rotation|side jackknife|side-to-side|toe touch.*side|saxon|lateral/))
    return has(n, /bicycle|cross body|crossbody|elbow to knee|elbow-to-knee|twisting crunch|twisting sit|air bike/)
      ? R('twisting crunch', ['abs', 'obliques'], ['hip-flexors'])
      : R('oblique', ['obliques'], ['abs'])
  if (has(n, /air bike/)) return R('twisting crunch', ['abs', 'obliques'], ['hip-flexors'])
  if (has(n, /leg raise|knee raise|knee up|knee tuck|tuck|leg lift|leg pull|v-up|v up|jack ?knife|scissor|flutter|toes to bar|toe to bar|hanging|leg hip raise|hip raise|butt-up|bottoms-up|reverse crunch|mountain climber|lying leg|captains|captain|frog|bridge|gorilla|knee to chest|seated leg|pull-in|wind sprints/))
    return R('leg raise', ['abs', 'hip-flexors'], ['obliques'])
  if (has(n, /sit-up|sit up|situp|janda|cocoons|v-sit|v sit|curl-up(?! crunch)|toe touch|touchers|full sit/)) return R('sit-up', ['abs'], ['hip-flexors', 'obliques'])
  if (has(n, /crunch|curl.?up|ab (?:crunch|curl)|abdominal|press sit/)) return R('crunch', ['abs'], ['obliques'])
  return R('abs', ['abs'], ['obliques'])
}

function tricepsFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (has(n, /handstand/)) return R('handstand push-up', ['deltoids'], ['triceps', 'trapezius'])
  if (has(n, /\bdips?\b|body-up|bench dip|dip on floor/)) return R('triceps dip', ['triceps'], ['chest', 'deltoids'])
  if (has(n, /push.?up|push up|plank to push/)) return R('close push-up', ['triceps'], ['chest', 'deltoids'])
  if (has(n, /bench press|close.?grip press|close grip press|floor press|jm |pin press|board press|press$|hammer press|palms in|neutral grip bench|reverse grip press|elbow press|guillotine|tate press|reverse.*bench/) && !has(n, /extension|skull|french/))
    return has(n, /tate press|elbow press/)
      ? R('triceps extension', ['triceps'])
      : R('close-grip press', ['triceps'], ['chest', 'deltoids'])
  return R('triceps extension', ['triceps'])
}

function bicepsFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (has(n, /pull.?up|chin.?up|muscle.?up/)) return R('chin-up', ['lats', 'biceps'], ['upper-back', 'forearm'])
  if (has(n, /to (?:shoulder |overhead )?press|curl and press|curl to press/)) return R('curl & press', ['biceps', 'deltoids'], ['triceps', 'forearm'])
  if (has(n, /reverse|revers |pronated|zottman/) && !has(n, /reverse lunge/)) return R('reverse curl', ['biceps', 'forearm'])
  if (has(n, /hammer|neutral|rope/)) return R('hammer curl', ['biceps', 'forearm'])
  if (has(n, /lunge|\bsquat\b/) && has(n, /curl/)) return R('curl + legs', ['biceps'], ['quadriceps', 'gluteal'])
  return R('curl', ['biceps'], ['forearm'])
}

function chestFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (has(n, /pullover|pull-over/)) return R('pullover (chest)', ['chest'], ['lats', 'triceps', 'serratus'])
  if (has(n, /\bfly|flye|flyes|crossover|cross-over|cross over|pec deck|butterfly|breeding|iron cross|squeeze|svend|plate press|hug/) && !has(n, /press$|bench press|chest press/))
    return has(n, /svend|plate press|squeeze press/)
      ? R('squeeze press', ['chest'], ['deltoids', 'triceps'])
      : R('fly', ['chest'], ['deltoids'])
  if (has(n, /dip/)) return R('chest dip', ['chest'], ['triceps', 'deltoids'])
  if (has(n, /push.?up|push up|pushup|press.?up/)) return R('push-up', ['chest'], ['triceps', 'deltoids'])
  return R('chest press', ['chest'], ['triceps', 'deltoids'])
}

function deltFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (has(n, /push press|jerk/)) return R('push press', ['deltoids'], ['triceps', 'quadriceps', 'gluteal', 'trapezius'])
  if (has(n, /press|military|arnold|handstand|pike push|bradford|landmine|z press|overhead|scott/)) return R('overhead press', ['deltoids'], ['triceps', 'trapezius'])
  if (has(n, /\braise\b|raises\b/)) return R('lateral raise', ['deltoids'], ['trapezius'])
  if (has(n, /battling rope|battle rope/)) return R('battle ropes', ['deltoids'], ['forearm', 'abs'])
  if (has(n, /row/)) return R('rear-delt row', ['rear-delts', 'upper-back'], ['trapezius', 'biceps'])
  return R('delts', ['deltoids'], ['trapezius'])
}

function backFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  if (e.tg === 'traps') return R('traps', ['trapezius'], ['upper-back'])
  if (has(n, /pullover|pull-over/)) return R('pullover (lats)', ['lats'], ['chest', 'triceps', 'serratus'])
  if (has(n, /straight.?arm|pushdown \(straight|incline pushdown|lying extension pullover|rope pulldown.*straight|pushdown/)) return R('straight-arm pulldown', ['lats'], ['triceps'])
  if (has(n, /muscle.?up/)) return R('muscle-up', ['lats'], ['upper-back', 'biceps', 'triceps', 'chest'])
  if (has(n, /pull.?up|pullup|chin.?up|chinup|\bchin\b|pulldown|pull-down|pull down|lat pull|lateral pulldown|rear pulldown|front lever|back lever|archer pull/)) {
    if (has(n, /front lever|back lever/)) return R('lever', ['lats', 'abs'], ['upper-back', 'biceps'])
    return has(n, /chin|underhand|reverse grip|supinat/)
      ? R('chin-up', ['lats'], ['biceps', 'upper-back', 'forearm'])
      : R('pull-up', ['lats'], ['upper-back', 'biceps', 'forearm'])
  }
  if (has(n, /\brows?\b|pull\b|pulls\b|inverted|bodyweight squatting|kayak|twisting pull/)) return R('row', ['upper-back', 'lats'], ['biceps', 'rear-delts'])
  if (has(n, /deadlift|rack pull/)) return R('deadlift', ['gluteal', 'hamstring', 'lower-back'], ['quadriceps', 'adductors', 'trapezius', 'forearm'])
  if (has(n, /superman|extension|hyperextension|good morning/)) return R('back extension', ['lower-back'], ['gluteal', 'hamstring'])
  return R('back', [e.tg === 'lats' ? 'lats' : 'upper-back'], ['biceps'])
}

function legFamily(n, e) {
  const R = (rule, p, s = []) => ({ rule, p, s })
  const barbell = /barbell|smith|trap bar|olympic|ez/.test(e.eq) || has(n, /barbell|smith/)
  if (e.tg === 'abductors' || has(n, /abduct|clamshell|fire hydrant|side.?lying leg (?:lift|raise)|lateral walk|monster walk|side step|hip lift.*side|lying side leg/)) return R('abduction', ['gluteal'])
  if (e.tg === 'adductors' || has(n, /adduct|copenhagen/)) return R('adduction', ['adductors'])
  if (has(n, /leg extension|knee extension|sissy/)) return has(n, /sissy/) ? R('sissy squat', ['quadriceps']) : R('leg extension', ['quadriceps'])
  if (has(n, /leg curl|hamstring curl|nordic|glute.?ham|inverse leg curl|lying femoral|femoral|prone hamstring|leg curl/)) return R('leg curl', ['hamstring'], ['calves'])
  if (has(n, /romanian|stiff.?leg|straight.?leg deadlift|straight leg dead|good morning|single leg deadlift|one leg deadlift|rdl\b/))
    return R('hip hinge', ['hamstring', 'gluteal'], ['lower-back', 'adductors'])
  if (has(n, /deadlift|rack pull/)) return R('deadlift', ['gluteal', 'hamstring', 'lower-back'], ['quadriceps', 'adductors', 'trapezius', 'forearm'])
  if (has(n, /hip thrust|glute bridge|hip bridge|bridge|hip lift|hip raise|lying lifting|pelvic|pull through|pull-through|kickback|donkey kick|hip extension|glute kick|reverse hyper|frog pump|butt lift/))
    return has(n, /pull through|pull-through|kickback|donkey kick|hip extension|reverse hyper|glute kick/)
      ? R('hip extension', ['gluteal'], ['hamstring'])
      : R('hip thrust', ['gluteal'], ['hamstring'])
  if (has(n, /leg press|hack squat|sled|pendulum|belt squat|v squat|v-squat/) && !has(n, /calf/)) return R('leg press', ['quadriceps', 'gluteal'], ['adductors', 'hamstring'])
  if (has(n, /lunge|split squat|bulgarian|step.?up|step up|curtsey|pistol|single leg squat|one leg squat|skater|walking/))
    return R('lunge', ['quadriceps', 'gluteal'], ['adductors', 'hamstring'])
  if (has(n, /jump|box|hop|bound|plyo/)) return R('jump', ['quadriceps', 'gluteal'], ['hamstring', 'calves'])
  if (has(n, /squat|sit.?to.?stand|wall sit|chair/))
    return barbell
      ? R('squat', ['quadriceps', 'gluteal'], ['adductors', 'hamstring', 'lower-back'])
      : R('squat', ['quadriceps', 'gluteal'], ['adductors', 'hamstring'])
  if (has(n, /toe touch/)) return R('toe touch', ['hamstring'])
  if (has(n, /hip (?:internal|external) rotation|lying twist/)) return R('hip mobility', ['gluteal'])
  const map = { glutes: 'gluteal', quads: 'quadriceps', hamstrings: 'hamstring' }
  return R('leg (target)', [map[e.tg]])
}

// The movement pattern a family trains, for the slots a generated routine is built from
// (lib/movement-patterns.js). Families with no slot of their own — stretches, mobility, jumps,
// carries, olympic lifts, wrists, the fallbacks by target muscle — get none.
const PATTERN_OF_FAMILY = {
  'chest press': 'horizontal_push', 'push-up': 'horizontal_push', 'squeeze press': 'horizontal_push', 'chest dip': 'horizontal_push',
  'overhead press': 'vertical_push', 'push press': 'vertical_push', 'handstand push-up': 'vertical_push',
  'fly': 'chest_fly', 'pullover (chest)': 'chest_fly',
  'lateral raise': 'lateral_raise', 'upright row': 'lateral_raise', 'front raise': 'front_raise',
  'face pull': 'rear_delt', 'rear-delt row': 'rear_delt', 'rear-delt raise': 'rear_delt',
  'triceps extension': 'elbow_extension', 'close-grip press': 'elbow_extension', 'triceps dip': 'elbow_extension', 'close push-up': 'elbow_extension',
  'pull-up': 'vertical_pull', 'chin-up': 'vertical_pull', 'muscle-up': 'vertical_pull',
  'row': 'horizontal_pull', 'pullover (lats)': 'straight_arm_pull', 'straight-arm pulldown': 'straight_arm_pull',
  'curl': 'elbow_flexion', 'hammer curl': 'elbow_flexion', 'reverse curl': 'elbow_flexion', 'shrug': 'shrug',
  'squat': 'squat', 'leg press': 'squat', 'lunge': 'lunge', 'deadlift': 'hinge', 'hip hinge': 'hinge', 'back extension': 'hinge',
  'hip thrust': 'hip_extension', 'hip extension': 'hip_extension', 'leg extension': 'knee_extension', 'sissy squat': 'knee_extension',
  'leg curl': 'knee_flexion', 'calf raise': 'calf_raise', 'abduction': 'hip_abduction', 'adduction': 'hip_adduction',
  'crunch': 'core_flexion', 'sit-up': 'core_flexion', 'leg raise': 'core_flexion', 'abs': 'core_flexion',
  'plank': 'core_anti', 'side plank': 'core_anti', 'rollout': 'core_anti', 'anti-rotation': 'core_anti',
  'twisting crunch': 'core_rotation', 'oblique': 'core_rotation',
}
/** The pattern of a family, reading an incline press as its own slot. */
export function patternOfFamily(rule, name, p = PATTERN_OF_FAMILY[rule]) {
  // An incline press is its own slot; an incline push-up (hands raised) is an easier flat one.
  if (p === 'horizontal_push' && /\bincline\b/i.test(name) && !/push-?up/i.test(name)) return 'incline_push'
  return p || null
}
