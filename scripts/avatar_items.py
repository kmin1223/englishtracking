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
    ("cape_crimson", "cape", "진홍 망토", "a crimson cape", 5, None),
    ("cape_royal", "cape", "왕실 망토", "a royal blue cape", 5, None),
    ("cape_emerald", "cape", "에메랄드 망토", "an emerald cape", 5, None),
    ("cape_violet", "cape", "보랏빛 망토", "a violet cape", 6, None),
    ("cape_shadow", "cape", "그림자 망토", "a shadow cape", 7, None),
    ("cape_gold", "cape", "황금 망토", "a golden cape", None, "lv20"),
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
    # 무기 장식 (모든 캐릭터, 레벨에 따른 무기 모양은 그대로)
    ("weapon_flame", "weapon", "불꽃의 무기", "a flame weapon", 30, None),
    ("weapon_frost", "weapon", "얼음의 무기", "a frost weapon", 30, None),
    ("weapon_shadow", "weapon", "그림자의 무기", "a shadow weapon", 30, None),
    ("weapon_star", "weapon", "별빛의 무기", "a starlight weapon", 50, None),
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
]
UNLOCK_KO = {"lv20": "레벨 20 달성 보상", "lv50": "레벨 50 달성 보상", "h100": "누적 100시간 공부 보상", "month": "한 달 목표 달성 보상"}

root = os.path.join(os.path.dirname(__file__), "..")
ITEMS = [t if len(t) == 7 else t + (None,) for t in ITEMS]
out = [{"id": i, "slot": s, "ko": ko, "en": en, "price": p, "unlock": u, "unlockKo": UNLOCK_KO.get(u), "cls": c} for i, s, ko, en, p, u, c in ITEMS]
json.dump(out, open(os.path.join(root, "web", "avatar", "items.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
q = lambda v: 'null' if v is None else (str(v) if isinstance(v, int) else "'" + v + "'")
vals = ",\n  ".join(f"({q(i)}, {q(s)}, {q(p)}, {q(u)}, {q(c)})" for i, s, ko, en, p, u, c in ITEMS)
sys.stdout.write(f"insert into public.avatar_catalog (id, slot, price, unlock, cls) values\n  {vals}\non conflict (id) do update set slot = excluded.slot, price = excluded.price, unlock = excluded.unlock, cls = excluded.cls;\n")
