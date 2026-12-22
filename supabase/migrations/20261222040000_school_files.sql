-- 학교 알림 첨부 파일 (2026-12-22)
--  * 서버 함수(hiclass)가 하이클래스 글의 첨부 파일(주간학습 PDF 등)을 받아 비공개 저장소(school-files)에 둬요.
--  * 경로: {그룹id}/{글번호}/{순번}.{확장자}. 가족(그룹 멤버)만 열 수 있어요. 올리기·지우기는 서버만 해요.
--  * 글이 90일 지나 지워질 때 파일도 함께 지워요.
insert into storage.buckets (id, name, public, file_size_limit)
values ('school-files', 'school-files', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

drop policy if exists "school files: members read" on storage.objects;
create policy "school files: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'school-files'
         and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

alter table public.school_notices add column if not exists files jsonb;   -- 비어 있으면(null) 아직 확인 전, []면 첨부 없음

create or replace function public.school_notices_list(p_group uuid, p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; st jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'source', n.source,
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
