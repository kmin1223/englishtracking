// 학습 진도 저장소
// 1차 저장: 기기 localStorage (오프라인에서도 동작)
// 로그인 시: sync.js가 Supabase(phonics_progress 테이블)와 동기화
//   - 프로필마다 updatedAt(ms)을 기록해 기기 간 병합 시 최신 쪽을 채택
//   - 삭제한 프로필 id는 deleted에 남겨 다른 기기에서 되살아나지 않게 함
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
    createdAt: new Date().toISOString().split('T')[0],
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
    data.profiles[idx] = { ...profile, updatedAt: Date.now() }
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
  const p = getProfile(id)
  if (!p) return null
  const today = new Date().toISOString().split('T')[0]
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().split('T')[0] })()
  let updated = { ...p }
  let changed = false
  if (updated.todayDate !== today) { updated = { ...updated, todayDate: today }; changed = true }
  const last = updated.streak.lastStudyDate
  if (last && last !== today && last !== yesterday && updated.streak.current > 0) {
    updated = { ...updated, streak: { ...updated.streak, current: 0 } }
    changed = true
  }
  // 바뀐 게 없으면 저장하지 않음 (updatedAt이 괜히 올라가 다른 기기의 진도를 덮어쓰는 것 방지)
  if (changed) updateProfile(updated)
  return getProfile(id)
}

export function markStudyDone(profile) {
  const today = new Date().toISOString().split('T')[0]
  const yesterday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().split('T')[0] })()
  let streak = profile.streak.current
  if (profile.streak.lastStudyDate === yesterday) streak += 1
  else if (profile.streak.lastStudyDate !== today) streak = 1
  const updated = { ...profile, streak: { current: streak, lastStudyDate: today } }
  updateProfile(updated)
  return updated
}

/** 두 데이터 병합: 프로필별로 updatedAt이 큰 쪽, 삭제 목록은 합집합 */
export function mergeData(a, b) {
  const deleted = [...new Set([...(a.deleted || []), ...(b.deleted || [])])]
  const byId = new Map()
  for (const p of [...(a.profiles || []), ...(b.profiles || [])]) {
    if (deleted.includes(p.id)) continue
    const cur = byId.get(p.id)
    if (!cur || (p.updatedAt || 0) > (cur.updatedAt || 0)) byId.set(p.id, p)
  }
  const profiles = [...byId.values()].sort((x, y) => Number(x.id) - Number(y.id))
  return { profiles, deleted }
}
