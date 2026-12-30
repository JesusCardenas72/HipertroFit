import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './components/Icon.jsx'
import NumField from './components/NumField.jsx'
import CalcRow from './components/CalcRow.jsx'
import { Button, DateField, SearchField, Segmented, Slider, Switch, TextField } from './components/ui.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { confirmSheet, bwSheet } from './sheets.jsx'
import { t, getLang, dateLocale } from './lib/i18n.js'
import { fmtDate, fmtNum, todayISO, uid } from './lib/format.js'
import { tappable, useSheetKeyboard } from './lib/use-sheet-keyboard.js'
import { portionLabel } from './lib/food-portions.js'
import { plausible, kcalOf, per100 } from './lib/food-values.js'
import { asBarcode, hayOf, mergeResults, parseQuery, searchIndex } from './lib/food-search.js'
import { loadGenerics, loadProducts, productByCode, searchGenerics, searchProducts } from './lib/food-pack.js'
import { productOnline, searchOnline } from './lib/off.js'
import { findByCode, isStoreCode, sameCode, validCode } from './lib/barcode.js'
import { canScanWeb, scanNative, scanWeb } from './lib/scanner.js'
import { canReadLabel, photographLabel } from './lib/label-camera.js'
import { BREAK_KEYS } from './lib/diet-break.js'
import { breakSays, openBreaks } from './components/DietBreak.jsx'
import { changeGroup, mealRows, removeGroup, replaceEntry } from './lib/food-parts.js'
import { dishWeight, itemOf, itemsOf, logMeal, recipeFood, recipeFoods, removeRecipe, savedMeals, saveRecipe } from './lib/recipes.js'
import { SPLITS, dayTargets, waterGoal } from './lib/food-day.js'
import { SIZES, estimate, proteinRich, quiet } from './lib/food-quiet.js'
import { MIN_DAYS, measured } from './lib/expenditure.js'
import {
  addFood, copyEntries, dayByMeal, dropFavQuick, editEntry, favFoods, favQuicks, isQuick, lastDayWith, nextDayWith, quickKey, saveFavQuick, foodOfEntry, isFav, mealName, mealsOf, ownFoods, portionOf, quickAdd, quickItem, recentFoods,
  removeEntry, removeOwnFood, saveOwnFood, startAmount, toggleFav, totals, unitGrams, unitsOf, MEAL_NAME, shiftDay
} from './lib/food-log.js'
import { QUIET_SAYS, Why } from './components/Evidence.jsx'
import { mondayOf } from './lib/program.js'
import {
  ACTIVITY, BMI_ADJUST, DEFAULT_FAT, FAT_RANGE, GOAL_DEFAULTS, PROTEIN_RANGE, bmiOf, latestKg, macroKg, profileOf, targets
} from './lib/nutrition-math.js'

// Every sheet of the food diary (views/Nutrition.jsx): find a food, say how much, quick add, the
// user's own foods, and the daily targets.

const ui = () => useUI.getState()
const toast = m => ui().toast(m)
const open = render => ui().openSheet(render)

export const macroLine = v => `${fmtNum(v.p || 0)} ${t('P')} · ${fmtNum(v.c || 0)} ${t('C')} · ${fmtNum(v.f || 0)} ${t('F')}`
export const amountText = e => e.g == null ? t('Quick add')
  : !e.u || e.u === 'g' ? `${fmtNum(e.g)} g` : `${fmtNum(e.q)} × ${portionLabel(e.u, t)} (${fmtNum(e.g)} g)`

/** Without figures (lib/food-quiet.js) a food says only whether it is a source of protein. */
export const useQuiet = () => useStore(s => quiet(s.S))
export const ProteinTag = ({ v, g }) => proteinRich(v, g) ? <span className="food-pr">{t('Rich in protein')}</span> : null

// Where a food's values come from, in words: the reader decides how far to trust them.
export const EXTRA_NAME = [['fb', 'Fibre'], ['su', 'Sugars'], ['sf', 'Saturates'], ['sa', 'Salt']]
const sourceOf = food => food.src.startsWith('g:') ? t('USDA reference: {0}', food.usda || food.n)
  : food.src.startsWith('o:') ? t('Open Food Facts, entered by users. Check it against the label.')
  : null

// The coloured box with its icon on a disc that Plan and Progress use (.micro-btn). Without a
// label (give it an aria-label) the icon fills the box.
export const ActionBtn = ({ cls, icon, label, ...rest }) => <button type="button" className={'micro-btn food-act ' + cls + (label ? '' : ' big')} {...rest}>
  {label ? <><span className="disc"><Icon name={icon} /></span><span className="t">{label}</span></> : <Icon name={icon} />}
</button>

/* ============================ how much ============================ */
// `onItem` turns every sheet below into "pick an ingredient": the amount goes to a recipe or a
// saved meal instead of the diary (`entry` is then the item being changed). `grams`: the amount to
// start from, that of the food this one replaces.
function AmountSheet({ food, d, meal, entry, grams, onItem, onRemove, onDone, close }) {
  const S = useStore(s => s.S)
  const hush = useQuiet()
  const update = useStore(s => s.update)
  const first = useMemo(() => entry ? { q: entry.q, u: entry.u } : grams > 0 ? { q: grams, u: 'g' } : startAmount(S, food), [])
  const [q, setQ] = useState(first.q)
  const [u, setU] = useState(first.u)
  const [m, setM] = useState(meal)
  // The unit offered comes first, so the row never opens with the chosen one out of sight.
  const units = [first.u, ...unitsOf(food).filter(x => x !== first.u)]
  const g = (q || 0) * unitGrams(food, u)
  const v = portionOf(food, g)
  const pickUnit = next => {
    if (next === u) return
    // Keep the same amount of food when moving to grams; a unit starts at one.
    setQ(next === 'g' ? Math.round(g) || 100 : 1)
    setU(next)
  }
  const save = () => {
    if (!(q > 0)) { toast(t('Enter an amount')); return }
    if (onItem) { onItem(itemOf(food, { q, u })); close(); onDone?.(); return }
    let made
    update(s => { made = entry ? editEntry(s, entry.id, { q, u, m }, food) : addFood(s, food, { d, m, q, u }) })
    // A recipe just added shows what it is made of, ready to be changed.
    if (made?.items) ui().openFood(made.id)
    close()
    if (!entry) toast(t('{0} added', food.n))
    onDone?.()
  }
  // Eaten another day: again today, in the amount and meal shown here.
  const again = () => {
    if (!(q > 0)) { toast(t('Enter an amount')); return }
    update(s => { const [c] = copyEntries(s, [entry], { d: todayISO(), m }); editEntry(s, c.id, { q, u, m }, food) })
    close(); toast(t('{0} copied to today', entry.n))
  }
  const own = food.src.startsWith('m:') ? (S.myFoods || []).find(f => 'm:' + f.id === food.src) : null
  const recipe = food.src.startsWith('r:') ? (S.recipes || []).find(x => 'r:' + x.id === food.src) : null
  const extras = EXTRA_NAME.filter(([k]) => v[k] != null)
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
    {hush ? <div style={{ marginTop: 10 }}><ProteinTag v={v} g={g} /></div> : <div className="food-vals">
      <div><b>{fmtNum(v.k || 0)}</b><span>kcal</span></div>
      <div><b>{fmtNum(v.p || 0)} g</b><span>{t('Protein')}</span></div>
      <div><b>{fmtNum(v.c || 0)} g</b><span>{t('Carbs')}</span></div>
      <div><b>{fmtNum(v.f || 0)} g</b><span>{t('Fat')}</span></div>
    </div>}
    {!hush && extras.length > 0 && <div className="small muted">{extras.map(([k, n]) => `${t(n)} ${fmtNum(v[k])} g`).join(' · ')}</div>}
    {onItem ? <div style={{ height: 12 }} /> : <div className="chips" style={{ margin: '12px 0' }} data-nodrag>
      {mealsOf(S).map(x => <button key={x.id} type="button" className={'chip nocap' + (x.id === m ? ' on' : '')} onClick={() => setM(x.id)}>{mealName(x, t)}</button>)}
    </div>}
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={save}>{entry ? t('Save') : t('Add')}</Button>
      {entry && <Button variant="danger" icon="trash" onClick={() => { if (onItem) onRemove(); else update(s => removeEntry(s, entry.id)); close() }}>{t('Delete')}</Button>}
      {entry && !onItem && entry.d !== todayISO() && <Button variant="ghost" icon="copy" onClick={again}>{t('Copy to today')}</Button>}
      {recipe && !entry && !onItem && <Button variant="ghost" icon="pencil" onClick={() => { close(); openRecipe({ recipe, d, meal: m }) }}>{t('Edit this recipe')}</Button>}
      {own && !entry && <Button variant="ghost" icon="pencil" onClick={() => { close(); openOwnFood({ food: own }) }}>{t('Edit this food')}</Button>}
    </div>
    {food.src.startsWith('o:') && !entry && <Button variant="ghost" icon="pencil" onClick={() => {
      close(); openOwnFood({ seed: food, onSaved: f => openAmount({ food: f, d, meal: m, onItem, onDone }) })
    }}>{t('Correct its values')}</Button>}
    {sourceOf(food) && <div className="small dim" style={{ marginTop: 10 }}>{sourceOf(food)}</div>}
  </>
}
export const openAmount = props => open(close => <AmountSheet {...props} close={close} />)

