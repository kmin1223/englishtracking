import { useState, useEffect } from 'react'
import ProfileScreen from './components/ProfileScreen'
import HomeScreen from './components/HomeScreen'
import LessonScreen from './components/LessonScreen'
import ReviewScreen from './components/ReviewScreen'
import { VowelGuide } from './components/Vowels'
import SessionComplete from './components/SessionComplete'
import AutoTimerBar from './components/AutoTimerBar'
import { refreshProfile, markStudyDone, updateProfile, getProfile, onDataChange } from './lib/storage'
import { days } from './data/curriculum'
import { getReviewSet, getDueWords, isFinished } from './lib/review'
import { getResume, clearResume } from './lib/resume'
import { onSyncState } from './lib/sync'
import { refreshFamilyAvatar, clearFamilyAvatar } from './lib/familyAvatar'
import './App.css'

// 맨 위 자동 공부 기록 띠는 모든 화면에 (수업 중에도)
export default function App() {
  return <><AutoTimerBar /><Screens /></>
}

function Screens() {
  const [screen, setScreen] = useState('profile-select')
  const [profileId, setProfileId] = useState(null)
  const [profile, setProfile] = useState(null)
  const [sessionResult, setSessionResult] = useState(null)
  const [reviewSet, setReviewSet] = useState(null)

  // 가족앱 아바타: 로그인하면 받아 오고(앱이 다시 보일 때도), 로그아웃하면 지움
  useEffect(() => {
    let signedIn = false
    const off = onSyncState(s => {
      if (s.email && !signedIn) { signedIn = true; refreshFamilyAvatar() }
      else if (s.status === 'off' && signedIn) { signedIn = false; clearFamilyAvatar() }
    })
    const vis = () => { if (document.visibilityState === 'visible' && signedIn) refreshFamilyAvatar() }
    document.addEventListener('visibilitychange', vis)
    return () => { off(); document.removeEventListener('visibilitychange', vis) }
  }, [])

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


  function handleLessonComplete(result) {
    let updated = markStudyDone(result.profile)
    const day = result.day
    if (day < days.length) {
      updated = { ...updated, currentDay: Math.max(updated.currentDay || 1, day + 1) }
    } else {
      updated = { ...updated, finished: true }   // 마지막 날 완료 → 이후엔 매일 복습 모드
    }
    updateProfile(updated)
    setProfile(updated)
    setSessionResult({ type: 'lesson' })
    setScreen('complete')
  }

  function handleReviewComplete(result) {
    const updated = markStudyDone(result.profile)
    updateProfile(updated)
    setProfile(updated)
    setSessionResult({ count: result.count, type: 'review' })
    setScreen('complete')
  }

  // 들어갈 때 한 번만 골라 둠 (화면이 다시 그려져도 같은 단어 세트 유지)
  const [reviewKey, setReviewKey] = useState(0)   // 이어서 또 복습할 때 새로 시작
  function startReview() {
    setReviewSet(getReviewSet(profile))
    setReviewKey(k => k + 1)
    setScreen('review')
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
          reviewCount={getReviewSet(profile).wordIds.length}
          dueCount={getDueWords(profile).length}
          resume={getResume(profile)}
          onRestart={() => { clearResume(profile.id); setScreen('lesson') }}
          onLesson={() => isFinished(profile) ? startReview() : setScreen('lesson')}
          onReview={startReview}
          onVowels={() => setScreen('vowels')}
          onBack={() => setScreen('profile-select')}
        />
        {versionBadge}
      </>
    )
  }

  if (screen === 'vowels') return <VowelGuide profile={profile} onBack={backToHome} />

  if (screen === 'lesson') {
    const dayData = days[(profile.currentDay || 1) - 1]
    return <LessonScreen dayData={dayData} profile={profile} onComplete={handleLessonComplete} onBack={backToHome} />
  }

  if (screen === 'review') {
    if (!reviewSet || reviewSet.wordIds.length === 0) { setScreen('home'); return null }
    return <ReviewScreen key={reviewKey} wordIds={reviewSet.wordIds} profile={profile} onComplete={handleReviewComplete} onBack={backToHome} />
  }

  if (screen === 'complete') {
    return <SessionComplete result={sessionResult} dueCount={getDueWords(profile).length} onReview={() => { setSessionResult(null); startReview() }} onHome={() => { setSessionResult(null); backToHome() }} />
  }

  return null
}
