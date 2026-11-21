-- 영어 공부 타이머: 스터디 그룹 (3단계)
-- schema.sql 을 실행한 프로젝트에서, 이 파일을 SQL Editor 에 통째로 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다.

-- 1) 프로필에 '공부 중' 표시와 시작일 추가
alter table public.profiles add column if not exists studying_since timestamptz;  -- 타이머가 돌아가는 동안만 값이 있음
alter table public.profiles add column if not exists started_on date;             -- 첫 목표를 정한 날 (첫 달 목표 계산용)
alter table public.profiles add column if not exists status_message text;         -- 상태 메시지 (30자 이내, 그룹 멤버에게 보임)

-- 공부 종류별 규칙 (서버가 저장할 때마다 확인)
--  · 소리내어 읽기, 아빠랑 공부: 20분마다 보너스 10분 (타이머 기록과 방장이 고치거나 추가한 기록만)
--  · 하루(한국 시간) 제한: 듀오링고 30분, 그레이프시드 45분
--  · 방장이 고치거나 추가한 기록(edited_by 있음)은 하루 제한에서 뺌
alter table public.study_sessions add column if not exists bonus_sec integer not null default 0;
-- 방장이 고친 기록 표시 (owner-edit.sql 에도 있음. 이 파일을 먼저 실행해도 되게)
alter table public.study_sessions add column if not exists edited_by uuid references auth.users (id) on delete set null;
alter table public.study_sessions add column if not exists edited_at timestamptz;
create or replace function public.apply_session_bonus()
returns trigger
language plpgsql
as $$
declare
  used int;
begin
  new.bonus_sec := case when new.tag in ('소리내어 읽기', '아빠랑 공부', '소리내어 책읽기')
                             and (new.source = 'timer' or new.edited_by is not null)
                        then (new.duration_sec / 1200) * 600 else 0 end;
  if new.edited_by is null and new.tag in ('듀오링고', '그레이프시드') then
    select coalesce(sum(s.duration_sec), 0) into used
    from public.study_sessions s
    where s.user_id = new.user_id and s.tag = new.tag and s.id <> new.id
      and (s.started_at at time zone 'Asia/Seoul')::date = (new.started_at at time zone 'Asia/Seoul')::date;
    if used + new.duration_sec > (case new.tag when '그레이프시드' then 2700 else 1800 end) + 30 then
      raise exception 'daily_limit';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists study_sessions_bonus on public.study_sessions;
create trigger study_sessions_bonus
  before insert or update on public.study_sessions
  for each row execute function public.apply_session_bonus();

-- 예전 이름 '소리내어 책읽기' 기록을 '소리내어 읽기'로 바꾸기 (시간·보너스는 그대로)
alter table public.study_sessions disable trigger study_sessions_bonus;
update public.study_sessions set tag = '소리내어 읽기' where tag = '소리내어 책읽기';
alter table public.study_sessions enable trigger study_sessions_bonus;

-- 보너스 다시 계산: 서버 규칙이 바뀌기 전에 저장돼 보너스가 빠진 소리내어 읽기·아빠랑 공부 기록
update public.study_sessions set duration_sec = duration_sec
where tag in ('소리내어 읽기', '아빠랑 공부')
  and (source = 'timer' or edited_by is not null)
  and bonus_sec <> (duration_sec / 1200) * 600;

-- 상태 메시지: 30자 이내, 흔한 욕설 금지
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_status_len') then
    alter table public.profiles add constraint profiles_status_len check (status_message is null or char_length(status_message) <= 30);
  end if;
end $$;

create or replace function public.is_bad_message(p_text text)
returns boolean
language sql immutable
as $$
  select regexp_replace(lower(coalesce(p_text, '')), '[^가-힣ㄱ-ㅎㅏ-ㅣa-z]', '', 'g')
         ~ '(시발|씨발|씨빨|시빨|씨바|시바|ㅅㅂ|ㅆㅂ|ㅅㅃ|병신|븅신|ㅂㅅ|개새|새끼|ㅅㄲ|지랄|ㅈㄹ|존나|졸라|ㅈㄴ|좆|썅|꺼져|닥쳐|엿먹|등신|애미|애비|느금|fuck|shit|bitch|asshole)';
