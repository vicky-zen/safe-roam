import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Shared in-memory IDBFactory source (serialized into --experimental-strip-types subprocesses and VM sandbox)
const FAKE_IDB_SOURCE = `
function createFakeIndexedDB() {
  const databases = new Map();

  function clone(val) {
    return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
  }

  function makeRequest(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      try {
        executor(req);
      } catch (err) {
        req.error = err;
        if (typeof req.onerror === 'function') req.onerror({ target: req });
      }
    });
    return req;
  }

  function makeStoreHandle(storeMap, txState) {
    return {
      put(value) {
        return makeRequest((req) => {
          const copy = clone(value);
          storeMap.set(copy.id, copy);
          req.result = copy.id;
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          txState.scheduleComplete();
        });
      },
      get(key) {
        return makeRequest((req) => {
          req.result = clone(storeMap.get(key));
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          txState.scheduleComplete();
        });
      },
      getAll() {
        return makeRequest((req) => {
          req.result = Array.from(storeMap.values()).map(clone);
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          txState.scheduleComplete();
        });
      },
      delete(key) {
        return makeRequest((req) => {
          storeMap.delete(key);
          req.result = undefined;
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          txState.scheduleComplete();
        });
      },
      clear() {
        return makeRequest((req) => {
          storeMap.clear();
          req.result = undefined;
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
          txState.scheduleComplete();
        });
      },
    };
  }

  function makeDatabase(record) {
    return {
      get name() { return record.name; },
      get version() { return record.version; },
      objectStoreNames: {
        contains(storeName) { return record.stores.has(storeName); },
      },
      createObjectStore(storeName) {
        if (!record.stores.has(storeName)) record.stores.set(storeName, new Map());
        return { keyPath: 'id' };
      },
      transaction(storeNames, _mode) {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        let scheduled = false;
        let completed = false;
        const tx = { error: null, oncomplete: null, onerror: null };
        const txState = {
          scheduleComplete() {
            if (scheduled || completed) return;
            scheduled = true;
            setTimeout(() => {
              if (completed) return;
              completed = true;
              if (typeof tx.oncomplete === 'function') tx.oncomplete({ target: tx });
            }, 0);
          },
        };
        tx.objectStore = (name) => {
          if (!names.includes(name) || !record.stores.has(name)) {
            throw new Error('Object store not found in transaction: ' + name);
          }
          return makeStoreHandle(record.stores.get(name), txState);
        };
        return tx;
      },
      close() {},
    };
  }

  return {
    _databases: databases,
    seed(name, version, storeData) {
      const stores = new Map();
      for (const [storeName, records] of Object.entries(storeData)) {
        const map = new Map();
        for (const r of records) map.set(r.id, clone(r));
        stores.set(storeName, map);
      }
      databases.set(name, { name, version, stores });
    },
    dump(name) {
      const rec = databases.get(name);
      if (!rec) return null;
      const out = { version: rec.version, stores: {} };
      for (const [k, m] of rec.stores.entries()) {
        out.stores[k] = Array.from(m.values()).map(clone);
      }
      return out;
    },
    open(name, version) {
      return makeRequest((req) => {
        let rec = databases.get(name);
        const targetVersion = version ?? (rec ? rec.version : 1);
        const needsUpgrade = !rec || targetVersion > rec.version;
        if (!rec) {
          rec = { name, version: targetVersion, stores: new Map() };
          databases.set(name, rec);
        }
        const db = makeDatabase(rec);
        req.result = db;
        if (needsUpgrade) {
          rec.version = targetVersion;
          if (typeof req.onupgradeneeded === 'function') req.onupgradeneeded({ target: req });
        }
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
      });
    },
  };
}
`;

function runTsScenario(body) {
  const script = `
    import assert from 'node:assert/strict';
    ${FAKE_IDB_SOURCE}
    ${body}
  `;
  execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
    cwd: ROOT,
    stdio: 'pipe',
    encoding: 'utf8',
  });
}

