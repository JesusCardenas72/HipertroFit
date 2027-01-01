import { useMemo, useState } from 'react'
import LineChart from './LineChart.jsx'
import { Button, Segmented } from './ui.jsx'
import { t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.js'
import { bwSheet, goalSheet } from '../sheets.jsx'

/** The weigh-ins on a chart, with the way to log one and to set the goal: in Progress, and in Weight
 *  when only nutrition is shown. */
export default function BodyWeightCard({ S }) {
  const [range, setRange] = useState(90)
  // Memoised: the chart drops what the finger is reading whenever its points are another array.
  const points = useMemo(() => S.bodyweight.map(b => ({ t: b.t || new Date(b.d).getTime(), y: b.w, d: b.d }))
    .filter(p => range === 0 || p.t > Date.now() - range * 86400000), [S.bodyweight, range])
  return <div className="card" data-testid="bodyweight-card">
    <div className="row between" style={{ marginBottom: 8 }}>
      <h2 style={{ margin: 0 }}>{t('Body weight')}</h2>
      <div className="row" style={{ gap: 8 }}>
        <Button size="sm" icon="target" style={S.targetW ? { color: 'var(--yellow)' } : undefined} onClick={goalSheet}>{S.targetW ? fmtNum(S.targetW) : t('Goal')}</Button>
        <Button size="sm" icon="plus" onClick={() => bwSheet()}>{t('Log')}</Button>
      </div>
    </div>
    <Segmented className="seg-range" value={range} onChange={setRange}
      options={[{ value: 30, label: '1M' }, { value: 90, label: '3M' }, { value: 365, label: '1Y' }, { value: 0, label: t('All') }]} />
    <div className="chart"><LineChart points={points} h={160} unit={S.unit} goal={S.targetW} /></div>
  </div>
}
