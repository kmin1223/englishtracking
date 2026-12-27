-- 구글 캘린더 연결 코드(Apps Script)가 예전 것이면 앱이 알려 주기 (2026-12-27)
--  새 코드는 돌 때마다 자기 번호를 알림. 아무 번호도 안 온 연결(null)은 예전 코드
alter table public.family_cal_keys add column if not exists script_ver int;

create or replace function public.cal_script_ver(p_key text, p_ver int)
returns void language plpgsql security definer set search_path = public as $$
declare g uuid;
begin
  select group_id into g from public.family_cal_keys where key = p_key and char_length(coalesce(p_key, '')) >= 20;
  if g is null then raise exception 'bad_key'; end if;
  if p_ver is null or p_ver < 1 or p_ver > 9999 then raise exception 'bad_ver'; end if;
  update public.family_cal_keys set script_ver = p_ver where group_id = g and script_ver is distinct from p_ver;
end;
$$;
revoke execute on function public.cal_script_ver(text, int) from public;
grant execute on function public.cal_script_ver(text, int) to anon, authenticated;

-- cal_list: band 에 ver(방장만)를 더함. 나머지는 그대로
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
                               'key', case when role_ = 'owner' then k.key end,
                               'ver', case when role_ = 'owner' then k.script_ver end),
    'gcal', jsonb_build_object('on', k.gcal_id is not null, 'last', k.gcal_last,
                               'id', case when role_ = 'owner' then k.gcal_id end));
end;
$$;
grant execute on function public.cal_list(uuid, timestamptz, timestamptz) to authenticated;
