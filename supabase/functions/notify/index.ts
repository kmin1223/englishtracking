// 우리 가족 앱: 폰 알림 보내기 (Supabase Edge Function 'notify')
// - { type: 'study' }            → 같은 그룹 멤버들에게 "OO님이 공부를 시작했어요" (한 사람당 30분에 한 번)
// - { type: 'cheer', cheer_id }  → 응원을 받은 사람에게 "OO님이 👏 응원을 보냈어요" + 한마디
// - { type: 'chat', message_id } → 그룹 채팅 새 메시지. 3분 안에 이어진 메시지는 소리 없이, 밤 11시~아침 6시 제외 (대상은 SQL이 고름)
// 알림함: 일정·축구·아침 요약·예배·응원 알림은 notice_inbox에도 남기고, 폰 앱 아이콘에 안 읽은 수를 보여 줘요
// - { type: 'reminder' }         → 매시 정각 예약 작업이 부름. 그 시각으로 설정했고 오늘 아직 공부 안 한 사람에게 저녁 알림 (+ 가족 일정 알림)
// - { type: 'calendar' }         → 10분마다 예약 작업이 부름. 가족 일정 1시간 전 알림, 축구 전날 밤 9시, 아침 7시 요약, 가정 예배 알림
// - { type: 'cal_test' }         → 로그인한 사람 자신에게만 시험 알림 한 번
// 필요한 비밀값(Edge Functions › Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const STICKERS: Record<string, [string, string]> = {
  clap: ['👏', '박수! 정말 잘하고 있어요'],
  fire: ['🔥', '불타오르네요! 계속 가요'],
  muscle: ['💪', '화이팅! 힘내요'],
  star: ['⭐', '최고예요!'],
  heart: ['❤️', '항상 응원해요'],
  together: ['📚', '나도 지금 같이 공부할게요'],
};
const STUDY_GAP_MS = 30 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const pub = Deno.env.get('VAPID_PUBLIC_KEY');
  const priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return json({ error: 'vapid_missing' }, 500);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'https://kmin1223.github.io/englishtracking/', pub, priv);

  const db = createClient(url, service, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));

  // 가족 일정 알림: 예약 작업만 부를 수 있음 (비밀값 확인)
  if (body.type === 'calendar') {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403);
    return json(await calendarWork(db));
  }

  // 저녁 리마인더: 예약 작업만 부를 수 있음 (비밀값 확인)
  if (body.type === 'reminder') {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403);
    await cleanupPhotos(db);
    try { await calendarWork(db); } catch (_e) { /* 10분 작업이 다시 시도 */ }
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const { data: people, error } = await db.rpc('reminder_targets', { p_hour: hour });
    if (error) return json({ error: error.message }, 500);
    let sent = 0;
    for (const p of people ?? []) {
      const name = p.display_name ? `${p.display_name}님, ` : '';
      const payload = p.studied_yesterday
        ? { title: `${name}오늘 영어 공부를 아직 안 했어요`, body: '연속 기록이 끊기기 전에 10분만 해 볼까요? 📚', url: './', tag: 'reminder' }
        : { title: `${name}오늘 영어 공부를 아직 안 했어요`, body: '지금 10분만 시작해 볼까요? 📚', url: './', tag: 'reminder' };
      sent += await pushTo(db, [p.user_id], payload);
    }
    return json({ hour, people: (people ?? []).length, sent });
  }

  // 요청한 사람 확인 (앱의 로그인 토큰)
  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: 'unauthorized' }, 401);

  const { data: me } = await db.from('profiles').select('display_name, last_study_notify, studying_since').eq('id', user.id).maybeSingle();
  const myName = me?.display_name || '멤버';

  let targets: string[] = [];
  let quietTargets: string[] = [];
  let payload: Record<string, string>;

  if (body.type === 'cal_test') {
    targets = [user.id];
    payload = { title: '🔔 가족 일정 알림 시험', body: '이렇게 와요. 일정 1시간 전과 아침 7시 요약, 축구 전날 밤 9시에 받아요.', url: './?tab=cal', tag: 'cal-test' };
  } else if (body.type === 'study') {
    // 실제로 타이머가 돌고 있을 때만, 30분에 한 번
    if (!me?.studying_since) return json({ sent: 0, skipped: 'not_studying' });
    if (me.last_study_notify && Date.now() - Date.parse(me.last_study_notify) < STUDY_GAP_MS) return json({ sent: 0, skipped: 'recent' });
    const { data: mine } = await db.from('group_members').select('group_id').eq('user_id', user.id);
    const gids = (mine ?? []).map((r) => r.group_id);
    if (!gids.length) return json({ sent: 0 });
    const { data: mates } = await db.from('group_members').select('user_id').in('group_id', gids).neq('user_id', user.id);
    const ids = [...new Set((mates ?? []).map((r) => r.user_id))];
    if (ids.length) {
      const { data: profs } = await db.from('profiles').select('id, notify_study, studying_since').in('id', ids);
      // 알림을 끈 사람, 이미 공부 중인 사람은 빼기
      targets = (profs ?? [])
        .filter((p) => p.notify_study !== false && !(p.studying_since && Date.now() - Date.parse(p.studying_since) < 12 * 3600 * 1000))
        .map((p) => p.id);
    }
    await db.from('profiles').update({ last_study_notify: new Date().toISOString() }).eq('id', user.id);
    payload = { title: `${myName}님이 공부를 시작했어요`, body: '같이 공부할래요? 지금 타이머를 켜 보세요.', url: './?tab=group', tag: `study-${user.id}` };
  } else if (body.type === 'cheer') {
    const { data: c } = await db.from('cheers').select('to_user, from_user, kind, created_at, message').eq('id', body.cheer_id).maybeSingle();
    if (!c || c.from_user !== user.id || Date.now() - Date.parse(c.created_at) > 5 * 60 * 1000) return json({ error: 'bad_cheer' }, 400);
    const [emoji, text] = STICKERS[c.kind] ?? ['👏', '응원해요'];
    targets = [c.to_user];
    payload = { title: `${myName}님이 ${emoji} 응원을 보냈어요`, body: c.message ? `“${c.message}”` : text, url: './', tag: 'cheer' };
  } else if (body.type === 'chat') {
    const { data: m } = await db.from('group_messages').select('group_id, user_id, body, created_at, has_image, has_audio, audio_name, has_file, file_name, video_sec').eq('id', body.message_id).maybeSingle();
    if (!m || m.user_id !== user.id || Date.now() - Date.parse(m.created_at) > 2 * 60 * 1000) return json({ error: 'bad_message' }, 400);
    const { data: picked, error } = await db.rpc('chat_notify_targets', { p_group: m.group_id, p_sender: user.id });
    if (error) return json({ error: error.message }, 500);
    // 3분 안에 이어진 메시지는 소리 없이 알림을 바꿔 보여 줘요 (loud가 false)
    const rows = (picked ?? []) as { user_id: string; loud?: boolean }[];
    targets = rows.filter((r) => r.loud !== false).map((r) => r.user_id);
    quietTargets = rows.filter((r) => r.loud === false).map((r) => r.user_id);
    const { data: g } = await db.from('groups').select('name').eq('id', m.group_id).maybeSingle();
    payload = { title: `💬 ${g?.name ?? '그룹 채팅'}`, body: `${myName}: ${m.has_file && m.video_sec != null ? (m.body ? `🎬 ${m.body}` : '🎬 영상을 보냈어요') : m.has_file ? (m.body ? `📎 ${m.body}` : `📎 ${m.file_name || '파일'}`) : m.has_audio ? (m.body ? `🎵 ${m.body}` : `🎵 ${m.audio_name || '음원'}`) : m.has_image ? (m.body ? `📷 ${m.body}` : '📷 사진을 보냈어요') : m.body}`, url: './?tab=group&chat=1', tag: `chat-${m.group_id}` };
  } else {
    return json({ error: 'bad_type' }, 400);
  }

  if (!targets.length && !quietTargets.length) return json({ sent: 0 });
  const loudSent = targets.length ? await pushTo(db, targets, payload, body.type === 'cheer') : 0;
  const quietSent = quietTargets.length ? await pushTo(db, quietTargets, { ...payload, silent: '1' }) : 0;
  return json({ sent: loudSent + quietSent });
});

