import { useState, useEffect, useRef } from 'react'
import { playPhoneme, playWord, playVoice, preloadVoice, preloadPhonemes, preloadWords, stopAudio } from '../lib/audio'
import { voice } from '../data/voice'
import { vowels, VOWELS } from '../data/vowels'
import { WordPic } from './Exercises'

// 모음 소리 만화: 글자 친구가 움직이며 한국어 목소리로 설명. 장면 목록(script)을 차례로 보여 줌
//  id: a e i o u (한 글자 두 소리) · team (모음 둘) · end (끝에 오는 모음)
const EMOJI = { teen: '🧑', got: '🎁', go: '🏃', he: '👦' }
const PAIR = { a: ['cap', 'cape'], e: ['ten', 'teen'], i: ['kit', 'kite'], o: ['hop', 'hope'], u: ['cut', 'cute'] }
const GAME = { a: ['hat', 'game'], e: ['pen', 'bee'], i: ['pin', 'bike'], o: ['pot', 'nose'], u: ['cup', 'cute'] }

// 장면: [화면 상태, 할 일들]. 할 일 = 'v:목소리' 'p:음소' 'w:단어' 또는 쉬는 시간(ms)
function script(id, game) {
  const S = []
  const word = (short, long, at, add, lines) => {
    const base = { kind: 'word', short, long, at, add }
    S.push([{ ...base, step: 0 }, [...lines.intro, `w:${short}`, 300]])
    S.push([{ ...base, step: 1 }, [`v:${lines.come}`]])
    S.push([{ ...base, step: 2 }, [`v:${lines.do}`, `w:${long}`, 300]])
    if (lines.quiet) S.push([{ ...base, step: 3 }, [`v:${lines.quiet}`]])
    S.push([{ ...base, step: 0, compare: true }, ['v:again', `w:${short}`, 250]])
    S.push([{ ...base, step: 3, compare: true }, [`w:${long}`, 700]])
  }
  if (id === 'team') {
    S.push([{ kind: 'hello', v: 'o', pal: 'a' }, ['v:team-hi']])
    word('got', 'goat', 1, 2, { intro: [], come: 'team-in', do: 'team-do' })
    word('ran', 'rain', 1, 2, { intro: [], come: 'team-in', do: 'team-do' })
  } else if (id === 'end') {
    S.push([{ kind: 'hello', v: 'o' }, ['v:end-hi']])
    for (const [a, b] of [['got', 'go'], ['hen', 'he']]) {
      const base = { kind: 'leave', short: a, long: b }
      S.push([{ ...base, step: 0 }, [`w:${a}`, 300]])
      S.push([{ ...base, step: 1 }, ['v:end-go']])
      S.push([{ ...base, step: 2 }, ['v:end-do', `w:${b}`, 300, `w:${b}`, 600]])
    }
  } else {
    const x = vowels[id]
    S.push([{ kind: 'hello', v: id }, [`v:hi-${id}`]])
    for (const len of ['short', 'long']) {
      const s = { kind: 'sound', v: id, len }
      S.push([s, [`v:${len}`, `p:${x[len].sound}`, 250, `p:${x[len].sound}`]])
      S.push([{ ...s, repeat: true }, ['v:repeat', `p:${x[len].sound}`, 1500]])
      S.push([{ ...s, pic: true }, [`w:${x[len].word}`, 600]])
    }
    S.push([{ kind: 'both', v: id }, ['v:both']])
    const [a, b] = PAIR[id]
    if (id === 'e') word(a, b, 1, 2, { intro: ['v:magic-word'], come: 'pal-in', do: 'pal-do' })
    else word(a, b, 1, 3, { intro: ['v:magic-word'], come: 'magic-in', do: 'magic-do', quiet: 'magic-quiet' })
    if (game) for (const [k, w] of GAME[id].entries()) S.push([{ kind: 'game', v: id, word: w, long: k === 1, first: k === 0 }, [...(k === 0 ? ['v:game'] : []), `w:${w}`, 'ask']])
  }
  S.push([{ kind: 'bye', v: VOWELS.includes(id) ? id : 'o' }, ['v:bye']])
  return S
}

