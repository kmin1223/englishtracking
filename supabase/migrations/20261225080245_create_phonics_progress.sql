-- Phonics Play 학습 진도 (계정당 1행, 앱의 localStorage 데이터 전체를 jsonb로 보관)
-- ※ 2026-12-25 Supabase에 먼저 직접 적용한 뒤 기록을 맞추려고 추가한 파일 (내용 동일)
create table public.phonics_progress (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint phonics_progress_size check (pg_column_size(data) <= 1000000)
);

alter table public.phonics_progress enable row level security;

create policy "phonics: read own"   on public.phonics_progress
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "phonics: insert own" on public.phonics_progress
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "phonics: update own" on public.phonics_progress
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update on public.phonics_progress to authenticated;
revoke all on public.phonics_progress from anon;
