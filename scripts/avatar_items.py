"""아바타 아이템 목록: web/avatar/items.json 과 서버 마이그레이션의 가격표를 한 곳에서 만들어요.
가격을 바꾸면 이 파일을 고치고 `python scripts/avatar_items.py` 를 실행한 뒤, 출력된 SQL을 새 마이그레이션으로 넣어요."""
import json, os, sys

# (id, 슬롯, 한국어, 영어, 가격(None=보상 전용), 보상 조건[, 전용 캐릭터])
ITEMS = [
    # 배경
    ("bg_night", "bg", "별밤", "a starry night", 0, None),
    ("bg_forest", "bg", "어둠의 숲", "a dark forest", 4, None),
    ("bg_desert", "bg", "황금 사막", "a golden desert", 5, None),
    ("bg_castle", "bg", "마왕의 성", "a dark castle", 6, None),
    ("bg_ocean", "bg", "폭풍의 바다", "a stormy ocean", 6, None),
    ("bg_snow", "bg", "얼음 산맥", "icy mountains", 6, None),
    ("bg_volcano", "bg", "불의 화산", "a fire volcano", 8, None),
    ("bg_space", "bg", "우주 너머", "outer space", 12, None),
    # 망토
    ("cape_crimson", "cape", "진홍 긴 망토", "a long crimson cape", 5, None),
    ("cape_royal", "cape", "왕실 털 망토", "a royal fur cape", 5, None),
    ("cape_emerald", "cape", "숲의 잎사귀 망토", "a leaf cape", 5, None),
    ("cape_violet", "cape", "별이 박힌 망토", "a starry cape", 6, None),
    ("cape_shadow", "cape", "찢어진 그림자 망토", "a torn shadow cape", 7, None),
    ("cape_gold", "cape", "황금 날개 망토", "a golden wing cape", None, "lv20"),
    # 펫
    ("pet_slime", "pet", "슬라임", "a slime", 4, None),
    ("pet_owl", "pet", "지혜의 부엉이", "a wise owl", 6, None),
    ("pet_ghost", "pet", "꼬마 유령", "a little ghost", 6, None),
    ("pet_wolf", "pet", "아기 늑대", "a wolf pup", 7, None),
    ("pet_firedragon", "pet", "아기 화염룡", "a baby fire dragon", 8, None),
    ("pet_icedragon", "pet", "아기 얼음룡", "a baby ice dragon", 8, None),
    ("pet_golem", "pet", "돌 골렘", "a stone golem", 10, None),
    ("pet_phoenix", "pet", "불사조", "a phoenix", None, "h100"),
    # 효과
    ("fx_sparkle", "fx", "반짝임", "sparkles", 6, None),
    ("fx_flame", "fx", "불꽃", "flames", 9, None),
    ("fx_lightning", "fx", "번개", "lightning", 9, None),
    ("fx_frost", "fx", "서리", "frost", 9, None),
    ("fx_aura", "fx", "전설의 오라", "a legendary aura", None, "month"),
    # 염색 (갑옷·로브·피부·망토의 주 색)
    ("dye_default", "dye", "기본 색", "the default color", 0, None),
    ("dye_shadow", "dye", "어둠 염색", "shadow dye", 6, None),
    ("dye_flame", "dye", "불꽃 염색", "flame dye", 6, None),
    ("dye_frost", "dye", "얼음 염색", "frost dye", 6, None),
    ("dye_forest", "dye", "숲 염색", "forest dye", 6, None),
    ("dye_gold", "dye", "황금 염색", "gold dye", 10, None),
    # 칭호 (영어 단어 공부)
    ("title_wordhunter", "title", "단어 사냥꾼", "Word Hunter", 3, None),
    ("title_bookknight", "title", "책의 기사", "Book Knight", 3, None),
    ("title_nightowl", "title", "밤의 부엉이", "Night Owl", 3, None),
    ("title_brave", "title", "용감한 학습자", "Brave Learner", 3, None),
    ("title_spelling", "title", "철자 마법사", "Spelling Wizard", 4, None),
    ("title_story", "title", "이야기의 달인", "Story Master", 5, None),
    ("title_grammar", "title", "문법 수호자", "Grammar Guardian", 5, None),
    ("title_legend", "title", "전설", "Legend", None, "lv50"),
    # 전설 아이템 (오래 모아야 하는 목표)
    ("bg_throne", "bg", "황금 왕좌의 방", "the golden throne room", 40, None),
    ("pet_stardragon", "pet", "별빛 용", "a starlight dragon", 40, None),
    # 무기 빛 (모든 캐릭터, 지금 든 무기를 빛나게. id는 예전 그대로)
    ("weapon_flame", "glow", "타오르는 불꽃", "a flame glow", 30, None),
    ("weapon_frost", "glow", "차가운 얼음", "a frost glow", 30, None),
    ("weapon_shadow", "glow", "보랏빛 그림자", "a shadow glow", 30, None),
    ("weapon_star", "glow", "눈부신 별빛", "a starlight glow", 50, None),
    # 무기 모양 (캐릭터 전용, 레벨 단계 색은 그대로 입힘)
    ("wpn_k_axe", "weapon", "전투 도끼와 네모 방패", "a battle axe", 10, None, "knight"),
    ("wpn_k_hammer", "weapon", "전쟁 망치", "a war hammer", 14, None, "knight"),
    ("wpn_k_lance", "weapon", "기사의 창과 둥근 방패", "a knight's lance", 18, None, "knight"),
    ("wpn_k_greataxe", "weapon", "거인의 큰 도끼", "a great axe", 22, None, "knight"),
    ("wpn_w_wand", "weapon", "요정 마법봉과 펼친 책", "a fairy wand", 10, None, "wizard"),
    ("wpn_w_bone", "weapon", "해골 지팡이", "a bone staff", 14, None, "wizard"),
    ("wpn_w_orb", "weapon", "수정구 지팡이", "a crystal orb staff", 18, None, "wizard"),
    ("wpn_w_moon", "weapon", "초승달 지팡이", "a crescent moon staff", 22, None, "wizard"),
    ("wpn_a_bow", "weapon", "긴 활", "a longbow", 10, None, "archer"),
    ("wpn_a_daggers", "weapon", "쌍단검", "twin daggers", 14, None, "archer"),
    ("wpn_a_axes", "weapon", "쌍도끼", "twin axes", 18, None, "archer"),
    ("wpn_a_spear", "weapon", "사냥꾼의 창", "a hunter's spear", 22, None, "archer"),
    ("wpn_m_blade", "weapon", "해골 칼과 작은 방패", "a bone blade", 10, None, "monster"),
    ("wpn_m_staff", "weapon", "해골 마법 지팡이", "a bone wizard staff", 14, None, "monster"),
    ("wpn_m_greataxe", "weapon", "큰 양날 도끼", "a double-bladed axe", 18, None, "monster"),
    ("wpn_m_scythe", "weapon", "사신의 낫", "a reaper's scythe", 22, None, "monster"),
    ("wpn_r_twin", "weapon", "쌍 광선총", "twin blasters", 10, None, "mech"),
    ("wpn_r_hammer", "weapon", "강철 망치와 방어막", "a steel hammer", 14, None, "mech"),
    ("wpn_r_lance", "weapon", "에너지 창과 방어막", "an energy lance", 18, None, "mech"),
    ("wpn_r_cannon", "weapon", "큰 광선포", "a big laser cannon", 22, None, "mech"),
    # 캐릭터 전용 머리 장식
    ("head_k_horns", "head", "뿔 투구", "a horned helmet", 8, None, "knight"),
    ("head_k_wings", "head", "날개 투구", "a winged helmet", 12, None, "knight"),
    ("head_k_crown", "head", "왕관 투구", "a crowned helmet", 15, None, "knight"),
    ("head_w_hat", "head", "뾰족 모자", "a pointed hat", 8, None, "wizard"),
    ("head_w_starhat", "head", "별 모자", "a starry hat", 12, None, "wizard"),
    ("head_w_halo", "head", "빛의 고리", "a halo of light", 15, None, "wizard"),
    ("head_m_bighorns", "head", "거대한 뿔", "giant horns", 8, None, "monster"),
    ("head_m_crown", "head", "괴물 왕관", "a monster crown", 12, None, "monster"),
    ("head_m_flame", "head", "불꽃 머리", "a flaming head", 15, None, "monster"),
    ("head_a_feather", "head", "깃털 장식", "a feather", 8, None, "archer"),
    ("head_a_leaves", "head", "나뭇잎 관", "a leaf crown", 10, None, "archer"),
    ("head_a_circlet", "head", "황금 머리띠", "a golden circlet", 15, None, "archer"),
    ("head_r_antenna", "head", "빨간 안테나", "a red antenna", 8, None, "mech"),
    ("head_r_halo", "head", "빙글빙글 빛 고리", "twin light rings", 12, None, "mech"),
    ("head_r_crown", "head", "로봇 왕관", "a robot crown", 15, None, "mech"),
]
UNLOCK_KO = {"lv20": "레벨 20 달성 보상", "lv50": "레벨 50 달성 보상", "h100": "누적 100시간 공부 보상", "month": "한 달 목표 달성 보상"}

root = os.path.join(os.path.dirname(__file__), "..")
ITEMS = [t if len(t) == 7 else t + (None,) for t in ITEMS]
out = [{"id": i, "slot": s, "ko": ko, "en": en, "price": p, "unlock": u, "unlockKo": UNLOCK_KO.get(u), "cls": c} for i, s, ko, en, p, u, c in ITEMS]
json.dump(out, open(os.path.join(root, "web", "avatar", "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
q = lambda v: 'null' if v is None else (str(v) if isinstance(v, int) else "'" + v + "'")
vals = ",\n  ".join(f"({q(i)}, {q(s)}, {q(p)}, {q(u)}, {q(c)})" for i, s, ko, en, p, u, c in ITEMS)
sys.stdout.write(f"insert into public.avatar_catalog (id, slot, price, unlock, cls) values\n  {vals}\non conflict (id) do update set slot = excluded.slot, price = excluded.price, unlock = excluded.unlock, cls = excluded.cls;\n")
