const MIN_EASE = 1.3
const INITIAL_EASE = 2.5

/** 카드 갱신. t = 갱신한 때(ms): 기기끼리 합칠 때 단어마다 나중 것을 고름 */
export function sm2(quality, card) { return { ...nextCard(quality, card), t: Date.now() } }

/** 풀이 결과 반영. 아직 볼 때가 아닌 단어를 맞힌 것은 일정 그대로 (하루에 여러 번 맞혀도 간격이 부풀지 않게) */
export function answerCard(card, correct) {
  if (!card) return { ...sm2(correct ? 2 : 0, {}), firstLearned: todayStr() }
  if (correct && !isDue(card)) return card
  return { ...card, ...sm2(correct ? 2 : 0, card) }
}

function nextCard(quality, card) {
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

// 날짜는 기기 현지 시간 기준 (UTC로 하면 한국 아침 9시 전엔 '어제'가 됨)
export function localDateStr(d = new Date()) {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function todayStr() {
  return localDateStr()
}

export function daysFromNow(n) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return localDateStr(d)
}
