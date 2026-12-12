-- 무기 모양과 무기 빛
-- 예전 '무기' 아이템 4개(불꽃·얼음·그림자·별빛)는 색만 바꾸는 것이라 '무기 빛'(glow) 칸으로 옮기고,
-- '무기' 칸에는 캐릭터마다 모양이 다른 무기 16개를 새로 넣음. 이미 산 아이템과 입고 있던 것은 그대로 유지.
select set_config('app.trusted', 'on', false);

alter table public.avatar_catalog drop constraint if exists avatar_catalog_slot_check;
alter table public.avatar_catalog add constraint avatar_catalog_slot_check
  check (slot in ('bg', 'cape', 'pet', 'fx', 'dye', 'title', 'head', 'weapon', 'glow'));

-- 아이템 목록 (scripts/avatar_items.py가 만든 것)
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
  ('weapon_flame', 'glow', 30, null, null),
  ('weapon_frost', 'glow', 30, null, null),
  ('weapon_shadow', 'glow', 30, null, null),
  ('weapon_star', 'glow', 50, null, null),
  ('wpn_k_axe', 'weapon', 10, null, 'knight'),
  ('wpn_k_hammer', 'weapon', 14, null, 'knight'),
  ('wpn_k_lance', 'weapon', 18, null, 'knight'),
  ('wpn_k_greataxe', 'weapon', 22, null, 'knight'),
  ('wpn_w_wand', 'weapon', 10, null, 'wizard'),
  ('wpn_w_bone', 'weapon', 14, null, 'wizard'),
  ('wpn_w_orb', 'weapon', 18, null, 'wizard'),
  ('wpn_w_moon', 'weapon', 22, null, 'wizard'),
  ('wpn_a_bow', 'weapon', 10, null, 'archer'),
  ('wpn_a_daggers', 'weapon', 14, null, 'archer'),
  ('wpn_a_axes', 'weapon', 18, null, 'archer'),
  ('wpn_a_spear', 'weapon', 22, null, 'archer'),
  ('wpn_m_blade', 'weapon', 10, null, 'monster'),
  ('wpn_m_staff', 'weapon', 14, null, 'monster'),
  ('wpn_m_greataxe', 'weapon', 18, null, 'monster'),
  ('wpn_m_scythe', 'weapon', 22, null, 'monster'),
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

-- 입고 있던 무기 빛은 새 칸으로 옮김
update public.profiles
   set avatar_equip = (avatar_equip - 'weapon') || jsonb_build_object('glow', avatar_equip->'weapon')
 where avatar_equip ? 'weapon'
   and avatar_equip->>'weapon' in ('weapon_flame', 'weapon_frost', 'weapon_shadow', 'weapon_star');

create or replace function public.avatar_equip(p_slot text, p_item text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_signed_in'; end if;
  if p_slot not in ('bg', 'cape', 'pet', 'fx', 'dye', 'title', 'head', 'weapon', 'glow') then raise exception 'bad_slot'; end if;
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

select set_config('app.trusted', 'off', false);