/** 눈·입이 있는 글자 친구. tone: plain | short(파랑) | long(주황) | magic(보라 마법사) */
export function Buddy({ ch, tone = 'plain', talk = false, hush = false, className = '' }) {
  return (
    <svg className={`buddy ${tone} ${talk ? 'talk' : ''} ${hush ? 'hush' : ''} ${className}`} viewBox="0 0 100 128" aria-hidden="true">
      <ellipse className="b-shadow" cx="50" cy="123" rx="26" ry="4" />
      <path className="b-leg" d="M38 104 v14 h-7 M62 104 v14 h7" />
      {tone === 'magic' && <path className="b-wand" d="M88 74 L98 42" />}
      <rect className="b-body" x="10" y="22" width="80" height="86" rx="32" />
      <circle cx="37" cy="41" r="8.5" fill="#fff" /><circle cx="63" cy="41" r="8.5" fill="#fff" />
      <g className="b-eyes"><circle cx="38" cy="42" r="4.5" /><circle cx="62" cy="42" r="4.5" /></g>
      {hush ? <path className="b-line" d="M44 56 h12" /> : <ellipse className="b-mouth" cx="50" cy="57" rx="7" ry="4" />}
      <text x="50" y="99" textAnchor="middle">{ch}</text>
      {tone === 'magic' && <><path className="b-hat" d="M22 28 Q50 16 78 28 L70 24 L54 -2 L32 23 Z" /><text className="b-star" x="98" y="46" textAnchor="middle">✦</text></>}
    </svg>
  )
}
const Tile = ({ ch, cls = '' }) => <span className={`mv-tile ${cls}`}>{ch}</span>
const Pic = ({ w, k }) => <div className="mv-pic" key={k || w}><WordPic word={w} emoji={EMOJI[w]} /><b>{w}</b></div>

function Stage({ s, talking, onPick, picked }) {
  if (s.kind === 'hello' || s.kind === 'bye') return (
    <div className="mv-center"><Buddy ch={s.v} talk={talking} className={s.kind === 'bye' ? 'dance' : 'hop'} />{s.pal && <Buddy ch={s.pal} className="hop late" />}
      {s.kind === 'bye' && [0, 1, 2, 3, 4, 5].map(i => <i key={i} className="mv-confetti" style={{ '--i': i }}>★</i>)}</div>
  )
  if (s.kind === 'sound') return (
    <div className="mv-center"><div className={`mv-wave ${s.len} ${talking ? 'on' : ''}`}><Buddy ch={s.v} tone={s.len} talk={talking} /></div>
      {s.repeat && <span className="mv-kid">🧒<i>🎤</i></span>}{s.pic && <Pic w={vowels[s.v][s.len].word} />}</div>
  )
  if (s.kind === 'both') return (
    <div className="mv-center">{['short', 'long'].map(len => <div className="mv-col" key={len}><Buddy ch={s.v} tone={len} talk={talking} className={len === 'long' ? 'hop late' : 'hop'} /><WordPic word={vowels[s.v][len].word} /></div>)}</div>
  )
  if (s.kind === 'word') {
    const L = [...s.long], on = s.step >= 2, w = on ? s.long : s.short, magic = s.add === L.length - 1
    return (
      <div className="mv-word"><Pic w={w} />
        <div className="mv-row">{L.map((ch, i) => i === s.at
          ? <Buddy key={i} ch={ch} tone={on ? 'long' : 'short'} talk={talking && s.step !== 3} className={s.step === 2 ? 'zap' : ''} />
          : i === s.add
            ? <span key={i} className={`mv-guest s${s.step} ${s.compare ? 'quick' : ''}`}><Buddy ch={ch} tone={magic ? 'magic' : 'plain'} hush={s.step >= 2} talk={s.step === 1} />{s.step === 3 && !s.compare && <i className="mv-shh">🤫</i>}</span>
            : <Tile key={i} ch={ch} />)}
          {s.step === 2 && <i className="mv-spark">✨</i>}
        </div>
      </div>
    )
  }
  if (s.kind === 'leave') {
    const L = [...s.short]
    return (
      <div className="mv-word"><Pic w={s.step >= 2 ? s.long : s.short} />
        <div className="mv-row">{L.map((ch, i) => i === 1 ? <Buddy key={i} ch={ch} tone={s.step >= 2 ? 'long' : 'short'} talk={talking} className={s.step === 2 ? 'zap' : ''} /> : <Tile key={i} ch={ch} cls={i === 2 && s.step >= 1 ? 'bye' : ''} />)}</div>
      </div>
    )
  }
  return (   // 맞히기
    <div className="mv-word">
      <button className="sound-play-btn" onClick={() => onPick(null)} aria-label="다시 듣기">🔊</button>
      <div className="mv-picks">{['short', 'long'].map(len => (
        <button key={len} className={`${len} ${picked ? (len === (s.long ? 'long' : 'short') ? 'yes' : picked === len ? 'no' : 'dim') : ''}`} onClick={() => onPick(len)} aria-label={len === 'short' ? '짧은 소리' : '긴 소리'}>
          <Buddy ch={s.v} tone={len} /><WordPic word={vowels[s.v][len].word} />
        </button>))}</div>
    </div>
  )
}

