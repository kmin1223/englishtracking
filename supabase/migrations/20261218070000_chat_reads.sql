-- 채팅을 어디까지 읽었는지 사람마다 서버에 기억해요. 폰과 컴퓨터 어디서 읽어도 같은 곳부터 열려요.
create table if not exists public.chat_reads (
  user_id uuid not null,
  group_id uuid not null,
  read_at timestamptz not null,
  primary key (user_id, group_id)
);
alter table public.chat_reads enable row level security;
revoke all on public.chat_reads from public, anon, authenticated;

-- 내 그룹들의 마지막으로 읽은 시각
create or replace function public.chat_reads_mine()
returns table (group_id uuid, read_at timestamptz) language sql stable security definer set search_path = public as $$
  select r.group_id, r.read_at from public.chat_reads r
  where r.user_id = auth.uid()
    and exists (select 1 from public.group_members gm where gm.group_id = r.group_id and gm.user_id = auth.uid())
$$;

-- 읽은 시각 남기기 (앞으로만 움직여요)
create or replace function public.chat_read_mark(p_group uuid, p_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  if p_at is null or p_at > now() + interval '5 minutes' then return; end if;
  insert into public.chat_reads (user_id, group_id, read_at) values (auth.uid(), p_group, p_at)
  on conflict (user_id, group_id) do update set read_at = greatest(public.chat_reads.read_at, excluded.read_at);
end $$;

revoke execute on function public.chat_reads_mine() from public, anon;
revoke execute on function public.chat_read_mark(uuid, timestamptz) from public, anon;
grant execute on function public.chat_reads_mine() to authenticated;
grant execute on function public.chat_read_mark(uuid, timestamptz) to authenticated;
