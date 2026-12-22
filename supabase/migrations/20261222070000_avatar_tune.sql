-- 아바타 손보기 (2026-12-22)
-- 1) 빨리 이긴 판: 30초 안에 8문제를 다 맞혀도 진 판으로 남던 문제를 고쳐요. 기준을 10초로 낮춰요.
--    지난 판 중에 처음 시도에 다 맞혔는데 30초 안에 끝나서 진 판으로 남은 판은 이긴 판으로 되돌려요.
-- 2) 레벨 보상: 오늘부터 레벨이 하나 오를 때마다 별 1개를 더 받아요(지난 레벨은 소급하지 않아요).

create or replace function public.game_finish(p_id uuid, p_first_try int, p_total int, p_won boolean,
                                              p_missed text[] default '{}', p_cleared text[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid(); g record;
begin
  if u is null then raise exception 'not_signed_in'; end if;
  select * into g from public.avatar_games where id = p_id and user_id = u and finished_at is null for update;
  if found then
    update public.avatar_games
       set finished_at = now(),
           total = greatest(0, least(coalesce(p_total, 0), 50)),
           first_try = greatest(0, least(coalesce(p_first_try, 0), greatest(0, least(coalesce(p_total, 0), 50)))),
           won = coalesce(p_won, false) and now() - g.started_at >= interval '10 seconds'
     where id = p_id;
    insert into public.avatar_review (user_id, word)
      select u, w from (select distinct left(trim(x), 40) as w from unnest(coalesce(p_missed, '{}')) x) t
      where w <> '' limit 10
    on conflict (user_id, word) do update set misses = public.avatar_review.misses + 1, updated_at = now();
    delete from public.avatar_review where user_id = u and word = any(coalesce(p_cleared, '{}'))
      and not (word = any(coalesce(p_missed, '{}')));
  end if;
  return public.avatar_state();
end;
$$;
grant execute on function public.game_finish(uuid, int, int, boolean, text[], text[]) to authenticated;

update public.avatar_games
   set won = true
 where not won and finished_at is not null and total > 0 and first_try >= total
   and finished_at - started_at >= interval '10 seconds'
   and finished_at - started_at < interval '30 seconds';

-- 레벨 보상 기준: 이 표에 적힌 레벨부터 오른 만큼 별을 줘요(앱이 직접 읽거나 쓰지 않아요)
create table if not exists public.avatar_level_bonus (
  user_id uuid primary key references auth.users(id) on delete cascade,
  from_level int not null default 1
);
alter table public.avatar_level_bonus enable row level security;
insert into public.avatar_level_bonus (user_id, from_level)
  select p.id, public.avatar_shown_level(p.id) from public.profiles p
on conflict (user_id) do nothing;

create or replace function public.avatar_level_stars(p_user uuid)
returns integer language sql stable security definer set search_path = public as $$
  select greatest(0, public.avatar_shown_level(p_user)
         - coalesce((select from_level from public.avatar_level_bonus where user_id = p_user), 1))::int
$$;

create or replace function public.avatar_stars_earned(p_user uuid)
returns integer language sql stable security definer set search_path = public as $$
  select (coalesce((select sum(stars) from public.avatar_star_list(p_user)), 0) + public.avatar_level_stars(p_user))::int
$$;
revoke execute on function public.avatar_level_stars(uuid) from public, anon, authenticated;
