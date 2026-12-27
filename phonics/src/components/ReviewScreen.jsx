import { useState, useRef, useEffect } from 'react'
import { BlendStep, WordQuiz } from './Exercises'
import { sm2 } from '../lib/srs'
import { updateProfile } from '../lib/storage'
import { stopAudio } from '../lib/audio'

// SRS 복습: 단어마다 블렌딩 → 퀴즈
// practiceIds: 기한 전 연습 단어 — 맞히면 일정 그대로 두고, 틀렸을 때만 다시 복습 대상으로
export default function ReviewScreen({ wordIds, practiceIds = [], profile, onComplete, onBack }) {
  useEffect(() => () => stopAudio(), [])   // 화면을 떠나면 나오던 소리 멈춤
  const [idx, setIdx] = useState(0)
  const [phase, setPhase] = useState('blend') // 'blend' | 'quiz'
  const [showExit, setShowExit] = useState(false)
  const accRef = useRef(profile.progress)
  const wrongWords = useRef(new Set())

  const wordId = wordIds[idx]

  function handleBlendDone() {
    setPhase('quiz')
  }

  function handleQuizDone(isCorrect) {
    const existing = accRef.current[wordId] || {}
    const quality = wrongWords.current.has(wordId) || !isCorrect ? 0 : 2
    if (!(quality > 0 && practiceIds.includes(wordId))) {
      accRef.current = {
        ...accRef.current,
        [wordId]: { ...existing, ...sm2(quality, existing) },
      }
    }

    if (idx + 1 < wordIds.length) {
      setIdx(i => i + 1)
      setPhase('blend')
    } else {
      const newProfile = { ...profile, progress: accRef.current }
      updateProfile(newProfile)
      onComplete({ profile: newProfile, count: wordIds.length })
    }
  }

  function confirmExit() {
    stopAudio()
    window.speechSynthesis?.cancel()
    updateProfile({ ...profile, progress: accRef.current })
    onBack()
  }

  return (
    <div className="screen lesson-screen">
      {showExit && (
        <div className="exit-overlay">
          <div className="exit-dialog">
            <div className="exit-dialog-title">그만할까요?</div>
            <div className="exit-dialog-body">지금까지 복습한 건 저장돼요.</div>
            <div className="exit-dialog-btns">
              <button className="btn-secondary" onClick={() => setShowExit(false)}>계속 하기</button>
              <button className="btn-primary" onClick={confirmExit}>그만하기</button>
            </div>
          </div>
        </div>
      )}

      <div className="session-header">
        <button className="back-btn" onClick={() => idx > 0 ? setShowExit(true) : onBack()}>◀</button>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${(idx / wordIds.length) * 100}%` }} />
        </div>
        <div className="step-count">{idx + 1}/{wordIds.length}</div>
      </div>

      {phase === 'blend' && (
        <BlendStep review key={`b-${idx}`} wordId={wordId} onDone={handleBlendDone} />
      )}
      {phase === 'quiz' && (
        <WordQuiz
          key={`q-${idx}`}
          wordId={wordId}
          candidates={wordIds}
          onDone={handleQuizDone}
          onWrong={() => wrongWords.current.add(wordId)}
        />
      )}
    </div>
  )
}
