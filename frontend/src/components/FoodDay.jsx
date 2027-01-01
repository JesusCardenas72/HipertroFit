import { useMemo, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import NumField from './NumField.jsx'
import { Button, Row } from './ui.jsx'
import { BreakHint, useBreakHint } from './DietBreak.jsx'
import { Why, openEvidence } from './Evidence.jsx'
import { foodRow } from './FoodDrag.jsx'
import { DishRow, GroupRow } from './FoodParts.jsx'
import { wordsOf } from './NutritionMetrics.jsx'
import { PhoneStepsLine, syncPhoneSteps } from './PhoneSteps.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, dateLocale } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { setSteps, stepsOf, tracked, usualSteps } from '../lib/activity.js'
import { TOPICS } from '../lib/evidence.js'
import { declineProposal, proposal } from '../lib/expenditure.js'
import { addWater, energyParts, spent, waterGoal, waterOf } from '../lib/food-day.js'
import { copyDay, lastDayWith, mealName, mealNow, partial, shareOfDay, shiftDay, totals } from '../lib/food-log.js'
import { mealRows } from '../lib/food-parts.js'
import { mealHasProtein, proteinState, quiet } from '../lib/food-quiet.js'
import { acceptExpenditure } from '../lib/nutrition-goals.js'
import { metricsOf } from '../lib/nutrition-metrics.js'
import { closeTip, tipOf } from '../lib/nutrition-tips.js'
import { hold } from '../lib/use-hold.js'
import { mealBundle } from '../lib/food-share.js'
import { shareFoodBundle } from '../sheets-share.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { ActionBtn, EXTRA_NAME, openCopy, openFoodPicker, openSaveMeal, openScanner } from '../sheets-food.jsx'
import { PasteHere } from '../sheets-food-move.jsx'
import { noteText, openGoalPart, openGoals } from '../sheets-goals.jsx'

// The pieces of one day of the diary. views/Nutrition.jsx puts them together in its three views.

/* ============================ which day ============================ */
const inWords = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', ...o })
const longDate = d => { const s = inWords(d, { weekday: 'long' }); return s[0].toUpperCase() + s.slice(1) }

/** The date in words; a tap opens the calendar. */
function DayPick({ d, setD, children }) {
  const pick = useRef(null)
  const show = () => { const el = pick.current; try { el.showPicker() } catch { el.focus(); el.click() } }
  return <span className="food-pickday">
    <button type="button" onClick={show} aria-label={t('Pick on the calendar')}><span>{children}</span><Icon name="calendar" /></button>
    <input ref={pick} type="date" className="datef-pick" tabIndex={-1} aria-hidden="true" value={d} onChange={e => e.target.value && setD(e.target.value)} />
  </span>
}
const Prev = ({ d, setD }) => <button className="iconbtn" aria-label={t('Previous day')} onClick={() => setD(shiftDay(d, -1))}><Icon name="chevronLeft" /></button>
const Next = ({ d, setD }) => <button className="iconbtn" aria-label={t('Next day')} onClick={() => setD(shiftDay(d, 1))}><Icon name="chevronRight" /></button>

/** Which day it is, under the title: the same row in the three views. */
export function DayRow({ d, setD }) {
  const today = todayISO(), near = d === today ? 'Today' : d === shiftDay(today, -1) && 'Yesterday'
  return <div className="food-day" data-owns-swipe>
    <Prev d={d} setD={setD} />
    <DayPick d={d} setD={setD}><b>{near ? `${t(near)}, ${inWords(d)}` : longDate(d)}</b></DayPick>
    <Next d={d} setD={setD} />
  </div>
}

/* ============================ how the day stands ============================ */
const R = 46, LEN = 2 * Math.PI * R, GAP = 3
const mix = c => `color-mix(in srgb, ${c} 30%, var(--surface-3))`
const Arc = ({ from, to, color, round }) => to > from ? <circle cx="54" cy="54" r={R} fill="none" stroke={color} strokeWidth="9" strokeLinecap={round ? 'round' : 'butt'}
  strokeDasharray={`${(to - from) * LEN} ${LEN}`} transform={`rotate(${from * 360 - 90} 54 54)`} /> : null

// The day's calories: the plan's in the app's colour and, apart, those that moving adds. Pale is
// what is left of each, full what has been eaten; the plan's go first.
function Ring({ eaten, parts }) {
  const all = parts ? parts.plan + parts.move : 0
  if (!(all > 0)) return <svg viewBox="0 0 108 108" className="food-ring" aria-hidden="true"><Arc from={0} to={1} color="var(--surface-3)" /></svg>
  const used = spent(parts, eaten), two = parts.move > 0, g = two ? GAP / LEN / 2 : 0
  // Each part gives up half a gap at both ends; what is eaten fills what is left of it.
  const cut = parts.plan / all, seg = [[g, Math.max(g, cut - g), used.plan / (parts.plan || 1), 'var(--acc)'], ...(two ? [[Math.min(cut + g, 1 - g), 1 - g, used.move / parts.move, 'var(--move)']] : [])]
  return <svg viewBox="0 0 108 108" className="food-ring" aria-hidden="true">
    {seg.map(([a, b, f, c]) => <g key={c}><Arc from={a} to={b} color={mix(c)} /><Arc from={a} to={a + (b - a) * f} color={c} round={!two} /></g>)}
  </svg>
}

function Macro({ label, value, max, color }) {
  // Over the target is stated, not scolded, as in the ring: same colour, and how much.
  const over = max > 0 ? Math.round(value - max) : 0
  return <div className="food-mac">
    <div className="row between small"><span className="muted">{label}</span><span><b>{fmtNum(value)}</b>{max != null && <span className="dim"> / {fmtNum(max)}</span>} g</span></div>
    {over > 0 ? <>
      <div className="food-bar over" aria-hidden="true"><i style={{ width: '100%', background: color }} /><u style={{ left: max / value * 100 + '%' }} /></div>
      <div className="small dim" style={{ textAlign: 'right' }}>{t('{0} g over', fmtNum(over))}</div>
    </> : <div className="food-bar"><i style={{ width: (max > 0 ? Math.min(100, value / max * 100) : 0) + '%', background: color }} /></div>}
  </div>
}

const Key = ({ color, name, more, value }) => <div className="food-key"><i style={{ background: color }} /><span className="grow">{name}{more && <span className="dim"> · {more}</span>}</span><b>{value} kcal</b></div>

export function Summary({ S, d, T, list, sum }) {
  const least = partial(list)
  const extras = EXTRA_NAME.filter(([k]) => sum[k] != null)
  const left = T ? T.k - sum.k : null
  const parts = energyParts(S, T, d)
  return <div className="card halo" data-testid="food-summary">
    <div className="food-sum">
      <div className="food-ringw">
        <Ring eaten={sum.k} parts={parts} />
        {/* Over the target is stated, not scolded: same colour, other word. */}
        <div><b>{fmtNum(T ? Math.abs(left) : sum.k)}</b><span>{T ? (left >= 0 ? t('kcal left') : t('kcal over')) : 'kcal'}</span></div>
      </div>
      <div className="grow">
        <Macro label={t('Protein')} value={sum.p} max={T?.p} color="var(--blue)" />
        <Macro label={t('Carbs')} value={sum.c} max={T?.c} color="var(--orange)" />
        <Macro label={t('Fat')} value={sum.f} max={T?.f} color="var(--purple)" />
      </div>
    </div>
    {T ? <div className="small muted" style={{ marginTop: 10 }}>
      {t('{0} of {1} kcal', fmtNum(sum.k), fmtNum(T.k))}{T.type && ' · ' + (T.type === 'train' ? t('Training day') : t('Rest day'))}
      {T.notes.includes('floor') && <div style={{ color: 'var(--orange)' }}>{noteText('floor')}</div>}
    </div> : <Button variant="tinted" icon="target" onClick={openGoals} style={{ marginTop: 12 }}>{t('Set your targets')}</Button>}
    {parts?.move > 0 && <div className="food-keys" data-testid="food-energy">
      <Key color="var(--acc)" name={t('Your plan')} value={fmtNum(parts.plan)} />
      {parts.steps > 0 && <Key color="var(--move)" name={t('Steps')} more={parts.assumed && t('your usual ones')} value={'+' + fmtNum(parts.steps)} />}
      {parts.lift > 0 && <Key color="var(--move)" name={t('Weights')} more={parts.min + ' min'} value={'+' + fmtNum(parts.lift)} />}
    </div>}
    {T && !tracked(S) && <button type="button" className="food-link small" onClick={() => openGoalPart('activity')}>{t('Add your steps and training')}<Icon name="chevronRight" /></button>}
    {/* ≥: some food of the day does not say how much of this it has. */}
    {extras.length > 0 && <div className="small dim" style={{ marginTop: 6 }}>{extras.map(([k, n]) => `${t(n)} ${least.includes(k) ? '≥ ' : ''}${fmtNum(sum[k])} g`).join(' · ')}</div>}
  </div>
}

const PROTEIN_SAY = {
  none: 'Nothing logged yet', start: 'Getting started', half: 'About halfway', near: 'Almost there', done: 'Enough for the day',
}
const PROTEIN_WAS = { none: 'Nothing logged', start: 'Little protein', half: 'Some protein', near: 'Almost enough', done: 'Enough protein' }

// The day without figures (lib/food-quiet.js): how the protein is going, and where the weight is.
export function QuietSummary({ S, T, sum, today }) {
  const pace = useMemo(() => metricsOf(S, undefined, ['pace'])[0], [S.bodyweight, S.nutrition, S.unit, S.body])
  const st = proteinState(sum.p, T?.p)
  return <div className="card halo" data-testid="food-summary">
    <div className="row between"><b>{t('Protein')} <Why topic="protein" /></b>{st && <span>{t((today ? PROTEIN_SAY : PROTEIN_WAS)[st])}</span>}</div>
    {st ? <div className="food-bar big" aria-hidden="true"><i style={{ width: Math.min(100, sum.p / T.p * 100) + '%', background: 'var(--blue)' }} /></div>
      : <Button variant="tinted" icon="target" onClick={() => openGoalPart('you')} style={{ marginTop: 12 }}>{t('Fill in your details')}</Button>}
    {today && <div style={{ marginTop: 14 }}><b>{t('Trend')} <Why topic="weighing" /></b><div className="small muted">{wordsOf(pace)}</div></div>}
  </div>
}

// The proposal to correct the expenditure with the user's own data: asked, never applied alone.
function Adjust({ S, p }) {
  const update = useStore(s => s.update)
  const w = p.m.perWeek
  return <section className="card halo food-blue" data-testid="food-adjust">
    <h2 style={{ marginTop: 0 }}>{t('Your target, with your own data')} <Why topic="energy" /></h2>
    <p style={{ margin: '0 0 8px' }}>{t('Change from {0} to {1} kcal a day?', fmtNum(p.target), fmtNum(p.next))}</p>
    <p className="small muted" style={{ margin: '0 0 12px' }}>
      {t('In {0} days you ate {1} kcal a day and your weight went {2} kg a week, so you spend about {3} kcal, not {4}.', p.m.days, fmtNum(p.m.eaten), (w > 0 ? '+' : '') + fmtNum(w), fmtNum(p.m.k), fmtNum(p.from))}
      {Math.abs(p.m.k - p.to) > 10 && ' ' + t('It is corrected little by little.')}
      {p.m.jump !== 0 && ' ' + t('A sudden change of {0} kg, probably water, is not counted.', fmtNum(Math.abs(p.m.jump)))}</p>
    <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
      <Button variant="primary" onClick={() => { update(s => acceptExpenditure(s, p)); useUI.getState().toast(t('Targets updated')) }}>{t('Change it')}</Button>
      <Button onClick={() => update(s => declineProposal(s))}>{t('Not now')}</Button>
    </div>
  </section>
}

// One tip at most, from what the data says today; closed, it rests for weeks (lib/nutrition-tips.js).
function Tip({ S, tip }) {
  const update = useStore(s => s.update)
  // Without figures, a summary that has some is left for whoever opens it.
  const short = t(TOPICS[tip.topic].short), hush = quiet(S)
  return <section className="card food-tip" data-testid="food-tip">
    <Icon name="lightbulb" />
    <div className="grow">
      <b>{t(tip.lead)}</b>
      {!(hush && /\d/.test(short)) && <div className="small muted">{short}</div>}
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <Button size="sm" onClick={() => openEvidence(tip.topic)}>{t('Read more')}</Button>
        <Button size="sm" variant="ghost" onClick={() => update(s => closeTip(s, tip.id))}>{t('Got it')}</Button>
      </div>
    </div>
  </section>
}

/** What the app has to say today, one thing at a time: with something to decide on, the tip waits. */
export function useNotice(S) {
  const p = useMemo(() => (quiet(S) ? null : proposal(S)), [S.foodLog, S.bodyweight, S.nutrition, S.meso, S.workouts, S.steps])
  const rest = useBreakHint(S)
  const tip = useMemo(() => tipOf(S), [S.foodLog, S.bodyweight, S.nutrition, S.steps])
  if (p) return { id: 'adjust', icon: 'flame', says: t('Change from {0} to {1} kcal a day?', fmtNum(p.target), fmtNum(p.next)), card: <Adjust S={S} p={p} /> }
  if (rest) return { id: 'break', icon: 'calendar', says: t('A break from the diet?'), card: <BreakHint h={rest} /> }
  return tip && { id: tip.id, icon: 'lightbulb', says: t(tip.lead), card: <Tip S={S} tip={tip} /> }
}
/** The notice in a line, that opens where it is. */
export function Notice({ x }) {
  const [open, setOpen] = useState(null)
  if (!x) return null
  if (open === x.id) return x.card
  return <button type="button" className="food-notice" data-testid="food-notice" onClick={() => setOpen(x.id)}>
    <Icon name={x.icon} /><span className="grow">{x.says}</span><b>{t('See')}</b></button>
}

/* ============================ water and steps ============================ */
export function Water({ S, d }) {
  const update = useStore(s => s.update)
  const goal = waterGoal(S), ml = waterOf(S, d)
  if (!(goal > 0)) return null
  const add = n => update(s => addWater(s, d, n))
  return <section className="card halo food-teal food-habit" data-testid="food-water">
    <div className="food-habit-r">
      <div className="grow"><h2>{t('Water')} <Why topic="water" /></h2>
        <span className="food-habit-v"><b>{fmtNum(ml)}</b><span className="dim small"> / {fmtNum(goal)} ml</span></span></div>
      {ml > 0 && <button type="button" className="iconbtn" aria-label={t('Take away {0} ml', 100)} onClick={() => add(-100)}><Icon name="minus" /></button>}
      {[200, 500].map(n => <Button key={n} size="sm" className="food-btn" icon="plus" aria-label={n + ' ml'} onClick={() => add(n)}>{n}</Button>)}
    </div>
    <div className="food-bar"><i style={{ width: Math.min(100, ml / goal * 100) + '%', background: 'var(--teal)' }} /></div>
  </section>
}

/** The day's steps, typed by hand or the phone's, when they are counted apart. What they add is in the summary. */
export function Movement({ S, d }) {
  const update = useStore(s => s.update)
  if (!tracked(S)) return null
  const usual = usualSteps(S, d)
  return <section className="card halo food-move food-habit" data-testid="food-move">
    {/* Left empty, the day goes back to the phone's. */}
    <div className="food-habit-r" onBlur={() => syncPhoneSteps()}>
      <div className="grow"><h2>{t('Steps')} <Why topic="steps" /></h2></div>
      <NumField key={d} nullable decimal={false} className="timef" style={{ width: 104, textAlign: 'right' }} aria-label={t('Steps')}
        value={stepsOf(S, d)} placeholder={String(usual ?? 0)} onChange={v => update(s => setSteps(s, d, v))} />
    </div>
    <PhoneStepsLine S={S} d={d} />
    {!quiet(S) && S.nutrition.kcalOverride > 0 && <div className="small" style={{ color: 'var(--orange)', marginTop: 6 }}>{t('Your calories are set by hand, so this is not added.')}</div>}
  </section>
}

/* ============================ the meals ============================ */
const MEAL_MACROS = [['p', 'P', 'var(--blue)'], ['c', 'C', 'var(--orange)'], ['f', 'F', 'var(--purple)']]

const toastCopied = n => useUI.getState().toast(t('{0} foods copied', n))
const openMeal = ({ d, meal, entries }) => useUI.getState().openSheet(close => {
  const go = f => () => { close(); f() }
  return <><h3>{mealName(meal, t)}</h3><div className="sect-b">
    <Row icon="upload" title={t('Share')} subtitle={t('Its foods together, as a recipe.')} onClick={go(() => shareFoodBundle(mealBundle(useStore.getState().S, mealName(meal, t), entries)))} />
    <Row icon="folder" title={t('Save as a recipe')} subtitle={t('Its foods together, to log them again in one go.')} onClick={go(() => openSaveMeal(entries))} />
    {!meal.gone && <Row icon="copy" title={t('Copy from another day')} onClick={go(() => openCopy({ d, meal: meal.id }))} />}
  </div></>
})

/** The header of a meal with something in it opens its options when held. */
const heldMeal = x => x.entries.length > 0 ? hold(() => openMeal(x)) : {}

/** What a meal has in it, or the way to repeat the last one. */
function MealBody({ S, d, meal, entries, T, day }) {
  const update = useStore(s => s.update)
  const sum = totals(entries), share = shareOfDay(sum, T || day)
  const from = !entries.length && !meal.gone ? lastDayWith(S, d, meal.id) : null
  const copy = () => { let n = 0; update(s => { n = copyDay(s, from, d, meal.id) }); toastCopied(n) }
  return <>
    {/* Grams, and how much of the day's target (or, without targets, of what was eaten) they are. */}
    {!quiet(S) && entries.length > 0 && <div className="food-meal-m">
      {MEAL_MACROS.map(([k, n, color]) => <span key={k}><b style={{ color }}>{t(n)}</b> <b>{fmtNum(sum[k])} g</b>{share[k] != null && <span className="muted"> {share[k]} %</span>}</span>)}
    </div>}
    {entries.length > 0 && <div className="food-tight">{mealRows(entries).map(r => r.grp ? <GroupRow key={r.grp.id} grp={r.grp} entries={r.entries} /> : <DishRow key={r.e.id} e={r.e} />)}</div>}
    {!meal.gone && <PasteHere d={d} meal={meal.id} />}
    {from && <div className="row" style={{ gap: 4 }}>
      <Button size="sm" variant="ghost" icon="copy" onClick={copy}>
        {from === shiftDay(d, -1) ? t("Copy yesterday's") : t('Copy from {0}', fmtDate(from, true))}</Button>
      <Button size="sm" variant="ghost" icon="list" aria-label={t('Choose what to copy to {0}', mealName(meal, t))} onClick={() => openCopy({ d, meal: meal.id, from })}>{t('Choose')}</Button>
    </div>}
  </>
}

// What it adds up to, its options and its "+", at the right of its name.
function MealTools({ S, d, meal, entries, T, more = true }) {
  const sum = totals(entries), name = mealName(meal, t)
  return <>
    {quiet(S) ? entries.length > 0 && mealHasProtein(S, sum) && <span className="food-pr">{t('Good protein')}</span>
      : (entries.length > 0 || (meal.pct > 0 && T)) && <span className="muted small food-meal-k">{fmtNum(sum.k)}{meal.pct > 0 && T ? ' / ' + fmtNum(Math.round(T.k * meal.pct / 100)) : ''} kcal</span>}
    {more && entries.length > 0 && <button className="iconbtn food-more" aria-label={t('Options of {0}', name)} onClick={e => { e.stopPropagation(); openMeal({ d, meal, entries }) }}><Icon name="more" /></button>}
    {!meal.gone && <button className="iconbtn" data-through="" aria-label={t('Add to {0}', name)} onClick={e => { e.stopPropagation(); openFoodPicker({ d, meal: meal.id }) }}><Icon name="plus" /></button>}
  </>
}

/** A meal in a card of its own. The whole header adds to it: the button's hit area covers it. */
export const Meal = x => <section className="card food-meal-c" id={'food-meal-' + x.meal.id}>
  <div className="food-meal-h row between" {...foodRow('meal', 'meal:' + x.meal.id, x.meal.id)} {...heldMeal(x)}>
    <h2 style={{ margin: 0 }}>{mealName(x.meal, t)}</h2>
    <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}><MealTools {...x} /></div>
  </div>
  <MealBody {...x} />
