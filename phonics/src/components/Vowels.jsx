import { useState, useEffect, useRef } from 'react'
import { playPhoneme, playWord, playVoice, stopAudio } from '../lib/audio'
import { words } from '../data/curriculum'
import { VOWELS, vowels, openWords, vowelOf } from '../data/vowels'
import { WordPic, Tiles, PairWord } from './Exercises'
import VowelMovie, { Buddy } from './VowelMovie'

const delay = ms => new Promise(r => setTimeout(r, ms))
const LABEL = { short: '짧은 소리', long: '긴 소리' }

/** 소리 여러 개를 차례로. 새로 누르거나 화면을 떠나면 앞의 것은 멈춤 */
function useSequence() {
  const turn = useRef(0)
  useEffect(() => () => { turn.current++; stopAudio() }, [])
  return async (list, gap = 300) => {
    const me = ++turn.current
    for (const play of list) {
      if (turn.current !== me) return false
      await play()
      await delay(gap)
    }
    return turn.current === me
  }
}

function SoundCard({ v, len, active, onClick, disabled }) {
  const x = vowels[v][len]
  return (
    <button className={`vowel-card ${len} ${active ? 'active' : ''}`} onClick={onClick} disabled={disabled}>
      <span className="vowel-len">{LABEL[len]}</span>
      <span className="vowel-letter">{v}</span>
      <span className="vowel-ko">{x.ko}</span>
      <WordPic word={x.word} className="pic-sm" />
      <span className="vowel-word">{x.word}</span>
    </button>
  )
}

// ── 수업: 한 글자, 두 소리 ──────────────────────────────────────────────────
export function VowelTwo({ vowel, onDone, again = false }) {
  const [active, setActive] = useState(null)
  const [ready, setReady] = useState(false)
  const run = useSequence()
  const say = len => {
    const x = vowels[vowel][len]
    return [async () => { setActive(len); await playPhoneme(x.sound) }, () => playPhoneme(x.sound), () => playWord(x.word)]
  }
  useEffect(() => {
    run([() => delay(300), ...say('short'), ...say('long')]).then(ok => { if (ok) { setActive(null); setReady(true) } })
  }, [])
  function tap(len) { run(say(len)).then(ok => { if (ok) setActive(null) }) }

  return (
    <div className="exercise-card">
      <div className="exercise-type-label">{again ? '다시 들어 봐요' : '한 글자, 두 소리'}</div>
      <div className="vowel-title"><b>{vowel}</b>는 소리가 두 개예요</div>
      <div className="vowel-cards">
        {['short', 'long'].map(len => <SoundCard key={len} v={vowel} len={len} active={active === len} disabled={!ready} onClick={() => tap(len)} />)}
      </div>
      <div className="hint-text small">긴 소리는 글자 이름과 같은 소리예요{ready && <><br />누르면 다시 들려요</>}</div>
      <button className="btn-primary" disabled={!ready} onClick={() => onDone(true)}>다음 ▶</button>
    </div>
  )
}

// ── 수업·복습: 듣고 짧은 소리인지 긴 소리인지 고르기 ─────────────────────────
let asked = false   // 문제 설명 목소리는 앱을 켠 동안 처음 한 번만
export function VowelSort({ wordId, onDone }) {
  const x = vowelOf(wordId)
  const answer = x.long ? 'long' : 'short'
  const [selected, setSelected] = useState(null)
  const ok = selected === answer
  useEffect(() => {
    let gone = false
    const t = setTimeout(async () => {
      if (!asked) { asked = true; if (await playVoice('ask') === 'stopped' || gone) return }
      playWord(wordId)
    }, 400)
    return () => { gone = true; clearTimeout(t); stopAudio() }
  }, [])
  useEffect(() => {
    if (!selected) return
    const t = setTimeout(() => onDone(ok), ok ? 1900 : 2800)
    return () => clearTimeout(t)
  }, [selected])
  function choose(len) {
    if (selected) return
    setSelected(len)
    playWord(wordId)
  }
  return (
    <div className="exercise-card">
      <div className="exercise-type-label">짧은 소리? 긴 소리?</div>
      {selected
        ? <Tiles word={words[wordId]} cls={i => i === x.i ? `vowel-${answer}` : ''} />
        : <button className="sound-play-btn" onClick={() => playWord(wordId)}>🔊</button>}
      <div className="hint-text">{selected ? words[wordId].ko : <>잘 듣고 <b>{x.v}</b> 소리를 골라요</>}</div>
      <div className="vowel-choices">
        {['short', 'long'].map(len => (
          <button key={len} disabled={!!selected} onClick={() => choose(len)}
            className={`vowel-choice ${len} ${selected ? len === answer ? 'correct' : len === selected ? 'wrong' : 'dim' : ''}`}>
            <span className="vowel-len">{LABEL[len]}</span>
            <span className="vowel-ko">{vowels[x.v][len].ko}</span>
            <WordPic word={vowels[x.v][len].word} className="pic-sm" />
            <span className="vowel-word">{vowels[x.v][len].word}</span>
          </button>
        ))}
      </div>
      <div className={`feedback ${ok ? 'correct' : 'wrong'}`}>{selected ? ok ? '잘했어요!' : `${LABEL[answer]}예요` : ''}</div>
    </div>
  )
}

