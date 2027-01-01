// Share one exercise, as lib/plan-share.js does with routines: the exercise itself (whole if the
// user made it, just its id if it is the library's) and, out of a routine, how it is set up there.
// Whoever receives it only ever ADDS it. The rules on what may travel are the plan's own.
import { todayISO } from './format.js'
import { t } from './i18n-core.js'
import { EXIDX } from './exercises.js'
import { buildPlanBundle, mergeCustoms, parsePlan, sameCustom } from './plan-share.js'

export const EX_FMT = 1

/** `entry`: the routine's own entry for it, if that is where it is shared from. */
export function buildExerciseBundle(S, id, entry) {
  const { sg, ...e } = entry || {}   // its superset stays behind
  const p = buildPlanBundle({ routines: [{ id: 'e', ex: [{ ...e, id }] }], customEx: S.customEx })
  return { hipertrofit_ex: EX_FMT, exported: todayISO(), ex: p.routines[0].ex[0], customEx: p.customEx }
}

/** { id, cfg, custom }: `cfg` null when it comes without a set-up, `custom` null when it is the library's. */
export function parseExercise(data) {
  if (!data?.hipertrofit_ex) throw new Error(t('this is not a file with an exercise'))
  const customs = (Array.isArray(data.customEx) ? data.customEx : []).filter(c => c && c.id === data.ex?.id && typeof c.n === 'string' && c.n.trim())
  const entry = parsePlan({ opengym_plan: 1, routines: [{ ex: [data.ex] }], customEx: customs }).routines[0].ex[0]
  if (!entry) throw new Error(t('the exercise is not in this version’s library'))
  const { id, sg, ...cfg } = entry
  const sets = Math.min(50, Math.round(Number(cfg.sets)) || 0)
  return { id, cfg: sets > 0 ? { ...cfg, sets } : null, custom: customs[0] || null }
}

/** The exercise of this bundle that is already here, or null: only one the user has to add gives null. */
export const exerciseHere = (S, b) => b.custom ? (S.customEx || []).find(x => sameCustom(x, b.custom)) || null : EXIDX[b.id]

/** Adds it to a store draft if it is not there yet; returns the id it has here. */
export const mergeExercise = (s, b) => b.custom ? mergeCustoms(s, [b.custom])[b.id] : b.id
