-- 소리내어 읽기 보너스 강화 (2026-12-17 한국 시간 0시 이후 시작한 기록부터)
--   소리내어 읽기: 한 번 기록마다 30분마다 +30분, 남은 시간이 20분 이상이면 +10분 더
--     (20분 → +10분, 30분 → +30분, 50분 → +40분, 1시간 → +1시간)
--   아빠랑 공부, 그 전 기록: 예전 그대로 20분마다 +10분
-- 보너스는 타이머 기록이거나 방장이 고친 기록에만 붙는 것도 그대로.
create or replace function public.apply_session_bonus()
returns trigger
language plpgsql
as $$
declare
  used int;
  d int := coalesce(new.duration_sec, 0);
begin
  if new.tag in ('소리내어 읽기', '아빠랑 공부', '소리내어 책읽기') and (new.source = 'timer' or new.edited_by is not null) then
    if new.tag in ('소리내어 읽기', '소리내어 책읽기') and new.started_at >= timestamptz '2026-12-17 00:00:00+09' then
      new.bonus_sec := (d / 1800) * 1800 + case when d % 1800 >= 1200 then 600 else 0 end;
    else
      new.bonus_sec := (d / 1200) * 600;
    end if;
  else
    new.bonus_sec := 0;
  end if;
  if new.edited_by is null and new.tag in ('듀오링고', '그레이프시드') then
    select coalesce(sum(s.duration_sec), 0) into used
    from public.study_sessions s
    where s.user_id = new.user_id and s.tag = new.tag and s.id <> new.id
      and (s.started_at at time zone 'Asia/Seoul')::date = (new.started_at at time zone 'Asia/Seoul')::date;
    if used + new.duration_sec > (case new.tag when '그레이프시드' then 2700 else 1800 end) + 30 then
      raise exception 'daily_limit';
    end if;
  end if;
  return new;
end;
$$;
