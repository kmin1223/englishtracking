-- 영어 공부 타이머: 저녁 리마인더 알림
-- schema.sql, groups.sql, cheers-push.sql 다음에 SQL Editor 에 붙여넣고 Run 하세요. 여러 번 실행해도 안전합니다.
-- (매시 정각에 알림 함수를 부르는 예약 작업은 배포 폴더 바깥의 reminder-cron-비공개.sql 에 따로 있습니다)

-- 1) 몇 시에 알림을 받을지 (한국 시간 0~23시, 비어 있으면 끄기). 기본은 저녁 7시
alter table public.profiles add column if not exists remind_hour smallint default 19;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_remind_hour') then
    alter table public.profiles add constraint profiles_remind_hour check (remind_hour is null or remind_hour between 0 and 23);
  end if;
end $$;

-- 2) 지금 알림을 보낼 사람: 그 시각으로 설정했고, 알림을 켠 기기가 있고,
--    오늘(한국 시간) 기록이 없고, 지금 공부 중이 아닌 사람
create or replace function public.reminder_targets(p_hour int)
returns table (user_id uuid, display_name text, studied_yesterday boolean)
language sql stable security definer set search_path = public
as $$
  with bounds as (
    select (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul') as today_start
  )
  select p.id, p.display_name,
         exists (select 1 from public.study_sessions s, bounds b
                 where s.user_id = p.id and s.started_at >= b.today_start - interval '1 day' and s.started_at < b.today_start)
  from public.profiles p, bounds b
  where p.remind_hour = p_hour
    and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id)
    and not exists (select 1 from public.study_sessions s where s.user_id = p.id and s.started_at >= b.today_start)
    and not (p.studying_since is not null and p.studying_since > now() - interval '12 hours');
$$;

-- 알림 함수(서버)만 부를 수 있음
revoke execute on function public.reminder_targets(int) from public, anon, authenticated;
grant  execute on function public.reminder_targets(int) to service_role;