$$;

create or replace function public.check_profile_text()
returns trigger
language plpgsql
as $$
begin
  -- 가입할 때(Google 이름으로 자동 생성)는 막지 않고, 앱에서 고칠 때만 검사
  if auth.uid() is null then return new; end if;
  if public.is_bad_message(new.status_message) or public.is_bad_message(new.display_name) then
    raise exception 'bad_message';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_text_check on public.profiles;
create trigger profiles_text_check
  before insert or update of status_message, display_name on public.profiles
  for each row execute function public.check_profile_text();

-- 2) 그룹과 멤버
create table if not exists public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 30),
  invite_code  text not null unique,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);

-- 3) 행 단위 보안: 내가 속한 그룹과 그 멤버 목록만 읽기.
--    만들기·참여·나가기는 아래 함수로만 합니다(직접 쓰기 정책 없음).
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;

create or replace function public.my_group_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$ select group_id from public.group_members where user_id = auth.uid() $$;

drop policy if exists "member reads group" on public.groups;
create policy "member reads group" on public.groups
  for select using (id in (select public.my_group_ids()));

drop policy if exists "member reads members" on public.group_members;
create policy "member reads members" on public.group_members
  for select using (group_id in (select public.my_group_ids()));

-- 4) 초대 코드: 헷갈리는 글자(0 O 1 I)를 뺀 8자리
create or replace function public.gen_invite_code()
returns text
language plpgsql security definer set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from public.groups where invite_code = code);
  end loop;
  return code;
end;
$$;

-- 5) 그룹 만들기: 만든 사람이 방장
create or replace function public.create_group(p_name text)
returns public.groups
language plpgsql security definer set search_path = public
as $$
declare
  g public.groups;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from public.group_members where user_id = auth.uid()) >= 10 then
    raise exception 'too_many_groups';
  end if;
  insert into public.groups (name, invite_code, created_by)
  values (btrim(p_name), public.gen_invite_code(), auth.uid())
  returning * into g;
  insert into public.group_members (group_id, user_id, role) values (g.id, auth.uid(), 'owner');
  return g;
end;
$$;

-- 6) 초대 코드로 그룹 이름 미리 보기 (참여 전 확인용)
create or replace function public.peek_invite(p_code text)
returns table (group_id uuid, name text, member_count int, already_member boolean)
language sql stable security definer set search_path = public
as $$
  select g.id, g.name,
         (select count(*)::int from public.group_members m where m.group_id = g.id),
         exists (select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid())
  from public.groups g
  where auth.uid() is not null and g.invite_code = upper(btrim(p_code));
$$;

-- 7) 초대 코드로 참여 (그룹당 최대 30명, 한 사람당 최대 10개 그룹)
create or replace function public.join_group(p_code text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  gid uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into gid from public.groups where invite_code = upper(btrim(p_code));
  if gid is null then raise exception 'invalid_code'; end if;
  if exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid()) then
    return gid;
  end if;
  if (select count(*) from public.group_members where group_id = gid) >= 30 then
    raise exception 'group_full';
  end if;
  if (select count(*) from public.group_members where user_id = auth.uid()) >= 10 then
    raise exception 'too_many_groups';
  end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid());
  return gid;
end;
$$;

