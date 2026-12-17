-- 가족 일정 (2026-12-18)
--  * 그룹 = 가족. 같은 그룹 멤버는 모두 일정을 보고, 만들고, 고치고, 지울 수 있음
--  * 밴드(온새미로) 일정은 Google Apps Script 가 연결 키로 cal_import 를 불러 넣음
--    - 같은 밴드 일정(ext_id)은 다시 보내면 고쳐지고, 보낸 기간 안에서 빠진 밴드 일정은 지워짐
--    - 앱에서 정한 '누구'는 다시 보내도 그대로 둠
--  * 가족 공유 Google 캘린더와 주고받기 (같은 Apps Script 가 5분마다)
--    - cal_sync_in : 캘린더 일정을 앱으로 (source 'gcal')
--    - cal_sync_out: 앱에서 새로 만들거나 고치거나 지운 일정을 캘린더로 보낼 목록
--    - cal_sync_done: 캘린더에 반영한 결과. 앱에서 만든 일정은 이때부터 캘린더 일정(gcal)이 됨
--    - 캘린더 주소는 방장이 앱에서 넣고 서버에만 저장 (스크립트·저장소에는 없음)

create table if not exists public.family_events (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 60),
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  all_day     boolean not null default false,
  place       text check (place is null or char_length(place) <= 120),
  note        text check (note is null or char_length(note) <= 400),
  who         uuid[] not null default '{}',          -- 비어 있으면 가족 모두
  kind        text not null default 'normal' check (kind in ('normal', 'soccer')),
  source      text not null default 'app' check (source in ('app', 'band', 'gcal')),
  ext_id      text,
  recurring   boolean not null default false,        -- 캘린더의 반복 일정 (앱에서는 '누구'만)
  sync_state  text check (sync_state in ('edit', 'del')), -- 캘린더로 아직 보내지 않은 고침·지움
  deleted     boolean not null default false,        -- 지웠지만 캘린더에서 지우기를 기다리는 중
  created_by  uuid references auth.users (id) on delete set null,
  updated_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint family_events_end check (ends_at is null or ends_at >= starts_at),
  constraint family_events_ext unique (group_id, ext_id)
);
create index if not exists family_events_range on public.family_events (group_id, starts_at);

alter table public.family_events enable row level security;
drop policy if exists "member reads events" on public.family_events;
create policy "member reads events" on public.family_events
  for select using (group_id in (select public.my_group_ids()));
-- 쓰기는 아래 함수로만

-- 밴드 연결 키 (그룹마다 하나, 방장만 보고 만듦)
create table if not exists public.family_cal_keys (
  group_id    uuid primary key references public.groups (id) on delete cascade,
  key         text not null unique,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  last_import timestamptz,
  gcal_id     text check (gcal_id is null or char_length(gcal_id) between 3 and 200),
  gcal_last   timestamptz
);
alter table public.family_cal_keys enable row level security;   -- 정책 없음: 함수로만

create or replace function public.cal_is_member(p_group uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid())
$$;
revoke execute on function public.cal_is_member(uuid) from public, anon, authenticated;

create or replace function public.cal_event_json(e public.family_events)
returns jsonb language sql stable as $$
  select jsonb_build_object('id', e.id, 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'allDay', e.all_day,
    'place', e.place, 'note', e.note, 'who', to_jsonb(e.who), 'kind', e.kind, 'source', e.source,
    'recurring', e.recurring, 'sync', e.sync_state, 'by', e.updated_by, 'at', e.updated_at)
$$;

-- 기간 안의 일정 + 가족 목록 + 내 역할 + 밴드 연결 상태
create or replace function public.cal_list(p_group uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare role_ text; k public.family_cal_keys;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select gm.role into role_ from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid();
  if role_ is null then raise exception 'not_member'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'bad_range'; end if;
  select * into k from public.family_cal_keys where group_id = p_group;
  return jsonb_build_object(
    'events', coalesce((select jsonb_agg(public.cal_event_json(e) order by e.starts_at, e.title)
                        from public.family_events e
                        where e.group_id = p_group and not e.deleted
                          and e.starts_at < p_to and coalesce(e.ends_at, e.starts_at) >= p_from), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', gm.user_id,
                            'name', coalesce(nullif(btrim(p.display_name), ''), '이름 없음')) order by gm.joined_at)
                         from public.group_members gm left join public.profiles p on p.id = gm.user_id
                         where gm.group_id = p_group), '[]'::jsonb),
    'role', role_,
    'band', jsonb_build_object('on', k.group_id is not null, 'last', k.last_import,
                               'key', case when role_ = 'owner' then k.key end),
    'gcal', jsonb_build_object('on', k.gcal_id is not null, 'last', k.gcal_last,
                               'id', case when role_ = 'owner' then k.gcal_id end));
