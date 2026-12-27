// 우리 가족 앱 서비스 워커: 앱 화면을 캐시해 두고, 연결이 끊겨도 열리게 합니다.
// 앱 파일을 고친 뒤 배포할 때는 CACHE 이름의 숫자를 올려주세요.
const CACHE = 'eh-shell-dev';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js']; // index.html의 주소와 같아야 해요. 없으면 연결 없이 앱이 안 열려요
const CDN = ['https://cdn.jsdelivr.net', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 파닉스(./phonics/)는 자기 서비스 워커가 따로 있어요. 여기서 건드리면 파닉스 화면이
  // 가족앱 화면(index.html) 자리에 캐시돼, 연결이 끊겼을 때 가족앱 대신 파닉스가 열려요.
  if (url.origin === self.location.origin && url.pathname.startsWith(new URL('./phonics/', self.registration.scope).pathname)) return;

  // 페이지: 네트워크 우선, 실패하거나 4초 안에 답이 없으면 캐시
  if (req.mode === 'navigate') {
    const root = new URL('./', self.registration.scope).pathname;
    const isApp = url.origin === self.location.origin && (url.pathname === root || url.pathname === root + 'index.html');
    const net = fetch(req).then((res) => {
      // 다른 페이지(개인정보 안내)나 오류 화면이 앱 화면 자리에 저장되지 않게
      if (isApp && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); }
      return res;
    });
    const cached = () => caches.match('./index.html');
    const slow = new Promise((ok) => setTimeout(ok, 4000)).then(() => (isApp ? cached() : null)).then((hit) => hit || net);
    e.respondWith(Promise.race([net, slow]).catch(() => cached().then((hit) => hit || Response.error())));
    return;
  }

  // 같은 출처 파일과 CDN(라이브러리, 폰트): 캐시 우선, 뒤에서 갱신
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin || CDN.includes(url.origin)) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req)
          .then((res) => { if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
          .catch(() => hit);
        return hit || net;
      })
    );
  }
  // Supabase API 요청은 건드리지 않음
});

// 폰 알림: 가족 일정, 응원 받기, 그룹 멤버 공부 시작
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: e.data ? e.data.text() : '우리 가족' }; }
  // 안 읽은 알림 수를 앱 아이콘에 보여 줘요(아이폰은 홈 화면 앱, 안드로이드는 설치한 앱에서)
  const n = Number(d.badge);
  if (d.badge != null && Number.isFinite(n) && self.navigator && self.navigator.setAppBadge) { try { self.navigator.setAppBadge(n).catch(() => {}); } catch (err) {} }
  e.waitUntil(self.registration.showNotification(d.title || '우리 가족', {
    body: d.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: d.tag || undefined,
    renotify: !!d.tag && !d.silent, // 이어진 채팅은 소리 없이 내용만 바꿔요
    silent: !!d.silent,
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data && e.notification.data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) { await w.focus(); return w.navigate(target); }
    }
    return self.clients.openWindow(target);
  })());
});