/** Tapping a logged food: its amount, or the figures of a quick add. */
export async function openEntry(e) {
  if (e.src === 'q') { open(close => <QuickSheet entry={e} d={e.d} meal={e.m} close={close} />); return }
  const food = foodOfEntry(e)
  if (!food) return
  openAmount({ food: await withUnits(food), d: e.d, meal: e.m, entry: e })
}
// The logged values stay; the catalogue only lends its other units.
async function withUnits(food) {
  if (food.src.startsWith('g:')) {
    const g = await loadGenerics(getLang()).catch(() => null)
    const ref = g?.by.get(food.src)
    if (ref) { food.por = { ...ref.por, ...food.por }; food.usda = ref.usda }
  }
  return food
}

/** The same for a food inside a recipe: what changes goes to `onItem`. */
export async function openPart(item, { onItem, onRemove }) {
  if (item.src === 'q') { open(close => <QuickSheet entry={item} onItem={onItem} onRemove={onRemove} close={close} />); return }
  const food = foodOfEntry(item)
  if (food) openAmount({ food: await withUnits(food), entry: item, onItem, onRemove })
}

/* ============================ quick add ============================ */
const SIZE_NAME = { small: 'A light one', normal: 'A normal one', large: 'A big one' }
const QuickSheet = props => useQuiet() ? <SizeSheet {...props} /> : <FigureSheet {...props} />

// What both ways of asking for it share: its star, and adding, changing or copying it. `seed` is the
// favourite it starts from.
function useQuickItem({ d, meal, entry, seed, onItem, onDone, close }, n, val) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [kept, setKept] = useState(null)   // the name it was starred with in this sheet
  const name = n.trim()
  const fav = !!name && isFav(S, quickKey(name))
  const ok = () => {
    if (val.k > 0) return true
    toast(t('Enter the calories or the macros')); return false
  }
  const star = () => {
    if (fav) { update(s => dropFavQuick(s, name)); setKept(null); return }
    if (!name) { toast(t('Give it a name')); return }
    if (!ok()) return
    update(s => saveFavQuick(s, { ...val, n: name })); setKept(name)
  }
  // Starred a moment ago and still being filled in: the favourite ends up with what is saved.
  const settle = s => {
    if (!kept || !name || !isFav(s, quickKey(kept))) return
    if (quickKey(kept) !== quickKey(name)) dropFavQuick(s, kept)
    saveFavQuick(s, { ...val, n: name })
  }
  const save = () => {
    if (!ok()) return
    const v = { ...val, n: name }
    if (onItem) onItem(quickItem(v))
    update(s => {
      if (!onItem) { if (entry) replaceEntry(s, entry.id, quickItem(v)); else quickAdd(s, { ...v, d, m: meal }) }
      settle(s)
    })
    close(); onDone?.()
    if (!entry && !onItem) toast(t('{0} added', name || t('Quick add')))
  }
  const again = () => {
    if (!ok()) return
    update(s => { quickAdd(s, { ...val, n: name, d: todayISO(), m: entry.m }); settle(s) })
    close(); toast(t('{0} copied to today', name || t('Quick add')))
  }
  return { save, fav, star, again: entry && !onItem && entry.d !== todayISO() ? again : null }
}
const QuickHead = ({ x }) => <div className="row between" style={{ flexWrap: 'nowrap', marginBottom: 6 }}>
  <h3 style={{ margin: 0 }}>{t('Quick add')}</h3>
  <button className="iconbtn" aria-pressed={x.fav} aria-label={x.fav ? t('Remove from favourites') : t('Add to favourites')} onClick={x.star}><Icon name={x.fav ? 'starFill' : 'star'} /></button>
</div>
const QuickActs = ({ x, entry, onItem, onRemove, close }) => {
  const update = useStore(s => s.update)
  return <div className="food-acts">
    <Button variant="primary" icon="check" onClick={x.save}>{entry ? t('Save') : t('Add')}</Button>
    {entry && <Button variant="danger" icon="trash" onClick={() => { if (onItem) onRemove(); else update(s => removeEntry(s, entry.id)); close() }}>{t('Delete')}</Button>}
    {x.again && <Button variant="ghost" icon="copy" onClick={x.again}>{t('Copy to today')}</Button>}
  </div>
}

// Without figures: what it was and how big, and the app keeps an estimate (lib/food-quiet.js).
function SizeSheet(props) {
  const { meal, entry, seed } = props, was = entry || seed
  const S = useStore(s => s.S)
  const [n, setN] = useState(was?.n || '')
  // One that has values already keeps them until another size is picked.
  const [size, setSize] = useState(was ? null : 'normal')
  const [protein, setProtein] = useState(!was || proteinRich(was))
  const x = useQuickItem(props, n, size ? estimate(S, { meal: meal ?? entry?.m, size, protein }) : { k: was.k, p: was.p, c: was.c, f: was.f })
  return <>
    <QuickHead x={x} />
    <div className="muted small" style={{ marginBottom: 10 }}>{t('For a meal you did not weigh. The app keeps an estimate from your targets.')}</div>
    <TextField value={n} maxLength={80} placeholder={t('What did you eat? (optional)')} aria-label={t('What did you eat? (optional)')} onChange={e => setN(e.target.value)} />
    <h4 className="sec">{t('For you, that meal was')}</h4>
    <Segmented value={size} onChange={setSize} className={size ? '' : 'food-unset'} options={Object.keys(SIZES).map(x => ({ value: x, label: t(SIZE_NAME[x]) }))} />
    <div className="sect-b" style={{ margin: '12px 0 14px' }}><div className="lrow">
      <span className="lrow-m"><span className="lrow-t">{t('It had protein')}</span><span className="lrow-s">{t('Meat, fish, eggs, dairy, pulses, tofu…')}</span></span>
      <Switch checked={protein} aria-label={t('It had protein')} onChange={v => { setProtein(v); setSize(x => x || 'normal') }} /></div></div>
    <QuickActs x={x} {...props} />
  </>
}

