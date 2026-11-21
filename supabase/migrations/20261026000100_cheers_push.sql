-- 영어 공부 타이머: 응원 스티커와 알림
-- schema.sql, groups.sql 다음에 SQL Editor 에 통째로 붙여넣고 Run 하세요. 여러 번 실행해도 안전합니다.

-- 1) 알림 설정: '누가 공부를 시작했어요' 알림 받기, 마지막으로 시작 알림을 보낸 시각(너무 자주 보내지 않게)
alter table public.profiles add column if not exists notify_study boolean not null default true;
alter table public.profiles add column if not exists last_study_notify timestamptz;

-- 2) 응원: 정해진 스티커만 보낼 수 있음
create table if not exists public.cheers (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  from_user   uuid not null references auth.users (id) on delete cascade,
  to_user     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('clap', 'fire', 'muscle', 'star', 'heart', 'together')),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz
);
create index if not exists cheers_to_user on public.cheers (to_user, seen_at, created_at);
create index if not exists cheers_from_user on public.cheers (from_user, created_at);
alter table public.cheers add column if not exists message text check (message is null or char_length(message) between 1 and 20);
alter table public.cheers enable row level security;
-- 보내기·읽기는 아래 함수로만 (직접 쓰기 정책 없음)

-- 3) 폰 알림 구독 정보: 각자 자기 것만
create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own push subscriptions" on public.push_subscriptions;
create policy "own push subscriptions" on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 4) 한마디 거르기: 흔한 욕설 (띄어쓰기·숫자·기호를 끼워 넣어도 잡도록 글자만 남겨서 검사)
create or replace function public.is_bad_message(p_text text)
returns boolean
language sql immutable
as $$
  select regexp_replace(lower(coalesce(p_text, '')), '[^가-힣ㄱ-ㅎㅏ-ㅣa-z]', '', 'g')
         ~ '(시발|씨발|씨빨|시빨|씨바|시바|ㅅㅂ|ㅆㅂ|ㅅㅃ|병신|븅신|ㅂㅅ|개새|새끼|ㅅㄲ|지랄|ㅈㄹ|존나|졸라|ㅈㄴ|좆|썅|꺼져|닥쳐|엿먹|등신|애미|애비|느금|fuck|shit|bitch|asshole)';
$$;

-- 5) 응원 보내기: 같은 그룹 멤버에게만, 한 시간에 30개까지, 한마디는 20자 이내(선택)
drop function if exists public.send_cheer(uuid, uuid, text);
create or replace function public.send_cheer(p_group uuid, p_to uuid, p_kind text, p_message text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_to = auth.uid() then raise exception 'self_cheer'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid())
     or not exists (select 1 from public.group_members where group_id = p_group and user_id = p_to) then
    raise exception 'not_member';
  end if;
  if (select count(*) from public.cheers where from_user = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_cheers';
  end if;
  p_message := nullif(btrim(coalesce(p_message, '')), '');
  if p_message is not null and char_length(p_message) > 20 then raise exception 'message_too_long'; end if;
  if public.is_bad_message(p_message) then raise exception 'bad_message'; end if;
  insert into public.cheers (group_id, from_user, to_user, kind, message) values (p_group, auth.uid(), p_to, p_kind, p_message)
  returning id into new_id;
  return new_id;
end;
$$;

-- 6) 아직 안 본 응원 (최근 7일): 홈 카드에 읽을 때까지 남음
drop function if exists public.my_new_cheers();
create or replace function public.my_new_cheers()
returns table (id uuid, kind text, created_at timestamptz, from_name text, group_name text, message text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.kind, c.created_at, coalesce(p.display_name, '멤버'), g.name, c.message
  from public.cheers c
  join public.groups g on g.id = c.group_id
  left join public.profiles p on p.id = c.from_user
  where c.to_user = auth.uid() and c.seen_at is null and c.created_at > now() - interval '7 days'
  order by c.created_at desc
  limit 50;
$$;

-- 7) 다 봤어요
create or replace function public.mark_cheers_seen()
returns void
language sql security definer set search_path = public
as $$
  update public.cheers set seen_at = now() where to_user = auth.uid() and seen_at is null;
$$;

-- 8) 그룹 현황에 '오늘 받은 응원 수' 보여주기용 (예전 앱 호환)
create or replace function public.group_cheer_counts(p_group uuid, p_since timestamptz)
returns table (user_id uuid, received int, sent_by_me int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
  select gm.user_id,
         (select count(*)::int from public.cheers c where c.group_id = p_group and c.to_user = gm.user_id and c.created_at >= p_since),
         (select count(*)::int from public.cheers c where c.group_id = p_group and c.to_user = gm.user_id and c.from_user = auth.uid() and c.created_at >= p_since)
  from public.group_members gm where gm.group_id = p_group;
end;
$$;

revoke execute on function public.send_cheer(uuid, uuid, text, text)         from public, anon;
revoke execute on function public.my_new_cheers()                            from public, anon;
revoke execute on function public.mark_cheers_seen()                         from public, anon;
revoke execute on function public.group_cheer_counts(uuid, timestamptz)      from public, anon;
grant  execute on function public.send_cheer(uuid, uuid, text, text)         to authenticated;
grant  execute on function public.my_new_cheers()                            to authenticated;
grant  execute on function public.mark_cheers_seen()                         to authenticated;
grant  execute on function public.group_cheer_counts(uuid, timestamptz)      to authenticated;

-- 9) 그룹 현황에 '오늘 받은 응원' 보여주기: 누가 누구에게 어떤 스티커·한마디를 보냈는지 (그룹 멤버끼리만, 오늘 것만)
drop function if exists public.group_cheers_today(uuid, timestamptz);
create or replace function public.group_cheers_today(p_group uuid, p_since timestamptz)
returns table (id uuid, to_user uuid, kind text, from_name text, from_me boolean, created_at timestamptz, message text, can_delete boolean)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
  select c.id, c.to_user, c.kind, coalesce(p.display_name, '멤버'), c.from_user = auth.uid(), c.created_at, c.message,
         c.from_user = auth.uid() or exists (select 1 from public.group_members o where o.group_id = p_group and o.user_id = auth.uid() and o.role = 'owner')
  from public.cheers c
  left join public.profiles p on p.id = c.from_user
  where c.group_id = p_group and c.created_at >= p_since
  order by c.created_at desc
  limit 300;
end;
$$;
revoke execute on function public.group_cheers_today(uuid, timestamptz) from public, anon;
grant  execute on function public.group_cheers_today(uuid, timestamptz) to authenticated;

-- 10) 응원 지우기: 보낸 사람 본인 또는 그 그룹 방장만
create or replace function public.delete_cheer(p_cheer uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  c public.cheers;
begin
  select * into c from public.cheers where id = p_cheer;
  if c.id is null then return; end if;
  if c.from_user <> auth.uid() and not exists (
       select 1 from public.group_members where group_id = c.group_id and user_id = auth.uid() and role = 'owner') then
    raise exception 'not_allowed';
  end if;
  delete from public.cheers where id = p_cheer;
end;
$$;
revoke execute on function public.delete_cheer(uuid) from public, anon;
grant  execute on function public.delete_cheer(uuid) to authenticated;
