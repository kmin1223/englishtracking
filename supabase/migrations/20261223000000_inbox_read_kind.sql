-- 학교 알림을 열면 그 알림도 읽음으로 (2026-12-23)
--  * inbox_read_kind(p_kind): 내 안 읽은 알림 중 그 종류(예: 'school')만 읽음으로 바꾸고, 남은 안 읽은 수를 돌려줘요.
--    학교 알림 목록을 열거나 폰 알림을 눌러 들어오면 앱이 불러서, 🔔 숫자와 앱 아이콘 숫자가 줄어요.
create or replace function public.inbox_read_kind(p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); n int;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  update public.notice_inbox set read_at = now() where user_id = u and read_at is null and kind = p_kind;
  select count(*) into n from public.notice_inbox where user_id = u and read_at is null;
  return n;
end;
$$;
revoke execute on function public.inbox_read_kind(text) from public, anon;
grant execute on function public.inbox_read_kind(text) to authenticated;
