import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './components/Icon.jsx'
import NumField from './components/NumField.jsx'
import { Button, SearchField, Segmented, Slider, TextField } from './components/ui.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { confirmSheet, bwSheet } from './sheets.jsx'
import { t, getLang } from './lib/i18n.js'
import { fmtNum, uid } from './lib/format.js'
import { tappable, useSheetKeyboard } from './lib/use-sheet-keyboard.js'
import { portionLabel } from './lib/food-portions.js'
import { plausible, kcalOf, valuesFor } from './lib/food-values.js'
import { asBarcode, hayOf, mergeResults, parseQuery, searchIndex } from './lib/food-search.js'
import { loadGenerics, loadProducts, productByCode, searchGenerics, searchProducts } from './lib/food-pack.js'
import { productOnline, searchOnline } from './lib/off.js'
import {
  addFood, editEntry, favFoods, foodOfEntry, isFav, mealName, mealsOf, ownFoods, quickAdd, recentFoods,
  removeEntry, removeOwnFood, saveOwnFood, startAmount, toggleFav, unitGrams, unitsOf, MEAL_NAME
} from './lib/food-log.js'
import {
  ACTIVITY, DEFAULT_FAT, FAT_RANGE, GOAL_DEFAULTS, PROTEIN_RANGE, latestKg, targets
} from './lib/nutrition-math.js'

// Every sheet of the food diary (views/Nutrition.jsx): find a food, say how much, quick add, the
// user's own foods, and the daily targets.

const ui = () => useUI.getState()
const toast = m => ui().toast(m)
const open = render => ui().openSheet(render)

export const macroLine = v => `${fmtNum(v.p || 0)} ${t('P')} · ${fmtNum(v.c || 0)} ${t('C')} · ${fmtNum(v.f || 0)} ${t('F')}`
export const amountText = e => e.g == null ? t('Quick add')
  : !e.u || e.u === 'g' ? `${fmtNum(e.g)} g` : `${fmtNum(e.q)} × ${portionLabel(e.u, t)} (${fmtNum(e.g)} g)`

// Where a food's values come from, in words: the reader decides how far to trust them.
const sourceOf = food => food.src.startsWith('g:') ? t('USDA reference: {0}', food.usda || food.n)
  : food.src.startsWith('o:') ? t('Open Food Facts, entered by users. Check it against the label.')
  : null

