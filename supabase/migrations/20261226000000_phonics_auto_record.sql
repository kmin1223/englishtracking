-- 파닉스 자동 기록 (2026-12-26)
--   파닉스 화면에 들어가면 공부 시간을 자동으로 재서, 나갈 때 이 함수로 한 건씩 올림
--   - 같은 id를 다시 보내면 그대로 둠 (연결이 끊겨 다시 보내도 두 번 기록되지 않음)
--   - 이미 있는 기록(수동 타이머·직접 추가·다른 기기)과 겹치는 부분은 빼고, 남는 구간 중 가장 긴 곳에만 기록
--   - 다른 기기에서 가족앱 타이머가 돌고 있으면(profiles.studying_since, 12시간 이내) 그 시각부터는 쓰인 시간으로 봄
--   - 파닉스 하루 1시간(한국 날짜) 안에서만: 남은 만큼으로 줄임
--   - 30초 미만은 기록하지 않음
--   - 기기 시계가 틀려도 맞게: 보낸 순간의 기기 시각(p_sent)과 서버 시각 차이만큼 옮겨서 기록
--   - 같은 사람의 저장은 한 번에 하나씩 (여러 기기에서 동시에 보내도 겹치지 않게)
--   보너스(20분마다 +10분)·하루 제한 검사는 기존 트리거(apply_session_bonus)가 그대로 적용
create or replace function public.phonics_auto_record(p_id uuid, p_start timestamptz, p_end timestamptz, p_sec int, p_sent timestamptz default null)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  shift interval := case when p_sent is null then interval '0' else now() - p_sent end;
  s timestamptz := p_start + shift;
  e timestamptz := least(p_end + shift, now());
  e0 timestamptz;
  busy_from timestamptz;
  cur timestamptz;
  best_s timestamptz;
  best_e timestamptz;
  r record;
  sec int;
  used int;
  row_bonus int;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('phonics_auto:' || uid::text));
  e0 := e;

  select duration_sec, bonus_sec into r from public.study_sessions where id = p_id and user_id = uid;
  if found then
    return jsonb_build_object('status', 'exists', 'sec', r.duration_sec, 'bonus', r.bonus_sec);
  end if;

  if p_sec is null or p_sec < 30 or e - s < interval '30 seconds' then
    return jsonb_build_object('status', 'short');
  end if;
  if s < now() - interval '2 days' then
    return jsonb_build_object('status', 'old');
  end if;

  -- 다른 기기의 가족앱 타이머
  select p.studying_since into busy_from from public.profiles p where p.id = uid;
  if busy_from is not null and busy_from > now() - interval '12 hours' and busy_from < e then
    e := greatest(s, busy_from);
  end if;

  -- 겹치지 않는 구간 중 가장 긴 곳
  cur := s;
  for r in
    select started_at, ended_at from public.study_sessions
    where user_id = uid and started_at < e and ended_at > s
    order by started_at
  loop
    if r.started_at > cur and (best_s is null or r.started_at - cur > best_e - best_s) then
      best_s := cur; best_e := r.started_at;
    end if;
    cur := greatest(cur, r.ended_at);
  end loop;
  if e > cur and (best_s is null or e - cur > best_e - best_s) then
    best_s := cur; best_e := e;
  end if;
  if best_s is null or best_e - best_s < interval '30 seconds' then
    return jsonb_build_object('status', 'overlap');
  end if;

  sec := least(p_sec, floor(extract(epoch from best_e - best_s))::int);

  -- 파닉스 하루 1시간
  select coalesce(sum(duration_sec), 0) into used from public.study_sessions
  where user_id = uid and tag = '파닉스'
    and (started_at at time zone 'Asia/Seoul')::date = (best_s at time zone 'Asia/Seoul')::date;
  if sec > 3600 - used then
    sec := 3600 - used;
    best_e := least(best_e, best_s + make_interval(secs => greatest(sec, 0)));
  end if;
  if sec < 30 then
    return jsonb_build_object('status', 'limit');
  end if;

  begin
    insert into public.study_sessions (id, user_id, started_at, ended_at, duration_sec, tag, source)
    values (p_id, uid, best_s, best_e, sec, '파닉스', 'timer')
    returning bonus_sec into row_bonus;
  exception when others then
    if sqlerrm like '%daily_limit%' then return jsonb_build_object('status', 'limit'); end if;
    raise;
  end;

  return jsonb_build_object('status', 'saved', 'sec', sec, 'bonus', coalesce(row_bonus, 0),
    'trimmed', best_s <> p_start + shift or best_e <> e0);
end;
$$;

revoke execute on function public.phonics_auto_record(uuid, timestamptz, timestamptz, int, timestamptz) from public, anon;
grant execute on function public.phonics_auto_record(uuid, timestamptz, timestamptz, int, timestamptz) to authenticated;
