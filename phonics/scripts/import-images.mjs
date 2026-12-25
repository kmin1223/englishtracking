// 그림 가져오기: node scripts/import-images.mjs <PNG 폴더>
//  - {단어}.png 를 흰 배경 JPG(200px)로 변환해 public/images/words/ 에 저장
//  - src/data/images.js 의 그림 단어 목록을 다시 만듦
// 그림은 Canva AI로 생성 (단순한 플랫 일러스트, 흰 배경, 글자 없음)
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const src = process.argv[2]
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..')
const out = path.join(root, 'public/images/words')
fs.mkdirSync(out, { recursive: true })
if (src) {
  for (const f of fs.readdirSync(src).filter(f => f.endsWith('.png'))) {
    const dst = path.join(out, f.replace(/\.png$/, '.jpg').toLowerCase())
    if (fs.existsSync(dst)) continue
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=white:s=200x200', '-i', path.join(src, f),
      '-filter_complex', '[1:v]scale=200:200[i];[0:v][i]overlay=format=auto', '-frames:v', '1', '-q:v', '4', dst])
  }
}
const list = fs.readdirSync(out).filter(f => f.endsWith('.jpg')).map(f => f.slice(0, -4)).sort()
fs.writeFileSync(path.join(root, 'src/data/images.js'),
  `// 그림이 있는 단어 목록 — scripts/import-images.mjs 가 자동 생성 (public/images/words/{단어}.jpg)\nexport const wordImages = new Set(${JSON.stringify(list)})\n`)
console.log(`${list.length}개 그림`)
