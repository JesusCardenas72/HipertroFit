import { useState } from 'react'
import Icon from './components/Icon.jsx'
import NumField from './components/NumField.jsx'
import { Button, Row, Section, Segmented, SelectSheet, Slider, TextField } from './components/ui.jsx'
import { QuietRow, Why } from './components/Evidence.jsx'
import { bankSays, openBank } from './components/CalorieBank.jsx'
import { breakSays, openBreaks } from './components/DietBreak.jsx'
import { bwSheet } from './sheets.jsx'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { t, dateLocale } from './lib/i18n.js'
import { fmtDate, fmtNum, todayISO, uid } from './lib/format.js'
import { tappable } from './lib/use-sheet-keyboard.js'
import { tracked } from './lib/activity.js'
import { canBank } from './lib/calorie-bank.js'
import { MIN_DAYS, measured } from './lib/expenditure.js'
import { SPLITS, dayTargets, waterGoal } from './lib/food-day.js'
import { MEAL_NAME, mealName, mealsOf, shiftDay } from './lib/food-log.js'
import { quiet } from './lib/food-quiet.js'
import { LAYOUTS, goalBase, layoutOf, saveGoals, setLayout, withPatch } from './lib/nutrition-goals.js'
import {
  ACTIVITY, BMI_ADJUST, DEFAULT_FAT, FAT_RANGE, GOAL_DEFAULTS, PROTEIN_RANGE, bmiOf, latestKg, macroKg, profileOf, targets
} from './lib/nutrition-math.js'
import { mondayOf } from './lib/program.js'

// The daily targets: an index that says how each thing stands (GoalIndex, a sheet or a section of
// its own) and a short sheet per thing. A sheet keeps only what is changed in it and saves that
// (lib/nutrition-goals.js).

const open = render => useUI.getState().openSheet(render)
const fmt2 = n => (Math.round(n * 100) / 100).toLocaleString(dateLocale())

const ACT = {
  sedentary: ['Sedentary', 'Desk work, hardly any exercise'],
  low: ['Lightly active', 'Desk work and 2–3 training days a week'],
  active: ['Active', 'Training most days, or on your feet at work'],
  very: ['Very active', 'Physical work plus training'],
}
const GOAL_NAME = { lose: 'Lose fat', keep: 'Maintain', gain: 'Gain muscle' }
const NOTE = {
  minor: 'Under 18 no deficit is calculated: maintenance is shown. Ask a professional.',
  lowBmi: 'Your weight is low for your height, so no deficit is calculated: maintenance is shown.',
  floor: 'This is very little energy. Do not go this low without a professional.',
  noCarbs: 'Protein and fat already use up all the calories. Lower one of them or raise the calories.',
}
export const noteText = k => t(NOTE[k])

// Why the expenditure cannot be learned yet (lib/expenditure.js).
const WHY = {
  days: 'It will be adjusted with your own data: {0} complete days so far, it takes {1} with few gaps.',
  weight: 'It will be adjusted with your own data once you weigh in at least once a week.',
  odd: 'Your diary and your weight do not match: some food is probably not being logged.',
  break: 'It is not adjusted with your own data during a diet break nor the week after: water moves the scale.',
}

/* ============================ the three views ============================ */
const LOOK = {
  a: ['A · The day as a list', 'Your day first, with the meals one under another. The rest, behind its icons.'],
  b: ['B · Four sections', 'Diary, foods, trends and targets, each in its own tab at the top.'],
  c: ['C · All on one screen', 'The meals folded into one card and shortcuts below, hardly any scrolling.'],
}
/** Which view of Nutrition is used: in its targets and in Settings. */
export function LayoutRow(props) {
  const v = useStore(s => layoutOf(s.S)), update = useStore(s => s.update)
  return <Row title={t('Nutrition view')} subtitle={t(LOOK[v][0])} accessory="chevron" {...props} onClick={() => open(close => <SelectSheet title={t('Nutrition view')} value={v} close={close}
    onChange={x => update(s => setLayout(s, x))} options={LAYOUTS.map(x => ({ value: x, label: t(LOOK[x][0]), subtitle: t(LOOK[x][1]) }))} />)} />
}

