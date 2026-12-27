// 모음의 짧은 소리·긴 소리 — 수업의 '두 소리' 화면, 짧은/긴 소리 고르기, 홈의 '모음 소리' 화면이 모두 이 자료를 씀
// ko: 비슷한 한글 소리(부모님용 참고), from: 긴 소리를 처음 배우는 날
import { words } from './curriculum.js'

export const VOWELS = ['a', 'e', 'i', 'o', 'u']
export const vowels = {
  a: { from: 39, short: { sound: 'a', word: 'cat', ko: '애' }, long: { sound: 'longa', word: 'cake', ko: '에이' }, spell: [['a-e', 'cake'], ['ai', 'rain'], ['ay', 'day']], pairs: [['cap', 'cape'], ['tap', 'tape'], ['ran', 'rain']] },
  e: { from: 50, short: { sound: 'e', word: 'bed', ko: '에' }, long: { sound: 'longe', word: 'tree', ko: '이-' }, spell: [['ee', 'tree'], ['ea', 'sea']], pairs: [['ten', 'teen'], ['met', 'meet'], ['set', 'seat']] },
  i: { from: 42, short: { sound: 'i', word: 'pig', ko: '이' }, long: { sound: 'longi', word: 'kite', ko: '아이' }, spell: [['i-e', 'kite']], pairs: [['pin', 'pine'], ['kit', 'kite'], ['bit', 'bite']] },
  o: { from: 45, short: { sound: 'o', word: 'hot', ko: '아' }, long: { sound: 'longo', word: 'home', ko: '오우' }, spell: [['o-e', 'home'], ['oa', 'boat']], pairs: [['hop', 'hope'], ['not', 'note'], ['got', 'goat']] },
  u: { from: 47, short: { sound: 'u', word: 'sun', ko: '어' }, long: { sound: 'longu', word: 'cube', ko: '유-' }, spell: [['u-e', 'cube']], pairs: [['cut', 'cute'], ['tub', 'tube']], note: 'tube, June처럼 "우-"로 소리 날 때도 있어요' },
}

// 모음이 단어 끝에 오면 이름 소리 (특별 단어로 먼저 배운 것들)
export const openWords = [['got', 'go'], ['not', 'no'], ['met', 'me'], ['hen', 'he'], ['wet', 'we']]
export const OPEN_DAY = 50

// 그날 '짧은 소리? 긴 소리?'로 낼 모음
const sortDays = { 39: 'a', 40: 'a', 41: 'a', 42: 'i', 43: 'i', 44: 'i', 45: 'o', 46: 'o', 47: 'u', 48: 'aou', 49: 'aiou', 50: 'e', 51: 'e', 52: 'a', 53: 'a', 54: 'o', 57: 'aeiou' }
export const sortVowels = day => [...(sortDays[day] || '')]
export const introVowel = day => VOWELS.find(v => vowels[v].from === day)
/** 두 소리를 이미 배운 모음 (upto = 마친 날) */
export const learnedVowels = upto => VOWELS.filter(v => vowels[v].from <= upto)

const ALL_SOUNDS = new Set([...VOWELS, 'longa', 'longe', 'longi', 'longo', 'longu', 'oo', 'book', 'ar', 'or', 'er', 'oi', 'ou', 'aw'])
/** 모음 소리가 하나뿐인 단어의 { v: 모음, long, i: 타일 자리 }. 그 밖의 소리(oo, ar 등)나 모음이 여럿이면 null */
export function vowelOf(word) {
  const gs = words[word]?.graphemes || []
  const at = gs.map((g, i) => ALL_SOUNDS.has(g.s) ? i : -1).filter(i => i >= 0)
  if (at.length !== 1) return null
  const s = gs[at[0]].s, long = s.startsWith('long'), v = long ? s.slice(4) : s
  return vowels[v] ? { v, long, i: at[0] } : null
}

// 귀로 가르기 애매한 단어는 뺌: ng·nk 앞의 a·i(king, bank), g·s·ng 앞의 o(dog, cross), 두 가지로 읽는 read, 예시로 보여 주는 단어
const UNCLEAR = { a: ['ng', 'nk'], i: ['ng', 'nk'], o: ['g', 's', 'ng'] }
const SKIP = new Set(['read', 'front', ...VOWELS.flatMap(v => [vowels[v].short.word, vowels[v].long.word])])
export function sortable(word) {
  const x = vowelOf(word)
  if (!x || SKIP.has(word)) return null
  if (!x.long && words[word].graphemes[x.i].g !== x.v) return null   // glove처럼 다른 글자가 내는 소리
  const next = words[word].graphemes[x.i + 1]?.s
  return !x.long && UNCLEAR[x.v]?.includes(next) ? null : x
}
