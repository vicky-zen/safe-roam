const CACHE = 'saferoam-shell-v3';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg'];
self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL))));
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const reqUrl = new URL(request.url);
  if (request.method !== 'GET' || reqUrl.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).then((response) => {
    const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
    const isCacheable =
      response.ok &&
      response.type === 'basic' &&
      reqUrl.origin === self.location.origin &&
      !cacheControl.includes('no-store') &&
      !cacheControl.includes('private');
    if (isCacheable) {
      caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
    }
    return response;
  }).catch(() => caches.match(request).then((cached) => cached ?? caches.match('/'))));
});
self.addEventListener('push', (event) => {
  const payload = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification(payload.notification?.title ?? 'SafeRoam alert', {
    body: payload.notification?.body ?? 'Open SafeRoam for details.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: payload.data?.alertId ?? 'saferoam-alert',
    requireInteraction: payload.data?.severity === 'critical',
    data: payload.data ?? {},
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requested = event.notification.data?.responseUrl;
  let destination = '/?view=alerts';
  if (typeof requested === 'string' && requested.trim().length > 0) {
    try {
      const parsed = new URL(requested, self.location.origin);
      if (parsed.origin === self.location.origin && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) {
        destination = parsed.href;
      }
    } catch {
      destination = '/?view=alerts';
    }
  }
  event.waitUntil(clients.openWindow(destination));
});
