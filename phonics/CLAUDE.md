# Phonics Play — CLAUDE.md

세션이 바뀌어도 이 파일을 읽으면 맥락을 이어갈 수 있습니다.

---

## 프로젝트 개요

**대상**: 초등학교 1학년 (Grape Seed 유닛 9 수준 — 소리·뜻은 알지만 글자를 보고 읽지 못함)
**목적**: 파닉스 디코딩 — 글자-소리 연결부터 CVC 단어 읽기까지 (Ehri의 partial→full alphabetic 단계 이행)
**분량**: 65일 × 6단계, 하루 약 20분 / 그래프팀 51개 + 단어 385개 + 사이트 워드 19개
**교재 연동**: 1단계 끝(Day 16-23)은 교재 Short Vowel 편 Unit 1~8 단어 가족(-am, -ap…)을 하루 한 단원씩. 2·3단계는 아이 교재 Unit 1~8(블렌드 → ng·nk → sh·ch → th·wh) 순서·단어를 따름 (2026-12-25 반영). 교재 단어 중 매직 e·모음 팀·R-통제 단어(plane, smile, sweet, blue, whisper…)는 해당 단계로 보냄
**교재 Long Vowel 편**: 4단계(Day 38-48)를 교재 Unit 1~7 단어 가족(-ake -ape -ave, -ame -ate…, -ube -ute -une -ule) 순서로. 단원 날에는 `pairs`(교재의 단모음/장모음 짝: cap→cape, pin→pine…)로 MagicEPair 짝 비교 스텝이 붙음. 블렌드+매직 e 단어(plane, bride, stone…)는 모음별 별도 날
**배포**: 가족앱 저장소(`kmin1223/englishtracking`)의 `phonics/` 폴더. `main`에 push → GitHub Pages 워크플로(`.github/workflows/pages-deploy.yml`)가 `PHONICS_BASE=/englishtracking/phonics/`로 빌드해 `web/phonics/`에 넣어 배포 → https://kmin1223.github.io/englishtracking/phonics/ (가족앱 홈의 🔤 파닉스 타일에서 열림)

## 6단계 커리큘럼 구성 (days의 stage 필드)

| 단계 | 내용 | Days | 새 그래프팀 |
|---|---|---|---|
| 1 | 기초 음가 + CVC (SATPIN 순서) → 단어 가족 (교재 Short Vowel Unit 1-8) | 1-15, 16-23 | a-z, q |
| 2 | ck 기본 단어(Day 24) → 자음 블렌드 (교재 Unit 1-5) + 끝소리 블렌드 | 24-31 | ck |
| 3 | 이중글자 (교재 Unit 6-8) | 32-38 | ng, nk, sh, ch, th, wh |
| 4 | 매직 e (교재 Long Vowel Unit 1-7) | 39-49 | a_e, i_e, o_e, u_e |
| 5 | 모음 팀 | 50-57 | ee, ea, ai, ay, oa, oo, oo2(book) |
| 6 | R-통제 모음·이중모음 | 58-65 | ar, or, er, oi, ou, ow, aw |

## 연구 기반 설계 원칙 (변경 시 유지할 것)

- **체계적 합성 파닉스** (NRP 메타분석 d=0.55 for early start): 글자→소리 학습 후 블렌딩
- **SATPIN 순서** (Jolly Phonics): s→a→t→p→i→n… 배운 글자로 즉시 단어 조합 가능
- **VC 2음소 먼저** (at, it) → CVC (sat, pin)
- **소리내어 읽기** = orthographic mapping 촉진 (Ehri) → SpeakWord 카운트다운. 새 단어 학습에만 (복습·몸풀기에서는 가족 요청으로 뺌, 2026-12-27)
- **사이트 워드** (the, I, is...)는 복습날에만 소량, 보라색 "특별 단어" 카드로 구분

## 기술 스택

- React 19 + Vite 8 + vite-plugin-pwa (grammar-app과 동일 구조)
- localStorage 키: `phonics_app_v1` (기기 1차 저장, 오프라인 동작)
- **서버 동기화** (`src/lib/sync.js`): 가족앱 Supabase 프로젝트(`englishstudy`)의 `phonics_progress` 테이블, 계정당 1행(jsonb)
  - 로그인은 가족앱과 공유 (같은 출처 kmin1223.github.io + supabase-js 기본 storage key, flowType implicit) → 가족앱에 로그인돼 있으면 자동
  - 로컬 변경 1.5초 뒤 업로드, 앱 시작·화면 복귀 시 받아서 병합 (`mergeProfiles`: 진행한 날은 큰 쪽, 글자는 합집합, 단어 카드는 단어마다 `t`가 나중인 쪽, 삭제는 `deleted` 목록). 올리기 전에도 항상 먼저 받아 합침. 열기만 해서는 `updatedAt`을 올리지 않음
  - 테이블 변경은 가족앱 `supabase/migrations/`에 SQL 파일로 추가 (Supabase에 직접 적용하면 자동 적용 워크플로가 기록 불일치로 실패)