end;
$$;
grant execute on function public.cal_list(uuid, timestamptz, timestamptz) to authenticated;

-- 만들기(p_id 없음)·고치기
create or replace function public.cal_save(p_group uuid, p_id uuid, p_title text, p_start timestamptz, p_end timestamptz,
  p_all_day boolean, p_place text, p_note text, p_who uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); e public.family_events; who_ uuid[];
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 60 then raise exception 'bad_title'; end if;
  if p_start is null or (p_end is not null and p_end < p_start) then raise exception 'bad_time'; end if;
  if p_end is not null and p_end - p_start > interval '62 days' then raise exception 'bad_time'; end if;
  -- 가족 목록에 있는 사람만
  select coalesce(array_agg(distinct x), '{}') into who_ from unnest(coalesce(p_who, '{}')) x
  where exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = x);
  if p_id is null then
    insert into public.family_events (group_id, title, starts_at, ends_at, all_day, place, note, who, created_by, updated_by)
    values (p_group, btrim(p_title), p_start, p_end, coalesce(p_all_day, false),
            nullif(btrim(coalesce(p_place, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), who_, u, u)
    returning * into e;
  else
    select * into e from public.family_events where id = p_id and group_id = p_group and not deleted for update;
    if e.id is null then raise exception 'not_found'; end if;
    if e.source = 'band' or (e.source = 'gcal' and e.recurring) then
      -- 밴드 일정과 캘린더 반복 일정은 내용이 바깥을 따라감: '누구'만
      update public.family_events set who = who_, updated_by = u, updated_at = now() where id = p_id returning * into e;
    else
      update public.family_events set title = btrim(p_title), starts_at = p_start, ends_at = p_end, all_day = coalesce(p_all_day, false),
        place = nullif(btrim(coalesce(p_place, '')), ''), note = nullif(btrim(coalesce(p_note, '')), ''), who = who_,
        sync_state = case when source = 'gcal' then 'edit' else sync_state end,
        updated_by = u, updated_at = now()
      where id = p_id
      returning * into e;
    end if;
  end if;
  return public.cal_event_json(e);
end;
$$;
grant execute on function public.cal_save(uuid, uuid, text, timestamptz, timestamptz, boolean, text, text, uuid[]) to authenticated;

create or replace function public.cal_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.family_events;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into e from public.family_events where id = p_id and not deleted for update;
  if e.id is null then raise exception 'not_found'; end if;
  if not public.cal_is_member(e.group_id) then raise exception 'not_member'; end if;
  if e.source = 'band' then raise exception 'band_event'; end if;
  if e.source = 'gcal' and e.recurring then raise exception 'recurring_event'; end if;
  if e.source = 'gcal' and exists (select 1 from public.family_cal_keys k where k.group_id = e.group_id and k.gcal_id is not null) then
    -- 캘린더에서도 지워야 하니, 스크립트가 지울 때까지 숨겨 둠
    update public.family_events set deleted = true, sync_state = 'del', updated_by = auth.uid(), updated_at = now() where id = p_id;
  else
    delete from public.family_events where id = p_id;
  end if;
end;
$$;
grant execute on function public.cal_delete(uuid) to authenticated;

-- 방장: 밴드 연결 키 만들기(다시 만들면 예전 키는 바로 못 씀)·끊기
create or replace function public.cal_key_make(p_group uuid)
returns text language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid() and gm.role = 'owner') then
    raise exception 'not_owner';
  end if;
  k := 'fam_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.family_cal_keys (group_id, key, created_by) values (p_group, k, auth.uid())
  on conflict (group_id) do update set key = excluded.key, created_by = excluded.created_by, created_at = now(), last_import = null;
  return k;
end;
$$;
grant execute on function public.cal_key_make(uuid) to authenticated;

create or replace function public.cal_key_drop(p_group uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid() and gm.role = 'owner') then
    raise exception 'not_owner';
  end if;
  delete from public.family_cal_keys where group_id = p_group;
  -- 주고받기도 멈추니 캘린더에서 온 일정은 앱에서만 지움 (캘린더에는 그대로)
  delete from public.family_events where group_id = p_group and source = 'gcal';
end;
$$;
grant execute on function public.cal_key_drop(uuid) to authenticated;

-- Apps Script 가 부름 (로그인 없이 키로)
--  p_events: [{id, title, start, end, allDay, place, note}] 최대 300개
--  p_from·p_to 를 주면 그 기간의 밴드 일정 중 이번에 오지 않은 것은 지움
create or replace function public.cal_import(p_key text, p_events jsonb, p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; x jsonb; n_new int := 0; n_upd int := 0; n_del int := 0; ids text[] := '{}';
  t text; s timestamptz; en timestamptz; ins boolean;
begin
  select group_id into g from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20;
  if g is null then raise exception 'bad_key'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 300 then raise exception 'bad_events'; end if;
  for x in select * from jsonb_array_elements(p_events) loop
    if coalesce(x->>'id', '') = '' or char_length(x->>'id') > 200 then continue; end if;
    t := left(btrim(coalesce(x->>'title', '')), 60);
    if t = '' then t := '축구'; end if;
    begin
      s := (x->>'start')::timestamptz; en := nullif(x->>'end', '')::timestamptz;
    exception when others then continue;
    end;
    if s is null then continue; end if;
    if en is not null and (en < s or en - s > interval '62 days') then en := null; end if;
    ids := ids || (x->>'id');
    insert into public.family_events (group_id, title, starts_at, ends_at, all_day, place, note, kind, source, ext_id)
    values (g, t, s, en, coalesce((x->>'allDay')::boolean, false),
            nullif(left(btrim(coalesce(x->>'place', '')), 120), ''), nullif(left(btrim(coalesce(x->>'note', '')), 400), ''),
            'soccer', 'band', x->>'id')
    on conflict (group_id, ext_id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      all_day = excluded.all_day, place = excluded.place, note = excluded.note, kind = excluded.kind, source = 'band', updated_at = now()
    where family_events.source = 'band' and (family_events.title, family_events.starts_at, family_events.ends_at, family_events.all_day, family_events.place, family_events.note)
      is distinct from (excluded.title, excluded.starts_at, excluded.ends_at, excluded.all_day, excluded.place, excluded.note)
    returning (xmax = 0) into ins;
    if found then if ins then n_new := n_new + 1; else n_upd := n_upd + 1; end if; end if;
  end loop;
  if p_from is not null and p_to is not null and p_to > p_from and p_to - p_from <= interval '400 days' then
    delete from public.family_events e
    where e.group_id = g and e.source = 'band' and e.starts_at >= p_from and e.starts_at < p_to and not (e.ext_id = any (ids));
    get diagnostics n_del = row_count;
  end if;
  update public.family_cal_keys set last_import = now() where group_id = g;
  return jsonb_build_object('added', n_new, 'updated', n_upd, 'removed', n_del);
end;
$$;
grant execute on function public.cal_import(text, jsonb, timestamptz, timestamptz) to anon, authenticated;


-- ---------------------------------------------------------------------------
-- 가족 공유 Google 캘린더 주고받기
-- ---------------------------------------------------------------------------

-- 방장: 캘린더 주소 넣기(연결 키가 없으면 같이 만듦)·빼기(null)
--  빼면 캘린더에서 온 일정은 앱에서만 지움 (캘린더에는 그대로)
create or replace function public.cal_gcal_set(p_group uuid, p_cal text)
returns void language plpgsql security definer set search_path = public as $$
declare c text := nullif(btrim(coalesce(p_cal, '')), '');
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid() and gm.role = 'owner') then
    raise exception 'not_owner';
  end if;
  if c is not null and (char_length(c) > 200 or c !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'bad_calendar'; end if;
  if c is null then
    update public.family_cal_keys set gcal_id = null, gcal_last = null where group_id = p_group;
    delete from public.family_events where group_id = p_group and source = 'gcal';
    return;
  end if;
  insert into public.family_cal_keys (group_id, key, created_by, gcal_id)
  values (p_group, 'fam_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), auth.uid(), c)
  on conflict (group_id) do update set gcal_id = excluded.gcal_id,
    gcal_last = case when family_cal_keys.gcal_id is distinct from excluded.gcal_id then null else family_cal_keys.gcal_last end;
end;
$$;
grant execute on function public.cal_gcal_set(uuid, text) to authenticated;

create or replace function public.cal_tz(p_tz text)
returns text language sql stable as $$
  select coalesce((select name from pg_timezone_names where name = p_tz limit 1), 'Asia/Seoul')
$$;

-- 스크립트: 캘린더로 보낼 것 (만들기·고치기·지우기)
create or replace function public.cal_sync_out(p_key text, p_tz text default 'Asia/Seoul')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k public.family_cal_keys; tz text := public.cal_tz(p_tz);
begin
  select * into k from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20;
  if k.group_id is null then raise exception 'bad_key'; end if;
  if k.gcal_id is null then return jsonb_build_object('calId', null, 'events', '[]'::jsonb); end if;
  return jsonb_build_object('calId', k.gcal_id, 'events', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'op', case when e.deleted then 'delete' when e.source = 'app' then 'create' else 'update' end,
      'ext', e.ext_id, 'v', e.updated_at,
      'title', e.title, 'allDay', e.all_day, 'place', e.place, 'note', e.note,
      'start', e.starts_at, 'end', e.ends_at,
      'startDate', to_char(e.starts_at at time zone tz, 'YYYY-MM-DD'),
      'endDate', to_char(coalesce(e.ends_at, e.starts_at) at time zone tz, 'YYYY-MM-DD')) order by e.updated_at)
    from (select * from public.family_events e
          where e.group_id = k.group_id
            and ((e.source = 'app' and not e.deleted and e.kind = 'normal')
                 or (e.source = 'gcal' and e.sync_state is not null))
          order by e.updated_at limit 100) e), '[]'::jsonb));
