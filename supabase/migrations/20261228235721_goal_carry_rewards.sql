-- '한 달 목표 달성' 보상(배지·전설의 오라)을 화면의 달성률과 같은 기준으로 맞춤
--  * 지난달에 넘긴 시간(이월, 2026-12부터)을 더하고, 달 중간에 시작한 첫 달은 남은 날수만큼의 목표로 봐요.
--  * 그달에 공부한 기록이 있어야 세요. 별에 넣지 않는 기록(avatar_counted가 거짓)은 전처럼 빼요.
--  * 예전 기준보다 줄어드는 사람은 없어요.
create or replace function public.avatar_months_met(p_user uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare r record; c numeric := 0; goal numeric; dim int; hrs numeric; st date; n int := 0;
begin
  select started_on into st from public.profiles where id = p_user;
  -- 공부를 쉰 달도 이월에서 목표만큼 빠지도록 첫 달부터 이번 달까지 모두 훑음
  for r in
    with s as (
      select date_trunc('month', x.started_at at time zone 'Asia/Seoul')::date as month,
             sum(x.duration_sec + coalesce(x.bonus_sec, 0)) as secs
        from public.study_sessions x
       where x.user_id = p_user and public.avatar_counted(p_user, x.source, x.edited_by)
         and (x.started_at at time zone 'Asia/Seoul')::date <= public.kst_today()
       group by 1)
    select g.m::date as month, coalesce(s.secs, 0) as secs
      from generate_series((select min(month) from s)::timestamp, date_trunc('month', public.kst_today()::timestamp), interval '1 month') g(m)
      left join s on s.month = g.m::date order by 1
  loop
    dim := extract(day from (r.month + interval '1 month' - interval '1 day'));
    hrs := coalesce(
      (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= r.month order by g.effective_month desc limit 1),
      (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1), 100);
    goal := hrs * 3600 / dim * (dim - case when date_trunc('month', st)::date = r.month then st - r.month else 0 end);
    if r.secs > 0 and round(r.secs + c) >= round(goal) then n := n + 1; end if;
    c := case when r.month >= date '2026-12-01' then greatest(0, round(c + r.secs - goal)) else 0 end;
  end loop;
  return n;
end;
$$;
revoke execute on function public.avatar_months_met(uuid) from public, anon, authenticated;

create or replace function public.avatar_month_goal_met(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.avatar_months_met(p_user) > 0
$$;
revoke execute on function public.avatar_month_goal_met(uuid) from public, anon, authenticated;

create or replace function public.avatar_badge_stats(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $function$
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
  sd as (select * from public.avatar_star_detail(p_user))
  select jsonb_build_object(
    'totalSec', public.avatar_total_secs(p_user),
    'streakMax', coalesce((select max(n) from runs), 0),
    'streakNow', coalesce((select n from runs where last >= public.kst_today() - 1 order by last desc limit 1), 0),
    'perfectDays', (select count(*) from sd where sd.stars >= public.star_cap(sd.day)),
    'piggy', (select count(*) from sd where sd.bonus > 0),
    'early', (select count(*) from d where d.early),
    'monthsMet', public.avatar_months_met(p_user),
    'wins', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won),
    'perfectGames', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won and g.total > 0 and g.first_try >= g.total),
    'hardWins', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won and coalesce(g.kind, 'word') = 'word' and g.level in ('mid', 'hard')),
    'wordsKnown', (select count(*) from public.avatar_words w where w.user_id = p_user and w.right_n >= 3 and w.right_n > w.wrong_n),
    'level', public.avatar_shown_level(p_user),
    'guguDan', public.gugu_dan_mastered(p_user),
    'dexCount', (select count(distinct g.monster) from public.avatar_games g where g.user_id = p_user and g.won and g.monster is not null)
  )
$function$;
revoke execute on function public.avatar_badge_stats(uuid) from public, anon, authenticated;
