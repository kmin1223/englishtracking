import { useRef } from 'react'
import StepRunner from './StepRunner'
import { answerCard } from '../lib/srs'
import { getProfile, updateProfile } from '../lib/storage'
import { words, letterInfo } from '../data/curriculum'
import { pickWarmup } from '../lib/review'
import { buildLessonSteps } from '../lib/steps'
import { getResume, saveResume, clearResume } from '../lib/resume'

// 오늘의 학습. 단계 순서는 lib/steps.js, 하다 만 자리는 lib/resume.js
export default function LessonScreen({ dayData, profile, onComplete, onBack }) {
  const saved = useRef(getResume(profile)).current
  const start = useRef(null)
  if (!start.current) start.current = saved || { steps: buildLessonSteps(dayData, profile.progress, pickWarmup(profile, dayData)), idx: 0, results: {}, letters: {} }
  const results = useRef({ ...(start.current.results || {}) })   // 단어 → 처음에 맞혔는지
  const letters = useRef({ ...(start.current.letters || {}) })   // 글자 → 처음에 맞혔는지

  // 소리 퀴즈 보기 후보: 배운 글자 + 오늘의 새 글자 + 단어 속 그래프팀 중 letterInfo에 있는 것만
  const learned = Object.keys(profile.letters || {})
  const today = [...(dayData.newLetters || []), ...(dayData.words || []).flatMap(w => words[w].graphemes.filter(g => g.s && letterInfo[g.g]).map(g => g.g))]
  const letterPool = learned.length >= 3 ? [...new Set([...learned, ...today])] : 'satpin'.split('')

  function onAnswer(step, correct) {
    if (step.kind === 'wordQuiz') results.current[step.word] = correct && results.current[step.word] !== false
    if (step.kind === 'pair' && !correct && (dayData.words || []).includes(step.long)) { results.current[step.long] = false }
    if (step.kind === 'soundQuiz') letters.current[step.letter] = correct && letters.current[step.letter] !== false
  }

  function onMove({ steps, idx }) {
    saveResume(profile.id, { day: dayData.day, steps, idx, results: results.current, letters: letters.current })
  }

  function onFinish() {
    const base = getProfile(profile.id) || profile   // 수업하는 동안 다른 기기에서 받은 진도도 지킴
    const newLetters = { ...(base.letters || {}) }
    for (const l of dayData.newLetters || []) newLetters[l] = true
    const weak = { ...(base.weakLetters || {}) }
    for (const [l, ok] of Object.entries(letters.current)) {
      if (!ok) weak[l] = Math.min(4, (weak[l] || 0) + 2)
      else if (weak[l]) { if (weak[l] > 1) weak[l] -= 1; else delete weak[l] }
    }
    const progress = { ...base.progress }
    for (const [w, ok] of Object.entries(results.current)) if (words[w]) progress[w] = answerCard(progress[w], ok)
    const next = { ...base, letters: newLetters, weakLetters: weak, progress }
    updateProfile(next)
    clearResume(profile.id)
    onComplete({ profile: next, day: dayData.day })
  }

  return (
    <StepRunner
      initialSteps={start.current.steps} initialIdx={start.current.idx} profile={profile}
      letterPool={letterPool} wordPool={[...new Set([...Object.keys(profile.progress || {}), ...(dayData.words || [])])]}
      exitText="여기까지 저장했어요. 다음에 이어서 할 수 있어요."
      onAnswer={onAnswer} onMove={onMove} onFinish={onFinish} onBack={onBack}
    />
  )
}