- **주소 이전** (`src/lib/migrate.js`): 예전 Netlify 주소 빌드(`VITE_MOVED_TO`)는 기기 진도를 gzip+base64로 `#import=`에 실어 새 주소로 이동, 새 주소는 받아서 병합
- SRS: SM-2 (`src/lib/srs.js`)
- **오디오 전체 번들 구조** (핵심 — 기기 TTS 의존 없음):
  - **음소**: `public/sounds/phonemes/{id}.mp3` (45개) — Read Naturally 트리밍 (nk.mp3만 ng+k를 ffmpeg로 이어 붙여 만듦)
  - **단어/키워드/사이트워드**: `public/sounds/words/{단어}.mp3` (384개) — Edge 신경망 TTS로 사전 생성 (msedge-tts 2.1.1 — 구버전은 403 에러)
  - Web Speech API(`src/lib/speech.js`)는 **MP3 재생 실패 시 폴백**으로만 사용
  - 단어 추가 시: curriculum.js에 추가 → `node scripts/generate-word-audio.mjs` 실행 (기존 파일은 건너뜀)
  - 이렇게 바꾼 이유: iOS에서 TTS가 무음 모드·오디오 세션 문제로 침묵 / Android는 TTS 팩 설치 필요 / VSCode 브라우저 TTS 없음 → 전부 원천 차단

```
npm run dev    # 개발 서버
npm run build  # 로컬 빌드 확인용 (배포는 git push로 자동)
# 하위 경로로 확인할 때 (Windows Git Bash는 경로 변환 끄기)
MSYS_NO_PATHCONV=1 PHONICS_BASE=/englishtracking/phonics/ npm run build
```

## 음소 오디오 출처 (중요)

- **Read Naturally** (readnaturally.com/phonics-sounds)의 무료 파닉스 샘플
- 원본: "음소 + 예시 단어" 형식 (예: "/b/ ... bat") → **ffmpeg silencedetect로 첫 무음 지점까지 잘라 음소만 추출**
  (트리밍 방법: silence_start > 0.15 인 첫 지점 + 0.08s 까지 잘라냄, -35dB/0.15s 기준)
- 재작업 필요 시 다시 다운로드: `https://www.readnaturally.com/userfiles/ckfiles/files/Audio/{b-bat,a-apple,...}.mp3`
- 라이선스: 교육 참고용 공개 자료 — 가족용 개인 앱은 문제없으나 **공개 배포 시 재확인 필요**
- 총 45개 음소 파일 (nk 포함). 매핑 주요 사항:
  - q.mp3 = qu-quest (/kw/), ck→k 재사용, thv.mp3 = th-the (유성음 ð)
  - longa/longe/longi/longo/longu = a-cake/e-team/i-kite/o-rope/u-use-cue (장모음)
  - oo = oo-boot-new (moon), book = oo-book-bush (book의 짧은 oo)
  - ar/or/er/oi/ou/aw = 해당 R-통제·이중모음 파일. ir/ur→er, oy→oi, ow→ou 재사용

## 가족앱 아바타 연동 (2026-12-25, `src/lib/familyAvatar.js`, `components/Avatar.jsx`)

- 로그인하면 `profiles`의 avatar_class / avatar_equip / avatar_level_max 를 읽어(가족앱 `avatar_state`는 레벨업 소식을 보내는 부작용이 있어 쓰지 않음) 가족앱의 `../avatar3d/av3d.js`로 사진 2장(얼굴·전신)을 찍어 localStorage에 보관
- three.js는 `index.html`의 importmap으로 가족앱 `../vendor/three` 를 공유 → 가족앱 주소 아래에서만 동작. 실패하면(오래된 기기·오프라인 첫 실행·캐릭터 미선택) 프로필 이모지
- 표시: 프로필 카드(얼굴), 홈 머리(얼굴 + Lv), 완료 화면(전신, 들썩이는 애니메이션). 배경색은 가족앱 배경(bg_*) 바탕색
- 장비·레벨이 바뀌면 앱이 다시 보일 때 새로 찍음 (바뀐 게 없으면 그대로)

