const CACHE_NAME = 'saferoam-shell-v5';
const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const OFFLINE_DB_NAME = 'saferoam-offline';
const OFFLINE_DB_VERSION = 2;
const PINGS_STORE = 'pings';
const SOS_STORE = 'sos';
const OFFLINE_SYNC_TAG = 'saferoam-offline-sync';
const OFFLINE_FLUSH_LOCK = 'saferoam-offline-flush';
const MAX_BATCH_PINGS = 100;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(SHELL_ASSETS).catch(() => undefined)
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const reqUrl = new URL(request.url);
  // Never intercept API calls, Admin console routes, or cross-origin requests
  if (
    reqUrl.origin !== self.location.origin ||
    reqUrl.pathname.startsWith('/api/') ||
    reqUrl.pathname.startsWith('/admin')
  ) {
    return;
  }

  // Navigation requests: Network-first with cached app shell / offline.html fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
          if (
            response.ok &&
            response.type === 'basic' &&
            !cacheControl.includes('no-store') &&
            !cacheControl.includes('private')
          ) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cachedPage = await caches.match(request);
          if (cachedPage) return cachedPage;
          const cachedShell = await caches.match('/');
          if (cachedShell) return cachedShell;
          const offlineFallback = await caches.match('/offline.html');
          return offlineFallback || new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // Static assets: Stale-while-revalidate for fast startup & background freshness
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
          const isCacheable =
            response.ok &&
            response.type === 'basic' &&
            !cacheControl.includes('no-store') &&
            !cacheControl.includes('private');
          if (isCacheable) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});

// ── Background Sync for Offline SOS & GPS Ping Queue ────────────────────────

function openOfflineDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PINGS_STORE)) {
        db.createObjectStore(PINGS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SOS_STORE)) {
        db.createObjectStore(SOS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    req.onsuccess = () => {
      const items = Array.isArray(req.result) ? req.result : [];
      resolve(items.sort((a, b) => (a.capturedAt || 0) - (b.capturedAt || 0)));
    };
    req.onerror = () => reject(req.error);
  });
}

