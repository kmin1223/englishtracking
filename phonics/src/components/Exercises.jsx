import { useState, useEffect, useRef } from 'react'
import { playPhoneme, playWord, playSentence } from '../lib/audio'
import { letterInfo, words, sightWords } from '../data/curriculum'
import { sentences, sentenceWords } from '../data/sentences'
import { pickOthers, shuffle } from '../lib/steps'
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

// 틀렸을 때는 정답을 볼 시간을 더 줌
const afterMs = correct => correct ? 1500 : 2600

/** 소리마다 나눈 글자 타일. onTap이 있으면 눌러서 그 글자 소리만 들을 수 있음 */
export function Tiles({ word, cls = () => '', onTap }) {
  const gs = word.graphemes
  return (
    <div className={`blend-tiles ${gs.length > 3 ? 'many' : ''}`} style={{ '--n': gs.length }}>
      {gs.map((gr, i) => {
        const c = `blend-tile ${gr.g.length > 1 ? 'long' : ''} ${!gr.s ? 'silent' : ''} ${cls(i)}`
        return onTap && gr.s
          ? <button key={i} className={`${c} tap`} onClick={() => onTap(gr.s)}>{gr.g}</button>
          : <span key={i} className={c}>{gr.g}</span>
      })}
    </div>
  )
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

export function LetterIntro({ letter, onDone, again = false }) {
  const info = letterInfo[letter]
  const sound = info.sound || letter
  const display = info.display || letter
  const [phase, setPhase] = useState('listen') // 'listen' | 'countdown'
  const [timeLeft, setTimeLeft] = useState(3)

  // 음소(MP3) → 키워드(TTS) 순으로 재생 — 화면의 키워드와 소리 일치
  const gone = useRef(false)   // 화면을 떠난 뒤엔 다음 소리를 내지 않음
  async function playIntro() {
    await playPhoneme(sound)
    await delay(250)
    if (gone.current) return
    await playPhoneme(sound)
    await delay(400)
    if (gone.current) return
    await playWord(info.keyword)
  }

  useEffect(() => {
    let cancelled = false
    gone.current = false
    async function run() {
      await delay(400)
      if (cancelled) return
      await playIntro()
      if (cancelled) return
      await delay(400)
      if (cancelled) return
      if (again) { onDone(true); return }   // 틀려서 다시 볼 때는 한 번만
      await playIntro()
      if (cancelled) return
      setPhase('countdown')
      setTimeLeft(3)
    }
    run()
    return () => {
      cancelled = true
      gone.current = true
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
      <div className="exercise-type-label">{again ? '다시 들어 봐요' : '새 글자'}</div>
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
    const plain = sound.startsWith('long') ? sound.slice(4) : null   // 긴 소리 문제에 그냥 a는 안 냄 (a도 '에이'가 될 수 있어서)
    const seen = new Set([display])
    const pool = []
    for (const l of shuffle([...new Set(allLetters)])) {
      const d = letterInfo[l]?.display || l
      if (l === letter || l === plain || soundKey(l) === key || seen.has(d)) continue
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
    const t = setTimeout(() => onDone(selected === letter), afterMs(selected === letter))
    return () => clearTimeout(t)
  }, [revealed])

  function handleSelect(opt) {
    if (revealed) return
    setSelected(opt)
    setRevealed(true)
    if (opt !== letter) onWrong?.()
    playPhoneme(sound)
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
// 새 단어: 글자만 먼저 보여 주고('try') 아이가 읽어 본 뒤 '들어 보기'를 누르면 소리를 들려줌
// again(틀려서 다시 볼 때): 바로 들려주고, 소리내어 읽는 카운트다운 없이 넘어감

export function BlendStep({ wordId, onDone, again = false }) {
  const word = words[wordId]
  const [activeIdx, setActiveIdx] = useState(-1)
  const [phase, setPhase] = useState(again ? 'blend' : 'try') // 'try' | 'blend' | 'word' | 'countdown'
  const listening = phase !== 'try'
  const [timeLeft, setTimeLeft] = useState(3)

  useEffect(() => {
    if (!listening) return
    let cancelled = false
    async function run() {
      await delay(500)
      // 블렌딩 2회 반복 (묵음 글자는 건너뜀). 다시 볼 때는 1회
      for (let round = again ? 1 : 0; round < 2; round++) {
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
      await delay(again ? 900 : 400)
      if (cancelled) return
      if (again) { onDone(true); return }
      setPhase('countdown')
      setTimeLeft(3)
    }
    run()
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [wordId, listening])

  useEffect(() => {
    if (phase !== 'countdown') return
    if (timeLeft <= 0) { onDone(true); return }
    const t = setTimeout(() => setTimeLeft(n => n - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, timeLeft])

  if (phase === 'try') {
    return (
      <div className="exercise-card blend-card">
        <div className="exercise-type-label">새 단어 · 먼저 읽어 봐요</div>
        <Tiles word={word} onTap={playPhoneme} />
        <div className="hint-text">혼자 읽어 볼까요?</div>
        <button className="btn-primary big" onClick={() => setPhase('blend')}>🔊 들어 보기</button>
        <div className="tap-hint">모르는 글자는 누르면 소리가 나요</div>
      </div>
    )
  }

  return (
    <div className="exercise-card blend-card">
      <div className="exercise-type-label">{again ? '다시 들어 봐요' : '소리 합치기'}</div>
      <Tiles word={word} cls={i => `${activeIdx === i ? 'active' : ''} ${activeIdx === -2 ? 'whole' : ''}`} />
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

// ── 읽고 찾기: 글자만 보고 읽어서 그림 고르기 (소리는 고른 뒤에) ─────────────────
// 그림이 없는 단어는 소리를 듣고 비슷하게 생긴 단어 중에서 글자를 읽어 고름

export function WordQuiz({ wordId, pool, onDone, onWrong }) {
  const word = words[wordId]
  const usePicture = hasPicture(wordId)
  const [selected, setSelected] = useState(null)
  const revealed = selected !== null
  const correct = selected === wordId
  const options = useRef(null)
  if (!options.current) options.current = shuffle([wordId, ...pickOthers(wordId, pool, usePicture ? hasPicture : undefined)])

  useEffect(() => {
    if (usePicture) return
    const t = setTimeout(() => playWord(wordId), 400)
    return () => { clearTimeout(t); window.speechSynthesis?.cancel() }
  }, [wordId])

  useEffect(() => {
    if (!revealed) return
    const t = setTimeout(() => onDone(correct), afterMs(correct))
    return () => clearTimeout(t)
  }, [revealed])

  function handleSelect(opt) {
    if (revealed) return
    setSelected(opt)
    if (opt !== wordId) onWrong?.()
    playWord(wordId)
  }
  const mark = opt => revealed ? opt === wordId ? 'correct' : opt === selected ? 'wrong' : 'dim' : ''

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">{usePicture ? '읽고 찾기' : '듣고 찾기'}</div>
      {usePicture ? (<>
        <Tiles word={word} onTap={revealed ? null : playPhoneme} cls={() => revealed ? 'whole' : ''} />
        <div className="hint-text">{revealed ? `${wordId} · ${word.ko}` : '읽고 맞는 그림을 골라요'}</div>
        <div className="emoji-options">
          {options.current.map(opt => (
            <button key={opt} className={`emoji-option ${mark(opt)}`} onClick={() => handleSelect(opt)} disabled={revealed}>
              <WordPic word={opt} className="pic-opt" />
            </button>
          ))}
        </div>
      </>) : (<>
        <button className="sound-play-btn" onClick={() => playWord(wordId)}>🔊</button>
        <div className="hint-text">들은 단어를 골라요</div>
        <div className="word-options">
          {options.current.map(opt => (
            <button key={opt} className={`word-option ${mark(opt)}`} onClick={() => handleSelect(opt)} disabled={revealed}>{opt}</button>
          ))}
        </div>
      </>)}
      <div className={`feedback ${correct ? 'correct' : 'wrong'}`}>
        {!revealed ? (usePicture ? <span className="tap-hint">모르는 글자는 누르면 소리가 나요</span> : null) : correct ? `잘했어요! ${word.ko}` : '괜찮아요, 다시 해 봐요'}
      </div>
    </div>
  )
}

// ── 특별 단어 퀴즈: 듣고 글자 고르기 ─────────────────────────────────────────

export function SightQuiz({ word, options, onDone, onWrong }) {
  const [selected, setSelected] = useState(null)
  const opts = useRef(options).current
  const correct = selected === word
  useEffect(() => {
    const t = setTimeout(() => playWord(word), 400)
    return () => clearTimeout(t)
  }, [word])
  useEffect(() => {
    if (selected === null) return
    const t = setTimeout(() => onDone(correct), afterMs(correct))
    return () => clearTimeout(t)
  }, [selected])
  function handleSelect(opt) {
    if (selected !== null) return
    setSelected(opt)
    if (opt !== word) onWrong?.()
    playWord(word)
  }
  return (
    <div className="exercise-card sight-card">
      <div className="exercise-type-label">✨ 특별 단어 찾기</div>
      <button className="sound-play-btn" onClick={() => playWord(word)}>🔊</button>
      <div className="hint-text">들은 단어를 골라요</div>
      <div className="word-options">
        {opts.map(opt => (
          <button key={opt} disabled={selected !== null} onClick={() => handleSelect(opt)}
            className={`word-option ${selected !== null ? opt === word ? 'correct' : opt === selected ? 'wrong' : 'dim' : ''}`}>{opt}</button>
        ))}
      </div>
      {selected !== null && <div className={`feedback ${correct ? 'correct' : 'wrong'}`}>{correct ? '잘했어요! ' : ''}{word} · {sightWords[word]?.ko}</div>}
    </div>
  )
}

// ── 문장 읽기: 혼자 읽고 그림 고르기 → 소리와 뜻 확인 ──────────────────────────

export function SentenceStep({ id, pool, onDone, onWrong }) {
  const st = sentences[id]
  const toks = useRef(sentenceWords(st.text)).current
  const [selected, setSelected] = useState(null)
  const [heard, setHeard] = useState(false)
  const options = useRef(null)
  if (!options.current) {
    const inside = toks.map(x => x.w.toLowerCase())
    options.current = shuffle([st.pic, ...pickOthers(st.pic, pool, w => hasPicture(w) && !inside.includes(w))])
  }
  const correct = selected === st.pic
  const cancelled = useRef(false)
  useEffect(() => { cancelled.current = false; return () => { cancelled.current = true } }, [])

  async function hear() {
    setHeard(false)
    await playSentence(id, st.text)
    if (!cancelled.current) setHeard(true)
  }
  function handleSelect(opt) {
    if (selected !== null) return
    setSelected(opt)
    if (opt !== st.pic) onWrong?.()
    hear()
  }
  return (
    <div className="exercise-card sentence-card">
      <div className="exercise-type-label">📚 문장 읽기</div>
      <div className="sentence">
        {toks.map((x, i) => <button key={i} onClick={() => playWord(x.w)}>{x.t}</button>)}
      </div>
      <div className="hint-text">{selected === null ? '읽고 맞는 그림을 골라요' : st.ko}</div>
      <div className="emoji-options">
        {options.current.map(opt => (
          <button key={opt} disabled={selected !== null} onClick={() => handleSelect(opt)}
            className={`emoji-option ${selected !== null ? opt === st.pic ? 'correct' : opt === selected ? 'wrong' : 'dim' : ''}`}>
            <WordPic word={opt} className="pic-opt" />
          </button>
        ))}
      </div>
      {selected === null
        ? <div className="tap-hint">모르는 단어는 누르면 소리가 나요</div>
        : <div className="sentence-next">
            <button className="btn-secondary" onClick={hear}>🔊 다시 듣기</button>
            <button className="btn-primary" disabled={!heard} onClick={() => onDone(correct)}>다음 ▶</button>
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
        const end = setTimeout(() => onDone(true), 400)
        return () => clearTimeout(end)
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

// 두 번 들려주고 넘어감. 바로 뒤에 SightQuiz로 확인
export function SightWordStep({ word, ko, onDone }) {

  useEffect(() => {
    let cancelled = false
    async function run() {
      await delay(500)
      await playWord(word)
      if (cancelled) return
      await delay(300)
      await playWord(word)
      if (cancelled) return
      await delay(900)
      if (!cancelled) onDone(true)
    }
    run()
    return () => {
      cancelled = true
      window.speechSynthesis?.cancel()
    }
  }, [word])

  return (
    <div className="exercise-card sight-card">
      <div className="exercise-type-label">✨ 특별 단어 (통째로 외워요)</div>
      <button className="speak-word sight" onClick={() => playWord(word)}>{word}</button>
      <div className="speak-ko">{ko}</div>
      <div className="hint-text">🔊 잘 들어보세요</div>
    </div>
  )
}

// ── 짝 비교: 단모음 ↔ 장모음 (매직 e) ─────────────────────────────────────────
// 교재처럼 cap → cape (또는 ran → rain) 를 나란히 보여 주고 둘 다 들려준 뒤, 들은 단어를 고르게 함

export function PairWord({ word, active, from }) {
  // from(짧은 소리 단어)에 새로 붙은 글자를 강조
  let i = 0
  while (from && i < from.length && from[i] === word[i]) i++
  return (
    <span className={`pair-word ${active ? 'active' : ''}`}>
      {from ? <>{word.slice(0, i)}<span className="magic-e">{word[i]}</span>{word.slice(i + 1)}</> : word}
    </span>
  )
}

export function MagicEPair({ short, long, onDone, onWrong }) {
  const magic = long === short + 'e'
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
    const t = setTimeout(() => onDone(selected === target), afterMs(selected === target))
    return () => clearTimeout(t)
  }, [selected])

  function handleSelect(opt) {
    if (phase !== 'quiz' || selected !== null) return
    setSelected(opt)
    if (opt !== target) onWrong?.(target)
    playWord(target)
  }

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">{magic ? '짝꿍 단어 — 끝에 e가 붙으면?' : '짝꿍 단어 — 모음이 하나 더 붙으면?'}</div>
      <div className="pair-row">
        <PairWord word={short} active={active === short} />
        <div className="pair-arrow">→</div>
        <PairWord word={long} active={active === long} from={short} />
      </div>
      {phase === 'listen' && <div className="hint-text">{magic ? 'e가 붙으면 앞의 모음이 긴 소리를 내요' : '모음 둘이 만나면 긴 소리를 내요'}</div>}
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
