-- 가족앱 타이머 오프라인 기록 올리기 (2026-12-27)
--   앱은 기록을 기기에 먼저 저장하고, 연결되면 이 함수로 한 건씩 올림
--   - 같은 id를 다시 보내면 그대로 둠: 답을 못 받아 다시 보내도 두 번 기록되지 않고, 그 사이 방장이 고친 내용도 덮어쓰지 않음
--   - 하루 한도(듀오링고 30분, 그레이프시드 45분, 파닉스 1시간)는 올린 날이 아니라 공부를 시작한 날(한국 날짜) 기준:
--     그날 남은 만큼으로 줄여서 저장, 1분도 안 남았으면 저장하지 않고 'limit'
--   - 보너스는 기존 트리거(apply_session_bonus)가 시작한 날 기준으로 계산
--   - 같은 사람의 저장은 한 번에 하나씩 (파닉스 자동 기록과 같은 잠금 → 동시에 올려도 한도를 넘지 않음)
create or replace function public.record_session(p_id uuid, p_start timestamptz, p_end timestamptz, p_sec int, p_tag text, p_source text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  tg text := nullif(btrim(coalesce(p_tag, '')), '');
  lim int := case tg when '듀오링고' then 1800 when '그레이프시드' then 2700 when '파닉스' then 3600 end;
  sec int := least(p_sec, 86400);
  e timestamptz := p_end;
  used int;
  r public.study_sessions;
  st text := 'saved';
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('phonics_auto:' || uid::text));

  select * into r from public.study_sessions where id = p_id and user_id = uid;
  if found then
    st := 'exists';
  else
    if sec is null or sec < 1 or p_start is null or p_end is null then
      return jsonb_build_object('status', 'invalid');
    end if;
    -- 공부하는 동안 기기 시계가 뒤로 바뀌었으면 공부한 시간만큼은 지난 걸로
    if e <= p_start then e := p_start + make_interval(secs => sec); end if;
    if lim is not null then
      select coalesce(sum(s.duration_sec), 0) into used from public.study_sessions s
      where s.user_id = uid and s.tag = tg
        and (s.started_at at time zone 'Asia/Seoul')::date = (p_start at time zone 'Asia/Seoul')::date;
      if sec > lim - used then
        sec := lim - used;
        if sec < 60 then return jsonb_build_object('status', 'limit'); end if;
        e := least(e, p_start + make_interval(secs => sec));
        st := 'trimmed';
      end if;
    end if;
    insert into public.study_sessions (id, user_id, started_at, ended_at, duration_sec, tag, source)
    values (p_id, uid, p_start, e, sec, tg, case when p_source = 'manual' then 'manual' else 'timer' end)
    returning * into r;
  end if;

  return jsonb_build_object('status', st, 'start', r.started_at, 'end', r.ended_at,
    'sec', r.duration_sec, 'bonus', r.bonus_sec, 'edited', r.edited_by is not null);
end;
$$;

revoke execute on function public.record_session(uuid, timestamptz, timestamptz, int, text, text) from public, anon;
grant execute on function public.record_session(uuid, timestamptz, timestamptz, int, text, text) to authenticated;
