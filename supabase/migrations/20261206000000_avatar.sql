-- 아바타 키우기 (그림 퍼즐 대신)
--   * 캐릭터 종류: 용사·마법사·몬스터·궁수 (언제든 바꿀 수 있고, 레벨·아이템은 그대로)
--   * 레벨: 지금까지 공부한 총 시간(보너스 포함). Lv.n 에 필요한 시간 = 0.4 × (n-1)² 시간 (Lv.10 ≈ 32시간, Lv.30 ≈ 336시간)
--   * 별: '조각 기준 시간'(기본 1시간)마다 1개, 하루 최대 3개 (그림 퍼즐 조각과 같은 규칙이라 모은 조각이 그대로 별이 됨)
--   * 상점: 별로 아이템을 삼(가격 고정, 뽑기 없음). 보상 아이템은 목표를 이루면 자동으로 받음
--   * 5레벨마다 그룹 채팅에 소식
-- 여러 번 실행해도 안전합니다.

alter table public.profiles add column if not exists avatar_class text;
alter table public.profiles add column if not exists avatar_equip jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists avatar_announced_level int not null default 1;

create table if not exists public.avatar_catalog (
  id     text primary key,
  slot   text not null check (slot in ('bg', 'cape', 'pet', 'fx', 'dye', 'title')),
  price  int check (price is null or price >= 0),   -- null: 보상으로만 받음
  unlock text                                         -- lv20, lv50, h100, month
);
alter table public.avatar_catalog enable row level security;
drop policy if exists "anyone reads avatar catalog" on public.avatar_catalog;
create policy "anyone reads avatar catalog" on public.avatar_catalog for select using (true);

insert into public.avatar_catalog (id, slot, price, unlock) values
  ('bg_night', 'bg', 0, null),
  ('bg_forest', 'bg', 4, null),
  ('bg_desert', 'bg', 5, null),
  ('bg_castle', 'bg', 6, null),
  ('bg_ocean', 'bg', 6, null),
  ('bg_snow', 'bg', 6, null),
  ('bg_volcano', 'bg', 8, null),
  ('bg_space', 'bg', 12, null),
  ('cape_crimson', 'cape', 5, null),
  ('cape_royal', 'cape', 5, null),
  ('cape_emerald', 'cape', 5, null),
  ('cape_violet', 'cape', 6, null),
  ('cape_shadow', 'cape', 7, null),
  ('cape_gold', 'cape', null, 'lv20'),
  ('pet_slime', 'pet', 4, null),
  ('pet_owl', 'pet', 6, null),
  ('pet_ghost', 'pet', 6, null),
  ('pet_wolf', 'pet', 7, null),
  ('pet_firedragon', 'pet', 8, null),
  ('pet_icedragon', 'pet', 8, null),
  ('pet_golem', 'pet', 10, null),
  ('pet_phoenix', 'pet', null, 'h100'),
  ('fx_sparkle', 'fx', 6, null),
  ('fx_flame', 'fx', 9, null),
  ('fx_lightning', 'fx', 9, null),
  ('fx_frost', 'fx', 9, null),
  ('fx_aura', 'fx', null, 'month'),
  ('dye_default', 'dye', 0, null),
  ('dye_shadow', 'dye', 6, null),
  ('dye_flame', 'dye', 6, null),
  ('dye_frost', 'dye', 6, null),
  ('dye_forest', 'dye', 6, null),
  ('dye_gold', 'dye', 10, null),
  ('title_wordhunter', 'title', 3, null),
  ('title_bookknight', 'title', 3, null),
  ('title_nightowl', 'title', 3, null),
  ('title_brave', 'title', 3, null),
  ('title_spelling', 'title', 4, null),
  ('title_story', 'title', 5, null),
  ('title_grammar', 'title', 5, null),
  ('title_legend', 'title', null, 'lv50')
on conflict (id) do update set slot = excluded.slot, price = excluded.price, unlock = excluded.unlock;

