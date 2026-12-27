// 학습 진도 저장소
// 1차 저장: 기기 localStorage (오프라인에서도 동작)
// 로그인 시: sync.js가 Supabase(phonics_progress 테이블)와 동기화
//   - 프로필마다 updatedAt(ms), 단어 카드마다 t(ms)를 기록해 기기 간 병합 (mergeProfiles)
//   - 삭제한 프로필 id는 deleted에 남겨 다른 기기에서 되살아나지 않게 함
import { todayStr, daysFromNow } from './srs'

const KEY = 'phonics_app_v1'

const listeners = new Set()
/** 데이터가 바뀔 때 호출될 콜백 등록 (source: 'local' | 'remote') */
export function onDataChange(fn) { listeners.add(fn); return () => listeners.delete(fn) }

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY)) || {}
    return { profiles: d.profiles || [], deleted: d.deleted || [] }
  } catch { return { profiles: [], deleted: [] } }
}

function save(data, source = 'local') {
  localStorage.setItem(KEY, JSON.stringify(data))
  listeners.forEach(fn => fn(source))
}

/** 동기화용: 전체 데이터 읽기/교체 */
export function getAllData() { return load() }
export function replaceAllData(data) { save(data, 'remote') }
/** 다른 주소에서 넘겨받은 진도를 병합 (로그인돼 있으면 서버에도 올라감) */
export function importData(data) {
  save(mergeData(load(), { profiles: data.profiles || [], deleted: data.deleted || [] }))
}

export function getProfiles() { return load().profiles }

export function createProfile(name, avatar) {
  const data = load()
  const profile = {
    id: Date.now().toString(), name, avatar,
    createdAt: todayStr(),
    progress: {},        // wordId(or 'letter:s') → SRS 카드
    letters: {},         // 배운 글자: { s: true, a: true }
    streak: { current: 0, lastStudyDate: null },
    currentDay: 1,
    todayDate: null,
    updatedAt: Date.now(),
  }
  data.profiles.push(profile)
  save(data)
  return profile
}

export function getProfile(id) {
  return load().profiles.find(p => p.id === id) || null
}

export function updateProfile(profile) {
  const data = load()
  const idx = data.profiles.findIndex(p => p.id === profile.id)
  if (idx >= 0) {
    // 그사이 다른 기기에서 받아 둔 진도를 덮어쓰지 않게 합쳐서 저장
    data.profiles[idx] = mergeProfiles({ ...profile, updatedAt: Date.now() }, data.profiles[idx])
    save(data)
  }
}

export function deleteProfile(id) {
  const data = load()
  data.profiles = data.profiles.filter(p => p.id !== id)
  if (!data.deleted.includes(id)) data.deleted.push(id)
  save(data)
}

export function refreshProfile(id) {
  // 보여 주기용: 연속 학습이 끊겼으면 0으로. 저장하지 않음
  // (열기만 해도 저장하면 updatedAt이 올라가 옛 기기의 진도가 최신으로 둔갑함)
  const p = getProfile(id)
  if (!p) return null
  const last = p.streak.lastStudyDate
  if (last && last !== todayStr() && last !== daysFromNow(-1) && p.streak.current > 0) {
    return { ...p, streak: { ...p.streak, current: 0 } }
  }
  return p
}

export function markStudyDone(profile) {
  const today = todayStr()
  const yesterday = daysFromNow(-1)
  let streak = profile.streak.current
  if (profile.streak.lastStudyDate === yesterday) streak += 1
  else if (profile.streak.lastStudyDate !== today) streak = 1
  const updated = { ...profile, streak: { current: streak, lastStudyDate: today } }
  updateProfile(updated)
  return updated
}

/**
 * 같은 프로필의 두 기록을 합침 — 어느 쪽에서 배운 것도 잃지 않게
 *  진행한 날은 큰 쪽, 배운 글자는 합집합, 단어 카드는 단어마다 나중에 푼 쪽, 이름 등 나머지는 updatedAt이 큰 쪽
 */
export function mergeProfiles(a, b) {
  const [n, o] = (b.updatedAt || 0) > (a.updatedAt || 0) ? [b, a] : [a, b]
  const progress = { ...(o.progress || {}), ...(n.progress || {}) }
  for (const w of Object.keys(o.progress || {})) {
    const x = n.progress?.[w], y = o.progress[w]
    if (!x) continue
    const newer = (x.t || y.t) ? (y.t || 0) > (x.t || 0) : (y.repetitions || 0) > (x.repetitions || 0)
    if (newer) progress[w] = y
  }
  const sn = n.streak || { current: 0, lastStudyDate: null }, so = o.streak || sn
  const dn = sn.lastStudyDate || '', dl = so.lastStudyDate || ''
  const streak = dl > dn || (dl === dn && so.current > sn.current) ? so : sn
  const merged = { ...n, progress, letters: { ...(o.letters || {}), ...(n.letters || {}) }, streak, currentDay: Math.max(n.currentDay || 1, o.currentDay || 1) }
  if (n.finished || o.finished) merged.finished = true
  return merged
}

/** 내용이 같은지 (항목 순서는 무시) */
export function sameData(a, b) {
  const norm = v => Array.isArray(v) ? v.map(norm) : v && typeof v === 'object'
    ? Object.keys(v).sort().reduce((o, k) => { if (v[k] !== undefined) o[k] = norm(v[k]); return o }, {}) : v
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

/** 두 데이터 병합: 프로필별로 합치고, 삭제 목록은 합집합 */
export function mergeData(a, b) {
  const deleted = [...new Set([...(a.deleted || []), ...(b.deleted || [])])]
  const byId = new Map()
  for (const p of [...(a.profiles || []), ...(b.profiles || [])]) {
    if (deleted.includes(p.id)) continue
    const cur = byId.get(p.id)
    byId.set(p.id, cur ? mergeProfiles(cur, p) : p)
  }
  const profiles = [...byId.values()].sort((x, y) => Number(x.id) - Number(y.id))
  return { profiles, deleted }
}
