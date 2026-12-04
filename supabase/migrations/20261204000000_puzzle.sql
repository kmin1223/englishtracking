-- 명화 퍼즐: 공부 시간으로 조각을 받아 매주 명화 한 점(7조각)을 맞추기
-- 규칙
--   * 하루 공부 시간(보너스 포함, 한국 시간 기준) "조각 기준 시간"(기본 60분)마다 조각 1개, 하루 최대 3개
--   * 그날의 첫 조각은 그 주 그림에 자동으로 놓임 (요일 자리 우선)
--   * 나머지 조각은 주머니에 들어가고, 직접 이번 주 그림이나 못 채운 지난 그림에 놓음
--   * 이번 주 그림에는 이번 주에 받은 조각만, 지난 그림에는 어떤 조각이든 (오래된 조각부터 씀)
--   * 아직 열리지 않은 다음 주 그림에는 놓을 수 없음
--   * 조각 기준 시간은 방장만 바꿀 수 있음 (그룹에 멤버로만 속한 사람은 스스로 못 바꿈)
-- 여러 번 실행해도 안전합니다.

alter table public.profiles add column if not exists piece_minutes smallint not null default 60;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_piece_minutes') then
    alter table public.profiles add constraint profiles_piece_minutes check (piece_minutes between 30 and 180);
  end if;
end $$;

create table if not exists public.puzzle_pieces (
  user_id    uuid not null references auth.users (id) on delete cascade,
  week       date not null check (extract(isodow from week) = 1),   -- 그림의 주 (월요일)
  slot       smallint not null check (slot between 0 and 6),
  from_week  date not null,                                         -- 이 조각을 받은 주
  auto_day   date,                                                  -- 자동으로 놓인 조각이면 받은 날
  placed_at  timestamptz not null default now(),
  primary key (user_id, week, slot)
);
create unique index if not exists puzzle_pieces_auto_day on public.puzzle_pieces (user_id, auto_day) where auto_day is not null;

alter table public.puzzle_pieces enable row level security;
drop policy if exists "own pieces read" on public.puzzle_pieces;
create policy "own pieces read" on public.puzzle_pieces for select using (user_id = auth.uid());
-- 쓰기는 아래 함수로만

create or replace function public.puzzle_launch() returns date language sql immutable as $$ select date '2026-11-30' $$;
create or replace function public.kst_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Seoul')::date $$;
create or replace function public.week_of(d date) returns date language sql immutable as $$ select d - (extract(isodow from d)::int - 1) $$;

-- 날짜별 공부 시간과 받은 조각 수
create or replace function public.puzzle_days(p_user uuid)
returns table (day date, secs int, pieces int)
language sql stable security definer set search_path = public
as $$
  with pm as (select coalesce((select piece_minutes from public.profiles where id = p_user), 60) * 60 as sec)
  select d.day, d.secs, least(3, d.secs / (select sec from pm))::int
  from (
    select (s.started_at at time zone 'Asia/Seoul')::date as day, sum(s.duration_sec + coalesce(s.bonus_sec, 0))::int as secs
    from public.study_sessions s
    where s.user_id = p_user
      and s.started_at >= (public.puzzle_launch()::timestamp at time zone 'Asia/Seoul')
    group by 1
  ) d
  where d.day <= public.kst_today()
$$;
revoke execute on function public.puzzle_days(uuid) from public, anon, authenticated;

