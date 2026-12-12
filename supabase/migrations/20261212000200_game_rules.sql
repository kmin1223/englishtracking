-- 몬스터 사냥 규칙 보완
--  * 하루(한국 시간)에 5판까지
--  * 몬스터 종류(졸병·도적·마법사)는 난이도와 상관없이 무작위, 난이도는 단어 수준만 정함
--  * 30초도 안 걸린 게임은 이긴 것으로 치지 않음
--  * 틀린 단어는 '복습 단어'로 남겨 다음 게임에 먼저 내고, 처음에 맞히면 지움

create table if not exists public.avatar_review (
  user_id    uuid not null references auth.users (id) on delete cascade,
  word       text not null check (char_length(word) between 1 and 40),
  misses     int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, word)
);
alter table public.avatar_review enable row level security;
drop policy if exists "own review read" on public.avatar_review;
create policy "own review read" on public.avatar_review for select using (user_id = auth.uid());

create or replace function public.games_today(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.avatar_games g
  where g.user_id = p_user and (g.started_at at time zone 'Asia/Seoul')::date = public.kst_today()
$$;
revoke execute on function public.games_today(uuid) from public, anon, authenticated;

create or replace function public.game_start(p_level text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); gid uuid; r float8 := random(); v text; m text;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_level not in ('easy', 'mid', 'hard') then raise exception 'bad_level'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  if public.game_tickets(u) < 1 then raise exception 'no_ticket'; end if;
  if public.games_today(u) >= 5 then raise exception 'daily_game_limit'; end if;
  v := case when r < 0.06 then 'gold' when r < 0.23 then 'fire' when r < 0.40 then 'ice' else 'normal' end;
  m := (array['minion', 'rogue', 'mage'])[1 + floor(random() * 3)::int] || ':' || v;
  insert into public.avatar_games (user_id, level, monster) values (u, p_level, m) returning id into gid;
  return jsonb_build_object('id', gid, 'tickets', public.game_tickets(u), 'monster', m, 'gamesToday', public.games_today(u));
end;
$$;
grant execute on function public.game_start(text) to authenticated;

drop function if exists public.game_finish(uuid, int, int, boolean);
create or replace function public.game_finish(p_id uuid, p_first_try int, p_total int, p_won boolean,
                                              p_missed text[] default '{}', p_cleared text[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); g record;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  select * into g from public.avatar_games where id = p_id and user_id = u and finished_at is null for update;
  if found then
    update public.avatar_games
       set finished_at = now(),
           total = greatest(0, least(coalesce(p_total, 0), 50)),
           first_try = greatest(0, least(coalesce(p_first_try, 0), greatest(0, least(coalesce(p_total, 0), 50)))),
           won = coalesce(p_won, false) and now() - g.started_at >= interval '30 seconds'
     where id = p_id;
    -- 복습 단어: 틀린 단어는 남기고(최대 10개씩), 처음에 맞힌 복습 단어는 지움
    insert into public.avatar_review (user_id, word)
      select u, w from (select distinct left(trim(x), 40) as w from unnest(coalesce(p_missed, '{}')) x) t
      where w <> '' limit 10
    on conflict (user_id, word) do update set misses = public.avatar_review.misses + 1, updated_at = now();
    delete from public.avatar_review where user_id = u and word = any(coalesce(p_cleared, '{}'))
      and not (word = any(coalesce(p_missed, '{}')));
  end if;
  return public.avatar_state();
end;
$$;
grant execute on function public.game_finish(uuid, int, int, boolean, text[], text[]) to authenticated;

create or replace function public.avatar_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); v_secs bigint; lv int; got text[]; ann uuid[] := '{}'; p record; today int; tstars int; cin int := 0; cout int := 0; cbonus int := 0;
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
  -- 별 저금통: 어제 남은 시간(오늘만 쓸 수 있음), 오늘 남아서 내일로 넘어갈 시간
  select coalesce(max(x.carry_out), 0) into cin from public.avatar_star_detail(u) x
   where x.day = public.kst_today() - 1 and public.kst_today() >= public.carry_launch();
  select coalesce(max(x.carry_out), 0), coalesce(max(x.bonus), 0) into cout, cbonus from public.avatar_star_detail(u) x where x.day = public.kst_today();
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
    'carryIn', cin,
    'carryOut', cout,
    'carryBonus', cbonus,
    'badgeStats', public.avatar_badge_stats(u),
    'dex', public.avatar_dex(u),
    'gamesToday', public.games_today(u),
    'gameDailyMax', 5,
    'review', coalesce((select jsonb_agg(r.word order by r.updated_at desc) from (select * from public.avatar_review where user_id = u order by updated_at desc limit 30) r), '[]'::jsonb),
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
