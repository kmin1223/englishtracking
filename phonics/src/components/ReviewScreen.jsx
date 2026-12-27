import { useRef } from 'react'
import StepRunner from './StepRunner'
import { answerCard } from '../lib/srs'
import { getProfile, updateProfile } from '../lib/storage'
import { buildReviewSteps } from '../lib/steps'

// SRS 복습: 소리를 먼저 들려주지 않고 바로 읽기. 하나 풀 때마다 저장
// practiceIds: 기한 전 연습 단어 — answerCard가 맞히면 일정 그대로, 틀리면 다시 복습 대상으로
export default function ReviewScreen({ wordIds, profile, onComplete, onBack }) {
  const steps = useRef(null)
  if (!steps.current) steps.current = buildReviewSteps(wordIds, profile)

  function onAnswer(step, correct) {
    if (step.kind !== 'wordQuiz') return
    const base = getProfile(profile.id) || profile
    updateProfile({ ...base, progress: { ...base.progress, [step.word]: answerCard(base.progress[step.word], correct) } })
  }

  return (
    <StepRunner
      initialSteps={steps.current} profile={profile} letterPool={[]} wordPool={Object.keys(profile.progress || {})}
      exitText="지금까지 복습한 건 저장돼요."
      onAnswer={onAnswer} onFinish={() => onComplete({ profile: getProfile(profile.id) || profile, count: wordIds.length })} onBack={onBack}
    />
  )
}