</section>

/** Every meal in one card, one of them unfolded. */
export function MealList({ meals, ...x }) {
  const [open, setOpen] = useState(() => x.d === todayISO() ? mealNow(x.S) : null)
  return <section className="card food-lines">
    {meals.map(({ meal, entries }) => {
      const on = open === meal.id, id = 'food-line-' + meal.id
      return <div key={meal.id} className="food-line" id={'food-meal-' + meal.id}>
        <div className="food-line-h" {...foodRow('meal', 'meal:' + meal.id, meal.id, on)} aria-expanded={on} aria-controls={id} {...tappable(() => setOpen(on ? null : meal.id))} {...heldMeal({ d: x.d, meal, entries })}>
          <Icon name={on ? 'chevronDown' : 'chevronRight'} />
          <div className="grow"><b>{mealName(meal, t)}</b>{!on && <span className="small muted">{entries.length ? entries.map(e => e.n || t('Quick add')).join(', ') : t('Nothing logged')}</span>}</div>
          <MealTools {...x} meal={meal} entries={entries} more={on} />
        </div>
        {on && <div id={id}><MealBody {...x} meal={meal} entries={entries} /></div>}
      </div>
    })}
  </section>
}

/** A day with nothing in it: the last one that has, whole. */
export function CopyDay({ S, d }) {
  const update = useStore(s => s.update), last = lastDayWith(S, d)
  if (!last) return null
  const copy = () => { let n = 0; update(s => { n = copyDay(s, last, d) }); toastCopied(n) }
  return <Button className="food-btn food-blue" icon="copy" onClick={copy} style={{ marginBottom: 12 }}>
    {last === shiftDay(d, -1) ? t('Copy all of yesterday') : t('Copy the whole day from {0}', fmtDate(last, true))}</Button>
}

/** Always at hand above the tab bar: add to the meal it probably is now, or scan. */
export function AddDock({ S, d, meals }) {
  const meal = mealNow(S), m = meals.find(x => x.meal.id === meal)?.meal
  return <div className="food-dock">
    <Button variant="primary" icon="plus" onClick={() => openFoodPicker({ d, meal })}>{m ? t('Add to {0}', mealName(m, t)) : t('Add food')}</Button>
    <ActionBtn cls="scan" icon="barcode" aria-label={t('Scan a barcode')} onClick={() => openScanner({ d, meal })} />
  </div>
}
