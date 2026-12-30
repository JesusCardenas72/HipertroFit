// HipertroFit control set.
//
// Every input in the app is built here rather than styled on top of a native
// widget. Native controls are the single loudest "unfinished" tell: a checkbox
// renders blue on iOS and grey on Android, a range slider paints its own white
// track that no theme reaches, and a <select> opens a system list that ignores
// dark mode entirely. Rebuilding them means one visual language and one focus
// treatment across every platform.
//
// Shared rules:
//   · every control is driven by (value, onChange) — no internal source of truth
//   · hit targets are ≥44px even when the painted control is smaller
//   · :active gives a scale/tint response so touch feels acknowledged
//   · focus-visible draws a ring; pointer interaction never does

import { useRef, useState, useEffect, useCallback, forwardRef } from 'react'
import Icon from './Icon.jsx'
import { t, dateLocale } from '../lib/i18n.js'
import { dateOrder, formatDay, parseDay } from '../lib/date-input.js'
import { stepLoad } from '../lib/load-scale.js'
import { fmtNum } from '../lib/format.js'

/* ============================ text ============================ */

// Numeric input accepting "," as decimal separator — iOS decimal keypads in many
// locales only offer a comma, and type="number" reports "" for it (value snaps to
// 0). Keeps a local string draft while focused so partial input like "33," survives.
// `nullable` is for fields where "nothing entered" and 0 mean different things (RIR: a
// logged 0 is a set taken to failure). Those clear back to null instead of snapping to 0.
export function NumberField({ value, onChange, decimal = true, nullable = false, className = '', ...rest }) {
  const [draft, setDraft] = useState(null)
  const committed = useRef(null)
  // null and undefined are the same "empty" here — a nullable field's key is dropped once cleared.
  if (draft !== null && (committed.current ?? null) !== (value ?? null)) { setDraft(null); committed.current = null }
  const commit = raw => {
    let s = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '')
    const i = s.indexOf('.')
    if (i !== -1) s = decimal ? s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '') : s.slice(0, i)
    const n = s === '' || s === '.' ? (nullable ? null : 0) : Math.max(0, parseFloat(s))
    committed.current = n
    setDraft(s)
    onChange(n)
  }
  return (
    <input
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      className={'num ' + className}
      value={draft ?? (value ?? '')}
      onFocus={e => e.target.select()}
      onChange={e => commit(e.target.value)}
      onBlur={() => { setDraft(null); committed.current = null }}
      {...rest}
    />
  )
}

// A day you can type or pick: the text is the date as the language writes it (21/10/2026), read
// back as you go (lib/date-input.js), and the calendar button opens the system's date picker on
// a hidden date input. A native date field alone can't be typed into on Android — tapping it
// only opens the picker — and on desktop it offers no clear way to the calendar. `value` and
// `onChange` are ISO days (YYYY-MM-DD); a half-typed or impossible date is held as a draft until
// it is a real day (an impossible whole one, like 31/02, is marked), and dropped on blur.
export function DateField({ value, onChange, min, max, className = '' }) {
  const fmt = dateOrder(dateLocale())
  const [draft, setDraft] = useState(null)
  const pickRef = useRef(null)
  const parsed = draft == null ? value : parseDay(draft, fmt)
  const out = parsed && ((min && parsed < min) || (max && parsed > max))
  // Red only once it reads as a whole date (three numbers, a year begun) that still isn't one —
  // not while the year is still being typed.
  const whole = draft != null && draft.split(/\D+/).filter(Boolean).length === 3 && draft.replace(/\D/g, '').length >= 6
  const invalid = whole && (!parsed || out)
  const type = text => {
    setDraft(text)
    const iso = parseDay(text, fmt)
    if (iso && !(min && iso < min) && !(max && iso > max) && iso !== value) onChange(iso)
  }
  const openPicker = () => {
    const el = pickRef.current
    if (!el) return
    try { el.showPicker() } catch { el.focus(); el.click() }
  }
  const placeholder = fmt.order.map(k => t(k === 'day' ? 'dd' : k === 'month' ? 'mm' : 'yyyy')).join(fmt.sep)
  return <div className={'datef ' + className}>
    <input type="text" inputMode="numeric" className="field" placeholder={placeholder} autoComplete="off"
      value={draft ?? formatDay(value, fmt)} aria-invalid={invalid ? 'true' : undefined}
      onChange={e => type(e.target.value)} onBlur={() => setDraft(null)}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    <button type="button" className="datef-cal" aria-label={t('Pick on the calendar')} title={t('Pick on the calendar')} onClick={openPicker}>
      <Icon name="calendar" />
    </button>
    <input ref={pickRef} type="date" className="datef-pick" tabIndex={-1} aria-hidden="true" value={value || ''} min={min} max={max}
      onChange={e => { setDraft(null); if (e.target.value) onChange(e.target.value) }} />
  </div>
}

