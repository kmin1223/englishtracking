-- 단어장과 난이도 (2026-12-22)
--  * 단어마다 처음에 맞힌 횟수(right)와 틀린 횟수(wrong)를 남겨요. 3번 이상 맞히고 틀린 것보다 많이 맞히면 '익힌 단어'예요.
--  * 배지 숫자에 '보통·어려움에서 이긴 판(hardWins)'과 '익힌 단어 수(wordsKnown)'를 더해요.
create table if not exists public.avatar_words (
  user_id uuid not null references auth.users(id) on delete cascade,
  word text not null,
  right_n int not null default 0,
  wrong_n int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, word)
);
alter table public.avatar_words enable row level security;

drop function if exists public.game_finish(uuid, int, int, boolean, text[], text[]);
create or replace function public.game_finish(p_id uuid, p_first_try int, p_total int, p_won boolean,
                                              p_missed text[] default '{}', p_cleared text[] default '{}', p_right text[] default '{}')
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
    -- 단어장 (구구단은 따로 기록해요)
    if coalesce(g.kind, 'word') = 'word' then
      insert into public.avatar_words (user_id, word, right_n)
        select u, w, 1 from (select distinct left(trim(x), 40) as w from unnest(coalesce(p_right, '{}')) x) t where w <> '' limit 20
      on conflict (user_id, word) do update set right_n = public.avatar_words.right_n + 1, updated_at = now();
      insert into public.avatar_words (user_id, word, wrong_n)
        select u, w, 1 from (select distinct left(trim(x), 40) as w from unnest(coalesce(p_missed, '{}')) x) t where w <> '' limit 20
      on conflict (user_id, word) do update set wrong_n = public.avatar_words.wrong_n + 1, updated_at = now();
    end if;
  end if;
  return public.avatar_state();
end;
$$;
grant execute on function public.game_finish(uuid, int, int, boolean, text[], text[], text[]) to authenticated;

create or replace function public.avatar_word_list()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('w', word, 'r', right_n, 'x', wrong_n)) from public.avatar_words where user_id = u), '[]'::jsonb);
end;
$$;
revoke execute on function public.avatar_word_list() from public, anon;
grant execute on function public.avatar_word_list() to authenticated;

create or replace function public.avatar_badge_stats(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $function$
  with d as (
    select (s.started_at at time zone 'Asia/Seoul')::date as day,
           sum(s.duration_sec + coalesce(s.bonus_sec, 0)) as secs,
           bool_or(extract(hour from (s.started_at at time zone 'Asia/Seoul')) between 5 and 7) as early
    from public.study_sessions s
    where s.user_id = p_user and public.avatar_counted(p_user, s.source, s.edited_by)
      and (s.started_at at time zone 'Asia/Seoul')::date <= public.kst_today()
    group by 1
  ),
  isl as (select d.day, d.day - (row_number() over (order by d.day))::int as g from d where d.secs >= 600),
  runs as (select count(*) as n, max(isl.day) as last from isl group by isl.g),
  m as (select date_trunc('month', d.day)::date as month, sum(d.secs) as secs from d group by 1),
  sd as (select * from public.avatar_star_detail(p_user))
  select jsonb_build_object(
    'totalSec', public.avatar_total_secs(p_user),
    'streakMax', coalesce((select max(n) from runs), 0),
    'streakNow', coalesce((select n from runs where last >= public.kst_today() - 1 order by last desc limit 1), 0),
    'perfectDays', (select count(*) from sd where sd.stars >= public.star_cap(sd.day)),
    'piggy', (select count(*) from sd where sd.bonus > 0),
    'early', (select count(*) from d where d.early),
    'monthsMet', (select count(*) from m where m.secs >= 3600 * coalesce(
        (select g.monthly_hours from public.goals g where g.user_id = p_user and g.effective_month <= m.month order by g.effective_month desc limit 1),
        (select g.monthly_hours from public.goals g where g.user_id = p_user order by g.effective_month limit 1),
        100)),
    'wins', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won),
    'perfectGames', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won and g.total > 0 and g.first_try >= g.total),
    'hardWins', (select count(*) from public.avatar_games g where g.user_id = p_user and g.won and coalesce(g.kind, 'word') = 'word' and g.level in ('mid', 'hard')),
    'wordsKnown', (select count(*) from public.avatar_words w where w.user_id = p_user and w.right_n >= 3 and w.right_n > w.wrong_n),
    'level', public.avatar_shown_level(p_user),
    'guguDan', public.gugu_dan_mastered(p_user),
    'dexCount', (select count(distinct g.monster) from public.avatar_games g where g.user_id = p_user and g.won and g.monster is not null)
  )
$function$;
