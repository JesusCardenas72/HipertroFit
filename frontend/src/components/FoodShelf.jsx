import { useState } from 'react'
import Icon from './Icon.jsx'
import { Button, SearchField } from './ui.jsx'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { favFoods, favQuicks, isQuick, mealNow, ownFoods, totals } from '../lib/food-log.js'
import { hayOf } from '../lib/food-search.js'
import { recipeFoods, savedMeals } from '../lib/recipes.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { openAmount, openOwnFood, openQuick, openRecipe, openSavedMeal, useQuiet } from '../sheets-food.jsx'

// What the user has made or kept: saved meals, recipes, foods of their own and favourites, outside
// any meal. A tap opens it to change it (a favourite has nothing to change: it is logged), the "+"
// logs it to the meal it is now.
export default function FoodShelf() {
  const S = useStore(s => s.S), hush = useQuiet()
  const [q, setQ] = useState('')
  const at = { d: todayISO(), meal: mealNow(S) }
  const words = hayOf(q).split(' ').filter(Boolean)
  const found = l => l.filter(x => { const h = hayOf(x.n, x.b); return words.every(w => h.includes(w)) })
  const log = f => isQuick(f) ? openQuick({ seed: f, ...at }) : openAmount({ food: f, ...at })
  const kcal = (k, per) => hush ? null : `${fmtNum(Math.round(k || 0))} kcal${per ? ' ' + per : ''}`
  const own = f => (S.myFoods || []).find(x => 'm:' + x.id === f.src), recipe = f => (S.recipes || []).find(x => 'r:' + x.id === f.src)
  const groups = [
    ['Saved meals', savedMeals(S), r => ({ sub: r.items.map(i => i.n || t('Quick add')).join(', '), k: kcal(totals(r.items).k), add: () => openSavedMeal({ id: r.id, ...at }), edit: () => openRecipe({ recipe: r, ...at }) })],
    ['Recipes', recipeFoods(S), f => { const r = recipe(f); return { sub: r?.servings > 1 ? t('{0} servings', fmtNum(r.servings)) : null, k: kcal(f.k, t('per 100 g')), add: () => log(f), edit: () => openRecipe({ recipe: r, ...at }) } }],
    ['Own foods', ownFoods(S), f => ({ sub: f.b, k: kcal(f.k, t('per 100 g')), add: () => log(f), edit: () => openOwnFood({ food: own(f) }) })],
    ['Favourites', [...favQuicks(S), ...favFoods(S)], f => ({ sub: f.b || (isQuick(f) ? t('Quick add') : null), k: kcal(f.k, isQuick(f) ? '' : t('per 100 g')), add: () => log(f) })],
  ].map(([name, l, of]) => [name, found(l), of, l.length])
  const any = groups.some(g => g[3]), some = groups.some(g => g[1].length)
  return <div data-testid="food-shelf">
    {any && <SearchField value={q} placeholder={t('Search in yours')} aria-label={t('Search in yours')} autoComplete="off" onChange={e => setQ(e.target.value)} onClear={() => setQ('')} />}
    <div className="food-two">
      <Button size="sm" className="food-btn" icon="plus" onClick={() => openRecipe(at)}>{t('New recipe')}</Button>
      <Button size="sm" className="food-btn" icon="plus" onClick={() => openOwnFood({})}>{t('New food')}</Button>
    </div>
    {groups.map(([name, l, of]) => l.length > 0 && <section key={name} className="sect">
      <h2 className="sect-t">{t(name)}</h2>
      <div className="sect-b">{l.map(x => {
        const { sub, k, add, edit } = of(x)
        return <div key={x.src || x.id} className="lrow tap" {...tappable(edit || add)}>
          <span className="lrow-m"><span className="lrow-t">{x.n}</span><span className="lrow-s">{[k, sub].filter(Boolean).join(' · ')}</span></span>
          <button type="button" className="iconbtn food-plus" aria-label={t('Log {0}', x.n)} onClick={e => { e.stopPropagation(); add() }}><Icon name="plus" /></button>
        </div>
      })}</div>
    </section>)}
    {!any && <p className="muted small">{t('Here you will find the meals you save, your recipes, the foods you create and those you star.')}</p>}
    {any && !some && <p className="muted small">{t('Nothing found on this device.')}</p>}
  </div>
}
