import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { t, dateLocale } from '../lib/i18n.js'
import { calc, isSum } from '../lib/calc.js'

const OPS = [['÷', 'Divided by'], ['×', 'Times'], ['+', 'Plus'], ['−', 'Minus'], ['(', 'Open bracket'], [')', 'Close bracket']]
const r2 = x => Math.round(x * 100) / 100
const same = (a, b) => a == null || b == null ? (a ?? null) === (b ?? null) : Math.abs(a - b) < 1e-6

/**
 * A list row with a number that can be written as a sum (lib/calc.js): "250/8". The number keypad
 * of a phone has no signs, so they are offered under the field while it is being typed in, with the
 * result. `onChange` gets the exact result, null while there is none (or it is not above zero).
 */
export default function CalcRow({ label, value, unit, onChange }) {
  const [draft, setDraft] = useState(null)
  const [on, setOn] = useState(false)
  const input = useRef(null)
  const sent = useRef(null)
  // Changed from outside (a photo, the other field of a pair): what was written no longer holds.
  if (draft !== null && !same(sent.current, value)) { setDraft(null); sent.current = null }
  const write = text => {
    const n = calc(text)
    sent.current = n > 0 ? n : null
    setDraft(text)
    onChange(sent.current)
  }
  const sign = c => {
    const el = input.current
    const from = el.selectionStart ?? el.value.length, to = el.selectionEnd ?? from
    // The whole figure is selected on focus; a sign then follows it rather than replacing it.
    const all = from === 0 && to === el.value.length && to > 0 && c !== '('
    const text = all ? el.value + c : el.value.slice(0, from) + c + el.value.slice(to)
    // At once, not on the next frame: a digit typed in between would land before the sign.
    flushSync(() => write(text))
    const at = all ? text.length : from + 1
    el.focus()
    el.setSelectionRange(at, at)
  }
  const bad = !on && draft !== null && draft.trim() !== '' && sent.current === null
  const sum = draft !== null && isSum(draft)
  return <>
    <div className="lrow">
      <span className="lrow-m"><span className="lrow-t">{label}</span></span>
      <input ref={input} type="text" inputMode="decimal" autoComplete="off" className="num timef calc-in" aria-label={label} aria-invalid={bad || undefined}
        value={draft ?? (value == null ? '' : String(r2(value)))} onChange={e => write(e.target.value)}
        onFocus={e => { setOn(true); e.target.select() }}
        onBlur={() => { setOn(false); if (sent.current !== null || !draft?.trim()) { setDraft(null); sent.current = null } }} />
      <span className="dim small calc-u">{unit}</span>
    </div>
    {(on || bad) && <div className="calc">
      {/* mousedown is what takes the focus, and with it the keyboard, away from the field. */}
      {on && <div className="calc-ops" onMouseDown={e => e.preventDefault()}>
        {OPS.map(([c, name]) => <button key={c} type="button" tabIndex={-1} aria-label={t(name)} onClick={() => sign(c)}>{c}</button>)}
      </div>}
      <span className="small" role="status">{bad ? t('This sum cannot be worked out') : sum && sent.current !== null ? `= ${r2(sent.current).toLocaleString(dateLocale())}${unit ? ' ' + unit : ''}` : ''}</span>
    </div>}
  </>
}
