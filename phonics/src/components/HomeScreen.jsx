import { days, TOTAL_DAYS, stageNames, letterInfo } from '../data/curriculum'
import { unlockSpeech } from '../lib/speech'
import Avatar from './Avatar'

const ALL_LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('')

export default function HomeScreen({ profile, reviewCount, dueCount, resume, onRestart, onLesson, onReview, onVowels, onBack }) {
  const finished = !!profile.finished
  const day = profile.currentDay || 1
  const dayData = days[day - 1]
  const learnedLetters = profile.letters || {}
  const learnedCount = Object.keys(learnedLetters).length
  const wordCount = Object.keys(profile.progress || {}).length

  return (
    <div className="screen home-screen">
      <div className="home-header">
        <button className="back-btn avatar-btn" onClick={onBack}><Avatar emoji={profile.avatar} size="md" showLevel /></button>
        <div className="home-greeting">
          <div className="greeting-name">{profile.name}</div>
          {profile.streak.current > 0 && (
            <div className="streak">🔥 {profile.streak.current}일 연속!</div>
          )}
        </div>
      </div>

      <div className="progress-summary">
        <div className="summary-item">
          <div className="summary-num">{learnedCount}</div>
          <div className="summary-label">배운 글자</div>
        </div>
        <div className="summary-item">
          <div className="summary-num">{wordCount}</div>
          <div className="summary-label">배운 단어</div>
        </div>
        <div className="summary-item">
          <div className="summary-num">{day} / {TOTAL_DAYS}</div>
          <div className="summary-label">진행</div>
        </div>
      </div>

      <div className="letter-map">
        {ALL_LETTERS.map(l => (
          <span key={l} className={`letter-cell ${learnedLetters[l] ? 'learned' : ''}`}>{l}</span>
        ))}
      </div>

      {Object.keys(learnedLetters).some(l => l.length > 1) && (
        <div className="grapheme-map">
          {Object.keys(learnedLetters).filter(l => l.length > 1).map(l => (
            <span key={l} className="letter-cell learned grapheme">
              {letterInfo[l]?.display || l}{l === 'oo2' && <small className="grapheme-hint">📖</small>}
            </span>
          ))}
        </div>
      )}

      {finished ? (
        // 마지막 날까지 마친 뒤: 매일 조금씩 복습 (기한 된 단어 + 어려웠던 단어)
        <button className="big-action lesson" onClick={() => { unlockSpeech(); onLesson() }}>
          <span className="action-emoji">🏆</span>
          <span className="action-title">오늘의 복습</span>
          <span className="action-sub">{TOTAL_DAYS}일 완주! 매일 {reviewCount}개 단어로 실력을 지켜요</span>
        </button>
      ) : (<>
      <button className="big-action lesson" onClick={() => { unlockSpeech(); onLesson() }}>
        <span className="action-emoji">{dayData?.type === 'review' ? '⭐' : '📖'}</span>
        <span className="action-title">
          Day {day} {resume ? '이어서 하기' : dayData?.type === 'review' ? '복습의 날!' : '오늘의 학습'}
        </span>
        <span className="action-sub">
          {resume ? `${resume.idx}/${resume.steps.length}까지 했어요 — ` : ''}{dayData?.stage ? `${dayData.stage}단계 · ${stageNames[dayData.stage]}` : ''}
          {dayData?.title
            ? ` — ${dayData.title}`
            : dayData?.type === 'review'
            ? ' — 배운 단어를 다시 만나요'
            : dayData?.newLetters?.length
              ? ` — 새 글자: ${dayData.newLetters.map(l => letterInfo[l]?.display || l).join(', ')}`
              : ' — 새 단어를 배워요'}
        </span>
      </button>
      {resume && <button className="restart-link" onClick={() => { if (confirm('하던 것을 지우고 처음부터 다시 할까요?')) { unlockSpeech(); onRestart() } }}>처음부터 다시 하기</button>}

      <button className="big-action review" onClick={() => { unlockSpeech(); onReview() }} disabled={reviewCount === 0}>
        <span className="action-emoji">🔁</span>
        <span className="action-title">복습하기</span>
        <span className="action-sub">
          {reviewCount > 0 ? dueCount > reviewCount ? `${dueCount}개가 기다려요 — 한 번에 ${reviewCount}개씩` : `${reviewCount}개 단어가 기다려요` : '오늘 복습할 단어가 없어요 — 학습 전에 몸풀기로도 복습해요'}
        </span>
      </button>
      </>)}

      <button className="vowel-link" onClick={() => { unlockSpeech(); onVowels() }}>
        <span className="vowel-link-letters">a e i o u</span>
        <span><b>모음 소리</b><small>짧은 소리와 긴 소리를 눌러서 들어요</small></span>
        <span aria-hidden="true">▶</span>
      </button>
    </div>
  )
}
