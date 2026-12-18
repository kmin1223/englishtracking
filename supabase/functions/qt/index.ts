// 우리 가족 앱: 오늘의 큐티 (Supabase Edge Function 'qt')
// 성서유니온 '매일성경 고학년'의 그날 내용을 가족 폰에 보여 주려고, 성서유니온 사이트에서 그때그때 받아 그대로 넘겨줘요.
//  · { want: 'info',  day } → 그날 제목과 본문 위치(책·장절)
//  · { want: 'pages', day } → 그날 지면 그림(성서유니온 사이트의 것 그대로, 받은 즉시 넘겨줌)
// DB나 파일에 저장하지 않아요. 같은 날짜를 여러 번 부르지 않도록 함수 메모리에만 몇 시간 들고 있어요.
// 로그인한 사람만 부를 수 있어요(Supabase가 JWT를 확인).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const APIS = ['https://sum.su.or.kr:8888/Ajax/Bible/', 'http://sum.su.or.kr:8888/Ajax/Bible/'];
const SU_HOSTS = ['https://su.or.kr', 'http://su.or.kr'];
const PAGE_PATH = '/03bible/daily/qt3View.do?qtType=QT3';
const EDITION = 'QT3'; // 초등 고학년
const MAX_PAGES = 4;
const MAX_BYTES = 6 * 1024 * 1024;
const TTL = 6 * 3600 * 1000;
const infoCache = new Map<string, { at: number; v: unknown }>();
const pageCache = new Map<string, { at: number; v: unknown }>();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const clean = (s: unknown, max = 80) =>
  String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const errText = (e: unknown) => clean(e instanceof Error ? `${e.name}: ${e.message}` : e, 160);

async function timed(url: string, init: RequestInit, ms = 7000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); } finally { clearTimeout(t); }
}

// JSON 안 어디에 있든 이름이 맞는 첫 글자 값을 찾아요
function findKey(o: unknown, re: RegExp, depth = 0): string {
  if (!o || depth > 5) return '';
  if (Array.isArray(o)) { for (const x of o) { const v = findKey(x, re, depth + 1); if (v) return v; } return ''; }
  if (typeof o === 'object') {
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (re.test(k) && (typeof v === 'string' || typeof v === 'number') && String(v).trim()) return String(v);
    for (const v of Object.values(o as Record<string, unknown>)) { const r = findKey(v, re, depth + 1); if (r) return r; }
  }
  return '';
}

async function postApi(ep: string, f: Record<string, string>, diag: string[]): Promise<unknown> {
  for (const api of APIS) {
    try {
      const r = await timed(api + ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
        body: new URLSearchParams(f),
      });
      const txt = await r.text();
      if (!r.ok) { diag.push(`${ep} ${r.status}`); continue; }
      let data: unknown;
      try { data = JSON.parse(txt); } catch { diag.push(`${ep} not json`); continue; }
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* 그대로 */ } }
      return data;
    } catch (e) { diag.push(`${api.slice(0, 5)} ${ep} ${errText(e)}`); }
  }
  return null;
}

// 절 목록(BodyBible)에서 본문 위치만 만들어요. 절 내용은 쓰지 않아요.
function refFromVerses(data: unknown): string {
  const rows = Array.isArray(data) ? data : (data && typeof data === 'object' ? Object.values(data as Record<string, unknown>).find(Array.isArray) : null);
  if (!Array.isArray(rows) || !rows.length) return '';
  const pick = (o: Record<string, unknown>, re: RegExp) => { for (const [k, v] of Object.entries(o)) if (re.test(k) && v != null && String(v).trim()) return String(v).trim(); return ''; };
  const first = rows[0] as Record<string, unknown>, last = rows[rows.length - 1] as Record<string, unknown>;
  const book = clean(pick(first, /^bible_name$/i), 20);
  const c1 = pick(first, /^chapter$/i), v1 = pick(first, /^verse$/i), c2 = pick(last, /^chapter$/i), v2 = pick(last, /^verse$/i);
  if (!book || !c1) return '';
  const range = c1 === c2 ? `${c1}:${v1}${v2 && v2 !== v1 ? `-${v2}` : ''}` : `${c1}:${v1}-${c2}:${v2}`;
  return clean(`${book} ${range}`, 40);
}

