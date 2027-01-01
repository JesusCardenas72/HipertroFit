import { Button } from './components/ui.jsx'
import { confirmSheet } from './sheets.jsx'
import { useStore } from './store/useStore.js'
import { shareFoodBundle } from './sheets-share.jsx'
import { diaryBundle } from './lib/food-share.js'
import { useUI } from './store/useUI.js'
import { t } from './lib/i18n.js'
import { countIn, inside, lookUp, moveTo, pasteAt, recipeBehind, removeAt, saveToRecipe } from './lib/food-move.js'

// What opens when something of the diary is held and let go (components/FoodDrag.jsx): share, copy,
// cut, paste and delete; and the question, once a recipe has gained or lost a food there, of whether the
// recipe itself should too. What is copied or cut is useUI's `foodClip`, and lasts from day to day.

const ui = () => useUI.getState()
const state = () => useStore.getState().S
const update = f => useStore.getState().update(f)
const nameOf = what => what?.n || t('Quick add')

/** Each of these recipes of the diary that comes from one of the user's: save in it what it has now? */
export function askToSave(rids) {
  const S = state(), seen = new Set()
  const list = rids.flatMap(rid => {
    const r = recipeBehind(S, rid)
    if (!r || seen.has(r.id)) return []
    seen.add(r.id)
    return [{ rid, n: r.n }]
  })
  if (!list.length) return
  const save = l => {
    update(s => { for (const x of l) saveToRecipe(s, x.rid) })
    ui().toast(l.length > 1 ? t('Recipes saved') : t('{0} saved', l[0].n))
  }
  if (list.length === 1) {
    confirmSheet({ title: t('Save the changes in the recipe?'), message: t('{0} has changed in the diary. You can leave it that way for this day only.', list[0].n),
      confirmText: t('Save in the recipe'), cancelText: t('This day only'), onConfirm: () => save(list) })
    return
  }
  ui().openSheet(close => {
    const go = l => () => { close(); save(l) }
    return <div style={{ textAlign: 'center', padding: '4px 0' }}>
      <h3 style={{ marginBottom: 8 }}>{t('Save the changes in the recipes?')}</h3>
      <div className="muted" style={{ marginBottom: 18, lineHeight: 1.5 }}>{t('{0} and {1} have changed in the diary. You can leave them that way for this day only.', list[0].n, list[1].n)}</div>
      <div className="food-acts">
        <Button variant="primary" onClick={go(list)}>{t('Save in both')}</Button>
        {list.map(x => <Button key={x.rid} onClick={go([x])}>{t('Only in {0}', x.n)}</Button>)}
        <Button variant="ghost" className="dim" onClick={close}>{t('This day only')}</Button>
      </div>
    </div>
  }, { kind: 'center' })
}

function paste(to) {
  const clip = ui().foodClip
  if (!clip) return
  let r
  // What was cut moves; if it is no longer there, what was kept of it is put back.
  update(s => { r = clip.cut && lookUp(s, clip.what.key) ? moveTo(s, clip.what.key, to) : pasteAt(s, clip.what, to) })
  if (clip.cut) useUI.setState({ foodClip: null })
  if (to.rid) ui().openFood(to.rid)
  if (r?.changed.length) askToSave(r.changed)
}

function remove(what) {
  const rid = inside(what.key), n = nameOf(what)
  const go = () => {
    let left
    update(s => { left = removeAt(s, what.key) })
    ui().toast(t('{0} removed', n))
    if (left) askToSave([left])
  }
  if (what.kind === 'recipe') confirmSheet({ title: t('Delete {0}?', n), message: t('It leaves the diary. The recipe stays.'), confirmText: t('Delete'), danger: true, onConfirm: go })
  else if (rid && countIn(state(), rid) === 1) confirmSheet({ title: t('Delete {0}?', n), message: t('It is the last food in it, so it leaves the diary.'), confirmText: t('Delete'), danger: true, onConfirm: go })
  else go()
}

function FoodMenu({ id, close }) {
  const S = useStore(s => s.S), clip = useUI(s => s.foodClip)
  const what = lookUp(S, id)
  if (!what) return null
  const rid = inside(id), food = clip?.what.kind === 'food'
  const go = f => () => { close(); f() }
  const take = cut => go(() => {
    useUI.setState({ foodClip: { cut, what } })
    ui().toast(t(cut ? '{0} cut: paste it where you want it' : '{0} copied: paste it where you want it', nameOf(what)))
  })
  // After a food of a recipe: in the recipe, or after the whole of it when what is pasted is another.
  const below = rid && food ? { rid, after: id } : { d: what.d, m: what.m, after: rid || id }
  return <>
    <h3>{nameOf(what)}</h3>
    <div className="food-acts">
      <Button icon="upload" onClick={go(() => shareFoodBundle(diaryBundle(S, id)))}>{t('Share')}</Button>
      <Button icon="copy" onClick={take(false)}>{t('Copy')}</Button>
      <Button icon="scissors" onClick={take(true)}>{t('Cut')}</Button>
      {clip && food && what.kind === 'recipe' && clip.what.key !== id && <Button icon="clipboard" onClick={go(() => paste({ rid: id }))}>{t('Paste {0} in this recipe', nameOf(clip.what))}</Button>}
      <Button icon="clipboard" disabled={!clip} onClick={go(() => paste(below))}>{clip ? t('Paste {0} below', nameOf(clip.what)) : t('Paste')}</Button>
      <Button variant="danger" icon="trash" onClick={go(() => remove(what))}>{t('Delete')}</Button>
    </div>
  </>
}
export const openFoodMenu = id => ui().openSheet(close => <FoodMenu id={id} close={close} />)

/** At the end of each meal while there is something to paste: an empty one has nothing to hold. */
export function PasteHere({ d, meal }) {
  const clip = useUI(s => s.foodClip)
  if (!clip) return null
  return <div className="row food-paste">
    <Button size="sm" variant="tinted" icon="clipboard" onClick={() => paste({ d, m: meal })}>{t('Paste {0} here', nameOf(clip.what))}</Button>
    <Button size="sm" variant="ghost" icon="xmark" aria-label={t('Stop pasting')} onClick={() => useUI.setState({ foodClip: null })} />
  </div>
}
