-- 하이클래스 학교 알림 (2026-12-22)
--  * 서버 함수(hiclass)가 매일 저녁 8시에 '내 소식'(가정통신문·공지)을 읽어 와 여기에 넣어요.
--  * 가족은 school_notices_list 함수로만 읽어요. 앱이 직접 쓰지는 않아요.
--  * 각자 설정에서 새 학교 알림 푸시를 끌 수 있어요(school_alert).
alter table public.hiclass_auth add column if not exists group_id uuid references public.groups (id) on delete set null;
update public.hiclass_auth a set group_id = g.id
  from (select e.group_id as id from public.family_events e group by e.group_id order by count(*) desc limit 1) g
  where a.id = 1 and a.group_id is null;
insert into public.hiclass_auth (id, group_id)
  select 1, (select e.group_id from public.family_events e group by e.group_id order by count(*) desc limit 1)
  where not exists (select 1 from public.hiclass_auth where id = 1);

alter table public.profiles add column if not exists school_alert boolean default true;

create table if not exists public.school_notices (
  id         text primary key,                 -- 하이클래스 글 번호
  group_id   uuid not null references public.groups (id) on delete cascade,
  kind       text not null default '공지',      -- 가정통신문 / 공지
  title      text not null default '' check (char_length(title) <= 300),
  source     text not null default '' check (char_length(source) <= 120),  -- 학교 이름이나 반 이름
  students   text not null default '' check (char_length(students) <= 120),
  posted     timestamptz not null,
  body       text not null default '' check (char_length(body) <= 20000),
  fetched_at timestamptz not null default now()
);
create index if not exists school_notices_group_posted on public.school_notices (group_id, posted desc);
alter table public.school_notices enable row level security;
revoke all on public.school_notices from public, anon, authenticated;

create or replace function public.school_notices_list(p_group uuid, p_limit int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; st jsonb;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not public.cal_is_member(p_group) then raise exception 'not_member'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'source', n.source,
           'students', n.students, 'posted', n.posted, 'body', n.body) order by n.posted desc), '[]'::jsonb)
    into r
    from (select * from public.school_notices where group_id = p_group order by posted desc limit least(greatest(coalesce(p_limit, 30), 1), 60)) n;
  select jsonb_build_object('last_ok', a.last_ok, 'broken', a.last_error is not null and a.last_error like 'expired%')
    into st from public.hiclass_auth a where a.id = 1 and a.group_id = p_group;
  return jsonb_build_object('list', r, 'status', coalesce(st, jsonb_build_object('off', true)));
end;
$$;
revoke execute on function public.school_notices_list(uuid, int) from public, anon;
grant execute on function public.school_notices_list(uuid, int) to authenticated;

-- 매일 저녁 8시(한국 시각) = 11:00 UTC. 기존 알림 예약 작업의 내용을 DB 안에서만 복사해서 비밀값이 저장소에 남지 않게 해요.
do $$
declare c text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and not exists (select 1 from cron.job where jobname = 'hiclass-daily') then
    select command into c from cron.job where jobname = 'english-timer-reminder';
    if c is null then
      select command into c from cron.job where command ilike '%notify%' and command ilike '%reminder%' order by jobid limit 1;
    end if;
    if c is not null then
      c := replace(replace(c, '/functions/v1/notify', '/functions/v1/hiclass'), '"type":"reminder"', '"type":"daily"');
      c := replace(c, 'timeout_milliseconds := 30000', 'timeout_milliseconds := 60000');
      perform cron.schedule('hiclass-daily', '0 11 * * *', c);
    end if;
  end if;
exception when others then
  raise notice 'hiclass-daily schedule skipped';
end $$;