async function getInfo(day: string) {
  const diag: string[] = [];
  const cont = await postApi('BodyBibleCont', { qt_ty: EDITION, Base_de: day, Bibletype: '1' }, diag);
  let title = clean(findKey(cont, /^qt_sj$/i));
  let ref = '';
  const book = clean(findKey(cont, /^bible_name$/i), 20);
  const chapter = clean(findKey(cont, /^bible_chapter$/i), 30);
  if (book && chapter) ref = `${book} ${chapter}`;
  if (!ref) ref = refFromVerses(await postApi('BodyBible', { qt_ty: EDITION, Base_de: day }, diag));
  if (!title || !ref) {
    const top = await postApi('BodyTop', { qt_ty: EDITION, Base_de: day }, diag);
    if (!title) title = clean(findKey(top, /^qt_sj$/i));
    if (!ref) { const b = clean(findKey(top, /^bible_name$/i), 20), c = clean(findKey(top, /^bible_chapter$/i), 30); if (b && c) ref = `${b} ${c}`; }
  }
  if (ref && /^\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}$/.test(ref)) ref = '';
  if (title || ref) return { ok: true, day, title, ref };
  return { ok: false, day, error: diag.join(' / ') || 'no title or reference in response' };
}

function toBase64(buf: Uint8Array) {
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

function cookiesOf(r: Response) {
  const all = (r.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  return all.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

async function getPages(day: string) {
  const ymd = day.replace(/-/g, '');
  const diag: string[] = [];
  for (const host of SU_HOSTS) {
    const pageUrl = host + PAGE_PATH;
    let srcs: string[] = [];
    let cookie = '';
    try {
      const r = await timed(pageUrl, { headers: { 'User-Agent': UA, Accept: 'text/html' } });
      cookie = cookiesOf(r);
      const html = await r.text();
      if (!r.ok) { diag.push(`${host} page ${r.status}`); continue; }
      const found = [...html.matchAll(/<img[^>]+src\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1])
        .filter((u) => /\/daily\/pages\/|G\d{8}-\d+\.(jpe?g|png|gif)/i.test(u));
      srcs = [...new Set(found)].map((u) => new URL(u.replace(/&amp;/g, '&'), pageUrl).href)
        .map((u) => u.replace(/\d{8}(?=-\d+\.(jpe?g|png|gif))/i, ymd));
      if (!srcs.length) { diag.push(`${host} page: no page images`); }
    } catch (e) { diag.push(`${host} page ${errText(e)}`); continue; }
    if (!srcs.length) for (let n = 1; n <= MAX_PAGES; n++) srcs.push(`${host}/bible/daily/pages/qt3/G${ymd}-${n}.jpg`);
    const pages: string[] = [];
    let total = 0;
    for (const url of srcs.slice(0, MAX_PAGES)) {
      try {
        const headers: Record<string, string> = { 'User-Agent': UA, Referer: pageUrl, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' };
        if (cookie) headers.Cookie = cookie;
        const r = await timed(url, { headers });
        const type = (r.headers.get('content-type') || '').split(';')[0];
        const buf = new Uint8Array(await r.arrayBuffer());
        // 상태가 404여도 실제 지면 그림(충분히 큰 그림)을 주는 서버가 있어요
        if (!/^image\//i.test(type) || (!r.ok && buf.length < 40000)) { if (!pages.length) diag.push(`${url.replace(/^https?:\/\//, '')} ${r.status} ${buf.length}B`); continue; }
        total += buf.length;
        if (total > MAX_BYTES) break;
        pages.push(`data:${type};base64,${toBase64(buf)}`);
      } catch (e) { if (!pages.length) diag.push(`${url.replace(/^https?:\/\//, '')} ${errText(e)}`); }
    }
    if (pages.length) return { ok: true, day, pages, src: pageUrl };
  }
  return { ok: false, day, error: diag.join(' / ') };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const body = await req.json().catch(() => ({}));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) ? String(body.day) : kstToday();
  const want = body.want === 'pages' ? 'pages' : 'info';
  const cache = want === 'pages' ? pageCache : infoCache;
  const hit = cache.get(day);
  if (hit && Date.now() - hit.at < TTL) return json(hit.v);
  const v = want === 'pages' ? await getPages(day) : await getInfo(day);
  if ((v as { ok: boolean }).ok) {
    cache.set(day, { at: Date.now(), v });
    if (cache.size > 4) cache.delete(cache.keys().next().value!);
  }
  return json(v);
});
