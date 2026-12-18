-- 밴드 축구 일정이 두 번 보이던 문제
--  밴드에 같은 공지가 글 두 개로 올라오면 밴드→구글 캘린더 스크립트가 일정을 두 개 만들고,
--  가족 앱도 글마다 하나씩 받아 둘 다 보였어요. 이제 제목·시작·끝·장소가 같은 일정은 하나만 받아요.
--  이미 둘 들어온 것은 다음 동기화(5분 안)에 빠진 쪽이 지워져요. 아래에서 지금 바로도 정리해요.

create or replace function public.cal_import(p_key text, p_events jsonb, p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g uuid; x jsonb; n_new int := 0; n_upd int := 0; n_del int := 0; ids text[] := '{}';
  t text; s timestamptz; en timestamptz; ins boolean; k text; seen text[] := '{}'; n_dup int := 0;
begin
  select group_id into g from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20;
  if g is null then raise exception 'bad_key'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 300 then raise exception 'bad_events'; end if;
  -- 같은 날 같은 일정이 밴드 글 두 개로 올라오면(코치가 같은 공지를 두 번 올린 경우) 하나만 받아요.
  -- 늘 같은 쪽이 남도록 id 순서로 봐요.
  for x in select v from jsonb_array_elements(p_events) v order by v->>'id' loop
    if coalesce(x->>'id', '') = '' or char_length(x->>'id') > 200 then continue; end if;
    t := left(btrim(coalesce(x->>'title', '')), 60);
    if t = '' then t := '축구'; end if;
    begin
      s := (x->>'start')::timestamptz; en := nullif(x->>'end', '')::timestamptz;
    exception when others then continue;
    end;
    if s is null then continue; end if;
    if en is not null and (en < s or en - s > interval '62 days') then en := null; end if;
    k := concat_ws('|', lower(regexp_replace(t, '\s+', '', 'g')), s::text, coalesce(en::text, ''),
                   lower(regexp_replace(coalesce(x->>'place', ''), '\s+', '', 'g')));
    if k = any (seen) then n_dup := n_dup + 1; continue; end if;
    seen := seen || k;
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
  return jsonb_build_object('added', n_new, 'updated', n_upd, 'removed', n_del, 'same', n_dup);
end;
$$;
grant execute on function public.cal_import(text, jsonb, timestamptz, timestamptz) to anon, authenticated;

-- 지금 들어와 있는 밴드 일정 중 겹치는 것을 바로 정리 (id가 가장 작은 하나만 남김)
-- 지울 쪽에 '누가 가는지'가 정해져 있으면 남는 쪽으로 옮겨요
update public.family_events o
set who = (select coalesce(array_agg(distinct w), '{}') from (select unnest(o.who) w union select unnest(e.who)) u)
from public.family_events e
where e.source = 'band' and o.source = 'band' and e.group_id = o.group_id
  and e.starts_at = o.starts_at and e.ends_at is not distinct from o.ends_at
  and lower(regexp_replace(e.title, '\s+', '', 'g')) = lower(regexp_replace(o.title, '\s+', '', 'g'))
  and lower(regexp_replace(coalesce(e.place, ''), '\s+', '', 'g')) = lower(regexp_replace(coalesce(o.place, ''), '\s+', '', 'g'))
  and o.ext_id < e.ext_id and cardinality(e.who) > 0;
delete from public.family_events e
using public.family_events o
where e.source = 'band' and o.source = 'band' and e.group_id = o.group_id
  and e.starts_at = o.starts_at and e.ends_at is not distinct from o.ends_at
  and lower(regexp_replace(e.title, '\s+', '', 'g')) = lower(regexp_replace(o.title, '\s+', '', 'g'))
  and lower(regexp_replace(coalesce(e.place, ''), '\s+', '', 'g')) = lower(regexp_replace(coalesce(o.place, ''), '\s+', '', 'g'))
  and o.ext_id < e.ext_id;
