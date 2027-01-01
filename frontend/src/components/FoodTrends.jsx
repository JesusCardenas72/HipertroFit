import { Row, Section } from './ui.jsx'
import NutritionMetrics from './NutritionMetrics.jsx'
import NutritionTrend from './NutritionTrend.jsx'
import { useNotice } from './FoodDay.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { nav } from '../lib/nav.js'
import { isOn } from '../lib/modules.js'

// How it is going over the weeks: what the app proposes, the average of each week and the measures.
export default function FoodTrends() {
  const S = useStore(s => s.S), x = useNotice(S), training = isOn(S, 'training')
  return <div data-testid="food-trends">
    {x?.card}
    {(S.foodLog || []).length ? <><NutritionTrend S={S} /><NutritionMetrics S={S} /></>
      : <p className="muted small">{t('With a few days of diary, your averages and measures show up here.')}</p>}
    <Section>
      <Row icon="scale" title={t('Weight and body measurements')} subtitle={training ? t('In Progress') : undefined} accessory="chevron" onClick={() => { useUI.getState().closeAll(); useUI.setState({ statsTab: 'body' }); nav(training ? '/stats' : '/body') }} />
    </Section>
  </div>
}
export const openTrends = () => useUI.getState().openSheet(() => <><h3>{t('Trends')}</h3><FoodTrends /></>)