export default function VowelMovie({ id, game = false, onDone, onBack }) {
  const S = useRef(null)
  if (!S.current) S.current = script(id, game)
  const list = S.current
  const [at, setAt] = useState(0)
  const [run, setRun] = useState(0)          // 다시 틀 때마다 +1
  const [paused, setPaused] = useState(false)
  const [talking, setTalking] = useState(false)
  const [say, setSay] = useState('')
  const [picked, setPicked] = useState(null)
  const answer = useRef(null)
  const early = useRef(null)                // 소리가 다 나오기 전에 고른 답 (버리지 않고 바로 채점)
  const over = at >= list.length
  const scene = list[Math.min(at, list.length - 1)][0]

  useEffect(() => {
    const all = list.flatMap(([, todo]) => todo).filter(x => typeof x === 'string'), of = k => [...new Set(all.filter(x => x.startsWith(k)).map(x => x.slice(2)))]
    preloadVoice([...of('v:'), ...(game ? ['right', 'wrong'] : [])]); preloadPhonemes(of('p:')); preloadWords(of('w:'))
  }, [])

  useEffect(() => {
    if (over || paused) return
    let gone = false, timer = null
    const rest = ms => new Promise(r => { timer = setTimeout(r, ms) })
    const act = async x => {
      if (typeof x === 'number') return rest(x)
      const [k, v] = [x.slice(0, 1), x.slice(2)]
      if (k === 'v') setSay(voice[v])
      setTalking(true)
      await (k === 'v' ? playVoice(v) : k === 'p' ? playPhoneme(v) : playWord(v))
      if (!gone) setTalking(false)
    }
    ;(async () => {
      const [s, todo] = list[at]
      setPicked(null); setSay(''); early.current = null
      await rest(350)
      for (const x of todo) {
        if (gone) return
        if (x !== 'ask') { if (early.current) continue; await act(x); if (!gone) await rest(180); continue }
        for (;;) {           // 고를 때까지 기다림. null = 다시 듣기
          const got = early.current || await new Promise(r => { answer.current = r })
          answer.current = early.current = null
          if (gone) return
          if (got === null) { await act(`w:${s.word}`); if (gone) return; continue }
          setPicked(got)
          const ok = (got === 'long') === s.long
          await act(ok ? 'v:right' : 'v:wrong')
          if (gone) return
          await act(`w:${s.word}`)
          if (gone) return
          await rest(400)
          if (ok) break
          setPicked(null)
        }
      }
      if (!gone) setAt(at + 1)
    })()
    return () => { gone = true; clearTimeout(timer); answer.current = null; setTalking(false); stopAudio() }
  }, [at, run, paused])

  const pick = x => {
    if (answer.current) answer.current(x)
    else if (x && !picked) { early.current = x; stopAudio() }
  }
  const go = n => { setPaused(false); setAt(Math.max(0, Math.min(list.length, n))); setRun(r => r + 1) }
  return (
    <div className="exercise-card movie">
      <div className="mv-stage" key={over ? 'over' : `${scene.kind}${scene.short || ''}${scene.word || ''}${scene.len || ''}`}>
        <Stage s={scene} talking={talking} picked={picked} onPick={pick} />
        {paused && <button className="mv-cover" onClick={() => setPaused(false)} aria-label="계속 보기">▶</button>}
        {over && <div className="mv-cover"><button onClick={() => go(0)} aria-label="처음부터 다시 보기">🔁</button><button className="next" onClick={() => onDone(true)} aria-label="다음">▶</button></div>}
      </div>
      <div className="mv-say">{over ? '' : say}</div>
      <div className="mv-dots" aria-hidden="true"><i style={{ width: `${Math.min(1, at / list.length) * 100}%` }} /></div>
      <div className="mv-ctrl">
        {onBack && <button onClick={onBack} aria-label="나가기">✕</button>}
        <button onClick={() => go(at - 1)} disabled={at === 0} aria-label="앞 장면">⏮</button>
        <button className="main" onClick={() => over ? go(0) : setPaused(p => !p)} aria-label={over ? '다시 보기' : paused ? '계속' : '멈춤'}>{over ? '🔁' : paused ? '▶' : '⏸'}</button>
        <button onClick={() => over ? onDone(true) : go(at + 1)} aria-label="다음 장면">⏭</button>
      </div>
    </div>
  )
}
