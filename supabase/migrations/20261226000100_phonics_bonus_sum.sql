-- 파닉스 보너스를 하루 합계로 (2026-12-26)
--   20분마다 +10분을 기록 하나하나가 아니라 같은 날(한국 날짜) 파닉스 시간을 합쳐서 계산
--   → 20분을 한 번에 하든, 10분씩 두 번 하든(자동 기록 포함) 똑같이 +10분
--   - 기록마다 "그 기록으로 새로 넘은 20분 칸"만큼만 bonus_sec에 둠 (시작 시각 순서) → 합계 보너스가 두 번 붙지 않음
--   - 보너스 대상은 예전과 같음: 타이머 기록(source='timer') 또는 방장이 고친 기록
--   - 기록을 추가·수정·삭제하면 그날 뒤쪽 파닉스 기록의 보너스를 다시 계산
--   나머지 공부 종류 규칙은 20261225095541_phonics_tag.sql 그대로
create or replace function public.apply_session_bonus()
returns trigger
language plpgsql
as $$
declare
  used int;
  prior int;
  d int := coalesce(new.duration_sec, 0);
begin
  if new.tag in ('소리내어 읽기', '아빠랑 공부', '소리내어 책읽기', '영어대화', '파닉스') and (new.source = 'timer' or new.edited_by is not null) then
    if new.tag in ('소리내어 읽기', '소리내어 책읽기') and new.started_at >= timestamptz '2026-12-17 00:00:00+09' then
      new.bonus_sec := (d / 1800) * 1800 + case when d % 1800 >= 1200 then 600 else 0 end;
    elsif new.tag = '아빠랑 공부' and new.started_at >= timestamptz '2026-12-25 00:00:00+09' then
      new.bonus_sec := (d / 60) * 60;
    elsif new.tag = '영어대화' then
      new.bonus_sec := (d / 120) * 60;
    elsif new.tag = '파닉스' then
      -- 같은 날, 이 기록보다 먼저 시작한 보너스 대상 파닉스 기록의 합
      select coalesce(sum(s.duration_sec), 0) into prior
      from public.study_sessions s
      where s.user_id = new.user_id and s.tag = '파닉스' and s.id <> new.id
        and (s.source = 'timer' or s.edited_by is not null)
        and (s.started_at at time zone 'Asia/Seoul')::date = (new.started_at at time zone 'Asia/Seoul')::date
        and (s.started_at < new.started_at or (s.started_at = new.started_at and s.id < new.id));
      new.bonus_sec := ((prior + d) / 1200) * 600 - (prior / 1200) * 600;
    else
      new.bonus_sec := (d / 1200) * 600;   -- 예전 기록: 20분마다 +10분
    end if;
  else
    new.bonus_sec := 0;
  end if;
  -- 하루 제한: 새 기록이거나 시간이 바뀔 때만 (보너스만 다시 계산할 때는 건너뜀)
  if new.edited_by is null and new.tag in ('듀오링고', '그레이프시드', '파닉스')
     and (tg_op = 'INSERT' or new.duration_sec is distinct from old.duration_sec
          or new.started_at is distinct from old.started_at or new.tag is distinct from old.tag) then
    select coalesce(sum(s.duration_sec), 0) into used
    from public.study_sessions s
    where s.user_id = new.user_id and s.tag = new.tag and s.id <> new.id
      and (s.started_at at time zone 'Asia/Seoul')::date = (new.started_at at time zone 'Asia/Seoul')::date;
    if used + new.duration_sec > (case new.tag when '그레이프시드' then 2700 when '파닉스' then 3600 else 1800 end) + 30 then
      raise exception 'daily_limit';
    end if;
  end if;
  return new;
end;
$$;

-- 파닉스 기록이 바뀐 날의 다른 파닉스 기록 보너스를 다시 계산 (bonus_sec만 바뀜)
create or replace function public.recalc_phonics_bonus()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  r record;
begin
  if pg_trigger_depth() > 1 then return null; end if;   -- 다시 계산하면서 생긴 변경에는 반응하지 않음
  for r in
    select distinct x.user_id, x.day from (
      select new.user_id, (new.started_at at time zone 'Asia/Seoul')::date as day, new.tag where tg_op <> 'DELETE'
      union all
      select old.user_id, (old.started_at at time zone 'Asia/Seoul')::date, old.tag where tg_op <> 'INSERT'
    ) x where x.tag = '파닉스'
  loop
    update public.study_sessions s set duration_sec = s.duration_sec
    where s.user_id = r.user_id and s.tag = '파닉스'
      and (s.started_at at time zone 'Asia/Seoul')::date = r.day
      and (tg_op = 'DELETE' or s.id <> new.id);
  end loop;
  return null;
end;
$$;
revoke execute on function public.recalc_phonics_bonus() from public, anon, authenticated;

drop trigger if exists study_sessions_phonics_bonus on public.study_sessions;
create trigger study_sessions_phonics_bonus
  after insert or update of started_at, duration_sec, tag, source, edited_by or delete on public.study_sessions
  for each row execute function public.recalc_phonics_bonus();

-- 지금까지의 파닉스 기록도 새 규칙으로 (파닉스는 2026-12-25부터 생김)
update public.study_sessions set duration_sec = duration_sec where tag = '파닉스';
