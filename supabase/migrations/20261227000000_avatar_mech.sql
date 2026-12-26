-- 새 아바타: 로봇 히어로 (mech). 고를 수 있게 하고, 전용 무기 모양 4개·머리 장식 3개를 상점에 넣어요.
-- 아이템 목록은 scripts/avatar_items.py 와 같아요 (다른 아이템 가격은 건드리지 않게 새 아이템만 넣음).

create or replace function public.avatar_class_ko(p_cls text)
returns text language sql immutable as $$
  select case p_cls when 'knight' then '용사' when 'wizard' then '마법사' when 'monster' then '몬스터' when 'archer' then '궁수' when 'mech' then '로봇 히어로' else '아바타' end
$$;

create or replace function public.avatar_set_class(p_cls text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_cls not in ('knight', 'wizard', 'monster', 'archer', 'mech') then raise exception 'bad_class'; end if;
  perform set_config('app.trusted', 'on', true);
  update public.profiles set avatar_class = p_cls where id = auth.uid();
  return public.avatar_state();
end;
$$;

insert into public.avatar_catalog (id, slot, price, unlock, cls) values
  ('wpn_r_twin', 'weapon', 10, null, 'mech'),
  ('wpn_r_hammer', 'weapon', 14, null, 'mech'),
  ('wpn_r_lance', 'weapon', 18, null, 'mech'),
  ('wpn_r_cannon', 'weapon', 22, null, 'mech'),
  ('head_r_antenna', 'head', 8, null, 'mech'),
  ('head_r_halo', 'head', 12, null, 'mech'),
  ('head_r_crown', 'head', 15, null, 'mech')
on conflict (id) do update set slot = excluded.slot, price = excluded.price, unlock = excluded.unlock, cls = excluded.cls;
