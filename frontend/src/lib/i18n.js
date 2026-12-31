// Browser-only shell of the i18n module. The runtime-agnostic state and readers live
// in i18n-core.js (plain Node-loadable); this file adds the two pieces that genuinely need
// the browser: `setLang` (which lazy-loads locale packs via import.meta.glob) and the React
// subscription hook `useLang`.

import { useSyncExternalStore } from 'react'
import {
  LANGS, INSTR_LANGS, EXERCISE_NAME_LANGS, DATE_LOCALES,
  getLang, dateLocale, t, tn, instrFor, exerciseNameFor, exerciseNameSearchText,
  exerciseNameOverrideFor, catalogueNameFor, descFor, getVersion, _setLangState, _setExerciseNameOptions
} from './i18n-core.js'

export {
  LANGS, INSTR_LANGS, EXERCISE_NAME_LANGS, DATE_LOCALES,
  getLang, dateLocale, t, tn, instrFor, exerciseNameFor, exerciseNameSearchText, exerciseNameOverrideFor, catalogueNameFor, descFor
}
export { NAME_STYLES, DEFAULT_NAME_STYLE } from './exercise-name.js'

// Vite code-splits locale, instruction and exercise-name packs via import.meta.glob. They are
// lazy, so the production bundle ships English only until another language is selected.
const localePacks = import.meta.glob('../locales/*.js')
const instrPacks = import.meta.glob('../instr/*.js')
const exerciseNamePacks = import.meta.glob('../exercise-names/*.js')
const movekitPacks = import.meta.glob('../exercise-names/movekit/*.js')

// React subscription bookkeeping — kept here, not in core, so core has zero React coupling.
const subs = new Set()
const notify = () => { subs.forEach(f => f()) }

/* The naming preferences are persisted app state, not a lazy-loaded pack, so this needs none of
   setLang's async machinery — but it does need the same `notify`, since every screen that shows
   an exercise name is subscribed through useLang. Called from App.jsx whenever S.exNameStyle or
   S.exNames changes. */
export function setExerciseNameOptions(style, overrides) {
  _setExerciseNameOptions(style, overrides)
  notify()
}

export async function setLang(l) {
  if (!LANGS[l]) l = 'en'
  if (l === getLang() && getVersion() > 0) return
  let dict = {}, instr = null, exerciseNames = null, movekitNames = null
  try { dict = l === 'en' ? {} : (await localePacks['../locales/' + l + '.js']()).default } catch (e) { dict = {} }
  try { instr = l === 'en' || !INSTR_LANGS.includes(l) ? null : (await instrPacks['../instr/' + l + '.js']()).default } catch (e) { instr = null }
  try {
    exerciseNames = l === 'en' || !EXERCISE_NAME_LANGS.includes(l)
      ? null
      : (await exerciseNamePacks['../exercise-names/' + l + '.js']()).default
  } catch (e) { exerciseNames = null }
  try { movekitNames = (await movekitPacks['../exercise-names/movekit/' + l + '.js']?.())?.default || null } catch (e) { movekitNames = null }
  _setLangState(l, dict, instr, exerciseNames, movekitNames)
  notify()
}

// Re-renders the subscribing component (and its children) whenever the language changes.
export function useLang() {
  return useSyncExternalStore(fn => { subs.add(fn); return () => subs.delete(fn) }, getVersion)
}