/* ============================ how much ============================ */
function AmountSheet({ food, d, meal, entry, onDone, close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const first = useMemo(() => entry ? { q: entry.q, u: entry.u } : startAmount(S, food), [])
  const [q, setQ] = useState(first.q)
  const [u, setU] = useState(first.u)
  const [m, setM] = useState(meal)
  // The unit offered comes first, so the row never opens with the chosen one out of sight.
  const units = [first.u, ...unitsOf(food).filter(x => x !== first.u)]
  const g = (q || 0) * unitGrams(food, u)
  const v = valuesFor(food, g)
  const pickUnit = next => {
    if (next === u) return
    // Keep the same amount of food when moving to grams; a unit starts at one.
    setQ(next === 'g' ? Math.round(g) || 100 : 1)
    setU(next)
  }
  const save = () => {
    if (!(q > 0)) { toast(t('Enter an amount')); return }
    update(s => entry ? editEntry(s, entry.id, { q, u, m }, food) : addFood(s, food, { d, m, q, u }))
    close()
    if (!entry) toast(t('{0} added', food.n))
    onDone?.()
  }
  const own = food.src.startsWith('m:') ? (S.myFoods || []).find(f => 'm:' + f.id === food.src) : null
  const extras = [['fb', 'Fibre'], ['su', 'Sugars'], ['sf', 'Saturates'], ['sa', 'Salt']].filter(([k]) => v[k] != null)
  const fav = isFav(S, food.src)
  return <>
    <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
      <h3 style={{ margin: 0 }}>{food.n}{food.b && <span className="muted small" style={{ display: 'block', fontWeight: 400 }}>{food.b}</span>}</h3>
      <button className="iconbtn" aria-pressed={fav} aria-label={fav ? t('Remove from favourites') : t('Add to favourites')} onClick={() => update(s => toggleFav(s, food))}>
        <Icon name={fav ? 'starFill' : 'star'} />
      </button>
    </div>
    <div className="food-amt">
      <NumField className="field" value={q} onChange={setQ} aria-label={t('Amount')} />
      <span className="dim">{portionLabel(u, t)}{u !== 'g' && ` · ${fmtNum(g)} g`}</span>
    </div>
    <div className="chips" data-nodrag>
      {units.map(x => <button key={x} type="button" className={'chip nocap' + (x === u ? ' on' : '')} onClick={() => pickUnit(x)}>
        {x === 'g' ? t('grams') : `${portionLabel(x, t)} (${fmtNum(food.por[x])} g)`}</button>)}
    </div>
    <div className="food-vals">
      <div><b>{fmtNum(v.k || 0)}</b><span>kcal</span></div>
      <div><b>{fmtNum(v.p || 0)} g</b><span>{t('Protein')}</span></div>
      <div><b>{fmtNum(v.c || 0)} g</b><span>{t('Carbs')}</span></div>
      <div><b>{fmtNum(v.f || 0)} g</b><span>{t('Fat')}</span></div>
    </div>
    {extras.length > 0 && <div className="small muted">{extras.map(([k, n]) => `${t(n)} ${fmtNum(v[k])} g`).join(' · ')}</div>}
    <div className="chips" style={{ margin: '12px 0' }} data-nodrag>
      {mealsOf(S).map(x => <button key={x.id} type="button" className={'chip nocap' + (x.id === m ? ' on' : '')} onClick={() => setM(x.id)}>{mealName(x, t)}</button>)}
    </div>
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={save}>{entry ? t('Save') : t('Add')}</Button>
      {entry && <Button variant="danger" icon="trash" onClick={() => { update(s => removeEntry(s, entry.id)); close() }}>{t('Delete')}</Button>}
      {own && !entry && <Button variant="ghost" icon="pencil" onClick={() => { close(); openOwnFood({ food: own }) }}>{t('Edit this food')}</Button>}
    </div>
    {sourceOf(food) && <div className="small dim" style={{ marginTop: 10 }}>{sourceOf(food)}</div>}
  </>
}
export const openAmount = props => open(close => <AmountSheet {...props} close={close} />)

/** Tapping a logged food: its amount, or the figures of a quick add. */
export async function openEntry(e) {
  if (e.src === 'q') { open(close => <QuickSheet entry={e} d={e.d} meal={e.m} close={close} />); return }
  const food = foodOfEntry(e)
  if (!food) return
  // The entry's own values stay; the catalogue only lends its other units.
  if (e.src.startsWith('g:')) {
    const g = await loadGenerics(getLang()).catch(() => null)
    const ref = g?.by.get(e.src)
    if (ref) { food.por = { ...ref.por, ...food.por }; food.usda = ref.usda }
  }
  openAmount({ food, d: e.d, meal: e.m, entry: e })
}

/* ============================ quick add ============================ */
function QuickSheet({ d, meal, entry, onDone, close }) {
  const update = useStore(s => s.update)
  const [n, setN] = useState(entry?.n || '')
  const [v, setV] = useState({ k: entry?.k ?? null, p: entry?.p ?? null, c: entry?.c ?? null, f: entry?.f ?? null })
  const est = Math.round(kcalOf(v))
  const k = v.k ?? est
  const save = () => {
    if (!(k > 0)) { toast(t('Enter the calories or the macros')); return }
    update(s => {
      const e = quickAdd(s, { ...v, k, n: n.trim(), d, m: meal })
      if (entry) {
        // Edited in place: the new record takes the old one's identity and moment.
        s.foodLog = s.foodLog.filter(x => x.id !== e.id).map(x => x.id === entry.id ? { ...e, id: entry.id, t: entry.t } : x)
      }
    })
    close(); onDone?.()
  }
  const field = (key, label, ph) => <div className="lrow" key={key}>
    <span className="lrow-m"><span className="lrow-t">{label}</span></span>
    <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={v[key]} placeholder={ph} onChange={x => setV(o => ({ ...o, [key]: x }))} />
    <span className="dim small">{key === 'k' ? 'kcal' : 'g'}</span>
  </div>
  return <>
    <h3>{t('Quick add')}</h3>
    <div className="muted small" style={{ marginBottom: 10 }}>{t('For a meal you did not weigh. With only the macros, the calories are worked out.')}</div>
    <TextField value={n} maxLength={80} placeholder={t('Name (optional)')} onChange={e => setN(e.target.value)} />
    <div className="sect-b" style={{ margin: '10px 0 14px' }}>
      {field('k', t('Calories'), est > 0 ? String(est) : '')}
      {field('p', t('Protein'))}{field('c', t('Carbs'))}{field('f', t('Fat'))}
    </div>
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={save}>{entry ? t('Save') : t('Add')}</Button>
      {entry && <Button variant="danger" icon="trash" onClick={() => { update(s => removeEntry(s, entry.id)); close() }}>{t('Delete')}</Button>}
    </div>
  </>
}

/* ============================ the user's own foods ============================ */
function OwnFoodSheet({ food, name = '', ean, onSaved, close }) {
  const update = useStore(s => s.update)
  const [f, setF] = useState(() => food ? { ...food } : { n: name, ean })
  const set = (k, v) => setF(o => ({ ...o, [k]: v }))
  const [serv, setServ] = useState(food?.por?.serv ?? null)
  const save = () => {
    if (!f.n?.trim()) { toast(t('Give it a name')); return }
    const v = { k: f.k ?? Math.round(kcalOf(f)), p: f.p || 0, c: f.c || 0, f: f.f || 0 }
    const por = { ...(f.por || {}) }
    if (serv > 0) por.serv = serv; else delete por.serv
    const done = () => {
      let rec
      update(s => { rec = saveOwnFood(s, { ...f, ...v, por }) })
      close(); onSaved?.(rec)
    }
    if (plausible(v)) done()
    else confirmSheet({ title: t('These values do not add up'), message: t('The calories do not match the macros, or there is more than 100 g of them in 100 g. Save it anyway?'), confirmText: t('Save'), onConfirm: done })
  }
  const row = (key, label, unit = 'g') => <div className="lrow" key={key}>
    <span className="lrow-m"><span className="lrow-t">{label}</span></span>
    <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={f[key] ?? null}
      placeholder={key === 'k' && kcalOf(f) > 0 ? String(Math.round(kcalOf(f))) : ''} onChange={v => set(key, v)} />
    <span className="dim small">{unit}</span>
  </div>
  return <>
    <h3>{food ? t('Edit this food') : t('New food')}</h3>
    <TextField value={f.n || ''} maxLength={80} placeholder={t('Name')} onChange={e => set('n', e.target.value)} />
    <div style={{ height: 8 }} />
    <TextField value={f.b || ''} maxLength={40} placeholder={t('Brand (optional)')} onChange={e => set('b', e.target.value)} />
    <h4 className="sec">{t('Per 100 g or ml, as on the label')}</h4>
    <div className="sect-b">
      {row('k', t('Calories'), 'kcal')}{row('f', t('Fat'))}{row('sf', t('Saturates'))}{row('c', t('Carbs'))}{row('su', t('Sugars'))}
      {row('fb', t('Fibre'))}{row('p', t('Protein'))}{row('sa', t('Salt'))}
    </div>
    <div className="sect-b" style={{ margin: '12px 0 14px' }}>
      <div className="lrow"><span className="lrow-m"><span className="lrow-t">{t('One serving (optional)')}</span></span>
        <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={t('One serving (optional)')} value={serv} onChange={setServ} /><span className="dim small">g</span></div>
    </div>
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={save}>{t('Save')}</Button>
      {food && <Button variant="danger" icon="trash" onClick={() => confirmSheet({
        title: t('Delete this food?'), message: t('What you logged with it stays in the diary.'), confirmText: t('Delete'), danger: true,
        onConfirm: () => { update(s => removeOwnFood(s, food.id)); close() }
      })}>{t('Delete')}</Button>}
    </div>
  </>
}
export const openOwnFood = props => open(close => <OwnFoodSheet {...props} close={close} />)

/* ============================ find a food ============================ */
function FoodRow({ food, onPick }) {
  const own = food.src.startsWith('m:')
  return <div className="lrow tap" {...tappable(() => onPick(food))}>
    <span className="lrow-m">
      <span className="lrow-t">{food.n}</span>
      <span className="lrow-s">{[food.b, own && t('My food'), macroLine(food)].filter(Boolean).join(' · ')}</span>
    </span>
    <span className="food-k"><b>{fmtNum(food.k || 0)}</b><span className="dim small">{t('per 100 g')}</span></span>
  </div>
}

function FoodPicker({ d, meal: startMeal, close }) {
  const S = useStore(s => s.S)
  const meal = startMeal
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('recent')
  const [gen, setGen] = useState(null)
  const [pack, setPack] = useState(null)        // the products, false when they could not be read
  const [online, setOnline] = useState(null)    // { q, foods } | { q, busy } | { q, error }
  const input = useRef(null)
  useSheetKeyboard(input)
  const lang = getLang()
  useEffect(() => {
    let on = true
    loadGenerics(lang).then(g => on && setGen(g)).catch(() => {})
    loadProducts().then(p => on && setPack(p)).catch(() => on && setPack(false))
    return () => { on = false }
  }, [lang])

  const recents = useMemo(() => recentFoods(S), [S.foodLog])
  const own = useMemo(() => ownFoods(S), [S.myFoods])
  const code = asBarcode(q)
  // What a recent food can be entered in comes from the catalogue; its values, from the diary.
  const enrich = useCallback(f => {
    if (f.src.startsWith('m:')) return own.find(x => x.src === f.src) || f
    const ref = f.src.startsWith('g:') ? gen?.by.get(f.src) : pack && f.ean ? productByCode(pack, f.ean) : null
    return ref ? { ...f, usda: ref.usda, por: { ...ref.por, ...f.por } } : f
  }, [own, gen, pack])

  const results = useMemo(() => {
    const text = q.trim()
    if (!text) return []
    if (code) {
      const mine = own.filter(f => f.ean === code)
      const hit = pack ? productByCode(pack, code) : null
      return mergeResults([mine, hit ? [hit] : []])
    }
    if (text.length < 2) return []
    const words = parseQuery(text)
    const idx = l => l.map(food => ({ food, name: hayOf(food.n), hay: hayOf(food.n, food.b) }))
    return mergeResults([
      searchIndex(idx(own), words, 10),
      searchIndex(idx(recents), words, 8),
      gen ? searchGenerics(gen, text, 15) : [],
      pack ? searchProducts(pack, text, 40) : []
    ])
  }, [q, code, own, recents, gen, pack])

  const pick = f => openAmount({ food: enrich(f), d, meal })
  const goOnline = async () => {
    const text = q.trim()
    setOnline({ q: text, busy: true })
    try {
      if (code) {
        const r = await productOnline(code)
        setOnline({ q: text, foods: r?.food ? [r.food] : [] })
      } else setOnline({ q: text, foods: await searchOnline(text, lang) })
    } catch (e) { setOnline({ q: text, error: e.code }) }
  }
  const on = online && online.q === q.trim() ? online : null
  const listed = new Set(results.map(f => f.src))
  const extra = on?.foods?.filter(f => !listed.has(f.src))

  const lists = { recent: recents, fav: favFoods(S), own }
  const emptyText = { recent: t('What you log shows up here, to add it again in two taps.'), fav: t('Star a food to keep it here.'), own: t('Create the foods the catalogue does not have.') }
  const rows = l => <div className="sect-b">{l.map(f => <FoodRow key={f.src} food={f} onPick={pick} />)}</div>
  return <div className="food-pick">
    <div className="row between" style={{ marginBottom: 10 }}>
      <h3 style={{ margin: 0 }}>{t('Add food')}</h3>
      <Button size="sm" onClick={close}>{t('Done')}</Button>
    </div>
    <SearchField ref={input} value={q} placeholder={t('Food, brand or barcode number')} enterKeyHint="search" autoComplete="off"
      onChange={e => setQ(e.target.value)} onClear={() => setQ('')} />
    {!q.trim() ? <>
      <div className="row" style={{ gap: 8, margin: '10px 0' }}>
        <Button size="sm" icon="bolt" onClick={() => open(c => <QuickSheet d={d} meal={meal} close={c} />)}>{t('Quick add')}</Button>
        <Button size="sm" icon="plus" onClick={() => openOwnFood({ onSaved: f => openAmount({ food: f, d, meal }) })}>{t('New food')}</Button>
      </div>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'recent', label: t('Recent') }, { value: 'fav', label: t('Favourites') }, { value: 'own', label: t('My foods') }]} />
      <div style={{ height: 10 }} />
      {lists[tab].length ? rows(lists[tab]) : <div className="muted small" style={{ padding: '14px 4px' }}>{emptyText[tab]}</div>}
    </> : <>
      <div style={{ height: 10 }} />
      {results.length > 0 && rows(results)}
      {pack === null && <div className="small dim" style={{ padding: 10 }}>{t('Loading the product catalogue…')}</div>}
      {pack === false && <div className="small dim" style={{ padding: 10 }}>{t('The product catalogue could not be read; only everyday foods are searched.')}</div>}
      {!results.length && pack !== null && q.trim().length > 1 && !on && <div className="muted small" style={{ padding: '14px 4px' }}>{t('Nothing found on this device.')}</div>}
      {q.trim().length > 2 && <div style={{ marginTop: 12 }}>
        {!on && <Button icon="globe" onClick={goOnline}>{t('Search Open Food Facts online')}</Button>}
        {on?.busy && <div className="small dim" style={{ padding: 10 }}>{t('Searching…')}</div>}
        {on?.error && <div className="small dim" style={{ padding: 10 }}>{on.error === 'busy' ? t('Too many searches in a minute. Wait a moment.') : t('Open Food Facts cannot be reached.')}</div>}
        {extra && (extra.length ? <><h4 className="sec">{t('Open Food Facts online')}</h4>{rows(extra)}</>
          : <div className="muted small" style={{ padding: '10px 4px' }}>{t('Nothing else found online.')}</div>)}
        <Button variant="ghost" icon="plus" onClick={() => openOwnFood({ name: code ? '' : q.trim(), ean: code || undefined, onSaved: f => openAmount({ food: f, d, meal }) })}>{t('Create it yourself')}</Button>
      </div>}
    </>}
  </div>
}
export const openFoodPicker = props => ui().openSheet(close => <FoodPicker {...props} close={close} />, { className: 'food-sheet' })