create table if not exists public.avatar_items (
  user_id     uuid not null references auth.users (id) on delete cascade,
  item        text not null references public.avatar_catalog (id),
  source      text not null default 'shop' check (source in ('shop', 'reward')),
  acquired_at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.avatar_items enable row level security;
drop policy if exists "own avatar items read" on public.avatar_items;
create policy "own avatar items read" on public.avatar_items for select using (user_id = auth.uid());
-- 쓰기는 아래 함수로만

create or replace function public.avatar_level(p_secs bigint)
returns int language sql immutable as $$
  select least(99, floor(sqrt(greatest(p_secs, 0) / 3600.0 / 0.4))::int + 1)
$$;
create or replace function public.avatar_level_secs(p_level int)
returns bigint language sql immutable as $$ select ceil(0.4 * (p_level - 1) * (p_level - 1) * 3600)::bigint $$;

create or replace function public.avatar_total_secs(p_user uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(duration_sec + coalesce(bonus_sec, 0)), 0)::bigint from public.study_sessions where user_id = p_user
$$;
revoke execute on function public.avatar_total_secs(uuid) from public, anon, authenticated;

-- 한 달 목표를 한 번이라도 이뤘는지 (그 달에 정해진 목표 기준)
create or replace function public.avatar_month_goal_met(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with m as (
    select date_trunc('month', (s.started_at at time zone 'Asia/Seoul'))::date as month,
           sum(s.duration_sec + coalesce(s.bonus_sec, 0)) as secs
    from public.study_sessions s where s.user_id = p_user group by 1
  )
  select exists (
    select 1 from m
    where m.secs >= 3600 * coalesce(
      (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= m.month order by g.effective_month desc limit 1),
      (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1),
      100)
  )
$$;
revoke execute on function public.avatar_month_goal_met(uuid) from public, anon, authenticated;

-- 보상 아이템 주기 (새로 받은 것 돌려줌)
create or replace function public.avatar_grant_rewards(p_user uuid)
returns text[]
language plpgsql security definer set search_path = public
as $$
declare secs bigint := public.avatar_total_secs(p_user); lv int; got text[];
begin
  lv := public.avatar_level(secs);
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

create or replace function public.avatar_class_ko(p_cls text)
returns text language sql immutable as $$
  select case p_cls when 'knight' then '용사' when 'wizard' then '마법사' when 'monster' then '몬스터' when 'archer' then '궁수' else '아바타' end
$$;

-- 내 아바타 상태 (보상 지급과 5레벨마다 그룹 소식도 여기서)
create or replace function public.avatar_state()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  u uuid := auth.uid(); secs bigint; lv int; earned int; spent int; got text[]; ann uuid[] := '{}'; p record;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  got := public.avatar_grant_rewards(u);
  secs := public.avatar_total_secs(u);
  lv := public.avatar_level(secs);
  select * into p from public.profiles where id = u;
  if lv >= 5 and lv / 5 > coalesce(p.avatar_announced_level, 1) / 5 and p.avatar_class is not null then
    with ins as (
      insert into public.group_messages (group_id, user_id, body)
      select gm.group_id, u, '⚔️ ' || left(coalesce(nullif(btrim(p.display_name), ''), '멤버'), 20) || '님의 '
             || public.avatar_class_ko(p.avatar_class) || '가 Lv. ' || lv || '에 올랐어요!'
      from public.group_members gm join public.groups g on g.id = gm.group_id
      where gm.user_id = u and g.chat_enabled
      returning id
    ) select coalesce(array_agg(id), '{}') into ann from ins;
  end if;
  if lv <> coalesce(p.avatar_announced_level, 1) then
    update public.profiles set avatar_announced_level = lv where id = u;
  end if;
  earned := coalesce((select sum(pieces) from public.puzzle_days(u)), 0);
  spent := coalesce((select sum(c.price) from public.avatar_items i join public.avatar_catalog c on c.id = i.item
                     where i.user_id = u and i.source = 'shop'), 0);
  return jsonb_build_object(
    'cls', p.avatar_class,
    'equip', coalesce(p.avatar_equip, '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(item order by acquired_at) from public.avatar_items where user_id = u), '[]'::jsonb),
    'level', lv,
    'totalSec', secs,
    'levelSec', public.avatar_level_secs(lv),
    'nextSec', public.avatar_level_secs(lv + 1),
    'starsEarned', earned,
    'starsSpent', spent,
    'stars', greatest(0, earned - spent),
    'todaySec', coalesce((select d.secs from public.puzzle_days(u) d where d.day = public.kst_today()), 0),
    'todayStars', coalesce((select d.pieces from public.puzzle_days(u) d where d.day = public.kst_today()), 0),
    'dailyMax', 3,
    'pieceMinutes', coalesce(p.piece_minutes, 60),
    'canSetMinutes', public.can_set_own_piece_minutes(u),
    'newRewards', to_jsonb(got),
    'announced', to_jsonb(ann)
  );
end;
$$;
grant execute on function public.avatar_state() to authenticated;

create or replace function public.avatar_set_class(p_cls text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_cls not in ('knight', 'wizard', 'monster', 'archer') then raise exception 'bad_class'; end if;
  update public.profiles set avatar_class = p_cls where id = auth.uid();
  return public.avatar_state();
end;
$$;
grant execute on function public.avatar_set_class(text) to authenticated;

create or replace function public.avatar_buy(p_item text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); c record; have int;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  select * into c from public.avatar_catalog where id = p_item;
  if c.id is null or c.price is null or c.price = 0 then raise exception 'not_for_sale'; end if;
  if exists (select 1 from public.avatar_items where user_id = u and item = p_item) then raise exception 'already_owned'; end if;
  have := coalesce((select sum(pieces) from public.puzzle_days(u)), 0)
        - coalesce((select sum(k.price) from public.avatar_items i join public.avatar_catalog k on k.id = i.item where i.user_id = u and i.source = 'shop'), 0);
  if have < c.price then raise exception 'not_enough_stars'; end if;
  insert into public.avatar_items (user_id, item, source) values (u, p_item, 'shop');
  -- 사면 바로 입혀 줌
  update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) || jsonb_build_object(c.slot, p_item) where id = u;
  return public.avatar_state();
end;
$$;
grant execute on function public.avatar_buy(text) to authenticated;

-- 입기/벗기 (p_item 이 null 이면 그 칸을 비움)
create or replace function public.avatar_equip(p_slot text, p_item text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_slot not in ('bg', 'cape', 'pet', 'fx', 'dye', 'title') then raise exception 'bad_slot'; end if;
  if p_item is null then
    update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) - p_slot where id = u;
  else
    if not exists (select 1 from public.avatar_catalog c where c.id = p_item and c.slot = p_slot
                   and (c.price = 0 or exists (select 1 from public.avatar_items i where i.user_id = u and i.item = p_item))) then
      raise exception 'not_owned';
    end if;
    update public.profiles set avatar_equip = coalesce(avatar_equip, '{}'::jsonb) || jsonb_build_object(p_slot, p_item) where id = u;
  end if;
  return public.avatar_state();
end;
$$;
grant execute on function public.avatar_equip(text, text) to authenticated;

-- 그룹 멤버들의 아바타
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
  select gm.user_id, p.avatar_class, coalesce(p.avatar_equip, '{}'::jsonb), public.avatar_level(public.avatar_total_secs(gm.user_id))
  from public.group_members gm join public.profiles p on p.id = gm.user_id
  where gm.group_id = p_group;
end;
$$;
grant execute on function public.group_avatars(uuid) to authenticated;

-- 지난 그림 퍼즐 갤러리 (완성한 그림만, 조각을 새로 놓지 않음)
create or replace function public.puzzle_gallery()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'theme', w.theme, 'item', w.item) order by w.week), '[]'::jsonb)
  from public.puzzle_weeks w
  where w.user_id = auth.uid()
    and (select count(*) from public.puzzle_pieces p where p.user_id = w.user_id and p.week = w.week) = 7
$$;
grant execute on function public.puzzle_gallery() to authenticated;
