-- 영어 공부 타이머: 그룹 채팅
-- schema.sql, groups.sql 다음에 SQL Editor 에 붙여넣고 Run 하세요. 여러 번 실행해도 안전합니다.

-- 1) 방장이 채팅을 켜고 끌 수 있음 (기본: 켜짐)
alter table public.groups add column if not exists chat_enabled boolean not null default true;

-- 2) 메시지: 100자까지
create table if not exists public.group_messages (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 100),
  created_at  timestamptz not null default now()
);
create index if not exists group_messages_group_time on public.group_messages (group_id, created_at desc);
create index if not exists group_messages_user_time on public.group_messages (user_id, created_at desc);

-- 그룹 멤버만 읽기 (실시간 새 메시지 알림도 이 규칙을 따름). 쓰기·지우기는 아래 함수로만
alter table public.group_messages enable row level security;
drop policy if exists "member reads messages" on public.group_messages;
create policy "member reads messages" on public.group_messages
  for select using (group_id in (select public.my_group_ids()));

-- 실시간 전송 켜기 (Supabase Realtime)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'group_messages') then
    alter publication supabase_realtime add table public.group_messages;
  end if;
end $$;

-- 3) 보내기: 멤버만, 채팅이 켜져 있을 때, 100자 이내, 욕설 금지, 1분에 10개까지
create or replace function public.send_message(p_group uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  if not (select chat_enabled from public.groups where id = p_group) then raise exception 'chat_off'; end if;
  p_body := btrim(coalesce(p_body, ''));
  if p_body = '' then raise exception 'empty'; end if;
  if char_length(p_body) > 100 then raise exception 'too_long'; end if;
  if public.is_bad_message(p_body) then raise exception 'bad_message'; end if;
  if (select count(*) from public.group_messages
      where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'too_fast';
  end if;
  insert into public.group_messages (group_id, user_id, body) values (p_group, auth.uid(), p_body)
  returning id into new_id;
  return new_id;
end;
$$;

-- 4) 최근 메시지 (보낸 사람 이름 포함, 오래된 것부터)
drop function if exists public.list_messages(uuid, int);  -- 사진 기능에서 모양이 바뀌므로 다시 실행해도 되게
create or replace function public.list_messages(p_group uuid, p_limit int default 100)
returns table (id uuid, user_id uuid, name text, body text, created_at timestamptz, mine boolean, can_delete boolean)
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
           m.user_id = auth.uid(), m.user_id = auth.uid() or is_owner
    from public.group_messages m
    left join public.profiles p on p.id = m.user_id
    where m.group_id = p_group
    order by m.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) recent
  order by recent.created_at;
end;
$$;

-- 5) 지우기: 보낸 사람 본인 또는 방장
create or replace function public.delete_message(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.group_messages;
begin
  select * into m from public.group_messages where id = p_id;
  if m.id is null then return; end if;
  if m.user_id <> auth.uid() and not exists (
       select 1 from public.group_members where group_id = m.group_id and user_id = auth.uid() and role = 'owner') then
    raise exception 'not_allowed';
  end if;
  delete from public.group_messages where id = p_id;
end;
$$;

-- 6) 채팅 켜기·끄기: 방장만
create or replace function public.set_chat_enabled(p_group uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid() and role = 'owner') then
    raise exception 'not_owner';
  end if;
  update public.groups set chat_enabled = p_on where id = p_group;
end;
$$;

revoke execute on function public.send_message(uuid, text)         from public, anon;
revoke execute on function public.list_messages(uuid, int)         from public, anon;
revoke execute on function public.delete_message(uuid)             from public, anon;
revoke execute on function public.set_chat_enabled(uuid, boolean)  from public, anon;
grant  execute on function public.send_message(uuid, text)         to authenticated;
grant  execute on function public.list_messages(uuid, int)         to authenticated;
grant  execute on function public.delete_message(uuid)             to authenticated;
grant  execute on function public.set_chat_enabled(uuid, boolean)  to authenticated;

-- 7) 채팅 알림: 메시지마다 보내지 않고 묶어서
--    · 한 사람에게 그룹별로 30분에 한 번만
--    · 밤 10시~아침 8시(한국 시간)에는 보내지 않음
--    · 지금 그 채팅방을 보고 있는 사람에게는 보내지 않음
--    · 각자 설정에서 끌 수 있음 (chat_notify)
alter table public.profiles add column if not exists chat_notify boolean not null default true;
alter table public.profiles add column if not exists chat_open_group uuid;      -- 지금 보고 있는 채팅방
alter table public.profiles add column if not exists chat_open_at timestamptz;  -- 채팅방을 보고 있다고 마지막으로 알린 시각

create table if not exists public.chat_notify_log (
  user_id   uuid not null references auth.users (id) on delete cascade,
  group_id  uuid not null references public.groups (id) on delete cascade,
  last_at   timestamptz not null,
  primary key (user_id, group_id)
);
alter table public.chat_notify_log enable row level security;   -- 알림 함수(서버)만 씀

-- 알림 보낼 사람을 고르고, 고른 사람은 '방금 보냄'으로 기록 (알림 함수만 부를 수 있음)
create or replace function public.chat_notify_targets(p_group uuid, p_sender uuid)
returns table (user_id uuid)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare
  h int := extract(hour from now() at time zone 'Asia/Seoul');
begin
  if h >= 22 or h < 8 then return; end if;
  return query
  with picked as (
    select gm.user_id
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
    where gm.group_id = p_group
      and gm.user_id <> p_sender
      and p.chat_notify
      and not coalesce(p.chat_open_group = p_group and p.chat_open_at > now() - interval '40 seconds', false)
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = gm.user_id)
      and not exists (select 1 from public.chat_notify_log l
                      where l.user_id = gm.user_id and l.group_id = p_group and l.last_at > now() - interval '30 minutes')
  ), logged as (
    insert into public.chat_notify_log (user_id, group_id, last_at)
    select picked.user_id, p_group, now() from picked
    on conflict (user_id, group_id) do update set last_at = excluded.last_at
    returning chat_notify_log.user_id
  )
  select logged.user_id from logged;
end;
$$;
revoke execute on function public.chat_notify_targets(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.chat_notify_targets(uuid, uuid) to service_role;
