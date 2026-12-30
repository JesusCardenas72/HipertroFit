import { useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { Button, DateField } from '../components/ui.jsx'
import NumField from '../components/NumField.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { copyDay, dayByMeal, dayEntries, lastDayWith, mealName, mealNow, partial, shareOfDay, shiftDay, totals } from '../lib/food-log.js'
import { addWater, dayTargets, waterGoal, waterOf } from '../lib/food-day.js'
import { activityOf, setSteps, stepsOf, tracked, usualSteps } from '../lib/activity.js'
import { profileOf } from '../lib/nutrition-math.js'
import { acceptProposal, declineProposal, proposal } from '../lib/expenditure.js'
import { mealRows } from '../lib/food-parts.js'
import { DishRow, GroupRow } from '../components/FoodParts.jsx'
import { Why, openEvidence, openGuide } from '../components/Evidence.jsx'
import { MetricsLine, wordsOf } from '../components/NutritionMetrics.jsx'
import { BreakBand, BreakHint, useBreakHint } from '../components/DietBreak.jsx'
import { closeTip, tipOf } from '../lib/nutrition-tips.js'
import { TOPICS } from '../lib/evidence.js'
import { mealHasProtein, proteinState, quiet } from '../lib/food-quiet.js'
import { metricsOf } from '../lib/nutrition-metrics.js'
import { ActionBtn, EXTRA_NAME, noteText, openCopy, openFoodPicker, openGoals, openSaveMeal, openScanner } from '../sheets-food.jsx'

// The food diary: one day at a time — what is left of the day's targets, and each meal's foods.

function Ring({ value, max }) {
  const r = 46, len = 2 * Math.PI * r
  const part = max > 0 ? Math.min(1, value / max) : 0
  return <svg viewBox="0 0 108 108" className="food-ring" aria-hidden="true">
    <circle cx="54" cy="54" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="9" />
    {part > 0 && <circle cx="54" cy="54" r={r} fill="none" stroke="var(--acc)" strokeWidth="9" strokeLinecap="round"
      strokeDasharray={`${part * len} ${len}`} transform="rotate(-90 54 54)" />}
  </svg>
}

function Macro({ label, value, max, color }) {
  return <div className="food-mac">
    <div className="row between small"><span className="muted">{label}</span><span><b>{fmtNum(value)}</b>{max != null && <span className="dim"> / {fmtNum(max)}</span>} g</span></div>
    <div className="food-bar"><i style={{ width: (max > 0 ? Math.min(100, value / max * 100) : 0) + '%', background: color }} /></div>
  </div>
}

function Summary({ T, list, sum }) {
  const least = partial(list)
  const extras = EXTRA_NAME.filter(([k]) => sum[k] != null)
  const left = T ? T.k - sum.k : null
  return <div className="card halo" data-testid="food-summary">
    <div className="food-sum">
      <div className="food-ringw">
        <Ring value={sum.k} max={T?.k} />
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
    {/* ≥: some food of the day does not say how much of this it has. */}
    {extras.length > 0 && <div className="small dim" style={{ marginTop: 6 }}>{extras.map(([k, n]) => `${t(n)} ${least.includes(k) ? '≥ ' : ''}${fmtNum(sum[k])} g`).join(' · ')}</div>}
  </div>
}

const PROTEIN_SAY = {
  none: 'Nothing logged yet', start: 'Getting started', half: 'About halfway', near: 'Almost there', done: 'Enough for the day',
}
const PROTEIN_WAS = { none: 'Nothing logged', start: 'Little protein', half: 'Some protein', near: 'Almost enough', done: 'Enough protein' }

// The day without figures (lib/food-quiet.js): how the protein is going, and where the weight is.
function QuietSummary({ S, T, sum, today }) {
  const pace = useMemo(() => metricsOf(S, undefined, ['pace'])[0], [S.bodyweight, S.nutrition, S.unit, S.body])
  const st = proteinState(sum.p, T?.p)
  return <div className="card halo" data-testid="food-summary">
    <div className="row between"><b>{t('Protein')} <Why topic="protein" /></b>{st && <span>{t((today ? PROTEIN_SAY : PROTEIN_WAS)[st])}</span>}</div>
    {st ? <div className="food-bar big" aria-hidden="true"><i style={{ width: Math.min(100, sum.p / T.p * 100) + '%', background: 'var(--blue)' }} /></div>
      : <Button variant="tinted" icon="target" onClick={openGoals} style={{ marginTop: 12 }}>{t('Fill in your details')}</Button>}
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
      <Button variant="primary" onClick={() => { update(s => acceptProposal(s, p)); useUI.getState().toast(t('Targets updated')) }}>{t('Change it')}</Button>
      <Button onClick={() => update(s => declineProposal(s))}>{t('Not now')}</Button>
    </div>
  </section>
}

// One tip at most, from what the data says today; closed, it rests for weeks (lib/nutrition-tips.js).
function Tip({ S }) {
  const update = useStore(s => s.update)
  const tip = useMemo(() => tipOf(S), [S.foodLog, S.bodyweight, S.nutrition, S.steps])
  if (!tip) return null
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

// Steps typed by hand and the day's weight sessions, when they are counted apart.
function Movement({ S, d }) {
  const update = useStore(s => s.update)
  const on = tracked(S), pr = profileOf(S), hush = quiet(S)
  const enable = () => {
    if (!pr) return openGoals()
    // What was learned with an activity level does not carry over.
    update(s => { const { learned: _, ...n } = s.nutrition || {}; s.nutrition = { ...n, burn: 'tracked' } })
  }
  if (!on && hush) return null   // all it offers is calories
  if (!on) return <section className="card halo food-blue" data-testid="food-move">
    <h2 style={{ marginTop: 0 }}>{t('Steps and training')} <Why topic="steps" /></h2>
    <p className="small muted" style={{ margin: '0 0 12px' }}>{t('Add each day\u2019s steps and weight sessions to your calories, instead of a fixed activity level.')}</p>
    <Button size="sm" className="food-btn" icon="plus" onClick={enable}>{t('Count them')}</Button>
  </section>
  const a = pr && activityOf(S, d, pr, todayISO())
  const usual = usualSteps(S, d)
  return <section className="card halo food-blue" data-testid="food-move">
    <div className="row between" style={{ flexWrap: 'nowrap' }}>
      <h2 style={{ margin: 0 }}>{t('Steps and training')} <Why topic="steps" /></h2>
      {a && !hush && <span className="small"><b>+{fmtNum(a.k)}</b><span className="dim"> kcal</span></span>}
    </div>
    <div className="row between" style={{ flexWrap: 'nowrap', gap: 10, marginTop: 10 }}>
      <span>{t('Steps')}</span>
      <NumField key={d} nullable decimal={false} className="timef" style={{ width: 110, textAlign: 'right' }} aria-label={t('Steps')}
        value={stepsOf(S, d)} placeholder={String(usual ?? 0)} onChange={v => update(s => setSteps(s, d, v))} />
    </div>
    {hush ? null : a ? <div className="small muted" style={{ marginTop: 10 }}>
      <div>{a.assumed ? t('Steps (your usual {0}): {1} kcal', fmtNum(a.steps), fmtNum(a.stepsKcal)) : t('Steps: {0} kcal', fmtNum(a.stepsKcal))}</div>
      <div>{a.min ? t('Weights, {0} min: {1} kcal', a.min, fmtNum(a.liftKcal)) : t('No weight session logged this day.')}</div>
      {S.nutrition.kcalOverride > 0 && <div style={{ color: 'var(--orange)' }}>{t('Your calories are set by hand, so this is not added.')}</div>}
    </div> : <Button variant="tinted" size="sm" icon="target" onClick={openGoals} style={{ marginTop: 10 }}>{t('Set your targets')}</Button>}
  </section>
}

function Water({ S, d }) {
  const update = useStore(s => s.update)
  const goal = waterGoal(S), ml = waterOf(S, d)
  if (!(goal > 0)) return null
  const add = n => update(s => addWater(s, d, n))
  return <section className="card halo food-teal" data-testid="food-water">
    <div className="row between" style={{ flexWrap: 'nowrap' }}>
      <h2 style={{ margin: 0 }}>{t('Water')} <Why topic="water" /></h2>
      <span className="small"><b>{fmtNum(ml)}</b><span className="dim"> / {fmtNum(goal)} ml</span></span>
    </div>
    <div className="food-bar" style={{ margin: '10px 0 12px' }}><i style={{ width: Math.min(100, ml / goal * 100) + '%', background: 'var(--teal)' }} /></div>
    <div className="row" style={{ gap: 8 }}>
      <Button size="sm" className="food-btn" onClick={() => add(200)} icon="plus">200 ml</Button>
      <Button size="sm" className="food-btn" onClick={() => add(500)} icon="plus">500 ml</Button>
      {ml > 0 && <Button size="sm" variant="ghost" icon="minus" aria-label={t('Take away {0} ml', 100)} onClick={() => add(-100)}>100</Button>}
    </div>
  </section>
}

const mealAnchor = m => 'food-meal-' + m.id

// The day's meals, pinned while the diary scrolls: a tap goes to that meal.
function MealBar({ meals, hush }) {
  const go = m => document.getElementById(mealAnchor(m))?.scrollIntoView?.({
    block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  })
  return <nav className="food-jump" aria-label={t('Meals')}>
    <div className="chips">
      {meals.map(({ meal, entries }) => <button key={meal.id} className="chip nocap" aria-label={t('Go to {0}', mealName(meal, t))} onClick={() => go(meal)}>
        <b>{mealName(meal, t)}</b><span>{!entries.length ? '–' : hush ? <Icon name="check" /> : fmtNum(totals(entries).k) + ' kcal'}</span></button>)}
    </div>
  </nav>
}

const MEAL_MACROS = [['p', 'Protein', 'var(--blue)'], ['c', 'Carbs', 'var(--orange)'], ['f', 'Fat', 'var(--purple)']]

function Meal({ S, d, meal, entries, T, day }) {
  const update = useStore(s => s.update)
  const sum = totals(entries), hush = quiet(S)
  const share = shareOfDay(sum, T || day)
  const from = !entries.length && !meal.gone ? lastDayWith(S, d, meal.id) : null
  const copy = () => {
    let n = 0
    update(s => { n = copyDay(s, from, d, meal.id) })
    useUI.getState().toast(t('{0} foods copied', n))
  }
  return <section className="card food-meal-c" id={mealAnchor(meal)}>
    {/* The whole header adds to the meal: the button's hit area covers it (.food-meal-h). */}
    <div className="food-meal-h">
      <div className="row between" style={{ flexWrap: 'nowrap' }}>
        <h2 style={{ margin: 0 }}>{mealName(meal, t)}</h2>
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          {hush ? entries.length > 0 && mealHasProtein(S, sum) && <span className="food-pr">{t('Good protein')}</span>
            : (entries.length > 0 || (meal.pct > 0 && T)) && <span className="muted small">{fmtNum(sum.k)}{meal.pct > 0 && T ? ' / ' + fmtNum(Math.round(T.k * meal.pct / 100)) : ''} kcal</span>}
          {!meal.gone && <button className="iconbtn" aria-label={t('Add to {0}', mealName(meal, t))} onClick={() => openFoodPicker({ d, meal: meal.id })}><Icon name="plus" /></button>}
        </div>
      </div>
      {/* Grams, and how much of the day's target (or, without targets, of what was eaten) they are. */}
      {!hush && entries.length > 0 && <div className="food-meal-m">
        {MEAL_MACROS.map(([k, n, color]) => <div key={k}><span style={{ color }}>{t(n)}</span>
          <div><b>{fmtNum(sum[k])} g</b>{share[k] != null && <span className="muted"> · {share[k]}%</span>}</div></div>)}
      </div>}
    </div>
    {mealRows(entries).map(r => r.grp ? <GroupRow key={r.grp.id} grp={r.grp} entries={r.entries} /> : <DishRow key={r.e.id} e={r.e} />)}
    {entries.length > 1 && <Button size="sm" variant="ghost" icon="folder" onClick={() => openSaveMeal(entries)}>{t('Save to repeat it')}</Button>}
    {from && <div className="row" style={{ gap: 4 }}>
      <Button size="sm" variant="ghost" icon="copy" onClick={copy}>
        {from === shiftDay(d, -1) ? t("Copy yesterday's") : t('Copy from {0}', fmtDate(from, true))}</Button>
      <Button size="sm" variant="ghost" icon="list" aria-label={t('Choose what to copy to {0}', mealName(meal, t))} onClick={() => openCopy({ d, meal: meal.id, from })}>{t('Choose')}</Button>
    </div>}
  </section>
}

export default function Nutrition() {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [d, setD] = useState(todayISO())
  const today = todayISO()
  const list = dayEntries(S, d)
  const sum = totals(list)
  const T = useMemo(() => dayTargets(S, d), [S, d])
  const last = list.length ? null : lastDayWith(S, d)
  const hush = quiet(S)
  const p = useMemo(() => (quiet(S) ? null : proposal(S)), [S.foodLog, S.bodyweight, S.nutrition, S.meso, S.workouts, S.steps])
  const rest = useBreakHint(S)
  const copyAll = () => {
    let n = 0
    update(s => { n = copyDay(s, last, d) })
    useUI.getState().toast(t('{0} foods copied', n))
  }
  const name = d === today ? t('Today') : d === shiftDay(today, -1) ? t('Yesterday') : fmtDate(d, true)
  const meals = dayByMeal(S, d)
  return <>
    <div className="food-cap" aria-hidden="true" />
    <div className="hdr">
      <div><h1>{t('Nutrition')}</h1><div className="sub">{name}</div></div>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
      <button className="iconbtn" aria-label={t('Nutrition guide')} title={t('Nutrition guide')} onClick={openGuide}><Icon name="lightbulb" /></button>
      <button className="iconbtn" aria-label={t('Nutrition targets')} title={t('Nutrition targets')} onClick={openGoals}><Icon name="target" /></button>
      </div>
    </div>
    <div className="food-day" data-owns-swipe>
      <button className="iconbtn" aria-label={t('Previous day')} onClick={() => setD(shiftDay(d, -1))}><Icon name="chevronLeft" /></button>
      <DateField value={d} onChange={v => v && setD(v)} />
      <button className="iconbtn" aria-label={t('Next day')} onClick={() => setD(shiftDay(d, 1))}><Icon name="chevronRight" /></button>
    </div>
    <MealBar meals={meals} hush={hush} />
    {hush ? <QuietSummary S={S} T={T} sum={sum} today={d === today} /> : <Summary T={T} list={list} sum={sum} />}
    <BreakBand S={S} d={d} />
    {/* One thing at a time: with something to decide on, the tip waits. */}
    {d === today && (p ? <Adjust S={S} p={p} /> : rest ? <BreakHint h={rest} /> : <Tip S={S} />)}
    <Movement S={S} d={d} />
    <div className="food-add">
      <ActionBtn cls="add" icon="plus" label={t('Add food')} onClick={() => openFoodPicker({ d, meal: mealNow(S) })} />
      <ActionBtn cls="scan" icon="barcode" aria-label={t('Scan a barcode')} onClick={() => openScanner({ d, meal: mealNow(S) })} />
    </div>
    {last && <Button className="food-btn food-blue" icon="copy" onClick={copyAll} style={{ marginBottom: 12 }}>
      {last === shiftDay(d, -1) ? t('Copy all of yesterday') : t('Copy the whole day from {0}', fmtDate(last, true))}</Button>}
    {meals.map(x => <Meal key={x.meal.id} S={S} d={d} meal={x.meal} entries={x.entries} T={T} day={sum} />)}
    <Water S={S} d={d} />
    {(S.foodLog || []).length > 0 && <MetricsLine S={S} />}
    <p className="small dim food-credit">
      {t('Everyday foods: USDA FoodData Central. Products:')} <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">© Open Food Facts contributors</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>)
    </p>
  </>
}
