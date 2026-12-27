// 수업·복습 순서 만들기 (화면과 상관없는 규칙)
//  - 새 단어: 2~3개씩 묶어 [소리 합치기 → 따라 읽기] 를 하고, 그 묶음을 섞어서 '읽고 찾기' (방금 본 그림을 고르지 않게)
//  - 아는 단어: 소리를 먼저 들려주지 않고 바로 '읽고 찾기'
//  - 틀리면: 바로 다시 알려 주고, 몇 단계 뒤에 한 번 더 (단어마다 최대 2번)
import { words, letterInfo, sightWords, days } from '../data/curriculum'
import { sentences, sentencesOfDay } from '../data/sentences'
import { learnedSightWords, isFinished } from './review'
import { vowels, vowelOf, sortable, sortVowels, introVowel, learnedVowels, OPEN_DAY } from '../data/vowels'

const CHUNK = 3
export const MAX_RETRY = 2

function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/** 듣고 짧은/긴 소리 고르기 n개: 짧은 것과 긴 것을 번갈아 (배운 단어에서, 모자라면 전체에서) */
export function vowelSorts(vs, n, pool) {
  if (!vs.length) return []
  const pick = (v, long, not) => {
    const fits = w => { const x = sortable(w); return x && x.v === v && x.long === long && !not.has(w) }
    const known = [...new Set(pool)].filter(fits)
    return shuffle(known.length ? known : Object.keys(words).filter(fits))[0]
  }
  const order = shuffle(vs), used = new Set(), flip = Math.random() < 0.5
  const out = []
  for (let i = 0; i < n; i++) {
    const long = (i % 2 === 0) === flip
    const w = pick(order[i % order.length], long, used)
    if (w) { used.add(w); out.push({ kind: 'vowelSort', word: w }) }
  }
  return shuffle(out)
}

export function buildLessonSteps(dayData, progress = {}, warmup = null) {
  const steps = []
  if (warmup) {
    for (const l of warmup.letters) steps.push({ kind: 'soundQuiz', letter: l, warmup: true })
    for (const w of warmup.words) steps.push({ kind: 'wordQuiz', word: w, warmup: true })
    for (const s of warmup.sight) steps.push({ kind: 'sightQuiz', word: s, warmup: true })
    // 그날 따로 연습하지 않을 때만, 배운 모음에서 하나
    if (!sortVowels(dayData.day).length) for (const s of vowelSorts(learnedVowels(dayData.day - 1), 1, Object.keys(progress))) steps.push({ ...s, warmup: true })
  }
  const two = introVowel(dayData.day)
  if (two) steps.push({ kind: 'vowelTwo', vowel: two })
  for (const l of dayData.newLetters || []) {
    steps.push({ kind: 'letterIntro', letter: l })
    steps.push({ kind: 'soundQuiz', letter: l })
  }
  const list = dayData.words || []
  if (dayData.type === 'lesson') {
    for (let i = 0; i < list.length;) {
      const size = list.length - i === CHUNK + 1 ? 2 : CHUNK   // 마지막에 한 단어만 남지 않게 (7개 = 3·2·2)
      const chunk = list.slice(i, i + size)
      i += size
      const fresh = chunk.filter(w => !progress[w])
      for (const w of fresh) steps.push({ kind: 'blend', word: w }, { kind: 'speak', word: w })
      let quiz = shuffle(chunk)
      // 방금 배운 단어가 바로 문제로 나오지 않게
      const last = fresh[fresh.length - 1]
      if (last && quiz.length > 1 && quiz[0] === last) quiz = [...quiz.slice(1), last]
      for (const w of quiz) steps.push({ kind: 'wordQuiz', word: w })
    }
    for (const [short, long] of dayData.pairs || []) steps.push({ kind: 'pair', short, long })
  } else {
    for (const w of shuffle(list)) steps.push({ kind: 'wordQuiz', word: w })
    for (const s of dayData.sight || []) steps.push({ kind: 'sightWord', word: s })
    for (const s of shuffle(dayData.sight || [])) steps.push({ kind: 'sightQuiz', word: s })
  }
  steps.push(...vowelSorts(sortVowels(dayData.day), dayData.type === 'review' ? 5 : 3, [...Object.keys(progress), ...list]))
  if (dayData.day === OPEN_DAY) steps.push({ kind: 'openVowel' }, { kind: 'sightQuiz', word: 'go' }, { kind: 'sightQuiz', word: 'he' })
  for (const id of sentencesOfDay(dayData.day)) steps.push({ kind: 'sentence', id })
  return steps
}

export function buildReviewSteps(wordIds, profile) {
  const steps = wordIds.map(w => ({ kind: 'wordQuiz', word: w }))
  const upto = isFinished(profile) ? days.length : (profile.currentDay || 1) - 1
  if (wordIds.length >= 5) steps.push(...vowelSorts(learnedVowels(upto), 2, Object.keys(profile.progress || {})))
  const done = Object.keys(sentences).filter(id => sentences[id].day <= upto)
  if (wordIds.length >= 5 && done.length) steps.push({ kind: 'sentence', id: shuffle(done)[0] })
  return steps
}

