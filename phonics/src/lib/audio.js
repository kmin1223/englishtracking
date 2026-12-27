// 오디오 재생 (번들된 MP3 — 오프라인 작동, 기기 TTS 불필요)
import { speak } from './speech'

// 앱이 하위 경로(/englishtracking/phonics/)에 있어도 파일을 찾도록 빌드 기준 경로 사용
const BASE = import.meta.env.BASE_URL

const cache = {}

function getAudio(src) {
  if (!cache[src]) {
    cache[src] = new Audio(src)
    cache[src].preload = 'auto'
  }
  return cache[src]
}

// 음소 (블렌딩·글자 소개용): /sounds/phonemes/{id}.mp3
export function playPhoneme(letter) {
  return playFile(`${BASE}sounds/phonemes/${letter}.mp3`)
}

// 단어 발음: 번들 MP3 우선, 없으면 TTS 폴백
// (iOS는 TTS가 무음 모드·오디오 세션 문제로 자주 침묵 → MP3가 기본)
export function playWord(text) {
  return playFile(`${BASE}sounds/words/${text.toLowerCase()}.mp3`).then(ok => {
    if (ok === false) return speak(text)
  })
}

// 문장: /sounds/sentences/{id}.mp3
export function playSentence(id, text) {
  return playFile(`${BASE}sounds/sentences/${id}.mp3`).then(ok => {
    if (ok === false) return speak(text)
  })
}
// 한국어 설명: /sounds/ko/{id}.mp3 (data/voice.js)
export function playVoice(id) { return playFile(`${BASE}sounds/ko/${id}.mp3`, 9000) }
export function preloadVoice(ids) { ids.forEach(id => getAudio(`${BASE}sounds/ko/${id}.mp3`)) }
export function preloadSentences(ids) { ids.forEach(id => getAudio(`${BASE}sounds/sentences/${id}.mp3`)) }

// 지금 나오고 있는 소리 (한 번에 하나만 — 🔊를 여러 번 눌러도 겹치지 않게)
let current = null

/** 나오던 소리를 멈춤 (학습에서 나갈 때 등). 기다리던 쪽은 바로 다음으로 넘어감 */
export function stopAudio() {
  if (!current) return
  const c = current
  current = null
  c.audio.pause()
  c.finish('stopped')
}

// resolve(true) = 정상 재생 완료, resolve(false) = 재생 실패(→ TTS 폴백), resolve('stopped') = 다른 소리/나가기로 중단
function playFile(src, limit = 5000) {
  stopAudio()
  return new Promise(resolve => {
    const a = getAudio(src)
    a.currentTime = 0
    let done = false
    const finish = ok => {
      if (done) return
      done = true
      clearTimeout(fb)
      a.removeEventListener('ended', onEnd)
      a.removeEventListener('error', onErr)
      if (current?.audio === a) current = null
      resolve(ok)
    }
    const onEnd = () => finish(true)
    const onErr = () => finish(false)
    // 재생 실패 대비 타임아웃
    const fb = setTimeout(onEnd, limit)
    a.addEventListener('ended', onEnd)
    a.addEventListener('error', onErr)
    current = { audio: a, finish }
    a.play().catch(onErr)
  })
}

// 레슨 시작 시 그날 필요한 소리 미리 로드
export function preloadPhonemes(letters) {
  letters.forEach(l => {
    getAudio(`${BASE}sounds/phonemes/${l}.mp3`)
  })
}

export function preloadWords(wordsArr) {
  wordsArr.forEach(w => {
    getAudio(`${BASE}sounds/words/${w.toLowerCase()}.mp3`)
  })
}
