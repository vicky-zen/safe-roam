const CACHE = 'saferoam-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg'];
self.addEventListener('install', (event) => event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL))));
self.addEventListener('activate', (event) => event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))));
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).then((response) => {
    if (response.ok && new URL(request.url).origin === self.location.origin) caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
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
  const destination = typeof requested === 'string' && requested.startsWith(self.location.origin)
    ? requested
    : '/?view=alerts';
  event.waitUntil(clients.openWindow(destination));
});
