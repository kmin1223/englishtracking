// 주소 이전: 예전 주소(Netlify)의 기기 진도를 새 주소(가족앱 /phonics/)로 옮기기
// - 예전 주소 빌드(VITE_MOVED_TO 설정됨): 이 기기 진도를 압축해 #import=… 로 붙여 새 주소로 이동
// - 새 주소: #import=… 가 있으면 풀어서 이 기기 진도와 병합(프로필별 최신 쪽), 주소창에서 지움
// localStorage는 주소(출처)마다 따로라서 이렇게 넘겨 주지 않으면 진도가 이어지지 않음
import { getAllData, importData } from './storage'

const MOVED_TO = import.meta.env.VITE_MOVED_TO
const PREFIX = '#import='

function toB64url(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, c => c.charCodeAt(0))
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
}

// 형식: 'z' + gzip(JSON)  /  압축 미지원 브라우저는 'j' + JSON
async function encode(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj))
  if (typeof CompressionStream === 'function') return 'z' + toB64url(await pipe(raw, new CompressionStream('gzip')))
  return 'j' + toB64url(raw)
}
async function decode(str) {
  const bytes = fromB64url(str.slice(1))
  const raw = str[0] === 'z' ? await pipe(bytes, new DecompressionStream('gzip')) : bytes
  return JSON.parse(new TextDecoder().decode(raw))
}

/** 앱 시작 전에 호출. 새 주소로 이동 중이면 true (화면을 그리지 않음) */
export async function handleMigration() {
  if (MOVED_TO) {
    const data = getAllData()
    let target = MOVED_TO
    if (data.profiles.length) {
      try { target += PREFIX + await encode(data) } catch (e) { console.warn('[migrate] encode', e) }
    }
    location.replace(target)
    return true
  }

  if (location.hash.startsWith(PREFIX)) {
    try {
      const data = await decode(location.hash.slice(PREFIX.length))
      if (data && Array.isArray(data.profiles)) importData(data)
    } catch (e) { console.warn('[migrate] import', e) }
    history.replaceState(null, '', location.pathname + location.search)
  }
  return false
}