// forwardRef so callers can focus it or read its value imperatively
export const TextField = forwardRef(function TextField({ className = '', ...rest }, ref) {
  return <input ref={ref} className={'field ' + className} {...rest} />
})

export function TextArea({ className = '', ...rest }) {
  return <textarea className={'field area ' + className} {...rest} />
}

export const SearchField = forwardRef(function SearchField({ value, onChange, onClear, ...rest }, ref) {
  return (
    <div className="searchf">
      <Icon name="magnifier" className="lead" />
      <input ref={ref} className="field" value={value} onChange={onChange} {...rest} />
      {!!value && (
        <button className="clear" onClick={onClear} aria-label={t('Clear')}>
          <Icon name="xmark" />
        </button>
      )}
    </div>
  )
})

/* ============================ switch ============================ */

export function Switch({ checked, onChange, disabled, 'aria-label': label }) {
  return (
    <button
      role="switch"
      aria-label={label}
      aria-checked={!!checked}
      disabled={disabled}
      className={'sw' + (checked ? ' on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="knob" />
    </button>
  )
}

/* ============================ segmented ============================ */

// options: [{ value, label, icon? }]  — the selected pill slides between cells.
export function Segmented({ options, value, onChange, className = '' }) {
  const i = Math.max(0, options.findIndex(o => o.value === value))
  return (
    <div className={'seg ' + className} style={{ '--n': options.length, '--i': i }}>
      <span className="seg-sel" aria-hidden="true" />
      {options.map(o => (
        <button
          key={o.value}
          className={o.value === value ? 'on' : ''}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <Icon name={o.icon} />}
          {o.label && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  )
}

/* ============================ stepper ============================ */

// `ladder` ({ from, step }, see lib/load-scale.js) makes the buttons walk its rungs — the
// weights a set of adjustable dumbbells actually has — instead of adding `step`. It can also be a
// function (value, dir) => next value.
export function Stepper({ value, step = 1, ladder = null, onChange, decimal = true, className = '', label, unit, invalid = false }) {
  const set = v => onChange(Math.max(0, Math.round((v || 0) * 100) / 100))
  // Holding a button repeats the step; the latest value/step live in a ref so
  // the interval doesn't keep stepping from the value it was started with.
  const live = useRef({ value, step, ladder, set })
  live.current = { value, step, ladder, set }
  const hold = useRef({ delay: null, tick: null, count: 0, repeated: false })
  const bump = dir => {
    const { value, step, ladder, set } = live.current
    set(typeof ladder === 'function' ? ladder(value, dir) : ladder ? stepLoad(value, dir, ladder) : (+value || 0) + dir * step)
  }
  const stopHold = () => {
    const h = hold.current
    window.clearTimeout(h.delay); window.clearInterval(h.tick)
    h.delay = h.tick = null
  }
  const startHold = dir => {
    stopHold()
    const h = hold.current
    h.repeated = false; h.count = 0
    h.delay = window.setTimeout(() => {
      const run = () => {
        h.repeated = true; h.count++
        bump(dir)
        // modest acceleration after a bit of holding so a long hold covers ground
        if (h.count === 15) { window.clearInterval(h.tick); h.tick = window.setInterval(run, 40) }
      }
      h.tick = window.setInterval(run, 80)
    }, 400)
  }
  // The click that follows pointerup must not add a step once the hold repeated.
  const click = dir => {
    if (hold.current.repeated) { hold.current.repeated = false; return }
    bump(dir)
  }
  useEffect(() => stopHold, [])
  const holdProps = dir => ({
    onPointerDown: e => { if (e.button === 0 || e.button == null) startHold(dir) },
    onPointerUp: stopHold, onPointerCancel: stopHold, onPointerLeave: stopHold, onBlur: stopHold,
    onClick: () => click(dir),
  })
  const inner = (
    <div className={'stp ' + className}>
      <button {...holdProps(-1)} aria-label={t('Decrease')}><Icon name="minus" /></button>
      <span className="val">
        <NumberField value={value} decimal={decimal} onChange={onChange} aria-invalid={invalid ? 'true' : undefined} />
        {unit && <i>{unit}</i>}
      </span>
      <button {...holdProps(1)} aria-label={t('Increase')}><Icon name="plus" /></button>
    </div>
  )
  if (!label) return inner
  return <div className="stp-w"><span className="stp-l">{label}</span>{inner}</div>
}

/* ============================ slider ============================ */

// Pointer-driven so the fill, track and thumb are all ours — no ::-webkit-*
// pseudo-elements, which is the only way the control looks identical on every
// platform and can pick up the accent colour.
export const SLIDER_GRAB_PX = 22
export function Slider({ value, min = 0, max = 100, step = 1, onChange, className = '' }) {
  const ref = useRef(null)
  const [drag, setDrag] = useState(false)
  // Grabbing the knob drags it relative to where the finger landed; a finger
  // is ~22px wide, so a touch that far off still means "the knob", not "jump".
  const offset = useRef(0)
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))

  const posToValue = useCallback(clientX => {
    const el = ref.current
    if (!el) return value
    const r = el.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
    const raw = min + f * (max - min)
    const snapped = Math.round(raw / step) * step
    // step can be fractional (0.1) — round away binary noise
    return Math.min(max, Math.max(min, Math.round(snapped * 1000) / 1000))
  }, [min, max, step, value])

  useEffect(() => {
    if (!drag) return
    const move = e => {
      e.preventDefault()
      onChange(posToValue((e.touches ? e.touches[0].clientX : e.clientX) - offset.current))
    }
    const up = () => setDrag(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [drag, onChange, posToValue])

  const key = e => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0
    if (!d) return
    e.preventDefault()
    onChange(Math.min(max, Math.max(min, Math.round((value + d) * 1000) / 1000)))
  }

  return (
    <div
      ref={ref}
      className={'sld' + (drag ? ' dragging' : '') + ' ' + className}
      role="slider"
      tabIndex={0}
      aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
      data-nodrag                                  /* keeps the sheet from swipe-dismissing */
      onKeyDown={key}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture?.(e.pointerId)
        const r = e.currentTarget.getBoundingClientRect()
        const knobX = r.left + (pct / 100) * r.width
        const d = e.clientX - knobX
        offset.current = Math.abs(d) <= SLIDER_GRAB_PX ? d : 0
        setDrag(true)
        if (!offset.current) onChange(posToValue(e.clientX))
      }}
    >
      <span className="sld-track"><span className="sld-fill" style={{ width: pct + '%' }} /></span>
      <span className="sld-knob" style={{ left: pct + '%' }} />
    </div>
  )
}

/* ============================ star rating ============================ */

// Five stars in half-star steps: `value` is a whole number 1–10 (half-stars, ★ = value / 2), null
// for "not rated". A rating slider in the W3C APG sense — role="slider", arrows move half a star,
// Page Up/Down a whole one, Home/End the ends — so it reads and steers like the Slider above.
//
// Dragging along the stars rates live, and `text` (the caller's word for the value: "Hard") sits
// beside the number while you drag. A finger that lands on the stars and moves sideways rates; one
// that moves up or down is scrolling the sheet (touch-action: pan-y hands it to the browser, which
// cancels the pointer), so a touch only commits once it is clearly horizontal — or on lift, a tap.
// A mouse commits on press, as there is no scroll to tell apart.
export const STAR_MAX = 10
export function StarRating({ value, onChange, text = '', label, className = '' }) {
  const ref = useRef(null)
  const [drag, setDrag] = useState(false)
  // pending: a touch still deciding between rating and scrolling, with where it started;
  // active: a press that is rating as it moves.
  const g = useRef({ pending: false, active: false, x: 0, y: 0 })
  const live = useRef({ value, onChange })
  live.current = { value, onChange }
  const v = value >= 1 && value <= STAR_MAX ? Math.round(value) : null

  const at = clientX => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !r.width) return live.current.value
    return Math.min(STAR_MAX, Math.max(1, Math.ceil(((clientX - r.left) / r.width) * STAR_MAX)))
  }
  const pick = n => {
    if (n == null || n === live.current.value) return
    live.current.onChange(n)
    // A tick per half-star where the device can (Android); nothing elsewhere.
    try { navigator.vibrate?.(5) } catch { /* not allowed here */ }
  }
  const end = () => { g.current.pending = false; g.current.active = false; setDrag(false) }

  const key = e => {
    const cur = v ?? 0
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? cur + 1
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? cur - 1
        : e.key === 'PageUp' ? cur + 2
          : e.key === 'PageDown' ? cur - 2
            : e.key === 'Home' ? 1
              : e.key === 'End' ? STAR_MAX : null
    if (to == null) return
    e.preventDefault()
    pick(Math.min(STAR_MAX, Math.max(1, to)))
  }

  const pct = v ? (v / STAR_MAX) * 100 : 0
  const stars = icon => Array.from({ length: 5 }, (_, i) => <span key={i} className="star-c"><Icon name={icon} /></span>)
  const shown = v ? fmtNum(v / 2) : '–'
  return (
    <div className={'stars-w ' + className}>
      <div
        ref={ref}
        className={'stars' + (drag ? ' dragging' : '')}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1} aria-valuemax={STAR_MAX} aria-valuenow={v ?? undefined}
        aria-valuetext={v ? t('{0} of 5 stars', shown) + (text ? ', ' + text : '') : t('Not rated')}
        data-nodrag                                  /* keeps the sheet from swipe-dismissing */
        onKeyDown={key}
        onPointerDown={e => {
          if (e.button != null && e.button > 0) return
          // Capture can be refused (a pointer that is already gone): the rating still works on it.
          try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* no capture */ }
          if (e.pointerType === 'mouse') {
            g.current = { pending: false, active: true, x: e.clientX, y: e.clientY }
            setDrag(true)
            pick(at(e.clientX))
            return
          }
          g.current = { pending: true, active: false, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={e => {
          const s = g.current
          if (s.pending) {
            const dx = Math.abs(e.clientX - s.x), dy = Math.abs(e.clientY - s.y)
            if (dx < 4 || dx <= dy) return
            s.pending = false
            s.active = true
            setDrag(true)
          }
          if (s.active) pick(at(e.clientX))
        }}
        onPointerUp={e => { if (g.current.pending) pick(at(e.clientX)); end() }}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <span className="stars-row stars-base" aria-hidden="true">{stars('star')}</span>
        <span className="stars-fill" aria-hidden="true" style={{ width: pct + '%' }}>
          <span className="stars-row">{stars('starFill')}</span>
        </span>
      </div>
      <span className="stars-v" aria-hidden="true"><b>{shown}</b>{text && <span className="stars-t">{text}</span>}</span>
    </div>
  )
}

/* ============================ checkbox ============================ */

export function Check({ checked, onChange, className = '', size }) {
  return (
    <button
      role="checkbox"
      aria-checked={!!checked}
      className={'chk' + (checked ? ' on' : '') + ' ' + className}
      style={size ? { width: size, height: size } : null}
      onClick={() => onChange(!checked)}
    >
      <Icon name="check" />
    </button>
  )
}

/* ============================ grouped list ============================ */

// The inset-grouped list is the app's main structural primitive: a titled
// section holding rows separated by hairlines that stop short of the leading
// edge, so the icon column reads as a continuous rail.
export function Section({ title, footer, children, className = '' }) {
  return (
    <section className={'sect ' + className}>
      {title && <h2 className="sect-t">{title}</h2>}
      <div className="sect-b">{children}</div>
      {footer && <p className="sect-f">{footer}</p>}
    </section>
  )
}

export function Row({ icon, iconTint, title, subtitle, value, accessory = 'none', onClick, danger, children, className = '' }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={'lrow' + (onClick ? ' tap' : '') + (danger ? ' danger' : '') + ' ' + className} onClick={onClick}>
      {icon && <span className="lrow-i" style={iconTint ? { '--tint': iconTint } : null}><Icon name={icon} /></span>}
      <span className="lrow-m">
        <span className="lrow-t">{title}</span>
        {subtitle && <span className="lrow-s">{subtitle}</span>}
      </span>
      {/* Controls go in their own box rather than loose in the row, so the stylesheet has one
          thing to reason about however many a row is given, and a row added later adapts
          without needing a rule of its own. See .lrow-ctl. */}
      {children && <span className="lrow-ctl">{children}</span>}
      {value != null && <span className="lrow-v">{value}</span>}
      {accessory === 'chevron' && <Icon name="chevronRight" className="lrow-c" />}
      {accessory === 'check' && <Icon name="check" className="lrow-k" />}
    </Tag>
  )
}