// 30일 지난 채팅 사진 정리 (매시간 예약 작업 때 함께 실행). 메시지는 남기고 사진만 지움
// deno-lint-ignore no-explicit-any
async function cleanupPhotos(db: any) {
  try {
    const cutoff = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
    // 영상의 미리보기 사진은 여기서 지우지 않고, 영상이 지워질 때(60일) 함께 지워요
    const { data: old } = await db.from('group_messages').select('id, image_path').not('image_path', 'is', null).is('video_sec', null).lt('created_at', cutoff).limit(500);
    if (old && old.length) {
    await db.storage.from('chat-photos').remove(old.map((o: { image_path: string }) => o.image_path));
    await db.from('group_messages').update({ image_path: null }).in('id', old.map((o: { id: string }) => o.id));
    }
  } catch (_e) { /* 다음 시간에 다시 시도 */ }
  // 60일 지난 채팅 음원도 같은 방식으로 정리
  try {
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
    const { data: old } = await db.from('group_messages').select('id, audio_path').not('audio_path', 'is', null).lt('created_at', cutoff).limit(500);
    if (old && old.length) {
    await db.storage.from('chat-audio').remove(old.map((o: { audio_path: string }) => o.audio_path));
    await db.from('group_messages').update({ audio_path: null }).in('id', old.map((o: { id: string }) => o.id));
    }
  } catch (_e) { /* 다음 시간에 다시 시도 */ }
  // 60일 지난 채팅 파일(문서·PDF)도 같은 방식으로 정리
  try {
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
    const { data: old } = await db.from('group_messages').select('id, file_path, image_path, video_sec').not('file_path', 'is', null).lt('created_at', cutoff).limit(500);
    if (old && old.length) {
    await db.storage.from('chat-files').remove(old.map((o: { file_path: string }) => o.file_path));
    // 영상이면 미리보기 사진도 함께 지워요
    const posters = old.filter((o: { video_sec: number | null; image_path: string | null }) => o.video_sec != null && o.image_path).map((o: { image_path: string }) => o.image_path);
    if (posters.length) await db.storage.from('chat-photos').remove(posters);
    await db.from('group_messages').update({ file_path: null }).in('id', old.map((o: { id: string }) => o.id));
    if (posters.length) await db.from('group_messages').update({ image_path: null }).in('id', old.filter((o: { video_sec: number | null }) => o.video_sec != null).map((o: { id: string }) => o.id));
    }
  } catch (_e) { /* 다음 시간에 다시 시도 */ }
  // 지워지기 7일 전 영상은 가족에게 한 번 알려요 (낮 9시~밤 9시, 영상마다 한 번)
  try {
    const hour = new Date(Date.now() + 9 * 3600 * 1000).getUTCHours();
    if (hour < 9 || hour >= 21) return;
    const from = new Date(Date.now() - 55 * 86400 * 1000).toISOString(), to = new Date(Date.now() - 53 * 86400 * 1000).toISOString();
    const { data: soon } = await db.from('group_messages').select('id, group_id').not('video_sec', 'is', null).not('file_path', 'is', null).gt('created_at', from).lt('created_at', to).limit(200);
    const byGroup = new Map<string, number>();
    for (const v of (soon ?? []) as { id: string; group_id: string }[]) { if (await claim(db, `video-exp-${v.id}`)) byGroup.set(v.group_id, (byGroup.get(v.group_id) || 0) + 1); }
    for (const [gid, n] of byGroup) {
      const { data: mem } = await db.from('group_members').select('user_id').eq('group_id', gid);
      const ids = (mem ?? []).map((x: { user_id: string }) => x.user_id);
      if (ids.length) await pushTo(db, ids, { title: `🎬 채팅 영상 ${n}개가 일주일 뒤 지워져요`, body: '간직하고 싶은 영상은 채팅에서 열어 저장해 두세요.', url: './?tab=group&chat=1', tag: `videoexp-${gid}` }, true);
    }
  } catch (_e) { /* 다음 시간에 다시 시도 */ }
}

