import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { startSync } from './lib/sync'
import { handleMigration } from './lib/migrate'
import { startAutoTimer } from './lib/autoTimer'

// 예전 주소면 새 주소로 이동, 새 주소로 넘어온 진도가 있으면 먼저 병합한 뒤 앱 시작
handleMigration().then(moving => {
  if (moving) return
  startSync()
  startAutoTimer()
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