function FigureSheet(props) {
  const was = props.entry || props.seed
  const [n, setN] = useState(was?.n || '')
  const [v, setV] = useState({ k: was?.k ?? null, p: was?.p ?? null, c: was?.c ?? null, f: was?.f ?? null })
  const est = Math.round(kcalOf(v))
  const x = useQuickItem(props, n, { ...v, k: v.k ?? est })
  const field = (key, label, ph) => <div className="lrow" key={key}>
    <span className="lrow-m"><span className="lrow-t">{label}</span></span>
    <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={v[key]} placeholder={ph} onChange={x => setV(o => ({ ...o, [key]: x }))} />
    <span className="dim small">{key === 'k' ? 'kcal' : 'g'}</span>
  </div>
  return <>
    <QuickHead x={x} />
    <div className="muted small" style={{ marginBottom: 10 }}>{t('For a meal you did not weigh. With only the macros, the calories are worked out.')}</div>
    <TextField value={n} maxLength={80} placeholder={t('Name (optional)')} onChange={e => setN(e.target.value)} />
    <div className="sect-b" style={{ margin: '10px 0 14px' }}>
      {field('k', t('Calories'), est > 0 ? String(est) : '')}
      {field('p', t('Protein'))}{field('c', t('Carbs'))}{field('f', t('Fat'))}
    </div>
    <QuickActs x={x} {...props} />
  </>
}

/* ============================ the user's own foods ============================ */
const PHOTO_PROBLEM = {
  downloading: 'Google is still downloading the text reader to this phone. Try again in a minute, or type the values.',
  unread: 'No nutrition table could be read in the photo. Try again closer, straight on and without glare.',
  failed: 'The photo could not be read. Type the values instead.',
}
// What every European label carries; fibre is optional, so not finding it is no news.
const ON_LABEL = [['k', 'Calories'], ['f', 'Fat'], ['sf', 'Saturates'], ['c', 'Carbs'], ['su', 'Sugars'], ['p', 'Protein'], ['sa', 'Salt']]

/** Whether the camera can read a nutrition table here (the Android app). */
function useLabelCamera() {
  const [can, setCan] = useState(false)
  useEffect(() => {
    let on = true
    canReadLabel().then(ok => on && setCan(ok))
    return () => { on = false }
  }, [])
  return can
}

/** What came out of the photo, and what is left to do by hand. */
function PhotoNote({ shot }) {
  if (shot.busy) return <div className="muted small" role="status">{t('Reading the label…')}</div>
  if (shot.problem) return <div className="muted small" role="status">{t(PHOTO_PROBLEM[shot.problem])}</div>
  const { values, per, serv, doubt } = shot.label
  const missing = ON_LABEL.filter(([k]) => values[k] == null).map(([, name]) => t(name))
  return <div className="muted small" role="status">
    <b>{t('Read from the photo: check it against the label before saving.')}</b>
    {doubt && <div>{t('The numbers do not add up, so one of them is probably misread.')}</div>}
    {missing.length > 0 && <div>{t('Not read: {0}.', missing.join(', '))}</div>}
    {per === 'serving' && <div>{t('The label only gave a serving of {0} g; these are worked out for 100 g.', fmtNum(serv))}</div>}
    {!per && <div>{t('It was not clear whether the values are for 100 g or for one serving. Say which below.')}</div>}
  </div>
}

