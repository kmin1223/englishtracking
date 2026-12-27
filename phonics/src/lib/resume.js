// 하다 만 수업 이어 하기 — 이 기기에만 보관 (기기 간 진도는 storage.js)
import { stepsValid } from './steps'
const KEY = 'phonics_resume_v1'
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* 저장 공간이 없으면 이어 하기만 안 됨 */ } }

/** 그날 수업을 하다 만 자리. 진도가 이미 넘어갔거나 내용이 바뀌었으면 null */
export function getResume(profile) {
  const r = load()[profile?.id]
  if (!r || profile.finished || r.day !== (profile.currentDay || 1) || !stepsValid(r.steps) || !(r.idx > 0 && r.idx < r.steps.length)) return null
  return r
}
export function saveResume(profileId, r) { save({ ...load(), [profileId]: r }) }
export function clearResume(profileId) { const d = load(); delete d[profileId]; save(d) }
