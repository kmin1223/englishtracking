-- 하이클래스 글 종류(postType)를 남겨서, 휴대폰에서 하이클래스 앱으로 그 글을 바로 열 때 써요
alter table public.school_notices add column if not exists post_type text;

create or replace function public.school_notices_list(p_group uuid, p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; st jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'type', n.post_type, 'title', n.title, 'source', n.source,
           'students', n.students, 'posted', n.posted, 'body', n.body, 'files', coalesce(n.files, '[]'::jsonb)) order by n.posted desc), '[]'::jsonb)
    into r
    from (select * from public.school_notices where group_id = p_group order by posted desc limit least(greatest(coalesce(p_limit, 30), 1), 60)) n;
  select jsonb_build_object('last_ok', a.last_ok, 'broken', a.last_error is not null and a.last_error like 'expired%')
    into st from public.hiclass_auth a where a.id = 1 and a.group_id = p_group;
  return jsonb_build_object('list', r, 'status', coalesce(st, jsonb_build_object('off', true)));
end;
$$;
revoke execute on function public.school_notices_list(uuid, int) from public, anon;
grant execute on function public.school_notices_list(uuid, int) to authenticated;
