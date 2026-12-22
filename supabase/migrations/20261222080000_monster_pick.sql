-- 몬스터 고르기 손보기 (2026-12-22)
--  * 바로 앞 판과 같은 모양(졸병·도적·마법사)은 나오지 않아요.
--  * 절반쯤은 아직 못 잡은 몬스터 중에서 골라요(도감이 더 빨리 채워져요).
--  * 새 변종 2가지: 그림자(shadow), 독(poison). 도감이 12종에서 18종이 돼요.
--  * 변종 비율: 기본 45, 불꽃 15, 얼음 15, 그림자 10, 독 10, 황금 5
create or replace function public.pick_monster(p_user uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare lastb text; prefer boolean := random() < 0.5; m text;
begin
  select split_part(g.monster, ':', 1) into lastb from public.avatar_games g
   where g.user_id = p_user and g.monster is not null order by g.started_at desc limit 1;
  with c as (
    select b || ':' || v as id, w from unnest(array['minion', 'rogue', 'mage']) b
    cross join (values ('normal', 45), ('fire', 15), ('ice', 15), ('shadow', 10), ('poison', 10), ('gold', 5)) vv(v, w)
    where b is distinct from lastb
  ), k as (
    select c.*, exists (select 1 from public.avatar_games g where g.user_id = p_user and g.won and g.monster = c.id) as caught from c
  )
  select k.id into m from k
   where not prefer or not k.caught or not exists (select 1 from k k2 where not k2.caught)
   order by -ln(1 - random()) / k.w limit 1;
  return m;
end;
$$;
revoke execute on function public.pick_monster(uuid) from public, anon, authenticated;

create or replace function public.game_start(p_level text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); gid uuid; m text;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_level not in ('easy', 'mid', 'hard') then raise exception 'bad_level'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  if public.game_tickets(u) < 1 then raise exception 'no_ticket'; end if;
  if public.games_today(u) >= 5 then raise exception 'daily_game_limit'; end if;
  m := public.pick_monster(u);
  insert into public.avatar_games (user_id, level, monster) values (u, p_level, m) returning id into gid;
  return jsonb_build_object('id', gid, 'tickets', public.game_tickets(u), 'monster', m, 'gamesToday', public.games_today(u));
end;
$$;

create or replace function public.gugu_start()
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); gid uuid; m text;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('avatar:' || u::text));
  if public.gugu_today(u) >= 5 then raise exception 'gugu_daily_limit'; end if;
  m := public.pick_monster(u);
  insert into public.avatar_games (user_id, level, monster, kind) values (u, 'easy', m, 'gugu') returning id into gid;
  return jsonb_build_object('id', gid, 'monster', m, 'today', public.gugu_today(u));
end;
$$;
