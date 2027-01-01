import { useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { Segmented } from '../components/ui.jsx'
import { BankCard } from '../components/CalorieBank.jsx'
import { BreakBand } from '../components/DietBreak.jsx'
import { openGuide } from '../components/Evidence.jsx'
import { AddDock, CopyDay, DayRow, Meal, MealList, Movement, Notice, QuietSummary, Summary, Water, useNotice } from '../components/FoodDay.jsx'
import FoodDrag from '../components/FoodDrag.jsx'
import FoodShelf from '../components/FoodShelf.jsx'
import FoodTrends, { openTrends } from '../components/FoodTrends.jsx'
import { MetricsLine } from '../components/NutritionMetrics.jsx'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { todayISO } from '../lib/format.js'
import { dayTargets } from '../lib/food-day.js'
import { dayByMeal, dayEntries, totals } from '../lib/food-log.js'
import { quiet } from '../lib/food-quiet.js'
import { layoutOf } from '../lib/nutrition-goals.js'
import { GoalIndex, goalName, openGoals } from '../sheets-goals.jsx'
import { openNutritionSettings } from '../sheets-nutrition.jsx'

// The food diary, in the view the user picks (S.nutrition.layout, lib/nutrition-goals.js). The three
// put the same pieces (components/FoodDay.jsx, FoodShelf, FoodTrends, GoalIndex) in another order:
// What they share is the same in all of them: the title with the guide and the settings at its right
// (NutritionHead), and the row of the day (DayRow). Each adds only its own way to the rest:
//   a  the day as a list, everything else behind an icon or a line
//   b  four sections with their own tabs
//   c  the day on one screen, with shortcuts to the rest

const HeadBtn = ({ icon, label, onClick }) => <button className="iconbtn" aria-label={label} title={label} onClick={onClick}><Icon name={icon} /></button>
/** The same in every view: the science and the settings always in the same place. A view's own, before them. */
const NutritionHead = ({ children }) => <div className="hdr food-hdr">
  <div className="hdr-title"><h1>{t('Nutrition')}</h1></div>
  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>{children}
    <HeadBtn icon="lightbulb" label={t('Nutrition guide')} onClick={openGuide} />
    <HeadBtn icon="gear" label={t('Nutrition settings')} onClick={openNutritionSettings} /></div>
</div>

/** What every view needs of day `d`. */
function useDay(d) {
  const S = useStore(s => s.S)
  const list = dayEntries(S, d), sum = totals(list), today = d === todayISO()
  const T = useMemo(() => dayTargets(S, d), [S, d])
  const top = <>
    {quiet(S) ? <QuietSummary S={S} T={T} sum={sum} today={today} /> : <Summary S={S} d={d} T={T} list={list} sum={sum} />}
    {!quiet(S) && <BankCard S={S} d={d} />}
    <Water S={S} d={d} />
    <Movement S={S} d={d} />
    <BreakBand S={S} d={d} />
  </>
  return { S, d, T, day: sum, today, empty: !list.length, meals: dayByMeal(S, d), top }
}

/** The day of views A and B. */
function DayList({ d, children }) {
  const { top, today, empty, meals, ...x } = useDay(d), notice = useNotice(x.S)
  return <>
    {top}
    {today && <Notice x={notice} />}
    {empty && <CopyDay S={x.S} d={d} />}
    <FoodDrag d={d}>{meals.map(m => <Meal key={m.meal.id} {...x} {...m} />)}</FoodDrag>
    {children}
    <AddDock S={x.S} d={d} meals={meals} />
  </>
}

function ListView({ d, setD }) {
  const S = useStore(s => s.S)
  return <>
    <NutritionHead><HeadBtn icon="target" label={t('Nutrition targets')} onClick={openGoals} /></NutritionHead>
    <DayRow d={d} setD={setD} />
    <DayList d={d}>{(S.foodLog || []).length > 0 && <MetricsLine S={S} title={t('Trends')} onOpen={openTrends} />}</DayList>
  </>
}

const TABS = [['day', 'Diary'], ['foods', 'Foods'], ['trends', 'Trends'], ['goals', 'Targets']]
function TabsView({ d, setD }) {
  const [tab, setTab] = useState('day')
  return <>
    <NutritionHead />
    <Segmented className="food-tabs" value={tab} onChange={v => { setTab(v); window.scrollTo?.(0, 0) }} options={TABS.map(([value, name]) => ({ value, label: t(name) }))} />
    {tab === 'day' ? <><DayRow d={d} setD={setD} /><DayList d={d} /></> : tab === 'foods' ? <FoodShelf /> : tab === 'trends' ? <FoodTrends /> : <GoalIndex />}
  </>
}

const openShelf = () => useUI.getState().openSheet(() => <><h3>{t('Your foods')}</h3><FoodShelf /></>)
const Tile = ({ icon, tint, name, says, onClick }) => <button type="button" className="tile tappable food-tile" onClick={onClick}>
  <Icon name={icon} style={{ color: tint }} /><span className="grow"><b>{name}</b><span className="small muted">{says}</span></span></button>

function OneScreen({ d, setD }) {
  const { top, today, empty, meals, ...x } = useDay(d), notice = useNotice(x.S)
  return <>
    <NutritionHead />
    <DayRow d={d} setD={setD} />
    {top}
    {empty && <CopyDay S={x.S} d={d} />}
    <FoodDrag d={d}><MealList key={d} {...x} meals={meals} /></FoodDrag>
    <div className="tiles">
      <Tile icon="folder" tint="var(--acc)" name={t('Your foods')} says={t('And recipes')} onClick={openShelf} />
      <Tile icon="chart" tint="var(--blue)" name={t('Trends')} says={notice ? t('One notice') : t('Your averages')} onClick={openTrends} />
      <Tile icon="target" tint="var(--orange)" name={t('Targets')} says={goalName(x.S)} onClick={openGoals} />
    </div>
  </>
}

const VIEWS = { a: ListView, b: TabsView, c: OneScreen }

export default function Nutrition() {
  const [d, setD] = useState(todayISO())
  const View = VIEWS[useStore(s => layoutOf(s.S))]
  return <View d={d} setD={setD} />
}
