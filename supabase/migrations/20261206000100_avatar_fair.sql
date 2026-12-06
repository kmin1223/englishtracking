-- 아바타 공정성 고치기
--   1. 직접 추가한 기록은 별·레벨에 넣지 않음 (방장이 넣거나 고친 기록, 혼자 쓰는 사람·방장 본인의 기록은 인정)
--   2. 지금까지 오른 가장 높은 레벨을 저장해 보여줌 (기록을 지워도 레벨이 내려가지 않음, 소식도 한 번만)
--   3. 별은 이틀이 지나면 그날의 '별 기준 시간'으로 확정 (기준을 바꿔도 지난 별은 그대로, 줄지도 않음)
--   4. 별 기준 시간·아바타 정보는 서버 함수로만 바뀜, 남의 기록 수정 표시(edited_by)도 함부로 못 붙임
--   5. 새 아이템: 캐릭터 전용 머리 장식, 무기 장식, 전설 배경·펫
-- 여러 번 실행해도 안전합니다.

select set_config('app.trusted', 'on', false);

alter table public.profiles add column if not exists avatar_level_max int not null default 1;
update public.profiles set avatar_level_max = greatest(avatar_level_max, coalesce(avatar_announced_level, 1));

alter table public.avatar_catalog add column if not exists cls text;
alter table public.avatar_catalog drop constraint if exists avatar_catalog_slot_check;
alter table public.avatar_catalog add constraint avatar_catalog_slot_check check (slot in ('bg', 'cape', 'pet', 'fx', 'dye', 'title', 'head', 'weapon'));

insert into public.avatar_catalog (id, slot, price, unlock, cls) values
  ('bg_night', 'bg', 0, null, null),
  ('bg_forest', 'bg', 4, null, null),
  ('bg_desert', 'bg', 5, null, null),
  ('bg_castle', 'bg', 6, null, null),
  ('bg_ocean', 'bg', 6, null, null),
  ('bg_snow', 'bg', 6, null, null),
  ('bg_volcano', 'bg', 8, null, null),
  ('bg_space', 'bg', 12, null, null),
  ('cape_crimson', 'cape', 5, null, null),
  ('cape_royal', 'cape', 5, null, null),
  ('cape_emerald', 'cape', 5, null, null),
  ('cape_violet', 'cape', 6, null, null),
  ('cape_shadow', 'cape', 7, null, null),
  ('cape_gold', 'cape', null, 'lv20', null),
  ('pet_slime', 'pet', 4, null, null),
  ('pet_owl', 'pet', 6, null, null),
  ('pet_ghost', 'pet', 6, null, null),
  ('pet_wolf', 'pet', 7, null, null),
  ('pet_firedragon', 'pet', 8, null, null),
  ('pet_icedragon', 'pet', 8, null, null),
  ('pet_golem', 'pet', 10, null, null),
  ('pet_phoenix', 'pet', null, 'h100', null),
  ('fx_sparkle', 'fx', 6, null, null),
  ('fx_flame', 'fx', 9, null, null),
  ('fx_lightning', 'fx', 9, null, null),
  ('fx_frost', 'fx', 9, null, null),
  ('fx_aura', 'fx', null, 'month', null),
  ('dye_default', 'dye', 0, null, null),
  ('dye_shadow', 'dye', 6, null, null),
  ('dye_flame', 'dye', 6, null, null),
  ('dye_frost', 'dye', 6, null, null),
  ('dye_forest', 'dye', 6, null, null),
  ('dye_gold', 'dye', 10, null, null),
  ('title_wordhunter', 'title', 3, null, null),
  ('title_bookknight', 'title', 3, null, null),
  ('title_nightowl', 'title', 3, null, null),
  ('title_brave', 'title', 3, null, null),
  ('title_spelling', 'title', 4, null, null),
  ('title_story', 'title', 5, null, null),
  ('title_grammar', 'title', 5, null, null),
  ('title_legend', 'title', null, 'lv50', null),
  ('bg_throne', 'bg', 40, null, null),
  ('pet_stardragon', 'pet', 40, null, null),
  ('weapon_flame', 'weapon', 30, null, null),
  ('weapon_frost', 'weapon', 30, null, null),
  ('weapon_shadow', 'weapon', 30, null, null),
  ('weapon_star', 'weapon', 50, null, null),
  ('head_k_horns', 'head', 8, null, 'knight'),
  ('head_k_wings', 'head', 12, null, 'knight'),
  ('head_k_crown', 'head', 15, null, 'knight'),
  ('head_w_hat', 'head', 8, null, 'wizard'),
  ('head_w_starhat', 'head', 12, null, 'wizard'),
  ('head_w_halo', 'head', 15, null, 'wizard'),
  ('head_m_bighorns', 'head', 8, null, 'monster'),
  ('head_m_crown', 'head', 12, null, 'monster'),
  ('head_m_flame', 'head', 15, null, 'monster'),
  ('head_a_feather', 'head', 8, null, 'archer'),
  ('head_a_leaves', 'head', 10, null, 'archer'),
  ('head_a_circlet', 'head', 15, null, 'archer')
