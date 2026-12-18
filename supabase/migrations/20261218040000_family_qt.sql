-- 오늘의 큐티: 가족이 함께 쓰는 짧은 나눔 메모 (날짜마다 하나)
-- 큐티 본문과 해설은 저장하지 않아요. 앱은 성서유니온 페이지로 안내하고, 제목·본문 위치만 그때그때 받아 보여 줘요.
create table if not exists public.family_qt_notes (
  group_id    uuid not null references public.groups (id) on delete cascade,
  day         date not null,
  body        text not null default '' check (char_length(body) <= 1000),
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (group_id, day)
);
alter table public.family_qt_notes enable row level security;
-- 직접 읽고 쓰지 않고 아래 함수로만 다뤄요
revoke all on public.family_qt_notes from public, anon, authenticated;

create or replace function public.qt_note_get(p_group uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select jsonb_build_object('day', n.day, 'body', n.body, 'at', n.updated_at,
           'by', coalesce(nullif(btrim(p.display_name), ''), '가족'))
    into r
    from public.family_qt_notes n left join public.profiles p on p.id = n.updated_by
   where n.group_id = p_group and n.day = p_day;
  return coalesce(r, jsonb_build_object('day', p_day, 'body', ''));
end;
$$;
revoke execute on function public.qt_note_get(uuid, date) from public, anon;
grant execute on function public.qt_note_get(uuid, date) to authenticated;

create or replace function public.qt_note_set(p_group uuid, p_day date, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  if char_length(b) > 1000 then raise exception 'too_long'; end if;
  if p_day is null or p_day < current_date - 400 or p_day > current_date + 7 then raise exception 'bad_day'; end if;
  insert into public.family_qt_notes (group_id, day, body, updated_by, updated_at)
  values (p_group, p_day, b, auth.uid(), now())
  on conflict (group_id, day) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now();
  return public.qt_note_get(p_group, p_day);
end;
$$;
revoke execute on function public.qt_note_set(uuid, date, text) from public, anon;
grant execute on function public.qt_note_set(uuid, date, text) to authenticated;
