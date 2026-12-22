-- 하이클래스 로그인 토큰 보관 (2026-12-22)
--  * 하이클래스가 새 refreshToken을 주면 서버 함수(hiclass)가 여기에 바꿔 저장해요.
--  * 정책이 없어서 앱(가족)은 읽을 수 없고, 서버 함수만 써요.
create table if not exists public.hiclass_auth (
  id            int primary key default 1 check (id = 1),
  refresh_token text,
  last_ok       timestamptz,
  last_error    text,
  updated_at    timestamptz not null default now()
);
alter table public.hiclass_auth enable row level security;
revoke all on public.hiclass_auth from anon, authenticated;
