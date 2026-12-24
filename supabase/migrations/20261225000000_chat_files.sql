-- 그룹 채팅 파일(문서·PDF) 공유 (2026-12-25)
--  · 파일은 비공개 저장소(chat-files)에 그룹별 폴더로 저장: {그룹id}/{보낸사람id}/{파일}.{확장자}
--  · 그룹 멤버만 열 수 있음 (주소를 알아도 밖에서는 못 엶)
--  · 한 파일 20MB까지, 한 사람이 하루(한국 시간) 20개까지
--  · 문서 종류만 받아요: PDF, 한글(hwp·hwpx), 워드·엑셀·파워포인트, 페이지스·넘버스·키노트, 텍스트·CSV
--  · 60일 지난 파일은 알림 함수가 매시간 정리 (메시지는 남고 "기간이 지난 파일"로 보임)
-- 여러 번 실행해도 안전합니다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 20971520,
        array['application/pdf', 'text/plain', 'text/csv', 'text/markdown',
              'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
              'application/x-hwp', 'application/vnd.hancom.hwpx',
              'application/vnd.apple.pages', 'application/vnd.apple.numbers', 'application/vnd.apple.keynote',
              'application/rtf'])
on conflict (id) do update
  set public = false, file_size_limit = 20971520, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat files: members read" on storage.objects;
create policy "chat files: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-files'
         and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "chat files: member uploads own" on storage.objects;
create policy "chat files: member uploads own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-files'
              and (storage.foldername(objects.name))[2] = auth.uid()::text
              and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g)
              and exists (select 1 from public.groups gr
                          where gr.id::text = (storage.foldername(objects.name))[1] and gr.chat_enabled));

drop policy if exists "chat files: sender or owner deletes" on storage.objects;
create policy "chat files: sender or owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-files'
         and ((storage.foldername(objects.name))[2] = auth.uid()::text
              or exists (select 1 from public.group_members gm
                         where gm.group_id::text = (storage.foldername(objects.name))[1]
                           and gm.user_id = auth.uid() and gm.role = 'owner')));

alter table public.group_messages add column if not exists file_path text;                        -- 비어 있으면 파일 없음(또는 기간 지나 지움)
alter table public.group_messages add column if not exists has_file boolean not null default false; -- 파일 메시지였는지 (지운 뒤에도 남음)
alter table public.group_messages add column if not exists file_name text;                        -- 보여 줄 파일 이름 (확장자 포함)
alter table public.group_messages add column if not exists file_size bigint;                      -- 바이트

alter table public.group_messages drop constraint if exists group_messages_body_len;
alter table public.group_messages add constraint group_messages_body_len
  check (char_length(body) <= 100 and (char_length(body) >= 1 or has_image or has_audio or has_file));

-- 파일 보내기: 올린 파일 경로를 메시지로 남김
create or replace function public.send_file(p_group uuid, p_path text, p_name text, p_size bigint, p_body text default '')
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
  g public.groups;
  today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  select * into g from public.groups where id = p_group;
  if not g.chat_enabled then raise exception 'chat_off'; end if;
  if p_path is null or p_path not like p_group::text || '/' || auth.uid()::text || '/%' then
    raise exception 'bad_path';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = p_path) then
    raise exception 'bad_path';
  end if;
  p_body := btrim(coalesce(p_body, ''));
  if char_length(p_body) > 100 then raise exception 'too_long'; end if;
  if public.is_bad_message(p_body) then raise exception 'bad_message'; end if;
  p_name := left(btrim(coalesce(p_name, '')), 100);
  if p_name = '' then p_name := '파일'; end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and has_file and created_at >= today_start) >= 20 then
    raise exception 'file_limit';
  end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too_fast';
  end if;
  insert into public.group_messages (group_id, user_id, body, file_path, has_file, file_name, file_size)
  values (p_group, auth.uid(), p_body, p_path, true, p_name,
          case when p_size between 1 and 20971520 then p_size else null end)
  returning id into new_id;
  return new_id;
end;
$$;

-- 메시지 목록에 파일 정보 추가 (반환 모양이 바뀌어 다시 만듦)
drop function if exists public.list_messages(uuid, int);
create or replace function public.list_messages(p_group uuid, p_limit int default 100)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz, mine boolean, can_delete boolean,
               image_path text, has_image boolean, audio_path text, has_audio boolean, audio_name text, audio_sec int,
               file_path text, has_file boolean, file_name text, file_size bigint)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  is_owner boolean;
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  is_owner := exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid() and gm.role = 'owner');
  return query
  select * from (
    select m.id, m.user_id, coalesce(p.display_name, '멤버'), m.body, m.created_at,
           m.user_id = auth.uid(), m.user_id = auth.uid() or is_owner,
           m.image_path, m.has_image, m.audio_path, m.has_audio, m.audio_name, m.audio_sec,
           m.file_path, m.has_file, m.file_name, m.file_size
    from public.group_messages m
    left join public.profiles p on p.id = m.user_id
    where m.group_id = p_group
    order by m.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) recent
  order by recent.created_at;
end;
$$;

revoke execute on function public.send_file(uuid, text, text, bigint, text) from public, anon;
revoke execute on function public.list_messages(uuid, int)                 from public, anon;
grant  execute on function public.send_file(uuid, text, text, bigint, text) to authenticated;
grant  execute on function public.list_messages(uuid, int)                 to authenticated;
