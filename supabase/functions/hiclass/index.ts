// 하이클래스 '내 소식' 가져오기 (읽기만 해요)
//  * Min이 넣은 로그인 토큰(HICLASS_REFRESH_TOKEN)으로 새 출입 토큰을 받아요.
//  * 하이클래스가 새 refreshToken을 주면 비공개 표(hiclass_auth)에 바로 바꿔 저장하고, 다음부터는 그걸 써요.
//  * daily(아침 7시~밤 10시 반, 30분마다): 새 글을 school_notices에 넣고, 새 글이 있으면 그때 가족에게 알림을 보내요.
//    토큰이 끊기면 그룹 주인(경민)에게만 하루 한 번 알려요.
//  * test: 가져올 수 있는지와 개수·필드 이름만 돌려줘요.
// 필요한 비밀값(Edge Functions › Secrets): HICLASS_REFRESH_TOKEN, CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const AUTH = 'https://oauth2client.hiclass.net';
const API = 'https://api.hiclass.net';
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function db() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}

async function saveAuth(patch: Record<string, unknown>) {
  await db().from('hiclass_auth').upsert({ id: 1, updated_at: new Date().toISOString(), ...patch });
}

// 출입 토큰 받기. 실패하면 이유만 돌려줘요(토큰 값은 어디에도 남기지 않아요).
function jwtExp(tok: string): number {
  try { const p = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return Number(p.exp) * 1000 || 0; } catch { return 0; }
}
// 출입 토큰은 하루쯤 쓸 수 있어서, 아직 넉넉하면 저장해 둔 것을 다시 써요(30분마다 확인해도 토큰 교환은 하루 한 번쯤)
async function getIdToken(force = false): Promise<{ ok: true; idToken: string; rotated: boolean; source: string } | { ok: false; why: string; status?: number }> {
  const { data } = await db().from('hiclass_auth').select('refresh_token, id_token, id_expires').eq('id', 1).maybeSingle();
  if (!force && data?.id_token && data?.id_expires && Date.parse(data.id_expires) > Date.now() + 15 * 60000) {
    return { ok: true, idToken: data.id_token as string, rotated: false, source: 'cached' };
  }
  const stored = data?.refresh_token as string | undefined;
  const envTok = Deno.env.get('HICLASS_REFRESH_TOKEN') || '';
  const tries = [stored && { tok: stored, source: 'db' }, envTok && envTok !== stored && { tok: envTok, source: 'secret' }].filter(Boolean) as { tok: string; source: string }[];
  if (!tries.length) return { ok: false, why: 'no-token' };
  let last = { why: 'unknown', status: 0 };
  for (const t of tries) {
    let r: Response;
    try {
      r = await fetch(`${AUTH}/oauth/token`, { method: 'POST', headers: { Authorization: `Bearer ${t.tok}`, 'User-Agent': UA, Accept: 'application/json' } });
    } catch (_) { last = { why: 'network', status: 0 }; continue; }
    if (!r.ok) { last = { why: r.status >= 400 && r.status < 500 ? 'expired' : 'server', status: r.status }; continue; }
    const j = await r.json().catch(() => null) as { idToken?: string; refreshToken?: string; expiresAt?: string | number } | null;
    if (!j?.idToken) { last = { why: 'no-idtoken', status: r.status }; continue; }
    const next = j.refreshToken || t.tok;
    const exp = (j.expiresAt ? new Date(j.expiresAt).getTime() : 0) || jwtExp(j.idToken) || Date.now() + 6 * 3600000;
    await saveAuth({ refresh_token: next, id_token: j.idToken, id_expires: new Date(Math.min(exp, Date.now() + 26 * 3600000)).toISOString(), last_ok: new Date().toISOString(), last_error: null });
    return { ok: true, idToken: j.idToken, rotated: !!j.refreshToken && j.refreshToken !== t.tok, source: t.source };
  }
  await saveAuth({ last_error: `${last.why}:${last.status}` }).catch(() => {});
  return { ok: false, ...last };
}

