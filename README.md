# 영어 공부 타이머

버튼 하나로 영어 공부 시간을 기록하고, 월 목표까지의 진행률과 페이스를 보여주는 모바일 웹앱(PWA)입니다.

## 1단계에 들어간 기능

- **목표 설정**: 첫 실행 때 월 목표 시간을 정하면 하루·주·연 목표로 환산합니다. 달 중간에 시작하면 첫 달 목표는 남은 일수만큼 줄여서 계산합니다. 목표를 바꾸면 그 달부터 적용되고 지난 달은 그때 목표로 남습니다.
- **타이머**: 시작, 일시정지, 계속하기, 종료하고 저장, 저장하지 않고 닫기. 공부 종류 태그(리스닝/스피킹/리딩/단어/문법/기타)를 고를 수 있습니다.
  - 초를 세지 않고 **시작 시각을 저장해 두고 계산**하므로, 화면이 꺼지거나 탭을 닫았다 열어도 시간이 이어집니다.
  - 1분 미만은 저장하지 않습니다.
- **화면 꺼짐 방지**: 타이머가 돌아가는 동안만 Screen Wake Lock을 켭니다. 다른 앱에 다녀오면 다시 켭니다. 설정에서 끌 수 있습니다.
- **홈**: 오늘 목표 진행률, 이번 달 진행률과 목표 페이스 표시, 연속 공부일, 페이스 기반 응원 문구.
- **통계**: 일(기록 목록, 직접 추가, 삭제) · 주(최근 7일) · 월(일별) · 연(월별), 이번 달·올해 누적.
- **저장**: Supabase(로그인 사용자별 서버 저장). 연결이 끊긴 동안 저장한 기록은 폰에 보관했다가 연결되면 자동으로 올립니다.
- **체험 모드**: Supabase 설정 전에는 로그인 없이 이 기기에만 저장하는 모드로 동작합니다.

그룹 기능(3단계)은 탭만 자리를 잡아 두었습니다.

## 폴더 구성

| 경로 | 내용 |
| --- | --- |
| `web/` | 앱 화면 전체. Netlify에는 이 폴더만 공개돼요 |
| `supabase/migrations/` | DB 변경 SQL. 파일 하나가 변경 한 번이에요 |
| `netlify.toml` | Netlify 자동 배포 설정 |
| `.github/workflows/supabase-migrate.yml` | DB 변경 자동 적용 설정 |

## 자동 배포 흐름

GitHub `main` 브랜치에 올리기만 하면 나머지는 자동이에요.

- `web/` 안 파일이 바뀌면 → **Netlify**가 1분 안에 새 버전을 배포해요. 서비스 워커 캐시 이름도 자동으로 바뀌어서 폰에 바로 반영돼요.
- `supabase/migrations/`에 새 SQL 파일이 생기면 → **GitHub Actions**가 아직 적용 안 된 파일만 골라 Supabase DB에 실행해요.

DB를 바꿀 때는 기존 파일을 고치지 말고, `20261201000000_add_groups.sql`처럼 **날짜가 더 늦은 새 파일**을 추가하세요. 이미 적용된 파일은 다시 실행되지 않아요.

## 처음 한 번만 하는 설정

### 1. GitHub 저장소 만들기
1. github.com에서 새 저장소(Private 추천)를 만들어요.
2. 이 폴더 전체를 올려요. 웹에서 올린다면 저장소 화면의 "uploading an existing file"에 폴더 안 파일을 모두 끌어다 놓으면 돼요. `.github` 폴더처럼 점으로 시작하는 폴더가 빠지지 않게 주의하세요.

### 2. Netlify를 GitHub에 연결
1. Netlify › english-study-tracking › **Project configuration › Build & deploy › Continuous deployment**
2. **Link repository** › GitHub › 방금 만든 저장소 선택
3. 설정값은 `netlify.toml`에서 읽으니 그대로 두고 저장해요. 주소(english-study-tracking.netlify.app)는 바뀌지 않아요.

### 3. GitHub에 Supabase 비밀값 2개 등록
저장소 › **Settings › Secrets and variables › Actions › New repository secret**

| 이름 | 값을 얻는 곳 |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | supabase.com › 오른쪽 위 계정 › **Account preferences › Access Tokens** › Generate new token |
| `SUPABASE_DB_PASSWORD` | 프로젝트를 만들 때 정한 DB 비밀번호. 잊었다면 Project Settings › **Database › Reset database password** |

두 값은 GitHub Secrets에만 넣고, 코드나 채팅에는 붙이지 마세요.

### 4. 첫 실행 확인
저장소 › **Actions** › "Supabase DB 변경 적용" › **Run workflow**. 초록색 체크가 뜨면 연결 완료예요. 첫 SQL은 이미 손으로 실행한 내용이지만 "있으면 건너뛰기" 방식이라 데이터에는 영향이 없어요.

## 처음 Supabase·로그인 설정 (완료됨)
- Supabase URL과 anon 키는 `web/index.html`의 `CONFIG`에 들어 있어요. anon 키는 공개돼도 되는 키예요.
- 로그인 리디렉션: Supabase › Authentication › URL Configuration에 `https://english-study-tracking.netlify.app` 등록
- Google 로그인: Google Auth Platform 클라이언트 + Supabase Google 제공자 연결, 앱 게시 완료

## 다음 단계
- 3단계: 그룹 생성·초대 링크, 그룹 현황(달성률 기준), 지금 공부 중 표시
- 4단계: 응원 보내기, 그룹 소식, 알림, 공개 범위 설정
