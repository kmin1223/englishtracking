-- 퍼즐 그림 종류 고르기 (명화, 축구 스타 …)
--   * 사람마다 그림 종류를 고름 (profiles.puzzle_theme, 기본 명화)
--   * 주마다 어떤 그림인지 puzzle_weeks 에 고정: 종류별로 1번 그림부터 차례대로
--   * 이번 주에 아직 조각이 없으면 바로 바뀌고, 조각이 있으면 다음 주부터 바뀜
--   * 퍼즐은 처음 공부한 주부터 시작 (나중에 가입한 사람에게 빈 그림이 잔뜩 생기지 않게)
-- 여러 번 실행해도 안전합니다.

create table if not exists public.puzzle_themes (
  id     text primary key,
  name   text not null,
  emoji  text not null,
  size   int  not null check (size > 0)
);
insert into public.puzzle_themes (id, name, emoji, size) values
  ('art', '명화', '🎨', 52),
  ('soccer', '축구 스타', '⚽', 100)
on conflict (id) do update set name = excluded.name, emoji = excluded.emoji, size = excluded.size;
alter table public.puzzle_themes enable row level security;
drop policy if exists "anyone reads themes" on public.puzzle_themes;
create policy "anyone reads themes" on public.puzzle_themes for select using (true);

alter table public.profiles add column if not exists puzzle_theme text not null default 'art';

create table if not exists public.puzzle_weeks (
  user_id  uuid not null references auth.users (id) on delete cascade,
  week     date not null check (extract(isodow from week) = 1),
  theme    text not null references public.puzzle_themes (id),
  item     int  not null check (item >= 0),
  primary key (user_id, week)
);
alter table public.puzzle_weeks enable row level security;
drop policy if exists "own weeks read" on public.puzzle_weeks;
create policy "own weeks read" on public.puzzle_weeks for select using (user_id = auth.uid());

-- 이미 맞춘 조각이 있는 주: 명화, 출시 주부터 차례대로
insert into public.puzzle_weeks (user_id, week, theme, item)
select distinct p.user_id, p.week, 'art', ((((p.week - public.puzzle_launch()) / 7) % 52) + 52) % 52
from public.puzzle_pieces p
on conflict do nothing;

-- 퍼즐 시작 주: 출시 이후 처음 공부한 주 (없으면 이번 주)
create or replace function public.puzzle_start(p_user uuid)
returns date
language sql stable security definer set search_path = public
as $$
  select least(public.week_of(public.kst_today()), greatest(public.puzzle_launch(), coalesce(least(
    (select public.week_of(min((s.started_at at time zone 'Asia/Seoul')::date)) from public.study_sessions s
      where s.user_id = p_user and s.started_at >= (public.puzzle_launch()::timestamp at time zone 'Asia/Seoul')),
    (select min(w.week) from public.puzzle_weeks w where w.user_id = p_user)
  ), public.week_of(public.kst_today()))))
$$;
revoke execute on function public.puzzle_start(uuid) from public, anon, authenticated;

-- 시작 주부터 이번 주까지 주마다 그림 정하기 (이미 정한 주는 그대로)
create or replace function public.puzzle_ensure_weeks(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  w date; th text; n int; sz int;
  cur date := public.week_of(public.kst_today());
begin
  select coalesce((select puzzle_theme from public.profiles where id = p_user), 'art') into th;
  if not exists (select 1 from public.puzzle_themes where id = th) then th := 'art'; end if;
  select size into sz from public.puzzle_themes where id = th;
  for w in select generate_series(public.puzzle_start(p_user), cur, interval '7 days')::date loop
    if exists (select 1 from public.puzzle_weeks where user_id = p_user and week = w) then continue; end if;
    select count(*) into n from public.puzzle_weeks where user_id = p_user and theme = th;
    insert into public.puzzle_weeks (user_id, week, theme, item) values (p_user, w, th, n % sz);
  end loop;
end;
$$;
revoke execute on function public.puzzle_ensure_weeks(uuid) from public, anon, authenticated;

-- 그림 종류 바꾸기 (본인)
create or replace function public.set_puzzle_theme(p_theme text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); cur date := public.week_of(public.kst_today());
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.puzzle_themes where id = p_theme) then raise exception 'bad_theme'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  update public.profiles set puzzle_theme = p_theme where id = u;
  -- 이번 주에 아직 조각이 없으면 이번 주 그림도 바로 바꿈
  delete from public.puzzle_weeks w where w.user_id = u and w.week = cur and w.theme <> p_theme
    and not exists (select 1 from public.puzzle_pieces p where p.user_id = u and p.week = cur);
  return public.puzzle_state();
end;
$$;
grant execute on function public.set_puzzle_theme(text) to authenticated;

