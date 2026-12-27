-- 지난 예배 목록에서 큐티 메모만 적은 날을 따로 보기 (2026-12-27)
--  예배한 날(worship) = 찬양이나 기도 제목을 적은 날, 또는 정해 둔 예배 요일에 메모를 적은 날
--  나머지 메모만 적은 날(memo). p_kind 가 없으면(all) 예전처럼 모두
drop function if exists public.worship_history(uuid, date, int);
create or replace function public.worship_history(p_group uuid, p_before date default null, p_limit int default 20, p_kind text default 'all')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare wd int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select w.weekday into wd from public.family_worship w where w.group_id = p_group;
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', d.day, 'song', coalesce(n.song, ''), 'ref', coalesce(n.ref, ''), 'body', coalesce(n.body, ''),
             'prayers', coalesce((select jsonb_agg(jsonb_build_object('person', p.person, 'body', p.body) order by p.created_at)
                from public.family_prayers p
               where p.group_id = p_group and (p.created_at at time zone 'Asia/Seoul')::date = d.day), '[]'::jsonb)) order by d.day desc)
      from (select x.day from (
              select q.day, (q.song <> '' or extract(dow from q.day)::int is not distinct from wd) as ws
                from public.family_qt_notes q where q.group_id = p_group and (q.song <> '' or q.body <> '')
              union all
              select (p.created_at at time zone 'Asia/Seoul')::date, true from public.family_prayers p where p.group_id = p_group) x
             where p_before is null or x.day < p_before
             group by x.day
            having case p_kind when 'worship' then bool_or(x.ws) when 'memo' then not bool_or(x.ws) else true end
             order by x.day desc limit least(greatest(coalesce(p_limit, 20), 1), 50)) d
      left join public.family_qt_notes n on n.group_id = p_group and n.day = d.day), '[]'::jsonb);
end;
$$;
revoke execute on function public.worship_history(uuid, date, int, text) from public, anon;
grant execute on function public.worship_history(uuid, date, int, text) to authenticated;
