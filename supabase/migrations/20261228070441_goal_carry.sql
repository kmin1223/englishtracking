-- 목표를 넘긴 시간을 다음 달 목표로 이월 (2026-12에 넘긴 시간부터)
--  * 공부 기록·별·배지는 바꾸지 않아요. 넘어온 시간은 읽을 때 계산해요 (앱의 carryInto와 같은 규칙).
--  * 그룹 화면의 달성률에 쓰는 group_carry 를 더해요.
create or replace function public.month_carry(p_user uuid, p_month date)
returns bigint language plpgsql stable security definer set search_path = public as $$
declare
  m date := date '2026-12-01'; c numeric := 0; nxt date; dim int; hrs numeric; secs numeric; st date;
begin
  select started_on into st from public.profiles where id = p_user;
  while m < date_trunc('month', p_month)::date loop
    nxt := (m + interval '1 month')::date; dim := nxt - m;
    hrs := coalesce(
      (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= m order by g.effective_month desc limit 1),
      (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1), 100);
    select coalesce(sum(s.duration_sec + coalesce(s.bonus_sec, 0)), 0) into secs from public.study_sessions s
      where s.user_id = p_user and s.started_at >= (m::timestamp at time zone 'Asia/Seoul') and s.started_at < (nxt::timestamp at time zone 'Asia/Seoul');
    c := greatest(0, round(c + secs - hrs * 3600 / dim * (dim - case when st >= m and st < nxt then st - m else 0 end)));
    m := nxt;
  end loop;
  return c::bigint;
end;
$$;
revoke execute on function public.month_carry(uuid, date) from public, anon, authenticated;

create or replace function public.group_carry(p_group uuid, p_month date)
returns table (user_id uuid, carry_sec bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  -- 너무 먼 달을 물어 오래 도는 일이 없게 다음 달까지만
  return query select gm.user_id, public.month_carry(gm.user_id, least(p_month, (now() + interval '1 month')::date))
    from public.group_members gm where gm.group_id = p_group;
end;
$$;
revoke execute on function public.group_carry(uuid, date) from public, anon;
grant execute on function public.group_carry(uuid, date) to authenticated;
