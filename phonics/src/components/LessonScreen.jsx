import { useState, useEffect, useRef } from 'react'
import { LetterIntro, SoundQuiz, BlendStep, WordQuiz, SpeakWord, SightWordStep, MagicEPair } from './Exercises'
import { sm2, todayStr } from '../lib/srs'
import { updateProfile } from '../lib/storage'
import { preloadPhonemes, preloadWords } from '../lib/audio'
import { sightWords, words, letterInfo } from '../data/curriculum'

// dayData → 스텝 목록 생성
// lesson: 이미 배운 단어(진도에 기록 있음)는 빠른 복습(블렌딩+퀴즈), 처음 보는 단어는 따라 읽기까지
//         → 단어 가족 날(Day 16-23)처럼 배운 단어와 새 단어가 섞인 날을 교재 순서 그대로 진행
function buildSteps(dayData, progress = {}) {
  const steps = []
  if (dayData.type === 'lesson') {
    for (const l of dayData.newLetters || []) {
      steps.push({ kind: 'letterIntro', letter: l })
      steps.push({ kind: 'soundQuiz', letter: l })
    }
    for (const w of dayData.words || []) {
      steps.push({ kind: 'blend', word: w })
      steps.push({ kind: 'wordQuiz', word: w })
      if (!progress[w]) steps.push({ kind: 'speak', word: w })
    }
    // 교재 Long Vowel 편: 단모음 ↔ 장모음 짝 비교 (cap → cape)
    for (const [short, long] of dayData.pairs || []) {
      steps.push({ kind: 'pair', short, long })
    }
  } else {
    // review day: 블렌딩 + 퀴즈만 (빠른 템포)
    for (const w of dayData.words || []) {
      steps.push({ kind: 'blend', word: w })
      steps.push({ kind: 'wordQuiz', word: w })
    }
    for (const s of dayData.sight || []) {
      steps.push({ kind: 'sightWord', word: s })
    }
  }
  return steps
}

export default function LessonScreen({ dayData, profile, onComplete, onBack }) {
  const [stepIdx, setStepIdx] = useState(0)
  const [showExit, setShowExit] = useState(false)
  const wrongWords = useRef(new Set())
  const steps = useRef(buildSteps(dayData, profile.progress)).current
  const step = steps[stepIdx]

  useEffect(() => {
    const sounds = new Set()
    for (const l of dayData.newLetters || []) sounds.add(letterInfo[l]?.sound || l)
    for (const w of dayData.words || []) {
      for (const gr of words[w].graphemes) {
        if (gr.s) sounds.add(gr.s)
      }
    }
    preloadPhonemes([...sounds])
    preloadWords([
      ...(dayData.words || []),
      ...(dayData.sight || []),
      ...(dayData.pairs || []).flat(),
      ...(dayData.newLetters || []).map(l => letterInfo[l]?.keyword).filter(Boolean),
    ])
  }, [dayData])

  function handleStepDone() {
    if (stepIdx + 1 < steps.length) {
      setStepIdx(i => i + 1)
      return
    }
    finish()
  }

  function finish() {
    // 배운 글자 기록
    const newLetters = { ...(profile.letters || {}) }
    for (const l of dayData.newLetters || []) newLetters[l] = true

    // 단어 SRS 기록
    const newProgress = { ...profile.progress }
    for (const w of dayData.words || []) {
      const existing = newProgress[w] || {}
      const quality = wrongWords.current.has(w) ? 0 : 2
      newProgress[w] = {
        ...existing,
        ...sm2(quality, existing),
        firstLearned: existing.firstLearned || todayStr(),
      }
    }

    const newProfile = { ...profile, letters: newLetters, progress: newProgress }
    updateProfile(newProfile)
    onComplete({ profile: newProfile, count: (dayData.words || []).length + (dayData.newLetters || []).length })
  }

  function handleBack() {
    if (stepIdx > 0) setShowExit(true)
    else onBack()
  }

  function confirmExit() {
    window.speechSynthesis?.cancel()
    onBack()
  }

  if (!step) return null

  // 소리 퀴즈 보기 후보: 오늘의 새 글자 + 단어 속 그래프팀 중 letterInfo에 있는 것만
  const allDayLetters = [...new Set([
    ...(dayData.newLetters || []),
    ...(dayData.words || []).flatMap(w =>
      words[w].graphemes.filter(g => g.s && letterInfo[g.g]).map(g => g.g)),
  ])]

  return (
    <div className="screen lesson-screen">
      {showExit && (
        <div className="exit-overlay">
          <div className="exit-dialog">
            <div className="exit-dialog-title">그만할까요?</div>
            <div className="exit-dialog-body">다음에 처음부터 다시 시작해요.</div>
            <div className="exit-dialog-btns">
              <button className="btn-secondary" onClick={() => setShowExit(false)}>계속 하기</button>
              <button className="btn-primary" onClick={confirmExit}>그만하기</button>
            </div>
          </div>
        </div>
      )}

      <div className="session-header">
        <button className="back-btn" onClick={handleBack}>◀</button>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${(stepIdx / steps.length) * 100}%` }} />
        </div>
        <div className="step-count">{stepIdx + 1}/{steps.length}</div>
      </div>

      {step.kind === 'letterIntro' && (
        <LetterIntro key={stepIdx} letter={step.letter} onDone={handleStepDone} />
      )}
      {step.kind === 'soundQuiz' && (
        <SoundQuiz
          key={stepIdx}
          letter={step.letter}
          allLetters={Object.keys(profile.letters || {}).length >= 3
            ? [...Object.keys(profile.letters || {}), ...allDayLetters]
            : 'satpin'.split('')}
          onDone={handleStepDone}
        />
      )}
      {step.kind === 'blend' && (
        <BlendStep key={stepIdx} wordId={step.word} onDone={handleStepDone} />
      )}
      {step.kind === 'wordQuiz' && (
        <WordQuiz
          key={stepIdx}
          wordId={step.word}
          candidates={dayData.words || []}
          onDone={handleStepDone}
          onWrong={() => wrongWords.current.add(step.word)}
        />
      )}
      {step.kind === 'speak' && (
        <SpeakWord key={stepIdx} wordId={step.word} onDone={handleStepDone} />
      )}
      {step.kind === 'pair' && (
        <MagicEPair
          key={stepIdx}
          short={step.short}
          long={step.long}
          onDone={handleStepDone}
          onWrong={w => wrongWords.current.add(w)}
        />
      )}
      {step.kind === 'sightWord' && (
        <SightWordStep key={stepIdx} word={step.word} ko={sightWords[step.word]?.ko || ''} onDone={handleStepDone} />
      )}
    </div>
  )
}
