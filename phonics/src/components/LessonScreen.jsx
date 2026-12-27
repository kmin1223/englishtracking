import { useState, useEffect, useRef } from 'react'
import { LetterIntro, SoundQuiz, BlendStep, WordQuiz, SpeakWord, SightWordStep, MagicEPair } from './Exercises'
import { sm2, todayStr } from '../lib/srs'
import { updateProfile } from '../lib/storage'
import { preloadPhonemes, preloadWords, stopAudio } from '../lib/audio'
import { sightWords, words, letterInfo } from '../data/curriculum'
import { pickWarmup } from '../lib/review'

// dayData → 스텝 목록 생성
// lesson: 이미 배운 단어(진도에 기록 있음)는 빠른 복습(블렌딩+퀴즈), 처음 보는 단어는 따라 읽기까지
//         → 단어 가족 날(Day 16-23)처럼 배운 단어와 새 단어가 섞인 날을 교재 순서 그대로 진행
// warmup: 시작 전 몸풀기 복습 (지난 단어 · 글자 소리 · 특별 단어) — lib/review.js pickWarmup
function buildSteps(dayData, progress = {}, warmup = null) {
  const steps = []
  if (warmup) {
    for (const l of warmup.letters) steps.push({ kind: 'soundQuiz', letter: l, warmup: true })
    for (const w of warmup.words) {
      steps.push({ kind: 'blend', word: w, warmup: true })
      steps.push({ kind: 'wordQuiz', word: w, warmup: true, candidates: warmup.words })
    }
    for (const s of warmup.sight) steps.push({ kind: 'sightWord', word: s, warmup: true })
  }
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
  useEffect(() => () => stopAudio(), [])   // 화면을 떠나면 나오던 소리 멈춤
  const [stepIdx, setStepIdx] = useState(0)
  const [showExit, setShowExit] = useState(false)
  const wrongWords = useRef(new Set())
  const warmup = useRef(pickWarmup(profile, dayData)).current
  const steps = useRef(buildSteps(dayData, profile.progress, warmup)).current
  const step = steps[stepIdx]

  useEffect(() => {
    const sounds = new Set()
    for (const l of [...(dayData.newLetters || []), ...warmup.letters]) sounds.add(letterInfo[l]?.sound || l)
    for (const w of [...(dayData.words || []), ...warmup.words]) {
      for (const gr of words[w].graphemes) {
        if (gr.s) sounds.add(gr.s)
      }
    }
    preloadPhonemes([...sounds])
    preloadWords([
      ...warmup.words,
      ...warmup.sight,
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
    // 몸풀기로 다시 본 지난 단어도 SRS 갱신
    for (const w of warmup.words) {
      if ((dayData.words || []).includes(w)) continue
      const existing = newProgress[w] || {}
      newProgress[w] = { ...existing, ...sm2(wrongWords.current.has(w) ? 0 : 2, existing) }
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
    stopAudio()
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

      {step.warmup && <div className="warmup-tag">🔁 지난 것 복습</div>}
      {!step.warmup && steps[stepIdx - 1]?.warmup && <div className="warmup-tag new">📖 오늘의 학습 시작!</div>}
      {step.kind === 'letterIntro' && (
        <LetterIntro key={stepIdx} letter={step.letter} onDone={handleStepDone} />
      )}
      {step.kind === 'soundQuiz' && (
        <SoundQuiz
          key={stepIdx}
          letter={step.letter}
          allLetters={step.warmup ? warmup.letterPool : Object.keys(profile.letters || {}).length >= 3
            ? [...Object.keys(profile.letters || {}), ...allDayLetters]
            : 'satpin'.split('')}
          onDone={handleStepDone}
        />
      )}
      {step.kind === 'blend' && (
        <BlendStep key={stepIdx} wordId={step.word} onDone={handleStepDone} review={!!step.warmup || dayData.type !== 'lesson'} />
      )}
      {step.kind === 'wordQuiz' && (
        <WordQuiz
          key={stepIdx}
          wordId={step.word}
          candidates={step.candidates || dayData.words || []}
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