function OpenPairs({ playing, onTap, disabled }) {
  return (
    <div className="open-pairs">
      {openWords.map(([a, b]) => (
        <button key={b} disabled={disabled} className={playing === b ? 'active' : ''} onClick={() => onTap(a, b)}>
          {a} <i>→</i> {b.slice(0, -1)}<b>{b.slice(-1)}</b>
        </button>
      ))}
    </div>
  )
}

// ── 홈에서 여는 설명 화면 ────────────────────────────────────────────────────
export function VowelGuide({ profile, onBack }) {
  const [movie, setMovie] = useState(null)
  const [v, setV] = useState('a')
  const [active, setActive] = useState(null)
  const run = useSequence()
  const x = vowels[v]
  const day = profile.finished ? Infinity : profile.currentDay || 1
  function play(key, list) {
    setActive(key)
    run(list).then(ok => { if (ok) setActive(null) })
  }
  const pair = (a, b) => (
    <button key={b} className="guide-pair" onClick={() => play(b, [() => playWord(a), () => playWord(b)])}>
      <PairWord word={a} active={active === b} /><span className="pair-arrow">→</span><PairWord word={b} from={a} active={active === b} />
    </button>
  )
  if (movie) return <div className="screen lesson-screen"><VowelMovie id={movie} game onDone={() => setMovie(null)} onBack={() => setMovie(null)} /></div>
  return (
    <div className="screen vowel-guide">
      <div className="guide-head"><button className="back-btn" onClick={onBack} aria-label="뒤로">◀</button><h1>모음 소리</h1></div>
      <div className="movie-list">
        {VOWELS.map(k => <button key={k} onClick={() => { play(null, []); stopAudio(); setMovie(k) }} aria-label={`${k} 만화 보기`}><Buddy ch={k} /><span>▶</span></button>)}
        <button className="wide" onClick={() => { stopAudio(); setMovie('team') }} aria-label="모음 둘 만화 보기"><Buddy ch="o" tone="long" /><Buddy ch="a" hush /><span>▶</span></button>
        <button className="wide" onClick={() => { stopAudio(); setMovie('end') }} aria-label="끝에 오는 모음 만화 보기"><b>g</b><Buddy ch="o" tone="long" /><span>▶</span></button>
      </div>
      <h2 className="guide-sub">눌러서 들어요</h2>
      <div className="vowel-tabs">
        {VOWELS.map(k => <button key={k} className={k === v ? 'on' : ''} aria-pressed={k === v} onClick={() => { play(null, []); stopAudio(); setV(k) }}>{k}</button>)}
      </div>
      <section className="guide-box">
        <div className="vowel-cards">
          {['short', 'long'].map(len => <SoundCard key={len} v={v} len={len} active={active === len} onClick={() => play(len, [() => playPhoneme(x[len].sound), () => playPhoneme(x[len].sound), () => playWord(x[len].word)])} />)}
        </div>
        <div className="guide-note">그림을 누르면 소리가 나요. 한글은 비슷한 소리를 적은 거예요.</div>
        {x.note && <div className="guide-note">{x.note}</div>}
        {day < x.from && <div className="guide-note soon">긴 소리는 {x.from}일째에 배워요. 지금은 구경만 해도 좋아요.</div>}
        <h2>긴 소리는 이렇게 써요</h2>
        <div className="guide-spell">
          {x.spell.map(([s, w]) => <button key={s} className={active === s ? 'active' : ''} onClick={() => play(s, [() => playWord(w)])}><b>{s}</b><WordPic word={w} className="pic-sm" /><span>{w}</span></button>)}
        </div>
        <h2>들으면서 비교해요</h2>
        <div className="guide-pairs">{x.pairs.map(([a, b]) => pair(a, b))}</div>
      </section>
      <details className="guide-box">
        <summary>어른이 읽는 설명</summary>
        <div className="guide-note">긴 소리는 길게 끄는 소리가 아니라 글자 이름과 같은 소리예요.</div>
        <h2>언제 긴 소리가 날까요?</h2>
        <div className="guide-rule"><span>1</span><div>끝에 <b>e</b>가 붙으면 앞의 모음이 긴 소리가 나요. e는 소리가 안 나요.</div></div>
        {pair('cap', 'cape')}
        <div className="guide-rule"><span>2</span><div>모음 둘이 나란히 있으면 앞 모음이 긴 소리가 날 때가 많아요.</div></div>
        {pair('got', 'goat')}
        <div className="guide-rule"><span>3</span><div>짧은 단어에서 모음이 맨 끝에 오면 긴 소리가 나요.</div></div>
        <OpenPairs playing={active} onTap={(a, b) => play(b, [() => playWord(a), () => playWord(b)])} />
        <div className="guide-note">have, said처럼 규칙과 다른 단어도 있어요. 그런 단어는 특별 단어로 따로 외워요.</div>
      </details>
    </div>
  )
}
