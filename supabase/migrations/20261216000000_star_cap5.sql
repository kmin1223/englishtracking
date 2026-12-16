-- 하루에 받을 수 있는 별: 3개 → 5개 (2026-12-16부터)
-- 그 전 날들은 3개 기준 그대로(이미 확정된 별은 바뀌지 않음).
-- '별을 다 받은 날' 배지는 그날의 최대치(3개 또는 5개)를 다 받은 날로 셈.

create or replace function public.star_cap(p_day date) returns int language sql immutable as $$
  select case when p_day >= date '2026-12-16' then 5 else 3 end
$$;

create or replace function public.avatar_star_detail(p_user uuid)
returns table (day date, secs int, stars int, carry_in int, carry_out int, bonus int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  pm_now int := coalesce((select piece_minutes from public.profiles where id = p_user), 60);
  r record; prev_day date; prev_out int := 0; unit int; cin int; calc int; base int; st int; cap int;
begin
  for r in
    select coalesce(v.day, l.day) as d, coalesce(v.secs, 0) as s, l.stars as ls, l.pm as lpm
    from public.avatar_days(p_user) v
    full outer join (select * from public.avatar_star_days sd where sd.user_id = p_user) l on l.day = v.day
    order by 1
  loop
    unit := coalesce(r.lpm, pm_now) * 60;
    cap := public.star_cap(r.d);
    cin := case when r.d >= public.carry_launch() and prev_day = r.d - 1 then prev_out else 0 end;
    calc := least(cap, (r.s + cin) / unit);
    base := least(cap, r.s / unit);
    st := case when r.ls is not null then greatest(r.ls, calc) else calc end;
    day := r.d; secs := r.s; stars := st; carry_in := cin;
    carry_out := case when r.s > 0 and st < cap then greatest(0, r.s + cin - st * unit) else 0 end;
    bonus := greatest(0, calc - base);
    return next;
    prev_day := r.d; prev_out := carry_out;
  end loop;
end;
$$;
revoke execute on function public.avatar_star_detail(uuid) from public, anon, authenticated;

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
    'perfectDays', (select count(*) from sd where sd.stars >= public.star_cap(sd.day)),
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

create or replace function public.avatar_star_history()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', x.day, 's', x.stars, 'c', x.carry_in, 'b', x.bonus, 'm', public.star_cap(x.day)) order by x.day)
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
    'dailyMax', public.star_cap(public.kst_today()),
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
