// Supabase 동기화 (가족앱 englishstudy 프로젝트의 phonics_progress 테이블, 계정당 1행)
// - 로그인: 아이 본인 구글 계정. 가족앱과 같은 주소(kmin1223.github.io)에서 열리므로
//   가족앱 로그인 정보(localStorage의 sb-…-auth-token)를 그대로 공유 → 가족앱에 로그인돼 있으면 자동 로그인
// - 로컬 변경 → 1.5초 뒤 업로드 / 앱 시작·화면 복귀 시 서버에서 받아 병합
import { createClient } from '@supabase/supabase-js'
import { getAllData, replaceAllData, mergeData, onDataChange } from './storage'

// 공개(publishable) 키 — 브라우저에 노출되어도 되는 키. 데이터 보호는 테이블 RLS가 담당
const SUPABASE_URL = 'https://mfmvwhnrpbenknljfxyb.supabase.co'
const SUPABASE_KEY = 'sb_publishable_bApZNyhdFSALBTyXwj3gzw_ZhBjLoDg'
const TABLE = 'phonics_progress'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  // 가족앱(supabase-js 기본값)과 같은 방식 — 로그인 후 어느 화면으로 돌아오든 두 앱이 같은 로그인 정보를 읽을 수 있게
  auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  // 자동 공부 기록은 화면을 떠나는 순간 보내므로, 페이지가 닫혀도 요청이 끝까지 가게 keepalive
  global: {
    fetch: (input, init) => fetch(input, String(input.url || input).includes('/rpc/phonics_auto_record') ? { ...init, keepalive: true } : init),
  },
})

// ── 상태 (UI 표시용) ──────────────────────────────────────────────
// status: 'off'(로그인 안 함) | 'syncing' | 'synced' | 'offline' | 'error'
let state = { status: 'off', email: null }
const subs = new Set()
function setState(patch) { state = { ...state, ...patch }; subs.forEach(fn => fn(state)) }
export function getSyncState() { return state }
export function onSyncState(fn) { subs.add(fn); fn(state); return () => subs.delete(fn) }

let userId = null
let pushTimer = null
let dirty = false

async function pull() {
  if (!userId) return
  setState({ status: 'syncing' })
  const { data: row, error } = await supabase.from(TABLE).select('data').eq('user_id', userId).maybeSingle()
  if (error) return fail(error)
  const local = getAllData()
  const merged = mergeData(local, row?.data || {})
  if (JSON.stringify(merged) !== JSON.stringify(local)) replaceAllData(merged)
  // 서버 쪽이 병합 결과와 다르면(이 기기에만 있던 진도 등) 올려 줌
  if (!row || JSON.stringify(merged) !== JSON.stringify(mergeData(row.data || {}, {}))) {
    dirty = true
    await push()
  } else {
    setState({ status: 'synced' })
  }
}

async function push() {
  clearTimeout(pushTimer)
  if (!userId || !dirty) return
  setState({ status: 'syncing' })
  dirty = false
  const { error } = await supabase.from(TABLE).upsert(
    { user_id: userId, data: getAllData(), updated_at: new Date().toISOString() },
    { onConflict: 'user_id' },
  )
  if (error) { dirty = true; return fail(error) }
  setState({ status: 'synced' })
}

function fail(error) {
  console.warn('[sync]', error)
  setState({ status: navigator.onLine ? 'error' : 'offline' })
}

function schedulePush() {
  dirty = true
  if (!userId) return
  clearTimeout(pushTimer)
  pushTimer = setTimeout(push, 1500)
}

// ── 시작 ────────────────────────────────────────────────────────
let started = false
export function startSync() {
  if (started) return
  started = true

  onDataChange(source => { if (source === 'local') schedulePush() })

  supabase.auth.onAuthStateChange((_event, session) => {
    const nextId = session?.user?.id || null
    const changed = nextId !== userId
    userId = nextId
    if (!userId) { setState({ status: 'off', email: null }); return }
    setState({ email: session.user.email })
    // 콜백 안에서 바로 supabase 호출하면 교착될 수 있어 다음 틱으로 미룸
    if (changed) setTimeout(pull, 0)
  })

  // 다른 기기에서 공부한 내용을 받아오도록, 앱이 다시 보일 때 / 인터넷이 다시 연결될 때 동기화
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pull()
    else if (dirty) push()
  })
  window.addEventListener('online', () => pull())
}

export function signIn() {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + import.meta.env.BASE_URL, queryParams: { prompt: 'select_account' } },
  })
}

export async function signOut() {
  if (dirty) await push()
  await supabase.auth.signOut()
}
