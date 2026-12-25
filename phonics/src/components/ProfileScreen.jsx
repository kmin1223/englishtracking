import { useState, useEffect } from 'react'
import { getProfiles, createProfile, deleteProfile, onDataChange } from '../lib/storage'
import { onSyncState, signIn, signOut } from '../lib/sync'
import Avatar from './Avatar'

const SYNC_TEXT = {
  syncing: '☁️ 저장하는 중…',
  synced: '☁️ 저장됨',
  offline: '📴 인터넷 연결 없음 — 이 기기에 저장 중',
  error: '⚠️ 서버 저장 실패 — 이 기기에는 저장됨',
}

function SyncBox() {
  const [sync, setSync] = useState({ status: 'off', email: null })
  useEffect(() => onSyncState(setSync), [])

  if (sync.status === 'off') {
    return (
      <div className="sync-box">
        <p>구글로 로그인하면 다른 기기에서도 이어서 할 수 있어요</p>
        <button className="btn-google" onClick={signIn}>G 구글 로그인</button>
      </div>
    )
  }
  return (
    <div className="sync-box signed-in">
      <span>{SYNC_TEXT[sync.status]}</span>
      <span className="sync-email">{sync.email}</span>
      <button className="sync-logout" onClick={() => { if (confirm('로그아웃할까요? 가족앱에서도 함께 로그아웃돼요. (이 기기의 기록은 남아 있어요)')) signOut() }}>로그아웃</button>
    </div>
  )
}

const AVATARS = ['🦁', '🐰', '🐱', '🐶', '🦊', '🐼', '🦄', '🐸']

export default function ProfileScreen({ onSelect }) {
  const [profiles, setProfiles] = useState(getProfiles())
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(AVATARS[0])

  // 서버에서 다른 기기의 프로필을 받아오면 목록 갱신
  useEffect(() => onDataChange(() => setProfiles(getProfiles())), [])

  function handleCreate() {
    if (!name.trim()) return
    const p = createProfile(name.trim(), avatar)
    setProfiles(getProfiles())
    setCreating(false)
    setName('')
    onSelect(p.id)
  }

  function handleDelete(id, e) {
    e.stopPropagation()
    if (!confirm('정말 삭제할까요? 학습 기록이 모두 사라져요.')) return
    deleteProfile(id)
    setProfiles(getProfiles())
  }

  return (
    <div className="screen profile-screen">
      <div className="app-title">
        <div className="app-logo">🔤</div>
        <h1>Phonics Play</h1>
        <p>소리로 배우는 첫 영어 읽기!</p>
      </div>

      {!creating ? (
        <div className="profile-list">
          {profiles.map(p => (
            <button key={p.id} className="profile-card" onClick={() => onSelect(p.id)}>
              <span className="profile-avatar"><Avatar emoji={p.avatar} /></span>
              <span className="profile-name">{p.name}</span>
              <span className="profile-delete" onClick={e => handleDelete(p.id, e)}>✕</span>
            </button>
          ))}
          <button className="profile-card add" onClick={() => setCreating(true)}>
            <span className="profile-avatar">➕</span>
            <span className="profile-name">새 친구</span>
          </button>
        </div>
      ) : (
        <div className="profile-create">
          <div className="avatar-picker">
            {AVATARS.map(a => (
              <button
                key={a}
                className={`avatar-option ${a === avatar ? 'selected' : ''}`}
                onClick={() => setAvatar(a)}
              >
                {a}
              </button>
            ))}
          </div>
          <input
            className="name-input"
            placeholder="이름을 입력해요"
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={10}
          />
          <div className="create-btns">
            <button className="btn-secondary" onClick={() => setCreating(false)}>취소</button>
            <button className="btn-primary" onClick={handleCreate} disabled={!name.trim()}>시작!</button>
          </div>
        </div>
      )}

      {!creating && <SyncBox />}
    </div>
  )
}
