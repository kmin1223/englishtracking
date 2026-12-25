import { useState, useEffect, useRef } from 'react'
import { playPhoneme, playWord } from '../lib/audio'
import { letterInfo, words } from '../data/curriculum'
import { wordImages } from '../data/images'

// 그림: AI 일러스트(public/images/words/{단어}.jpg)가 있으면 그림, 없으면 이모지
const IMG_BASE = `${import.meta.env.BASE_URL}images/words/`
function hasPicture(w) {
  return wordImages.has(w.toLowerCase()) || !!words[w]?.emoji
}
export function WordPic({ word, emoji, className = '' }) {
  const key = word?.toLowerCase()
  if (key && wordImages.has(key)) {
    return <img className={`word-pic ${className}`} src={`${IMG_BASE}${key}.jpg`} alt="" draggable="false" />
  }
  const e = emoji ?? words[word]?.emoji
  return e ? <span className={`word-pic-emoji ${className}`}>{e}</span> : null
}

function shuffle(arr) {
  return [...arr].sort(() => Math.random() - 0.5)
}

// 소리가 같은 글자 묶음: 음소 파일은 달라도 아이에겐 같은 소리 (c·k·ck = /k/)
const SAME_SOUND = { c: 'k', ck: 'k' }
function soundKey(l) {
  const s = letterInfo[l]?.sound || l
  return SAME_SOUND[s] || s
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms))
}

// ── 새 글자 소개: 음소+예시단어 듣고 따라 말하기 ─────────────────────────────