// `seed` fills in a new one: a product whose values are wrong, or one only its name is known of.
// `shoot` opens the camera straight away.
function OwnFoodSheet({ food, seed, note, shoot, onSaved, close }) {
  const update = useStore(s => s.update)
  const hush = useQuiet()
  const [f, setF] = useState(() => ({ ...(food || seed) }))
  const set = (k, v) => setF(o => ({ ...o, [k]: v }))
  const [serv, setServ] = useState((food || seed)?.por?.serv ?? null)
  // What the figures in the form are for: '100' g, or 'serv' when the label only gives a serving.
  const [per, setPer] = useState('100')
  /** The same food per 100 g, which is how every food is kept. */
  const for100 = o => per === 'serv' && serv > 0 ? { ...o, ...per100({ ...o, g: serv }) } : o
  const camera = useLabelCamera()
  const [shot, setShot] = useState(null)   // { busy } | { problem } | { label }
  const alive = useRef(true), shooting = useRef(false)
  const photograph = async () => {
    if (shooting.current) return
    shooting.current = true
    setShot({ busy: true })
    const r = await photographLabel()
    shooting.current = false
    if (!alive.current) return
    setShot(r)
    if (!r?.label) return
    // Only what was read: what is already there stays. A reading is per 100 g unless the label did
    // not say, and then the choice is the user's.
    const known = !!r.label.per
    setF(o => ({ ...(known ? for100(o) : o), ...r.label.values }))
    if (known) setPer('100')
    if (r.label.serv) setServ(r.label.serv)
  }
  useEffect(() => {
    alive.current = true
    if (shoot) photograph()
    return () => { alive.current = false }
  }, [])
  const save = () => {
    if (!f.n?.trim()) { toast(t('Give it a name')); return }
    if (per === 'serv' && !(serv > 0)) { toast(t('Say how much a serving weighs')); return }
    const b = for100(f)
    const v = { k: Math.round(b.k ?? kcalOf(b)), p: b.p || 0, c: b.c || 0, f: b.f || 0 }
    const por = { ...(f.por || {}) }
    if (serv > 0) por.serv = Math.round(serv * 100) / 100; else delete por.serv
    const done = () => {
      let rec
      update(s => { rec = saveOwnFood(s, { ...b, ...v, por }) })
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
    {note && <div className="muted small" style={{ marginBottom: 10 }}>{note}</div>}
    <TextField value={f.n || ''} maxLength={80} placeholder={t('Name')} onChange={e => set('n', e.target.value)} />
    <div style={{ height: 8 }} />
    <TextField value={f.b || ''} maxLength={40} placeholder={t('Brand (optional)')} onChange={e => set('b', e.target.value)} />
    <h4 className="sec">{t('Values, as on the label')}</h4>
    {(camera || shoot) && <div className="food-shot">
      <Button variant="tinted" icon="camera" disabled={!!shot?.busy} onClick={photograph}>{shot?.label ? t('Take another photo') : t('Photograph the label')}</Button>
      {shot && <PhotoNote shot={shot} />}
    </div>}
    <div role="group" aria-label={t('What the values are for')} style={{ marginBottom: 10 }}>
      <Segmented options={[{ value: '100', label: t('For 100 g or ml') }, { value: 'serv', label: t('For one serving') }]} value={per} onChange={setPer} />
    </div>
    {per === 'serv' && <>
      <div className="sect-b">
        <CalcRow label={t('One serving weighs')} unit="g" value={serv} onChange={setServ} />
        <CalcRow label={t('Servings in 100 g')} unit="" value={serv > 0 ? 100 / serv : null} onChange={n => setServ(n ? 100 / n : null)} />
      </div>
      <div className="muted small" style={{ margin: '8px 2px 12px' }}>{t('Fill in either one; sums work too. A 250 g packet with 8 tortillas: 250/8.')}</div>
    </>}
    {hush && <div className="muted small" style={{ margin: '0 2px 8px' }}>{t('Copied once, for the app to work with. You will not see them in the diary.')}</div>}
    <div className="sect-b">
      {row('k', t('Calories'), 'kcal')}{row('f', t('Fat'))}{row('sf', t('Saturates'))}{row('c', t('Carbs'))}{row('su', t('Sugars'))}
      {row('fb', t('Fibre'))}{row('p', t('Protein'))}{row('sa', t('Salt'))}
    </div>
    {per === '100' ? <div className="sect-b" style={{ margin: '12px 0 14px' }}>
      <CalcRow label={t('One serving (optional)')} unit="g" value={serv} onChange={setServ} />
    </div> : <div className="muted small" role="status" style={{ margin: '10px 2px 14px' }}>
      {!(serv > 0) ? t('Say how much a serving weighs') : !hush && kcalOf(f) > 0 && t('For 100 g: {0}', `${fmtNum(for100(f).k ?? kcalOf(for100(f)))} kcal · ${macroLine(for100(f))}`)}
    </div>}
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
  const own = food.src.startsWith('m:'), dish = food.src.startsWith('r:'), hush = useQuiet()
  return <div className="lrow tap" {...tappable(() => onPick(food))}>
    <span className="lrow-m">
      <span className="lrow-t">{food.n}</span>
      <span className="lrow-s">{[food.b, own && t('My food'), isQuick(food) && t('Quick add'), dish && t('Recipe'), !hush && macroLine(food)].filter(Boolean).join(' · ')}</span>
    </span>
    {hush ? <ProteinTag v={food} g={isQuick(food) ? 0 : 100} /> : <span className="food-k"><b>{fmtNum(Math.round(food.k || 0))}</b><span className="dim small">{isQuick(food) ? 'kcal' : t('per 100 g')}</span></span>}
  </div>
}

// `once` closes it with the first food picked: one food for another, not a list being filled.
function FoodPicker({ d, meal, onItem: give, once, title, grams, close }) {
  const S = useStore(s => s.S)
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
  const dishes = useMemo(() => recipeFoods(S), [S.recipes])
  const quicks = useMemo(() => (give ? [] : favQuicks(S)), [S.foodPrefs, give])
  const code = asBarcode(q)
  // What a recent food can be entered in comes from the catalogue; its values, from the diary.
  const enrich = useCallback(f => {
    if (f.src.startsWith('m:')) return own.find(x => x.src === f.src) || f
    if (f.src.startsWith('r:')) return dishes.find(x => x.src === f.src) || f
    const ref = f.src.startsWith('g:') ? gen?.by.get(f.src) : pack && f.ean ? productByCode(pack, f.ean) : null
    return ref ? { ...f, usda: ref.usda, por: { ...ref.por, ...f.por } } : f
  }, [own, dishes, gen, pack])

  const results = useMemo(() => {
    const text = q.trim()
    if (!text) return []
    if (code) {
      const mine = own.filter(f => sameCode(f.ean, code))
      const hit = pack ? productByCode(pack, code) : null
      return mine.length ? mine : hit ? [hit] : []
    }
    if (text.length < 2) return []
    const words = parseQuery(text)
    const idx = l => l.map(food => ({ food, name: hayOf(food.n), hay: hayOf(food.n, food.b) }))
    // A product the user has corrected shows up once, as theirs.
    const fixed = f => f.src.startsWith('o:') && own.some(o => sameCode(o.ean, f.ean))
    return mergeResults([
      searchIndex(idx([...quicks, ...own, ...dishes]), words, 10),
      searchIndex(idx(recents), words, 8),
      gen ? searchGenerics(gen, text, 15) : [],
      pack ? searchProducts(pack, text, 40) : []
    ]).filter(f => !fixed(f))
  }, [q, code, own, dishes, quicks, recents, gen, pack])

  const onItem = give && once ? i => { give(i); close() } : give
  const at = { d, meal, onItem, grams }   // where what is picked goes
  const pick = f => isQuick(f) ? open(c => <QuickSheet seed={f} d={d} meal={meal} close={c} />) : openAmount({ food: enrich(f), ...at })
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

  const lists = { recent: recents, fav: [...quicks, ...favFoods(S)], own, dish: dishes }
  const sets = onItem ? [] : savedMeals(S)
  const emptyText = { recent: t('What you log shows up here, to add it again in two taps.'), fav: t('Star a food to keep it here.'), own: t('Create the foods the catalogue does not have.'),
    dish: t('A dish you cook, or a meal you repeat. You can also save one from the diary.') }
  const rows = l => <div className="sect-b">{l.map(f => <FoodRow key={f.src} food={f} onPick={pick} />)}</div>
  return <div className="food-pick">
    <div className="row between" style={{ marginBottom: 10 }}>
      <h3 style={{ margin: 0 }}>{title || t('Add food')}</h3>
      <Button size="sm" onClick={close}>{once ? t('Cancel') : t('Done')}</Button>
    </div>
    <SearchField ref={input} value={q} placeholder={t('Food, brand or barcode number')} enterKeyHint="search" autoComplete="off"
      onChange={e => setQ(e.target.value)} onClear={() => setQ('')} />
    {!q.trim() ? <>
      <div className="micro-actions food-actions">
        <ActionBtn cls="scan" icon="barcode" label={t('Scan')} onClick={() => openScanner(at)} />
        {!onItem && <ActionBtn cls="quick" icon="bolt" label={t('Quick add')} onClick={() => open(c => <QuickSheet d={d} meal={meal} close={c} />)} />}
        <ActionBtn cls="add" icon="plus" label={t('New food')} onClick={() => openOwnFood({ onSaved: f => openAmount({ food: f, ...at }) })} />
      </div>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'recent', label: t('Recent') }, { value: 'fav', label: t('Favourites') }, { value: 'own', label: t('My foods') }, { value: 'dish', label: t('Recipes') }]} />
      <div style={{ height: 10 }} />
      {tab === 'recent' && !onItem && (S.foodLog || []).some(e => e.d !== d) && <Button size="sm" className="food-btn food-blue" icon="copy" style={{ marginBottom: 10 }} onClick={() => openCopy({ d, meal })}>{t('Copy from another day')}</Button>}
      {tab === 'dish' && !onItem && <Button size="sm" className="food-btn" icon="plus" style={{ marginBottom: 10 }} onClick={() => openRecipe({ d, meal })}>{t('New recipe')}</Button>}
      {tab === 'dish' && sets.length > 0 && <><h4 className="sec">{t('Saved meals')}</h4>
        <div className="sect-b" style={{ marginBottom: 10 }}>{sets.map(r => <MealRow key={r.id} r={r} onPick={() => open(c => <SavedMealSheet id={r.id} d={d} meal={meal} close={c} />)} />)}</div></>}
      {tab === 'dish' && sets.length > 0 && dishes.length > 0 && <h4 className="sec">{t('Recipes')}</h4>}
      {lists[tab].length ? rows(lists[tab]) : tab === 'dish' && sets.length ? null : <div className="muted small" style={{ padding: '14px 4px' }}>{emptyText[tab]}</div>}
    </> : <>
      <div style={{ height: 10 }} />
      {results.length > 0 && rows(results)}
      {pack === null && <div className="small dim" style={{ padding: 10 }}>{t('Loading the product catalogue…')}</div>}
      {pack === false && <div className="small dim" style={{ padding: 10 }}>{t('The product catalogue could not be read; only everyday foods are searched.')}</div>}
      {!results.length && pack !== null && q.trim().length > 1 && !on && <div className="muted small" style={{ padding: '14px 4px' }}>{t('Nothing found on this device.')}</div>}
      {q.trim().length > 2 && <div style={{ marginTop: 12 }}>
        {!on && <Button className="food-btn food-blue" icon="globe" onClick={goOnline}>{t('Search Open Food Facts online')}</Button>}
        {on?.busy && <div className="small dim" style={{ padding: 10 }}>{t('Searching…')}</div>}
        {on?.error && <div className="small dim" style={{ padding: 10 }}>{on.error === 'busy' ? t('Too many searches in a minute. Wait a moment.') : t('Open Food Facts cannot be reached.')}</div>}
        {extra && (extra.length ? <><h4 className="sec">{t('Open Food Facts online')}</h4>{rows(extra)}</>
          : <div className="muted small" style={{ padding: '10px 4px' }}>{t('Nothing else found online.')}</div>)}
        <Button variant="ghost" icon="plus" onClick={() => openOwnFood({ seed: code ? { ean: code } : { n: q.trim() }, onSaved: f => openAmount({ food: f, ...at }) })}>{t('Create it yourself')}</Button>
      </div>}
    </>}
  </div>
}
export const openFoodPicker = props => ui().openSheet(close => <FoodPicker {...props} close={close} />, { className: 'food-sheet' })

