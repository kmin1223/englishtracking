-- 가족이 함께 체크하는 목록: 장보기, 축구 준비물 등 (2026-12-27)
create table if not exists public.family_check_lists (
  id          bigint generated always as identity primary key,
  group_id    uuid not null references public.groups (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 20),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists family_check_lists_group_idx on public.family_check_lists (group_id, id);
create table if not exists public.family_check_items (
  id          bigint generated always as identity primary key,
  list_id     bigint not null references public.family_check_lists (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 80),
  done_at     timestamptz,
  done_by     uuid references auth.users (id) on delete set null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists family_check_items_list_idx on public.family_check_items (list_id, id);
alter table public.family_check_lists enable row level security;   -- 정책 없음: 함수로만
alter table public.family_check_items enable row level security;
revoke all on public.family_check_lists, public.family_check_items from public, anon, authenticated;

create or replace function public.check_get(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'items', coalesce((
             select jsonb_agg(jsonb_build_object('id', i.id, 'body', i.body, 'done', i.done_at is not null,
                      'by', case when i.done_at is not null then coalesce(nullif(btrim(p.display_name), ''), '가족') end) order by i.id)
               from public.family_check_items i left join public.profiles p on p.id = i.done_by
              where i.list_id = l.id), '[]'::jsonb)) order by l.id)
      from public.family_check_lists l where l.group_id = p_group), '[]'::jsonb);
end;
$$;
revoke execute on function public.check_get(uuid) from public, anon;
grant execute on function public.check_get(uuid) to authenticated;

-- p_op 와 p_id
--   list_add(글) · list_del(목록) · add(목록, 글: 쉼표나 줄바꿈으로 여러 개) · on/off/del(항목)
--   clear(목록: 체크한 것 지우기) · reset(목록: 체크 모두 풀기)
--  다른 가족이 먼저 지운 항목이면 조용히 지금 목록을 돌려줌
create or replace function public.check_do(p_group uuid, p_op text, p_id bigint default null, p_text text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lid bigint; t text := btrim(regexp_replace(coalesce(p_text, ''), '[ \t]+', ' ', 'g')); parts text[]; n int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if p_op = 'list_add' then
    if t = '' then raise exception 'empty'; end if;
    if char_length(t) > 20 then raise exception 'too_long'; end if;
    perform 1 from public.groups where id = p_group for update;   -- 동시에 만들어도 20개를 넘지 않게
    if (select count(*) from public.family_check_lists where group_id = p_group) >= 20 then raise exception 'too_many'; end if;
    insert into public.family_check_lists (group_id, title, created_by) values (p_group, t, auth.uid());
  elsif p_op in ('list_del', 'add', 'clear', 'reset') then
    select l.id into lid from public.family_check_lists l where l.id = p_id and l.group_id = p_group for update;
    if lid is null and p_op = 'add' then raise exception 'list_gone'; end if;
    if p_op = 'list_del' then delete from public.family_check_lists where id = lid;
    elsif p_op = 'clear' then delete from public.family_check_items where list_id = lid and done_at is not null;
    elsif p_op = 'reset' then update public.family_check_items set done_at = null, done_by = null where list_id = lid and done_at is not null;
    else
      -- 1,000원 같은 숫자 쉼표는 나누지 않음
      select array_agg(btrim(s) order by o) into parts from regexp_split_to_table(t, ',(?![0-9])|[\r\n]+') with ordinality r(s, o) where btrim(s) <> '';
      n := coalesce(array_length(parts, 1), 0);
      if n = 0 then raise exception 'empty'; end if;
      if exists (select 1 from unnest(parts) s where char_length(s) > 80) then raise exception 'too_long'; end if;
      if (select count(*) from public.family_check_items where list_id = lid) + n > 100 then raise exception 'too_many'; end if;
      insert into public.family_check_items (list_id, body, created_by)
        select lid, s, auth.uid() from unnest(parts) with ordinality r(s, o) order by o;
    end if;
  elsif p_op in ('on', 'off', 'del') then
    select i.list_id into lid from public.family_check_items i join public.family_check_lists l on l.id = i.list_id
     where i.id = p_id and l.group_id = p_group;
    if lid is not null then
      if p_op = 'del' then delete from public.family_check_items where id = p_id;
      elsif p_op = 'on' then update public.family_check_items set done_at = now(), done_by = auth.uid() where id = p_id and done_at is null;
      else update public.family_check_items set done_at = null, done_by = null where id = p_id;
      end if;
    end if;
  else raise exception 'bad_op';
  end if;
  return public.check_get(p_group);
end;
$$;
revoke execute on function public.check_do(uuid, text, bigint, text) from public, anon;
grant execute on function public.check_do(uuid, text, bigint, text) to authenticated;
