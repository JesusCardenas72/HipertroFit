// Household measures: the codes the catalogue uses and the text the app shows for each.
// The text is an English key for t(), so it is translated like any other string.
export const PORTIONS = {
  u: 'unit', us: 'small unit', um: 'medium unit', ul: 'large unit',
  sl: 'slice', cup: 'cup', tbsp: 'tablespoon', tsp: 'teaspoon', scoop: 'scoop',
  handful: 'handful', pot: 'pot', can: 'can', serv: 'serving', oz: 'square'
}

// g is the base unit of every entry; anything else is a measure the food defines.
export function portionLabel(code, t) {
  if (!code || code === 'g') return 'g'
  const k = PORTIONS[code]
  return k ? t(k) : code
}