## 자동 공부 기록 (2026-12-26, `src/lib/autoTimer.js`, `components/AutoTimerBar.jsx`)

- 로그인돼 있으면 파닉스에 들어오는 순간 가족앱 공부 시간(태그 `파닉스`, source `timer`)을 자동으로 잼. 맨 위 "⏱ 자동 기록 중 · 분:초" 띠를 누르면 "이번 기록 빼기"
- 30초 미만은 저장 안 함 / 3분 터치 없으면 멈추고 "아직 공부 중이야?" → "응"이면 질문 전 3분까지 이어 셈, "아니"나 2분 무응답이면 마지막 터치까지만 / 다른 앱·화면 꺼짐(visibilitychange)은 바로 멈추고 저장, 돌아오면 새 기록
- 가족앱 수동 타이머(localStorage `eh_timer`, 같은 주소라 보임)가 **돌고 있으면**(segStart 있음) 자동 기록은 쉼. 일시정지 중이면 그 시간은 수동 타이머에 안 들어가므로 자동 기록함. 다른 창에서 켜지면(storage 이벤트) 그때까지로 끝냄
- 다른 기기에서 가족앱 타이머가 돌면(`profiles.studying_since`, 12시간 이내) 쉬고 1분마다 다시 확인
- 보낼 때 기기 시각(`p_sent`)을 같이 보내 서버가 시계 차이만큼 옮겨 기록. 보내는 중 새 기록은 이어서 보냄. 서버 규칙 오류는 버리고, 연결 문제·서버 함수 없음(PGRST…)은 대기열에 남김(이틀 지나면 버림). 자정이 지나면 하루 한도를 새로 계산
- 저장은 서버 함수 `phonics_auto_record`(`supabase/migrations/20261226000000_phonics_auto_record.sql`): 같은 id 재전송 무시, 기존 기록과 겹치는 부분 빼기, 다른 기기 수동 타이머(`profiles.studying_since`) 고려, 하루 1시간
- 보낼 기록은 `phonics_auto_pending`, 진행 중 기록은 `phonics_auto_cur`(5초마다)에 보관 → 강제 종료돼도 다음 실행 때 저장. rpc 요청은 keepalive(sync.js의 global.fetch)
- 시험할 때 시간 줄이기: 주소에 `?autoTimerIdle=10000&autoTimerWait=5000` (밀리초)
- **파닉스 보너스는 하루 합계** (`20261226000100_phonics_bonus_sum.sql`): 같은 날(한국 날짜) 타이머·자동 기록·방장이 고친 파닉스 시간을 합쳐 20분마다 +10분. 기록마다 새로 넘은 칸만큼만 bonus_sec에 두고, 추가·수정·삭제 때 그날 기록을 다시 계산. 가족앱 `bonusFor`/`nextBonusIn`도 같은 규칙

## 단어 그림 (2026-12-25)

- `public/images/words/{단어}.jpg` (200px, 흰 배경) — Canva AI로 생성한 플랫 일러스트. 그림이 없는 단어는 `emoji`로 대체(`Exercises.jsx`의 WordPic)
- 추가: PNG를 한 폴더에 `{단어}.png`로 모은 뒤 `node scripts/import-images.mjs <폴더>` → JPG 변환 + `src/data/images.js` 목록 갱신
- 프롬프트 스타일: "<대상>, simple flat children's book illustration, thick soft outlines, bright friendly colors, centered, plain pure white background, no text, no letters, no border"
- 354개 단어 전부 그림 있음: 71장은 Canva AI, 283장은 Gemini 앱에서 만든 3×3 묶음 그림을 잘라 씀
- Canva AI 생성은 한 번에 약 60장 정도에서 제한이 걸리고 그 뒤엔 몇 분에 1장 → 많이 만들 땐 Gemini 묶음 방식이 빠름
- Gemini 묶음 방식: 단어 9개씩 "3x3 grid, in this exact order, … no grid lines, no text" 문구로 한 장(2048px) 생성 → 칸(682px)으로 자르고 → 물체 둘레 흰 여백을 잘라(여백 16%) 200px로 → import-images.mjs. 칸 순서가 맞는지 눈으로 확인할 것

## 단어 데이터 형식 (curriculum.js)

