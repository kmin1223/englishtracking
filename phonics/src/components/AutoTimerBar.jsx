// 위쪽 "⏱ 자동 기록 중" 표시 + 누르면 이번 기록 빼기 + "아직 공부 중이야?" 질문
import { useEffect, useState } from 'react'
import { onAutoTimer, answerStill, answerStop, excludeCurrent, resumeAuto } from '../lib/autoTimer'

const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
const ko = (sec) => {
  if (sec >= 3600) return '1시간'
  const m = Math.floor(sec / 60), s = sec % 60
  return m ? (s ? `${m}분 ${s}초` : `${m}분`) : `${s}초`
}

export default function AutoTimerBar() {
  const [t, setT] = useState(null)
  const [open, setOpen] = useState(false)
  const [, force] = useState(0)
  useEffect(() => onAutoTimer(setT), [])
  // 알림 문구는 4초 뒤 사라짐, 질문 남은 시간은 1초마다
  useEffect(() => { const id = setInterval(() => force(n => n + 1), 1000); return () => clearInterval(id) }, [])

  const show = t && t.mode !== 'off' && t.mode !== 'idle'
  useEffect(() => {
    document.body.classList.toggle('has-auto-bar', !!show)
  }, [show])
  useEffect(() => { if (t?.mode !== 'running') setOpen(false) }, [t?.mode])
  if (!t) return null

  const notice = t.notice && Date.now() - t.notice.at < 4000 ? t.notice.text : null
  let pill = null
  if (t.mode === 'asking') {
    pill = <div className="auto-pill">⏸ 잠깐 멈춤 · {clock(t.sec)}</div>
  } else if (t.mode === 'running') {
    pill = <button className="auto-pill on" onClick={() => setOpen(true)} aria-label="자동 기록 중, 눌러서 이번 기록 빼기">
      <span className="auto-dot" aria-hidden="true" />⏱ 자동 기록 중 · {clock(t.sec)}
    </button>
  } else if (t.mode === 'stopped') {
    pill = <button className="auto-pill" onClick={resumeAuto}>⏱ 멈췄어요 · 누르면 다시 기록</button>
  } else if (t.mode === 'excluded') {
    pill = <button className="auto-pill" onClick={resumeAuto}>⏱ 이번엔 기록 안 해요 · 다시 켜기</button>
  } else if (t.mode === 'manual') {
    pill = <div className="auto-pill">⏱ 가족앱 타이머가 기록 중이에요</div>
  } else if (t.mode === 'limit') {
    pill = <div className="auto-pill">⏱ 오늘 파닉스 1시간을 다 채웠어요</div>
  }

  const waitLeft = t.askAt ? Math.max(0, Math.ceil((t.askAt + t.waitMs - Date.now()) / 1000)) : 0

  return (
    <>
      {show && <div className="auto-bar">{pill}</div>}
      {notice && <div className="auto-toast" role="status">{notice}</div>}

      {open && t.mode === 'running' && (
        <div className="exit-overlay" onClick={() => setOpen(false)}>
          <div className="exit-dialog" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="autoTitle">
            <div className="exit-dialog-title" id="autoTitle">⏱ 자동으로 기록하고 있어요</div>
            <div className="exit-dialog-body">
              지금까지 공부한 시간 <b>{ko(t.sec)}</b><br />
              화면을 나가면 가족앱 공부 시간에 저장돼요.<br />
              <small>30초 안에 나가면 저장하지 않아요<br />파닉스는 하루 1시간까지 · 오늘 {ko(t.left)} 남음</small>
            </div>
            <div className="exit-dialog-btns auto-btns">
              <button className="btn-secondary" onClick={() => { excludeCurrent(); setOpen(false) }}>이번 기록 빼기</button>
              <button className="btn-primary" onClick={() => setOpen(false)}>계속 기록</button>
            </div>
          </div>
        </div>
      )}

      {t.mode === 'asking' && (
        <div className="exit-overlay" role="alertdialog" aria-modal="true" aria-labelledby="stillTitle">
          <div className="exit-dialog">
            <div style={{ fontSize: 48 }} aria-hidden="true">🤔</div>
            <div className="exit-dialog-title" id="stillTitle">아직 공부 중이야?</div>
            <div className="exit-dialog-body">3분 동안 화면을 누르지 않았어요.<br /><small>{waitLeft}초 안에 답이 없으면 마지막으로 누른 때까지만 기록해요</small></div>
            <div className="exit-dialog-btns auto-btns">
              <button className="btn-secondary" onClick={answerStop}>아니, 그만할래</button>
              <button className="btn-primary" onClick={answerStill}>응, 하고 있어!</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
