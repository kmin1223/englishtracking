-- 알림함과 알림 손보기 (2026-12-22)
--  * notice_inbox: 보낸 알림을 사람마다 남겨서, 앱에서 안 읽은 알림 수와 목록을 보여 줘요(기기가 없어도 남아요). 30일 지나면 지워요.
--  * profiles.cal_unassigned: 사람 이름이 없는 일정도 1시간 전에 받을지. 방장과 세령님은 켜 둬요(설정에서 바꿀 수 있어요).
create table if not exists public.notice_inbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text,
  title text not null,
  body text,
  url text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notice_inbox_user_idx on public.notice_inbox (user_id, created_at desc);
alter table public.notice_inbox enable row level security;

create or replace function public.inbox_list(p_limit int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  delete from public.notice_inbox where user_id = u and created_at < now() - interval '30 days';
  return jsonb_build_object(
    'unread', (select count(*) from public.notice_inbox where user_id = u and read_at is null),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'url', n.url, 'at', n.created_at, 'read', n.read_at is not null) order by n.created_at desc)
                      from (select * from public.notice_inbox where user_id = u order by created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 60)) n), '[]'::jsonb));
end;
$$;
revoke execute on function public.inbox_list(int) from public, anon;
grant execute on function public.inbox_list(int) to authenticated;

create or replace function public.inbox_read_all()
returns void language sql security definer set search_path = public as $$
  update public.notice_inbox set read_at = now() where user_id = auth.uid() and read_at is null;
$$;
revoke execute on function public.inbox_read_all() from public, anon;
grant execute on function public.inbox_read_all() to authenticated;

alter table public.profiles add column if not exists cal_unassigned boolean not null default false;
update public.profiles set cal_unassigned = true
 where id in (select user_id from public.group_members where role = 'owner')
    or id = 'cb7d8281-c62e-4b4c-b0ff-b876110f90f0';   -- 세령님
