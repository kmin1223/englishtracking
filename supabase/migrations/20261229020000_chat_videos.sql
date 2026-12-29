-- 그룹 채팅 영상 (2026-12-29)
--  · 앱이 폰에서 줄인 MP4를 chat-files 저장소에 올리고 send_video로 메시지를 남겨요 (60일 뒤 정리는 파일과 같음)
--  · 미리보기 사진은 chat-photos에 올려 image_path에 둠 (has_image는 false, 30일 뒤 정리)
--  · 한 영상 50MB까지(무료 요금제의 한도), 한 사람이 하루 10개까지, 채팅 파일을 모두 더해 700MB까지 (전체 1GB를 넘지 않게)
--  · 방장이 사진 보내기를 끄면 영상도 못 보내요
-- 여러 번 실행해도 안전합니다.
update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = (select array_agg(distinct t) from unnest(allowed_mime_types || array['video/mp4', 'video/quicktime', 'video/webm']) t)
 where id = 'chat-files';

alter table public.group_messages add column if not exists video_sec int; -- 영상이면 길이(초), 아니면 비어 있음

create or replace function public.send_video(p_group uuid, p_path text, p_sec int, p_poster text default null, p_body text default '')
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
  g public.groups;
  me text := auth.uid()::text;
  sz bigint;
  today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  select * into g from public.groups where id = p_group;
  if not g.chat_enabled then raise exception 'chat_off'; end if;
  if not g.photos_enabled then raise exception 'photos_off'; end if;
  if p_path is null or p_path not like p_group::text || '/' || me || '/%' or p_path !~ '\.(mp4|mov|webm)$' then
    raise exception 'bad_path';
  end if;
  select coalesce((o.metadata->>'size')::bigint, 0) into sz from storage.objects o where o.bucket_id = 'chat-files' and o.name = p_path;
  if not found then raise exception 'bad_path'; end if;
  if p_poster is not null and (p_poster not like p_group::text || '/' || me || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-photos' and o.name = p_poster)) then
    p_poster := null;
  end if;
  p_body := btrim(coalesce(p_body, ''));
  if char_length(p_body) > 100 then raise exception 'too_long'; end if;
  if public.is_bad_message(p_body) then raise exception 'bad_message'; end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and video_sec is not null and created_at >= today_start) >= 10 then
    raise exception 'video_limit';
  end if;
  if (select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o where o.bucket_id = 'chat-files') > 734003200 then
    raise exception 'video_full';
  end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too_fast';
  end if;
  insert into public.group_messages (group_id, user_id, body, file_path, has_file, file_name, file_size, image_path, video_sec)
  values (p_group, auth.uid(), p_body, p_path, true, '영상.' || substring(p_path from '[a-z0-9]+$'), nullif(sz, 0), p_poster,
          greatest(0, least(coalesce(p_sec, 0), 36000)))
  returning id into new_id;
  return new_id;
end;
$$;

-- 메시지 목록에 영상 길이 추가 (반환 모양이 바뀌어 다시 만듦)
drop function if exists public.list_messages(uuid, int);
create or replace function public.list_messages(p_group uuid, p_limit int default 100)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz, mine boolean, can_delete boolean,
               image_path text, has_image boolean, audio_path text, has_audio boolean, audio_name text, audio_sec int,
               file_path text, has_file boolean, file_name text, file_size bigint, video_sec int)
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
           m.file_path, m.has_file, m.file_name, m.file_size, m.video_sec
    from public.group_messages m
    left join public.profiles p on p.id = m.user_id
    where m.group_id = p_group
    order by m.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) recent
  order by recent.created_at;
end;
$$;

revoke execute on function public.send_video(uuid, text, int, text, text) from public, anon;
revoke execute on function public.list_messages(uuid, int)                 from public, anon;
grant  execute on function public.send_video(uuid, text, int, text, text) to authenticated;
grant  execute on function public.list_messages(uuid, int)                 to authenticated;