/* ============================ daily targets ============================ */
const ACT = {
  sedentary: ['Sedentary', 'Desk work, hardly any exercise'],
  low: ['Lightly active', 'Desk work and 2–3 training days a week'],
  active: ['Active', 'Training most days, or on your feet at work'],
  very: ['Very active', 'Physical work plus training'],
}
const NOTE = {
  minor: 'Under 18 no deficit is calculated: maintenance is shown. Ask a professional.',
  lowBmi: 'Your weight is low for your height, so no deficit is calculated: maintenance is shown.',
  floor: 'This is very little energy. Do not go this low without a professional.',
  noCarbs: 'Protein and fat already use up all the calories. Lower one of them or raise the calories.',
}
export const noteText = k => t(NOTE[k])

function GoalSheet({ close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [n, setN] = useState(() => ({ sex: S.body === 'female' ? 'female' : 'male', activity: 'low', goal: 'keep', ...(S.nutrition || {}) }))
  const set = patch => setN(o => ({ ...o, ...patch }))
  const kg = latestKg(S)
  const def = GOAL_DEFAULTS[n.goal]
  const T = targets({ ...S, nutrition: n })
  const meals = mealsOf({ nutrition: n })
  const setMeal = (id, patch) => set({ meals: meals.map(m => m.id === id ? { ...m, ...patch } : m) })
  const num = (label, key, unit, props = {}) => <div className="lrow">
    <span className="lrow-m"><span className="lrow-t">{label}</span></span>
    <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={n[key] ?? null} onChange={v => set({ [key]: v })} {...props} />
    {unit && <span className="dim small">{unit}</span>}
  </div>
  const save = () => {
    const out = {}
    for (const [k, v] of Object.entries(n)) if (v != null && v !== '') out[k] = v
    if (out.meals) out.meals = out.meals.map(m => m.n?.trim() ? { ...m, n: m.n.trim() } : { id: m.id }).filter(m => m.n || MEAL_NAME[m.id])
    if (out.meals && !out.meals.length) delete out.meals
    update(s => { s.nutrition = out })
    close()
  }
  return <>
    <h3>{t('Nutrition targets')}</h3>
    <h4 className="sec">{t('About you')}</h4>
    <Segmented value={n.sex} onChange={sex => set({ sex })} options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]} />
    <div className="sect-b" style={{ marginTop: 10 }}>
      {num(t('Year of birth'), 'birthYear', '', { decimal: false, placeholder: '1990' })}
      {num(t('Height'), 'heightCm', 'cm', { placeholder: '175' })}
      <div className="lrow tap" {...tappable(() => bwSheet())}>
        <span className="lrow-m"><span className="lrow-t">{t('Weight')}</span><span className="lrow-s">{t('Your last weigh-in; the targets follow it.')}</span></span>
        <span className="lrow-v">{kg ? `${fmtNum(kg)} kg` : t('Log')}</span>
      </div>
    </div>
    <h4 className="sec">{t('Activity, training included')}</h4>
    <div className="sect-b">{ACTIVITY.map(a => <div key={a} className="lrow tap" {...tappable(() => set({ activity: a }))} aria-pressed={n.activity === a}>
      <span className="lrow-m"><span className="lrow-t">{t(ACT[a][0])}</span><span className="lrow-s">{t(ACT[a][1])}</span></span>
      {n.activity === a && <Icon name="check" className="accent" />}
    </div>)}</div>
    <h4 className="sec">{t('Goal')}</h4>
    <Segmented value={n.goal} onChange={goal => set({ goal, rate: null, proteinPerKg: null })} options={[
      { value: 'lose', label: t('Lose fat') }, { value: 'keep', label: t('Maintain') }, { value: 'gain', label: t('Gain muscle') }]} />
    {n.goal !== 'keep' && <div className="food-sl"><div className="row between small"><span>{t('Pace')}</span>
      <b>{t('{0} % of body weight a week', fmt2(n.rate || def.rate))}</b></div>
      <Slider value={n.rate || def.rate} min={def.min} max={def.max} step={0.05} onChange={v => set({ rate: Math.round(v * 100) / 100 })} /></div>}
    <div className="food-sl"><div className="row between small"><span>{t('Protein')}</span><b>{fmtNum(n.proteinPerKg || def.protein)} g/kg</b></div>
      <Slider value={n.proteinPerKg || def.protein} min={PROTEIN_RANGE[0]} max={PROTEIN_RANGE[1]} step={0.1} onChange={v => set({ proteinPerKg: Math.round(v * 10) / 10 })} /></div>
    <div className="food-sl"><div className="row between small"><span>{t('Fat')}</span><b>{fmtNum(n.fatPerKg || DEFAULT_FAT)} g/kg</b></div>
      <Slider value={n.fatPerKg || DEFAULT_FAT} min={FAT_RANGE[0]} max={FAT_RANGE[1]} step={0.1} onChange={v => set({ fatPerKg: Math.round(v * 10) / 10 })} /></div>
    <div className="sect-b" style={{ marginTop: 10 }}>{num(t('Set the calories by hand'), 'kcalOverride', 'kcal', { decimal: false, placeholder: T && !n.kcalOverride ? String(T.k) : '' })}</div>

    <div className="card" style={{ marginTop: 14 }}>
      {T ? <>
        <div className="food-vals" style={{ margin: 0 }}>
          <div><b>{fmtNum(T.k)}</b><span>kcal</span></div>
          <div><b>{T.p == null ? '–' : T.p + ' g'}</b><span>{t('Protein')}</span></div>
          <div><b>{T.c == null ? '–' : T.c + ' g'}</b><span>{t('Carbs')}</span></div>
          <div><b>{T.f == null ? '–' : T.f + ' g'}</b><span>{t('Fat')}</span></div>
        </div>
        {T.tdee && <div className="small muted" style={{ marginTop: 8 }}>{t('Estimated expenditure: {0} kcal a day.', fmtNum(T.tdee))}</div>}
        {T.notes.map(k => <div key={k} className="small" style={{ marginTop: 8, color: 'var(--orange)' }}>{noteText(k)}</div>)}
      </> : <div className="muted small">{t('Fill in your year of birth, height and weight, or set the calories by hand.')}</div>}
    </div>
    <div className="small dim" style={{ margin: '8px 0' }}>{t('An estimate to start from, not medical advice. Training is already counted in the activity level.')}</div>

    <h4 className="sec">{t('Meals')}</h4>
    <div className="sect-b">{meals.map(m => <div key={m.id} className="lrow">
      <TextField className="food-meal" value={m.n ?? ''} maxLength={24} placeholder={t(MEAL_NAME[m.id] || 'Name')} aria-label={t('Meal name')} onChange={e => setMeal(m.id, { n: e.target.value })} />
      {meals.length > 1 && <button className="iconbtn" aria-label={t('Delete')} onClick={() => set({ meals: meals.filter(x => x.id !== m.id) })}><Icon name="trash" /></button>}
    </div>)}</div>
    {meals.length < 8 && <Button variant="ghost" icon="plus" onClick={() => set({ meals: [...meals, { id: uid(), n: '' }] })}>{t('Add a meal')}</Button>}
    <Button variant="primary" icon="check" onClick={save}>{t('Save')}</Button>
  </>
}
const fmt2 = n => (Math.round(n * 100) / 100).toLocaleString(getLang())
export const openGoals = () => open(close => <GoalSheet close={close} />)