function createFakeIndexedDBInProcess() {
  return vm.runInNewContext(`${FAKE_IDB_SOURCE}\ncreateFakeIndexedDB();`, {
    queueMicrotask,
    setTimeout,
  });
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 24, `${filePath} is too small to be a valid PNG`);
  assert.deepEqual(buf.subarray(0, 8), pngSignature, `${filePath} must have a valid PNG signature`);
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', `${filePath} must begin with IHDR chunk`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('Offline queue: IndexedDB v1->v2 upgrade preserves pings and creates sos store', () => {
  runTsScenario(`
    import { queuedPings, queuedSos, queueSos, OFFLINE_DB_NAME, OFFLINE_DB_VERSION } from './apps/web-client/src/lib/pingQueue.ts';

    const idb = createFakeIndexedDB();
    idb.seed(OFFLINE_DB_NAME, 1, {
      pings: [{ id: 'ping-v1-1', sessionId: 'sess-1', capturedAt: 1000, payload: { lat: 12.97, lng: 77.59 } }],
    });

    const pings = await queuedPings({ indexedDB: idb });
    assert.equal(pings.length, 1);
    assert.equal(pings[0].id, 'ping-v1-1');

    await queueSos(
      { id: 'sos-1', sessionId: 'sess-1', message: 'Help me', source: 'manual', capturedAt: 2000, lastLat: 12.97, lastLng: 77.59 },
      { indexedDB: idb }
    );

    const sosItems = await queuedSos({ indexedDB: idb });
    assert.equal(sosItems.length, 1);
    assert.equal(sosItems[0].status, 'pending');

    const dump = idb.dump(OFFLINE_DB_NAME);
    assert.equal(dump.version, OFFLINE_DB_VERSION);
    assert.equal(dump.stores.pings.length, 1);
    assert.equal(dump.stores.sos.length, 1);
  `);
});

test('Offline queue: offline mode skips network flush and builds safe direct call/SMS URIs', () => {
  runTsScenario(`
    import {
      queueSos,
      queuePing,
      flushOfflineQueue,
      sanitizeDialNumber,
      buildEmergencyTelUri,
      buildEmergencySmsUri,
      formatOfflineSosSmsBody,
    } from './apps/web-client/src/lib/pingQueue.ts';

    const idb = createFakeIndexedDB();
    let fetchCalls = 0;

    await queueSos(
      { id: 'sos-offline-1', sessionId: 'sess-off', message: 'Manual SOS', source: 'manual', capturedAt: 100, lastLat: 12.9716, lastLng: 77.5946 },
      { indexedDB: idb }
    );
    await queuePing(
      { id: 'ping-offline-1', sessionId: 'sess-off', capturedAt: 101, payload: { lat: 12.9716, lng: 77.5946 } },
      { indexedDB: idb }
    );

    const res = await flushOfflineQueue({
      indexedDB: idb,
      onLine: () => false,
      fetch: async () => { fetchCalls += 1; throw new Error('Should not call fetch offline'); },
    });

    assert.equal(res.skippedOffline, true);
    assert.equal(res.sosRemaining, 1);
    assert.equal(res.pingsRemaining, 1);
    assert.equal(fetchCalls, 0);

    // Direct call/SMS URI sanitization
    assert.equal(sanitizeDialNumber('+91 (987) 654-3210;ext=bad'), '+919876543210');
    assert.equal(buildEmergencyTelUri('+91 98765-43210<script>'), 'tel:+919876543210');
    assert.equal(buildEmergencyTelUri('abc'), 'tel:112');

    const body = formatOfflineSosSmsBody({ lastLat: 12.97161, lastLng: 77.59462, userName: 'Asha' });
    assert.match(body, /Asha/);
    assert.match(body, /could not send/i);
    assert.match(body, /12\\.97161,77\\.59462/);

    const smsUri = buildEmergencySmsUri('+91 98765-43210', body);
    assert.ok(smsUri.startsWith('sms:+919876543210?body='));
    assert.ok(decodeURIComponent(smsUri.split('?body=')[1]).includes('12.97161,77.59462'));
  `);
});

