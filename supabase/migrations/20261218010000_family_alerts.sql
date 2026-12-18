-- 가족 일정 알림 (2026-12-18)
--  * 일정 알림: 시간이 정해진 일정 1시간 전에, 그 일정의 사람(고른 사람, 없으면 제목 속 이름)에게
--  * 축구 전날 밤 9시: 내일 축구 시간·장소·복장을 가족 모두에게
--  * 아침 7시 요약: 오늘 가족 일정을 가족 모두에게
--  * 각자 설정에서 끌 수 있음 (cal_alert: 일정 알림·축구 전날, cal_brief: 아침 요약)
--  * 보낸 기록(family_alert_log)으로 같은 알림을 두 번 보내지 않음

alter table public.profiles add column if not exists cal_alert boolean default true;
alter table public.profiles add column if not exists cal_brief boolean default true;

create table if not exists public.family_alert_log (
  key     text primary key,
  sent_at timestamptz not null default now()
);
alter table public.family_alert_log enable row level security;   -- 정책 없음: 알림 함수(서버)만

-- 10분마다 알림 함수 부르기: 이미 있는 매시 정각 예약 작업(저녁 공부 알림)을 그대로 본떠서
-- 비밀값이 저장소에 남지 않게, 예약 작업의 내용은 DB 안에서만 복사함.
-- 복사할 작업이 없으면 건너뜀 (그때는 매시 정각 작업이 일정 알림도 함께 보냄)
do $$
declare c text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and not exists (select 1 from cron.job where jobname = 'family-calendar-alerts') then
    select command into c from cron.job
      where command ilike '%notify%' and command ilike '%reminder%'
      order by jobid limit 1;
    if c is not null then
      perform cron.schedule('family-calendar-alerts', '5,15,25,35,45,55 * * * *', replace(c, 'reminder', 'calendar'));
    end if;
  end if;
exception when others then
  raise notice 'family-calendar-alerts schedule skipped';
end $$;