// 사람들의 알림 켠 기기 모두에 보내기
// deno-lint-ignore no-explicit-any
// inbox가 true면 알림함에도 남기고(기기가 없어도), 폰 아이콘에 안 읽은 수(badge)를 함께 보내요
async function pushTo(db: any, userIds: string[], payload: Record<string, string>, inbox = false): Promise<number> {
  const ids = [...new Set(userIds)];
  const badge = new Map<string, number>();
  if (inbox && ids.length) {
    try {
      await db.from('notice_inbox').insert(ids.map((u) => ({ user_id: u, kind: String(payload.tag || '').split('-')[0] || null, title: payload.title, body: payload.body || null, url: payload.url || null })));
      const { data: un } = await db.from('notice_inbox').select('user_id').in('user_id', ids).is('read_at', null);
      for (const r of (un ?? []) as { user_id: string }[]) badge.set(r.user_id, (badge.get(r.user_id) || 0) + 1);
    } catch (_e) { /* 알림함이 없어도 폰 알림은 보내요 */ }
  }
  const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').in('user_id', ids);
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s: { endpoint: string; p256dh: string; auth: string; user_id: string }) => {
    try {
      const p = badge.has(s.user_id) ? { ...payload, badge: String(badge.get(s.user_id)) } : payload;
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 3600 });
      sent++;
    } catch (e) {
      // 폰에서 알림을 끄거나 앱을 지운 경우: 구독 정보 정리
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
    }
  }));
  return sent;
}

