import { useState, useEffect, useRef } from 'react'
import { LetterIntro, SoundQuiz, BlendStep, WordQuiz, SpeakWord, SightWordStep, SightQuiz, MagicEPair, SentenceStep } from './Exercises'
import { VowelTwo, VowelSort } from './Vowels'
import VowelMovie from './VowelMovie'
import { vowels, openWords } from '../data/vowels'
import { stopAudio, preloadPhonemes, preloadWords, preloadSentences } from '../lib/audio'
import { sightWords, words, letterInfo } from '../data/curriculum'
import { sentences, sentenceWords } from '../data/sentences'
import { requeue, sightOptions } from '../lib/steps'

/**
 * 수업·복습 공통 진행기: 단계를 하나씩 보여 주고, 틀리면 다시 알려 준 뒤 나중에 한 번 더 냄
 *  onAnswer(step, correct): 처음 푼 결과만 (다시 푼 것은 기록에 안 넣음)
 *  onMove({ steps, idx }): 자리가 바뀔 때마다 — 이어 하기 저장용
 */
export default function StepRunner({ initialSteps, initialIdx = 0, profile, letterPool, wordPool, exitText, onAnswer, onMove, onFinish, onBack }) {
  const [{ steps, idx }, setPos] = useState({ steps: initialSteps, idx: initialIdx })
  const [showExit, setShowExit] = useState(false)
  const step = steps[idx]
  const doneIdx = useRef(-1)

  useEffect(() => () => stopAudio(), [])   // 화면을 떠나면 나오던 소리 멈춤

  useEffect(() => {
    const sounds = new Set(), w = new Set(), sent = new Set()
    for (const s of initialSteps) {
      if (s.letter) { sounds.add(letterInfo[s.letter]?.sound || s.letter); w.add(letterInfo[s.letter]?.keyword) }
      if (s.kind === 'sentence') { sent.add(s.id); sentenceWords(sentences[s.id].text).forEach(x => w.add(x.w)) }
      if (s.vowel) for (const x of [vowels[s.vowel].short, vowels[s.vowel].long]) { sounds.add(x.sound); w.add(x.word) }
      if (s.kind === 'openVowel') openWords.flat().forEach(x => w.add(x))
      for (const x of [s.word, s.short, s.long]) {
        if (!x) continue
        w.add(x)
        for (const g of words[x]?.graphemes || []) if (g.s) sounds.add(g.s)
      }
    }
    preloadPhonemes([...sounds])
    preloadWords([...w].filter(Boolean))
    preloadSentences([...sent])
  }, [])

  function answered(correct) {
    if (!step.retry && !step.again) onAnswer?.(step, correct)
  }

  function done(correct) {
    if (doneIdx.current === idx) return   // 같은 단계가 두 번 끝나지 않게
    doneIdx.current = idx
    const quiz = ['soundQuiz', 'wordQuiz', 'sightQuiz', 'pair', 'sentence', 'vowelSort'].includes(step.kind)
    if (quiz) answered(correct)
    const next = { steps: quiz && !correct ? requeue(steps, idx) : steps, idx: idx + 1 }
    if (next.idx >= next.steps.length) { onFinish(); return }
    onMove?.(next)
    setPos(next)
  }

  // 나가기 창이 떠 있는 동안은 수업을 멈춤 (계속하면 지금 단계를 처음부터)
  function handleBack() {
    if (idx === 0) { onBack(); return }
    stopAudio()
    window.speechSynthesis?.cancel()
    setShowExit(true)
  }

  if (!step) return null
  const key = `${idx}-${step.kind}`
  return (
    <div className="screen lesson-screen">
      {showExit && (
        <div className="exit-overlay">
          <div className="exit-dialog">
            <div className="exit-dialog-title">잠깐 쉴까요?</div>
            <div className="exit-dialog-body">{exitText}</div>
            <div className="exit-dialog-btns">
              <button className="btn-secondary" onClick={onBack}>그만하기</button>
              <button className="btn-primary" onClick={() => setShowExit(false)}>계속 하기</button>
            </div>
          </div>
        </div>
      )}

      <div className="session-header">
        <button className="back-btn" onClick={handleBack}>◀</button>
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${(idx / steps.length) * 100}%` }} />
        </div>
        <div className="step-count">{idx + 1}/{steps.length}</div>
      </div>

      {!showExit && (<>
        {step.retry ? <div className="warmup-tag">💪 한 번 더!</div>
          : step.warmup ? <div className="warmup-tag">🔁 지난 것 복습</div>
          : steps[idx - 1]?.warmup && !step.again ? <div className="warmup-tag new">📖 오늘의 학습 시작!</div> : null}
        {step.kind === 'letterIntro' && <LetterIntro key={key} letter={step.letter} again={step.again} onDone={done} />}
        {step.kind === 'soundQuiz' && <SoundQuiz key={key} letter={step.letter} allLetters={letterPool} onDone={done} />}
        {step.kind === 'blend' && <BlendStep key={key} wordId={step.word} again={step.again} onDone={done} />}
        {step.kind === 'speak' && <SpeakWord key={key} wordId={step.word} onDone={done} />}
        {step.kind === 'wordQuiz' && <WordQuiz key={key} wordId={step.word} pool={wordPool} onDone={done} />}
        {step.kind === 'pair' && <MagicEPair key={key} short={step.short} long={step.long} onDone={done} />}
        {step.kind === 'vowelTwo' && !step.again && <VowelMovie key={key} id={step.vowel} onDone={done} />}
        {step.kind === 'vowelTwo' && step.again && <VowelTwo key={key} vowel={step.vowel} again={step.again} onDone={done} />}
        {step.kind === 'vowelSort' && <VowelSort key={key} wordId={step.word} onDone={done} />}
        {step.kind === 'openVowel' && <VowelMovie key={key} id="end" onDone={done} />}
        {step.kind === 'sightWord' && <SightWordStep key={key} word={step.word} ko={sightWords[step.word]?.ko || ''} onDone={done} />}
        {step.kind === 'sightQuiz' && <SightQuiz key={key} word={step.word} options={sightOptions(step.word, profile)} onDone={done} />}
        {step.kind === 'sentence' && <SentenceStep key={key} id={step.id} pool={wordPool} onDone={done} />}
      </>)}
    </div>
  )
}
