import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import BodyWeightCard from '../components/BodyWeightCard.jsx'
import MeasuresCard from '../components/MeasuresCard.jsx'

// The weight and the measurements with only nutrition shown (lib/modules.js): the targets and the
// measures are worked out from them, and Progress, where they are otherwise, goes with training.
export default function Body() {
  const S = useStore(s => s.S)
  return <div className="narrow">
    <div className="hdr"><div><h1>{t('Weight and measurements')}</h1></div></div>
    <BodyWeightCard S={S} />
    <MeasuresCard S={S} />
  </div>
}
