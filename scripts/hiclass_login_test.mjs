// 하이클래스 로그인 시험 (읽기만 해요).
// 공개 저장소라 실행 기록에는 단계 이름과 개수만 남기고, 화면 내용·토큰·아이디는 남기지 않아요.
// 카카오 추가 인증, 보안 문자, 동의 화면이 나오면 아무것도 누르지 않고 멈춰요.
import { chromium } from 'playwright';

const ID = process.env.HICLASS_KAKAO_ID || '';
const PW = process.env.HICLASS_KAKAO_PW || '';
const log = (...a) => console.log('[hiclass]', ...a);
const where = (u) => { try { const x = new URL(u); return x.host + x.pathname; } catch { return '?'; } };

const STOP_WORDS = [
  ['captcha', /보안\s*문자|자동입력\s*방지|captcha|로봇이 아닙니다/i],
  ['2step', /2단계\s*인증|추가\s*인증|본인\s*확인|인증번호|카카오톡으로\s*인증|새로운\s*(기기|환경)/],
  ['consent', /동의하고\s*계속|약관에\s*동의|전체\s*동의/],
  ['wrong', /(아이디|비밀번호|계정).{0,20}(확인|일치하지|잘못)/],
  ['locked', /보호조치|잠금|휴면/],
];

async function stopCheck(page, stage) {
  if (!page.url().includes('kakao.com')) return null;
  const text = await page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
  const words = stage === 'before' ? STOP_WORDS.filter(([k]) => k === 'captcha') : STOP_WORDS;
  for (const [k, re] of words) if (re.test(text)) { log('멈춤', stage, k, where(page.url())); return k; }
  return null;
}

async function main() {
  if (!ID || !PW) { log('비밀값 없음'); process.exit(2); }
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ locale: 'ko-KR', timezoneId: 'Asia/Seoul',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  let result = 'unknown';
  try {
    await page.goto('https://www.hiclass.net/login/parents', { waitUntil: 'networkidle' });
    log('1 하이클래스 로그인 화면', where(page.url()));
    const kakaoBtn = page.getByRole('button', { name: /카카오로 시작하기/ });
    await kakaoBtn.waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(1000);
    await kakaoBtn.click();
    let reached = false;
    for (let i = 0; i < 20 && !reached; i++) {
      await page.waitForTimeout(2000);
      reached = page.url().includes('accounts.kakao.com');
      if (i % 4 === 3) log('  이동 중', where(page.url()));
    }
    if (!reached) {
      const html = await page.content().catch(() => '');
      log('카카오 화면으로 못 감', where(page.url()), '/ 제목:', JSON.stringify(await page.title().catch(() => '')),
        '/ 차단 표시:', /incapsula|_Incapsula_Resource|Request unsuccessful/i.test(html));
      result = 'no-kakao'; return;
    }
    await page.waitForLoadState('networkidle').catch(() => {});
    log('2 카카오 로그인 화면', where(page.url()));
    if (await stopCheck(page, 'before')) { result = 'stopped'; return; }

    const idBox = page.locator('input[name="loginId"], input[type="email"], input[autocomplete="username"], input[type="text"]').first();
    const pwBox = page.locator('input[type="password"]').first();
    if (!(await idBox.count()) || !(await pwBox.count())) {
      const labels = await page.locator('button, a[role="button"]').allInnerTexts().catch(() => []);
      log('입력칸 못 찾음. 버튼:', JSON.stringify(labels.map(s => s.trim()).filter(Boolean).slice(0, 12)));
      result = 'no-form'; return;
    }
    // 간편로그인 정보 저장 같은 체크는 켜지 않아요.
    for (const cb of await page.locator('input[type="checkbox"]').all()) {
      if (await cb.isChecked().catch(() => false)) await cb.uncheck({ force: true }).catch(() => {});
    }
    const desc = async (l) => l.evaluate(e => [e.name, e.type, e.placeholder].join('|')).catch(() => '?');
    log('  아이디 칸', await desc(idBox), '/ 비밀번호 칸', await desc(pwBox));
    await idBox.fill(ID);
    await pwBox.fill(PW);
    await page.getByRole('button', { name: /^(로그인|Log In)$/ }).first().click();
    log('3 로그인 누름');

    // 하이클래스로 돌아오거나, 멈춤 화면이 나올 때까지 기다려요.
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      await page.waitForTimeout(1500);
      if (page.url().startsWith('https://www.hiclass.net') && !page.url().includes('/login')) break;
      const s = await stopCheck(page, 'after');
      if (s) { result = 'stopped-' + s; return; }
    }
    await page.waitForLoadState('networkidle').catch(() => {});
    log('4 도착', where(page.url()));
    if (page.url().includes('kakao.com')) {
      const diag = await page.evaluate(() => {
        const frames = [...document.querySelectorAll('iframe')].map(f => { try { return new URL(f.src).host; } catch { return 'inline'; } });
        const msgs = [...document.querySelectorAll('[role="alert"], [class*="error"], [class*="Error"], [class*="desc_error"], [class*="txt_message"]')]
          .map(e => (e.innerText || '').trim()).filter(t => t && t.length < 120 && !/@|\d{3,}/.test(t)).slice(0, 5);
        const btn = [...document.querySelectorAll('button')].find(b => /^(로그인|Log In)$/.test((b.innerText||'').trim()));
        return { frames, msgs, btnDisabled: btn ? btn.disabled : null, heads: [...document.querySelectorAll('h1,h2,h3,strong')].map(e=>(e.innerText||'').trim()).filter(t=>t && t.length<60 && !/@|\d{3,}/.test(t)).slice(0,6) };
      }).catch(() => ({}));
      log('  진단', JSON.stringify(diag));
      result = 'stuck-kakao'; return;
    }
    const info = await page.evaluate(async () => {
      const has = !!localStorage.getItem('idToken') && !!localStorage.getItem('refreshToken');
      let news = -1, status = 0;
      try {
        const r = await fetch('https://api.hiclass.net/v5/sectionMain/PARENTS/WEB', { headers: { Authorization: 'Bearer ' + localStorage.getItem('idToken') } });
        status = r.status;
        if (r.ok) { const j = await r.json(); const secs = Array.isArray(j) ? j : (j.sections || j.content || j.data || []); news = (secs || []).reduce((n, s) => n + ((s && s.contents) ? s.contents.length : 0), 0); }
      } catch (e) {}
      return { has, status, news, ut: localStorage.getItem('userType') };
    });
    log('5 토큰 있음:', info.has, '/ API 상태:', info.status, '/ 홈 소식 개수:', info.news, '/ 사용자 종류:', info.ut);
    result = info.has ? 'ok' : 'no-token';
  } catch (e) {
    log('오류', String(e && e.name || 'Error'), where(page.url()));
    result = 'error';
  } finally {
    log('결과', result);
    await browser.close();
    process.exitCode = result === 'ok' ? 0 : 1;
  }
}
main();