end;
$$;
grant execute on function public.cal_sync_out(text, text) to anon, authenticated;

-- 스크립트: 캘린더에 반영한 결과
--  p_results: [{id, op, ok, ext, v, gone}]
--   create ok → 그 일정은 이제 캘린더 일정(ext). 보내는 사이 앱에서 또 고쳤으면(v 다름) 다음에 다시 보냄
--   update ok → v 가 같으면 보낼 것 없음 / gone(캘린더에서 이미 지워짐) → 앱에서도 지움
--   delete ok 또는 gone → 앱에서 지움
--  돌려줌: orphans = 캘린더에 만들었는데 앱에서는 그새 지워진 일정 (스크립트가 캘린더에서 지움)
create or replace function public.cal_sync_done(p_key text, p_results jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; x jsonb; e public.family_events; v timestamptz; orphans text[] := '{}'; n int := 0;
begin
  select group_id into g from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20;
  if g is null then raise exception 'bad_key'; end if;
  if jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) > 100 then raise exception 'bad_events'; end if;
  for x in select * from jsonb_array_elements(p_results) loop
    begin
      v := nullif(x->>'v', '')::timestamptz;
      select * into e from public.family_events where id = (x->>'id')::uuid and group_id = g for update;
    exception when others then continue;
    end;
    if coalesce((x->>'ok')::boolean, false) is not true and coalesce((x->>'gone')::boolean, false) is not true then continue; end if;
    if x->>'op' = 'create' then
      if coalesce(x->>'ext', '') = '' or char_length(x->>'ext') > 300 then continue; end if;
      if e.id is null or e.deleted then
        orphans := orphans || (x->>'ext');
      elsif exists (select 1 from public.family_events o where o.group_id = g and o.ext_id = x->>'ext' and o.id <> e.id) then
        delete from public.family_events where id = e.id;   -- 이미 캘린더에서 들어와 있음
      elsif e.source = 'app' then
        update public.family_events set source = 'gcal', ext_id = x->>'ext',
          sync_state = case when updated_at = v then null else 'edit' end
        where id = e.id;
      end if;
      n := n + 1;
    elsif x->>'op' = 'update' then
      if e.id is null then continue; end if;
      if coalesce((x->>'gone')::boolean, false) then delete from public.family_events where id = e.id;
      elsif e.updated_at = v and e.sync_state = 'edit' then update public.family_events set sync_state = null where id = e.id;
      end if;
      n := n + 1;
    elsif x->>'op' = 'delete' then
      if e.id is not null and e.deleted then delete from public.family_events where id = e.id; end if;
      n := n + 1;
    end if;
  end loop;
  return jsonb_build_object('done', n, 'orphans', to_jsonb(orphans));
