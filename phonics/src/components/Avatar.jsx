import { useState, useEffect } from 'react'
import { getFamilyAvatar, onFamilyAvatar } from '../lib/familyAvatar'

export function useFamilyAvatar() {
  const [av, setAv] = useState(getFamilyAvatar)
  useEffect(() => onFamilyAvatar(setAv), [])
  return av
}

// 가족앱 아바타가 있으면 3D 캐릭터 사진, 없으면 프로필 이모지
// size: 'sm'(프로필 카드) | 'md'(홈) | 'lg'(완료 화면)
export default function Avatar({ emoji, size = 'sm', showLevel = false, cheer = false }) {
  const av = useFamilyAvatar()
  if (!av) return <span className={`avatar-emoji avatar-${size}`}>{emoji}</span>
  return (
    <span className={`family-avatar avatar-${size} ${cheer ? 'cheer' : ''}`} style={{ '--av-bg': av.bg }}>
      <img className={size === 'lg' ? 'full' : 'face'} src={size === 'lg' ? av.full : av.face} alt="" draggable="false" />
      {showLevel && <span className="avatar-level">Lv.{av.level}</span>}
    </span>
  )
}
