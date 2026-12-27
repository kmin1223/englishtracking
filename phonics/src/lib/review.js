// 자연스러운 복습 — 무엇을 다시 볼지 고르는 곳
//  1) 복습 버튼: 기한 된 단어를 오래 밀린 순으로 최대 10개 (한 번에 너무 길지 않게)
//  2) 학습 전 몸풀기: 기한 된 단어 5개(밀린 만큼 최대 15개까지) + 배운 글자 소리 2개 + 배운 특별 단어 1개
//  3) 마지막 날까지 마친 뒤: 매일 복습 (기한 된 단어 + 부족하면 자주 틀린 단어로 채움)
import { words, days, letterInfo } from '../data/curriculum'
import { isDue, todayStr } from './srs'

export const REVIEW_LIMIT = 10
const WARMUP_MIN = 5, WARMUP_MAX = 15   // 밀린 단어가 많으면 몸풀기를 늘림
const WARMUP_LETTERS = 2
const DAILY_MIN = 8

function shuffle(arr) {
  return [...arr].sort(() => Math.random() - 0.5)
}

// 오래 밀린 순 → 어려운(ease 낮은) 순
function byUrgency(progress) {
  return (a, b) => {
    const ca = progress[a], cb = progress[b]
    const da = ca.nextReview || '', db = cb.nextReview || ''
    if (da !== db) return da < db ? -1 : 1
    return (ca.easeFactor ?? 2.5) - (cb.easeFactor ?? 2.5)
  }
}

/** 기한 된 단어 전체 (급한 순) */
export function getDueWords(profile) {
  const progress = profile?.progress || {}
  const today = todayStr()
  return Object.keys(progress)
    .filter(w => words[w] && isDue(progress[w], today))
    .sort(byUrgency(progress))
}

/** 마지막 날까지 다 마쳤는지 */
export function isFinished(profile) {
  return !!profile?.finished
}

/**
 * 복습 세트: { wordIds, practiceIds }
 *  practiceIds = 기한 전이지만 연습용으로 넣은 단어 (맞히면 일정 그대로, 틀리면 다시 복습 대상)
 */
export function getReviewSet(profile) {
  const due = getDueWords(profile).slice(0, REVIEW_LIMIT)
  if (!isFinished(profile) || due.length >= DAILY_MIN) return { wordIds: due, practiceIds: [] }
  // 다 마친 아이는 매일 조금씩: 어려웠던 단어 위주로 채움
  const progress = profile.progress || {}
  const rest = Object.keys(progress).filter(w => words[w] && !due.includes(w))
  const hard = rest.sort((a, b) => (progress[a].easeFactor ?? 2.5) - (progress[b].easeFactor ?? 2.5))
  const pool = shuffle(hard.slice(0, 30))
  const practice = pool.slice(0, DAILY_MIN - due.length)
  return { wordIds: shuffle([...due, ...practice]), practiceIds: practice }
}

/** 지금까지 배운 특별 단어 (오늘 이전 날들에 나온 것) */
export function learnedSightWords(profile) {
  const upto = isFinished(profile) ? days.length : (profile.currentDay || 1) - 1
  return [...new Set(days.slice(0, upto).flatMap(d => d.sight || []))]
}

/** 학습 전 몸풀기 복습 거리 */
export function pickWarmup(profile, dayData) {
  const today = new Set(dayData.words || [])
  const todayLetters = new Set(dayData.newLetters || [])
  const due = getDueWords(profile).filter(w => !today.has(w))
  const wordsDue = due.slice(0, Math.min(WARMUP_MAX, Math.max(WARMUP_MIN, Math.ceil(due.length / 2))))

  // 소리 파일이 있는 배운 글자 중 무작위 (오늘 새 글자 제외). 6개 이상 배운 뒤부터
  const learned = Object.keys(profile.letters || {}).filter(l => letterInfo[l] && !todayLetters.has(l))
  // 전에 틀린 글자(weakLetters) 먼저
  const weak = profile.weakLetters || {}
  const letters = learned.length >= 6 ? shuffle(learned).sort((a, b) => (weak[b] || 0) - (weak[a] || 0)).slice(0, WARMUP_LETTERS) : []

  const sight = dayData.type === 'lesson' ? shuffle(learnedSightWords(profile)).slice(0, 1) : []
  return { words: wordsDue, letters, sight, letterPool: learned }
}
