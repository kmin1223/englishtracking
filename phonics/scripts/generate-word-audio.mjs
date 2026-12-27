// 단어 발음 MP3 일괄 생성 (Microsoft Edge 신경망 TTS)
// 사용법: node scripts/generate-word-audio.mjs
// 출력: public/sounds/words/{단어소문자}.mp3
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import { mkdirSync, existsSync, createWriteStream } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT_DIR = join(__dirname, '..', 'public', 'sounds', 'words')
mkdirSync(OUT_DIR, { recursive: true })

// curriculum.js에서 단어 목록 추출
const curriculum = await import('../src/data/curriculum.js')
const wordList = new Set()
for (const w of Object.keys(curriculum.words)) wordList.add(w)
for (const w of Object.keys(curriculum.sightWords)) wordList.add(w)
for (const info of Object.values(curriculum.letterInfo)) wordList.add(info.keyword)

const VOICE = 'en-US-JennyNeural'
const RATE = '-25%' // 아이용으로 천천히

console.log(`${wordList.size}개 단어 생성 시작...`)

const tts = new MsEdgeTTS()
await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)

let done = 0
for (const word of wordList) {
  const file = join(OUT_DIR, `${word.toLowerCase()}.mp3`)
  if (existsSync(file)) { done++; continue }
  const { audioStream } = await tts.toStream(word, { rate: RATE })
  await new Promise((resolve, reject) => {
    const ws = createWriteStream(file)
    audioStream.pipe(ws)
    ws.on('finish', resolve)
    ws.on('error', reject)
  })
  done++
  if (done % 25 === 0) console.log(`${done}/${wordList.size}`)
}
// 문장 읽기 (src/data/sentences.js) → public/sounds/sentences/{id}.mp3
const { sentences } = await import('../src/data/sentences.js')
const S_DIR = join(__dirname, '..', 'public', 'sounds', 'sentences')
mkdirSync(S_DIR, { recursive: true })
for (const [id, s] of Object.entries(sentences)) {
  const file = join(S_DIR, `${id}.mp3`)
  if (existsSync(file)) continue
  const { audioStream } = await tts.toStream(s.text.replace(/"/g, ''), { rate: RATE })
  await new Promise((resolve, reject) => {
    const ws = createWriteStream(file)
    audioStream.pipe(ws)
    ws.on('finish', resolve)
    ws.on('error', reject)
  })
}
// 한국어 설명 목소리 (src/data/voice.js) → public/sounds/ko/{id}.mp3
const { voice } = await import('../src/data/voice.js')
const K_DIR = join(__dirname, '..', 'public', 'sounds', 'ko')
mkdirSync(K_DIR, { recursive: true })
const ko = new MsEdgeTTS()
await ko.setMetadata('ko-KR-SunHiNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
for (const [id, text] of Object.entries(voice)) {
  const file = join(K_DIR, `${id}.mp3`)
  if (existsSync(file)) continue
  const { audioStream } = await ko.toStream(text, { rate: '-6%', pitch: '+12%' })
  await new Promise((resolve, reject) => {
    const ws = createWriteStream(file)
    audioStream.pipe(ws)
    ws.on('finish', resolve)
    ws.on('error', reject)
  })
}
console.log(`완료: ${done}개 → ${OUT_DIR}`)
process.exit(0)
