// 파닉스 자동 공부 기록 — 파닉스 화면에 들어오면 가족앱 공부 시간(태그 '파닉스')을 자동으로 잼
//  - 30초 안에 나가면 기록하지 않음 (서버도 30초 미만은 버림)
//  - 3분 동안 터치가 없으면 멈추고 "아직 공부 중이야?" → 답이 없으면(2분) 마지막 터치 시점까지만 기록
//    "응"이면 질문 전 3분까지 이어서 셈 (질문이 떠 있던 시간은 빼고)
//  - 다른 앱으로 가거나 화면이 꺼지면(visibilitychange) 바로 멈추고 저장, 돌아오면 새 기록 시작
//  - 가족앱 수동 타이머(localStorage eh_timer, 같은 주소라 보임)가 켜져 있으면 자동 기록은 쉼
//    → 같은 시간이 두 번 기록되지 않게. 수동 타이머가 켜지는 순간 자동 기록은 그때까지로 끝냄
//  - 저장: 서버 함수 phonics_auto_record (같은 id 재전송 무시, 겹치는 기록 빼기, 하루 1시간)
//    보내기 전에 대기열(localStorage)에 넣고 성공하면 지움 → 페이지가 닫혀도 다음에 다시 보냄
//  - 진행 중 기록도 localStorage에 둠 → 브라우저가 앱을 강제로 닫아도 다음에 열 때 마지막 확인 시각까지로 저장
import { supabase, onSyncState } from './sync'

export const MIN_SEC = 30
export const IDLE_MS = 3 * 60 * 1000
export const ASK_WAIT_MS = 2 * 60 * 1000
export const DAY_LIMIT_SEC = 60 * 60
const BEAT_MS = 5000
const CUR_KEY = 'phonics_auto_cur'
const PEND_KEY = 'phonics_auto_pending'
const FAMILY_TIMER_KEY = 'eh_timer'
const TAB = Math.random().toString(36).slice(2)

// 테스트에서 시간을 줄일 수 있게 (주소에 ?autoTimerIdle=…&autoTimerWait=… 밀리초)
const T = { idle: IDLE_MS, wait: ASK_WAIT_MS }
try {
  const q = new URLSearchParams(location.search)
  if (q.get('autoTimerIdle')) T.idle = Number(q.get('autoTimerIdle'))
  if (q.get('autoTimerWait')) T.wait = Number(q.get('autoTimerWait'))
} catch { /* */ }

const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16) }))
const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch { return d } }
const save = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* */ } }

// ── 상태 ──────────────────────────────────────────────
// mode: 'off'(로그인 안 함) | 'manual'(가족앱 타이머 켜짐) | 'running' | 'asking'
//       | 'stopped'(그만할래·답 없음 — 다시 누르면 새로 시작) | 'excluded'(이번 기록 빼기) | 'limit' | 'idle'(화면 안 보임·다른 창)
let uid = null
let mode = 'off'
let cur = null          // { id, uid, tab, start, segStart, accMs, lastTouch, lastSeen, askAt, askAcc, touchAcc }
let todayUsed = 0       // 오늘 이미 기록된 파닉스(초), 시작할 때 서버에서 받음
let todayKey = new Date().toDateString()   // 자정이 지나면 todayUsed를 새로
let notice = null       // { text, at } — 저장 결과 한 줄 알림
const subs = new Set()

function snapshot() {
  return { mode, sec: liveSec(), askAt: cur?.askAt || null, waitMs: T.wait, notice, left: Math.max(0, DAY_LIMIT_SEC - todayUsed - liveSec()) }
}
function emit() { const s = snapshot(); subs.forEach(fn => fn(s)) }
export function onAutoTimer(fn) { subs.add(fn); fn(snapshot()); return () => subs.delete(fn) }
export function getAutoTimer() { return snapshot() }

