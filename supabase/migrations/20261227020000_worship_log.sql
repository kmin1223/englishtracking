-- 가정 예배 기록 (2026-12-27): 부른 찬양 적기, 지난 예배 보기
--   가족 나눔 메모(family_qt_notes)의 날짜별 줄에 찬양과 본문 위치(예: 이사야 63:1-14)를 함께 둠
--   말씀 본문·해설은 여전히 저장하지 않음 (위치만)
alter table public.family_qt_notes add column if not exists song text not null default '' check (char_length(song) <= 200);
alter table public.family_qt_notes add column if not exists ref  text not null default '' check (char_length(ref) <= 80);

create or replace function public.qt_note_get(p_group uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select jsonb_build_object('day', n.day, 'body', n.body, 'at', n.updated_at,
           'by', coalesce(nullif(btrim(p.display_name), ''), '가족'), 'song', n.song, 'ref', n.ref)
    into r
    from public.family_qt_notes n left join public.profiles p on p.id = n.updated_by
   where n.group_id = p_group and n.day = p_day;
  return coalesce(r, jsonb_build_object('day', p_day, 'body', '', 'song', '', 'ref', ''));
end;
$$;

-- 찬양·본문 위치 저장. null인 값은 그대로 둠. 메모와 '누가 남겼는지'는 건드리지 않음
create or replace function public.worship_log_set(p_group uuid, p_day date, p_song text, p_ref text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  sg text := btrim(regexp_replace(p_song, '\s+', ' ', 'g'));
  rf text := left(btrim(p_ref), 80);
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if char_length(sg) > 200 then raise exception 'too_long'; end if;
  if p_day is null or p_day < current_date - 400 or p_day > current_date + 7 then raise exception 'bad_day'; end if;
  insert into public.family_qt_notes as n (group_id, day, song, ref, updated_by)
  values (p_group, p_day, coalesce(sg, ''), coalesce(rf, ''), auth.uid())
  on conflict (group_id, day) do update set song = coalesce(sg, n.song), ref = coalesce(nullif(rf, ''), n.ref);
  return public.qt_note_get(p_group, p_day);
end;
$$;
revoke execute on function public.worship_log_set(uuid, date, text, text) from public, anon;
grant execute on function public.worship_log_set(uuid, date, text, text) to authenticated;

-- 지난 예배: 찬양·메모·기도 제목 중 하나라도 적은 날을 최근 것부터. p_before 보다 앞선 날만 (더 보기)
create or replace function public.worship_history(p_group uuid, p_before date default null, p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', d.day, 'song', coalesce(n.song, ''), 'ref', coalesce(n.ref, ''), 'body', coalesce(n.body, ''),
             'prayers', coalesce((select jsonb_agg(jsonb_build_object('person', p.person, 'body', p.body) order by p.created_at)
                from public.family_prayers p
               where p.group_id = p_group and (p.created_at at time zone 'Asia/Seoul')::date = d.day), '[]'::jsonb)) order by d.day desc)
      from (select x.day from (
              select q.day from public.family_qt_notes q where q.group_id = p_group and (q.song <> '' or q.body <> '')
              union
              select (p.created_at at time zone 'Asia/Seoul')::date from public.family_prayers p where p.group_id = p_group) x
             where p_before is null or x.day < p_before
             order by x.day desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) d
      left join public.family_qt_notes n on n.group_id = p_group and n.day = d.day), '[]'::jsonb);
end;
$$;
revoke execute on function public.worship_history(uuid, date, int) from public, anon;
grant execute on function public.worship_history(uuid, date, int) to authenticated;