test('Background Sync: registers when supported and falls back cleanly when unsupported or rejected', () => {
  runTsScenario(`
    import { requestBackgroundSync, OFFLINE_SYNC_TAG } from './apps/web-client/src/lib/pingQueue.ts';

    const registeredTags = [];
    const ok = await requestBackgroundSync({
      sync: { register: async (tag) => { registeredTags.push(tag); } },
    });
    assert.equal(ok, 'registered');
    assert.deepEqual(registeredTags, [OFFLINE_SYNC_TAG]);

    // Unsupported browser (no SyncManager on ServiceWorkerRegistration)
    const unsupported = await requestBackgroundSync({});
    assert.equal(unsupported, 'unsupported');

    // Registration rejected
    const failed = await requestBackgroundSync({
      sync: { register: async () => { throw new Error('Background Sync denied'); } },
    });
    assert.equal(failed, 'failed');
  `);
});

test('Reconnect replay: flushes SOS before pings using flat <=100-item batches and drops invalid coordinates', () => {
  runTsScenario(`
    import { queueSos, queuePing, queuedSos, queuedPings, flushOfflineQueue } from './apps/web-client/src/lib/pingQueue.ts';

    const idb = createFakeIndexedDB();
    await queueSos(
      { id: 'sos-prio-1', sessionId: 'sess-r1', message: 'Emergency!', source: 'shake', capturedAt: 5000 },
      { indexedDB: idb }
    );
    // Queue 150 valid pings + 1 invalid coordinate ping
    for (let i = 0; i < 150; i += 1) {
      await queuePing(
        { id: 'p-' + i, sessionId: 'sess-r1', capturedAt: 1000 + i, payload: { lat: 12.97 + i * 0.0001, lng: 77.59, accuracy: 8 } },
        { indexedDB: idb }
      );
    }
    await queuePing(
      { id: 'p-bad', sessionId: 'sess-r1', capturedAt: 9999, payload: { lat: 999, lng: 77.59 } },
      { indexedDB: idb }
    );

    const calls = [];
    const mockFetch = async (url, init = {}) => {
      const urlStr = String(url);
      calls.push({ url: urlStr, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
      if (urlStr.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ success: true, data: { csrfToken: 'csrf-tok-1' } }), { status: 200 });
      }
      if (urlStr.endsWith('/sos')) {
        return new Response(JSON.stringify({ success: true, data: { alertId: 'a-1', deduplicated: false } }), { status: 201 });
      }
      if (urlStr.endsWith('/pings/batch')) {
        return new Response(JSON.stringify({ success: true, data: { accepted: init.body ? JSON.parse(init.body).pings.length : 0, deduplicated: 0 } }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    };

    const result = await flushOfflineQueue({ indexedDB: idb, onLine: () => true, fetch: mockFetch });
    assert.equal(result.sosSent, 1);
    assert.equal(result.sosFailed, 0);
    assert.equal(result.sosRemaining, 0);
    assert.equal(result.pingsSent, 150);
    assert.equal(result.pingsDropped, 1);
    assert.equal(result.pingsRemaining, 0);

    const postCalls = calls.filter((c) => c.method === 'POST');
    assert.equal(postCalls.length, 3);
    assert.equal(postCalls[0].url, '/api/v1/sessions/sess-r1/sos');
    assert.equal(postCalls[0].headers['x-idempotency-key'], 'sos-prio-1');
    assert.equal(postCalls[0].headers['x-csrf-token'], 'csrf-tok-1');

    // Canonical flat batching: 100 then 50
    assert.equal(postCalls[1].url, '/api/v1/sessions/sess-r1/pings/batch');
    assert.equal(postCalls[1].body.pings.length, 100);
    assert.equal(postCalls[2].body.pings.length, 50);
    assert.equal(typeof postCalls[1].body.pings[0].lat, 'number');
    assert.equal(typeof postCalls[1].body.pings[0].lng, 'number');
    assert.equal(postCalls[1].body.pings[0].idempotencyKey, 'p-0');
    assert.equal('ping' in postCalls[1].body.pings[0], false, 'Must use flat batchPingsBodySchema format');

    assert.equal((await queuedSos({ indexedDB: idb })).length, 0);
    assert.equal((await queuedPings({ indexedDB: idb })).length, 0);
  `);
});

