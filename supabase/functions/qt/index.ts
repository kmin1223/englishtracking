// 우리 가족 앱: 오늘의 큐티 (Supabase Edge Function 'qt')
// 성서유니온 '매일성경 초등 고학년'(qt_ty=QT3)의 그날 내용을 성서유니온의 공개 큐티 페이지(sum.su.or.kr:8888/bible/today)가
// 쓰는 주소에서 그때그때 받아, 가족 폰에 그대로 넘겨줘요.
//  · { want: 'info',    day } → 제목과 본문 위치만 (홈 카드용)
//  · { want: 'content', day } → 제목, 본문 위치, 요약, 성경 본문, 해설 (가정 예배 화면용)
//    고학년 해설이 그림 지면뿐인 날은 같은 날 기본판(QT1) 해설을 글로 함께 넘겨요(alt).
// DB나 파일에 저장하지 않아요. 같은 날짜를 여러 번 부르지 않도록 함수 메모리에만 몇 시간 들고 있어요.
// 로그인한 사람만 부를 수 있어요(Supabase가 JWT를 확인).
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// 성서유니온 서버는 curl 같은 프로그램 이름에는 404를 줘요. 보통 브라우저 이름으로 불러요.
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const API = 'https://sum.su.or.kr:8888/Ajax/Bible/';
const EDITION = 'QT3'; // 초등 고학년
const ADULT = 'QT1';    // 기본판: 고학년 해설이 그림뿐일 때 대신 보여 줄 해설
const TTL = 6 * 3600 * 1000;
const cache = new Map<string, { at: number; v: Content }>();

