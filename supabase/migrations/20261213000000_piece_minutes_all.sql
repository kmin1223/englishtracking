-- 방장이 '별 기준 시간'을 그룹 멤버 모두에게 한 번에 적용
-- 원래 이 값은 멤버마다 따로 저장돼요. 방장이 자기 아바타 화면에서 바꾸면 방장 본인에게만 적용되어,
-- 다른 멤버는 계속 1시간 기준으로 별을 받는 문제가 있었어요.
-- 이 함수는 부른 사람이 방장인 모든 그룹의 멤버(본인 포함)에게 같은 값을 적용하고, 바꾼 사람 수를 돌려줘요.
create or replace function public.set_piece_minutes_all(p_minutes int)
returns int
language plpgsql security definer set search_path = public
as $$
declare r record; n int := 0;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_minutes not in (30, 40, 50, 60, 90, 120) then raise exception 'bad_minutes'; end if;
  if not exists (select 1 from public.group_members where user_id = auth.uid() and role = 'owner') then
    raise exception 'not_owner';
  end if;
  perform set_config('app.trusted', 'on', true);
  for r in
    select distinct m.user_id
    from public.group_members o
    join public.group_members m on m.group_id = o.group_id
    where o.user_id = auth.uid() and o.role = 'owner'
  loop
    perform public.avatar_close_days(r.user_id);   -- 바꾸기 전까지의 날은 예전 기준으로 확정
    update public.profiles set piece_minutes = p_minutes
      where id = r.user_id and piece_minutes is distinct from p_minutes;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.set_piece_minutes_all(int) from public, anon;
grant execute on function public.set_piece_minutes_all(int) to authenticated;
