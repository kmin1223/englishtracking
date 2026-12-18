-- 가족 일정: 검색, 앱에서 반복 일정 만들기, 가족이 고친 일정 바로 반영 (2026-12-18)
--  * 반복 일정은 날짜마다 하나씩 일정을 만들고 series_id 로 묶음.
--    그래서 알림·공유 캘린더 보내기·고치기가 보통 일정과 똑같이 동작하고, 구글 캘린더 스크립트는 바꿀 필요 없음
--    (구글 캘린더에는 날짜마다 따로 된 일정으로 들어감)
--  * 반복 일정 고치기·지우기: "이 일정만"은 기존 cal_save / cal_delete, "이후 모두"는 아래 함수

alter table public.family_events add column if not exists series_id uuid;
create index if not exists family_events_series on public.family_events (series_id) where series_id is not null;

create or replace function public.cal_event_json(e public.family_events)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', e.id, 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'allDay', e.all_day,
    'place', e.place, 'note', e.note, 'who', to_jsonb(e.who), 'kind', e.kind, 'source', e.source,
    'recurring', e.recurring, 'sync', e.sync_state, 'by', e.updated_by, 'at', e.updated_at, 'series', e.series_id)
$$;

-- 검색: 제목·장소·메모에 글자가 들어간 일정 (가까운 날짜 먼저, 최대 60개)
create or replace function public.cal_search(p_group uuid, p_q text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := btrim(coalesce(p_q, ''));
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if char_length(q) < 1 or char_length(q) > 40 then return '[]'::jsonb; end if;
  q := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((select jsonb_agg(public.cal_event_json(e) order by abs(extract(epoch from e.starts_at - now())))
    from (select * from public.family_events e
          where e.group_id = p_group and not e.deleted
            and (e.title ilike q or coalesce(e.place, '') ilike q or coalesce(e.note, '') ilike q)
          order by abs(extract(epoch from e.starts_at - now())) limit 60) e), '[]'::jsonb);
end;
$$;
revoke execute on function public.cal_search(uuid, text) from public, anon;
grant execute on function public.cal_search(uuid, text) to authenticated;

-- 반복 일정 만들기: 앱이 계산한 시작 시각들(최대 60개, 1년 안)로 일정을 하나씩 만듦
create or replace function public.cal_series_create(p_group uuid, p_title text, p_starts timestamptz[], p_dur_sec int,
  p_all_day boolean, p_place text, p_note text, p_who uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare sid uuid := gen_random_uuid(); s timestamptz; first_ timestamptz; n int := 0; r jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if p_starts is null or cardinality(p_starts) < 2 or cardinality(p_starts) > 60 then raise exception 'bad_repeat'; end if;
  select min(x) into first_ from unnest(p_starts) x;
  if (select max(x) from unnest(p_starts) x) - first_ > interval '370 days' then raise exception 'bad_repeat'; end if;
  if p_dur_sec is not null and (p_dur_sec < 0 or p_dur_sec > 62 * 86400) then raise exception 'bad_time'; end if;
  for s in select distinct x from unnest(p_starts) x order by 1 loop
    r := public.cal_save(p_group, null, p_title, s, case when p_dur_sec is null then null else s + make_interval(secs => p_dur_sec) end,
                         p_all_day, p_place, p_note, p_who);
    update public.family_events set series_id = sid where id = (r->>'id')::uuid;
    n := n + 1;
  end loop;
  return jsonb_build_object('series', sid, 'count', n);
end;
$$;
revoke execute on function public.cal_series_create(uuid, text, timestamptz[], int, boolean, text, text, uuid[]) from public, anon;
grant execute on function public.cal_series_create(uuid, text, timestamptz[], int, boolean, text, text, uuid[]) to authenticated;

-- 반복 일정 "이 일정과 이후 모두" 고치기: 고친 일정의 시작 시각이 바뀐 만큼 이후 일정도 같이 옮김
create or replace function public.cal_series_update(p_id uuid, p_title text, p_start timestamptz, p_end timestamptz,
  p_all_day boolean, p_place text, p_note text, p_who uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.family_events; o public.family_events; shift interval; dur interval; n int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into e from public.family_events where id = p_id and not deleted;
  if e.id is null then raise exception 'not_found'; end if;
  if not public.cal_is_member(e.group_id) then raise exception 'not_member'; end if;
  if e.series_id is null then raise exception 'not_series'; end if;
  if p_start is null or (p_end is not null and p_end < p_start) then raise exception 'bad_time'; end if;
  shift := p_start - e.starts_at;
  dur := case when p_end is null then null else p_end - p_start end;
  for o in select * from public.family_events
           where series_id = e.series_id and group_id = e.group_id and not deleted and starts_at >= e.starts_at
           order by starts_at loop
    perform public.cal_save(o.group_id, o.id, p_title, o.starts_at + shift,
                            case when dur is null then null else o.starts_at + shift + dur end,
                            p_all_day, p_place, p_note, p_who);
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n);
end;
$$;
revoke execute on function public.cal_series_update(uuid, text, timestamptz, timestamptz, boolean, text, text, uuid[]) from public, anon;
grant execute on function public.cal_series_update(uuid, text, timestamptz, timestamptz, boolean, text, text, uuid[]) to authenticated;

-- 반복 일정 "이 일정과 이후 모두" 지우기
create or replace function public.cal_series_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.family_events; oid uuid; n int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into e from public.family_events where id = p_id and not deleted;
  if e.id is null then raise exception 'not_found'; end if;
  if not public.cal_is_member(e.group_id) then raise exception 'not_member'; end if;
  if e.series_id is null then raise exception 'not_series'; end if;
  for oid in select id from public.family_events
             where series_id = e.series_id and group_id = e.group_id and not deleted and starts_at >= e.starts_at loop
    perform public.cal_delete(oid);
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n);
end;
$$;
revoke execute on function public.cal_series_delete(uuid) from public, anon;
grant execute on function public.cal_series_delete(uuid) to authenticated;

-- 가족이 고친 일정이 다른 폰에도 바로 보이게 (실시간 알림). 읽기 권한은 기존 정책(그룹 멤버만)을 따름
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'family_events') then
    alter publication supabase_realtime add table public.family_events;
  end if;
end $$;
