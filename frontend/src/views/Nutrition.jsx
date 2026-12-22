import { useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { Button, DateField } from '../components/ui.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { copyDay, dayByMeal, dayEntries, lastDayWith, mealName, mealNow, shiftDay, totals } from '../lib/food-log.js'
import { targets } from '../lib/nutrition-math.js'
import { amountText, macroLine, noteText, openEntry, openFoodPicker, openGoals, openScanner } from '../sheets-food.jsx'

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

function Summary({ S, d, sum }) {
  const T = useMemo(() => targets(S), [S.nutrition, S.bodyweight, S.unit, S.body])
  const left = T ? T.k - sum.k : null
  return <div className="card" data-testid="food-summary">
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
      {t('{0} of {1} kcal', fmtNum(sum.k), fmtNum(T.k))}{sum.fb != null && ` · ${t('Fibre')} ${fmtNum(sum.fb)} g`}
      {T.notes.includes('floor') && <div style={{ color: 'var(--orange)' }}>{noteText('floor')}</div>}
    </div> : <Button variant="tinted" icon="target" onClick={openGoals} style={{ marginTop: 12 }}>{t('Set your targets')}</Button>}
  </div>
}

function Meal({ S, d, meal, entries }) {
  const update = useStore(s => s.update)
  const sum = totals(entries)
  const from = !entries.length && !meal.gone ? lastDayWith(S, d, meal.id) : null
  const copy = () => {
    let n = 0
    update(s => { n = copyDay(s, from, d, meal.id) })
    useUI.getState().toast(t('{0} foods copied', n))
  }
  return <section className="card food-meal-c">
    <div className="row between" style={{ flexWrap: 'nowrap' }}>
      <h2 style={{ margin: 0 }}>{mealName(meal, t)}</h2>
      <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
        {entries.length > 0 && <span className="muted small">{fmtNum(sum.k)} kcal</span>}
        {!meal.gone && <button className="iconbtn" aria-label={t('Add to {0}', mealName(meal, t))} onClick={() => openFoodPicker({ d, meal: meal.id })}><Icon name="plus" /></button>}
      </div>
    </div>
    {entries.map(e => <div key={e.id} className="food-e" {...tappable(() => openEntry(e))}>
      <span className="grow"><span className="food-n">{e.n || t('Quick add')}</span>
        <span className="small muted">{[e.b, amountText(e)].filter(Boolean).join(' · ')}</span></span>
      <span className="food-k"><b>{fmtNum(e.k)}</b><span className="dim small">{macroLine(e)}</span></span>
    </div>)}
    {from && <Button size="sm" variant="ghost" icon="copy" onClick={copy}>
      {from === shiftDay(d, -1) ? t("Copy yesterday's") : t('Copy from {0}', fmtDate(from, true))}</Button>}
  </section>
}

export default function Nutrition() {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [d, setD] = useState(todayISO())
  const today = todayISO()
  const list = dayEntries(S, d)
  const sum = totals(list)
  const last = list.length ? null : lastDayWith(S, d)
  const copyAll = () => {
    let n = 0
    update(s => { n = copyDay(s, last, d) })
    useUI.getState().toast(t('{0} foods copied', n))
  }
  const name = d === today ? t('Today') : d === shiftDay(today, -1) ? t('Yesterday') : fmtDate(d, true)
  return <>
    <div className="hdr">
      <div><h1>{t('Nutrition')}</h1><div className="sub">{name}</div></div>
      <button className="iconbtn" aria-label={t('Nutrition targets')} title={t('Nutrition targets')} onClick={openGoals}><Icon name="target" /></button>
    </div>
    <div className="food-day" data-owns-swipe>
      <button className="iconbtn" aria-label={t('Previous day')} onClick={() => setD(shiftDay(d, -1))}><Icon name="chevronLeft" /></button>
      <DateField value={d} onChange={v => v && setD(v)} />
      <button className="iconbtn" aria-label={t('Next day')} onClick={() => setD(shiftDay(d, 1))}><Icon name="chevronRight" /></button>
    </div>
    <Summary S={S} d={d} sum={sum} />
    <div className="food-add">
      <Button variant="primary" icon="plus" onClick={() => openFoodPicker({ d, meal: mealNow(S) })}>{t('Add food')}</Button>
      <Button variant="tinted" icon="barcode" aria-label={t('Scan a barcode')} title={t('Scan a barcode')} onClick={() => openScanner({ d, meal: mealNow(S) })} />
    </div>
    {last && <Button variant="tinted" icon="copy" onClick={copyAll} style={{ marginBottom: 12 }}>
      {last === shiftDay(d, -1) ? t('Copy all of yesterday') : t('Copy the whole day from {0}', fmtDate(last, true))}</Button>}
    {dayByMeal(S, d).map(x => <Meal key={x.meal.id} S={S} d={d} meal={x.meal} entries={x.entries} />)}
    <p className="small dim food-credit">
      {t('Everyday foods: USDA FoodData Central. Products:')} <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">© Open Food Facts contributors</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>)
    </p>
  </>
}
