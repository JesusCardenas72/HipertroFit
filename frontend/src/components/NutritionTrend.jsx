import { useMemo, useState } from 'react'
import LineChart from './LineChart.jsx'
import { Segmented } from './ui.jsx'
import { Why } from './Evidence.jsx'
import { t } from '../lib/i18n.js'
import { fmtNum, todayISO } from '../lib/format.js'
import { isOn } from '../lib/modules.js'
import { shiftDay } from '../lib/food-log.js'
import { quiet } from '../lib/food-quiet.js'
import { targets } from '../lib/nutrition-math.js'
import { average, weeklyNutrition, WINDOW } from '../lib/nutrition-stats.js'

// Stats ▸ Nutrition: the average day of each week, against the target, beside strength and volume.
const WEEKS = 26

export default function NutritionTrend({ S }) {
  const [what, setWhat] = useState('k')
  const today = todayISO()
  const weeks = useMemo(() => (isOn(S, 'nutrition') ? weeklyNutrition(S, shiftDay(today, -WEEKS * 7), today) : []),
    [S.foodLog, S.modules, S.bodyweight, S.unit, today])
  const points = useMemo(() => weeks.map(w => ({ t: Date.parse(w.week + 'T12:00:00'), d: w.week, y: w[what] })), [weeks, what])
  const T = useMemo(() => targets(S), [S.nutrition, S.bodyweight, S.unit, S.body, S.steps, S.workouts])
  // Without figures there is nothing to plot: the measures tell it in words.
  if (!weeks.length || quiet(S)) return null
  const a = average(S, shiftDay(today, -WINDOW), shiftDay(today, -1))
  return <div className="card" data-testid="nutrition-trend">
    <h2>{t('Nutrition')} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>· {t('average day of each week')}</span> <Why topic="logging" /></h2>
    <Segmented value={what} onChange={setWhat} options={[{ value: 'k', label: t('Calories') }, { value: 'p', label: t('Protein') }]} />
    <div className="chart"><LineChart points={points} h={150} unit={what === 'k' ? 'kcal' : 'g'} goal={T ? T[what] : null} color={what === 'k' ? 'var(--acc)' : 'var(--blue)'} /></div>
    {a && <div className="small dim" style={{ marginTop: 6 }}>
      {t('Last 4 weeks: {0} kcal and {1} g of protein a day.', fmtNum(a.k), fmtNum(a.p))}{a.perKg ? ` (${fmtNum(a.perKg)} g/kg)` : ''}<br />{t('{0} of {1} days logged in full', a.logged, a.days)}
    </div>}
  </div>
}