/* ============================ what comes out ============================ */
// Without figures, only the warnings that matter for health.
function Result({ S, details }) {
  const n = S.nutrition || {}, T = targets(S), hush = quiet(S)
  if (hush) return T ? T.notes.filter(k => k !== 'noCarbs').map(k => <div key={k} className="small" style={{ margin: '8px 2px', color: 'var(--orange)' }}>{noteText(k)}</div>)
    : <div className="muted small" style={{ margin: '8px 2px' }}>{t('Fill in your year of birth, height and weight to know whether your protein is enough.')}</div>
  const own = details && measured(S)
  return <div className="card halo" data-testid="goal-result" style={{ marginTop: 14 }}>
    {T ? <>
      <div className="food-vals" style={{ margin: 0 }}>
        <div><b>{fmtNum(T.k)}</b><span>kcal</span></div>
        {[['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']].map(([k, name]) => <div key={k}><b>{T[k] == null ? '–' : T[k] + ' g'}</b><span>{t(name)}</span></div>)}
      </div>
      {T.tdee && <div className="small muted" style={{ marginTop: 8 }}>{n.learned ? t('Expenditure learned from your data on {0}: {1} kcal a day.', fmtDate(n.learned.at, true), fmtNum(T.tdee)) : t('Estimated expenditure: {0} kcal a day.', fmtNum(T.tdee))}
        {tracked(S) && !(n.kcalOverride > 0) && ' ' + t('This is an average day: each one adds its own steps and training.')}
        {own && !own.ok && WHY[own.why] && ' ' + t(WHY[own.why], own.logged, MIN_DAYS)}</div>}
      {T.notes.map(k => <div key={k} className="small" style={{ marginTop: 8, color: 'var(--orange)' }}>{noteText(k)}</div>)}
    </> : <div className="muted small">{t('Fill in your year of birth, height and weight, or set the calories by hand.')}</div>}
  </div>
}

/* ============================ each part ============================ */
// `n` is what the targets would be with the changes so far; only the changes are saved.
function useDraft(close) {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const [patch, setPatch] = useState({})
  const n = withPatch(goalBase(S), patch)
  return { S, n, D: { ...S, nutrition: n }, set: p => setPatch(o => ({ ...o, ...p })), save: () => { update(s => saveGoals(s, patch)); close() } }
}
const Num = ({ x, label, k, unit, ...props }) => <div className="lrow">
  <span className="lrow-m"><span className="lrow-t">{label}</span></span>
  <NumField nullable className="timef" style={{ width: 90, textAlign: 'right' }} aria-label={label} value={x.n[k] ?? null} onChange={v => x.set({ [k]: v })} {...props} />
  {unit && <span className="dim small">{unit}</span>}
</div>
const Save = ({ x }) => <Button variant="primary" icon="check" style={{ marginTop: 14 }} onClick={x.save}>{t('Save')}</Button>
const Outcome = ({ x }) => <>{!quiet(x.S) && targets(x.D) && <h4 className="sec">{t('This is how it turns out')}</h4>}<Result S={x.D} /></>

function GoalPart({ close }) {
  const x = useDraft(close), { S, n, set } = x
  const def = GOAL_DEFAULTS[n.goal], T = targets(x.D), hush = quiet(S)
  const pr = profileOf(x.D), bmi = pr && bmiOf(pr)
  // What the goal takes off or adds to the expenditure; a figure typed by hand says it by itself.
  const gap = T?.tdee && !(n.kcalOverride > 0) ? Math.round((T.k - T.tdee) / 10) * 10 : 0
  return <>
    <h3>{t('Goal')} <Why topic={n.goal === 'lose' ? 'loss' : n.goal === 'gain' ? 'gain' : 'phase'} /></h3>
    <Segmented value={n.goal} onChange={goal => set({ goal, rate: null, proteinPerKg: null })} options={Object.entries(GOAL_NAME).map(([value, name]) => ({ value, label: t(name) }))} />
    {hush ? <div className="small muted" style={{ margin: '8px 2px' }}>{t('The app keeps working out your targets inside. Here you only pick the direction.')}</div> : <>
      {n.goal !== 'keep' && <div className="food-sl"><div className="row between small"><span>{t('Pace')}</span>
        <b>{t('{0} % of body weight a week', fmt2(n.rate || def.rate))}</b></div>
        <Slider value={n.rate || def.rate} min={def.min} max={def.max} step={0.05} onChange={v => set({ rate: Math.round(v * 100) / 100 })} />
        {gap !== 0 && <div className="small muted">{t(gap < 0 ? 'A deficit of about {0} kcal a day.' : 'A surplus of about {0} kcal a day.', fmtNum(Math.abs(gap)))}
          {gap < -500 && bmi < BMI_ADJUST && ' ' + t('Above 500, gaining muscle is unlikely: keep the protein high or slow down.')}</div>}</div>}
      <div className="sect-b" style={{ marginTop: 14 }}><Num x={x} label={t('Set the calories by hand')} k="kcalOverride" unit="kcal" decimal={false} placeholder={T && !n.kcalOverride ? String(T.k) : ''} /></div>
    </>}
    <Outcome x={x} />
    <Save x={x} />
  </>
}

