import Icon from './components/Icon.jsx'
import { Row, Section } from './components/ui.jsx'
import { PhoneStepsRow } from './components/PhoneSteps.jsx'
import { QuietRow, TipsRow, openGuide } from './components/Evidence.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { t } from './lib/i18n.js'
import { fmtNum } from './lib/format.js'
import { waterGoal } from './lib/food-day.js'
import { mealName, mealsOf } from './lib/food-log.js'
import { quiet } from './lib/food-quiet.js'
import { LAYOUTS, layoutOf, setLayout } from './lib/nutrition-goals.js'
import { targets } from './lib/nutrition-math.js'
import { tappable } from './lib/use-sheet-keyboard.js'
import { openFoodTools } from './sheets-share.jsx'
import { goalName, openGoalPart, openGoals } from './sheets-goals.jsx'

// What the three views of Nutrition share and the user can change, in one sheet: the same from the
// gear of any of them (NutritionHead in views/Nutrition.jsx) and from the app's Settings. A setting
// of the module goes here, not in one of the views; what decides the calories, in sheets-goals.jsx.

const LOOK = {
  a: ['A · The day as a list', 'Your day first, with the meals one under another.'],
  b: ['B · Four sections', 'Diary, foods, trends and targets, each in its own tab at the top.'],
  c: ['C · All on one screen', 'The meals folded into one card and shortcuts below, hardly any scrolling.'],
}

function NutritionSettings() {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const v = layoutOf(S), T = targets(S), water = waterGoal(S)
  return <div data-testid="nutrition-settings">
    <h3>{t('Nutrition settings')}</h3>
    <Section title={t('Nutrition view')} footer={t('Only the layout changes: your diary and these settings are the same in all three.')}>
      {LAYOUTS.map(x => <div key={x} className="lrow tap" aria-pressed={v === x} {...tappable(() => update(s => setLayout(s, x)))}>
        <span className="lrow-m"><span className="lrow-t">{t(LOOK[x][0])}</span><span className="lrow-s">{t(LOOK[x][1])}</span></span>
        {v === x && <Icon name="check" className="lrow-k" />}
      </div>)}
    </Section>
    <Section title={t('Your goal')}>
      <Row icon="target" title={t('Nutrition targets')} subtitle={[goalName(S), !quiet(S) && T && fmtNum(T.k) + ' kcal'].filter(Boolean).join(' · ')} accessory="chevron" onClick={openGoals} />
    </Section>
    <Section title={t('Your diary')}>
      <Row icon="clock" title={t('Meals')} subtitle={mealsOf(S).map(m => mealName(m, t)).join(', ')} accessory="chevron" onClick={() => openGoalPart('meals')} />
      <Row icon="drop" title={t('Water')} subtitle={water > 0 ? t('{0} ml a day', fmtNum(water)) : t('Hidden')} accessory="chevron" onClick={() => openGoalPart('water')} />
      <PhoneStepsRow />
      <QuietRow icon="eyeSlash" />
    </Section>
    <Section title={t('Recipes and foods')}>
      <Row icon="upload" title={t('Share recipes and foods')} subtitle={t('Send yours, or open a file you were sent')} accessory="chevron" onClick={openFoodTools} />
    </Section>
    <Section title={t('The science')}>
      <Row icon="lightbulb" title={t('Nutrition guide')} subtitle={t('What the research says, in plain words')} accessory="chevron" onClick={openGuide} />
      <TipsRow icon="info" />
    </Section>
    <p className="small dim food-credit">
      {t('Everyday foods: USDA FoodData Central. Products:')} <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">© Open Food Facts contributors</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>)
    </p>
  </div>
}
export const openNutritionSettings = () => useUI.getState().openSheet(() => <NutritionSettings />)