function liveSec(now = Date.now()) {
  if (!cur) return 0
  if (cur.askAt) return Math.floor(cur.askAcc / 1000)
  return Math.floor((cur.accMs + (cur.segStart ? now - cur.segStart : 0)) / 1000)
}
function persist() { save(CUR_KEY, cur) }
// 가족앱 수동 타이머가 '돌고' 있는지 (일시정지 중이면 그 시간은 수동 타이머에 안 들어가니 자동 기록해도 겹치지 않음)
function familyTimerOn(raw) {
  const t = raw === undefined ? load(FAMILY_TIMER_KEY, null) : (() => { try { return JSON.parse(raw) } catch { return null } })()
  return !!(t && t.segStart)
}
let lastRemoteCheck = 0
let otherDeviceSince = 0   // 다른 기기에서 가족앱 타이머가 돌고 있으면 그 시작 시각 (profiles.studying_since)
function say(text) { notice = { text, at: Date.now() }; emit() }

// ── 시작 / 끝 ─────────────────────────────────────────
function canRun() {
  return uid && document.visibilityState === 'visible'
}

function begin() {
  if (!canRun() || cur) return
  if (familyTimerOn() || otherDeviceSince) { mode = 'manual'; emit(); return }
  // 다른 창(탭)에서 이미 재고 있으면 이 창은 쉼
  const other = load(CUR_KEY, null)
  if (other && other.tab !== TAB && Date.now() - other.lastSeen < BEAT_MS * 3) { mode = 'idle'; emit(); return }
  if (other) closeStale(other)
  if (todayUsed >= DAY_LIMIT_SEC - MIN_SEC) { mode = 'limit'; emit(); return }
  const now = Date.now()
  cur = { id: uuid(), uid, tab: TAB, start: now, segStart: now, accMs: 0, lastTouch: now, lastSeen: now, askAt: null }
  mode = 'running'
  persist(); emit()
}

// 기록을 끝내고 대기열에 넣음. how: 'now'(지금까지) | 'touch'(마지막 터치까지) | 'ask'(질문 직전까지)
function finish(how, reason) {
  if (!cur) return null
  const now = Date.now()
  let end, ms
  if (how === 'touch') {
    end = cur.lastTouch
    ms = cur.askAt ? cur.touchAcc : cur.accMs + Math.max(0, cur.lastTouch - (cur.segStart || cur.lastTouch))
  } else if (cur.askAt) {
    end = cur.askAt; ms = cur.askAcc
  } else {
    end = now; ms = cur.accMs + (cur.segStart ? now - cur.segStart : 0)
  }
  return queue(end, ms, reason)
}

function queue(end, ms, reason) {
  const sec = Math.min(Math.floor(ms / 1000), Math.max(0, DAY_LIMIT_SEC - todayUsed))
  const rec = { id: cur.id, uid: cur.uid, start: cur.start, end, sec }
  cur = null; persist()
  if (sec >= MIN_SEC && end - rec.start >= MIN_SEC * 1000) {
    save(PEND_KEY, [...load(PEND_KEY, []).filter(r => r.id !== rec.id), rec])
    todayUsed += sec
    flush(reason)
  }
  return rec
}

// 강제로 닫혔던 기록(페이지가 갑자기 꺼짐): 마지막 확인(5초마다) 시각까지.
// 그 전에 3분 넘게 터치가 없었으면 마지막 터치까지만
function closeStale(c) {
  cur = c
  if (cur.askAt) { finish('touch', 'stale'); return }
  const seg = cur.segStart || cur.lastSeen
  if (cur.lastSeen - cur.lastTouch > T.idle) queue(cur.lastTouch, cur.accMs + Math.max(0, cur.lastTouch - seg), 'stale')
  else queue(cur.lastSeen, cur.accMs + Math.max(0, cur.lastSeen - seg), 'stale')
}