function MacrosPart({ close }) {
  const x = useDraft(close), { S, n, set } = x
  const def = GOAL_DEFAULTS[n.goal], pr = profileOf(x.D), bmi = pr && bmiOf(pr)
  return <>
    <h3>{t('Protein and fat')}</h3>
    <div className="small muted">{t('What is left of the calories goes to carbs.')}</div>
    <div className="food-sl"><div className="row between small"><span>{t('Protein')} <Why topic="protein" /></span><b>{fmtNum(n.proteinPerKg || def.protein)} g/kg</b></div>
      <Slider value={n.proteinPerKg || def.protein} min={PROTEIN_RANGE[0]} max={PROTEIN_RANGE[1]} step={0.1} onChange={v => set({ proteinPerKg: Math.round(v * 10) / 10 })} /></div>
    <div className="food-sl"><div className="row between small"><span>{t('Fat')} <Why topic="fat" /></span><b>{fmtNum(n.fatPerKg || DEFAULT_FAT)} g/kg</b></div>
      <Slider value={n.fatPerKg || DEFAULT_FAT} min={FAT_RANGE[0]} max={FAT_RANGE[1]} step={0.1} onChange={v => set({ fatPerKg: Math.round(v * 10) / 10 })} /></div>
    {(bmi >= BMI_ADJUST || n.perKgOf === 'adjusted') && <div className="food-sl" data-testid="per-kg-of">
      <div className="small" style={{ marginBottom: 6 }}>{t('Protein and fat per kg of')} <Why topic="adjusted" /></div>
      <Segmented value={n.perKgOf || 'weight'} onChange={v => set({ perKgOf: v === 'adjusted' ? v : null })} options={[
        { value: 'weight', label: t('Body weight') }, { value: 'adjusted', label: t('Adjusted weight') }]} />
      <div className="small muted" style={{ margin: '8px 2px' }}>{t('Your weight is high for your height: per kg of body weight, protein and fat come out higher than you need. The adjusted weight is {0} kg.', fmtNum(Math.round(macroKg({ ...S, nutrition: { ...n, perKgOf: 'adjusted' } }))))}</div>
    </div>}
    <Outcome x={x} />
    <Save x={x} />
  </>
}

function YouPart({ close }) {
  const x = useDraft(close), kg = latestKg(x.S)
  return <>
    <h3>{t('About you')}</h3>
    <Segmented value={x.n.sex} onChange={sex => x.set({ sex })} options={[{ value: 'male', label: t('Male') }, { value: 'female', label: t('Female') }]} />
    <div className="sect-b" style={{ marginTop: 10 }}>
      <Num x={x} label={t('Year of birth')} k="birthYear" decimal={false} placeholder="1990" />
      <Num x={x} label={t('Height')} k="heightCm" unit="cm" placeholder="175" />
      <div className="lrow tap" {...tappable(() => bwSheet())}>
        <span className="lrow-m"><span className="lrow-t">{t('Weight')}</span><span className="lrow-s">{t('Your last weigh-in; the targets follow it.')}</span></span>
        <span className="lrow-v">{kg ? `${fmtNum(kg)} kg` : t('Log')}</span>
      </div>
    </div>
    <Outcome x={x} />
    <Save x={x} />
  </>
}

