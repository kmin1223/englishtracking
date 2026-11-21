-- 영어 공부 타이머: 첫 스키마
-- 이미 SQL Editor로 한 번 실행한 내용이에요. 모든 문장이 "있으면 건너뛰기" 방식이라
-- 자동 배포가 다시 실행해도 기존 데이터는 그대로 유지돼요.

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (char_length(display_name) <= 20),
  wake_lock     boolean not null default true,
  created_at    timestamptz not null default now()
);

create table if not exists public.goals (
  user_id          uuid not null references auth.users (id) on delete cascade,
  effective_month  date not null check (extract(day from effective_month) = 1),
  monthly_hours    numeric(5,1) not null check (monthly_hours > 0 and monthly_hours <= 744),
  updated_at       timestamptz not null default now(),
  primary key (user_id, effective_month)
);

create table if not exists public.study_sessions (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at    timestamptz not null,
  ended_at      timestamptz not null,
  duration_sec  integer not null check (duration_sec > 0 and duration_sec <= 86400),
  tag           text,
  source        text not null default 'timer' check (source in ('timer', 'manual')),
  created_at    timestamptz not null default now(),
  check (ended_at > started_at)
);
create index if not exists study_sessions_user_started on public.study_sessions (user_id, started_at);

alter table public.profiles       enable row level security;
alter table public.goals          enable row level security;
alter table public.study_sessions enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own goals" on public.goals;
create policy "own goals" on public.goals
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own sessions" on public.study_sessions;
create policy "own sessions" on public.study_sessions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(
      new.raw_user_meta_data ->> 'name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'nickname',
      new.raw_user_meta_data ->> 'preferred_username'
    ), 20)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
