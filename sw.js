// 오프라인 기능: 앱 파일을 휴대폰에 저장해 두고, 인터넷이 없어도 열리게 함
// 앱을 수정해서 다시 올릴 때는 아래 버전 숫자를 올려 주세요.
const CACHE = 'coating-web-v1.3.0';
const FILES = ['./', 'index.html', 'css/style.css', 'css/report.css', 'js/zip.js', 'js/xlsx.js', 'js/store.js', 'js/day.js', 'js/app.js',
               'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 인터넷이 되면 최신 파일을 받고(저장해 두고), 안 되면 저장해 둔 파일을 씀
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