`rawWords`의 `p` 필드: 그래프팀 분해 문자열. 공백 구분, `표기:소리` 형식.
- 소리 생략 = 표기와 동일: `'c a t'`
- `표기:` (콜론 뒤 비움) = 묵음: cake = `'c a:longa k e:'`
- 이중글자: ship = `'sh i p'`, duck = `'d u ck:k'`, whip = `'wh:w i p'`, pink = `'p i nk'`
- 겹자음·특수: cliff = `'c l i ff:f'`, catch = `'c a t: ch'`, slice = `'s l i:longi c:s e:'`, front = `'f r o:u n t'`, blue = `'b l ue:oo'`
- parseGraphemes()가 `graphemes: [{g, s}]` 배열로 변환 (s=null이면 묵음, BlendStep에서 점선 타일+건너뜀)

## 파일 구조

```
src/
  App.jsx                  # 라우팅: profile-select → home → lesson/review → complete
  App.css                  # 주황 테마, 초1용 큰 버튼
  data/curriculum.js       # letterInfo(키워드+이모지+sound/display), words(385개), sightWords(19개), days(65일), stageNames
  lib/
    audio.js               # 음소 MP3 재생 (playPhoneme, preloadPhonemes)
    speech.js              # 단어 TTS (waitForVoices + localService 영어 음성 우선)
    srs.js, storage.js     # grammar-app과 동일 패턴
  components/
    ProfileScreen.jsx      # 프로필 (아바타 8종)
    HomeScreen.jsx         # 배운 글자 알파벳 맵 + 오늘 학습/복습 버튼
    LessonScreen.jsx       # dayData → 스텝 생성/진행
    Exercises.jsx          # 모든 연습 컴포넌트 (아래 참고)
    StepRunner.jsx         # 수업·복습 공통 진행기 (다시 풀기, 나가기 창, 이어 하기 저장)
    ReviewScreen.jsx       # SRS 복습 (읽기 퀴즈, 하나 풀 때마다 저장)
    AutoTimerBar.jsx       # 맨 위 자동 공부 기록 띠 + "아직 공부 중이야?"
    SessionComplete.jsx
public/
  sounds/phonemes/*.mp3    # 트리밍된 음소 45개 (~450KB)
  sounds/words/*.mp3       # 단어 발음 384개 (~4MB, Edge TTS 사전 생성)
  voice-test.html          # TTS 진단 페이지 (/voice-test.html)
scripts/
  generate-word-audio.mjs  # 단어 MP3 일괄 생성 (msedge-tts, en-US-JennyNeural, rate -25%)
```

## Exercises.jsx 연습 유형

| 컴포넌트 | 내용 | 자동 진행 |
|---|---|---|
| LetterIntro | 음소 MP3 ×2 + 키워드 TTS(화면 이모지와 일치) ×2회 반복 | 3초 카운트다운 |
| SoundQuiz | 음소 듣고 글자 3지선다 | 정답 후 1.2초 |
| BlendStep | 새 단어는 글자만 먼저 보여 주고 '들어 보기'를 눌러야 시작 → 글자 타일 순차 하이라이트+음소 재생 ×2회(2회차 빠름) → 단어 TTS | 3초 카운트다운 |
| WordQuiz | 글자만 보고 읽어 그림 고르기(소리는 고른 뒤), 그림 없으면 듣고 비슷한 단어 중 고르기 | 정답 1.5초, 오답 2.6초 |
| SightQuiz | 특별 단어 듣고 고르기 | 위와 같음 |
| SentenceStep | 문장을 혼자 읽고 그림 고르기 → 소리·뜻 확인 | '다음' 버튼 |
| SpeakWord | 단어 TTS → 따라 읽기 3초 ×2라운드 | 자동 |
| SightWordStep | 통단어 플래시카드 (TTS ×2 → 따라 읽기) | 3초 카운트다운 |
| MagicEPair | 단모음↔장모음 짝(cap → cap**e**, e 보라색) 번갈아 ×2 → 들은 단어 2지선다 | 정답 후 1.4초 |

## 하루 구성 (data/curriculum.js의 days)

## 자연스러운 복습 (`src/lib/review.js`, 2026-12-25)

- **학습 전 몸풀기**: 매일 학습 앞에 기한 된 지난 단어 5개, 밀리면 절반씩 최대 15개(WordQuiz만) + 배운 글자 소리 2개(SoundQuiz, 6글자 이상 배운 뒤) + 배운 특별 단어 1개. 화면에 파란 "🔁 지난 것 복습" 표시 → 끝나면 "📖 오늘의 학습 시작!". 몸풀기 단어도 SRS 갱신
- **복습 버튼**: 기한 된 단어를 오래 밀린 순(→ ease 낮은 순)으로 **최대 10개**씩
- **완주 후(마지막 날 완료 → `profile.finished = true`)**: 홈의 학습 버튼이 "🏆 오늘의 복습"으로 바뀜. 기한 된 단어 + 부족하면 어려웠던 단어로 8개 이상 채움(`practiceIds`: 맞히면 일정 유지, 틀리면 다시 복습 대상)
- 날짜(`todayStr`, 연속 학습)는 기기 **현지 시간** 기준 (예전엔 UTC라 한국 아침 9시 전엔 '어제'로 계산됨)