test('Auth and failure semantics: 401 retains SOS, 404 marks failed, 503 keeps pending, clearOfflineQueue wipes both stores', () => {
  runTsScenario(`
    import { queueSos, queuePing, queuedSos, queuedPings, flushOfflineQueue, clearOfflineQueue } from './apps/web-client/src/lib/pingQueue.ts';

    // 1. 401 stops and retains both SOS and pings
    {
      const idb = createFakeIndexedDB();
      await queueSos({ id: 'sos-401', sessionId: 's1', message: 'Help', source: 'manual', capturedAt: 1 }, { indexedDB: idb });
      await queuePing({ id: 'p-401', sessionId: 's1', capturedAt: 2, payload: { lat: 12.97, lng: 77.59 } }, { indexedDB: idb });

      const res = await flushOfflineQueue({
        indexedDB: idb,
        onLine: () => true,
        csrfToken: 'tok',
        fetch: async () => new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }),
      });
      assert.equal(res.authRequired, true);
      assert.equal(res.sosRemaining, 1);
      assert.equal(res.pingsRemaining, 1);
      assert.equal((await queuedSos({ indexedDB: idb }))[0].status, 'pending');
    }

    // 2. 404 marks SOS as failed (never silently deleted)
    {
      const idb = createFakeIndexedDB();
      await queueSos({ id: 'sos-404', sessionId: 's-ended', message: 'Help', source: 'manual', capturedAt: 1 }, { indexedDB: idb });

      const res = await flushOfflineQueue({
        indexedDB: idb,
        onLine: () => true,
        csrfToken: 'tok',
        fetch: async () => new Response(JSON.stringify({ message: 'Session ended' }), { status: 404 }),
      });
      assert.equal(res.sosFailed, 1);
      assert.equal(res.sosRemaining, 1);
      const stored = (await queuedSos({ indexedDB: idb }))[0];
      assert.equal(stored.status, 'failed');
      assert.equal(stored.attempts, 1);
      assert.match(stored.lastError, /Session ended/);
    }

    // 3. 503 keeps SOS pending with incremented attempts
    {
      const idb = createFakeIndexedDB();
      await queueSos({ id: 'sos-503', sessionId: 's-live', message: 'Help', source: 'manual', capturedAt: 1 }, { indexedDB: idb });

      const res = await flushOfflineQueue({
        indexedDB: idb,
        onLine: () => true,
        csrfToken: 'tok',
        fetch: async () => new Response(JSON.stringify({ message: 'Temporarily unavailable' }), { status: 503 }),
      });
      assert.equal(res.sosSent, 0);
      assert.equal(res.sosFailed, 0);
      const stored = (await queuedSos({ indexedDB: idb }))[0];
      assert.equal(stored.status, 'pending');
      assert.equal(stored.attempts, 1);
    }

    // 4. clearOfflineQueue clears both stores
    {
      const idb = createFakeIndexedDB();
      await queueSos({ id: 'sos-clr', sessionId: 's1', message: 'Help', source: 'manual', capturedAt: 1 }, { indexedDB: idb });
      await queuePing({ id: 'p-clr', sessionId: 's1', capturedAt: 2, payload: { lat: 12.97, lng: 77.59 } }, { indexedDB: idb });
      await clearOfflineQueue({ indexedDB: idb });
      assert.equal((await queuedSos({ indexedDB: idb })).length, 0);
      assert.equal((await queuedPings({ indexedDB: idb })).length, 0);
    }
  `);
});

