// Feature switches (a reduced port of openGym 1.4.5 lib/modules.js, which the AI Coach reads).
// The app is two main modules, 'training' (Home, Plan, Start, Progress and the exercise library) and
// 'nutrition' (the food diary), shown together or one alone; 'coach' (the AI Coach) is part of
// training. S.modules is { [id]: boolean } and holds only the choices someone made; a missing key
// is on. Hiding a module never deletes what it saved. Pure: no imports.
let unavailable = new Set()

const chosen = (S, id) => !unavailable.has(id) && !(S && S.modules && S.modules[id] === false)

/** Whether module `id` is switched on for this profile (and offered by this build). */
export function isOn(S, id) {
  // One of the two main ones is always there: with both off (two devices that hid one each, a build
  // without nutrition) it is training.
  if (id === 'training') return chosen(S, 'training') || !chosen(S, 'nutrition')
  // The Coach reviews training: without it there is nothing to review.
  return chosen(S, id) && (id !== 'coach' || isOn(S, 'training'))
}

/** What the app shows: 'both', 'training' or 'nutrition'. */
export const shownModules = S => !isOn(S, 'nutrition') ? 'training' : isOn(S, 'training') ? 'both' : 'nutrition'
/** Shows both main modules or only one (on a store draft). */
export function showModules(s, which) {
  s.modules = { ...(s.modules || {}), training: which !== 'nutrition', nutrition: which !== 'training' }
}

/** Modules this build cannot offer at all (build-caps.js). */
export function setUnavailableModules(ids) { unavailable = new Set(ids || []) }