// ── 대기열 보내기 ─────────────────────────────────────
let flushing = false
let flushAgain = false
// 다시 보내도 소용없는 오류(서버 규칙에 걸림 등)인지. 연결 문제·로그인 만료·서버 함수가 아직 없음(PGRST…)은 나중에 다시 보냄
function permanent(error) {
  const code = String(error?.code || '')
  return !!code && !code.startsWith('PGRST') && !/not_signed_in|JWT/i.test(String(error.message))
}
async function flush(reason) {
  if (!uid) return
  if (flushing) { flushAgain = true; return }   // 보내는 중에 새 기록이 들어오면 끝난 뒤 이어서 보냄
  flushing = true
  try {
    const tried = new Set()
    for (;;) {
      flushAgain = false
      const cut = Date.now() - 2 * 86400000   // 이틀 넘게 못 보낸 기록은 버림 (서버도 받지 않음)
      save(PEND_KEY, load(PEND_KEY, []).filter(r => r.end > cut))
      const r = load(PEND_KEY, []).find(x => x.uid === uid && !tried.has(x.id))   // 다른 계정 기록은 그 계정으로 로그인했을 때
      if (!r) { if (flushAgain) continue; break }
      tried.add(r.id)
      const { data, error } = await supabase.rpc('phonics_auto_record', {
        p_id: r.id, p_start: new Date(r.start).toISOString(), p_end: new Date(r.end).toISOString(), p_sec: r.sec,
        p_sent: new Date().toISOString(),
      })
      if (error) {
        console.warn('[auto timer]', error)
        if (!permanent(error)) break      // 연결 문제 → 다음에 다시 (순서대로)
      }
      save(PEND_KEY, load(PEND_KEY, []).filter(x => x.id !== r.id))
      if (!error && reason !== 'stale' && reason !== 'hidden') report(data)
    }
  } finally {
    flushing = false
  }
}

function fmt(sec) {
  const m = Math.floor(sec / 60), s = sec % 60
  return m ? (s ? `${m}분 ${s}초` : `${m}분`) : `${s}초`
}
function report(d) {
  if (!d) return
  if (d.status === 'saved') say(`파닉스 ${fmt(d.sec)} 기록했어요${d.bonus ? ` · 보너스 +${fmt(d.bonus)}` : ''}`)
  else if (d.status === 'overlap') say('같은 시간에 다른 기록이 있어서 저장하지 않았어요')
  else if (d.status === 'limit') say('오늘 파닉스 1시간을 다 채웠어요')
}

async function loadTodayUsed() {
  const d = new Date(); const from = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const { data, error } = await supabase.from('study_sessions').select('duration_sec')
    .eq('tag', '파닉스').gte('started_at', from.toISOString())
  if (error) return
  todayKey = d.toDateString()
  todayUsed = (data || []).reduce((a, r) => a + (r.duration_sec || 0), 0)
    + load(PEND_KEY, []).filter(r => r.uid === uid && r.start >= from.getTime()).reduce((a, r) => a + r.sec, 0)
  if (mode === 'running' && liveSec() >= DAY_LIMIT_SEC - todayUsed) limitHit()
  // 다른 기기에서 가족앱 타이머가 돌고 있으면(12시간 이내) 자동 기록은 쉼 — 서버도 그 시간은 빼고 저장
  const { data: me } = await supabase.from('profiles').select('studying_since').eq('id', uid).maybeSingle()
  const since = me?.studying_since ? Date.parse(me.studying_since) : 0
  otherDeviceSince = since && Date.now() - since < 12 * 3600000 && !familyTimerOn() ? since : 0
  if (otherDeviceSince && cur) { finish(cur.askAt ? 'touch' : 'now', 'manual'); mode = 'manual' }
  else if (otherDeviceSince && mode !== 'off') mode = 'manual'
  else if (!otherDeviceSince && mode === 'manual' && !familyTimerOn()) { mode = 'idle'; begin() }
  emit()
}
function limitHit() { finish('now', 'limit'); mode = 'limit'; emit() }

// ── 화면에서 부르는 것 ─────────────────────────────────
/** "응, 하고 있어" */
export function answerStill() {
  if (!cur?.askAt) return
  const now = Date.now()
  cur.accMs = cur.askAcc; cur.segStart = now; cur.lastTouch = now; cur.askAt = null
  mode = 'running'; persist(); emit()
}
/** "아니, 그만할래" — 마지막 터치까지 기록 */
export function answerStop() {
  if (!cur?.askAt) return
  finish('touch', 'user'); mode = 'stopped'; emit()
}
/** 이번 기록 빼기 — 저장하지 않고 버림 (이번에 화면에 있는 동안은 다시 재지 않음) */
export function excludeCurrent() {
  cur = null; persist(); mode = 'excluded'
  say('이번 기록은 빼 둘게요')
}
/** 빼 둔 걸 다시 켜기 */
export function resumeAuto() {
  if (mode !== 'excluded' && mode !== 'stopped') return
  mode = 'idle'; begin(); emit()
}