-- 완성 소식: 그림 종류 이름으로
create or replace function public.puzzle_announce()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare nm text; label text; tname text; temoji text;
begin
  if (select count(*) from public.puzzle_pieces where user_id = new.user_id and week = new.week) <> 7 then return new; end if;
  select left(coalesce(nullif(btrim(display_name), ''), '멤버'), 20) into nm from public.profiles where id = new.user_id;
  select t.name, t.emoji into tname, temoji from public.puzzle_weeks w join public.puzzle_themes t on t.id = w.theme
    where w.user_id = new.user_id and w.week = new.week;
  label := case when new.week = public.week_of(public.kst_today()) then '이번 주'
                else extract(month from new.week)::int || '월 ' || extract(day from new.week)::int || '일 주' end;
  insert into public.group_messages (group_id, user_id, body)
  select gm.group_id, new.user_id, coalesce(temoji, '🎨') || ' ' || coalesce(nm, '멤버') || '님이 ' || label || ' ' || coalesce(tname, '그림') || ' 퍼즐을 완성했어요!'
  from public.group_members gm join public.groups g on g.id = gm.group_id
  where gm.user_id = new.user_id and g.chat_enabled;
  return new;
end;
$$;

-- 내 퍼즐 상태
create or replace function public.puzzle_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); cur date := public.week_of(public.kst_today()); res jsonb;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  perform public.puzzle_ensure_weeks(u);
  perform public.puzzle_sync(u);
  select jsonb_build_object(
    'today', public.kst_today(),
    'week', cur,
    'launch', public.puzzle_launch(),
    'start', public.puzzle_start(u),
    'theme', coalesce((select puzzle_theme from public.profiles where id = u), 'art'),
    'pieceMinutes', coalesce((select piece_minutes from public.profiles where id = u), 60),
    'dailyMax', 3,
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'todaySec', coalesce((select secs from public.puzzle_days(u) where day = public.kst_today()), 0),
    'todayPieces', coalesce((select pieces from public.puzzle_days(u) where day = public.kst_today()), 0),
    'bagThisWeek', coalesce((select left_pieces from public.puzzle_bag(u) where week = cur), 0),
    'bagOld', coalesce((select sum(left_pieces) from public.puzzle_bag(u) where week < cur), 0),
    'announced', coalesce((select jsonb_agg(m.id) from public.group_messages m
                           where m.user_id = u and m.created_at = now() and m.body like '%퍼즐을 완성했어요!'), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', w.week, 'theme', w.theme, 'item', w.item) order by w.week)
                       from public.puzzle_weeks w where w.user_id = u), '[]'::jsonb),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'slot', p.slot, 'auto', p.auto_day is not null, 'at', p.placed_at) order by p.week, p.slot)
                        from public.puzzle_pieces p where p.user_id = u), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;

-- 주머니 조각 놓기: 그림이 정해진 주(시작 주~이번 주)에만
create or replace function public.place_piece(p_week date, p_slot int)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); cur date := public.week_of(public.kst_today()); src date;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  perform public.puzzle_ensure_weeks(u);
  perform public.puzzle_sync(u);
  if p_week is null or extract(isodow from p_week) <> 1 or p_week < public.puzzle_launch() then raise exception 'bad_week'; end if;
  if p_week > cur then raise exception 'future_week'; end if;
  if not exists (select 1 from public.puzzle_weeks where user_id = u and week = p_week) then raise exception 'bad_week'; end if;
  if p_slot is null or p_slot < 0 or p_slot > 6 then raise exception 'bad_slot'; end if;
  if exists (select 1 from public.puzzle_pieces where user_id = u and week = p_week and slot = p_slot) then raise exception 'slot_taken'; end if;
  if p_week = cur then
    select week into src from public.puzzle_bag(u) where week = cur and left_pieces > 0;
  else
    select week into src from public.puzzle_bag(u) where left_pieces > 0 order by week limit 1;
  end if;
  if src is null then raise exception 'no_piece'; end if;
  insert into public.puzzle_pieces (user_id, week, slot, from_week) values (u, p_week, p_slot, src);
  return public.puzzle_state();
end;
$$;

-- 그룹 멤버들의 퍼즐: 이번 주 그림과 놓인 자리, 완성한 그림 목록 ('종류:번호')
drop function if exists public.group_puzzles(uuid);
create or replace function public.group_puzzles(p_group uuid)
returns table (user_id uuid, cur_item text, cur_slots int[], done_weeks date[], done_items text[])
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
    perform public.puzzle_ensure_weeks(r.user_id);
    perform public.puzzle_sync(r.user_id);
  end loop;
  return query
  select gm.user_id,
         (select w.theme || ':' || w.item from public.puzzle_weeks w where w.user_id = gm.user_id and w.week = cur),
         array(select p.slot::int from public.puzzle_pieces p where p.user_id = gm.user_id and p.week = cur order by p.slot),
         array(select d.week from (select p.week from public.puzzle_pieces p where p.user_id = gm.user_id group by p.week having count(*) = 7) d order by d.week),
         array(select w.theme || ':' || w.item from public.puzzle_weeks w
               where w.user_id = gm.user_id and (select count(*) from public.puzzle_pieces p where p.user_id = gm.user_id and p.week = w.week) = 7
               order by w.week)
  from public.group_members gm where gm.group_id = p_group;
end;
$$;
grant execute on function public.group_puzzles(uuid) to authenticated;