-- 8) 나가기: 방장이 나가면 가장 먼저 들어온 멤버가 방장, 아무도 없으면 그룹 삭제
create or replace function public.leave_group(p_group uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  was_owner boolean;
  next_user uuid;
begin
  delete from public.group_members
  where group_id = p_group and user_id = auth.uid()
  returning role = 'owner' into was_owner;
  if was_owner is null then return; end if;
  select user_id into next_user from public.group_members
  where group_id = p_group order by joined_at limit 1;
  if next_user is null then
    delete from public.groups where id = p_group;
  elsif was_owner then
    update public.group_members set role = 'owner' where group_id = p_group and user_id = next_user;
  end if;
end;
$$;

-- 9) 그룹 현황: 멤버별 이번 달·오늘 공부 시간과 목표.
--    다른 멤버의 개별 기록은 내보내지 않고 합계만 돌려줍니다.
--    p_month: 이번 달 1일, p_month_from/to · p_today_from: 사용자 시간대 기준 경계
drop function if exists public.group_board(uuid, date, timestamptz, timestamptz, timestamptz);
create or replace function public.group_board(
  p_group uuid, p_month date,
  p_month_from timestamptz, p_month_to timestamptz, p_today_from timestamptz
)
returns table (
  user_id uuid, display_name text, is_me boolean, role text,
  studying_since timestamptz, month_sec bigint, today_sec bigint,
  goal_hours numeric, goal_sec numeric, status_message text
)
language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare
  dim int := extract(day from (date_trunc('month', p_month) + interval '1 month' - interval '1 day'));
begin
  if not exists (select 1 from public.group_members gm where gm.group_id = p_group and gm.user_id = auth.uid()) then
    raise exception 'not_member';
  end if;
  return query
  with mem as (
    select gm.user_id, gm.role, gm.joined_at from public.group_members gm where gm.group_id = p_group
  ), g as (
    select mem.user_id,
      coalesce(
        (select x.monthly_hours from public.goals x where x.user_id = mem.user_id and x.effective_month <= p_month order by x.effective_month desc limit 1),
        (select x.monthly_hours from public.goals x where x.user_id = mem.user_id order by x.effective_month asc limit 1),
        100
      ) as hours
    from mem
  )
  select mem.user_id,
         p.display_name,
         mem.user_id = auth.uid(),
         mem.role,
         case when p.studying_since > now() - interval '12 hours' then p.studying_since end,
         coalesce((select sum(s.duration_sec + s.bonus_sec) from public.study_sessions s
                   where s.user_id = mem.user_id and s.started_at >= p_month_from and s.started_at < p_month_to), 0)::bigint,
         coalesce((select sum(s.duration_sec + s.bonus_sec) from public.study_sessions s
                   where s.user_id = mem.user_id and s.started_at >= p_today_from and s.started_at < p_month_to), 0)::bigint,
         g.hours,
         g.hours * 3600 / dim * (dim - (
           case when p.started_on >= p_month and p.started_on < (p_month + interval '1 month')::date
                then extract(day from p.started_on)::int - 1 else 0 end)),
         p.status_message
  from mem
  join g on g.user_id = mem.user_id
  left join public.profiles p on p.id = mem.user_id
  order by mem.joined_at;
end;
$$;

-- 10) 함수 실행 권한: 로그인한 사용자만
revoke execute on function public.my_group_ids()              from public, anon;
revoke execute on function public.gen_invite_code()           from public, anon, authenticated;
revoke execute on function public.create_group(text)          from public, anon;
revoke execute on function public.peek_invite(text)           from public, anon;
revoke execute on function public.join_group(text)            from public, anon;
revoke execute on function public.leave_group(uuid)           from public, anon;
revoke execute on function public.group_board(uuid, date, timestamptz, timestamptz, timestamptz) from public, anon;
grant  execute on function public.my_group_ids()              to authenticated;
grant  execute on function public.create_group(text)          to authenticated;
grant  execute on function public.peek_invite(text)           to authenticated;
grant  execute on function public.join_group(text)            to authenticated;
grant  execute on function public.leave_group(uuid)           to authenticated;
grant  execute on function public.group_board(uuid, date, timestamptz, timestamptz, timestamptz) to authenticated;