function ActivityPart({ close }) {
  const x = useDraft(close), { n, set } = x, on = tracked(x.D)
  return <>
    <h3>{t('Activity')} <Why topic={on ? 'steps' : 'energy'} /></h3>
    <Segmented value={on ? 'tracked' : 'level'} onChange={v => set({ burn: v === 'tracked' ? v : null })} options={[
      { value: 'level', label: t('A fixed level') }, { value: 'tracked', label: t('Steps and training') }]} />
    {on ? <>
      <div className="small muted" style={{ margin: '8px 2px' }}>{t('An inactive day, plus the steps you write down and the weight sessions you log. How hard are your sessions?')}</div>
      <Segmented value={n.effort || 'moderate'} onChange={effort => set({ effort })} options={[
        { value: 'light', label: t('Gentle') }, { value: 'moderate', label: t('Normal') }, { value: 'hard', label: t('Intense') }]} />
    </> : <div className="sect-b" style={{ marginTop: 10 }}>{ACTIVITY.map(a => <div key={a} className="lrow tap" {...tappable(() => set({ activity: a }))} aria-pressed={n.activity === a}>
      <span className="lrow-m"><span className="lrow-t">{t(ACT[a][0])}</span><span className="lrow-s">{t(ACT[a][1])}</span></span>
      {n.activity === a && <Icon name="check" className="accent" />}
    </div>)}</div>}
    <Outcome x={x} />
    {!quiet(x.S) && <div className="small dim" style={{ margin: '8px 0' }}>{on ? t('An estimate to start from, not medical advice. The figure above is an average day; each day has its own.') : t('An estimate to start from, not medical advice. Training is already counted in the activity level.')}</div>}
    <Save x={x} />
  </>
}

// What a day of that type gets in the user's week, or null if the week has none.
function weekExample(S, type) {
  const today = todayISO()
  // An ordinary week: a diet break running now would mix its days in.
  S = { ...S, nutrition: { ...S.nutrition, breaks: null, breakDeload: null } }
  for (let i = 0; i < 7; i++) {
    const T = dayTargets(S, shiftDay(mondayOf(today), i), today)
    if (T?.type === type) return T
  }
  return null
}
const SPLIT_NAME = ['All the same', 'Some difference', 'More difference']

function SplitPart({ close }) {
  const x = useDraft(close), { n, set } = x
  const days = n.split > 0 ? ['train', 'rest'].map(type => weekExample(x.D, type)) : []
  return <>
    <h3>{t('Training and rest days')} <Why topic="carbs" /></h3>
    <Segmented value={n.split || 0} onChange={split => set({ split: split || null })} options={SPLITS.map((v, i) => ({ value: v, label: t(SPLIT_NAME[i]) }))} />
    <div className="small muted" style={{ margin: '8px 2px' }}>
      {days.every(Boolean) && days.length ? t('Training day: {0} kcal and {1} g of carbs. Rest day: {2} kcal and {3} g. The week adds up to the same.', fmtNum(days[0].k), days[0].c, fmtNum(days[1].k), days[1].c)
        : t('More carbohydrate when you train and less when you rest, following your plan. The week adds up to the same.')}</div>
    <Save x={x} />
  </>
}

function MealsPart({ close }) {
  const x = useDraft(close), { n, set } = x, meals = mealsOf({ nutrition: n }), hush = quiet(x.S)
  const setMeal = (id, patch) => set({ meals: meals.map(m => m.id === id ? { ...m, ...patch } : m) })
  return <>
    <h3>{t('Meals')} <Why topic="meals" /></h3>
    <div className="sect-b">{meals.map(m => <div key={m.id} className="lrow">
      <TextField className="food-meal" value={m.n ?? ''} maxLength={24} placeholder={t(MEAL_NAME[m.id] || 'Name')} aria-label={t('Meal name')} onChange={e => setMeal(m.id, { n: e.target.value })} />
      {!hush && <><NumField nullable decimal={false} className="timef" style={{ width: 64, textAlign: 'right' }} aria-label={t('Share of the day, %')} value={m.pct ?? null} placeholder="–" onChange={v => setMeal(m.id, { pct: v > 0 ? Math.min(100, v) : undefined })} /><span className="dim small">%</span></>}
      {meals.length > 1 && <button className="iconbtn" aria-label={t('Delete')} onClick={() => set({ meals: meals.filter(y => y.id !== m.id) })}><Icon name="trash" /></button>}
    </div>)}</div>
    {meals.length < 8 && <Button variant="ghost" icon="plus" onClick={() => set({ meals: [...meals, { id: uid(), n: '' }] })}>{t('Add a meal')}</Button>}
    {!hush && <div className="small muted" style={{ margin: '8px 2px' }}>{t('With a % a meal shows its part of the day. Optional.')}</div>}
    <Save x={x} />
  </>
}

