-- 몬스터 도감
-- 게임마다 서버가 몬스터를 정해요: 난이도별 기본 몬스터(졸개·도적·마법사)와 변종(보통·불꽃·얼음·황금).
-- 황금은 드물게(약 6%), 불꽃·얼음은 17%씩, 나머지는 보통. 이긴 몬스터만 도감에 등록돼요.

alter table public.avatar_games add column if not exists monster text;
-- 예전 게임은 그 난이도의 보통 몬스터로
update public.avatar_games
   set monster = (case level when 'easy' then 'minion' when 'mid' then 'rogue' else 'mage' end) || ':normal'
 where monster is null;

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
  v := case when r < 0.06 then 'gold' when r < 0.23 then 'fire' when r < 0.40 then 'ice' else 'normal' end;
  m := (case p_level when 'easy' then 'minion' when 'mid' then 'rogue' else 'mage' end) || ':' || v;
  insert into public.avatar_games (user_id, level, monster) values (u, p_level, m) returning id into gid;
  return jsonb_build_object('id', gid, 'tickets', public.game_tickets(u), 'monster', m);
end;
$$;
grant execute on function public.game_start(text) to authenticated;

-- 도감: 몬스터마다 만난 횟수, 잡은 횟수, 처음 잡은 날
create or replace function public.avatar_dex(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.monster, jsonb_build_object('seen', x.seen, 'won', x.won, 'first', x.first)), '{}'::jsonb)
  from (
    select g.monster, count(*) as seen, count(*) filter (where g.won) as won,
           min((g.finished_at at time zone 'Asia/Seoul')::date) filter (where g.won) as first
    from public.avatar_games g where g.user_id = p_user and g.monster is not null and g.finished_at is not null
    group by g.monster
  ) x
$$;
revoke execute on function public.avatar_dex(uuid) from public, anon, authenticated;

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
    'dexCount', (select count(distinct g.monster) from public.avatar_games g where g.user_id = p_user and g.won and g.monster is not null)
  )
$$;
revoke execute on function public.avatar_badge_stats(uuid) from public, anon, authenticated;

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
