-- 일정 알림이 제때 도는지 앱 설정에서 보이게 (2026-12-18)
--  * cal_alert_status(): 10분 예약 작업이 있는지, 마지막으로 언제 돌았는지만 알려 줌 (비밀값·명령 내용은 안 보여 줌)
--  * 10분 작업이 아직 없으면 한 번 더 만들어 봄 (앞 마이그레이션과 같은 방법)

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

create or replace function public.cal_alert_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ten_id bigint; hour_id bigint; last_ten timestamptz; last_hour timestamptz;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  begin
    select jobid into ten_id from cron.job where jobname = 'family-calendar-alerts' and active limit 1;
    select jobid into hour_id from cron.job
      where command ilike '%notify%' and command ilike '%reminder%' and active order by jobid limit 1;
    if ten_id is not null then
      select max(end_time) into last_ten from cron.job_run_details where jobid = ten_id and status = 'succeeded';
    end if;
    if hour_id is not null then
      select max(end_time) into last_hour from cron.job_run_details where jobid = hour_id and status = 'succeeded';
    end if;
  exception when others then
    return jsonb_build_object('known', false);
  end;
  return jsonb_build_object('known', true, 'ten', ten_id is not null, 'hourly', hour_id is not null,
                            'last', coalesce(last_ten, last_hour));
end;
$$;
revoke execute on function public.cal_alert_status() from public, anon;
grant execute on function public.cal_alert_status() to authenticated;
