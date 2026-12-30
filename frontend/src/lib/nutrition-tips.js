// The diary's tip: at most one, chosen by what the user's own data says today, from the topics of
// lib/evidence.js. Repeated coaching messages are among what people like least in food apps, so a
// tip closed is not shown again (S.nutrition.tips = { id: date }), one about a habit not for eight
// weeks, and all of them can be switched off (S.nutrition.tipsOff).
//
// Pure: takes the state, returns { id, topic, lead } or null.
import { shiftDay } from './food-log.js'
import { targets } from './nutrition-math.js'
import { metricsOf } from './nutrition-metrics.js'
import { mesoState } from './mesocycle.js'
import { todayISO } from './format.js'

const REST = 56          // days before a habit is mentioned again
const FEW = 10           // days of diary that count as the first ones

export function tipOf(S, today = todayISO()) {
  const n = S.nutrition
  if (!n || n.tipsOff) return null
  const seen = n.tips || {}
  const once = id => !seen[id]
  const rested = id => !seen[id] || shiftDay(seen[id], REST) <= today
  const goal = targets(S, Number(today.slice(0, 4)), null, today)?.goal || n.goal

  if (goal === 'lose' && once('wellbeing')) return { id: 'wellbeing', topic: 'wellbeing', lead: 'Before you start a deficit' }
  const days = new Set((S.foodLog || []).map(e => e.d)).size
  if (days > 0 && days <= FEW && once('logging')) return { id: 'logging', topic: 'logging', lead: 'Your first days of diary' }
  if (n.since && shiftDay(n.since, 7) > today && rested('goal')) return { id: 'goal', topic: 'weighing', lead: 'New goal: the first week is mostly water' }
  if (goal === 'lose' && mesoState(S).deload && rested('deload')) return { id: 'deload', topic: 'breaks', lead: 'Deload week' }

  const by = Object.fromEntries(metricsOf(S, today, ['pace', 'protein', 'meals', 'fibre', 'weekend']).map(m => [m.id, m.state]))
  if (goal === 'lose' && by.pace === 'low' && rested('fastLoss')) return { id: 'fastLoss', topic: 'loss', lead: 'You are losing weight quickly' }
  if (goal === 'gain' && by.pace === 'high' && rested('fastGain')) return { id: 'fastGain', topic: 'gain', lead: 'You are gaining weight quickly' }
  if (by.protein === 'low' && rested('protein')) return { id: 'protein', topic: 'protein', lead: 'Your protein has been low lately' }
  if (by.meals === 'low' && by.protein === 'in' && rested('meals')) return { id: 'meals', topic: 'meals', lead: 'Your protein comes in few meals' }
  if (by.fibre === 'low' && rested('fibre')) return { id: 'fibre', topic: 'fibre', lead: 'You have been short of fibre' }
  if (!n.quiet && goal === 'lose' && by.weekend === 'high' && rested('weekend')) return { id: 'weekend', topic: 'weekend', lead: 'You eat more at weekends' }
  if (new Date(today + 'T12:00:00').getDay() === 1 && (S.bodyweight || []).length && once('monday')) return { id: 'monday', topic: 'weighing', lead: 'Monday weigh-ins tend to run high' }
  return null
}

/** On a store draft. */
export const closeTip = (s, id, today = todayISO()) => { s.nutrition = { ...(s.nutrition || {}), tips: { ...(s.nutrition?.tips || {}), [id]: today } } }
