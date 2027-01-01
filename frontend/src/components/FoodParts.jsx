import { useRef, useState } from 'react'
import { foodRow } from './FoodDrag.jsx'
import Icon from './Icon.jsx'
import { Button, Stepper } from './ui.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
import { t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { portionLabel } from '../lib/food-portions.js'
import { totals } from '../lib/food-log.js'
import { addPart, addToGroup, edited, nextAmount, partsOf, removeGroup, replaceEntry, replacePart, takeOut, withAmount } from '../lib/food-parts.js'
import { partKey } from '../lib/food-move.js'
import { ProteinTag, amountText, macroLine, useQuiet, openEntry, openFoodPicker, openGroup, openPart, openSaveDish, openSaveMeal } from '../sheets-food.jsx'

// A recipe in the diary: one row that opens to show what it is made of, where every
// food can be changed on the spot (lib/food-parts.js). Only that day's record changes. Held, any of
// them is moved or opens its menu (FoodDrag.jsx).

/** Cut and not pasted yet: it stays where it is, faded. */
const useCut = key => useUI(s => !!s.foodClip?.cut && s.foodClip.what.key === key) ? ' food-cut' : ''

const MACROS = [['p', 4, 'var(--blue)'], ['c', 4, 'var(--orange)'], ['f', 9, 'var(--purple)']]

// Where the energy comes from, in the colours the macros have everywhere else. `of` makes the bar
// as long as this food's part of the whole.
function EnergyBar({ v, of }) {
  const all = MACROS.reduce((a, [m, k]) => a + (v[m] || 0) * k, 0)
  const width = of > 0 ? Math.min(100, (v.k || 0) / of * 100) : 100
  return <div className="food-en" aria-hidden="true"><div style={{ width: width + '%' }}>
    {all > 0 ? MACROS.map(([m, k, color]) => <i key={m} style={{ width: (v[m] || 0) * k / all * 100 + '%', background: color }} />)
      : <i style={{ width: '100%', background: 'var(--label-3)' }} />}
  </div></div>
}

/** A food of the diary on its own: tap to change it. */
export function FoodRow({ e }) {
  const hush = useQuiet(), cut = useCut(e.id)
  return <div className={'food-e' + cut} {...foodRow('food', e.id, e.m)} {...tappable(() => openEntry(e))}>
    <span className="grow"><span className="food-n">{e.n || t('Quick add')}</span>
      <span className="small muted">{[e.b, amountText(e)].filter(Boolean).join(' · ')}</span></span>
    {hush ? <ProteinTag v={e} g={e.g} /> : <span className="food-k"><b>{fmtNum(Math.round(e.k))}</b><span className="dim small">{macroLine(e)}</span></span>}
  </div>
}

// One food inside: name and what it brings, and its amount to change without leaving the row.
function Part({ id, meal, item, whole, onChange, onOpen, onSwap, onRemove }) {
  const name = item.n || t('Quick add'), hush = useQuiet(), cut = useCut(id)
  // What the food was before this run of changes, for as long as nothing else has touched it.
  const run = useRef(null)
  const [blank, setBlank] = useState(false)   // the field emptied to type another number
  const amount = q => {
    setBlank(!(q > 0))
    if (!(q > 0)) return
    const r = run.current
    const base = r && r.q === item.q && r.u === item.u && r.src === item.src ? r.base : item
    run.current = { base, q, u: item.u, src: item.src }
    onChange(withAmount(base, q))
  }
  // A portion gives amounts like 33.33 g: a decimal is enough, except for what is being typed.
  const shown = run.current?.q === item.q || (item.u && item.u !== 'g') ? item.q : Math.round(item.q * 10) / 10 || item.q
  const share = whole > 0 ? Math.round(item.k / whole * 100) : null
  return <li className={'food-part' + cut} {...foodRow('part', id, meal)}>
    <div className="food-part-h" {...tappable(onOpen)}>
      <span className="grow"><span className="food-n">{name}</span>{!hush && <span className="small muted">{macroLine(item)}</span>}</span>
      {hush ? <ProteinTag v={item} g={item.g} /> : <span className="food-k"><span><b>{fmtNum(Math.round(item.k))}</b><span className="dim small"> kcal</span></span>
        {share != null && <span className="dim small">{share} %</span>}</span>}
    </div>
    {!hush && <EnergyBar v={item} of={whole} />}
    <div className="food-part-a" role="group" aria-label={name}>
      {item.q > 0 ? <span className="food-part-q" onBlur={() => setBlank(false)}>
        <Stepper value={blank ? 0 : shown} ladder={(q, dir) => nextAmount(q, item.u, dir)} onChange={amount} />
        <span className="small muted">{!item.u || item.u === 'g' ? 'g' : <>{portionLabel(item.u, t)}<br />{fmtNum(item.g)} g</>}</span>
      </span> : <span className="small muted food-part-q">{t('Quick add')}</span>}
      <button type="button" className="iconbtn" aria-label={t('Change {0} for another food', name)} title={t('Change {0} for another food', name)} onClick={onSwap}><Icon name="swap" /></button>
      <button type="button" className="iconbtn" aria-label={t('Remove {0}', name)} title={t('Remove {0}', name)} onClick={onRemove}><Icon name="trash" /></button>
    </div>
  </li>
}

// The row and what unfolds under it, for a dish (`e`) and for one logged food by food (`grp`,
// `entries`).
function Unfold({ id, meal, name, sub, sum, weight, changed, count, children }) {
  const open = useUI(s => !!s.foodOpen[id]), hush = useQuiet(), cut = useCut(id)
  const toggle = () => useUI.getState().openFood(id, !open)
  return <div className={'food-cx' + (open ? ' open' : '') + cut} {...foodRow('recipe', id, meal, open)}>
    <div className="food-e" aria-expanded={open} aria-controls={'food-in-' + id} {...tappable(toggle)}>
      <span className="food-cx-i" aria-hidden="true"><Icon name="chevronDown" /></span>
      <span className="grow"><span className="food-n">{name}{changed && <span className="food-ed">{t('Changed')}</span>}</span>
        <span className="small muted">{[t(count === 1 ? '{0} food' : '{0} foods', count), sub].filter(Boolean).join(' · ')}</span>
        {!hush && <><EnergyBar v={sum} /><span className="small muted">{macroLine(sum)}</span></>}</span>
      {hush ? <ProteinTag v={sum} g={weight} /> : <span className="food-k"><b>{fmtNum(Math.round(sum.k))}</b><span className="dim small">kcal</span></span>}
    </div>
    <div className="food-cx-w" id={'food-in-' + id} inert={!open}><div>{children}</div></div>
  </div>
}

// Taking a food out needs no question: it can be put back until something else is changed.
function useUndo() {
  const [out, setOut] = useState(null)   // { n, back }
  const update = useStore(s => s.update)
  return {
    clear: () => setOut(null),
    take(dish, part) {
      let back
      update(s => { back = takeOut(s, dish, part) })
      if (back) setOut({ n: part.n || t('Quick add'), back })
    },
    note: out && <div className="food-undo" role="status"><span className="small muted">{t('{0} removed', out.n)}</span>
      <Button size="sm" variant="ghost" icon="reset" onClick={() => { update(out.back); setOut(null) }}>{t('Undo')}</Button></div>
  }
}

const Acts = ({ onAdd, onPortion, onSave }) => <div className="food-cx-a">
  <Button size="sm" className="food-btn" icon="plus" onClick={onAdd}>{t('Add food')}</Button>
  <Button size="sm" className="food-btn food-blue" icon="scale" aria-label={t('Portion and meal')} onClick={onPortion}>{t('Portion')}</Button>
  <Button size="sm" variant="ghost" icon="folder" onClick={onSave}>{t('Save as new')}</Button>
</div>

const lastOne = (name, onConfirm) => confirmSheet({
  title: t('Delete {0}?', name), message: t('It is the last food in it, so it leaves the diary.'), confirmText: t('Delete'), danger: true, onConfirm
})
const swap = (item, onItem) => openFoodPicker({ title: t('Change {0} for another food', item.n || t('Quick add')), grams: item.g, once: true, onItem })

/** A recipe eaten: its ingredients, in the amounts of the portion. */
export function DishRow({ e }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const undo = useUndo()
  const parts = partsOf(S, e)
  if (!parts) return <FoodRow e={e} />
  const put = (id, item) => { undo.clear(); update(s => replacePart(s, e.id, id, item)) }
  const take = i => parts.length > 1 ? undo.take(e, i) : lastOne(e.n, () => undo.take(e, i))
  return <Unfold id={e.id} meal={e.m} name={e.n} sub={amountText(e)} sum={e} weight={e.g} changed={edited(e)} count={parts.length}>
    <ul className="food-parts">{parts.map(i => <Part key={i.id} id={partKey(e.id, i.id)} meal={e.m} item={i} whole={e.k} onChange={n => put(i.id, n)}
      onOpen={() => openPart(i, { onItem: n => put(i.id, n), onRemove: () => take(i) })}
      onSwap={() => swap(i, n => put(i.id, n))} onRemove={() => take(i)} />)}</ul>
    {undo.note}
    <Acts onAdd={() => openFoodPicker({ onItem: n => { undo.clear(); update(s => addPart(s, e.id, n)) } })}
      onPortion={() => openEntry(e)} onSave={() => openSaveDish(e, parts)} />
  </Unfold>
}

/** A recipe logged food by food (`grp`, lib/food-parts.js): each is still a record of its own. */
export function GroupRow({ grp, entries }) {
  const update = useStore(s => s.update)
  const undo = useUndo()
  const sum = totals(entries)
  const put = (id, item) => { undo.clear(); update(s => replaceEntry(s, id, item)) }
  const take = e => entries.length > 1 ? undo.take(null, e) : lastOne(grp.n, () => update(s => removeGroup(s, grp.id)))
  return <Unfold id={grp.id} meal={entries[0].m} name={grp.n} sum={sum} weight={entries.reduce((a, e) => a + (e.g || 0), 0)} changed={edited(null, entries)} count={entries.length}>
    <ul className="food-parts">{entries.map(e => <Part key={e.id} id={partKey(grp.id, e.id)} meal={e.m} item={e} whole={sum.k} onChange={n => put(e.id, n)}
      onOpen={() => openEntry(e)} onSwap={() => swap(e, n => put(e.id, n))} onRemove={() => take(e)} />)}</ul>
    {undo.note}
    <Acts onAdd={() => openFoodPicker({ onItem: n => { undo.clear(); update(s => addToGroup(s, grp.id, n)) } })}
      onPortion={() => openGroup(grp.id)} onSave={() => openSaveMeal(entries)} />
  </Unfold>
}