async function api(idToken: string, method: string, path: string) {
  const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${idToken}`, 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

const keysOf = (o: unknown) => (o && typeof o === 'object' ? Object.keys(o as object).slice(0, 40) : []);

async function test() {
  const t = await getIdToken();
  if (!t.ok) return { ok: false, step: 'token', ...t };
  const main = await api(t.idToken, 'GET', '/v5/sectionMain/PARENTS/WEB');
  const emb = main.body?._embedded ?? {};
  const embArr = (Object.values(emb).find((v) => Array.isArray(v)) as any[] | undefined) ?? (Object.keys(emb).every((k) => /^\d+$/.test(k)) ? Object.values(emb) : undefined);
  const secs: any[] = Array.isArray(main.body) ? main.body : (main.body?.sections ?? main.body?.content ?? embArr ?? []);
  const summary = (secs || []).map((s: any) => ({ sectionId: s?.sectionId, type: s?.sectionType ?? s?.type, title: s?.title ?? s?.sectionName ?? s?.name, n: Array.isArray(s?.contents) ? s.contents.length : null, keys: keysOf(s).slice(0, 15) }));
  const news = (secs || []).find((s: any) => /news|소식/i.test(`${s?.sectionType ?? ''} ${s?.type ?? ''} ${s?.title ?? ''} ${s?.sectionName ?? ''}`)) ?? (secs || []).find((s: any) => Array.isArray(s?.contents) && s.contents.length);
  let feed: any = null;
  if (news?.sectionId) {
    const q = new URLSearchParams({ userType: 'PARENTS', deviceType: 'WEB', sectionId: String(news.sectionId), page: '0', size: '7', sort: 'posted,desc' });
    const f = await api(t.idToken, 'POST', `/sectionMain/more?${q}`);
    const items: any[] = f.body?.contents ?? [];
    const shape = (o: any, depth = 0): any => {
      if (o == null || typeof o !== 'object') return typeof o === 'string' ? o.slice(0, 160) : o;
      if (depth > 1) return Array.isArray(o) ? `[${o.length}]` : `{${Object.keys(o).slice(0, 12).join(',')}}`;
      if (Array.isArray(o)) return o.slice(0, 2).map((x) => shape(x, depth + 1));
      const r: any = {}; for (const [k, v] of Object.entries(o).slice(0, 30)) if (v != null && v !== '' && v !== false) r[k] = shape(v, depth + 1); return r;
    };
    const samples = items.slice(0, 4).map((it) => ({ postType: it.postType, postTitle: it.postTitle, postTitleSub: it.postTitleSub, posted: it.posted, letterType: it.letterType, mustRead: it.postMustRead, parent: shape(it.parent), board: shape(it.board), alarmPlus: shape(it.alarmPlus), eletter: shape(it.eletter), content: String(it.postContent ?? '').slice(0, 200), links: it._links ? Object.keys(it._links) : null, currentId: it.currentId }));
    feed = { status: f.status, count: items.length, samples, itemKeys: keysOf(items[0]), first: items[0] ? { postType: items[0].postType, title: String(items[0].title ?? '').slice(0, 40), posted: items[0].posted, currentId: !!items[0].currentId } : null };
    if (items[0]?.currentId) {
      const d = await api(t.idToken, 'GET', `/posts/${items[0].currentId}`);
      feed.detail = { status: d.status, keys: keysOf(d.body), contentLen: String(d.body?.content ?? d.body?.contents ?? '').length };
    }
  }
  let files: any = null;
  if (news?.sectionId) {
    const q2 = new URLSearchParams({ userType: 'PARENTS', deviceType: 'WEB', sectionId: String(news.sectionId), page: '0', size: '7', sort: 'posted,desc' });
    const its: any[] = (await api(t.idToken, 'POST', `/sectionMain/more?${q2}`)).body?.contents ?? [];
    const pick = its.find((x) => /주간학습/.test(String(x.postTitle || ''))) || its[0];
    if (pick?.currentId) {
      const det = await api(t.idToken, 'GET', `/posts/${pick.currentId}`);
      const l1 = filesOf(pick), l2 = filesOf(det.body);
      files = { inList: l1.length, inDetail: l2.length, keys: (l2[0] || l1[0]) ? Object.keys(l2[0] || l1[0]) : [] };
    }
  }
  return { ok: main.status === 200, files, source: t.source, rotated: t.rotated, mainStatus: main.status, mainKeys: Array.isArray(main.body) ? 'array' : keysOf(main.body), embKeys: keysOf(emb), sections: summary.slice(0, 12), feed };
}


// HTML 글을 읽기 좋은 글자로 바꿔요(앱에서는 글자로만 보여 줘요)
function toText(html: string): string {
  let t = String(html || '');
  t = t.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  t = t.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\s*\/\s*(p|div|h[1-6]|li|tr|table|ul|ol)\s*>/gi, '\n').replace(/<\s*li[^>]*>/gi, '• ');
  t = t.replace(/<[^>]+>/g, '');
  t = t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
       .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; } })
       .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ''; } })
       .replace(/&amp;/g, '&');
  t = t.split('\n').map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.slice(0, 20000);
}

function toNotice(it: any, gid: string) {
  const isLetter = it?.postType === 'ALARM_PLUS' || !!it?.eletter;
  const p = it?.parent || {};
  const source = String(p.classBan || p.schoolName || p.school?.schoolName || '').slice(0, 120);
  return {
    id: String(it.currentId), group_id: gid,
    kind: isLetter ? '가정통신문' : (it?.board?.boardName === '공지' || it?.postType === 'NOTE' ? '공지' : String(it?.board?.boardName || '알림').slice(0, 20)),
    title: String(it.postTitle || it.postTitleSub || '').slice(0, 300),
    source, students: String(it?.eletter?.studentNames || '').slice(0, 120),
    posted: new Date(Number(it.posted) || Date.now()).toISOString(),
    body: toText(it.postContent || ''),
    post_type: String(it.postType || '').slice(0, 30) || null,
  };
}


// 첨부 파일: 하이클래스 글 안의 파일 목록을 찾아요(목록이나 글 상세 어디에 있든)
function filesOf(o: any): any[] {
  for (const k of ['files', 'postFiles', 'attachFiles', 'attachments']) {
    const v = o?.[k];
    if (Array.isArray(v)) return v.filter((f) => f && (f.fileOriginalPath || f.fileTranscodePath || f.fileConvertPath));
  }
  return [];
}
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
function extOf(name: string, type: string) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name || '');
  return (m ? m[1].toLowerCase() : EXT[type] || 'bin');
}
// 파일을 받아 비공개 저장소에 둬요. 먼저 로그인 없이, 안 되면 하이클래스 출입 토큰을 붙여서 받아요.
async function copyFiles(d: any, idToken: string, gid: string, noticeId: string, list: any[]) {
  const out: any[] = [];
  for (const [i, f] of list.slice(0, 6).entries()) {
    const name = String(f.fileName || f.fileOriginName || `첨부 ${i + 1}`).replace(/^.*[\\/]/, '').slice(0, 120);
    const size = Number(f.fileSize) || 0;
    const url = String(f.fileOriginalPath || f.fileTranscodePath || f.fileConvertPath || '');
    const isVid = /\.(mp4|mov|m4v|webm)$/i.test(name) || /^video\//.test(String(f.fileContentType || ''));
    if (!/^https:\/\//.test(url) || (size > 15 * 1024 * 1024 && !isVid)) { out.push({ name, size, err: 'skip' }); continue; }
    let r: Response | null = null; let open = false;
    for (const auth of [false, true]) {
      try {
        // 동영상은 앞부분만 받아 봐요(로그인 없이 열리는지 확인용)
        const res = await fetch(url, { headers: { 'User-Agent': UA, ...(isVid ? { Range: 'bytes=0-1' } : {}), ...(auth ? { Authorization: `Bearer ${idToken}` } : {}) } });
        if (res.ok && !/text\/html|application\/json/.test(res.headers.get('content-type') || '')) { r = res; open = !auth; break; }
        await res.body?.cancel();
      } catch (_) { /* 다음 방법 */ }
    }
    if (!r) { out.push({ name, size, err: 'fetch' }); continue; }
    const type = String(f.fileContentType || r.headers.get('content-type') || 'application/octet-stream').split(';')[0];
    // 동영상은 저장하지 않고, 로그인 없이 열리는 주소면 그 주소를 남겨서 앱에서 바로 재생해요(다운로드 없이)
    if (isVid || /^video\//.test(type)) {
      await r.body?.cancel();
      const total = Number((r.headers.get('content-range') || '').split('/')[1]) || Number(r.headers.get('content-length')) || size;
      out.push(open ? { name, size: total, err: 'big', video: true, src: url, vtype: /^video\//.test(type) ? type : 'video/mp4' } : { name, size: total, err: 'big', video: true });
      continue;
    }
    // 큰 파일은 받지 않아요(서버 함수 메모리 한도). 하이클래스에서 열면 돼요.
    const clen = Number(r.headers.get('content-length')) || 0;
    if (clen > 15 * 1024 * 1024 || (!clen && !size)) {
      await r.body?.cancel(); out.push({ name, size: clen || size, err: 'big' }); continue;
    }
    let buf: Uint8Array | null = new Uint8Array(await r.arrayBuffer());
    if (buf.byteLength > 15 * 1024 * 1024) { out.push({ name, size: buf.byteLength, err: 'big' }); continue; }
    const path = `${gid}/${noticeId}/${i}.${extOf(name, type)}`;
    const len = buf.byteLength;
    const { error } = await d.storage.from('school-files').upload(path, buf, { contentType: type, upsert: true });
    buf = null;
    out.push(error ? { name, size: len, err: 'save' } : { name, size: len, type, path });
  }
  return out;
}

// 학교 알림은 알림함(notice_inbox)에도 남기고, 폰 아이콘에 안 읽은 수(badge)를 함께 보내요
async function pushTo(d: any, userIds: string[], payload: Record<string, string>): Promise<number> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  const badge = new Map<string, number>();
  try {
    await d.from('notice_inbox').insert(ids.map((u) => ({ user_id: u, kind: 'school', title: payload.title, body: payload.body || null, url: payload.url || null })));
    const { data: un } = await d.from('notice_inbox').select('user_id').in('user_id', ids).is('read_at', null);
    for (const r of (un ?? []) as { user_id: string }[]) badge.set(r.user_id, (badge.get(r.user_id) || 0) + 1);
  } catch (_e) { /* 알림함이 없어도 폰 알림은 보내요 */ }
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return 0;
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'https://kmin1223.github.io/englishtracking/', pub, priv);
  const { data: subs } = await d.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').in('user_id', ids);
  let n = 0;
  for (const s of subs ?? []) {
    const p = badge.has(s.user_id) ? { ...payload, badge: String(badge.get(s.user_id)) } : payload;
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 6 * 3600 }); n++; }
    catch (e) { const code = (e as { statusCode?: number })?.statusCode; if (code === 404 || code === 410) await d.from('push_subscriptions').delete().eq('endpoint', s.endpoint); }
  }
  return n;
}

async function claim(d: any, key: string): Promise<boolean> {
  const { error } = await d.from('family_alert_log').insert({ key });
  return !error;
}

async function daily() {
  const d = db();
  const { data: a } = await d.from('hiclass_auth').select('group_id').eq('id', 1).maybeSingle();
  const gid = a?.group_id as string | undefined;
  if (!gid) return { ok: false, why: 'no-group' };
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const t = await getIdToken();
  if (!t.ok) {
    let sent = 0;
    if (t.why === 'expired' && await claim(d, `hiclass-broken-${day}`)) {
      const { data: owner } = await d.from('group_members').select('user_id').eq('group_id', gid).eq('role', 'owner');
      sent = await pushTo(d, (owner ?? []).map((o: any) => o.user_id), { title: '🏫 하이클래스 연결이 끊겼어요', body: '학교 알림을 가져오려면 하이클래스 토큰을 다시 넣어 주세요.', url: './?school=1', tag: 'school-broken' });
    }
    return { ok: false, why: t.why, status: (t as any).status, sent };
  }
  let main = await api(t.idToken, 'GET', '/v5/sectionMain/PARENTS/WEB');
  if ((main.status === 401 || main.status === 403) && t.source === 'cached') {
    const t2 = await getIdToken(true);
    if (!t2.ok) return { ok: false, why: t2.why, status: (t2 as any).status };
    (t as any).idToken = t2.idToken;
    main = await api(t.idToken, 'GET', '/v5/sectionMain/PARENTS/WEB');
  }
  const emb = main.body?._embedded ?? {};
  const secs: any[] = Array.isArray(main.body) ? main.body : Object.values(emb);
  const news = secs.find((s: any) => s?.type === 'MY_NEWS');
  if (!news?.sectionId) return { ok: false, why: 'no-news-section', status: main.status };
  const { count: had } = await d.from('school_notices').select('id', { count: 'exact', head: true }).eq('group_id', gid);
  const items: any[] = [];
  const cutoff = Date.now() - 35 * 86400000;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({ userType: 'PARENTS', deviceType: 'WEB', sectionId: String(news.sectionId), page: String(page), size: '7', sort: 'posted,desc' });
    const f = await api(t.idToken, 'POST', `/sectionMain/more?${q}`);
    const got: any[] = f.body?.contents ?? [];
    items.push(...got.filter((x) => x?.currentId && Number(x.posted) <= Date.now()));
    if (got.length < 7 || got.some((x) => Number(x.posted) < cutoff)) break;
  }
  const rows = items.filter((x) => Number(x.posted) >= cutoff).map((x) => toNotice(x, gid));
  if (!rows.length) return { ok: true, fetched: 0, fresh: 0, sent: 0 };
  const { data: old } = await d.from('school_notices').select('id').in('id', rows.map((r) => r.id));
  const oldIds = new Set((old ?? []).map((o: any) => o.id));
  const fresh = rows.filter((r) => !oldIds.has(r.id));
  const { error } = await d.from('school_notices').upsert(rows);
  if (error) return { ok: false, why: 'save', detail: error.message };
  // 첨부 파일: 새 글과 아직 확인 안 한 글(한 번에 8개, 25초까지)
  const byId = new Map(items.map((x) => [String(x.currentId), x]));
  const { data: need } = await d.from('school_notices').select('id').eq('group_id', gid).is('files', null).order('posted', { ascending: false }).limit(8);
  let filesSaved = 0; const t0 = Date.now(); let filesChecked = 0;
  for (const n of need ?? []) {
    if (Date.now() - t0 > 25000) break;   // 서버 함수 한도를 넘지 않게 나머지는 다음 번에
    filesChecked++;
    let list = filesOf(byId.get(n.id));
    if (!list.length) { const det = await api(t.idToken, 'GET', `/posts/${n.id}`); if (det.status === 200) list = filesOf(det.body); }
    const saved = list.length ? await copyFiles(d, t.idToken, gid, n.id, list) : [];
    filesSaved += saved.filter((x) => x.path).length;
    await d.from('school_notices').update({ files: saved }).eq('id', n.id);
  }
  let sent = 0;
  // 처음 가져올 때는 지난 글을 한꺼번에 알리지 않아요
  const hourKst = new Date(Date.now() + 9 * 3600000).getUTCHours();
  if (fresh.length && (had ?? 0) > 0 && hourKst >= 7 && hourKst < 23 && await claim(d, `school-${fresh.map((r) => r.id).sort().join(',').slice(0, 180)}`)) {
    const { data: mem } = await d.from('group_members').select('user_id').eq('group_id', gid);
    const ids = (mem ?? []).map((m: any) => m.user_id);
    const { data: offs } = await d.from('profiles').select('id').in('id', ids).eq('school_alert', false);
    const off = new Set((offs ?? []).map((o: any) => o.id));
    const shown = fresh.slice(0, 4).map((r) => `• ${r.title || r.kind}`);
    if (fresh.length > 4) shown.push(`외 ${fresh.length - 4}개`);
    sent = await pushTo(d, ids.filter((i: string) => !off.has(i)), { title: `🏫 새 학교 알림 ${fresh.length}개`, body: shown.join('\n'), url: './?school=1', tag: `school-${day}-${hourKst}` });
  }
  // 오래된 글(90일 지남)은 첨부 파일과 함께 정리해요
  const cut = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data: olds } = await d.from('school_notices').select('id, files').eq('group_id', gid).lt('posted', cut);
  const paths = (olds ?? []).flatMap((o: any) => (o.files || []).map((f: any) => f.path).filter(Boolean));
  if (paths.length) await d.storage.from('school-files').remove(paths);
  if ((olds ?? []).length) await d.from('school_notices').delete().in('id', olds!.map((o: any) => o.id));
  return { ok: true, fetched: rows.length, fresh: fresh.length, first: (had ?? 0) === 0, sent, filesChecked, filesLeft: (need ?? []).length - filesChecked, filesSaved };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.type === 'test') return json(await test());
    if (body.type === 'daily') return json(await daily());
    return json({ error: 'unknown type' }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.name || 'Error') });
  }
});
