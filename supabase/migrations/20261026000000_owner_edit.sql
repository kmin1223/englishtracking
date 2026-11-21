-- 영어 공부 타이머: 방장이 멤버 기록 보기·추가·수정·삭제
-- schema.sql, groups.sql 다음에 SQL Editor 에 통째로 붙여넣고 Run 하세요. 여러 번 실행해도 안전합니다.

-- 1) 누가 고쳤는지 남기기 (본인이 직접 한 기록은 비어 있음)
alter table public.study_sessions add column if not exists edited_by uuid references auth.users (id) on delete set null;
alter table public.study_sessions add column if not exists edited_at timestamptz;

-- 2) 권한 확인: 요청한 사람이 그 그룹의 방장이고, 대상이 그 그룹 멤버(방장 본인 포함)인지
create or replace function public.assert_group_owner(p_group uuid, p_user uuid)
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.group_members
                 where group_id = p_group and user_id = auth.uid() and role = 'owner') then
    raise exception 'not_owner';
  end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = p_user) then
    raise exception 'not_member';
  end if;
end;
$$;

-- 3) 시간 검사: 종료가 시작보다 늦고, 24시간 이하, 미래 아님, 같은 사람의 다른 기록과 겹치지 않음
create or replace function public.check_session_times(p_user uuid, p_start timestamptz, p_end timestamptz, p_skip uuid)
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'bad_range'; end if;
  if p_end - p_start > interval '24 hours' then raise exception 'too_long'; end if;
  if p_end > now() + interval '1 minute' then raise exception 'future'; end if;
  if exists (select 1 from public.study_sessions s
             where s.user_id = p_user and s.id is distinct from p_skip
               and s.started_at < p_end and s.ended_at > p_start) then
    raise exception 'overlap';
  end if;
end;
$$;

-- 4) 멤버의 기록 목록 (방장만)
drop function if exists public.member_sessions(uuid, uuid, timestamptz, timestamptz);
create or replace function public.member_sessions(p_group uuid, p_user uuid, p_from timestamptz, p_to timestamptz)
returns table (id uuid, started_at timestamptz, ended_at timestamptz, duration_sec int, tag text, source text, edited boolean, bonus_sec int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.assert_group_owner(p_group, p_user);
  return query
  select s.id, s.started_at, s.ended_at, s.duration_sec, s.tag, s.source, s.edited_by is not null, s.bonus_sec
  from public.study_sessions s
  where s.user_id = p_user and s.started_at >= p_from and s.started_at < p_to
  order by s.started_at;
end;
$$;

-- 5) 기록 추가
create or replace function public.owner_add_session(p_group uuid, p_user uuid, p_start timestamptz, p_end timestamptz, p_tag text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid := gen_random_uuid();
begin
  perform public.assert_group_owner(p_group, p_user);
  perform public.check_session_times(p_user, p_start, p_end, null);
  insert into public.study_sessions (id, user_id, started_at, ended_at, duration_sec, tag, source, edited_by, edited_at)
  values (new_id, p_user, p_start, p_end, extract(epoch from (p_end - p_start))::int,
          nullif(btrim(coalesce(p_tag, '')), ''), 'manual', auth.uid(), now());
  return new_id;
end;
$$;

-- 6) 기록 시간 수정
create or replace function public.owner_update_session(p_group uuid, p_session uuid, p_start timestamptz, p_end timestamptz)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  owner_of uuid;
begin
  select user_id into owner_of from public.study_sessions where id = p_session;
  if owner_of is null then raise exception 'no_session'; end if;
  perform public.assert_group_owner(p_group, owner_of);
  perform public.check_session_times(owner_of, p_start, p_end, p_session);
  update public.study_sessions
  set started_at = p_start, ended_at = p_end,
      duration_sec = extract(epoch from (p_end - p_start))::int,
      edited_by = auth.uid(), edited_at = now()
  where id = p_session;
end;
$$;

-- 7) 기록 삭제
create or replace function public.owner_delete_session(p_group uuid, p_session uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  owner_of uuid;
begin
  select user_id into owner_of from public.study_sessions where id = p_session;
  if owner_of is null then return; end if;
  perform public.assert_group_owner(p_group, owner_of);
  delete from public.study_sessions where id = p_session;
end;
$$;

-- 8) 실행 권한: 로그인한 사용자만 (방장 여부는 함수 안에서 확인)
revoke execute on function public.assert_group_owner(uuid, uuid)                              from public, anon, authenticated;
revoke execute on function public.check_session_times(uuid, timestamptz, timestamptz, uuid)   from public, anon, authenticated;
revoke execute on function public.member_sessions(uuid, uuid, timestamptz, timestamptz)       from public, anon;
revoke execute on function public.owner_add_session(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
revoke execute on function public.owner_update_session(uuid, uuid, timestamptz, timestamptz)  from public, anon;
revoke execute on function public.owner_delete_session(uuid, uuid)                            from public, anon;
grant  execute on function public.member_sessions(uuid, uuid, timestamptz, timestamptz)       to authenticated;
grant  execute on function public.owner_add_session(uuid, uuid, timestamptz, timestamptz, text) to authenticated;
grant  execute on function public.owner_update_session(uuid, uuid, timestamptz, timestamptz)  to authenticated;
grant  execute on function public.owner_delete_session(uuid, uuid)                            to authenticated;
