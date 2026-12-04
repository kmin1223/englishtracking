-- 명화 퍼즐 그룹 기능
--   * 그룹 멤버의 이번 주 퍼즐 진행과 완성한 그림 목록 보기 (group_puzzles)
--   * 그림을 완성하면 그 사람이 속한 그룹 채팅에 완성 소식이 자동으로 올라감
-- 여러 번 실행해도 안전합니다.

create or replace function public.puzzle_announce()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare nm text; label text;
begin
  if (select count(*) from public.puzzle_pieces where user_id = new.user_id and week = new.week) <> 7 then return new; end if;
  select left(coalesce(nullif(btrim(display_name), ''), '멤버'), 20) into nm from public.profiles where id = new.user_id;
  label := case when new.week = public.week_of(public.kst_today()) then '이번 주'
                else extract(month from new.week)::int || '월 ' || extract(day from new.week)::int || '일 주' end;
  insert into public.group_messages (group_id, user_id, body)
  select gm.group_id, new.user_id, '🎨 ' || coalesce(nm, '멤버') || '님이 ' || label || ' 명화 퍼즐을 완성했어요!'
  from public.group_members gm join public.groups g on g.id = gm.group_id
  where gm.user_id = new.user_id and g.chat_enabled;
  return new;
end;
$$;
drop trigger if exists puzzle_pieces_announce on public.puzzle_pieces;
create trigger puzzle_pieces_announce after insert on public.puzzle_pieces
  for each row execute function public.puzzle_announce();

-- 그룹 멤버들의 퍼즐: 이번 주 놓인 자리, 완성한 주 목록 (보기 전에 각자 그날 첫 조각을 자동으로 놓음)
create or replace function public.group_puzzles(p_group uuid)
returns table (user_id uuid, cur_slots int[], done_weeks date[])
language plpgsql security definer set search_path = public
as $$
#variable_conflict use_column
declare r record; cur date := public.week_of(public.kst_today());
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  for r in select gm.user_id from public.group_members gm where gm.group_id = p_group order by gm.user_id loop
    perform pg_advisory_xact_lock(hashtext('puzzle:' || r.user_id::text));
    perform public.puzzle_sync(r.user_id);
  end loop;
  return query
  select gm.user_id,
         array(select p.slot::int from public.puzzle_pieces p where p.user_id = gm.user_id and p.week = cur order by p.slot),
         array(select p.week from public.puzzle_pieces p where p.user_id = gm.user_id group by p.week having count(*) = 7 order by p.week)
  from public.group_members gm where gm.group_id = p_group;
end;
$$;
grant execute on function public.group_puzzles(uuid) to authenticated;

-- 내 퍼즐 상태 (부를 때마다 자동 조각을 먼저 놓음)
create or replace function public.puzzle_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); cur date := public.week_of(public.kst_today()); res jsonb;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  perform public.puzzle_sync(u);
  select jsonb_build_object(
    'today', public.kst_today(),
    'week', cur,
    'launch', public.puzzle_launch(),
    'pieceMinutes', coalesce((select piece_minutes from public.profiles where id = u), 60),
    'dailyMax', 3,
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'todaySec', coalesce((select secs from public.puzzle_days(u) where day = public.kst_today()), 0),
    'todayPieces', coalesce((select pieces from public.puzzle_days(u) where day = public.kst_today()), 0),
    'bagThisWeek', coalesce((select left_pieces from public.puzzle_bag(u) where week = cur), 0),
    'bagOld', coalesce((select sum(left_pieces) from public.puzzle_bag(u) where week < cur), 0),
    'announced', coalesce((select jsonb_agg(m.id) from public.group_messages m
                           where m.user_id = u and m.created_at = now() and m.body like '🎨 %'), '[]'::jsonb),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'slot', p.slot, 'auto', p.auto_day is not null, 'at', p.placed_at) order by p.week, p.slot)
                        from public.puzzle_pieces p where p.user_id = u), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;

