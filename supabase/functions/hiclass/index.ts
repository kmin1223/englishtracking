// 하이클래스 '내 소식' 가져오기 (읽기만 해요)
//  * Min이 넣은 로그인 토큰(HICLASS_REFRESH_TOKEN)으로 새 출입 토큰을 받아요.
//  * 하이클래스가 새 refreshToken을 주면 비공개 표(hiclass_auth)에 바로 바꿔 저장하고, 다음부터는 그걸 써요.
//  * 지금은 시험 모드만 있어요: 가져올 수 있는지와 개수·필드 이름만 돌려줘요.
// 필요한 비밀값(Edge Functions › Secrets): HICLASS_REFRESH_TOKEN, CRON_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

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
async function getIdToken(): Promise<{ ok: true; idToken: string; rotated: boolean; source: string } | { ok: false; why: string; status?: number }> {
  const { data } = await db().from('hiclass_auth').select('refresh_token').eq('id', 1).maybeSingle();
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
    const j = await r.json().catch(() => null) as { idToken?: string; refreshToken?: string } | null;
    if (!j?.idToken) { last = { why: 'no-idtoken', status: r.status }; continue; }
    const next = j.refreshToken || t.tok;
    await saveAuth({ refresh_token: next, last_ok: new Date().toISOString(), last_error: null });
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
  return { ok: main.status === 200, source: t.source, rotated: t.rotated, mainStatus: main.status, mainKeys: Array.isArray(main.body) ? 'array' : keysOf(main.body), embKeys: keysOf(emb), sections: summary.slice(0, 12), feed };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body.type === 'test') return json(await test());
    return json({ error: 'unknown type' }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.name || 'Error') });
  }
});
