import Icon from './Icon.jsx'
import { Row, Section, Switch } from './ui.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { quiet, setQuiet } from '../lib/food-quiet.js'
import { GUIDE, KINDS, LEVELS, REFS, TOPICS, refUrl } from '../lib/evidence.js'

// The science behind the nutrition module (lib/evidence.js): a sheet per topic, opened by the (i)
// next to whatever it explains, and the guide with all of them.

export const QUIET_SAYS = 'Your meals, your protein and your trend in words, with no calories or grams of macros.'

/** The switch of the diary without figures (lib/food-quiet.js), applied at once. */
export function QuietRow(props) {
  const on = useStore(s => quiet(s.S)), update = useStore(s => s.update)
  return <Row title={t('Mode without figures')} subtitle={t(QUIET_SAYS)} {...props}>
    <Switch checked={on} aria-label={t('Mode without figures')} onChange={v => update(s => setQuiet(s, v))} /></Row>
}

/** The switch of the diary's tips (lib/nutrition-tips.js). */
export function TipsRow(props) {
  const off = useStore(s => !!s.S.nutrition?.tipsOff), update = useStore(s => s.update)
  return <Row title={t('Tips in the diary')} subtitle={t('One at a time. Once closed, it does not come back for at least 8 weeks.')} {...props}>
    <Switch checked={!off} aria-label={t('Tips in the diary')} onChange={v => update(s => {
      const { tipsOff: _, ...n } = s.nutrition || {}
      s.nutrition = v ? n : { ...n, tipsOff: true }
    })} /></Row>
}

function TopicSheet({ id }) {
  const x = TOPICS[id], [level, means] = LEVELS[x.level]
  return <div className="ev" data-testid="evidence">
    <h3>{t(x.title)}</h3>
    <p className="ev-short">{t(x.short)}</p>
    {x.body.map(p => <p key={p}>{t(p)}</p>)}
    <div className="ev-app"><b>{t('In the app')}</b>{t(x.app)}</div>
    {id === 'wellbeing' && <div style={{ marginTop: 12 }}><Section><QuietRow /></Section></div>}
    <div className={'ev-level ' + x.level}><b>{t(level)}</b> <span className="muted">{t(means)}</span></div>
    <h4 className="sec">{t('Sources')}</h4>
    <ul className="ev-refs">
      {x.refs.map(k => { const r = REFS[k]; return <li key={k}>
        <a href={refUrl(r)} target="_blank" rel="noreferrer">{r[0]} ({r[1]}). <span lang="en">{r[2]}</span></a>
        <div className="dim"><i lang="en">{r[3]}</i> · {t(KINDS[r[5]])}</div>
      </li> })}
    </ul>
  </div>
}
export const openEvidence = id => useUI.getState().openSheet(() => <TopicSheet id={id} />)

/** The (i) beside a heading or a label. */
export const Why = ({ topic }) => <button type="button" className="helpbtn ev-why" aria-label={t('About: {0}', t(TOPICS[topic].title))}
  onClick={e => { e.stopPropagation(); openEvidence(topic) }}><Icon name="info" /></button>

function GuideSheet() {
  return <div data-testid="nutrition-guide">
    <h3>{t('Nutrition guide')}</h3>
    <p className="muted" style={{ margin: '0 0 14px' }}>{t('What the research says, in plain words, and how the app uses it.')}</p>
    {GUIDE.map(([name, ids]) => <Section key={name} title={t(name)}>
      {ids.map(id => <Row key={id} title={t(TOPICS[id].title)} subtitle={t(TOPICS[id].short)} accessory="chevron" onClick={() => openEvidence(id)} />)}
    </Section>)}
    <Section><TipsRow /></Section>
    <p className="small dim">{t('General information for healthy adults, not medical advice. With an illness, medication, pregnancy or an eating disorder, follow your health professional. Sources checked in December 2026.')}</p>
  </div>
}
export const openGuide = () => useUI.getState().openSheet(() => <GuideSheet />)
