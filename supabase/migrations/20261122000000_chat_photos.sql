-- 그룹 채팅 사진 공유
--  · 사진은 비공개 저장소(chat-photos)에 그룹별 폴더로 저장: {그룹id}/{보낸사람id}/{파일}.jpg
--  · 그룹 멤버만 볼 수 있음 (주소를 알아도 밖에서는 못 엶)
--  · 앱이 올리기 전에 가로 1280px로 줄임 (한 장에 약 200KB), 저장소도 2MB 넘는 파일은 거절
--  · 한 사람이 하루(한국 시간) 20장까지
--  · 30일 지난 사진은 알림 함수가 매시간 정리 (메시지는 남고 "기간이 지난 사진"으로 보임)
--  · 방장이 사진 보내기만 따로 끌 수 있음
-- 여러 번 실행해도 안전합니다.

alter table public.groups add column if not exists photos_enabled boolean not null default true;

alter table public.group_messages add column if not exists image_path text;                       -- 비어 있으면 사진 없음(또는 기간 지나 지움)
alter table public.group_messages add column if not exists has_image boolean not null default false; -- 사진 메시지였는지 (지운 뒤에도 남음)

-- 사진만 보낼 때는 글이 없어도 됨
alter table public.group_messages drop constraint if exists group_messages_body_check;
alter table public.group_messages drop constraint if exists group_messages_body_len;
alter table public.group_messages add constraint group_messages_body_len
  check (char_length(body) <= 100 and (char_length(body) >= 1 or has_image));

-- 1) 저장소 (비공개)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/webp', 'image/png'];

-- 2) 저장소 권한: 폴더 첫 칸이 그룹 id, 둘째 칸이 보낸 사람 id
drop policy if exists "chat photos: members read" on storage.objects;
create policy "chat photos: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'chat-photos'
         and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "chat photos: member uploads own" on storage.objects;
create policy "chat photos: member uploads own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-photos'
              and (storage.foldername(objects.name))[2] = auth.uid()::text
              and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g)
              and exists (select 1 from public.groups gr
                          where gr.id::text = (storage.foldername(objects.name))[1] and gr.chat_enabled and gr.photos_enabled));

drop policy if exists "chat photos: sender or owner deletes" on storage.objects;
create policy "chat photos: sender or owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'chat-photos'
         and ((storage.foldername(objects.name))[2] = auth.uid()::text
              or exists (select 1 from public.group_members gm
                         where gm.group_id::text = (storage.foldername(objects.name))[1]
                           and gm.user_id = auth.uid() and gm.role = 'owner')));

-- 3) 사진 보내기: 올린 파일 경로를 메시지로 남김
create or replace function public.send_photo(p_group uuid, p_path text, p_body text default '')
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
  if not g.photos_enabled then raise exception 'photos_off'; end if;
  if p_path is null or p_path not like p_group::text || '/' || auth.uid()::text || '/%' then
    raise exception 'bad_path';
  end if;
  p_body := btrim(coalesce(p_body, ''));
  if char_length(p_body) > 100 then raise exception 'too_long'; end if;
  if public.is_bad_message(p_body) then raise exception 'bad_message'; end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and has_image and created_at >= today_start) >= 20 then
    raise exception 'photo_limit';
  end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too_fast';
  end if;
  insert into public.group_messages (group_id, user_id, body, image_path, has_image)
  values (p_group, auth.uid(), p_body, p_path, true)
  returning id into new_id;
  return new_id;
end;
$$;

-- 4) 메시지 목록에 사진 정보 추가 (반환 모양이 바뀌어 다시 만듦)
drop function if exists public.list_messages(uuid, int);
create or replace function public.list_messages(p_group uuid, p_limit int default 100)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz, mine boolean, can_delete boolean,
               image_path text, has_image boolean)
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
           m.image_path, m.has_image
    from public.group_messages m
    left join public.profiles p on p.id = m.user_id
    where m.group_id = p_group
    order by m.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) recent
  order by recent.created_at;
end;
$$;

-- 5) 사진 보내기 켜기·끄기: 방장만
create or replace function public.set_photos_enabled(p_group uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid() and role = 'owner') then
    raise exception 'not_owner';
  end if;
  update public.groups set photos_enabled = p_on where id = p_group;
end;
$$;

revoke execute on function public.send_photo(uuid, text, text)          from public, anon;
revoke execute on function public.list_messages(uuid, int)              from public, anon;
revoke execute on function public.set_photos_enabled(uuid, boolean)     from public, anon;
grant  execute on function public.send_photo(uuid, text, text)          to authenticated;
grant  execute on function public.list_messages(uuid, int)              to authenticated;
grant  execute on function public.set_photos_enabled(uuid, boolean)     to authenticated;