test('Service Worker sync handler: replays SOS then pings, notifies clients, and warns on unsent SOS', async () => {
  const swPath = path.join(ROOT, 'apps/web-client/public/firebase-messaging-sw.js');
  const swCode = fs.readFileSync(swPath, 'utf8');

  async function runSwScenario(mode) {
    const idb = createFakeIndexedDBInProcess();
    idb.seed('saferoam-offline', 2, {
      sos: [{ id: 'sw-sos-1', sessionId: 'sess-sw', message: 'SW Help', source: 'manual', capturedAt: 100, status: 'pending', attempts: 0 }],
      pings: [{ id: 'sw-ping-1', sessionId: 'sess-sw', capturedAt: 101, payload: { lat: 12.97, lng: 77.59 } }],
    });

    const listeners = new Map();
    const fetchCalls = [];
    const clientMessages = [];
    const notifications = [];

    const selfMock = {
      location: { origin: 'https://saferoam.test' },
      navigator: { locks: { request: (_name, fn) => fn() } },
      addEventListener: (type, fn) => listeners.set(type, fn),
      skipWaiting: () => {},
      clients: {
        claim: async () => {},
        matchAll: async () => [{ postMessage: (msg) => clientMessages.push(msg) }],
        openWindow: async () => {},
      },
      registration: {
        showNotification: async (title, opts) => { notifications.push({ title, opts }); },
      },
    };

    const sandbox = {
      self: selfMock,
      clients: selfMock.clients,
      indexedDB: idb,
      caches: {
        open: async () => ({ addAll: async () => {}, put: async () => {} }),
        keys: async () => [],
        delete: async () => true,
        match: async () => undefined,
      },
      Response,
      URL,
      Set,
      Promise,
      Date,
      JSON,
      Number,
      Array,
      encodeURIComponent,
      fetch: async (url, init = {}) => {
        const urlStr = String(url);
        fetchCalls.push({ url: urlStr, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
        if (urlStr.endsWith('/auth/csrf')) {
          return new Response(JSON.stringify({ success: true, data: { csrfToken: 'sw-csrf' } }), { status: 200 });
        }
        if (mode === 'transient-error') {
          return new Response(JSON.stringify({ message: 'Service unavailable' }), { status: 503 });
        }
        if (urlStr.endsWith('/sos')) {
          return new Response(JSON.stringify({ success: true, data: { alertId: 'sw-alert-1' } }), { status: 201 });
        }
        return new Response(JSON.stringify({ success: true, data: { accepted: 1, deduplicated: 0 } }), { status: 200 });
      },
    };

    vm.runInNewContext(swCode, sandbox, { filename: 'firebase-messaging-sw.js' });
    const syncHandler = listeners.get('sync');
    assert.equal(typeof syncHandler, 'function', 'Service worker must register a sync listener');

    let waitPromise = null;
    syncHandler({
      tag: 'saferoam-offline-sync',
      waitUntil: (p) => { waitPromise = p; },
    });
    assert.ok(waitPromise, 'sync handler must call event.waitUntil');

    let rejected = null;
    try {
      await waitPromise;
    } catch (err) {
      rejected = err;
    }

    return { idb, fetchCalls, clientMessages, notifications, rejected };
  }

  // Case A: Reconnect succeeds
  const ok = await runSwScenario('ok');
  assert.equal(ok.rejected, null);
  const okPosts = ok.fetchCalls.filter((c) => c.method === 'POST');
  assert.equal(okPosts.length, 2);
  assert.equal(okPosts[0].url, '/api/v1/sessions/sess-sw/sos');
  assert.equal(okPosts[0].headers['x-idempotency-key'], 'sw-sos-1');
  assert.equal(okPosts[1].url, '/api/v1/sessions/sess-sw/pings/batch');
  assert.equal(okPosts[1].body.pings[0].idempotencyKey, 'sw-ping-1');
  assert.equal(ok.clientMessages[0].type, 'SAFEROAM_SYNC_COMPLETE');
  assert.equal(ok.clientMessages[0].sosSent, 1);
  assert.equal(ok.clientMessages[0].pingsSent, 1);
  assert.equal(ok.notifications.length, 0);
  assert.equal(ok.idb.dump('saferoam-offline').stores.sos.length, 0);
  assert.equal(ok.idb.dump('saferoam-offline').stores.pings.length, 0);

  // Case B: Transient 503 warns user and rejects waitUntil so Background Sync retries
  const err = await runSwScenario('transient-error');
  assert.ok(err.rejected, 'Transient failure must reject waitUntil so Background Sync retries');
  assert.equal(err.idb.dump('saferoam-offline').stores.sos.length, 1);
  assert.equal(err.notifications.length, 1);
  assert.equal(err.notifications[0].title, 'SOS has NOT been sent');
  assert.match(err.notifications[0].opts.body, /112/);
  assert.equal(err.clientMessages[0].retryNeeded, true);
});

test('Duplicate replay idempotency: real journey-service deduplicates replayed SOS and ping batch', async () => {
  const { createJourneyApp } = await import('../services/journey-service/dist/app.js');
  const { signGatewayIdentityHeaders } = await import('../packages/contracts/dist/index.js');

  const internalAuthSecret = 'offline-test-internal-secret-value-123456';
  const app = createJourneyApp({
    port: 0,
    encryptionKey: Buffer.alloc(32, 9),
    internalAuthSecret,
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  const authHeaders = () =>
    signGatewayIdentityHeaders(
      { userId: 'user-replay-1', isAdmin: false, isDuress: false, mfaVerified: false, role: 'user' },
      internalAuthSecret
    );

  try {
    const startRes = await fetch(`${baseUrl}/sessions/start`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ expectedDurationS: 1800, originLat: 12.9716, originLng: 77.5946 }),
    });
    assert.equal(startRes.status, 201);
    const { sessionId } = (await startRes.json()).data;

    // Duplicate SOS replay with identical x-idempotency-key
    const sosKey = 'offline-sos-idem-key-1';
    const sos1 = await fetch(`${baseUrl}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json', 'x-idempotency-key': sosKey },
      body: JSON.stringify({ message: 'Queued offline SOS' }),
    });
    const sos1Body = await sos1.json();
    assert.equal(sos1.status, 201);
    assert.equal(sos1Body.data.deduplicated, false);

    const sos2 = await fetch(`${baseUrl}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json', 'x-idempotency-key': sosKey },
      body: JSON.stringify({ message: 'Queued offline SOS' }),
    });
    const sos2Body = await sos2.json();
    assert.equal(sos2.status, 200);
    assert.equal(sos2Body.data.deduplicated, true);
    assert.equal(sos2Body.data.alertId, sos1Body.data.alertId);

    // Duplicate batch ping replay with identical idempotencyKeys
    const pingsPayload = {
      pings: [
        { lat: 12.9717, lng: 77.5947, idempotencyKey: 'replay-ping-1', recordedAt: new Date().toISOString() },
        { lat: 12.9718, lng: 77.5948, idempotencyKey: 'replay-ping-2', recordedAt: new Date().toISOString() },
      ],
    };
    const b1 = await fetch(`${baseUrl}/sessions/${sessionId}/pings/batch`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify(pingsPayload),
    });
    const b1Body = await b1.json();
    assert.equal(b1.status, 200);
    assert.equal(b1Body.data.accepted, 2);
    assert.equal(b1Body.data.deduplicated, 0);

    const b2 = await fetch(`${baseUrl}/sessions/${sessionId}/pings/batch`, {
      method: 'POST',
      headers: { ...authHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify(pingsPayload),
    });
    const b2Body = await b2.json();
    assert.equal(b2.status, 200);
    assert.equal(b2Body.data.accepted, 0);
    assert.equal(b2Body.data.deduplicated, 2);
  } finally {
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('Duplicate replay idempotency: mock-api.ts deduplicates replayed SOS and ping batch', () => {
  runTsScenario(`
    import http from 'node:http';
    import { createMockApiMiddleware } from './apps/web-client/mock-api.ts';

    const middleware = createMockApiMiddleware();
    const server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: 'No route' }));
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;

    let cookie = '';
    let csrf = '';
    function mergeCookies(headers) {
      const map = new Map();
      for (const pair of cookie.split(';')) {
        const i = pair.indexOf('=');
        if (i > 0) map.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
      for (const h of headers || []) {
        const first = h.split(';')[0];
        const i = first.indexOf('=');
        if (i > 0) map.set(first.slice(0, i).trim(), first.slice(i + 1).trim());
      }
      cookie = Array.from(map.entries()).map(([k, v]) => k + '=' + v).join('; ');
    }

    async function call(method, urlPath, body, extraHeaders = {}) {
      const headers = { ...extraHeaders };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (cookie) headers['Cookie'] = cookie;
      if (csrf && method !== 'GET') headers['x-csrf-token'] = csrf;
      const res = await fetch(base + urlPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      mergeCookies(res.headers.getSetCookie ? res.headers.getSetCookie() : []);
      return { status: res.status, data: await res.json() };
    }

    try {
      csrf = (await call('GET', '/api/v1/auth/csrf')).data.data.csrfToken;
      assert.equal((await call('POST', '/api/v1/auth/login', { email: 'asha@saferoam.app', password: 'SafeRoam2026!' })).status, 200);
      const start = await call('POST', '/api/v1/sessions/start', { expectedDurationS: 1800, originLat: 12.97, originLng: 77.59 });
      assert.equal(start.status, 201);
      const sessionId = start.data.data.sessionId;
      const beforeActive = await call('GET', '/api/v1/sessions/active');
      const initialPingCount = beforeActive.data.data.pingCount ?? 0;

      const sos1 = await call('POST', '/api/v1/sessions/' + sessionId + '/sos', { message: 'Help offline' }, { 'x-idempotency-key': 'mock-sos-k1' });
      assert.equal(sos1.status, 201);
      assert.equal(sos1.data.data.deduplicated, false);

      const sos2 = await call('POST', '/api/v1/sessions/' + sessionId + '/sos', { message: 'Help offline' }, { 'x-idempotency-key': 'mock-sos-k1' });
      assert.equal(sos2.status, 200);
      assert.equal(sos2.data.data.deduplicated, true);
      assert.equal(sos2.data.data.alertId, sos1.data.data.alertId);

      const batchPayload = {
        pings: [
          { lat: 12.971, lng: 77.591, idempotencyKey: 'mock-p-1', recordedAt: new Date().toISOString() },
          { lat: 12.972, lng: 77.592, idempotencyKey: 'mock-p-2', recordedAt: new Date().toISOString() },
        ],
      };
      const b1 = await call('POST', '/api/v1/sessions/' + sessionId + '/pings/batch', batchPayload);
      assert.equal(b1.status, 200);
      assert.equal(b1.data.data.accepted, 2);
      assert.equal(b1.data.data.deduplicated, 0);

      const b2 = await call('POST', '/api/v1/sessions/' + sessionId + '/pings/batch', batchPayload);
      assert.equal(b2.status, 200);
      assert.equal(b2.data.data.accepted, 0);
      assert.equal(b2.data.data.deduplicated, 2);

      const active = await call('GET', '/api/v1/sessions/active');
      assert.equal(active.data.data.pingCount, initialPingCount + 2, 'Duplicate batch replay must not inflate pingCount');
    } finally {
      server.close();
    }
  `);
});

test('PWA assets: manifest, icons, maskable asset precaching, and offline.html emergency fallbacks are valid', () => {
  const pub = path.join(ROOT, 'apps/web-client/public');
  const manifest = JSON.parse(fs.readFileSync(path.join(pub, 'manifest.webmanifest'), 'utf8'));

  assert.equal(manifest.id, '/');
  assert.ok(manifest.name && manifest.name.length > 0);
  assert.ok(manifest.short_name && manifest.short_name.length <= 12);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');

  const iconEntries = manifest.icons || [];
  assert.ok(iconEntries.some((i) => i.src === '/pwa-192x192.png' && i.purpose === 'any'));
  assert.ok(iconEntries.some((i) => i.src === '/pwa-512x512.png' && i.purpose === 'any'));
  assert.ok(iconEntries.some((i) => i.src === '/pwa-maskable-512x512.png' && i.purpose === 'maskable'));
  assert.ok(!iconEntries.some((i) => typeof i.purpose === 'string' && i.purpose.includes('any') && i.purpose.includes('maskable')));

  assert.deepEqual(readPngDimensions(path.join(pub, 'pwa-192x192.png')), { width: 192, height: 192 });
  assert.deepEqual(readPngDimensions(path.join(pub, 'pwa-512x512.png')), { width: 512, height: 512 });
  assert.deepEqual(readPngDimensions(path.join(pub, 'pwa-maskable-512x512.png')), { width: 512, height: 512 });
  assert.deepEqual(readPngDimensions(path.join(pub, 'apple-touch-icon.png')), { width: 180, height: 180 });

  const sw = fs.readFileSync(path.join(pub, 'firebase-messaging-sw.js'), 'utf8');
  assert.ok(sw.includes("'/pwa-maskable-512x512.png'"), 'SW must precache maskable icon');

  const offlineHtml = fs.readFileSync(path.join(pub, 'offline.html'), 'utf8');
  assert.match(offlineHtml, /NOT.*sent/i);
  assert.ok(offlineHtml.includes('href="tel:112"'), 'offline.html must offer tel:112');
  assert.ok(offlineHtml.includes('href="sms:112'), 'offline.html must offer sms:112');
});