type Verse = { c: number; v: number; t: string };
type Content = {
  ok: true; day: string; edition: string; title: string; ref: string; summary: string;
  verses: Verse[]; sections: { h: string; t: string }[]; song: string;
  alt: { edition: string; title: string; ref: string; sections: { h: string; t: string }[] } | null; altNote: string;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const errText = (e: unknown) => String(e instanceof Error ? `${e.name}: ${e.message}` : e).replace(/\s+/g, ' ').slice(0, 160);
// 줄바꿈(<br>)은 살리고 나머지 태그는 지워요
const text = (s: unknown, max = 6000) =>
  String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim().slice(0, max);
const line = (s: unknown, max = 120) => text(s, max).replace(/\s+/g, ' ');

// 응답 본문까지 시간 안에 다 읽어요(본문이 끝없이 늦게 오면 함수 전체가 멈춰 버려요)
async function timed(url: string, init: RequestInit, ms = 8000, max = 3_000_000) {
  const ctl = new AbortController();
  let t = 0;
  const late = new Promise<never>((_, no) => { t = setTimeout(() => { ctl.abort(); no(new Error('timeout')); }, ms); });
  try {
    const r = await Promise.race([fetch(url, { ...init, signal: ctl.signal }), late]);
    const buf = new Uint8Array(await Promise.race([r.arrayBuffer(), late]));
    if (buf.length > max) throw new Error('too big');
    return { status: r.status, ok: r.ok, type: r.headers.get('content-type') || '', buf, text: () => new TextDecoder().decode(buf) };
  } finally { clearTimeout(t); }
}

// 공개 큐티 페이지와 같은 방식(GET ?qt_ty=&Base_de=)으로 먼저, 안 되면 POST로 불러요
async function ask(ep: string, day: string, diag: string[], edition = EDITION): Promise<unknown> {
  const q = new URLSearchParams({ qt_ty: edition, Base_de: day });
  const headers = { 'User-Agent': UA, Accept: 'application/json, text/javascript, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://sum.su.or.kr:8888/bible/today' };
  const tries: [string, RequestInit][] = [
    [`${API}${ep}?${q}`, { method: 'GET', headers }],
    [`${API}${ep}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: q }],
  ];
  for (const [url, init] of tries) {
    try {
      const r = await timed(url, init);
      const body = r.text();
      if (r.status === 404) { diag.push(`${ep} ${init.method} 404`); continue; }
      if (!r.ok) { diag.push(`${ep} ${init.method} ${r.status}`); continue; }
      try { let d = JSON.parse(body); if (typeof d === 'string') d = JSON.parse(d); return d; }
      catch { diag.push(`${ep} ${init.method} not json: ${body.replace(/\s+/g, ' ').slice(0, 60)}`); }
    } catch (e) { diag.push(`${ep} ${init.method} ${errText(e)}`); }
  }
  return null;
}

// "이사야(Isaiah)" + "51:9 - 51:16" → "이사야 51:9-16"
function makeRef(book: unknown, chapter: unknown) {
  const b = line(book, 30).replace(/\s*\([^)]*\)\s*$/, '');
  const c = line(chapter, 40).replace(/\s+/g, '');
  const m = c.match(/^(\d+):(\d+)-(\d+):(\d+)$/);
  const range = m ? (m[1] === m[3] ? `${m[1]}:${m[2]}-${m[4]}` : `${m[1]}:${m[2]}-${m[3]}:${m[4]}`) : c;
  return [b, range].filter(Boolean).join(' ');
}

const isFile = (t: string) => /^[\w-]+\.(jpe?g|png|gif)$/i.test(t.trim());
const goodTitle = (v: unknown) => {
  const t = line(Array.isArray(v) ? (v as unknown[]).join('') : v);
  return /^[A-Z],?\d{8}|\.(jpe?g|png)$|^[\w,.-]+$/i.test(t) ? '' : t; // 제목 자리에 지면 파일 이름 같은 값이 오면 버려요
};
// 해설은 소제목(Qt_qN_str)과 그 내용(Qt_aN)이 짝이에요. 어린이판은 내용 자리에 지면 그림 파일 이름이 와요.
const sectionsOf = (d: Record<string, unknown>) => [1, 2, 3, 4]
  .map((i) => ({ h: line(d[`Qt_q${i}_str`], 120), t: text(d[`Qt_a${i}`], 4000) }))
  .filter((x) => x.t)
  .map((x) => (!x.h && /^(공동체|열방)\s*-/m.test(x.t) ? { ...x, h: '기도 제목' } : x));
const first = (x: unknown) => (Array.isArray(x) ? x[0] : x) as Record<string, unknown> | null;

async function getContent(day: string): Promise<Content | { ok: false; day: string; error: string; none?: boolean }> {
  const hit = cache.get(day);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const diag: string[] = [];
  const [detail, bible] = await Promise.all([ask('BodyMatterDetail', day, diag), ask('BodyBible', day, diag)]);
  const d = first(detail);
  const title = goodTitle(d?.Qt_sj);
  const ref = makeRef(d?.Bible_name, d?.Bible_chapter);
  if (!d || (!title && !ref)) {
    const none = diag.length > 0 && diag.every((x) => / 404$/.test(x));
    return { ok: false, day, none, error: diag.join(' / ') || 'empty answer' };
  }
  const verses: Verse[] = (Array.isArray(bible) ? bible : []).slice(0, 80).map((x: Record<string, unknown>) => ({
    c: Number(x.Chapter) || 0, v: Number(x.Verse) || 0, t: line(x.Bible_Cn, 600),
  })).filter((x) => x.t);
  const raw = sectionsOf(d);
  const sections = raw.filter((x) => !isFile(x.t));
  // 고학년 해설이 그림뿐이면 같은 날 기본판 해설을 글로 받아요(본문 범위는 다를 수 있어요)
  let alt: Content['alt'] = null; let altNote = '';
  if (!sections.length && raw.some((x) => isFile(x.t))) {
    const ad: string[] = [];
    const a = first(await ask('BodyMatterDetail', day, ad, ADULT));
    const as = a ? sectionsOf(a).filter((x) => !isFile(x.t)) : [];
    if (a && as.length) alt = { edition: '매일성경 기본판', title: goodTitle(a.Qt_sj), ref: makeRef(a.Bible_name, a.Bible_chapter), sections: as };
    else altNote = ad.join(' / ') || '기본판 해설이 비어 있어요';
  }
  const v: Content = {
    ok: true, day, edition: '매일성경 초등 고학년', title, ref, summary: text(d.Qt_Brf, 600),
    verses, sections, alt, altNote, song: d.Bible_song ? String(d.Bible_song).slice(0, 6) : '',
  };
  cache.set(day, { at: Date.now(), v });
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return v;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const body = await req.json().catch(() => ({}));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) ? String(body.day) : kstToday();
  try {
    const c = await getContent(day);
    if (!c.ok || body.want === 'content') return json(c);
    return json({ ok: true, day, title: c.title, ref: c.ref });
  } catch (e) {
    // 어떤 오류든 이유가 담긴 답을 돌려줘요(그냥 죽으면 폰에는 '요청을 보내지 못함'으로만 보여요)
    return json({ ok: false, day, error: `qt ${errText(e)}` });
  }
});