/** 틀렸을 때: 바로 다시 알려 주기 + 몇 단계 뒤 다시 풀기 */
export function requeue(steps, idx) {
  const step = steps[idx]
  const retry = (step.retry || 0) + 1
  if (retry > MAX_RETRY) return steps
  const teach = { wordQuiz: { kind: 'blend', word: step.word, again: true }, soundQuiz: { kind: 'letterIntro', letter: step.letter, again: true }, sightQuiz: { kind: 'sightWord', word: step.word, again: true }, vowelSort: { kind: 'vowelTwo', vowel: vowelOf(step.word)?.v, again: true } }[step.kind]
  const out = [...steps]
  if (teach) out.splice(idx + 1, 0, teach)
  out.splice(Math.min(idx + (teach ? 5 : 4), out.length), 0, { ...step, retry })
  return out
}

export function stepsValid(steps) {
  return Array.isArray(steps) && steps.length > 0 && steps.every(s =>
    s.kind === 'openVowel' ? true : s.kind === 'vowelTwo' ? vowels[s.vowel] : s.kind === 'vowelSort' ? vowelOf(s.word) : s.kind === 'sentence' ? sentences[s.id] : s.kind === 'pair' ? words[s.short] && words[s.long]
      : s.letter ? letterInfo[s.letter] : s.kind.startsWith('sight') ? sightWords[s.word] : words[s.word])
}

// ── 보기 고르기: 글자가 비슷한 단어 우선 (첫 글자만 보고 찍지 못하게) ──────────
// 그림이나 뜻이 비슷해 헷갈리는 짝은 같이 내지 않음
const ALIKE = [
  'hat cap', 'boat ship', 'home house', 'cup mug glass', 'rat mouse', 'dish plate', 'rock stone', 'pup dog', 'hen chick bird', 'rug mat',
  'tub bath', 'run ran jog', 'sit sat', 'kid boy man men dad cop', 'bag case', 'hop jump', 'sled slide', 'truck van', 'foot feet', 'bud seed plant',
  'tap pat', 'nap bed snore crib', 'tree pine wood log', 'bug bee', 'lake sea beach wave', 'red pink', 'ride bike', 'plane jet', 'joy smile fun',
  'fog smoke', 'pot pan stove', 'food eat', 'girl kid', 'eat bite', 'read book', 'swim dive', 'ram goat', 'mad sad', 'bun bake', 'hot stove', 'gift box',
  'whip whisk mix', 'cut chop', 'rain wet', 'vine plant', 'hide cave', 'tent camp', 'sip cup glass milk', 'fan cool', 'ring bride', 'look see', 'track train',
].map(x => x.split(' '))
export const alike = (a, b) => (words[a] && words[b] && words[a].ko === words[b].ko) || ALIKE.some(g => g.includes(a) && g.includes(b))

export function similarity(a, b) {
  const A = words[a].graphemes, B = words[b].graphemes
  const vowel = gs => (gs.find(g => g.s && /^[aeiou]|^long|^book/.test(g.s)) || {}).s
  const end = gs => gs.filter(g => g.s).slice(-1)[0]?.s
  return (A[0].s === B[0].s ? 1 : 0) + (end(A) === end(B) ? 1 : 0) + (vowel(A) === vowel(B) ? 1.5 : 0) + (A.length === B.length ? 0.5 : 0)
}

/** wordId와 함께 낼 보기 2개. pool = 배운 단어 */
export function pickOthers(wordId, pool, ok = () => true) {
  const fits = w => w !== wordId && words[w] && ok(w) && !alike(w, wordId)
  let list = [...new Set(pool)].filter(fits)
  if (list.length < 4) list = Object.keys(words).filter(fits)
  const near = shuffle(list).sort((a, b) => similarity(b, wordId) - similarity(a, wordId)).slice(0, 5)
  // 모음 길이만 다른 닮은 단어(cape ↔ cap)를 배웠으면 하나는 꼭 넣음
  const me = vowelOf(wordId), frame = w => { const g = words[w].graphemes.filter(x => x.s); return (g[0].s === words[wordId].graphemes[0].s ? 1 : 0) + (g[g.length - 1].s === words[wordId].graphemes.filter(x => x.s).slice(-1)[0].s ? 1 : 0) }
  const other = me ? shuffle([...new Set(pool)].filter(fits)).filter(w => { const x = vowelOf(w); return x && x.v === me.v && x.long !== me.long && frame(w) > 0 }).sort((a, b) => frame(b) - frame(a))[0] : null
  const out = other ? [other] : []
  for (const w of shuffle(near)) if (out.length < 2 && !out.includes(w) && !out.some(o => alike(o, w))) out.push(w)
  for (const w of shuffle(list)) if (out.length < 2 && !out.includes(w) && !out.some(o => alike(o, w))) out.push(w)
  return out
}

export function sightOptions(word, profile) {
  const others = shuffle([...new Set(learnedSightWords(profile))].filter(w => w !== word))
  const rest = shuffle(Object.keys(sightWords).filter(w => w !== word && !others.includes(w)))
  return shuffle([word, ...[...others, ...rest].slice(0, 2)])
}
export { shuffle }