- **순서 규칙은 `src/lib/steps.js`** (2026-12-28): 배우기 직후 같은 단어를 묻지 않음(그림 기억으로 맞히는 것 방지), 아는 단어는 소리를 먼저 들려주지 않음, 보기는 글자가 비슷한 단어 우선(`ALIKE`는 그림이 헷갈리는 짝), 틀리면 다시 알려 주고 뒤에서 다시 냄(최대 2번, 기록은 처음 푼 결과만), 틀린 글자는 `profile.weakLetters`에 남아 몸풀기에 먼저 나옴
- **짧은/긴 소리** (`src/data/vowels.js`, `components/Vowels.jsx`): 긴 소리를 처음 배우는 날(a39 i42 o45 u47 e50) 앞에 VowelMovie(글자 친구가 움직이며 한국어 목소리로 설명, 목소리 글은 `src/data/voice.js` → `public/sounds/ko/`; 틀려서 다시 볼 때만 VowelTwo), 그 뒤 수업·복습에 VowelSort(듣고 짧은/긴 고르기 — 귀로 애매한 단어는 `sortable`이 뺌), 50일째 끝 모음 만화(got→go). 홈의 '모음 소리'(VowelGuide)는 언제든 열람. **짝(pairs)은 글자 하나만 더 붙은 단어만**(cap→cape, ran→rain). 읽기 문제 보기에는 길이만 다른 닮은 단어를 우선 넣음
- **이어 하기** (`src/lib/resume.js`): 하다 만 자리는 그 기기에만 보관(`phonics_resume_v1`)
- **문장** (`src/data/sentences.js`, 5일째부터 하루 2개): 그날까지 배운 단어만. 고치면 `node scripts/check-sentences.mjs`, 소리는 `generate-word-audio.mjs`가 `public/sounds/sentences/`에 만듦
- **lesson**: newLetters마다 [LetterIntro→SoundQuiz] + 새 단어 2~3개씩 [Blend→Speak] 뒤에 섞어서 [WordQuiz], 이미 배운 단어는 WordQuiz만. `title`이 있으면 홈 버튼에 표시. `pairs`가 있으면 단어 뒤에 MagicEPair 스텝
- **review** (Day 4/8/12/15/31/38/49/57/65): words마다 [WordQuiz] + sight words [SightWordStep→SightQuiz] + 문장

## 주의사항 / 트러블슈팅

- **소리 퀴즈 보기**: 같은 소리(c·k·ck = /k/, `Exercises.jsx`의 SAME_SOUND)나 화면에 똑같이 보이는 글자(oo·oo2)는 함께 나오지 않게 함 — 새 그래프팀 추가 시 확인
- **오디오는 한 번에 하나**: `audio.js`의 playFile이 새 소리를 틀면 나오던 소리를 멈춤(`'stopped'`로 resolve). 학습·복습 화면을 떠나면 `stopAudio()`

- **오래된 아이패드 흰 화면**: Vite 8 기본 빌드는 iOS/iPadOS 16.4+ 전용 → `@vitejs/plugin-legacy`로 구형 번들(iOS 12+) 추가함 (2026-12-25). 최신 번들은 일부러 오류를 내고 구형 번들로 넘어가는 구조라 콘솔 오류 1개는 정상
- 앱이 8초 안에 안 뜨면 `index.html`의 ES5 스크립트가 흰 화면 대신 마지막 오류 + 기기 정보(userAgent)를 보여 줌 → 원인 파악용

- **TTS 한국어 발음 문제**: waitForVoices로 음성 로드 대기 + localService 영어 음성 우선 선택으로 해결됨
- **VSCode 내장 브라우저는 TTS 미지원** — 음성 테스트는 반드시 크롬에서
- **Android 태블릿**: Google TTS 영어 음성 팩 별도 설치 필요 (설정→일반 관리→언어 및 입력→텍스트 음성 변환)
- idle 상태에서 `speechSynthesis.cancel()` 호출 금지 (Android 오작동)
- 진단: `/voice-test.html` 페이지에서 음성 목록·선택 확인 가능

## 관련 프로젝트 (형제 앱)

- `C:\project\english-app` — 단어 학습 (다른 자녀용)
- `C:\project\grammar-app` — 문법 연습 (초5 축구팬용)
