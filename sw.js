/* 拾页阅读 Service Worker：预缓存单文件应用壳，离线也能重新打开 */
'use strict';

const VERSION = '82e031b1f897';
const CACHE = `shiyue-shell-${VERSION}`;
const RUNTIME = 'shiyue-runtime';
const SCOPE = self.registration.scope;
const INDEX_URL = new URL('./index.html', SCOPE).href;
const SHELL = [
  INDEX_URL,
  new URL('./manifest.webmanifest', SCOPE).href,
  new URL('./icons/icon-192.png', SCOPE).href,
  new URL('./icons/icon-512.png', SCOPE).href,
  new URL('./icons/maskable-512.png', SCOPE).href
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE && k !== RUNTIME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // 页面导航：联网优先，拿到最新版；断网时回退到缓存的 index.html
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          cache.put(INDEX_URL, fresh.clone()).catch(() => {});
          return fresh;
        }
        const cached = await cache.match(INDEX_URL);
        return cached || fresh;
      } catch (e) {
        const cached = await cache.match(INDEX_URL);
        return cached || Response.error();
      }
    })());
    return;
  }

  // 同源静态资源：缓存优先，未命中再联网并写入缓存
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        return cached || Response.error();
      }
    })());
    return;
  }

  // 跨域字体等资源：运行时缓存，断网时仍可用已下载过的字体
  if (request.destination === 'font' || request.destination === 'style') {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const fresh = await fetch(request);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) cache.put(request, fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        return cached || Response.error();
      }
    })());
  }
});