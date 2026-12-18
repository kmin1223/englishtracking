// 우리 가족 앱: 오늘의 큐티 안내 (Supabase Edge Function 'qt')
// 성서유니온 '매일성경 초등 고학년'(qt_ty=QT3)에서 그날의 제목과 본문 위치(책·장절)만 받아 돌려줘요.
// 본문과 해설은 가져오지도, 저장하지도 않아요. 가족은 앱의 링크로 성서유니온 페이지에서 읽어요.
// 로그인한 사람만 부를 수 있어요(Supabase가 JWT를 확인).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const UPSTREAM = 'https://sum.su.or.kr:8888/Ajax/Bible/BodyBibleCont';
const EDITION = 'QT3'; // 초등 고학년
const cache = new Map<string, { at: number; v: unknown }>();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const clean = (s: unknown, max = 80) =>
  String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function kstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const body = await req.json().catch(() => ({}));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) ? String(body.day) : kstToday();

  const hit = cache.get(day);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return json(hit.v);

  const form = new URLSearchParams({ qt_ty: EDITION, Base_de: day, Bibletype: '1' });
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
      body: form,
      signal: ctl.signal,
    });
    if (!r.ok) return json({ ok: false, day, error: 'upstream_' + r.status });
    const raw = await r.json().catch(() => null);
    const d = Array.isArray(raw) ? raw[0] : (raw && (raw.BibleDay || raw.data || raw)) ?? null;
    const row = Array.isArray(d) ? d[0] : d;
    const title = clean(row?.Qt_sj);
    const book = clean(row?.Bible_name, 20);
    const chapter = clean(row?.Bible_chapter, 30);
    if (!title && !book) return json({ ok: false, day, error: 'empty' });
    const v = { ok: true, day, edition: '초등 고학년', title, ref: [book, chapter].filter(Boolean).join(' ') };
    cache.set(day, { at: Date.now(), v });
    return json(v);
  } catch (_e) {
    return json({ ok: false, day, error: 'unreachable' });
  } finally {
    clearTimeout(t);
  }
});
