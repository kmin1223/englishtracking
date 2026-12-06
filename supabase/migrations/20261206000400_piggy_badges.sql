-- 별 저금통과 배지
-- 별 저금통: 하루 별을 계산하고 남은 시간(별 1개가 안 되는 자투리)을 다음 날 하루만 더해 줌.
--   하루 최대 3개를 다 받은 날의 남는 시간은 넘기지 않음. 쉬는 날이 있으면 저금통은 비워짐.
--   2026-12-07부터 적용(12-06에 남은 시간부터 넘어감). 지난날 별은 다시 계산하지 않음.
-- 배지: 공부 기록에서 계산한 숫자(연속 일수, 누적 시간 등)를 돌려주고, 배지 목록과 기준은 앱에 있음.

create or replace function public.carry_launch() returns date language sql immutable as $$ select date '2026-12-07' $$;

-- 날짜별 별 계산 (저금통 포함). 확정한 날은 확정한 별보다 줄지 않음
create or replace function public.avatar_star_detail(p_user uuid)
returns table (day date, secs int, stars int, carry_in int, carry_out int, bonus int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  pm_now int := coalesce((select piece_minutes from public.profiles where id = p_user), 60);
  r record; prev_day date; prev_out int := 0; unit int; cin int; calc int; base int; st int;
begin
  for r in
    select coalesce(v.day, l.day) as d, coalesce(v.secs, 0) as s, l.stars as ls, l.pm as lpm
    from public.avatar_days(p_user) v
    full outer join (select * from public.avatar_star_days sd where sd.user_id = p_user) l on l.day = v.day
    order by 1
  loop
    unit := coalesce(r.lpm, pm_now) * 60;
    cin := case when r.d >= public.carry_launch() and prev_day = r.d - 1 then prev_out else 0 end;
    calc := least(3, (r.s + cin) / unit);
    base := least(3, r.s / unit);
    st := case when r.ls is not null then greatest(r.ls, calc) else calc end;
    day := r.d; secs := r.s; stars := st; carry_in := cin;
    carry_out := case when r.s > 0 and st < 3 then greatest(0, r.s + cin - st * unit) else 0 end;
    bonus := greatest(0, calc - base);
    return next;
    prev_day := r.d; prev_out := carry_out;
  end loop;
end;
$$;
revoke execute on function public.avatar_star_detail(uuid) from public, anon, authenticated;

create or replace function public.avatar_star_list(p_user uuid)
returns table (day date, secs int, stars int)
language sql stable security definer set search_path = public as $$
  select x.day, x.secs, x.stars from public.avatar_star_detail(p_user) x
$$;
revoke execute on function public.avatar_star_list(uuid) from public, anon, authenticated;

-- 이틀 지난 날의 별을 확정 (저금통 포함)
create or replace function public.avatar_close_days(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pm int := coalesce((select piece_minutes from public.profiles where id = p_user), 60);
begin
  insert into public.avatar_star_days (user_id, day, pm, stars)
  select p_user, x.day, pm, x.stars
  from public.avatar_star_detail(p_user) x
  where x.day < public.kst_today() - 1
  on conflict do nothing;
end;
$$;
revoke execute on function public.avatar_close_days(uuid) from public, anon, authenticated;

-- 배지에 쓰는 숫자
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
    'level', public.avatar_shown_level(p_user)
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

-- 통계의 별 기록: c = 저금통에서 쓴 시간(초), b = 저금통 덕분에 더 받은 별
create or replace function public.avatar_star_history()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', x.day, 's', x.stars, 'c', x.carry_in, 'b', x.bonus) order by x.day)
                      from public.avatar_star_detail(u) x where x.stars > 0), '[]'::jsonb),
    'spent', coalesce((select jsonb_agg(jsonb_build_object('d', (i.acquired_at at time zone 'Asia/Seoul')::date, 'item', i.item, 'price', c.price) order by i.acquired_at)
                       from public.avatar_items i join public.avatar_catalog c on c.id = i.item
                       where i.user_id = u and i.source = 'shop' and coalesce(c.price, 0) > 0), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('d', (g.started_at at time zone 'Asia/Seoul')::date, 'won', g.won) order by g.started_at)
                       from public.avatar_games g where g.user_id = u), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.avatar_star_history() from public, anon;
grant execute on function public.avatar_star_history() to authenticated;

-- 그룹: 멤버 아바타와 배지 숫자
drop function if exists public.group_avatars(uuid);
create or replace function public.group_avatars(p_group uuid)
returns table (user_id uuid, cls text, equip jsonb, level int, badges jsonb)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
  select gm.user_id, p.avatar_class, coalesce(p.avatar_equip, '{}'::jsonb), public.avatar_shown_level(gm.user_id), public.avatar_badge_stats(gm.user_id)
  from public.group_members gm join public.profiles p on p.id = gm.user_id
  where gm.group_id = p_group;
end;
$$;
revoke execute on function public.group_avatars(uuid) from public, anon;
grant execute on function public.group_avatars(uuid) to authenticated;