function WaterPart({ close }) {
  const x = useDraft(close)
  return <>
    <h3>{t('Water')} <Why topic="water" /></h3>
    <div className="sect-b"><Num x={x} label={t('Drink a day')} k="waterMl" unit="ml" decimal={false} placeholder={String(waterGoal({ body: x.n.sex }))} /></div>
    <div className="small muted" style={{ margin: '8px 2px' }}>{t('0 hides the water.')}</div>
    <Save x={x} />
  </>
}

const PARTS = { goal: GoalPart, macros: MacrosPart, you: YouPart, activity: ActivityPart, split: SplitPart, meals: MealsPart, water: WaterPart }
export const openGoalPart = id => { const P = PARTS[id]; return open(close => <P close={close} />) }

/* ============================ the index ============================ */
/** The goal in two words, for a shortcut. */
export const goalName = S => t(GOAL_NAME[goalBase(S).goal])

export function GoalIndex() {
  const S = useStore(s => s.S), update = useStore(s => s.update)
  const n = goalBase(S), hush = quiet(S), kg = latestKg(S), on = tracked(S), def = GOAL_DEFAULTS[n.goal], T = targets(S)
  const row = (id, title, subtitle, icon, onClick = () => openGoalPart(id)) => <Row key={id} icon={icon} title={title} subtitle={subtitle} accessory="chevron" onClick={onClick} />
  const water = waterGoal(S)
  return <div data-testid="goal-index">
    <Result S={S} details />
    {!hush && n.learned && <Button size="sm" variant="ghost" icon="reset" onClick={() => update(s => saveGoals(s, { learned: null }))}>{t('Back to the formula')}</Button>}
    {!T && <Button variant="tinted" icon="person" style={{ marginTop: 10 }} onClick={() => openGoalPart('you')}>{t('Fill in your details')}</Button>}
    <div style={{ height: 18 }} />
    <Section title={t('Your goal')}>
      {row('goal', t('Goal'), [t(GOAL_NAME[n.goal]), !hush && n.goal !== 'keep' && t('{0} % of body weight a week', fmt2(n.rate || def.rate)), !hush && n.kcalOverride > 0 && t('calories set by hand')].filter(Boolean).join(' · '), 'target')}
      {n.goal === 'lose' && S.nutrition?.goal === 'lose' && row('breaks', t('Diet breaks'), breakSays(S), 'calendar', openBreaks)}
      {!hush && canBank(S) && row('bank', t('Calorie bank'), bankSays(S), 'chart', () => openBank())}
      {!hush && row('macros', t('Protein and fat'), t('{0} and {1} g per kg', fmtNum(n.proteinPerKg || def.protein), fmtNum(n.fatPerKg || DEFAULT_FAT)), 'fork')}
    </Section>
    <Section title={t('Your details')}>
      {row('you', t('About you'), [n.birthYear, n.heightCm && fmtNum(n.heightCm) + ' cm', kg && fmtNum(kg) + ' kg'].filter(Boolean).join(' · ') || t('Year of birth, height and weight'), 'person')}
      {row('activity', t('Activity'), on ? t('Your steps and training, added each day') : t(ACT[n.activity]?.[0] || ACT.low[0]) + ' · ' + t('a fixed level'), 'figureRun')}
      {!hush && !on && row('split', t('Training and rest days'), t(SPLIT_NAME[Math.max(0, SPLITS.indexOf(n.split || 0))]), 'dumbbell')}
    </Section>
    <Section title={t('Your diary')}>
      <LayoutRow icon="list" />
      {row('meals', t('Meals'), mealsOf(S).map(m => mealName(m, t)).join(', '), 'clock')}
      {row('water', t('Water'), water > 0 ? t('{0} ml a day', fmtNum(water)) : t('Hidden'), 'drop')}
      <QuietRow icon="eyeSlash" />
    </Section>
    <p className="small dim food-credit">
      {t('Everyday foods: USDA FoodData Central. Products:')} <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer">© Open Food Facts contributors</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>)
    </p>
  </div>
}
export const openGoals = () => open(() => <><h3>{t('Nutrition targets')}</h3><GoalIndex /></>)
