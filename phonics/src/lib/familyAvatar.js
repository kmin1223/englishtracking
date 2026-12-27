// 가족앱 아바타 연동 — 가족앱에서 키운 3D 캐릭터(직업·장비·레벨)를 파닉스에서도 보여 줌
//  - 정보: profiles 표의 avatar_class / avatar_equip / avatar_level_max (로그인한 본인 줄만 읽힘, RLS)
//  - 그림: 가족앱의 ../avatar3d/av3d.js 로 사진을 찍어 씀 (three.js는 index.html의 importmap으로 가족앱 것을 공유)
//  - 가족앱 주소 아래(/englishtracking/phonics/)에서만 동작. 안 되면(오프라인·오래된 기기) null → 이모지 그대로
import { supabase } from './sync'

const BASE = import.meta.env.BASE_URL
const IN_FAMILY = BASE !== '/'
const FAMILY = IN_FAMILY ? new URL('../', location.origin + BASE).href : null
const INFO_KEY = 'phonics_family_avatar'
const PIC_KEY = 'phonics_family_avatar_pic'

// 가족앱 index.html과 같은 규칙 (레벨 → 무기 단계)
const avTier = (lv) => (lv >= 50 ? 3 : lv >= 30 ? 2 : lv >= 10 ? 1 : 0)
// 가족앱 배경(AV_BG)의 바탕색 — 동그란 배지 배경으로 씀
const BG = { bg_night: '#042C53', bg_forest: '#173404', bg_desert: '#FAC775', bg_castle: '#26215C', bg_ocean: '#185FA5',
  bg_snow: '#B5D4F4', bg_volcano: '#4A1B0C', bg_throne: '#4A1B0C', bg_space: '#26215C' }

let state = load(INFO_KEY)          // { cls, equip, level }
let pic = load(PIC_KEY)             // { key, face, full } — 얼굴·어깨 사진(작은 동그라미용), 전신 사진(완료 화면용)
const subs = new Set()
function load(k) { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 저장 공간 부족 등 */ } }
function emit() { subs.forEach(fn => fn(getFamilyAvatar())) }

/** { face, full, level, bg } 또는 null */
export function getFamilyAvatar() {
  if (!state?.cls || !pic?.face) return null
  return { face: pic.face, full: pic.full, level: state.level, bg: BG[state.equip?.bg] || BG.bg_night }
}
export function onFamilyAvatar(fn) { subs.add(fn); return () => subs.delete(fn) }

let items = null
async function loadItems() {
  if (items) return items
  const r = await fetch(`${FAMILY}avatar/items.json`)
  const j = await r.json()
  const list = Array.isArray(j) ? j : (j.items || [])
  items = new Map(list.map(it => [it.id, it]))
  return items
}

// 가족앱 avLook과 같은 모양 정보
async function lookOf(a) {
  const eq = a.equip || {}
  const cls = a.cls || 'knight'
  const it = await loadItems().catch(() => new Map())
  const mine = (id) => (id && (it.get(id) || {}).cls === cls ? id : null)   // 이 캐릭터 전용 아이템만
  const glow = eq.glow || (/^weapon_/.test(eq.weapon || '') ? eq.weapon : null)
  return { cls, tier: avTier(a.level || 1), shape: mine(eq.weapon), weapon: glow, dye: eq.dye || null,
    cape: eq.cape || null, head: mine(eq.head), pet: eq.pet || null }
}

let busy = false
/** 로그인돼 있으면 서버에서 최신 아바타를 받아 사진을 다시 찍음 (바뀐 게 없으면 그대로) */
export async function refreshFamilyAvatar() {
  if (!IN_FAMILY || busy) return
  busy = true
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    const { data, error } = await supabase.from('profiles')
      .select('avatar_class, avatar_equip, avatar_level_max').eq('id', session.user.id).maybeSingle()
    if (error || !data) return
    state = { cls: data.avatar_class || null, equip: data.avatar_equip || {}, level: data.avatar_level_max || 1 }
    save(INFO_KEY, state)
    if (!state.cls) { emit(); return }   // 가족앱에서 아직 캐릭터를 안 고름
    const look = await lookOf(state)
    const key = 'v2' + JSON.stringify(look)   // 캐릭터 모델이 바뀌면 숫자를 올려 사진을 다시 찍음
    if (pic?.key === key) { emit(); return }
    const m = await import(/* @vite-ignore */ `${FAMILY}avatar3d/av3d.js`)
    if (!m.supported()) return
    const face = await m.snapshot({ ...look, crop: true }, { w: 220, h: 220 })
    const full = await m.snapshot(look, { w: 300, h: 360 })
    pic = { key, face, full }
    save(PIC_KEY, pic)
    emit()
  } catch (e) {
    console.warn('[family avatar]', e)
  } finally {
    busy = false
  }
}

/** 로그아웃하면 지움 */
export function clearFamilyAvatar() {
  state = null; pic = null
  try { localStorage.removeItem(INFO_KEY); localStorage.removeItem(PIC_KEY) } catch { /* */ }
  emit()
}
