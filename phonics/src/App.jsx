import { useState, useEffect } from 'react'
import ProfileScreen from './components/ProfileScreen'
import HomeScreen from './components/HomeScreen'
import LessonScreen from './components/LessonScreen'
import ReviewScreen from './components/ReviewScreen'
import SessionComplete from './components/SessionComplete'
import { refreshProfile, markStudyDone, updateProfile, getProfile, onDataChange } from './lib/storage'
import { days, words } from './data/curriculum'
import { isDue, todayStr } from './lib/srs'
import './App.css'

export default function App() {
  const [screen, setScreen] = useState('profile-select')
  const [profileId, setProfileId] = useState(null)
  const [profile, setProfile] = useState(null)
  const [sessionResult, setSessionResult] = useState(null)

  useEffect(() => {
    if (!profileId) return
    const p = refreshProfile(profileId)
    if (p) setProfile(p)
  }, [profileId])

  // 다른 기기의 진도를 서버에서 받아오면 홈 화면에 바로 반영 (수업·복습 중에는 건드리지 않음)
  useEffect(() => {
    if (screen !== 'home' || !profileId) return
    return onDataChange(source => {
      if (source !== 'remote') return
      const p = getProfile(profileId)
      if (p) setProfile(p)
      else setScreen('profile-select')   // 다른 기기에서 삭제된 프로필
    })
  }, [screen, profileId])

  function selectProfile(id) {
    setProfileId(id)
    setScreen('home')
  }

  function getDueWords() {
    if (!profile) return []
    const today = todayStr()
    return Object.keys(words).filter(w => {
      const card = profile.progress[w]
      return card && isDue(card, today)
    })
  }

  function handleLessonComplete(result) {
    let updated = markStudyDone(result.profile)
    const day = updated.currentDay || 1
    if (day < days.length) {
      updated = { ...updated, currentDay: day + 1 }
    }
    updateProfile(updated)
    setProfile(updated)
    setSessionResult({ count: result.count, type: 'lesson' })
    setScreen('complete')
  }

  function handleReviewComplete(result) {
    const updated = markStudyDone(result.profile)
    updateProfile(updated)
    setProfile(updated)
    setSessionResult({ count: result.count, type: 'review' })
    setScreen('complete')
  }

  function backToHome() {
    const p = refreshProfile(profileId)
    if (p) setProfile(p)
    setScreen('home')
  }

  // 프로필·홈 화면에만 보이는 것 (수업 중엔 숨김): 가족앱으로 돌아가기 버튼 + 버전
  // 가족앱 주소 아래(/englishtracking/phonics/)에서 열렸을 때만 버튼 표시 → 한 칸 위(../)가 가족앱
  const inFamilyApp = import.meta.env.BASE_URL !== '/'
  const versionBadge = (
    <>
      {inFamilyApp && <a className="family-link" href={new URL('../', location.origin + import.meta.env.BASE_URL).href}>🏠 가족앱</a>}
      <div className="app-version">{__APP_VERSION__}</div>
    </>
  )

  if (screen === 'profile-select') return <><ProfileScreen onSelect={selectProfile} />{versionBadge}</>
  if (!profile) return <div className="loading">로딩 중...</div>

  if (screen === 'home') {
    return (
      <>
        <HomeScreen
          profile={profile}
          dueCount={getDueWords().length}
          onLesson={() => setScreen('lesson')}
          onReview={() => setScreen('review')}
          onBack={() => setScreen('profile-select')}
        />
        {versionBadge}
      </>
    )
  }

  if (screen === 'lesson') {
    const dayData = days[(profile.currentDay || 1) - 1]
    return <LessonScreen dayData={dayData} profile={profile} onComplete={handleLessonComplete} onBack={backToHome} />
  }

  if (screen === 'review') {
    const due = getDueWords()
    if (due.length === 0) { setScreen('home'); return null }
    return <ReviewScreen wordIds={due} profile={profile} onComplete={handleReviewComplete} onBack={backToHome} />
  }

  if (screen === 'complete') {
    return <SessionComplete result={sessionResult} onHome={() => { setSessionResult(null); backToHome() }} />
  }

  return null
}
