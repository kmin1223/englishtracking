-- 그림 퍼즐 종류 추가: 동물 도감 (진짜 동물 100마리, 자유 이용 사진)
-- 여러 번 실행해도 안전합니다.
insert into public.puzzle_themes (id, name, emoji, size) values ('animal', '동물 도감', '🐾', 100)
on conflict (id) do update set name = excluded.name, emoji = excluded.emoji, size = excluded.size;
