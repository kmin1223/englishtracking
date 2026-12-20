-- 그룹 채팅 음원 공유
--  · 음원은 비공개 저장소(chat-audio)에 그룹별 폴더로 저장: {그룹id}/{보낸사람id}/{파일}.{확장자}
--  · 그룹 멤버만 들을 수 있음 (주소를 알아도 밖에서는 못 엶)
--  · 한 파일 20MB까지, 한 사람이 하루(한국 시간) 10개까지
--  · 60일 지난 음원은 알림 함수가 매시간 정리 (메시지는 남고 "기간이 지난 음원"으로 보임)
-- 여러 번 실행해도 안전합니다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-audio', 'chat-audio', false, 20971520,
        array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/flac'])
on conflict (id) do update
  set public = false, file_size_limit = 20971520,
      allowed_mime_types = array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/flac'];

drop policy if exists "chat audio: members read" on storage.objects;
create policy "chat audio: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-audio'
         and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "chat audio: member uploads own" on storage.objects;
create policy "chat audio: member uploads own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-audio'
              and (storage.foldername(objects.name))[2] = auth.uid()::text
              and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g)
              and exists (select 1 from public.groups gr
                          where gr.id::text = (storage.foldername(objects.name))[1] and gr.chat_enabled));

drop policy if exists "chat audio: sender or owner deletes" on storage.objects;
create policy "chat audio: sender or owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-audio'
         and ((storage.foldername(objects.name))[2] = auth.uid()::text
              or exists (select 1 from public.group_members gm
                         where gm.group_id::text = (storage.foldername(objects.name))[1]
                           and gm.user_id = auth.uid() and gm.role = 'owner')));

alter table public.group_messages add column if not exists audio_path text;                        -- 비어 있으면 음원 없음(또는 기간 지나 지움)
alter table public.group_messages add column if not exists has_audio boolean not null default false; -- 음원 메시지였는지 (지운 뒤에도 남음)
alter table public.group_messages add column if not exists audio_name text;                        -- 보여 줄 파일 이름
alter table public.group_messages add column if not exists audio_sec int;                          -- 길이(초)

alter table public.group_messages drop constraint if exists group_messages_body_len;
alter table public.group_messages add constraint group_messages_body_len
  check (char_length(body) <= 100 and (char_length(body) >= 1 or has_image or has_audio));

-- 음원 보내기: 올린 파일 경로를 메시지로 남김
create or replace function public.send_audio(p_group uuid, p_path text, p_name text, p_sec int, p_body text default '')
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
  p_body := btrim(coalesce(p_body, ''));
  if char_length(p_body) > 100 then raise exception 'too_long'; end if;
  if public.is_bad_message(p_body) then raise exception 'bad_message'; end if;
  p_name := left(btrim(coalesce(p_name, '')), 80);
  if p_name = '' then p_name := '음원'; end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and has_audio and created_at >= today_start) >= 10 then
    raise exception 'audio_limit';
  end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too_fast';
  end if;
  insert into public.group_messages (group_id, user_id, body, audio_path, has_audio, audio_name, audio_sec)
  values (p_group, auth.uid(), p_body, p_path, true, p_name,
          case when p_sec between 1 and 86400 then p_sec else null end)
  returning id into new_id;
  return new_id;
end;
$$;

-- 메시지 목록에 음원 정보 추가 (반환 모양이 바뀌어 다시 만듦)
drop function if exists public.list_messages(uuid, int);
create or replace function public.list_messages(p_group uuid, p_limit int default 100)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz, mine boolean, can_delete boolean,
               image_path text, has_image boolean, audio_path text, has_audio boolean, audio_name text, audio_sec int)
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
           m.image_path, m.has_image, m.audio_path, m.has_audio, m.audio_name, m.audio_sec
    from public.group_messages m
    left join public.profiles p on p.id = m.user_id
    where m.group_id = p_group
    order by m.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) recent
  order by recent.created_at;
end;
$$;

revoke execute on function public.send_audio(uuid, text, text, int, text) from public, anon;
revoke execute on function public.list_messages(uuid, int)               from public, anon;
grant  execute on function public.send_audio(uuid, text, text, int, text) to authenticated;
grant  execute on function public.list_messages(uuid, int)               to authenticated;
