-- 아이폰 달력에서 만든 일정을 앱에서 고치면 옛 시간으로 돌아가던 문제 (2026-12-27)
--  * 아이폰에서 만든 일정은 id 가 @google.com 으로 끝나지 않아 Apps Script 의 getEventById 가 못 찾음
--    → 스크립트가 '캘린더에서 지워졌다'고 알림 → 앱이 일정을 지움 → 캘린더의 옛 내용이 새 일정으로 다시 들어옴
--  * 여기서는 그런 알림을 무시해 앱에서 고친 내용을 지킴. 캘린더까지 반영되려면 새 Apps Script 코드가 필요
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
    -- 예전 스크립트는 아이폰에서 만든 일정을 못 찾아 '지워졌다'고 잘못 알림: 믿지 않고 고침·지움을 그대로 기다리게 둠
    -- (새 스크립트는 목록에서 직접 찾아보고 checked 를 붙여 보냄)
    if x->>'op' in ('update', 'delete') and e.id is not null and coalesce(e.ext_id, '') not like '%@google.com'
       and coalesce((x->>'checked')::boolean, false) is not true then continue; end if;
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
