// A file someone sent, whichever way it came in: picked by hand or opened from another app
// (lib/open-file.js). Says what it is and checks it; nothing is saved here.
import { t } from './i18n-core.js'
import { parsePlan } from './plan-share.js'
import { parseFood } from './food-share.js'
import { parseExercise } from './exercise-share.js'

/** { kind: 'plan' | 'food' | 'exercise', bundle }, or throws an Error whose message can be shown. */
export function readShared(raw) {
  let data
  try { data = JSON.parse(String(raw).replace(/^\uFEFF/, '')) } catch { data = null }
  if (data?.opengym_plan) return { kind: 'plan', bundle: parsePlan(data) }
  if (data?.hipertrofit_food) return { kind: 'food', bundle: parseFood(data) }
  if (data?.hipertrofit_ex) return { kind: 'exercise', bundle: parseExercise(data) }
  // A backup replaces everything, so it is never one tap away from a file that was opened.
  if (data?.workouts && data.routines) throw new Error(t('this is a full backup. To restore it, go to Settings → Data and backups'))
  throw new Error(t('this is not a HipertroFit file'))
}