function deleteRecord(db, storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function putRecord(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function toBatchPingItem(item) {
  const payload = item && item.payload ? item.payload : {};
  const lat = Number(payload.lat);
  const lng = Number(payload.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return null;
  }
  const out = {
    lat,
    lng,
    idempotencyKey: item.id,
    recordedAt: new Date(item.capturedAt).toISOString(),
  };
  if (typeof payload.accuracy === 'number' && Number.isFinite(payload.accuracy) && payload.accuracy >= 0 && payload.accuracy <= 50000) {
    out.accuracy = payload.accuracy;
  }
  if (typeof payload.speed === 'number' && Number.isFinite(payload.speed) && payload.speed >= 0 && payload.speed <= 200) {
    out.speed = payload.speed;
  }
  if (typeof payload.heading === 'number' && Number.isFinite(payload.heading) && payload.heading >= 0 && payload.heading <= 360) {
    out.heading = payload.heading;
  }
  return out;
}

async function notifyClients(message) {
  try {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      client.postMessage(message);
    }
  } catch {
    // Ignore client notification errors
  }
}

async function replayOfflineQueue() {
  const db = await openOfflineDb();
  let sosSent = 0;
  let sosFailed = 0;
  let pingsSent = 0;
  let authRequired = false;
  let retryNeeded = false;

  try {
    const sosItems = (await readAll(db, SOS_STORE)).filter((item) => item.status === 'pending');
    const pingItems = await readAll(db, PINGS_STORE);

    if (sosItems.length === 0 && pingItems.length === 0) {
      return;
    }

    let csrfToken = null;
    try {
      const csrfRes = await fetch('/api/v1/auth/csrf', { credentials: 'include' });
      if (csrfRes.ok) {
        const body = await csrfRes.json().catch(() => null);
        csrfToken = body && body.data && typeof body.data.csrfToken === 'string' ? body.data.csrfToken : null;
      }
    } catch {
      retryNeeded = true;
      await notifyClients({ type: 'SAFEROAM_SYNC_COMPLETE', sosSent, sosFailed, pingsSent, authRequired, retryNeeded });
      throw new Error('Offline during Background Sync CSRF fetch');
    }

    const baseHeaders = { 'content-type': 'application/json' };
    if (csrfToken) baseHeaders['x-csrf-token'] = csrfToken;

    // 1. Replay queued SOS alerts FIRST using stable idempotency keys
    for (const item of sosItems) {
      try {
        const res = await fetch(`/api/v1/sessions/${encodeURIComponent(item.sessionId)}/sos`, {
          method: 'POST',
          credentials: 'include',
          headers: { ...baseHeaders, 'x-idempotency-key': item.id },
          body: JSON.stringify({ message: item.message }),
        });

        if (res.ok) {
          await deleteRecord(db, SOS_STORE, item.id);
          sosSent += 1;
          continue;
        }
        if (res.status === 401) {
          authRequired = true;
          break;
        }
        const errBody = await res.json().catch(() => null);
        const errMsg = (errBody && errBody.message) || `Server rejected SOS (${res.status}).`;
        if (res.status === 400 || res.status === 404 || res.status === 410) {
          await putRecord(db, SOS_STORE, {
            ...item,
            status: 'failed',
            attempts: (item.attempts || 0) + 1,
            lastError: errMsg,
          });
          sosFailed += 1;
          continue;
        }
        await putRecord(db, SOS_STORE, {
          ...item,
          status: 'pending',
          attempts: (item.attempts || 0) + 1,
          lastError: errMsg,
        });
        retryNeeded = true;
      } catch {
        await putRecord(db, SOS_STORE, {
          ...item,
          status: 'pending',
          attempts: (item.attempts || 0) + 1,
          lastError: 'Network unreachable.',
        });
        retryNeeded = true;
        break;
      }
    }

    // 2. Replay queued GPS pings in flat <=100-item batches
    if (!authRequired && !retryNeeded && pingItems.length > 0) {
      const sessionIds = Array.from(new Set(pingItems.map((item) => item.sessionId)));
      for (const sessionId of sessionIds) {
        const group = pingItems.filter((item) => item.sessionId === sessionId);
        for (let offset = 0; offset < group.length; offset += MAX_BATCH_PINGS) {
          const chunk = group.slice(offset, offset + MAX_BATCH_PINGS);
          const validPairs = [];
          for (const item of chunk) {
            const body = toBatchPingItem(item);
            if (body) {
              validPairs.push({ item, body });
            } else {
              await deleteRecord(db, PINGS_STORE, item.id);
            }
          }
          if (validPairs.length === 0) continue;

          try {
            const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}/pings/batch`, {
              method: 'POST',
              credentials: 'include',
              headers: baseHeaders,
              body: JSON.stringify({ pings: validPairs.map((p) => p.body) }),
            });
            if (res.ok) {
              await Promise.all(validPairs.map((p) => deleteRecord(db, PINGS_STORE, p.item.id)));
              pingsSent += validPairs.length;
              continue;
            }
            if (res.status === 401) {
              authRequired = true;
              break;
            }
            if (res.status === 400 || res.status === 404 || res.status === 410) {
              await Promise.all(validPairs.map((p) => deleteRecord(db, PINGS_STORE, p.item.id)));
              continue;
            }
            retryNeeded = true;
            break;
          } catch {
            retryNeeded = true;
            break;
          }
        }
        if (authRequired || retryNeeded) break;
      }
    }

    const remainingSos = await readAll(db, SOS_STORE);
    await notifyClients({
      type: 'SAFEROAM_SYNC_COMPLETE',
      sosSent,
      sosFailed,
      sosRemaining: remainingSos.length,
      pingsSent,
      authRequired,
      retryNeeded,
    });

    if (remainingSos.length > 0 && self.registration && typeof self.registration.showNotification === 'function') {
      await self.registration
        .showNotification('SOS has NOT been sent', {
          body: 'SafeRoam could not deliver your queued SOS yet. Open the app to retry, or call/text 112 directly.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'saferoam-offline-sos-unsent',
          requireInteraction: true,
          data: { responseUrl: '/?view=home' },
        })
        .catch(() => undefined);
    }

    if (retryNeeded) {
      throw new Error('Transient failure while replaying offline queue');
    }
  } finally {
    try {
      db.close();
    } catch {
      // Ignore close error
    }
  }
}

self.addEventListener('sync', (event) => {
  if (!event || event.tag !== OFFLINE_SYNC_TAG) return;
  const run = () => replayOfflineQueue();
  const locks = typeof self !== 'undefined' && self.navigator && self.navigator.locks ? self.navigator.locks : null;
  if (locks && typeof locks.request === 'function') {
    event.waitUntil(locks.request(OFFLINE_FLUSH_LOCK, run));
  } else {
    event.waitUntil(run());
  }
});

self.addEventListener('push', (event) => {
  const payload = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(payload.notification?.title ?? 'SafeRoam alert', {
      body: payload.notification?.body ?? 'Open SafeRoam for details.',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.data?.alertId ?? 'saferoam-alert',
      requireInteraction: payload.data?.severity === 'critical',
      data: payload.data ?? {},
    })
  );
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
