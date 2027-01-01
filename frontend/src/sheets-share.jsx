import { useEffect, useRef, useState } from 'react'
import Icon from './components/Icon.jsx'
import { Button, Section } from './components/ui.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { t, exerciseNameFor } from './lib/i18n.js'
import { nav } from './lib/nav.js'
import { MOBILE, shareExport } from './lib/mobile.js'
import { todayISO } from './lib/format.js'
import { exLine } from './lib/history.js'
import { exOr } from './lib/exercises.js'
import { fileSlug } from './lib/file-slug.js'
import { buildPlanBundle } from './lib/plan-share.js'
import { buildExerciseBundle, exerciseHere, mergeExercise } from './lib/exercise-share.js'
import { buildFoodBundle, foodFileName, foodNews, mergeFood } from './lib/food-share.js'
import { isOn } from './lib/modules.js'
import { watchOpenFile } from './lib/open-file.js'
import { readShared } from './lib/shared-file.js'
import { tappable } from './lib/use-sheet-keyboard.js'
import { addToRoutineSheet, exerciseDetailSheet, planImportSheet } from './sheets.jsx'

// Files sent from one HipertroFit to another: recipes and foods (lib/food-share.js) and an
// exercise (lib/exercise-share.js) here, the plan in sheets.jsx. Any kind is opened by the same openShared, picked by hand or from another app.

const toast = m => useUI.getState().toast(m)

/** Out through the phone's share sheet, or as a download. */
async function sendFile(bundle, name) {
  const json = JSON.stringify(bundle, null, 2)
  if (MOBILE) {
    try { await shareExport(json, name) } catch (e) {
      // Closing the share sheet is no failure. Anything else is told: Android's plugin refuses until the
      // app restarts when its last share never came back (sent to this same app, for one).
      if (!/cancel/i.test(e?.message || '')) toast(t('It could not be shared. Close the app completely and try again.'))
    }
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; a.click()
  URL.revokeObjectURL(a.href)
  toast(t('File saved — send it to a friend'))
}
/** Share some recipes or own foods: { recipes: [id], foods: [id] }. */
export const shareFood = ids => shareFoodBundle(buildFoodBundle(useStore.getState().S, ids))
/** Any bundle of lib/food-share.js. */
export const shareFoodBundle = b => sendFile(b, foodFileName(b))

/** Every routine with its week. */
export function sharePlan() {
  const { S, user } = useStore.getState()
  return sendFile(buildPlanBundle(S, user?.name ? t('{0}’s plan', user.name) : ''), `hipertrofit-plan-${todayISO()}.json`)
}
/** Some routines (by id), without the week. */
export const shareRoutines = (ids, name) =>
  sendFile(buildPlanBundle(useStore.getState().S, name, ids), `hipertrofit-plan-${fileSlug(name) || todayISO()}.json`)
/** An exercise and, from a routine, how it is set up there (`entry`). */
export const shareExercise = (ex, entry) =>
  sendFile(buildExerciseBundle(useStore.getState().S, ex.id, entry), `hipertrofit-exercise-${fileSlug(exerciseNameFor(ex)) || todayISO()}.json`)

/** Shows what a file brings, to add it or not. False (with a notice) if it is none of ours. */
export function openShared(text) {
  try {
    const { kind, bundle } = readShared(text)
    if (kind === 'plan') planImportSheet(bundle)
    else useUI.getState().openSheet(close => kind === 'food' ? <FoodImport bundle={bundle} close={close} /> : <ExerciseImport bundle={bundle} close={close} />)
    return true
  } catch (e) { toast(t('Import failed: {0}', e.message)); return false }
}

/** A button that picks a file by hand. */
export function PickShared({ children, onOpened }) {
  const ref = useRef(null)
  const pick = ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return
    f.text().then(text => { if (openShared(text)) onOpened?.() }, () => toast(t('The file could not be read')))
  }
  return <>
    <Button variant="ghost" icon="folder" onClick={() => ref.current?.click()}>{children}</Button>
    <input ref={ref} type="file" accept="application/json,.json" onChange={pick} hidden />
  </>
}

