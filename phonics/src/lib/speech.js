// 단어/문장 TTS (grammar-app에서 검증된 패턴)
let _voices = []

function loadVoices() {
  _voices = window.speechSynthesis.getVoices()
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  loadVoices()
  window.speechSynthesis.addEventListener('voiceschanged', loadVoices)
}

// iOS: speechSynthesis는 사용자 터치 이벤트 안에서 최소 1회 호출해야 잠금 해제됨.
// 반드시 버튼 onClick 등 제스처 핸들러 안에서 동기적으로 호출할 것.
let unlocked = false
export function unlockSpeech() {
  const synth = window.speechSynthesis
  if (!synth || unlocked) return
  unlocked = true
  synth.resume()
  const u = new SpeechSynthesisUtterance(' ')
  u.volume = 0
  u.lang = 'en-US'
  synth.speak(u)
}

// 음성 목록이 로드될 때까지 대기 (비동기 로딩하는 브라우저 대응)
function waitForVoices() {
  return new Promise(resolve => {
    if (_voices.length > 0) { resolve(); return }
    const timer = setTimeout(() => { loadVoices(); resolve() }, 1500)
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      clearTimeout(timer)
      loadVoices()
      resolve()
    }, { once: true })
  })
}

function pickEnglishVoice() {
  if (_voices.length === 0) loadVoices()
  // english-app에서 검증된 우선순위: 로컬 영어 음성 → 아무 영어 음성
  return _voices.find(v => v.lang.replace('_', '-').startsWith('en') && v.localService) ||
         _voices.find(v => v.lang.replace('_', '-').startsWith('en')) ||
         null
}

export function speak(text, rate = 0.8) {
  return new Promise(async resolve => {
    const synth = window.speechSynthesis
    if (!synth) { resolve(); return }

    // 첫 호출 시 한국어 기본 음성이 선택되는 것 방지
    await waitForVoices()

    // 재생 중일 때만 cancel — idle 상태에서 cancel하면 Android에서 오작동
    if (synth.speaking || synth.pending) synth.cancel()

    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'en-US'
    u.rate = rate
    u.volume = 1
    u.pitch = 1

    const voice = pickEnglishVoice()
    if (voice) {
      u.voice = voice
      u.lang = voice.lang
    }

    let done = false
    function finish() {
      if (done) return
      done = true
      clearInterval(ka)
      clearTimeout(fb)
      resolve()
    }

    // Android Chrome: TTS가 중간에 묵음 일시정지되는 버그 방지
    const ka = setInterval(() => { if (synth.paused) synth.resume() }, 2000)

    // onend 미발화 시 탈출용 타임아웃
    const ms = Math.min(Math.max(text.length * 150, 3000), 15000)
    const fb = setTimeout(finish, ms)

    u.onend = finish
    u.onerror = finish

    synth.speak(u)
  })
}
