// 영어 공부 타이머 서비스 워커: 앱 화면을 캐시해 두고, 연결이 끊겨도 열리게 합니다.
// 캐시 이름은 배포 때마다 자동으로 바뀌므로 손으로 고칠 필요가 없어요.
const CACHE = 'eh-shell-dev'; // 배포할 때 Netlify가 커밋 번호로 자동으로 바꿔요
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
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

  // 페이지: 네트워크 우선, 실패하면 캐시
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); return res; })
        .catch(() => caches.match('./index.html'))
    );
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