-- 그날의 첫 조각을 그 주 그림에 자동으로 놓기 (이미 놓았으면 건너뜀)
create or replace function public.puzzle_sync(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r record; w date; n int; pref int; s int;
begin
  for r in select day from public.puzzle_days(p_user) where pieces >= 1 order by day loop
    if exists (select 1 from public.puzzle_pieces where user_id = p_user and auto_day = r.day) then continue; end if;
    w := public.week_of(r.day);
    select count(*) into n from public.puzzle_pieces where user_id = p_user and week = w;
    if n >= 7 then continue; end if;   -- 그림이 이미 다 찼으면 주머니에 남김
    pref := extract(isodow from r.day)::int - 1;
    if not exists (select 1 from public.puzzle_pieces where user_id = p_user and week = w and slot = pref) then
      s := pref;
    else
      select min(g) into s from generate_series(0, 6) g
      where not exists (select 1 from public.puzzle_pieces where user_id = p_user and week = w and slot = g);
    end if;
    insert into public.puzzle_pieces (user_id, week, slot, from_week, auto_day) values (p_user, w, s, w, r.day);
  end loop;
end;
$$;
revoke execute on function public.puzzle_sync(uuid) from public, anon, authenticated;

-- 주별 남은 조각 (받은 조각 - 쓴 조각)
create or replace function public.puzzle_bag(p_user uuid)
returns table (week date, left_pieces int)
language sql stable security definer set search_path = public
as $$
  with earned as (
    select public.week_of(day) as week, sum(pieces)::int as n from public.puzzle_days(p_user) group by 1
  ), used as (
    select from_week as week, count(*)::int as n from public.puzzle_pieces where user_id = p_user group by 1
  )
  select e.week, greatest(0, e.n - coalesce(u.n, 0)) from earned e left join used u on u.week = e.week
$$;
revoke execute on function public.puzzle_bag(uuid) from public, anon, authenticated;

-- 조각 기준 시간을 스스로 바꿀 수 있는지: 어느 그룹에도 '멤버'로만 속해 있지 않을 때
create or replace function public.can_set_own_piece_minutes(p_user uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select not exists (select 1 from public.group_members where user_id = p_user and role = 'member') $$;

-- 내 퍼즐 상태 (부를 때마다 자동 조각을 먼저 놓음)
create or replace function public.puzzle_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); cur date := public.week_of(public.kst_today()); res jsonb;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  perform public.puzzle_sync(u);
  select jsonb_build_object(
    'today', public.kst_today(),
    'week', cur,
    'launch', public.puzzle_launch(),
    'pieceMinutes', coalesce((select piece_minutes from public.profiles where id = u), 60),
    'dailyMax', 3,
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'todaySec', coalesce((select secs from public.puzzle_days(u) where day = public.kst_today()), 0),
    'todayPieces', coalesce((select pieces from public.puzzle_days(u) where day = public.kst_today()), 0),
    'bagThisWeek', coalesce((select left_pieces from public.puzzle_bag(u) where week = cur), 0),
    'bagOld', coalesce((select sum(left_pieces) from public.puzzle_bag(u) where week < cur), 0),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'slot', p.slot, 'auto', p.auto_day is not null, 'at', p.placed_at) order by p.week, p.slot)
                        from public.puzzle_pieces p where p.user_id = u), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;

-- 주머니 조각 놓기
create or replace function public.place_piece(p_week date, p_slot int)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); cur date := public.week_of(public.kst_today()); src date;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  perform public.puzzle_sync(u);
  if p_week is null or extract(isodow from p_week) <> 1 or p_week < public.puzzle_launch() then raise exception 'bad_week'; end if;
  if p_week > cur then raise exception 'future_week'; end if;
  if p_slot is null or p_slot < 0 or p_slot > 6 then raise exception 'bad_slot'; end if;
  if exists (select 1 from public.puzzle_pieces where user_id = u and week = p_week and slot = p_slot) then raise exception 'slot_taken'; end if;
  if p_week = cur then
    select week into src from public.puzzle_bag(u) where week = cur and left_pieces > 0;
  else
    select week into src from public.puzzle_bag(u) where left_pieces > 0 order by week limit 1;
  end if;
  if src is null then raise exception 'no_piece'; end if;
  insert into public.puzzle_pieces (user_id, week, slot, from_week) values (u, p_week, p_slot, src);
  return public.puzzle_state();
end;
$$;

-- 조각 기준 시간 바꾸기: 방장은 그룹 멤버 것을, 혼자 쓰는 사람·방장은 자기 것을
create or replace function public.set_piece_minutes(p_user uuid, p_minutes int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_minutes not in (30, 40, 50, 60, 90, 120) then raise exception 'bad_minutes'; end if;
  if not (
    exists (select 1 from public.group_members o join public.group_members m on m.group_id = o.group_id
            where o.user_id = auth.uid() and o.role = 'owner' and m.user_id = p_user)
    or (p_user = auth.uid() and public.can_set_own_piece_minutes(p_user))
  ) then
    raise exception 'not_owner';
  end if;
  update public.profiles set piece_minutes = p_minutes where id = p_user;
end;
$$;

-- 방장이 멤버의 퍼즐 요약 보기: 조각 기준 시간, 완성한 그림 수, 이번 주 조각 수
create or replace function public.member_puzzle(p_group uuid, p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare cur date := public.week_of(public.kst_today());
begin
  perform public.assert_group_owner(p_group, p_user);
  return jsonb_build_object(
    'pieceMinutes', coalesce((select piece_minutes from public.profiles where id = p_user), 60),
    'done', (select count(*) from (select week from public.puzzle_pieces where user_id = p_user group by week having count(*) = 7) x),
    'thisWeek', (select count(*) from public.puzzle_pieces where user_id = p_user and week = cur)
  );
end;
$$;

grant execute on function public.puzzle_state() to authenticated;
grant execute on function public.place_piece(date, int) to authenticated;
grant execute on function public.set_piece_minutes(uuid, int) to authenticated;
grant execute on function public.member_puzzle(uuid, uuid) to authenticated;
grant execute on function public.can_set_own_piece_minutes(uuid) to authenticated;
