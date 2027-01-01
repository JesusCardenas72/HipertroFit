import { Button } from './components/ui.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { t, exerciseNameFor } from './lib/i18n.js'
import { foodBundle } from './lib/food-share.js'
import { shareExercise, shareFoodBundle, sharePlan, shareRoutines } from './sheets-share.jsx'

// What opens when something is held and let go without dragging it: a routine, a folder, an exercise
// or a food of one's own. What is in the diary has its own menu (sheets-food-move.jsx).

const state = () => useStore.getState().S
const menu = (title, acts) => useUI.getState().openSheet(close => <div data-testid="hold-menu">
  <h3>{title}</h3>
  <div className="food-acts">{acts.map(([label, go, off], i) =>
    <Button key={label} variant={i ? undefined : 'primary'} icon="upload" disabled={!!off} onClick={() => { close(); go() }}>{t(label)}</Button>)}</div>
</div>)

export function holdRoutine(id) {
  const r = state().routines.find(x => x.id === id)
  if (r) menu(r.name, [['Share this routine', () => shareRoutines([id], r.name), !r.ex.length], ['Share the whole plan', sharePlan, !state().routines.some(x => x.ex.length)]])
}
export function holdFolder(id) {
  const f = (state().folders || []).find(x => x.id === id), inside = state().routines.filter(r => r.folder === id && r.ex.length)
  if (f) menu(f.name, [['Share the routines in this folder', () => shareRoutines(inside.map(r => r.id), f.name), !inside.length]])
}
/** `entry`: how a routine has it set up, which then goes along. */
export const holdExercise = (ex, entry) => menu(exerciseNameFor(ex), [['Share', () => shareExercise(ex, entry)]])
/** A food as the search gives it: the catalogue's, one's own, a recipe or a quick add. */
export const holdFood = food => menu(food.n || t('Quick add'), [['Share', () => shareFoodBundle(foodBundle(state(), food))]])
