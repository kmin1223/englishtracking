-- 구구단 가족 목소리: 가족이 단마다 한 줄씩 녹음해 두면 그 목소리로 읽어 줘요.
-- 파일은 비공개 저장소 gugu-voice/{그룹}/{녹음한 사람}/{단}-{곱}.{확장자}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gugu-voice', 'gugu-voice', false, 524288,
        array['audio/mp4', 'audio/aac', 'audio/x-m4a', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav'])
on conflict (id) do update
  set public = false, file_size_limit = 524288,
      allowed_mime_types = array['audio/mp4', 'audio/aac', 'audio/x-m4a', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav'];

drop policy if exists "gugu voice: members read" on storage.objects;
create policy "gugu voice: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'gugu-voice'
         and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "gugu voice: member uploads own" on storage.objects;
create policy "gugu voice: member uploads own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'gugu-voice'
              and (storage.foldername(objects.name))[2] = auth.uid()::text
              and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "gugu voice: member replaces own" on storage.objects;
create policy "gugu voice: member replaces own" on storage.objects
  for update to authenticated
  using (bucket_id = 'gugu-voice' and (storage.foldername(objects.name))[2] = auth.uid()::text)
  with check (bucket_id = 'gugu-voice'
              and (storage.foldername(objects.name))[2] = auth.uid()::text
              and (storage.foldername(objects.name))[1] in (select g::text from public.my_group_ids() g));

drop policy if exists "gugu voice: member deletes own" on storage.objects;
create policy "gugu voice: member deletes own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'gugu-voice' and (storage.foldername(objects.name))[2] = auth.uid()::text);

create table if not exists public.gugu_voices (
  group_id uuid not null,
  user_id uuid not null,
  a smallint not null check (a between 2 and 9),
  b smallint not null check (b between 1 and 9),
  path text not null,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id, a, b)
);
alter table public.gugu_voices enable row level security;
revoke all on public.gugu_voices from public, anon, authenticated;

-- 그룹의 녹음 목록 (누가, 몇 단 몇 줄)
create or replace function public.gugu_voice_list(p_group uuid)
returns table (user_id uuid, name text, a smallint, b smallint, path text, updated_at timestamptz, mine boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
    select v.user_id, coalesce(p.display_name, '가족'), v.a, v.b, v.path, v.updated_at, v.user_id = auth.uid()
    from public.gugu_voices v left join public.profiles p on p.id = v.user_id
    where v.group_id = p_group
      and exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = v.user_id)
    order by v.user_id, v.a, v.b;
end $$;

-- 한 줄 녹음을 남기거나 바꾸기 (파일은 먼저 저장소에 올려요)
create or replace function public.gugu_voice_save(p_group uuid, p_a int, p_b int, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  if p_a not between 2 and 9 or p_b not between 1 and 9 then raise exception 'bad_line'; end if;
  if p_path is null or p_path not like p_group::text || '/' || auth.uid()::text || '/' || p_a || '-' || p_b || '.%' then
    raise exception 'bad_path';
  end if;
  insert into public.gugu_voices (group_id, user_id, a, b, path, updated_at)
  values (p_group, auth.uid(), p_a, p_b, p_path, now())
  on conflict (group_id, user_id, a, b) do update set path = excluded.path, updated_at = now();
end $$;

-- 내 녹음 지우기 (한 줄, 또는 p_b가 없으면 그 단 전체)
create or replace function public.gugu_voice_delete(p_group uuid, p_a int, p_b int default null)
returns setof text language plpgsql security definer set search_path = public as $$
begin
  return query
    delete from public.gugu_voices
    where group_id = p_group and user_id = auth.uid() and a = p_a and (p_b is null or b = p_b)
    returning path;
end $$;

revoke execute on function public.gugu_voice_list(uuid) from public, anon;
revoke execute on function public.gugu_voice_save(uuid, int, int, text) from public, anon;
revoke execute on function public.gugu_voice_delete(uuid, int, int) from public, anon;
grant execute on function public.gugu_voice_list(uuid) to authenticated;
grant execute on function public.gugu_voice_save(uuid, int, int, text) to authenticated;
grant execute on function public.gugu_voice_delete(uuid, int, int) to authenticated;
