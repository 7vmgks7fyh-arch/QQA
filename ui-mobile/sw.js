// 离线壳：把界面本身缓存下来，弱网/断网时至少能打开、能看到上次的框架。
// 数据一律不缓存 —— 看到过期的聊天记录比看不到更糟。
const VERSION = 'qqa-m-wx24';
const SHELL = [
  '/m/',
  '/m/app.css',
  '/m/js/app.js',
  '/m/js/api.js',
  '/m/js/ui.js',
  '/m/js/avatar.js',
  '/m/js/state.js',
  '/m/js/views/home.js',
  '/m/js/views/sessions.js',
  '/m/js/views/chats.js',
  '/m/js/views/memory.js',
  '/m/js/views/more.js',
  '/m/js/views/settings.js',
  '/m/manifest.webmanifest',
  '/m/icons/icon-192.png',
  '/m/icons/icon-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(SHELL).catch(() => { /* 个别文件缺失不该让整个安装失败 */ }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // 接口、事件流、配对：永远走网络，不碰缓存
  if (url.pathname.startsWith('/api/')) return;
  if (request.headers.get('accept')?.includes('text/event-stream')) return;

  // 导航请求：先网络（拿最新界面），失败再退回缓存壳
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/m/').then((r) => r || Response.error()))
    );
    return;
  }

  // 静态资源：缓存优先 + 后台更新（stale-while-revalidate）
  if (url.origin === location.origin && url.pathname.startsWith('/m/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(request, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached || Response.error());
        return cached || network;
      })
    );
  }
});
