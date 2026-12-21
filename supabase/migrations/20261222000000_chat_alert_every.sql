-- 채팅 알림: 같은 방 30분에 한 번만 → 메시지마다 알림을 보내고, 3분 안에 이어진 메시지는 소리 없이 바꿔 보여 줘요.
-- 조용한 시간도 다른 알림과 같게 밤 11시~아침 6시(한국 시간)로 맞춰요.
-- 여러 번 실행해도 안전합니다.

drop function if exists public.chat_notify_targets(uuid, uuid);
create or replace function public.chat_notify_targets(p_group uuid, p_sender uuid)
returns table (user_id uuid, loud boolean)
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare
  h int := extract(hour from now() at time zone 'Asia/Seoul');
begin
  if h >= 23 or h < 6 then return; end if;
  return query
  with picked as (
    select gm.user_id,
           not exists (select 1 from public.chat_notify_log l
                       where l.user_id = gm.user_id and l.group_id = p_group and l.last_at > now() - interval '3 minutes') as loud
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
    where gm.group_id = p_group
      and gm.user_id <> p_sender
      and p.chat_notify
      and not coalesce(p.chat_open_group = p_group and p.chat_open_at > now() - interval '40 seconds', false)
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = gm.user_id)
  ), logged as (
    insert into public.chat_notify_log (user_id, group_id, last_at)
    select picked.user_id, p_group, now() from picked where picked.loud
    on conflict (user_id, group_id) do update set last_at = excluded.last_at
    returning chat_notify_log.user_id
  )
  select picked.user_id, picked.loud from picked
  where not picked.loud or picked.user_id in (select logged.user_id from logged);
end;
$$;
revoke execute on function public.chat_notify_targets(uuid, uuid) from public, anon, authenticated;
grant  execute on function public.chat_notify_targets(uuid, uuid) to service_role;