/* ---------- 가족 일정 알림 ---------- */
const KST = 9 * 3600 * 1000;
const HOUR = 3600 * 1000;
// 한국 날짜 'YYYY-MM-DD' 의 0시 (UTC 시각)
const kstDayStart = (ms: number) => { const k = new Date(ms + KST); return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - KST; };
const kstYmd = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
const kstHm = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(11, 16);
// 앱과 같은 방식: 세 글자 한글 이름이면 뒤 두 글자(이경민 → 경민)
const givenName = (n: string) => { const t = String(n || '').trim(); return /^[가-힣]{3}$/.test(t) ? t.slice(1) : t; };
// 쉼표·줄바꿈 등 알림에 어울리지 않는 글자 정리
const clip = (t: string, n: number) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const wearOf = (note: string | null) => { const l = (note || '').split('\n').find((x) => x.includes('👕')); return l ? l.replace(/^.*?👕\s*/, '').replace(/^복장\s*:\s*/, '').trim() : ''; };

type Member = { id: string; name: string; alert: boolean; brief: boolean; unassigned: boolean };
type Ev = { id: string; group_id: string; title: string; starts_at: string; ends_at: string | null; all_day: boolean; place: string | null; note: string | null; who: string[] | null; kind: string; source: string };

export function whoOf(ev: Ev, members: Member[]): string[] {
  if (ev.who && ev.who.length) return ev.who;
  if (ev.source !== 'gcal') return [];
  return members.filter((m) => { const g = givenName(m.name); return g.length >= 2 && (ev.title || '').includes(g); }).map((m) => m.id);
}

// deno-lint-ignore no-explicit-any
async function membersOf(db: any, cache: Map<string, Member[]>, gid: string): Promise<Member[]> {
  if (cache.has(gid)) return cache.get(gid)!;
  const { data: gm } = await db.from('group_members').select('user_id, joined_at').eq('group_id', gid).order('joined_at');
  const ids = (gm ?? []).map((r: { user_id: string }) => r.user_id);
  const { data: profs } = ids.length ? await db.from('profiles').select('*').in('id', ids) : { data: [] };
  const byId = new Map((profs ?? []).map((p: Record<string, unknown>) => [p.id as string, p]));
  const list = ids.map((id: string) => { const p = (byId.get(id) ?? {}) as Record<string, unknown>; return { id, name: String(p.display_name || ''), alert: p.cal_alert !== false, brief: p.cal_brief !== false, unassigned: p.cal_unassigned === true }; });
  cache.set(gid, list);
  return list;
}

