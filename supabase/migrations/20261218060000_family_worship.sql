-- 주 1회 가정 예배: 예배 요일·시간(가족 알림)과 가족 기도 제목
-- 큐티 본문·해설은 여기에 저장하지 않아요. 가족이 직접 적은 것만 저장해요.

-- 1) 예배 요일과 시간 (그룹마다 하나)
create table if not exists public.family_worship (
  group_id    uuid primary key references public.groups (id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),   -- 0 = 일요일
  at_time     time not null,
  alert       boolean not null default true,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
alter table public.family_worship enable row level security;
revoke all on public.family_worship from public, anon, authenticated;

create or replace function public.worship_get(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select jsonb_build_object('weekday', w.weekday, 'time', to_char(w.at_time, 'HH24:MI'), 'alert', w.alert)
    into r from public.family_worship w where w.group_id = p_group;
  return r;   -- 아직 안 정했으면 null
end;
$$;
revoke execute on function public.worship_get(uuid) from public, anon;
grant execute on function public.worship_get(uuid) to authenticated;

create or replace function public.worship_set(p_group uuid, p_weekday int, p_time text, p_alert boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if p_weekday is null then
    delete from public.family_worship where group_id = p_group;
    return null;
  end if;
  if p_weekday < 0 or p_weekday > 6 then raise exception 'bad_weekday'; end if;
  if p_time is null or p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'bad_time'; end if;
  insert into public.family_worship (group_id, weekday, at_time, alert, updated_by, updated_at)
  values (p_group, p_weekday, p_time::time, coalesce(p_alert, true), auth.uid(), now())
  on conflict (group_id) do update set weekday = excluded.weekday, at_time = excluded.at_time,
    alert = excluded.alert, updated_by = excluded.updated_by, updated_at = now();
  return public.worship_get(p_group);
end;
$$;
revoke execute on function public.worship_set(uuid, int, text, boolean) from public, anon;
grant execute on function public.worship_set(uuid, int, text, boolean) to authenticated;

-- 2) 가족 기도 제목 (예배 때 적고, 한 주 동안 보고, 다음 예배 때 응답 표시)
create table if not exists public.family_prayers (
  id           bigint generated always as identity primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  person       uuid references auth.users (id) on delete set null,   -- 누구의 기도 제목 (없으면 가족 모두)
  body         text not null check (char_length(body) between 1 and 200),
  answered_at  timestamptz,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists family_prayers_group_idx on public.family_prayers (group_id, created_at desc);
alter table public.family_prayers enable row level security;
revoke all on public.family_prayers from public, anon, authenticated;

-- 응답 안 된 것(120일 안)과 최근 2주 안에 응답된 것
create or replace function public.prayer_list(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'person', x.person, 'body', x.body,
             'answered_at', x.answered_at, 'created_at', x.created_at) order by x.created_at)
      from (select * from public.family_prayers p
             where p.group_id = p_group and p.created_at > now() - interval '120 days'
               and (p.answered_at is null or p.answered_at > now() - interval '14 days')
             order by p.created_at desc limit 60) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.prayer_list(uuid) from public, anon;
grant execute on function public.prayer_list(uuid) to authenticated;

create or replace function public.prayer_add(p_group uuid, p_person uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if char_length(b) < 1 then raise exception 'empty'; end if;
  if char_length(b) > 200 then raise exception 'too_long'; end if;
  if p_person is not null and not exists (select 1 from public.group_members m where m.group_id = p_group and m.user_id = p_person)
    then raise exception 'bad_person'; end if;
  if (select count(*) from public.family_prayers p where p.group_id = p_group and p.answered_at is null
        and p.created_at > now() - interval '120 days') >= 40 then raise exception 'too_many'; end if;
  insert into public.family_prayers (group_id, person, body, created_by) values (p_group, p_person, b, auth.uid());
  return public.prayer_list(p_group);
end;
$$;
revoke execute on function public.prayer_add(uuid, uuid, text) from public, anon;
grant execute on function public.prayer_add(uuid, uuid, text) to authenticated;

create or replace function public.prayer_answer(p_id bigint, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select group_id into g from public.family_prayers where id = p_id;
  if g is null or not public.cal_is_member(g) then raise exception 'not_member'; end if;
  update public.family_prayers set answered_at = case when p_on then now() else null end where id = p_id;
  return public.prayer_list(g);
end;
$$;
revoke execute on function public.prayer_answer(bigint, boolean) from public, anon;
grant execute on function public.prayer_answer(bigint, boolean) to authenticated;

create or replace function public.prayer_delete(p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select group_id into g from public.family_prayers where id = p_id;
  if g is null or not public.cal_is_member(g) then raise exception 'not_member'; end if;
  delete from public.family_prayers where id = p_id;
  return public.prayer_list(g);
end;
$$;
revoke execute on function public.prayer_delete(bigint) from public, anon;
grant execute on function public.prayer_delete(bigint) to authenticated;
