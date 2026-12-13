-- 구구단 (별 없음)
--  * 외우기·연습 결과를 칸(2~9단 × 1~9)마다 저장: 맞힌 수, 틀린 수, 연속 맞힘, 맞힌 날 수
--  * '외웠다' = 연속 3번 맞히고, 서로 다른 이틀 이상 맞힌 칸
--  * 구구단 몬스터 사냥은 도전권 없이 하루 5판 (영어 사냥과 따로). 도감·배지는 같이 씀
--  * 영어 도전권과 하루 판수는 영어 게임만 셈

alter table public.avatar_games add column if not exists kind text not null default 'word';
alter table public.avatar_games drop constraint if exists avatar_games_kind_check;
alter table public.avatar_games add constraint avatar_games_kind_check check (kind in ('word', 'gugu'));

create or replace function public.game_tickets(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0,
    coalesce((select sum(x.stars) from public.avatar_star_list(p_user) x where x.day >= public.game_launch()), 0)::int
    - (select count(*) from public.avatar_games g where g.user_id = p_user and g.kind = 'word')::int)
$$;
revoke execute on function public.game_tickets(uuid) from public, anon, authenticated;

create or replace function public.games_today(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.avatar_games g
  where g.user_id = p_user and g.kind = 'word' and (g.started_at at time zone 'Asia/Seoul')::date = public.kst_today()
$$;
revoke execute on function public.games_today(uuid) from public, anon, authenticated;

create or replace function public.gugu_today(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.avatar_games g
  where g.user_id = p_user and g.kind = 'gugu' and (g.started_at at time zone 'Asia/Seoul')::date = public.kst_today()
$$;
revoke execute on function public.gugu_today(uuid) from public, anon, authenticated;

create table if not exists public.gugu_facts (
  user_id     uuid not null references auth.users (id) on delete cascade,
  a           smallint not null check (a between 2 and 9),
  b           smallint not null check (b between 1 and 9),
  right_n     int not null default 0,
  wrong_n     int not null default 0,
  streak      int not null default 0,
  right_days  int not null default 0,
  last_right  date,
  updated_at  timestamptz not null default now(),
  primary key (user_id, a, b)
);
alter table public.gugu_facts enable row level security;
drop policy if exists "own gugu read" on public.gugu_facts;
create policy "own gugu read" on public.gugu_facts for select using (user_id = auth.uid());

-- 다 외운 단 수 (9칸 모두 '외웠다')
create or replace function public.gugu_dan_mastered(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from (
    select f.a from public.gugu_facts f
    where f.user_id = p_user and f.streak >= 3 and f.right_days >= 2
    group by f.a having count(*) = 9
  ) x
$$;
revoke execute on function public.gugu_dan_mastered(uuid) from public, anon, authenticated;

create or replace function public.gugu_facts_json(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('a', f.a, 'b', f.b, 'r', f.right_n, 'w', f.wrong_n, 's', f.streak, 'd', f.right_days) order by f.a, f.b), '[]'::jsonb)
  from public.gugu_facts f where f.user_id = p_user
$$;
revoke execute on function public.gugu_facts_json(uuid) from public, anon, authenticated;

create or replace function public.gugu_state()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object('facts', public.gugu_facts_json(u), 'today', public.gugu_today(u), 'max', 5);
end;
$$;
grant execute on function public.gugu_state() to authenticated;

-- 연습·사냥 결과 저장: [{a, b, ok}, ...] 한 번에 최대 60개
create or replace function public.gugu_record(p_results jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); x jsonb; va int; vb int; ok boolean; n int := 0;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if jsonb_typeof(p_results) <> 'array' then raise exception 'bad_input'; end if;
  for x in select * from jsonb_array_elements(p_results) loop
    n := n + 1; exit when n > 60;
    begin va := (x->>'a')::int; vb := (x->>'b')::int; ok := coalesce((x->>'ok')::boolean, false);
    exception when others then continue; end;
    continue when va is null or vb is null or va not between 2 and 9 or vb not between 1 and 9;
    insert into public.gugu_facts as f (user_id, a, b, right_n, wrong_n, streak, right_days, last_right)
    values (u, va, vb, case when ok then 1 else 0 end, case when ok then 0 else 1 end, case when ok then 1 else 0 end,
            case when ok then 1 else 0 end, case when ok then public.kst_today() end)
    on conflict (user_id, a, b) do update set
      right_n = f.right_n + case when ok then 1 else 0 end,
      wrong_n = f.wrong_n + case when ok then 0 else 1 end,
      streak = case when ok then f.streak + 1 else 0 end,
      right_days = f.right_days + case when ok and f.last_right is distinct from public.kst_today() then 1 else 0 end,
      last_right = case when ok then public.kst_today() else f.last_right end,
      updated_at = now();
  end loop;
  return public.gugu_state();
end;
$$;
grant execute on function public.gugu_record(jsonb) to authenticated;

-- 구구단 몬스터 사냥: 도전권 없이 하루 5판
create or replace function public.gugu_start()
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); gid uuid; r float8 := random(); v text; m text;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  if public.gugu_today(u) >= 5 then raise exception 'gugu_daily_limit'; end if;
  v := case when r < 0.06 then 'gold' when r < 0.23 then 'fire' when r < 0.40 then 'ice' else 'normal' end;
  m := (array['minion', 'rogue', 'mage'])[1 + floor(random() * 3)::int] || ':' || v;
  insert into public.avatar_games (user_id, level, monster, kind) values (u, 'easy', m, 'gugu') returning id into gid;
  return jsonb_build_object('id', gid, 'monster', m, 'today', public.gugu_today(u));
end;
$$;
grant execute on function public.gugu_start() to authenticated;

-- 같은 그룹 멤버의 구구단 정복판 보기
create or replace function public.gugu_member(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_user <> auth.uid() and not exists (
    select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = p_user) then raise exception 'not_member'; end if;
  return jsonb_build_object('facts', public.gugu_facts_json(p_user));
end;
$$;
grant execute on function public.gugu_member(uuid) to authenticated;

create or replace function public.avatar_badge_stats(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with d as (
    select (s.started_at at time zone 'Asia/Seoul')::date as day,
           sum(s.duration_sec + coalesce(s.bonus_sec, 0)) as secs,
           bool_or(extract(hour from (s.started_at at time zone 'Asia/Seoul')) between 5 and 7) as early
    from public.study_sessions s
    where s.user_id = p_user and public.avatar_counted(p_user, s.source, s.edited_by)
      and (s.started_at at time zone 'Asia/Seoul')::date <= public.kst_today()
    group by 1
  ),
  isl as (select d.day, d.day - (row_number() over (order by d.day))::int as g from d where d.secs >= 600),
  runs as (select count(*) as n, max(isl.day) as last from isl group by isl.g),
  m as (select date_trunc('month', d.day)::date as month, sum(d.secs) as secs from d group by 1),
  sd as (select * from public.avatar_star_detail(p_user))
  select jsonb_build_object(
    'totalSec', public.avatar_total_secs(p_user),
    'streakMax', coalesce((select max(n) from runs), 0),
    'streakNow', coalesce((select n from runs where last >= public.kst_today() - 1 order by last desc limit 1), 0),
    'perfectDays', (select count(*) from sd where sd.stars >= 3),
    'piggy', (select count(*) from sd where sd.bonus > 0),
    'early', (select count(*) from d where d.early),
    'monthsMet', (select count(*) from m where m.secs >= 3600 * coalesce(
        (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= m.month order by g.effective_month desc limit 1),
        (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1),
        100)),
    'wins', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won),
    'perfectGames', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won and g.total > 0 and g.first_try >= g.total),
    'level', public.avatar_shown_level(p_user),
    'guguDan', public.gugu_dan_mastered(p_user),
    'dexCount', (select count(distinct g.monster) from public.avatar_games g where g.user_id = p_user and g.won and g.monster is not null)
  )
$$;
revoke execute on function public.avatar_badge_stats(uuid) from public, anon, authenticated;
