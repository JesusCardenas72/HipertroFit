import { useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { exerciseMarks, markLabel, markLevels } from '../lib/exercise-marks.js'
import { fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { exerciseProgressSheet } from './ExerciseProgress.jsx'
import Icon from './Icon.jsx'

const SHOWN = 6

/* An exercise's last sessions as a staircase, oldest to newest, so the overload is seen before it
   is read: each step says "sets × weight × reps, RIR", stands as high as the session did among
   them and is coloured by how it went against the one before. As many as fit, always the newest:
   they are laid out from the right and the ones that would wrap are cut (.bd-marks in the CSS).
   A tap opens the whole history. Nothing at all for an exercise never done. */
export default function ExerciseMarks({ entry }) {
  const S = useStore(s => s.S)
  const mode = entry.target?.mode
  const marks = useMemo(() => exerciseMarks(S, entry.id, entry.target).slice(0, SHOWN),
    [S.workouts, S.paused, S.active?.id, S.exLinks, entry.id, mode])
  if (!marks.length) return null
  const levels = markLevels(marks)
  const says = marks.map(m => { const l = markLabel(m, entry.id); return fmtDate(m.d) + ' ' + l.text + (l.effort ? ' ' + l.effort : '') })
  return <button type="button" className="bd-marks" data-testid="board-marks" aria-label={t('Workout history') + ': ' + says.join(', ')}
    onClick={() => exerciseProgressSheet(entry.id)}>
    <Icon name="history" />
    <span className="bd-steps">
      {marks.map((m, i) => { const l = markLabel(m, entry.id)
        return <span key={m.d + i} className={'bd-step ' + m.tone} style={{ '--lv': levels[i] }}>
          <b>{l.text}{l.effort && <i>{l.effort}</i>}</b>
        </span> })}
    </span>
  </button>
}
