-- 몬스터 사냥 (영어 단어 게임)
--   * 별을 하나 받을 때마다 도전권 1장 (게임 시작일부터). 별은 그대로 남아 상점에서 써요.
--   * 게임 시간은 공부 시간에 넣지 않아요.
--   * 게임 시작할 때 도전권을 쓰고, 끝나면 결과(처음에 맞힌 수, 이겼는지)를 남겨요.
-- 여러 번 실행해도 안전합니다.

create table if not exists public.avatar_games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  level       text not null check (level in ('easy', 'mid', 'hard')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  first_try   int,
  total       int,
  won         boolean not null default false
);
create index if not exists avatar_games_user on public.avatar_games (user_id, started_at);
alter table public.avatar_games enable row level security;
drop policy if exists "own games read" on public.avatar_games;
create policy "own games read" on public.avatar_games for select using (user_id = auth.uid());
-- 쓰기는 아래 함수로만

create or replace function public.game_launch() returns date language sql immutable as $$ select date '2026-12-06' $$;

-- 남은 도전권 = 게임 시작일부터 받은 별 − 시작한 게임
create or replace function public.game_tickets(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(0,
    coalesce((select sum(x.stars) from public.avatar_star_list(p_user) x where x.day >= public.game_launch()), 0)::int
    - (select count(*) from public.avatar_games g where g.user_id = p_user)::int)
$$;
revoke execute on function public.game_tickets(uuid) from public, anon, authenticated;

create or replace function public.game_start(p_level text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); gid uuid;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_level not in ('easy', 'mid', 'hard') then raise exception 'bad_level'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  if public.game_tickets(u) < 1 then raise exception 'no_ticket'; end if;
  insert into public.avatar_games (user_id, level) values (u, p_level) returning id into gid;
  return jsonb_build_object('id', gid, 'tickets', public.game_tickets(u));
end;
$$;
grant execute on function public.game_start(text) to authenticated;

create or replace function public.game_finish(p_id uuid, p_first_try int, p_total int, p_won boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.avatar_games
     set finished_at = now(), first_try = greatest(0, least(coalesce(p_first_try, 0), 50)),
         total = greatest(0, least(coalesce(p_total, 0), 50)), won = coalesce(p_won, false)
   where id = p_id and user_id = auth.uid() and finished_at is null;
  return public.avatar_state();
end;
$$;
grant execute on function public.game_finish(uuid, int, int, boolean) to authenticated;

create or replace function public.avatar_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); v_secs bigint; lv int; got text[]; ann uuid[] := '{}'; p record; today int; tstars int;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform set_config('app.trusted', 'on', true);
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  perform public.avatar_close_days(u);
  got := public.avatar_grant_rewards(u);
  v_secs := public.avatar_total_secs(u);
  select * into p from public.profiles where id = u;
  lv := greatest(coalesce(p.avatar_level_max, 1), public.avatar_level(v_secs));
  if lv >= 5 and lv / 5 > coalesce(p.avatar_level_max, 1) / 5 and p.avatar_class is not null then
    with ins as (
      insert into public.group_messages (group_id, user_id, body)
      select gm.group_id, u, '⚔️ ' || left(coalesce(nullif(btrim(p.display_name), ''), '멤버'), 20) || '님의 '
             || public.avatar_class_ko(p.avatar_class) || '가 Lv. ' || lv || '에 올랐어요!'
      from public.group_members gm join public.groups g on g.id = gm.group_id
      where gm.user_id = u and g.chat_enabled
      returning id
    ) select coalesce(array_agg(id), '{}') into ann from ins;
  end if;
  if lv <> coalesce(p.avatar_level_max, 1) or lv <> coalesce(p.avatar_announced_level, 1) then
    update public.profiles set avatar_level_max = lv, avatar_announced_level = lv where id = u;
  end if;
  select coalesce(sum(x.secs), 0), coalesce(sum(x.stars), 0) into today, tstars from public.avatar_star_list(u) x where x.day = public.kst_today();
  return jsonb_build_object(
    'cls', p.avatar_class,
    'equip', coalesce(p.avatar_equip, '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(item order by acquired_at) from public.avatar_items where user_id = u), '[]'::jsonb),
    'level', lv,
    'totalSec', v_secs,
    'levelSec', public.avatar_level_secs(lv),
    'nextSec', public.avatar_level_secs(lv + 1),
    'starsEarned', public.avatar_stars_earned(u),
    'starsSpent', public.avatar_stars_spent(u),
    'stars', greatest(0, public.avatar_stars_earned(u) - public.avatar_stars_spent(u)),
    'todaySec', today,
    'todayStars', tstars,
    'dailyMax', 3,
    'pieceMinutes', coalesce(p.piece_minutes, 60),
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'manualCounts', public.can_set_own_piece_minutes(u),
    'tickets', public.game_tickets(u),
    'gamesWon', (select count(*) from public.avatar_games g where g.user_id = u and g.won),
    'newRewards', to_jsonb(got),
    'announced', to_jsonb(ann)
  );
end;
$$;