// ── 감시 ──────────────────────────────────────────────
function touch() {
  // 멈춘 뒤(그만할래·답 없음) 다시 화면을 누르면 공부를 이어 가는 것 → 새 기록 시작 (빼기를 누른 때는 제외)
  if (!cur && mode === 'stopped') { mode = 'idle'; begin(); return }
  if (!cur || cur.askAt) return
  cur.lastTouch = Date.now()
}

function tick() {
  if (document.visibilityState !== 'visible') return
  const now = Date.now()
  if (new Date(now).toDateString() !== todayKey) {
    // 자정이 지남: 오늘 한도를 새로 (지금 재는 기록은 서버에서 시작한 날 쪽에 들어감)
    todayKey = new Date(now).toDateString(); todayUsed = 0
    if (mode === 'limit') { mode = 'idle'; begin() }
    if (uid) loadTodayUsed()
  }
  // 다른 기기 타이머 때문에 쉬는 중이면 1분마다 끝났는지 확인
  if (otherDeviceSince && uid && now - lastRemoteCheck > 60000) { lastRemoteCheck = now; loadTodayUsed() }
  if (cur && !cur.askAt) {
    if (now - cur.lastTouch >= T.idle) {
      // 3분 동안 터치 없음 → 멈추고 묻기
      const askAt = cur.lastTouch + T.idle
      cur.askAcc = cur.accMs + Math.max(0, askAt - cur.segStart)
      cur.touchAcc = cur.accMs + Math.max(0, cur.lastTouch - cur.segStart)
      cur.accMs = cur.askAcc; cur.segStart = null; cur.askAt = askAt
      mode = 'asking'; persist(); emit()
      return
    }
    if (liveSec(now) >= DAY_LIMIT_SEC - todayUsed) { limitHit(); return }
    cur.lastSeen = now
    if (now - (cur._saved || 0) >= BEAT_MS) { cur._saved = now; persist() }
    emit()
  } else if (cur?.askAt && now - cur.askAt >= T.wait) {
    // 답이 없으면 마지막 터치까지만
    finish('touch', 'user'); mode = 'stopped'
    say('답이 없어서 마지막으로 누른 때까지만 기록했어요')
  }
}

function onVisibility() {
  if (document.visibilityState === 'visible') {
    if (cur) closeStale(cur)            // (보통은 hidden 때 이미 저장됨)
    if (mode !== 'off') { mode = 'idle'; begin(); loadTodayUsed(); flush() }
    emit()
  } else {
    if (cur) finish(cur.askAt ? 'touch' : 'now', 'hidden')
    if (mode !== 'off' && mode !== 'manual') mode = 'idle'
    emit()
  }
}

function onStorage(e) {
  if (e.key !== FAMILY_TIMER_KEY) return
  if (familyTimerOn(e.newValue)) {
    // 가족앱 수동 타이머가 돌기 시작함 → 자동 기록은 지금까지로 끝
    if (cur) finish(cur.askAt ? 'touch' : 'now', 'manual')
    mode = 'manual'; emit()
  } else if (mode === 'manual' && !otherDeviceSince) {
    // 수동 타이머가 꺼지거나 일시정지됨 → 자동 기록 다시
    mode = 'idle'; begin(); emit()
  }
}

let started = false
export function startAutoTimer() {
  if (started) return
  started = true
  ;['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(ev =>
    window.addEventListener(ev, touch, { capture: true, passive: true }))
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', () => {
    if (cur) finish(cur.askAt ? 'touch' : 'now', 'hidden')
    if (mode !== 'off' && mode !== 'manual') mode = 'idle'
  })
  // 뒤로 가기로 되살아난 페이지(bfcache)는 visibilitychange가 안 올 수 있어 다시 시작
  window.addEventListener('pageshow', (e) => { if (e.persisted && document.visibilityState === 'visible') onVisibility() })
  window.addEventListener('storage', onStorage)
  window.addEventListener('online', () => flush())
  setInterval(tick, 1000)

  onSyncState(s => {
    if (s.email) {
      supabase.auth.getSession().then(({ data }) => {
        const id = data.session?.user?.id || null
        if (!id || id === uid) return
        if (cur && cur.uid !== id) finish('now', 'hidden')
        uid = id
        if (mode === 'off') mode = 'idle'
        begin(); loadTodayUsed(); flush()
      })
    } else if (s.status === 'off' && uid) {
      if (cur) finish('now', 'hidden')
      uid = null; mode = 'off'; emit()
    }
  })
}
