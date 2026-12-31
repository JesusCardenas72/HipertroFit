/* One exercise, one history, for the Coach too.
 *
 * The same lift can be logged under several ids: the main catalogue's (MoveKit), the old one's, and
 * those of exercises imported from other databases. The app reads them as one
 * (frontend/src/lib/exercise-links.js, which explains the rules); this is the same rule over the
 * plain state, so the stalls, loads and records the model reads are the exercise's and not half of
 * them. exercise-links-data.js is generated from the frontend's tables; a parity test pins both.
 */
import { CATALOGUE_KEY, SOURCE_LINKS } from './exercise-links-data.js';

const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
const list = x => (Array.isArray(x) ? x : []);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The id → key function of a state: two ids with one key are the same exercise. */
export function keyOf(S) {
  const links = isMap(S?.exLinks) ? S.exLinks : {};
  const src = new Map(list(S?.customEx).filter(c => c && typeof c.id === 'string').map(c => [c.id, typeof c.src === 'string' ? c.src : '']));
  const at = (o, k) => (typeof k === 'string' && own(o, k) && typeof o[k] === 'string' ? o[k] : '');
  const step = id => (own(links, id) ? at(links, id) : at(SOURCE_LINKS, src.get(id)) || at(CATALOGUE_KEY, id));
  const keys = new Map();
  return id => {
    if (typeof id !== 'string') return id;
    if (keys.has(id)) return keys.get(id);
    const seen = new Set([id]);
    let key = id;
    for (let next = step(key); next && !seen.has(next); next = step(key)) { seen.add(next); key = next; }
    const loop = step(key);
    if (loop && loop !== key) {
      const ring = [key];
      for (let next = loop; next && next !== key && ring.length <= seen.size; next = step(next)) ring.push(next);
      key = ring.sort()[0];
    }
    keys.set(id, key);
    return key;
  };
}

/**
 * The state with every logged entry under one id per exercise: the one of `prefer` (the session
 * running now, or the exercise asked about), else the plan's, else the one it was last logged with.
 * The same state when nothing is logged under two ids.
 */
export function oneHistory(S, prefer = []) {
  const key = keyOf(S);
  const name = new Map();
  const take = id => { if (typeof id === 'string' && !name.has(key(id))) name.set(key(id), id); };
  list(prefer).forEach(take);
  const asked = new Set(name.keys());
  const planned = new Set(list(S?.routines).flatMap(r => list(r?.ex).map(e => e?.id)).filter(id => typeof id === 'string'));
  planned.forEach(take);
  const workouts = list(S?.workouts);
  for (let i = workouts.length - 1; i >= 0; i--) list(workouts[i]?.entries).forEach(e => take(e?.id));
  // A plan that holds two of an exercise's ids keeps each one's sessions as they were logged.
  const other = e => typeof e?.id === 'string' && name.get(key(e.id)) !== e.id && (asked.has(key(e.id)) || !planned.has(e.id));
  if (!workouts.some(w => list(w?.entries).some(other))) return S;
  return {
    ...S,
    workouts: workouts.map(w => (list(w?.entries).some(other)
      ? { ...w, entries: w.entries.map(e => (other(e) ? { ...e, id: name.get(key(e.id)) } : e)) }
      : w))
  };
}
