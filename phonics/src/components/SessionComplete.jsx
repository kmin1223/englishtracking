import Avatar from './Avatar'

export default function SessionComplete({ result, dueCount = 0, onReview, onHome }) {
  return (
    <div className="screen complete-screen">
      <div className="complete-emoji"><Avatar emoji="🎉" size="lg" cheer /></div>
      <h1>참 잘했어요!</h1>
      <p className="complete-detail">
        {result?.type === 'review'
          ? `${result.count}개 단어를 복습했어요`
          : '오늘의 학습을 모두 마쳤어요'}
      </p>
      <div className="complete-stars">⭐⭐⭐</div>
      <div className="complete-more">
        {dueCount > 0 && <button className="btn-secondary" onClick={onReview}>🔁 밀린 복습 {Math.min(10, dueCount)}개 더 하기</button>}
        <button className="btn-primary big" onClick={onHome}>홈으로</button>
      </div>
    </div>
  )
}
