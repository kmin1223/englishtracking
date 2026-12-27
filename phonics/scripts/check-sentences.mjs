// 문장이 그날까지 배운 단어만 쓰는지, 그림이 있는지 확인: node scripts/check-sentences.mjs
import { days, words } from '../src/data/curriculum.js'
import { sentences, sentenceWords } from '../src/data/sentences.js'
import { wordImages } from '../src/data/images.js'
const known = new Set(); const upto = {}
for (const d of days) { [...(d.words || []), ...(d.sight || [])].forEach(w => known.add(w.toLowerCase())); upto[d.day] = new Set(known) }
let bad = 0
for (const [id, s] of Object.entries(sentences)) {
  const ws = sentenceWords(s.text).map(x => x.w.toLowerCase())
  const miss = ws.filter(w => !upto[s.day].has(w))
  if (miss.length) { bad++; console.log(id, '아직 안 배운 단어:', miss.join(' '), '|', s.text) }
  if (!ws.includes(s.pic)) { bad++; console.log(id, '그림 단어가 문장에 없음:', s.pic) }
  if (!wordImages.has(s.pic) && !words[s.pic]?.emoji) { bad++; console.log(id, '그림 없음:', s.pic) }
}
console.log(bad ? `문제 ${bad}개` : `문장 ${Object.keys(sentences).length}개 모두 확인`)
process.exit(bad ? 1 : 0)