/* ============================ recipes and foods: in ============================ */
function FoodImport({ bundle, close }) {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const { recipes, foods } = foodNews(S, bundle)
  const fresh = [...recipes, ...foods].filter(x => !x.have).length, shown = isOn(S, 'nutrition')
  const add = () => {
    update(s => { mergeFood(s, bundle) })
    close(); toast(t('Added to your recipes and foods'))
    if (shown) nav('/nutrition')
  }
  const list = (title, l, sub) => l.length > 0 && <Section title={title}>
    {l.map((x, i) => <div key={i} className="lrow"><span className="lrow-m">
      <span className="lrow-t">{x.n}</span>
      <span className="lrow-s">{[x.have && t('You already have it'), sub(x)].filter(Boolean).join(' · ')}</span>
    </span></div>)}
  </Section>
  return <div data-testid="food-import">
    <h3>{t('Recipes and foods for you')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{t('They are added to yours: nothing you already have is changed.')}</div>
    {list(t('Recipes'), recipes, r => r.items.map(i => i.n || t('Quick add')).join(', '))}
    {list(t('Own foods'), foods, f => f.b)}
    {bundle.dropped > 0 && <div className="small" style={{ color: 'var(--yellow)', marginBottom: 14 }}>{t('Could not be read and left out: {0}', bundle.dropped)}</div>}
    {!shown && <div className="muted small" style={{ marginBottom: 14 }}>{t('Nutrition is hidden: show it in Settings to see them.')}</div>}
    {fresh > 0
      ? <><Button variant="primary" icon="plus" onClick={add}>{t('Add to mine')}</Button><div style={{ height: 8 }} />
        <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button></>
      : <Button onClick={close}>{t('Close')}</Button>}
  </div>
}

/* ============================ an exercise: in ============================ */
function ExerciseImport({ bundle, close }) {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const here = exerciseHere(S, bundle), ex = here || bundle.custom, shown = isOn(S, 'training')
  const add = () => { let id; update(s => { id = mergeExercise(s, bundle) }); close(); return exOr(id) }
  return <div data-testid="exercise-import">
    <h3 className="capitalize">{exerciseNameFor(ex)}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{here ? t('You already have this exercise.') : t('It is added to your own exercises: nothing you already have is changed.')}</div>
    {bundle.cfg && <div className="small" style={{ marginBottom: 14 }}>{t('Set up as: {0}', exLine({ ...bundle.cfg, id: bundle.id }, S.unit))}{bundle.cfg.note && <div className="dim">{bundle.cfg.note}</div>}</div>}
    {!shown && <div className="muted small" style={{ marginBottom: 14 }}>{t('Training is hidden: show it in Settings to see them.')}</div>}
    <div className="food-acts">
      {shown && <Button variant="primary" icon="plus" onClick={() => addToRoutineSheet(add(), bundle.cfg ? { cfg: bundle.cfg } : undefined)}>{t('Add to a routine')}</Button>}
      {here ? shown && <Button icon="info" onClick={() => { close(); exerciseDetailSheet(here) }}>{t('See the exercise')}</Button>
        : <Button icon="plus" onClick={() => { add(); toast(t('Added to your exercises')) }}>{t('Only add it to my exercises')}</Button>}
      <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
    </div>
  </div>
}

/* ============================ recipes and foods: out ============================ */
function FoodTools({ close }) {
  const S = useStore(s => s.S)
  const recipes = S.recipes || [], foods = S.myFoods || []
  const [off, setOff] = useState(() => new Set())   // what was unticked: everything goes unless told not to
  const flip = id => setOff(o => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n })
  const on = l => l.filter(x => !off.has(x.id)).map(x => x.id)
  const all = [...recipes, ...foods], some = on(all).length
  const list = (title, l) => l.length > 0 && <Section title={title}>
    {l.map(x => <div key={x.id} className="lrow tap" {...tappable(() => flip(x.id))} role="checkbox" aria-checked={!off.has(x.id)}>
      <span className="lrow-m"><span className="lrow-t">{x.n}</span>{x.b && <span className="lrow-s">{x.b}</span>}</span>
      {!off.has(x.id) && <Icon name="check" className="lrow-k" />}
    </div>)}
  </Section>
  return <div data-testid="food-tools">
    <h3>{t('Share recipes and foods')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{all.length
      ? t('A small file with the ones ticked, for another HipertroFit. Nothing of your diary goes in it.')
      : t('You have no recipes or foods of your own yet.')}</div>
    {all.length > 1 && <Button size="sm" className="food-btn" style={{ marginBottom: 12 }} onClick={() => setOff(new Set(some ? all.map(x => x.id) : []))}>{some ? t('Untick all') : t('Tick all')}</Button>}
    {list(t('Recipes'), recipes)}
    {list(t('Own foods'), foods)}
    {all.length > 0 && <Button variant="primary" icon="upload" disabled={!some} onClick={async () => { await shareFood({ recipes: on(recipes), foods: on(foods) }); close() }}>{t('Share')}</Button>}
    <h4 className="sec">{t('Were you sent a file?')}</h4>
    <PickShared onOpened={close}>{t('Open the file')}</PickShared>
  </div>
}
export const openFoodTools = () => useUI.getState().openSheet(close => <FoodTools close={close} />)

/* ============================ opened from another app ============================ */
const TROUBLE = { 'too-big': 'The file is too big', unreadable: 'The file could not be read' }
/** Mounted once the user's data is loaded, so a file that started the app waits for it. */
export function OpenFileWatcher() {
  useEffect(() => {
    let stop = null, gone = false
    watchOpenFile(r => r.error ? toast(t(TROUBLE[r.error] || TROUBLE.unreadable)) : openShared(r.text))
      .then(fn => { if (gone) fn(); else stop = fn })
    return () => { gone = true; stop?.() }
  }, [])
  return null
}