/* ============================ picker ============================ */

// Replaces <select>. A native select opens a system list that ignores the app's
// theme entirely — on dark mode it flashes a white sheet — and can't show more
// than a bare label per option. This opens our own sheet with a checkmark on the
// current value, which is also how iOS itself handles a long option list.
export function SelectRow({ icon, iconTint, title, value, options, onChange, sheetTitle, stackedValue = false, search, className = '' }) {
  const cur = options.find(o => o.value === value)
  const open = () => {
    const { openSheet } = require_ui()
    const h = openSheet(close => <SelectSheet title={sheetTitle || title} value={value} options={options}
      onChange={onChange} search={search} close={close} />)
    return h
  }
  return (
    <Row icon={icon} iconTint={iconTint} title={title} value={cur ? cur.label : value} accessory="chevron" onClick={open}
      className={(stackedValue ? 'lrow-stack-value' : '') + ' ' + className} />
  )
}

// Exported for pickers opened from something other than a settings row (a chip in a workout).
export function SelectSheet({ title, value, options, onChange, search, close }) {
  const [query, setQuery] = useState('')
  const inputRef = useRef(null)
  const firstVisibleRef = useRef(null)
  const syncPickerViewport = useCallback(() => {
    const input = inputRef.current
    const sheet = input?.closest('.sheet')
    const viewport = window.visualViewport
    if (!sheet || !viewport) return
    const visualHeight = Math.max(0, viewport.height || window.innerHeight)
    const visualBottom = (viewport.offsetTop || 0) + visualHeight
    const bottomInset = Math.max(0, window.innerHeight - visualBottom)
    sheet.style.setProperty('--picker-keyboard-bottom', `${bottomInset}px`)
    sheet.style.setProperty('--picker-visual-height', `${visualHeight}px`)
  }, [])
  const matcher = typeof search === 'function' ? search : search?.match
  const visible = matcher ? options.filter(o => matcher(o, query)) : options

  useEffect(() => {
    if (!search) return
    const viewport = window.visualViewport
    if (!viewport) return
    const sync = () => syncPickerViewport()
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      const sheet = inputRef.current?.closest('.sheet')
      sheet?.style.removeProperty('--picker-keyboard-bottom')
      sheet?.style.removeProperty('--picker-visual-height')
    }
  }, [search, syncPickerViewport])

  // Filtering can leave the first result underneath the mobile keyboard. Keep the
  // correction local to the sheet instead of letting focus/scrollIntoView move the page.
  useEffect(() => {
    if (!query.trim() || !visible.length) return
    const input = inputRef.current
    if (!input || document.activeElement !== input) return
    const schedule = callback => window.requestAnimationFrame
      ? window.requestAnimationFrame(callback)
      : window.setTimeout(callback, 0)
    const cancel = frame => window.cancelAnimationFrame
      ? window.cancelAnimationFrame(frame)
      : window.clearTimeout(frame)
    const frame = schedule(() => {
      if (document.activeElement !== input) return
      const option = firstVisibleRef.current
      const sheet = option?.closest('.sheet')
      if (!option || !sheet) return
      const viewport = window.visualViewport
      const visualBottom = viewport ? (viewport.offsetTop || 0) + viewport.height : window.innerHeight
      const sheetBottom = sheet.getBoundingClientRect().bottom || visualBottom
      const hiddenBy = option.getBoundingClientRect().bottom - Math.min(visualBottom, sheetBottom) + 8
      if (hiddenBy <= 0) return
      const maxScroll = Math.max(0, sheet.scrollHeight - sheet.clientHeight)
      const nextScroll = Math.min(maxScroll, Math.max(0, sheet.scrollTop + hiddenBy))
      if (nextScroll !== sheet.scrollTop) sheet.scrollTop = nextScroll
    })
    return () => cancel(frame)
  }, [query, visible.length])

  return (
    <>
      <h3>{title}</h3>
      {search && <div className="picker-search">
        <SearchField value={query} onChange={e => setQuery(e.target.value)} onInput={e => setQuery(e.target.value)}
          onClear={() => setQuery('')} onFocus={syncPickerViewport} ref={inputRef} placeholder={search.placeholder} aria-label={search.label || search.placeholder} />
      </div>}
      <div className="sect-b">
        {visible.map((o, index) => (
          <button key={o.value} ref={index === 0 ? firstVisibleRef : undefined} className="lrow tap" onClick={() => { close(); onChange(o.value) }}>
            <span className="lrow-m"><span className="lrow-t">{o.label}</span>
              {o.subtitle && <span className="lrow-s">{o.subtitle}</span>}</span>
            {o.value === value && <Icon name="check" className="lrow-k" />}
          </button>
        ))}
        {!visible.length && search && <div className="empty">
          <div className="ico"><Icon name="magnifier" /></div>{search.emptyLabel}
        </div>}
      </div>
      <div style={{ height: 8 }} />
    </>
  )
}

