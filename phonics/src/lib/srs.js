const MIN_EASE = 1.3
const INITIAL_EASE = 2.5

export function sm2(quality, card) {
  const { repetitions = 0, interval = 0, easeFactor = INITIAL_EASE } = card
  if (quality === 0) {
    return { repetitions: 0, interval: 1, easeFactor: Math.max(MIN_EASE, easeFactor - 0.2), nextReview: todayStr() }
  }
  const newEase = Math.max(MIN_EASE, easeFactor + 0.1 - (2 - quality) * (0.08 + (2 - quality) * 0.02))
  const newRep = repetitions + 1
  let newInterval
  if (repetitions === 0) newInterval = 1
  else if (repetitions === 1) newInterval = 6
  else newInterval = Math.round(interval * newEase)
  if (quality === 1) newInterval = Math.max(1, Math.round(newInterval * 0.6))
  return { repetitions: newRep, interval: newInterval, easeFactor: newEase, nextReview: daysFromNow(newInterval) }
}

export function isDue(card, today = todayStr()) {
  return !card.nextReview || card.nextReview <= today
}

export function todayStr() {
  return new Date().toISOString().split('T')[0]
}

function daysFromNow(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().split('T')[0]
}