// 같은 알림은 한 번만: 기록을 먼저 넣어 보고, 이미 있으면 건너뜀
// deno-lint-ignore no-explicit-any
async function claim(db: any, key: string): Promise<boolean> {
  const { error } = await db.from('family_alert_log').insert({ key });
  return !error;
}

const EV_COLS = 'id, group_id, title, starts_at, ends_at, all_day, place, note, who, kind, source';

// deno-lint-ignore no-explicit-any
export async function calendarWork(db: any, nowMs = Date.now()) {
  const hour = new Date(nowMs + KST).getUTCHours();
  const out: { hour: number; events: number; kit: number; brief: number; sent: number; worship?: number } = { hour, events: 0, kit: 0, brief: 0, sent: 0 };
  const cache = new Map<string, Member[]>();
  await db.from('family_alert_log').delete().lt('sent_at', new Date(nowMs - 3 * 86400 * 1000).toISOString());

  // 1) 1시간 안에 시작하는 일정 → 그 일정의 사람에게 (밤 11시~아침 6시는 보내지 않음)
  //    사람이 없는 축구 일정은 가족 모두에게, 사람이 없는 다른 일정은 '이름 없는 일정도 받기'를 켠 사람에게
  if (hour >= 6 && hour < 23) {
    const { data: soon } = await db.from('family_events').select(EV_COLS).eq('deleted', false).eq('all_day', false)
      .gt('starts_at', new Date(nowMs).toISOString()).lte('starts_at', new Date(nowMs + HOUR).toISOString());
    for (const ev of (soon ?? []) as Ev[]) {
      const members = await membersOf(db, cache, ev.group_id);
      const who = whoOf(ev, members);
      const targets = members.filter((m) => m.alert && (who.length ? who.includes(m.id) : ev.kind === 'soccer' || m.unassigned)).map((m) => m.id);
      if (!targets.length) continue;
      if (!(await claim(db, `ev:${ev.id}:${ev.starts_at}`))) continue;
      const mins = Math.max(1, Math.round((Date.parse(ev.starts_at) - nowMs) / 60000));
      const names = members.filter((m) => who.includes(m.id)).map((m) => givenName(m.name)).filter(Boolean).join('·');
      out.events++;
      out.sent += await pushTo(db, targets, {
        title: `⏰ ${kstHm(ev.starts_at)} ${ev.kind === 'soccer' ? '⚽ ' : ''}${clip(ev.title, 40)}`,
        body: [`${mins}분 뒤에 시작해요`, names, ev.place ? `📍 ${clip(ev.place, 40)}` : ''].filter(Boolean).join(' · '),
        url: './?tab=cal', tag: `ev-${ev.id}`,
      }, true);
    }
  }

  // 2) 밤 9시: 내일 축구 시간·장소·복장 → 가족 모두
  if (hour === 21) {
    const from = kstDayStart(nowMs) + 24 * HOUR, to = from + 24 * HOUR, day = kstYmd(from);
    const { data: kicks } = await db.from('family_events').select(EV_COLS).eq('deleted', false).eq('kind', 'soccer')
      .gte('starts_at', new Date(from).toISOString()).lt('starts_at', new Date(to).toISOString()).order('starts_at');
    const byGroup = new Map<string, Ev[]>();
    for (const ev of (kicks ?? []) as Ev[]) byGroup.set(ev.group_id, [...(byGroup.get(ev.group_id) ?? []), ev]);
    for (const [gid, evs] of byGroup) {
      const members = await membersOf(db, cache, gid);
      const targets = members.filter((m) => m.alert).map((m) => m.id);
      if (!targets.length || !(await claim(db, `kit:${gid}:${day}`))) continue;
      const ev = evs[0], wear = evs.map((e) => wearOf(e.note)).find(Boolean);
      out.kit++;
      out.sent += await pushTo(db, targets, {
        title: `⚽ 내일 ${ev.all_day ? '' : kstHm(ev.starts_at) + ' '}${clip(ev.title.replace(/^\[온새미로\]\s*/, ''), 30)}`,
        body: [wear ? `👕 ${clip(wear, 60)}` : '', ev.place ? `📍 ${clip(ev.place, 40)}` : ''].filter(Boolean).join(' · ') || '내일 축구가 있어요. 준비물을 챙겨 주세요.',
        url: './?tab=cal', tag: `kit-${day}`,
      }, true);
    }
  }

  // 3) 아침 7시: 오늘 가족 일정 요약 → 가족 모두
  if (hour === 7) {
    const from = kstDayStart(nowMs), to = from + 24 * HOUR, day = kstYmd(from);
    const fromIso = new Date(from).toISOString();
    const { data: today } = await db.from('family_events').select(EV_COLS).eq('deleted', false)
      .lt('starts_at', new Date(to).toISOString())
      .or(`ends_at.gt.${fromIso},and(ends_at.is.null,starts_at.gte.${fromIso})`).order('starts_at');
    const byGroup = new Map<string, Ev[]>();
    for (const ev of (today ?? []) as Ev[]) byGroup.set(ev.group_id, [...(byGroup.get(ev.group_id) ?? []), ev]);
    for (const [gid, evs] of byGroup) {
      const members = await membersOf(db, cache, gid);
      const targets = members.filter((m) => m.brief).map((m) => m.id);
      if (!targets.length || !(await claim(db, `brief:${gid}:${day}`))) continue;
      const line = (ev: Ev) => {
        const t = ev.all_day || Date.parse(ev.starts_at) < from ? '종일' : kstHm(ev.starts_at);
        const names = whoOf(ev, members).map((id) => givenName(members.find((m) => m.id === id)?.name || '')).filter(Boolean);
        return `${t} ${ev.kind === 'soccer' ? '⚽ ' : ''}${clip(ev.title, 24)}${names.length && !names.some((n) => ev.title.includes(n)) ? ` (${names.join('·')})` : ''}`;
      };
      const shown = evs.slice(0, 5).map(line);
      if (evs.length > 5) shown.push(`외 ${evs.length - 5}개`);
      out.brief++;
      out.sent += await pushTo(db, targets, { title: `📅 오늘 가족 일정 ${evs.length}개`, body: shown.join('\n'), url: './?tab=cal', tag: `brief-${day}` }, true);
    }
  }
  // 4) 주 1회 가정 예배: 정한 요일·시각 5~15분 전에 가족 모두에게 (10분마다 도는 작업 중 한 번)
  const wd = new Date(nowMs + KST).getUTCDay();
  const { data: ws } = await db.from('family_worship').select('group_id, weekday, at_time, alert').eq('alert', true).eq('weekday', wd);
  for (const w of (ws ?? []) as { group_id: string; weekday: number; at_time: string; alert: boolean }[]) {
    const [hh, mm] = String(w.at_time).split(':').map(Number);
    const at = kstDayStart(nowMs) + (hh * 60 + mm) * 60000;
    if (nowMs < at - 15 * 60000 || nowMs >= at - 4 * 60000) continue;
    const members = await membersOf(db, cache, w.group_id);
    const targets = members.filter((m) => m.alert).map((m) => m.id);
    const day = kstYmd(nowMs);
    if (!targets.length || !(await claim(db, `worship:${w.group_id}:${day}`))) continue;
    const { count } = await db.from('family_prayers').select('id', { count: 'exact', head: true })
      .eq('group_id', w.group_id).is('answered_at', null).gt('created_at', new Date(nowMs - 120 * 86400000).toISOString());
    const hm = `${hh < 12 ? '오전' : hh < 18 ? '오후' : '저녁'} ${hh % 12 || 12}:${String(mm).padStart(2, '0')}`;
    out.worship = (out.worship || 0) + 1;
    out.sent += await pushTo(db, targets, {
      title: '🙏 곧 가정 예배 시간이에요',
      body: `오늘 ${hm}에 함께 모여요${count ? ` · 기도 제목 ${count}개` : ''}`,
      url: './?qt=worship', tag: `worship-${day}`,
    }, true);
  }
  return out;
}