/** Multi-select row for additive exercise metadata. The sheet mirrors selection locally so
 * each tap updates its checkmark immediately while the caller persists the value. */
export function MultiSelectRow({ icon, iconTint, title, values, options, onToggle, sheetTitle, noneLabel, doneLabel }) {
  const selected = options.filter(o => values.includes(o.value))
  const summary = selected.length ? selected.map(o => o.label).join(', ') : (noneLabel || '')
  const open = () => {
    const { openSheet } = require_ui()
    openSheet(close => <MultiSelectSheet values={values} options={options} onToggle={onToggle}
      title={sheetTitle || title} doneLabel={doneLabel} close={close} />)
  }
  return (
    <Row icon={icon} iconTint={iconTint} title={title} value={summary} accessory="chevron" onClick={open} />
  )
}

function MultiSelectSheet({ values, options, onToggle, title, doneLabel, close }) {
  const [sel, setSel] = useState(values)
  const toggle = value => {
    setSel(current => current.includes(value) ? current.filter(x => x !== value) : [...current, value])
    onToggle(value)
  }
  return (
    <>
      <h3>{title}</h3>
      <div className="sect-b">
        {options.map(o => {
          const on = sel.includes(o.value)
          return (
            <button key={o.value} className={'lrow tap' + (on ? ' on' : '')} onClick={() => toggle(o.value)}>
              <span className="lrow-m"><span className="lrow-t">{o.label}</span>
                {o.subtitle && <span className="lrow-s">{o.subtitle}</span>}</span>
              {on && <Icon name="check" className="lrow-k" />}
            </button>
          )
        })}
      </div>
      <div style={{ height: 8 }} />
      <Button variant="primary" onClick={close}>{doneLabel || 'Done'}</Button>
    </>
  )
}

// Late import keeps this module free of a cycle at load time (useUI pulls in the
// store, which pulls in helpers that import controls).
let _ui = null
export function bindUI(store) { _ui = store }
function require_ui() {
  if (!_ui) throw new Error('ui store not bound — call bindUI(useUI) once at boot')
  return _ui.getState()
}

/* ============================ buttons ============================ */

export function Button({ variant = 'plain', size, icon, trailingIcon, children, className = '', ...rest }) {
  return (
    <button className={`btn ${variant}${size ? ' ' + size : ''} ${className}`} {...rest}>
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
      {trailingIcon && <Icon name={trailingIcon} />}
    </button>
  )
}
