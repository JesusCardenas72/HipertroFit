// The running workout, saved apart from everything else.
//
// A set ticked off changes S.active and nothing more, but the saved state is one piece of text with
// the whole history in it: years of training were written again for every tick. So while nothing but
// the workout changes, only a small copy of it is written, beside the whole state saved last, and
// at the same moment the whole state would have been: nothing waits, so nothing more can be lost.
//
//   { base, _ts, active }
//
// base is the `_ts` of the whole state it goes with. That is the rule that keeps it safe: a copy
// whose base is not the state found beside it is left over from before, and is not read. Whatever
// writes the whole state therefore needs no clean-up to be right, whenever it is cut short.
//
// Used for localStorage (store/useStore.js) and for the phone's file (lib/mobile.js). Pure.

const LIVE = new Set(['active', '_ts'])
const stamped = S => typeof S?._ts === 'number'

/** Whether `next` is `prev` with only its running workout changed. By identity: the store keeps the
 *  object of every key that did not change. */
export function onlyLive(prev, next) {
  if (!stamped(prev) || !stamped(next)) return false
  for (const k of Object.keys(next)) if (!LIVE.has(k) && next[k] !== prev[k]) return false
  for (const k of Object.keys(prev)) if (!LIVE.has(k) && !(k in next)) return false
  return true
}

/** The small copy, as text. `base`: the whole state it goes with. */
export const liveText = (S, base) => JSON.stringify({ base: base._ts, _ts: S._ts, active: S.active ?? null })

/** The whole state as it was read, brought up to date by the small copy beside it if it is its own. */
export function withLive(whole, text) {
  if (!text || !stamped(whole)) return whole
  try {
    const l = JSON.parse(text)
    return l && l.base === whole._ts && typeof l._ts === 'number' && 'active' in l
      ? { ...whole, active: l.active, _ts: l._ts } : whole
  } catch { return whole }   // cut short: the whole state stands
}
