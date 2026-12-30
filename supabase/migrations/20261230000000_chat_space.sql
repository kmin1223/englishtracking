-- 채팅 영상 손보기 (2026-12-30)
--  * chat_space(): 채팅 파일 저장소에 쓴 양과 한도(700MB)를 알려 줘요. 앱이 채팅에 남은 공간을 보여 줄 때 써요.
create or replace function public.chat_space()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.group_members where user_id = auth.uid()) then raise exception 'not_member'; end if;
  return jsonb_build_object(
    'used', (select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o where o.bucket_id = 'chat-files'),
    'cap', 734003200);
end;
$$;
revoke execute on function public.chat_space() from public, anon;
grant execute on function public.chat_space() to authenticated;
