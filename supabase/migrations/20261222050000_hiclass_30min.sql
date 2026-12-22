-- 하이클래스 새 글 확인을 낮 동안 30분마다로 (2026-12-22)
--  * 아침 7시부터 밤 10시 반까지(한국 시각) 30분마다 = 22:00~13:30 UTC
--  * 출입 토큰을 저장해 두고 다시 써서, 토큰 교환은 하루 한 번쯤만 해요(서버만 읽는 비공개 표)
alter table public.hiclass_auth add column if not exists id_token text;
alter table public.hiclass_auth add column if not exists id_expires timestamptz;

do $$
declare j bigint;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    select jobid into j from cron.job where jobname = 'hiclass-daily';
    if j is not null then
      perform cron.alter_job(j, schedule := '*/30 22-23,0-13 * * *');
    end if;
  end if;
exception when others then
  raise notice 'hiclass-daily reschedule skipped';
end $$;
