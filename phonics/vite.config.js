import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import legacy from '@vitejs/plugin-legacy'
import { execSync } from 'node:child_process'

// 화면에 표시할 버전: 빌드 날짜(한국 시간) + 커밋 번호
// Netlify(COMMIT_REF)·GitHub Actions(GITHUB_SHA)가 넣어 주는 커밋 번호. 로컬에선 git에서 읽고, 실패하면 'dev'
function commitRef() {
  const ref = process.env.COMMIT_REF || process.env.GITHUB_SHA   // Netlify / GitHub Actions
  if (ref) return ref.slice(0, 7)
  try { return execSync('git rev-parse --short HEAD').toString().trim() } catch { return 'dev' }
}
const buildDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
}).format(new Date()).replace('-', '.')
const APP_VERSION = `v${buildDate} · ${commitRef()}`

// 배포 위치: 가족앱 GitHub Pages에선 PHONICS_BASE=/englishtracking/phonics/ 로 빌드
const BASE = process.env.PHONICS_BASE || '/'

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    // 오래된 아이패드(iPadOS 16.4 미만)에서도 열리게: Vite 8 기본값은 iOS 16.4+ 문법이라 흰 화면이 됨
    // 기본 modernTargets(iOS 12+)로 본 번들을 낮춰 빌드하고, 쓰는 최신 기능만 폴리필로 채움
    legacy({
      targets: ['defaults', 'iOS >= 12', 'Safari >= 12'],
      modernPolyfills: true,
    }),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,mp3}'],
      },
      manifest: {
        name: 'Phonics Play',
        short_name: 'Phonics',
        description: '소리로 배우는 첫 영어 읽기!',
        theme_color: '#FF9800',
        background_color: '#FFF8F0',
        display: 'standalone',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
})
