-- 통계 화면의 "별 기록": 날마다 받은 별, 상점에서 쓴 별, 게임 기록 (내 것만)
create or replace function public.avatar_star_history()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', x.day, 's', x.stars) order by x.day)
                      from public.avatar_star_list(u) x where x.stars > 0), '[]'::jsonb),
    'spent', coalesce((select jsonb_agg(jsonb_build_object('d', (i.acquired_at at time zone 'Asia/Seoul')::date, 'item', i.item, 'price', c.price) order by i.acquired_at)
                       from public.avatar_items i join public.avatar_catalog c on c.id = i.item
                       where i.user_id = u and i.source = 'shop' and coalesce(c.price, 0) > 0), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('d', (g.started_at at time zone 'Asia/Seoul')::date, 'won', g.won) order by g.started_at)
                       from public.avatar_games g where g.user_id = u), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.avatar_star_history() from public, anon;
grant execute on function public.avatar_star_history() to authenticated;