/* ============================ from another day ============================ */
// One food, or several, of a day already logged: a tap copies it as it was eaten, another takes it back.
function CopySheet({ d, meal, from, close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const hush = useQuiet()
  const far = 3650
  const [day, setDay] = useState(() => from || lastDayWith(S, d, null, far) || nextDayWith(S, d, '9999'))
  const [made, setMade] = useState({})      // row id → the ids of its copies
  const prev = x => { const p = x && lastDayWith(S, x, null, far); return p === d ? prev(p) : p }
  const next = x => { const p = x && nextDayWith(S, x, '9999'); return p === d ? next(p) : p }
  const back = prev(day), on = next(day)
  const flip = (id, entries) => {
    const ids = made[id]
    let got
    update(s => {
      if (ids) s.foodLog = s.foodLog.filter(e => !ids.includes(e.id))
      else got = copyEntries(s, entries, { d, m: meal }).map(e => e.id)
    })
    setMade(o => ({ ...o, [id]: got }))
  }
  const to = mealsOf(S).find(m => m.id === meal)
  const meals = day ? dayByMeal(S, day).filter(x => x.entries.length) : []
  return <div data-testid="copy-sheet">
    <div className="row between" style={{ flexWrap: 'nowrap', marginBottom: 6 }}>
      <h3 style={{ margin: 0 }}>{t('Copy to {0}', to ? mealName(to, t) : t('Other'))}</h3>
      <Button size="sm" onClick={close}>{t('Done')}</Button>
    </div>
    <div className="muted small" style={{ marginBottom: 10 }}>{t('Tap a food to copy it with the same amount. Tap it again to take it back.')}</div>
    <div className="food-day" style={{ marginBottom: 12 }}>
      <button className="iconbtn" aria-label={t('Previous day with food')} disabled={!back} onClick={() => setDay(back)}><Icon name="chevronLeft" /></button>
      <DateField value={day} onChange={v => v && v !== d && setDay(v)} />
      <button className="iconbtn" aria-label={t('Next day with food')} disabled={!on} onClick={() => setDay(on)}><Icon name="chevronRight" /></button>
    </div>
    {!meals.length && <div className="muted small" style={{ padding: '14px 4px' }}>{t('Nothing logged that day.')}</div>}
    {meals.map(({ meal: m, entries }) => <div key={m.id}>
      <h4 className="sec">{mealName(m, t)}</h4>
      <div className="sect-b" style={{ marginBottom: 10 }}>{mealRows(entries).map(r => {
        const l = r.grp ? r.entries : [r.e], id = r.grp ? r.grp.id : r.e.id, sum = totals(l), has = !!made[id]
        return <div key={id} className="lrow tap" aria-pressed={has} {...tappable(() => flip(id, l))}>
          <span className="lrow-m"><span className="lrow-t">{r.grp ? r.grp.n : r.e.n || t('Quick add')}</span>
            <span className="lrow-s">{has ? t('Copied') : r.grp ? l.map(e => e.n || t('Quick add')).join(', ') : amountText(r.e)}</span></span>
          {!hush && <span className="lrow-v">{fmtNum(Math.round(sum.k))} kcal</span>}
          <span className={'food-tick' + (has ? ' on' : '')} aria-hidden="true"><Icon name={has ? 'check' : 'plus'} /></span>
        </div>
      })}</div>
    </div>)}
  </div>
}
export const openCopy = props => open(close => <CopySheet {...props} close={close} />)

/* ============================ recipes and saved meals ============================ */
function MealRow({ r, onPick }) {
  const sum = totals(r.items), hush = useQuiet()
  return <div className="lrow tap" {...tappable(onPick)}>
    <span className="lrow-m"><span className="lrow-t">{r.n}</span><span className="lrow-s">{r.items.map(x => x.n || t('Quick add')).join(', ')}</span></span>
    {hush ? <Icon name="chevronRight" className="lrow-c" /> : <span className="food-k"><b>{fmtNum(sum.k)}</b><span className="dim small">kcal</span></span>}
  </div>
}

function SavedMealSheet({ id, d, meal, close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [x, setX] = useState(1)
  const [m, setM] = useState(meal)
  const hush = useQuiet()
  const r = savedMeals(S).find(y => y.id === id)
  if (!r) return null
  const sum = totals(r.items)
  const add = () => {
    const gid = uid()
    let n = 0
    update(s => { n = logMeal(s, r, { d, m, x, gid }) })
    ui().openFood(gid)
    close(); toast(t('{0} foods added', n))
  }
  return <>
    <h3>{r.n}</h3>
    <div className="sect-b">{r.items.map(i => <div key={i.id} className="lrow">
      <span className="lrow-m"><span className="lrow-t">{i.n || t('Quick add')}</span><span className="lrow-s">{amountText(i)}</span></span>
      {hush ? <ProteinTag v={i} g={i.g} /> : <span className="lrow-v">{fmtNum(Math.round(i.k))} kcal</span>}</div>)}</div>
    <div className="chips" style={{ margin: '12px 0' }} data-nodrag>
      {[0.5, 1, 1.5, 2].map(v => <button key={v} type="button" className={'chip nocap' + (v === x ? ' on' : '')} onClick={() => setX(v)}>× {fmtNum(v)}</button>)}
    </div>
    <Vals v={{ k: sum.k * x, p: sum.p * x, c: sum.c * x, f: sum.f * x }} />
    <div className="chips" style={{ margin: '12px 0' }} data-nodrag>
      {mealsOf(S).map(y => <button key={y.id} type="button" className={'chip nocap' + (y.id === m ? ' on' : '')} onClick={() => setM(y.id)}>{mealName(y, t)}</button>)}
    </div>
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={add}>{t('Add')}</Button>
      <Button variant="ghost" icon="pencil" onClick={() => { close(); openRecipe({ recipe: r, d, meal: m }) }}>{t('Edit')}</Button>
    </div>
  </>
}

/** A saved meal already in the diary, as a whole: more or less of it, in this meal or another. */
function GroupSheet({ gid, close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const entries = (S.foodLog || []).filter(e => e.grp?.id === gid)
  const [x, setX] = useState(1)
  const [m, setM] = useState(entries[0]?.m)
  if (!entries.length) return null
  const sum = totals(entries), name = entries[0].grp.n
  const again = () => {
    update(s => { const [c] = copyEntries(s, entries, { d: todayISO(), m }); changeGroup(s, c.grp.id, { x, m }) })
    close(); toast(t('{0} copied to today', name))
  }
  return <>
    <h3>{name}</h3>
    <div className="small muted">{t('Portion, compared with the one logged')}</div>
    <div className="chips" style={{ margin: '8px 0 12px' }} data-nodrag>
      {[0.5, 0.75, 1, 1.25, 1.5, 2].map(v => <button key={v} type="button" aria-pressed={v === x} className={'chip nocap' + (v === x ? ' on' : '')} onClick={() => setX(v)}>× {v.toLocaleString(dateLocale())}</button>)}
    </div>
    <Vals v={{ k: sum.k * x, p: sum.p * x, c: sum.c * x, f: sum.f * x }} />
    <div className="chips" style={{ margin: '12px 0' }} data-nodrag>
      {mealsOf(S).map(y => <button key={y.id} type="button" className={'chip nocap' + (y.id === m ? ' on' : '')} onClick={() => setM(y.id)}>{mealName(y, t)}</button>)}
    </div>
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={() => { update(s => changeGroup(s, gid, { x, m })); close() }}>{t('Save')}</Button>
      {entries[0].d !== todayISO() && <Button variant="ghost" icon="copy" onClick={again}>{t('Copy to today')}</Button>}
      <Button variant="danger" icon="trash" onClick={() => confirmSheet({
        title: t('Delete {0}?', name), message: t('Its foods leave the diary. The saved meal stays.'), confirmText: t('Delete'), danger: true,
        onConfirm: () => { update(s => removeGroup(s, gid)); close() }
      })}>{t('Delete')}</Button>
    </div>
  </>
}
export const openGroup = gid => open(close => <GroupSheet gid={gid} close={close} />)

const Vals = ({ v }) => useQuiet() ? null : <div className="food-vals">
  <div><b>{fmtNum(Math.round(v.k))}</b><span>kcal</span></div>
  {[['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, n]) => <div key={k}><b>{fmtNum(Math.round(v[k] * 10) / 10)} g</b><span>{t(n)}</span></div>)}
</div>

// `recipe` is one to edit; `items` starts a new one from what a meal of the diary holds, `seed`
// from a dish changed there.
function RecipeSheet({ recipe, items: start, seed, d, meal, close }) {
  const update = useStore(s => s.update)
  const [r, setR] = useState(() => recipe ? { ...recipe } : { n: '', servings: 1, items: start || [], ...(start ? { kind: 'meal' } : {}), ...seed })
  const set = patch => setR(o => ({ ...o, ...patch }))
  const isMeal = r.kind === 'meal'
  const sum = totals(r.items)
  const per = isMeal ? 1 : r.servings > 0 ? r.servings : 1
  const hush = useQuiet()
  const addItem = item => setR(o => ({ ...o, items: [...o.items, item] }))
  const editItem = i => {
    openPart(i, {
      onItem: next => setR(o => ({ ...o, items: o.items.map(x => x.id === i.id ? { ...next, id: i.id } : x) })),
      onRemove: () => setR(o => ({ ...o, items: o.items.filter(x => x.id !== i.id) })) })
  }
  const save = () => {
    if (!r.n.trim()) { toast(t('Give it a name')); return }
    if (!r.items.length) { toast(t('Add at least one food')); return }
    if (!isMeal && !recipeFood({ id: '', ...r })) { toast(t('Enter what the finished dish weighs')); return }
    let rec
    update(s => { rec = saveRecipe(s, r) })
    close(); toast(t('{0} saved', rec.n))
  }
  return <>
    <h3>{recipe ? (isMeal ? t('Edit this meal') : t('Edit this recipe')) : isMeal && start ? t('Save this meal') : t('New recipe')}</h3>
    <TextField value={r.n} maxLength={60} placeholder={t('Name')} aria-label={t('Name')} onChange={e => set({ n: e.target.value })} />
    {!recipe && <div style={{ marginTop: 10 }}><Segmented value={isMeal ? 'meal' : 'dish'} onChange={v => set({ kind: v === 'meal' ? 'meal' : undefined })}
      options={[{ value: 'meal', label: t('Meal') }, { value: 'dish', label: t('Recipe') }]} /></div>}
    <div className="muted small" style={{ margin: '10px 2px' }}>{isMeal ? t('Its foods are added one by one, to change any of them on the day.') : t('One dish, added by the serving or by weight.')}</div>
    {!isMeal && <div className="sect-b">
      <div className="lrow"><span className="lrow-m"><span className="lrow-t">{t('Servings')}</span></span>
        <NumField className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={t('Servings')} value={r.servings ?? 1} onChange={v => set({ servings: v })} /></div>
      <div className="lrow"><span className="lrow-m"><span className="lrow-t">{t('Weight once cooked')}</span><span className="lrow-s">{t('Optional. Water lost or taken up changes what 100 g contain.')}</span></span>
        <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={t('Weight once cooked')} value={r.weight ?? null} placeholder={String(Math.round(dishWeight({ items: r.items })))} onChange={v => set({ weight: v })} /><span className="dim small">g</span></div>
    </div>}
    <h4 className="sec">{isMeal ? t('Foods') : t('Ingredients')}</h4>
    {r.items.length > 0 && <div className="sect-b">{r.items.map(i => <div key={i.id} className="lrow">
      <span className="lrow-m tap" {...tappable(() => editItem(i))}><span className="lrow-t">{i.n || t('Quick add')}</span><span className="lrow-s">{amountText(i)}{!hush && <> · {fmtNum(Math.round(i.k))} kcal</>}</span></span>
      <button className="iconbtn" aria-label={t('Remove {0}', i.n || t('Quick add'))} onClick={() => set({ items: r.items.filter(x => x.id !== i.id) })}><Icon name="xmark" /></button>
    </div>)}</div>}
    <Button variant="ghost" icon="plus" onClick={() => openFoodPicker({ onItem: addItem })}>{t('Add a food')}</Button>
    {!hush && r.items.length > 0 && <>
      <div className="small muted" style={{ marginTop: 8 }}>{isMeal ? t('In all') : t('Per serving')}</div>
      <Vals v={{ k: sum.k / per, p: sum.p / per, c: sum.c / per, f: sum.f / per }} />
    </>}
    <div className="food-acts">
      <Button variant="primary" icon="check" onClick={save}>{t('Save')}</Button>
      {recipe && <Button variant="danger" icon="trash" onClick={() => confirmSheet({
        title: t('Delete {0}?', recipe.n), message: t('What you logged with it stays in the diary.'), confirmText: t('Delete'), danger: true,
        onConfirm: () => { update(s => removeRecipe(s, recipe.id)); close() }
      })}>{t('Delete')}</Button>}
    </div>
  </>
}
export const openRecipe = props => open(close => <RecipeSheet {...props} close={close} />)
export const openSaveMeal = entries => openRecipe({ items: itemsOf(entries) })
/** A dish as it was eaten, as a recipe of its own: as many servings as were logged, and its weight. */
export const openSaveDish = (e, parts) => openRecipe({
  seed: { n: e.n, servings: e.u === 'serv' ? e.q : 1, items: itemsOf(parts), ...(Math.abs(dishWeight({ items: parts }) - e.g) > 1 && { weight: e.g }) }
})

/* ============================ barcode ============================ */
const PROBLEM = {
  downloading: 'Google is still downloading the scanner to this phone. Try again in a minute, or type the number.',
  failed: 'The camera scanner could not be opened. Type the number instead.',
  denied: 'The browser has no permission to use the camera. Type the number instead.',
}

// One sheet for the whole trip: the camera where the browser can read codes, the number typed
// anywhere, and what became of it. The Android app has already scanned when it opens (`first`).
function ScanSheet({ d, meal, onItem, first, problem: trouble, close }) {
  const [camera, setCamera] = useState(false)
  const [problem, setProblem] = useState(trouble || null)
  const [typed, setTyped] = useState('')
  const [state, setState] = useState(null)   // { code, busy } | { code, missing, name, b } | { code, error }
  const labels = useLabelCamera()
  const video = useRef(null)
  const alive = useRef(true)
  const turn = useRef(0)

  const look = useCallback(async code => {
    const mine = ++turn.current
    setState({ code, busy: true })
    const r = await findByCode(code, { own: ownFoods(useStore.getState().S), pack: loadProducts, online: productOnline })
    // Closed, or another code asked for, while this one was being looked up.
    if (!alive.current || mine !== turn.current) return
    if (r.food) { close(); openAmount({ food: r.food, d, meal, onItem }) } else setState({ code, ...r })
  }, [d, meal, close])

  useEffect(() => {
    alive.current = true
    if (first) look(first)
    else if (!trouble) canScanWeb().then(ok => alive.current && setCamera(ok))
    return () => { alive.current = false }
  }, [])
  const filming = camera && !state && !problem
  useEffect(() => filming ? scanWeb(video.current, look, setProblem) : undefined, [filming, look])

  const submit = e => {
    e.preventDefault()
    const code = asBarcode(typed)
    if (!code) { toast(t('A barcode has 8, 12 or 13 digits')); return }
    look(code)
  }
  const again = () => { setState(null); setTyped(''); close(); openScanner({ d, meal, onItem }) }
  const create = shoot => {
    close()
    openOwnFood({
      shoot,
      seed: { ean: state.code, n: state.name, b: state.b },
      note: isStoreCode(state.code) ? t('The shop prints this code with the weight or price of each packet, so the next one will not be recognised. Look for it by name.') : null,
      onSaved: f => openAmount({ food: f, d, meal, onItem })
    })
  }
  return <>
    <h3>{t('Scan a barcode')}</h3>
    {filming && <div className="scan-v"><video ref={video} muted playsInline /><i /></div>}
    {problem && !state && <div className="muted small" style={{ marginBottom: 12 }}>{t(PROBLEM[problem])}</div>}
    {state?.busy ? <div className="muted" role="status" style={{ padding: '18px 2px' }}>{t('Looking up {0}…', state.code)}</div>
      : state ? <>
        <div role="status" style={{ margin: '4px 0 14px' }}><b>{state.name || state.code}</b>
          <div className="muted small">
            {state.missing ? (state.name ? t('Open Food Facts lists it without usable values. Copy them from the label.') : t('It is not in the catalogue or in Open Food Facts.'))
              : state.error === 'busy' ? t('Too many searches in a minute. Wait a moment.')
                : t('It is not in the catalogue on this device, and Open Food Facts cannot be reached.')}
            {!validCode(state.code) && ' ' + t('The number does not look right: check the digits.')}
          </div></div>
        <div className="food-acts">
          {labels && <Button variant="primary" icon="camera" onClick={() => create(true)}>{t('Photograph the label')}</Button>}
          <Button variant={labels ? 'tinted' : 'primary'} icon="plus" onClick={() => create(false)}>{labels ? t('Type the values') : t('Create it from the label')}</Button>
          {state.error && <Button icon="reset" onClick={() => look(state.code)}>{t('Try again')}</Button>}
          <Button variant="ghost" icon="barcode" onClick={again}>{t('Another code')}</Button>
        </div>
      </> : <form className="scan-in" onSubmit={submit}>
        <TextField value={typed} inputMode="numeric" autoComplete="off" maxLength={17} placeholder={t('Or type the number')} aria-label={t('Barcode number')} onChange={e => setTyped(e.target.value)} />
        <Button variant="tinted" type="submit">{t('Search')}</Button>
      </form>}
  </>
}

export async function openScanner({ d, meal, onItem }) {
  const r = await scanNative()
  if (r && !r.code && !r.problem) return   // backed out of Google's scanner
  open(close => <ScanSheet d={d} meal={meal} onItem={onItem} first={r?.code} problem={r?.problem} close={close} />)
}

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

// Why the expenditure cannot be learned yet (lib/expenditure.js).
const WHY = {
  days: 'It will be adjusted with your own data: {0} complete days so far, it takes {1} with few gaps.',
  weight: 'It will be adjusted with your own data once you weigh in at least once a week.',
  odd: 'Your diary and your weight do not match: some food is probably not being logged.',
  break: 'It is not adjusted with your own data during a diet break nor the week after: water moves the scale.',
}
// What a day of that type gets in the user's week, or null if the week has none.
function weekExample(S, type) {
  const today = todayISO()
  // An ordinary week: a diet break running now would mix its days in.
  S = { ...S, nutrition: { ...S.nutrition, breaks: null, breakDeload: null } }
  for (let i = 0; i < 7; i++) {
    const T = dayTargets(S, shiftDay(mondayOf(today), i), today)
    if (T?.type === type) return T
  }
  return null
}

function GoalSheet({ close }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [n, setN] = useState(() => ({ sex: S.body === 'female' ? 'female' : 'male', activity: 'low', goal: 'keep', ...(S.nutrition || {}) }))
  const set = patch => setN(o => ({ ...o, ...patch }))
  const kg = latestKg(S)
  const def = GOAL_DEFAULTS[n.goal]
  const T = targets({ ...S, nutrition: n })
  const days = n.split > 0 ? ['train', 'rest'].map(type => weekExample({ ...S, nutrition: n }, type)) : []
  const own = measured({ ...S, nutrition: n })
  const pr = profileOf({ ...S, nutrition: n }), bmi = pr && bmiOf(pr)
  // What the goal takes off or adds to the expenditure; a figure typed by hand says it by itself.
  const gap = T?.tdee && !(n.kcalOverride > 0) ? Math.round((T.k - T.tdee) / 10) * 10 : 0
  const meals = mealsOf({ nutrition: n })
  const hush = n.quiet === true   // the switch above, not yet saved
  const setMeal = (id, patch) => set({ meals: meals.map(m => m.id === id ? { ...m, ...patch } : m) })
  const num = (label, key, unit, props = {}) => <div className="lrow">
    <span className="lrow-m"><span className="lrow-t">{label}</span></span>
    <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={n[key] ?? null} onChange={v => set({ [key]: v })} {...props} />
    {unit && <span className="dim small">{unit}</span>}
  </div>
  const save = () => {
    const out = {}
    for (const [k, v] of Object.entries(n)) if (v != null && v !== '') out[k] = v
    if (out.meals) out.meals = out.meals.map(m => m.n?.trim() ? { ...m, n: m.n.trim() } : { id: m.id, ...(m.pct > 0 ? { pct: m.pct } : {}) }).filter(m => m.n || MEAL_NAME[m.id])
    if (out.meals && !out.meals.length) delete out.meals
    // A learned expenditure belongs to the life it was measured in; a new goal's first week is water.
    const was = S.nutrition || {}
    if (['burn', 'effort', 'activity', 'sex', 'birthYear', 'heightCm'].some(k => was[k] !== out[k])) delete out.learned
    if (S.nutrition && (was.goal || 'keep') !== out.goal) out.since = todayISO()
    // The breaks have their own sheet, opened over this one, and save on their own.
    for (const k of BREAK_KEYS) if (was[k] != null) out[k] = was[k]; else delete out[k]
    // Those still to come were for the diet that is being left.
    if (out.goal !== 'lose' && out.breaks) out.breaks = out.breaks.filter(b => b.from <= todayISO())
    update(s => { s.nutrition = out })
    close()
  }
  return <>
    <h3>{t('Nutrition targets')}</h3>
    <div className="sect-b"><div className="lrow">
      <span className="lrow-m"><span className="lrow-t">{t('Mode without figures')} <Why topic="wellbeing" /></span><span className="lrow-s">{t(QUIET_SAYS)}</span></span>
      <Switch checked={hush} aria-label={t('Mode without figures')} onChange={v => set({ quiet: v || null })} /></div></div>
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
    <h4 className="sec">{t('Activity')} <Why topic={n.burn === 'tracked' ? 'steps' : 'energy'} /></h4>
    <Segmented value={n.burn === 'tracked' ? 'tracked' : 'level'} onChange={v => set({ burn: v === 'tracked' ? v : null })} options={[
      { value: 'level', label: t('A fixed level') }, { value: 'tracked', label: t('Steps and training') }]} />
    {n.burn === 'tracked' ? <>
      <div className="small muted" style={{ margin: '8px 2px' }}>{t('An inactive day, plus the steps you write down and the weight sessions you log. How hard are your sessions?')}</div>
      <Segmented value={n.effort || 'moderate'} onChange={effort => set({ effort })} options={[
        { value: 'light', label: t('Gentle') }, { value: 'moderate', label: t('Normal') }, { value: 'hard', label: t('Intense') }]} />
    </> : <div className="sect-b" style={{ marginTop: 10 }}>{ACTIVITY.map(a => <div key={a} className="lrow tap" {...tappable(() => set({ activity: a }))} aria-pressed={n.activity === a}>
      <span className="lrow-m"><span className="lrow-t">{t(ACT[a][0])}</span><span className="lrow-s">{t(ACT[a][1])}</span></span>
      {n.activity === a && <Icon name="check" className="accent" />}
    </div>)}</div>}
    <h4 className="sec">{t('Goal')} <Why topic={n.goal === 'lose' ? 'loss' : n.goal === 'gain' ? 'gain' : 'phase'} /></h4>
    <Segmented value={n.goal} onChange={goal => set({ goal, rate: null, proteinPerKg: null })} options={[
      { value: 'lose', label: t('Lose fat') }, { value: 'keep', label: t('Maintain') }, { value: 'gain', label: t('Gain muscle') }]} />
    {n.goal === 'lose' && S.nutrition?.goal === 'lose' && <div className="sect-b" style={{ marginTop: 10 }}><div className="lrow tap" {...tappable(openBreaks)}>
      <span className="lrow-m"><span className="lrow-t">{t('Diet breaks')}</span><span className="lrow-s">{breakSays(S)}</span></span><Icon name="chevronRight" className="lrow-c" /></div></div>}
    {hush ? <div className="small muted" style={{ margin: '8px 2px' }}>{t('The app keeps working out your targets inside. Here you only pick the direction.')}</div> : <>
    {n.goal !== 'keep' && <div className="food-sl"><div className="row between small"><span>{t('Pace')}</span>
      <b>{t('{0} % of body weight a week', fmt2(n.rate || def.rate))}</b></div>
      <Slider value={n.rate || def.rate} min={def.min} max={def.max} step={0.05} onChange={v => set({ rate: Math.round(v * 100) / 100 })} />
      {gap !== 0 && <div className="small muted">{t(gap < 0 ? 'A deficit of about {0} kcal a day.' : 'A surplus of about {0} kcal a day.', fmtNum(Math.abs(gap)))}
        {gap < -500 && bmi < BMI_ADJUST && ' ' + t('Above 500, gaining muscle is unlikely: keep the protein high or slow down.')}</div>}</div>}
    <div className="food-sl"><div className="row between small"><span>{t('Protein')} <Why topic="protein" /></span><b>{fmtNum(n.proteinPerKg || def.protein)} g/kg</b></div>
      <Slider value={n.proteinPerKg || def.protein} min={PROTEIN_RANGE[0]} max={PROTEIN_RANGE[1]} step={0.1} onChange={v => set({ proteinPerKg: Math.round(v * 10) / 10 })} /></div>
    <div className="food-sl"><div className="row between small"><span>{t('Fat')} <Why topic="fat" /></span><b>{fmtNum(n.fatPerKg || DEFAULT_FAT)} g/kg</b></div>
      <Slider value={n.fatPerKg || DEFAULT_FAT} min={FAT_RANGE[0]} max={FAT_RANGE[1]} step={0.1} onChange={v => set({ fatPerKg: Math.round(v * 10) / 10 })} /></div>
    {(bmi >= BMI_ADJUST || n.perKgOf === 'adjusted') && <div className="food-sl" data-testid="per-kg-of">
      <div className="small" style={{ marginBottom: 6 }}>{t('Protein and fat per kg of')} <Why topic="adjusted" /></div>
      <Segmented value={n.perKgOf || 'weight'} onChange={v => set({ perKgOf: v === 'adjusted' ? v : null })} options={[
        { value: 'weight', label: t('Body weight') }, { value: 'adjusted', label: t('Adjusted weight') }]} />
      <div className="small muted" style={{ margin: '8px 2px' }}>{t('Your weight is high for your height: per kg of body weight, protein and fat come out higher than you need. The adjusted weight is {0} kg.', fmtNum(Math.round(macroKg({ ...S, nutrition: { ...n, perKgOf: 'adjusted' } }))))}</div>
    </div>}
    <div className="sect-b" style={{ marginTop: 10 }}>{num(t('Set the calories by hand'), 'kcalOverride', 'kcal', { decimal: false, placeholder: T && !n.kcalOverride ? String(T.k) : '' })}</div>

    {n.burn !== 'tracked' && <>
    <h4 className="sec">{t('Training and rest days')} <Why topic="carbs" /></h4>
    <Segmented value={n.split || 0} onChange={split => set({ split: split || null })} options={SPLITS.map((v, i) => ({ value: v, label: [t('All the same'), t('Some difference'), t('More difference')][i] }))} />
    <div className="small muted" style={{ margin: '8px 2px' }}>
      {days.every(Boolean) && days.length ? t('Training day: {0} kcal and {1} g of carbs. Rest day: {2} kcal and {3} g. The week adds up to the same.', fmtNum(days[0].k), days[0].c, fmtNum(days[1].k), days[1].c)
        : t('More carbohydrate when you train and less when you rest, following your plan. The week adds up to the same.')}</div>
    </>}
    </>}

    {hush ? (T ? T.notes.filter(k => k !== 'noCarbs').map(k => <div key={k} className="small" style={{ margin: '8px 2px', color: 'var(--orange)' }}>{noteText(k)}</div>)
      : <div className="muted small" style={{ margin: '8px 2px' }}>{t('Fill in your year of birth, height and weight to know whether your protein is enough.')}</div>)
    : <><div className="card" style={{ marginTop: 14 }}>
      {T ? <>
        <div className="food-vals" style={{ margin: 0 }}>
          <div><b>{fmtNum(T.k)}</b><span>kcal</span></div>
          <div><b>{T.p == null ? '–' : T.p + ' g'}</b><span>{t('Protein')}</span></div>
          <div><b>{T.c == null ? '–' : T.c + ' g'}</b><span>{t('Carbs')}</span></div>
          <div><b>{T.f == null ? '–' : T.f + ' g'}</b><span>{t('Fat')}</span></div>
        </div>
        {T.tdee && <div className="small muted" style={{ marginTop: 8 }}>{n.learned ? t('Expenditure learned from your data on {0}: {1} kcal a day.', fmtDate(n.learned.at, true), fmtNum(T.tdee)) : t('Estimated expenditure: {0} kcal a day.', fmtNum(T.tdee))}
          {!own.ok && WHY[own.why] && ' ' + t(WHY[own.why], own.logged, MIN_DAYS)}</div>}
        {n.learned && <Button size="sm" variant="ghost" icon="reset" onClick={() => set({ learned: null })}>{t('Back to the formula')}</Button>}
        {T.notes.map(k => <div key={k} className="small" style={{ marginTop: 8, color: 'var(--orange)' }}>{noteText(k)}</div>)}
      </> : <div className="muted small">{t('Fill in your year of birth, height and weight, or set the calories by hand.')}</div>}
    </div>
    <div className="small dim" style={{ margin: '8px 0' }}>{n.burn === 'tracked' ? t('An estimate to start from, not medical advice. The figure above is an average day; each day has its own.') : t('An estimate to start from, not medical advice. Training is already counted in the activity level.')}</div></>}

    <h4 className="sec">{t('Meals')} <Why topic="meals" /></h4>
    <div className="sect-b">{meals.map(m => <div key={m.id} className="lrow">
      <TextField className="food-meal" value={m.n ?? ''} maxLength={24} placeholder={t(MEAL_NAME[m.id] || 'Name')} aria-label={t('Meal name')} onChange={e => setMeal(m.id, { n: e.target.value })} />
      {!hush && <><NumField nullable decimal={false} className="timef" style={{ width: 64, textAlign: 'right' }} aria-label={t('Share of the day, %')} value={m.pct ?? null} placeholder="–" onChange={v => setMeal(m.id, { pct: v > 0 ? Math.min(100, v) : undefined })} /><span className="dim small">%</span></>}
      {meals.length > 1 && <button className="iconbtn" aria-label={t('Delete')} onClick={() => set({ meals: meals.filter(x => x.id !== m.id) })}><Icon name="trash" /></button>}
    </div>)}</div>
    {meals.length < 8 && <Button variant="ghost" icon="plus" onClick={() => set({ meals: [...meals, { id: uid(), n: '' }] })}>{t('Add a meal')}</Button>}
    {!hush && <div className="small muted" style={{ margin: '8px 2px' }}>{t('With a % a meal shows its part of the day. Optional.')}</div>}
    <h4 className="sec">{t('Water')} <Why topic="water" /></h4>
    <div className="sect-b" style={{ marginBottom: 14 }}>{num(t('Drink a day'), 'waterMl', 'ml', { decimal: false, placeholder: String(waterGoal({ body: n.sex })) })}</div>
    <div className="small muted" style={{ margin: '-6px 2px 14px' }}>{t('0 hides the water.')}</div>
    <Button variant="primary" icon="check" onClick={save}>{t('Save')}</Button>
  </>
}
const fmt2 = n => (Math.round(n * 100) / 100).toLocaleString(getLang())
export const openGoals = () => open(close => <GoalSheet close={close} />)
