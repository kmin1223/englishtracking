-- 학교 알림 영상 바로 재생 (2026-12-25)
--  * 서버 함수(hiclass)가 이제 영상 파일은 저장하지 않고, 로그인 없이 열리는 주소면 그 주소를 남겨요(앱이 다운로드 없이 바로 재생).
--  * 지난 35일 글 중 영상이 붙은 글은 첨부 파일을 한 번 더 확인하도록 files 를 비워요. 다음 확인(30분마다) 때 다시 채워져요.
update public.school_notices
   set files = null
 where posted > now() - interval '35 days'
   and files is not null
   and exists (select 1 from jsonb_array_elements(files) f
               where f->>'err' = 'big' and (f->>'name') ~* '\.(mp4|mov|m4v|webm)$');