export function LetterIntro({ letter, onDone }) {
  const info = letterInfo[letter]
  const sound = info.sound || letter
  const display = info.display || letter
  const [phase, setPhase] = useState('listen') // 'listen' | 'countdown'
  const [timeLeft, setTimeLeft] = useState(3)

  // 음소(MP3) → 키워드(TTS) 순으로 재생 — 화면의 키워드와 소리 일치
  async function playIntro() {
    await playPhoneme(sound)
    await delay(250)
    await playPhoneme(sound)
    await delay(400)
    await playWord(info.keyword)
  }

  useEffect(() => {
    let cancelled = false
    async function run() {
      await delay(400)
      if (cancelled) return
      await playIntro()
      if (cancelled) return
      await delay(400)
      await playIntro()
      if (cancelled) return
      setPhase('countdown')
      setTimeLeft(3)
    }
    run()
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [letter])

  useEffect(() => {
    if (phase !== 'countdown') return
    if (timeLeft <= 0) { onDone(true); return }
    const t = setTimeout(() => setTimeLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, timeLeft])

  function replay() {
    if (phase === 'listen') return   // 자동 재생 중
    playIntro()
  }

  return (
    <div className="exercise-card letter-intro">
      <div className="exercise-type-label">새 글자</div>
      <button className={`big-letter ${display.length > 1 ? 'long' : ''}`} onClick={replay}>{display}</button>
      <div className="letter-keyword">
        <span className="keyword-emoji"><WordPic word={info.keyword} emoji={info.emoji} className="pic-md" /></span>
        <span className="keyword-word">{info.keyword}</span>
      </div>
      {phase === 'listen' && <div className="hint-text">🔊 잘 들어보세요</div>}
      {phase === 'countdown' && (
        <div className="countdown-area">
          <div className="hint-text">소리내어 말해보세요! 🎤</div>
          <div className="countdown-num-big">{timeLeft}</div>
        </div>
      )}
      <div className="tap-hint">글자를 누르면 다시 들려요</div>
    </div>
  )
}

// ── 소리 퀴즈: 음소 듣고 글자 고르기 ─────────────────────────────────────────

export function SoundQuiz({ letter, allLetters, onDone, onWrong }) {
  const sound = letterInfo[letter]?.sound || letter
  const [selected, setSelected] = useState(null)
  const [revealed, setRevealed] = useState(false)
  const options = useRef((() => {
    // 같은 소리를 내는 다른 그래프팀(ai/ay/a_e, c/k/ck)과 화면에 똑같이 보이는 것(oo/oo2)은 보기에서 제외
    const display = letterInfo[letter]?.display || letter
    const key = soundKey(letter)
    const seen = new Set([display])
    const pool = []
    for (const l of shuffle([...new Set(allLetters)])) {
      const d = letterInfo[l]?.display || l
      if (l === letter || soundKey(l) === key || seen.has(d)) continue
      seen.add(d)
      pool.push(l)
    }
    return shuffle([letter, ...pool.slice(0, 2)])
  })())

  useEffect(() => {
    const t = setTimeout(() => playPhoneme(sound), 400)
    return () => clearTimeout(t)
  }, [letter])

  useEffect(() => {
    if (!revealed) return
    const t = setTimeout(() => onDone(selected === letter), 1200)
    return () => clearTimeout(t)
  }, [revealed])

  function handleSelect(opt) {
    if (revealed) return
    setSelected(opt)
    setRevealed(true)
    if (opt !== letter) onWrong?.()
    else playPhoneme(sound)
  }

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">소리 퀴즈</div>
      <button className="sound-play-btn" onClick={() => playPhoneme(sound)}>🔊</button>
      <div className="hint-text">어떤 글자의 소리일까요?</div>
      <div className="letter-options">
        {options.current.map(opt => {
          const disp = letterInfo[opt]?.display || opt
          return (
            <button
              key={opt}
              className={`letter-option ${disp.length > 1 ? 'long' : ''} ${revealed
                ? opt === letter ? 'correct' : opt === selected ? 'wrong' : 'dim'
                : ''}`}
              onClick={() => handleSelect(opt)}
              disabled={revealed}
            >
              {disp}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── 블렌딩: 글자가 하나씩 켜지며 음소 재생 → 단어 완성 ───────────────────────

export function BlendStep({ wordId, onDone }) {
  const word = words[wordId]
  const [activeIdx, setActiveIdx] = useState(-1)
  const [phase, setPhase] = useState('blend') // 'blend' | 'word' | 'countdown'
  const [timeLeft, setTimeLeft] = useState(3)

  useEffect(() => {
    let cancelled = false
    async function run() {
      await delay(500)
      // 블렌딩 2회 반복 (묵음 글자는 건너뜀)
      for (let round = 0; round < 2; round++) {
        if (cancelled) return
        for (let i = 0; i < word.graphemes.length; i++) {
          if (cancelled) return
          const gr = word.graphemes[i]
          if (!gr.s) continue // 묵음 (매직 e 등)
          setActiveIdx(i)
          await playPhoneme(gr.s)
          await delay(round === 0 ? 450 : 200) // 두번째는 빠르게
        }
        setActiveIdx(-1)
        await delay(300)
      }
      if (cancelled) return
      // 단어 전체 읽기
      setPhase('word')
      setActiveIdx(-2) // 전체 하이라이트
      await playWord(wordId)
      if (cancelled) return
      await delay(400)
      setPhase('countdown')
      setTimeLeft(3)
    }
    run()
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [wordId])

  useEffect(() => {
    if (phase !== 'countdown') return
    if (timeLeft <= 0) { onDone(true); return }
    const t = setTimeout(() => setTimeLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, timeLeft])

  return (
    <div className="exercise-card blend-card">
      <div className="exercise-type-label">소리 합치기</div>
      <div className="blend-tiles">
        {word.graphemes.map((gr, i) => (
          <span
            key={i}
            className={`blend-tile ${gr.g.length > 1 ? 'long' : ''} ${!gr.s ? 'silent' : ''} ${activeIdx === i ? 'active' : ''} ${activeIdx === -2 ? 'whole' : ''}`}
          >
            {gr.g}
          </span>
        ))}
      </div>
      {hasPicture(wordId) && phase !== 'blend' && <div className="blend-emoji"><WordPic word={wordId} className="pic-lg" /></div>}
      {phase === 'blend' && <div className="hint-text">소리를 이어 보세요...</div>}
      {phase === 'word' && <div className="hint-text">🔊 {word.ko}</div>}
      {phase === 'countdown' && (
        <div className="countdown-area">
          <div className="hint-text">소리내어 읽어보세요! 🎤</div>
          <div className="countdown-num-big">{timeLeft}</div>
        </div>
      )}
    </div>
  )
}

// ── 단어 퀴즈: 그림 매칭 or 듣고 단어 고르기 ─────────────────────────────────

export function WordQuiz({ wordId, candidates, onDone, onWrong }) {
  const word = words[wordId]
  const usePicture = hasPicture(wordId)
  const [selected, setSelected] = useState(null)
  const [revealed, setRevealed] = useState(false)

  const options = useRef((() => {
    if (usePicture) {
      // 그림이 똑같아 보이는 단어(같은 이모지)는 함께 내지 않음
      const looksSame = w => !wordImages.has(w.toLowerCase()) && !wordImages.has(wordId.toLowerCase()) && words[w].emoji === word.emoji
      const others = candidates.filter(w => w !== wordId && words[w] && hasPicture(w) && !looksSame(w))
      const pool = others.length >= 2 ? others
        : Object.keys(words).filter(w => w !== wordId && hasPicture(w) && !looksSame(w))
      return shuffle([wordId, ...shuffle(pool).slice(0, 2)])
    }
    const others = candidates.filter(w => w !== wordId)
    const pool = others.length >= 2 ? others
      : Object.keys(words).filter(w => w !== wordId)
    return shuffle([wordId, ...shuffle(pool).slice(0, 2)])
  })())

  useEffect(() => {
    if (usePicture) return
    const t = setTimeout(() => playWord(wordId), 400)
    return () => { clearTimeout(t); window.speechSynthesis?.cancel() }
  }, [wordId])

  useEffect(() => {
    if (!revealed) return
    const t = setTimeout(() => onDone(selected === wordId), 1400)
    return () => clearTimeout(t)
  }, [revealed])

  function handleSelect(opt) {
    if (revealed) return
    setSelected(opt)
    setRevealed(true)
    if (opt !== wordId) onWrong?.()
    else if (!usePicture) playWord(wordId)
  }

  if (usePicture) {
    return (
      <div className="exercise-card">
        <div className="exercise-type-label">뜻 찾기</div>
        <div className="quiz-word">{wordId}</div>
        <button className="sound-play-btn small" onClick={() => playWord(wordId)}>🔊</button>
        <div className="emoji-options">
          {options.current.map(opt => (
            <button
              key={opt}
              className={`emoji-option ${revealed
                ? opt === wordId ? 'correct' : opt === selected ? 'wrong' : 'dim'
                : ''}`}
              onClick={() => handleSelect(opt)}
              disabled={revealed}
            >
              <WordPic word={opt} className="pic-opt" />
            </button>
          ))}
        </div>
        {revealed && selected === wordId && <div className="feedback correct">잘했어요! {word.ko}</div>}
        {revealed && selected !== wordId && <div className="feedback wrong">정답: {word.ko}</div>}
      </div>
    )
  }

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">단어 찾기</div>
      <button className="sound-play-btn" onClick={() => playWord(wordId)}>🔊</button>
      <div className="hint-text">들은 단어를 골라요</div>
      <div className="word-options">
        {options.current.map(opt => (
          <button
            key={opt}
            className={`word-option ${revealed
              ? opt === wordId ? 'correct' : opt === selected ? 'wrong' : 'dim'
              : ''}`}
            onClick={() => handleSelect(opt)}
            disabled={revealed}
          >
            {opt}
          </button>
        ))}
      </div>
      {revealed && <div className={`feedback ${selected === wordId ? 'correct' : 'wrong'}`}>
        {selected === wordId ? `잘했어요! ${word.ko}` : `정답: ${wordId} (${word.ko})`}
      </div>}
    </div>
  )
}

// ── 소리내어 읽기: 듣고 따라 읽기 2회 ────────────────────────────────────────

const SPEAK_ROUNDS = 2

export function SpeakWord({ wordId, onDone }) {
  const word = words[wordId]
  const [round, setRound] = useState(1)
  const [phase, setPhase] = useState('tts')
  const [timeLeft, setTimeLeft] = useState(3)

  useEffect(() => {
    if (phase !== 'tts') return
    let cancelled = false
    playWord(wordId).then(() => {
      if (cancelled) return
      setTimeLeft(3)
      setPhase('countdown')
    })
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [round, phase])

  useEffect(() => {
    if (phase !== 'countdown') return
    if (timeLeft <= 0) {
      if (round >= SPEAK_ROUNDS) {
        setTimeout(() => onDone(true), 400)
      } else {
        setRound(r => r + 1)
        setPhase('tts')
      }
      return
    }
    const t = setTimeout(() => setTimeLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, timeLeft, round])

  return (
    <div className="exercise-card speak-card">
      <div className="exercise-type-label">소리내어 읽기 {round}/{SPEAK_ROUNDS}</div>
      <div className="speak-word">{wordId}</div>
      {hasPicture(wordId) && <div className="speak-emoji"><WordPic word={wordId} className="pic-lg" /></div>}
      <div className="speak-ko">{word.ko}</div>
      {phase === 'tts' && <div className="hint-text">🔊 듣는 중...</div>}
      {phase === 'countdown' && (
        <div className="countdown-area">
          <div className="hint-text">따라 읽어보세요! 🎤</div>
          <div className="countdown-num-big">{timeLeft}</div>
        </div>
      )}
    </div>
  )
}

// ── 사이트 워드: 통단어 플래시카드 ───────────────────────────────────────────

export function SightWordStep({ word, ko, onDone }) {
  const [phase, setPhase] = useState('show')
  const [timeLeft, setTimeLeft] = useState(3)

  useEffect(() => {
    let cancelled = false
    async function run() {
      await delay(500)
      await playWord(word)
      if (cancelled) return
      await delay(300)
      await playWord(word)
      if (cancelled) return
      setPhase('countdown')
      setTimeLeft(3)
    }
    run()
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [word])

  useEffect(() => {
    if (phase !== 'countdown') return
    if (timeLeft <= 0) { onDone(true); return }
    const t = setTimeout(() => setTimeLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, timeLeft])

  return (
    <div className="exercise-card sight-card">
      <div className="exercise-type-label">✨ 특별 단어 (통째로 외워요)</div>
      <button className="speak-word sight" onClick={() => phase !== 'show' && playWord(word)}>{word}</button>
      <div className="speak-ko">{ko}</div>
      {phase === 'show' && <div className="hint-text">🔊 잘 들어보세요</div>}
      {phase === 'countdown' && (
        <div className="countdown-area">
          <div className="hint-text">따라 읽어보세요! 🎤</div>
          <div className="countdown-num-big">{timeLeft}</div>
        </div>
      )}
    </div>
  )
}

// ── 짝 비교: 단모음 ↔ 장모음 (매직 e) ─────────────────────────────────────────
// 교재처럼 cap → cape 를 나란히 보여 주고 둘 다 들려준 뒤, 들은 단어를 고르게 함

function PairWord({ word, active, highlightE }) {
  // 매직 e 단어는 끝 e를 강조 (words 데이터의 마지막 그래프팀이 묵음 e일 때)
  const gs = words[word]?.graphemes || []
  const last = gs[gs.length - 1]
  const showE = highlightE && last && last.g === 'e' && last.s === null
  return (
    <div className={`pair-word ${active ? 'active' : ''}`}>
      {showE ? <>{word.slice(0, -1)}<span className="magic-e">e</span></> : word}
    </div>
  )
}

export function MagicEPair({ short, long, onDone, onWrong }) {
  const [phase, setPhase] = useState('listen') // listen → quiz
  const [active, setActive] = useState(null)
  const [selected, setSelected] = useState(null)
  const target = useRef(Math.random() < 0.5 ? short : long).current
  const options = useRef(shuffle([short, long])).current
  const cancelled = useRef(false)

  useEffect(() => {
    cancelled.current = false
    ;(async () => {
      await delay(400)
      for (let round = 0; round < 2; round++) {
        for (const w of [short, long]) {
          if (cancelled.current) return
          setActive(w)
          await playWord(w)
          await delay(round === 0 ? 600 : 350)
        }
      }
      if (cancelled.current) return
      setActive(null)
      setPhase('quiz')
      await delay(500)
      if (!cancelled.current) playWord(target)
    })()
    return () => { cancelled.current = true }
  }, [])

  useEffect(() => {
    if (selected === null) return
    const t = setTimeout(() => onDone(selected === target), 1400)
    return () => clearTimeout(t)
  }, [selected])

  function handleSelect(opt) {
    if (phase !== 'quiz' || selected !== null) return
    setSelected(opt)
    if (opt !== target) onWrong?.(target)
    else playWord(target)
  }

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">짝꿍 단어 — 끝에 e가 붙으면?</div>
      <div className="pair-row">
        <PairWord word={short} active={active === short} />
        <div className="pair-arrow">→</div>
        <PairWord word={long} active={active === long} highlightE />
      </div>
      {phase === 'listen' && <div className="hint-text">e가 붙으면 모음이 제 이름 소리를 내요</div>}
      {phase === 'quiz' && (
        <>
          <button className="sound-play-btn small" onClick={() => playWord(target)}>🔊</button>
          <div className="hint-text">들은 단어를 골라요</div>
          <div className="word-options">
            {options.map(opt => (
              <button
                key={opt}
                className={`word-option ${selected !== null
                  ? opt === target ? 'correct' : opt === selected ? 'wrong' : 'dim'
                  : ''}`}
                onClick={() => handleSelect(opt)}
                disabled={selected !== null}
              >
                {opt}
              </button>
            ))}
          </div>
        </>
      )}
      {selected !== null && <div className={`feedback ${selected === target ? 'correct' : 'wrong'}`}>
        {selected === target ? `잘했어요! ${words[target]?.ko || ''}` : `정답: ${target}`}
      </div>}
    </div>
  )
}