end;
$$;
grant execute on function public.cal_sync_done(text, jsonb) to anon, authenticated;

-- 스크립트: 캘린더 일정을 앱으로
--  p_events: [{id, title, allDay, start, end, startDate, endDate(다음 날, 캘린더 방식), place, note, recurring, app}]
--   app = 앱에서 만들어 캘린더로 보낸 일정의 앱 id (보낸 결과를 못 받았을 때 겹치지 않게)
--  아직 캘린더로 보내지 않은 앱 쪽 고침·지움은 덮어쓰지 않음
create or replace function public.cal_sync_in(p_key text, p_events jsonb, p_from timestamptz, p_to timestamptz, p_tz text default 'Asia/Seoul')
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; x jsonb; tz text := public.cal_tz(p_tz); ids text[] := '{}';
  n_new int := 0; n_upd int := 0; n_del int := 0; n_link int := 0;
  t text; s timestamptz; en timestamptz; ad boolean; ins boolean; aid uuid; sd date; ed date;
begin
  select group_id into g from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20 and gcal_id is not null;
  if g is null then raise exception 'bad_key'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 500 then raise exception 'bad_events'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'bad_range'; end if;
  for x in select * from jsonb_array_elements(p_events) loop
    if coalesce(x->>'id', '') = '' or char_length(x->>'id') > 300 then continue; end if;
    t := left(btrim(coalesce(x->>'title', '')), 60);
    if t = '' then t := '(제목 없음)'; end if;
    ad := coalesce((x->>'allDay')::boolean, false);
    begin
      if ad then
        sd := (x->>'startDate')::date; ed := coalesce(nullif(x->>'endDate', '')::date, sd + 1);
        s := sd::timestamp at time zone tz;
        en := case when ed - sd > 1 then (ed - 1)::timestamp at time zone tz end;
      else
        s := (x->>'start')::timestamptz; en := nullif(x->>'end', '')::timestamptz;
        if en is not null and en <= s then en := null; end if;
      end if;
    exception when others then continue;
    end;
    if s is null then continue; end if;
    if en is not null and en - s > interval '62 days' then en := null; end if;
    ids := ids || (x->>'id');
    -- 앱에서 보낸 일정인데 결과를 못 받은 경우: 그 일정에 캘린더 id 를 붙임
    aid := null;
    begin aid := nullif(x->>'app', '')::uuid; exception when others then aid := null; end;
    if aid is not null and not exists (select 1 from public.family_events o where o.group_id = g and o.ext_id = x->>'id') then
      update public.family_events set source = 'gcal', ext_id = x->>'id'
      where id = aid and group_id = g and source = 'app' and not deleted;
      if found then n_link := n_link + 1; continue; end if;
    end if;
    insert into public.family_events (group_id, title, starts_at, ends_at, all_day, place, note, kind, source, ext_id, recurring)
    values (g, t, s, en, ad, nullif(left(btrim(coalesce(x->>'place', '')), 120), ''), nullif(left(btrim(coalesce(x->>'note', '')), 400), ''),
            'normal', 'gcal', x->>'id', coalesce((x->>'recurring')::boolean, false))
    on conflict (group_id, ext_id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      all_day = excluded.all_day, place = excluded.place, note = excluded.note, recurring = excluded.recurring, updated_at = now()
    where family_events.source = 'gcal' and family_events.sync_state is null and not family_events.deleted
      and (family_events.title, family_events.starts_at, family_events.ends_at, family_events.all_day, family_events.place, family_events.note, family_events.recurring)
      is distinct from (excluded.title, excluded.starts_at, excluded.ends_at, excluded.all_day, excluded.place, excluded.note, excluded.recurring)
    returning (xmax = 0) into ins;
    if found then if ins then n_new := n_new + 1; else n_upd := n_upd + 1; end if; end if;
  end loop;
  -- 이번 기간에 캘린더에 없는 일정 = 캘린더에서 지워진 것
  delete from public.family_events e
  where e.group_id = g and e.source = 'gcal' and e.sync_state is null and not e.deleted
    and e.starts_at >= p_from and e.starts_at < p_to and not (e.ext_id = any (ids));
  get diagnostics n_del = row_count;
  update public.family_cal_keys set gcal_last = now() where group_id = g;
  return jsonb_build_object('added', n_new, 'updated', n_upd, 'removed', n_del, 'linked', n_link);
end;
$$;
grant execute on function public.cal_sync_in(text, jsonb, timestamptz, timestamptz, text) to anon, authenticated;