on conflict (id) do update set slot = excluded.slot, price = excluded.price, unlock = excluded.unlock, cls = excluded.cls;

-- 날마다 확정한 별
create table if not exists public.avatar_star_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  pm      int  not null,   -- 그날의 별 기준 시간(분)
  stars   int  not null,
  primary key (user_id, day)
);
alter table public.avatar_star_days enable row level security;
drop policy if exists "own star days read" on public.avatar_star_days;
create policy "own star days read" on public.avatar_star_days for select using (user_id = auth.uid());

-- 지금까지 받은 별을 예전 계산 그대로 확정 (모았던 별이 줄지 않게)
insert into public.avatar_star_days (user_id, day, pm, stars)
select p.id, d.day, coalesce(p.piece_minutes, 60), d.pieces
from public.profiles p cross join lateral public.puzzle_days(p.id) d
where d.day < public.kst_today() - 1 and d.pieces > 0
on conflict do nothing;

-- 별·레벨에 넣는 기록인지: 타이머 기록, 방장이 넣거나 고친 기록, 스스로 정할 수 있는 사람(혼자·방장)의 기록
create or replace function public.avatar_counted(p_user uuid, p_source text, p_edited uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_source is distinct from 'manual' or p_edited is not null or public.can_set_own_piece_minutes(p_user)
$$;
revoke execute on function public.avatar_counted(uuid, text, uuid) from public, anon, authenticated;

-- 레벨에 쓰는 총 공부 시간 (넣는 기록만)
create or replace function public.avatar_total_secs(p_user uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(duration_sec + coalesce(bonus_sec, 0)), 0)::bigint from public.study_sessions
  where user_id = p_user and public.avatar_counted(p_user, source, edited_by)
$$;
revoke execute on function public.avatar_total_secs(uuid) from public, anon, authenticated;

-- 별에 쓰는 날짜별 공부 시간 (넣는 기록만, 출시일부터 오늘까지)
create or replace function public.avatar_days(p_user uuid)
returns table (day date, secs int)
language sql stable security definer set search_path = public as $$
  select (s.started_at at time zone 'Asia/Seoul')::date, sum(s.duration_sec + coalesce(s.bonus_sec, 0))::int
  from public.study_sessions s
  where s.user_id = p_user and public.avatar_counted(p_user, s.source, s.edited_by)
    and s.started_at >= (public.puzzle_launch()::timestamp at time zone 'Asia/Seoul')
    and (s.started_at at time zone 'Asia/Seoul')::date <= public.kst_today()
  group by 1
$$;
revoke execute on function public.avatar_days(uuid) from public, anon, authenticated;

-- 이틀 지난 날의 별을 그날 기준으로 확정
create or replace function public.avatar_close_days(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pm int := coalesce((select piece_minutes from public.profiles where id = p_user), 60);
begin
  insert into public.avatar_star_days (user_id, day, pm, stars)
  select p_user, d.day, pm, least(3, d.secs / (pm * 60))
  from public.avatar_days(p_user) d
  where d.day < public.kst_today() - 1
  on conflict do nothing;
end;
$$;
revoke execute on function public.avatar_close_days(uuid) from public, anon, authenticated;

-- 날짜별 별: 확정한 날은 그날 기준으로(줄지 않음), 어제·오늘은 지금 기준으로
create or replace function public.avatar_star_list(p_user uuid)
returns table (day date, secs int, stars int)
language sql stable security definer set search_path = public as $$
  with pm as (select coalesce((select piece_minutes from public.profiles where id = p_user), 60) as m),
  l as (select * from public.avatar_star_days where user_id = p_user)
  select coalesce(v.day, l.day), coalesce(v.secs, 0),
         case when l.day is not null then greatest(l.stars, least(3, coalesce(v.secs, 0) / (l.pm * 60)))
              else least(3, v.secs / ((select m from pm) * 60)) end
  from public.avatar_days(p_user) v full outer join l on l.day = v.day
$$;
revoke execute on function public.avatar_star_list(uuid) from public, anon, authenticated;

create or replace function public.avatar_stars_earned(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(stars), 0)::int from public.avatar_star_list(p_user)
$$;
revoke execute on function public.avatar_stars_earned(uuid) from public, anon, authenticated;

create or replace function public.avatar_stars_spent(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(c.price), 0)::int from public.avatar_items i join public.avatar_catalog c on c.id = i.item
  where i.user_id = p_user and i.source = 'shop'
$$;
revoke execute on function public.avatar_stars_spent(uuid) from public, anon, authenticated;

-- 보여 줄 레벨: 지금까지 오른 가장 높은 레벨
create or replace function public.avatar_shown_level(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(coalesce((select avatar_level_max from public.profiles where id = p_user), 1), public.avatar_level(public.avatar_total_secs(p_user)))
$$;
revoke execute on function public.avatar_shown_level(uuid) from public, anon, authenticated;

-- 한 달 목표 달성 (넣는 기록만)
create or replace function public.avatar_month_goal_met(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with m as (
    select date_trunc('month', (s.started_at at time zone 'Asia/Seoul'))::date as month,
           sum(s.duration_sec + coalesce(s.bonus_sec, 0)) as secs
    from public.study_sessions s where s.user_id = p_user and public.avatar_counted(p_user, s.source, s.edited_by) group by 1
  )
  select exists (
    select 1 from m
    where m.secs >= 3600 * coalesce(
      (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= m.month order by g.effective_month desc limit 1),
      (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1),
      100)
  )
$$;

create or replace function public.avatar_grant_rewards(p_user uuid)
returns text[]
language plpgsql security definer set search_path = public
as $$
declare secs bigint := public.avatar_total_secs(p_user); lv int := public.avatar_shown_level(p_user); got text[];
begin
  with want as (
    select c.id from public.avatar_catalog c
    where c.unlock is not null and (
      (c.unlock = 'lv20' and lv >= 20) or (c.unlock = 'lv50' and lv >= 50) or
      (c.unlock = 'h100' and secs >= 100 * 3600) or
      (c.unlock = 'month' and public.avatar_month_goal_met(p_user)))
  ), ins as (
    insert into public.avatar_items (user_id, item, source)
    select p_user, id, 'reward' from want
    on conflict do nothing
    returning item
  )
  select coalesce(array_agg(item), '{}') into got from ins;
  return got;
end;
$$;
revoke execute on function public.avatar_grant_rewards(uuid) from public, anon, authenticated;

create or replace function public.avatar_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); v_secs bigint; lv int; got text[]; ann uuid[] := '{}'; p record; today int; tstars int;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform set_config('app.trusted', 'on', true);
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  perform public.avatar_close_days(u);
  got := public.avatar_grant_rewards(u);
  v_secs := public.avatar_total_secs(u);
  select * into p from public.profiles where id = u;
  lv := greatest(coalesce(p.avatar_level_max, 1), public.avatar_level(v_secs));
  if lv >= 5 and lv / 5 > coalesce(p.avatar_level_max, 1) / 5 and p.avatar_class is not null then
    with ins as (
      insert into public.group_messages (group_id, user_id, body)
      select gm.group_id, u, '⚔️ ' || left(coalesce(nullif(btrim(p.display_name), ''), '멤버'), 20) || '님의 '
             || public.avatar_class_ko(p.avatar_class) || '가 Lv. ' || lv || '에 올랐어요!'
      from public.group_members gm join public.groups g on g.id = gm.group_id
      where gm.user_id = u and g.chat_enabled
      returning id
    ) select coalesce(array_agg(id), '{}') into ann from ins;
  end if;
  if lv <> coalesce(p.avatar_level_max, 1) or lv <> coalesce(p.avatar_announced_level, 1) then
    update public.profiles set avatar_level_max = lv, avatar_announced_level = lv where id = u;
  end if;
  select coalesce(sum(x.secs), 0), coalesce(sum(x.stars), 0) into today, tstars from public.avatar_star_list(u) x where x.day = public.kst_today();
  return jsonb_build_object(
    'cls', p.avatar_class,
    'equip', coalesce(p.avatar_equip, '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(item order by acquired_at) from public.avatar_items where user_id = u), '[]'::jsonb),
    'level', lv,
    'totalSec', v_secs,
    'levelSec', public.avatar_level_secs(lv),
    'nextSec', public.avatar_level_secs(lv + 1),
    'starsEarned', public.avatar_stars_earned(u),
    'starsSpent', public.avatar_stars_spent(u),
    'stars', greatest(0, public.avatar_stars_earned(u) - public.avatar_stars_spent(u)),
    'todaySec', today,
    'todayStars', tstars,
    'dailyMax', 3,
    'pieceMinutes', coalesce(p.piece_minutes, 60),
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'manualCounts', public.can_set_own_piece_minutes(u),
    'newRewards', to_jsonb(got),
    'announced', to_jsonb(ann)
  );
end;
$$;

create or replace function public.avatar_set_class(p_cls text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_cls not in ('knight', 'wizard', 'monster', 'archer') then raise exception 'bad_class'; end if;
  perform set_config('app.trusted', 'on', true);
  update public.profiles set avatar_class = p_cls where id = auth.uid();
  return public.avatar_state();
end;
$$;

create or replace function public.avatar_buy(p_item text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); c record;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform set_config('app.trusted', 'on', true);
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  perform public.avatar_close_days(u);
  select * into c from public.avatar_catalog where id = p_item;
  if c.id is null or c.price is null or c.price = 0 then raise exception 'not_for_sale'; end if;
  if exists (select 1 from public.avatar_items where user_id = u and item = p_item) then raise exception 'already_owned'; end if;
  if c.cls is not null and c.cls is distinct from (select avatar_class from public.profiles where id = u) then raise exception 'other_class'; end if;
  if public.avatar_stars_earned(u) - public.avatar_stars_spent(u) < c.price then raise exception 'not_enough_stars'; end if;
  insert into public.avatar_items (user_id, item, source) values (u, p_item, 'shop');
  update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) || jsonb_build_object(c.slot, p_item) where id = u;
  return public.avatar_state();
end;
$$;

create or replace function public.avatar_equip(p_slot text, p_item text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_slot not in ('bg', 'cape', 'pet', 'fx', 'dye', 'title', 'head', 'weapon') then raise exception 'bad_slot'; end if;
  perform set_config('app.trusted', 'on', true);
  if p_item is null then
    update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) - p_slot where id = u;
  else
    if not exists (select 1 from public.avatar_catalog c where c.id = p_item and c.slot = p_slot
                   and (c.cls is null or c.cls = (select avatar_class from public.profiles where id = u))
                   and (c.price = 0 or exists (select 1 from public.avatar_items i where i.user_id = u and i.item = p_item))) then
      raise exception 'not_owned';
    end if;
    update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) || jsonb_build_object(p_slot, p_item) where id = u;
  end if;
  return public.avatar_state();
end;
$$;

drop function if exists public.group_avatars(uuid);
create or replace function public.group_avatars(p_group uuid)
returns table (user_id uuid, cls text, equip jsonb, level int)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
  select gm.user_id, p.avatar_class, coalesce(p.avatar_equip, '{}'::jsonb), public.avatar_shown_level(gm.user_id)
  from public.group_members gm join public.profiles p on p.id = gm.user_id
  where gm.group_id = p_group;
end;
$$;
grant execute on function public.group_avatars(uuid) to authenticated;

-- 서버 함수로만 바꿀 수 있는 프로필 칸
create or replace function public.protect_profile_fields()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and current_setting('app.trusted', true) is distinct from 'on' and (
       new.piece_minutes is distinct from old.piece_minutes
    or new.avatar_class is distinct from old.avatar_class
    or new.avatar_equip is distinct from old.avatar_equip
    or new.avatar_level_max is distinct from old.avatar_level_max
    or new.avatar_announced_level is distinct from old.avatar_announced_level
    or new.puzzle_theme is distinct from old.puzzle_theme) then
    raise exception 'protected_field';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_profile_fields();

-- 기록을 고칠 수 있는 사람: 방장(그 사람이 속한 그룹), 또는 스스로 정할 수 있는 본인(혼자·방장)
create or replace function public.can_edit_sessions_of(p_editor uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (p_editor = p_user and public.can_set_own_piece_minutes(p_user))
      or exists (select 1 from public.group_members o join public.group_members m on m.group_id = o.group_id
                 where o.user_id = p_editor and o.role = 'owner' and m.user_id = p_user)
$$;
revoke execute on function public.can_edit_sessions_of(uuid, uuid) from public, anon, authenticated;

create or replace function public.guard_session_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.edited_by is not null and not (new.edited_by = auth.uid() and public.can_edit_sessions_of(auth.uid(), new.user_id)) then
      raise exception 'not_allowed';
    end if;
    if new.ended_at > now() + interval '10 minutes' then raise exception 'bad_time'; end if;
  elsif (new.edited_by is distinct from old.edited_by or new.started_at is distinct from old.started_at
         or new.ended_at is distinct from old.ended_at or new.duration_sec is distinct from old.duration_sec
         or new.tag is distinct from old.tag or new.source is distinct from old.source or new.user_id is distinct from old.user_id)
        and not public.can_edit_sessions_of(auth.uid(), new.user_id) then
    raise exception 'not_allowed';
  end if;
  return new;
end;
$$;
drop trigger if exists study_sessions_guard on public.study_sessions;
create trigger study_sessions_guard before insert or update on public.study_sessions for each row execute function public.guard_session_changes();

-- 별 기준 시간·그림 종류 바꾸기도 서버 함수 표시를 붙여서
create or replace function public.set_piece_minutes(p_user uuid, p_minutes int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_minutes not in (30, 40, 50, 60, 90, 120) then raise exception 'bad_minutes'; end if;
  if not (
    exists (select 1 from public.group_members o join public.group_members m on m.group_id = o.group_id
            where o.user_id = auth.uid() and o.role = 'owner' and m.user_id = p_user)
    or (p_user = auth.uid() and public.can_set_own_piece_minutes(p_user))
  ) then
    raise exception 'not_owner';
  end if;
  perform set_config('app.trusted', 'on', true);
  perform public.avatar_close_days(p_user);   -- 바꾸기 전까지의 날은 예전 기준으로 확정
  update public.profiles set piece_minutes = p_minutes where id = p_user;
end;
$$;

create or replace function public.set_puzzle_theme(p_theme text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); cur date := public.week_of(public.kst_today());
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.puzzle_themes where id = p_theme) then raise exception 'bad_theme'; end if;
  perform set_config('app.trusted', 'on', true);
  perform pg_advisory_xact_lock(hashtext('puzzle:' || u::text));
  update public.profiles set puzzle_theme = p_theme where id = u;
  delete from public.puzzle_weeks w where w.user_id = u and w.week = cur and w.theme <> p_theme
    and not exists (select 1 from public.puzzle_pieces p where p.user_id = u and p.week = cur);
  return public.puzzle_state();
end;
$$;
