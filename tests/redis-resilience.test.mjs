import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import {
  closeRedisClient,
  createRedisClient,
  InMemoryEventBroker,
  SLIDING_WINDOW_LOCKOUT_CHECK_LUA,
  SLIDING_WINDOW_LOCKOUT_RECORD_LUA,
  SLIDING_WINDOW_RATE_LIMIT_LUA,
  signSessionToken,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';

const SIGNING_SECRET = 'test-redis-resilience-jwt-secret-32chars!';
const INTERNAL_SECRET = 'test-redis-resilience-internal-secret-32!';
const ENCRYPTION_KEY = crypto.randomBytes(32);
const MFA_KEY = crypto.randomBytes(32);

function createControlledClock(initialIso = '2026-12-18T12:00:00.000Z') {
  let currentMs = Date.parse(initialIso);
  return {
    now: () => currentMs,
    advanceMs: (ms) => {
      currentMs += ms;
      return currentMs;
    },
  };
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body };
}

function encodeResp(value) {
  if (value === null || value === undefined) return Buffer.from('$-1\r\n');
  if (typeof value === 'number') return Buffer.from(`:${Math.trunc(value)}\r\n`);
  if (typeof value === 'string') {
    const buf = Buffer.from(value, 'utf8');
    return Buffer.concat([Buffer.from(`$${buf.length}\r\n`), buf, Buffer.from('\r\n')]);
  }
  if (Array.isArray(value)) {
    const parts = [Buffer.from(`*${value.length}\r\n`)];
    for (const item of value) {
      parts.push(encodeResp(item));
    }
    return Buffer.concat(parts);
  }
  if (value instanceof Error) {
    return Buffer.from(`-ERR ${value.message}\r\n`);
  }
  return Buffer.from(`+${String(value.simple)}\r\n`);
}

function parseRespCommands(state) {
  const commands = [];
  let buf = state.buffer;

  while (buf.length > 0) {
    if (buf[0] === 0x2a /* '*' */) {
      const headerEnd = buf.indexOf('\r\n');
      if (headerEnd === -1) break;
      const argc = Number.parseInt(buf.subarray(1, headerEnd).toString('ascii'), 10);
      if (!Number.isFinite(argc) || argc < 0) {
        throw new Error('Malformed RESP array header');
      }
      let offset = headerEnd + 2;
      const args = [];
      let incomplete = false;
      for (let i = 0; i < argc; i += 1) {
        if (offset >= buf.length || buf[offset] !== 0x24 /* '$' */) {
          incomplete = true;
          break;
        }
        const lenEnd = buf.indexOf('\r\n', offset);
        if (lenEnd === -1) {
          incomplete = true;
          break;
        }
        const len = Number.parseInt(buf.subarray(offset + 1, lenEnd).toString('ascii'), 10);
        const dataStart = lenEnd + 2;
        const dataEnd = dataStart + len;
        if (dataEnd + 2 > buf.length) {
          incomplete = true;
          break;
        }
        args.push(buf.subarray(dataStart, dataEnd).toString('utf8'));
        offset = dataEnd + 2;
      }
      if (incomplete) break;
      commands.push(args);
      buf = buf.subarray(offset);
    } else {
      const lineEnd = buf.indexOf('\r\n');
      if (lineEnd === -1) break;
      const line = buf.subarray(0, lineEnd).toString('utf8').trim();
      buf = buf.subarray(lineEnd + 2);
      if (line) commands.push(line.split(/\s+/));
    }
  }

  state.buffer = buf;
  return commands;
}

/**
 * In-process RESP2 TCP test server supporting the exact atomic sliding-window
 * scripts exported by @saferoam/contracts. Used only because redis-server is
 * not installed in this sandbox; clients connect over real ioredis TCP sockets.
 */
async function createTestRespServer() {
  const zsets = new Map(); // key -> Array<{ score: number, member: string }>
  const strings = new Map(); // key -> { value: string, expiresAtMs: number }
  const sockets = new Set();
  let available = true;
  let evalCount = 0;

  const getZset = (key) => {
    let entries = zsets.get(key);
    if (!entries) {
      entries = [];
      zsets.set(key, entries);
    }
    return entries;
  };

  const executeEval = (script, numKeys, rest) => {
    evalCount += 1;
    const keys = rest.slice(0, numKeys);
    const argv = rest.slice(numKeys);

    if (script === SLIDING_WINDOW_RATE_LIMIT_LUA) {
      const key = keys[0];
      const nowMs = Number(argv[0]);
      const windowMs = Number(argv[1]);
      const limit = Number(argv[2]);
      const member = String(argv[3]);

      const cutoff = nowMs - windowMs;
      const entries = getZset(key).filter((e) => e.score > cutoff);
      entries.sort((a, b) => a.score - b.score);
      zsets.set(key, entries);

      if (entries.length >= limit) {
        const oldestMs = entries[0]?.score ?? nowMs;
        return [0, 0, oldestMs + windowMs];
      }

      entries.push({ score: nowMs, member });
      const remaining = Math.max(0, limit - entries.length);
      return [1, remaining, nowMs + windowMs];
    }

    if (script === SLIDING_WINDOW_LOCKOUT_RECORD_LUA) {
      const failKey = keys[0];
      const lockKey = keys[1];
      const nowMs = Number(argv[0]);
      const windowMs = Number(argv[1]);
      const maxAttempts = Number(argv[2]);
      const lockoutMs = Number(argv[3]);
      const member = String(argv[4]);

      const cutoff = nowMs - windowMs;
      const entries = getZset(failKey).filter((e) => e.score > cutoff);
      entries.push({ score: nowMs, member });
      entries.sort((a, b) => a.score - b.score);
      zsets.set(failKey, entries);

      if (entries.length >= maxAttempts) {
        const lockedUntil = nowMs + lockoutMs;
        strings.set(lockKey, { value: String(lockedUntil), expiresAtMs: lockedUntil });
        return [entries.length, 1, lockedUntil];
      }
      return [entries.length, 0, 0];
    }

    if (script === SLIDING_WINDOW_LOCKOUT_CHECK_LUA) {
      const lockKey = keys[0];
      const nowMs = Number(argv[0]);
      const record = strings.get(lockKey);
      if (!record) return [0, 0];
      const lockedUntil = Number(record.value);
      if (Number.isFinite(lockedUntil) && lockedUntil > nowMs) {
        return [1, lockedUntil];
      }
      strings.delete(lockKey);
      return [0, 0];
    }

    return new Error('Unsupported test script');
  };

  const server = net.createServer((socket) => {
    if (!available) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    const state = { buffer: Buffer.alloc(0) };

    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
    socket.on('data', (chunk) => {
      if (!available) {
        socket.destroy();
        return;
      }
      state.buffer = Buffer.concat([state.buffer, chunk]);
      let commands = [];
      try {
        commands = parseRespCommands(state);
      } catch (err) {
        socket.write(encodeResp(err instanceof Error ? err : new Error(String(err))));
        return;
      }
      for (const args of commands) {
        const cmd = (args[0] ?? '').toUpperCase();
        if (cmd === 'PING') {
          socket.write(args[1] ? encodeResp(args[1]) : encodeResp({ simple: 'PONG' }));
        } else if (cmd === 'HELLO') {
          socket.write(encodeResp(new Error('unknown command HELLO')));
        } else if (cmd === 'CLIENT' || cmd === 'SELECT') {
          socket.write(encodeResp({ simple: 'OK' }));
        } else if (cmd === 'INFO') {
          socket.write(encodeResp('redis_version:7.0.0-test\r\n'));
        } else if (cmd === 'QUIT') {
          socket.write(encodeResp({ simple: 'OK' }));
          socket.end();
        } else if (cmd === 'DEL') {
          let deleted = 0;
          for (const key of args.slice(1)) {
            if (zsets.delete(key)) deleted += 1;
            if (strings.delete(key)) deleted += 1;
          }
          socket.write(encodeResp(deleted));
        } else if (cmd === 'EVAL') {
          const script = args[1] ?? '';
          const numKeys = Number.parseInt(args[2] ?? '0', 10);
          socket.write(encodeResp(executeEval(script, numKeys, args.slice(3))));
        } else {
          socket.write(encodeResp(new Error(`unknown command '${cmd}'`)));
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const url = `redis://127.0.0.1:${address.port}`;

  return {
    url,
    keys: () => [...new Set([...zsets.keys(), ...strings.keys()])],
    getEvalCount: () => evalCount,
    setAvailable: (next) => {
      available = next;
      if (!next) {
        for (const socket of sockets) {
          socket.destroy();
        }
        sockets.clear();
      }
    },
    close: async () => {
      available = false;
      for (const socket of sockets) {
        socket.destroy();
      }
      sockets.clear();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function waitForRedisReady(client) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const pong = await client.ping();
      if (pong === 'PONG') return;
    } catch {
      // Wait for socket reconnect.
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for ioredis connection to RESP test server.');
}

async function withEnv(overrides, fn) {
  const previous = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    previous.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = String(v);
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of previous.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('SR-11: sliding-window rate limit holds across two api-gateway replicas (alternating, concurrent burst, and partial window expiry)', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const redisA = createRedisClient(resp.url, { connectionName: 'gw-a', commandTimeoutMs: 500 });
  const redisB = createRedisClient(resp.url, { connectionName: 'gw-b', commandTimeoutMs: 500 });
  t.after(async () => {
    await closeRedisClient(redisA);
    await closeRedisClient(redisB);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(redisA), waitForRedisReady(redisB)]);

  const { replicaA, replicaB } = await withEnv(
    { RATE_LIMIT_MAX: '4', RATE_LIMIT_WINDOW_MS: '10000' },
    async () => {
      const a = createApiGatewayApp({
        port: 0,
        signingSecret: SIGNING_SECRET,
        internalAuthSecret: INTERNAL_SECRET,
        redis: redisA,
        now: clock.now,
      });
      const b = createApiGatewayApp({
        port: 0,
        signingSecret: SIGNING_SECRET,
        internalAuthSecret: INTERNAL_SECRET,
        redis: redisB,
        now: clock.now,
      });
      return { replicaA: a, replicaB: b };
    }
  );
  const portA = await replicaA.listen(0);
  const portB = await replicaB.listen(0);
  t.after(async () => {
    await replicaA.stop();
    await replicaB.stop();
  });

  const ip = '203.0.113.10';
  const hit = (port, clientIp = ip) =>
    jsonFetch(`http://127.0.0.1:${port}/api/v1/config/client`, {
      headers: { 'x-forwarded-for': clientIp },
    });

  // 2 requests at t=0 across A and B
  const r1 = await hit(portA);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get('x-ratelimit-remaining'), '3');

  const r2 = await hit(portB);
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get('x-ratelimit-remaining'), '2');

  // Advance partway through the 10s window, then send 2 more requests across A and B
  clock.advanceMs(6000);
  const r3 = await hit(portA);
  assert.equal(r3.status, 200);
  assert.equal(r3.headers.get('x-ratelimit-remaining'), '1');

  const r4 = await hit(portB);
  assert.equal(r4.status, 200);
  assert.equal(r4.headers.get('x-ratelimit-remaining'), '0');

  // 5th request rejected on either replica with Retry-After
  const r5 = await hit(portA);
  assert.equal(r5.status, 429);
  assert.ok(Number(r5.headers.get('retry-after')) >= 1);

  const r6 = await hit(portB);
  assert.equal(r6.status, 429);

  // Another client IP is isolated and unaffected
  const otherIp = await hit(portB, '198.51.100.77');
  assert.equal(otherIp.status, 200);
  assert.equal(otherIp.headers.get('x-ratelimit-remaining'), '3');

  // Sliding window proof: advance 4000ms (total 10000ms since r1/r2, but only 4000ms since r3/r4).
  // Exactly 2 slots (r1 and r2) expire, NOT all 4.
  clock.advanceMs(4000);
  const r7 = await hit(portB);
  assert.equal(r7.status, 200);
  assert.equal(r7.headers.get('x-ratelimit-remaining'), '1');

  const r8 = await hit(portA);
  assert.equal(r8.status, 200);
  assert.equal(r8.headers.get('x-ratelimit-remaining'), '0');

  const r9 = await hit(portB);
  assert.equal(r9.status, 429);

  // Concurrent burst across both replicas enforces exact shared cap of 4
  const burstIp = '192.0.2.55';
  const burstResults = await Promise.all([
    hit(portA, burstIp),
    hit(portB, burstIp),
    hit(portA, burstIp),
    hit(portB, burstIp),
    hit(portA, burstIp),
    hit(portB, burstIp),
    hit(portA, burstIp),
    hit(portB, burstIp),
  ]);
  const allowedCount = burstResults.filter((r) => r.status === 200).length;
  const limitedCount = burstResults.filter((r) => r.status === 429).length;
  assert.equal(allowedCount, 4);
  assert.equal(limitedCount, 4);

  // Redis keys must store hashed identifiers, never raw client IPs
  const keys = resp.keys();
  assert.ok(keys.length >= 3);
  for (const key of keys) {
    assert.equal(key.includes(ip), false);
    assert.equal(key.includes(burstIp), false);
  }
});

test('SR-11: account lockout holds across two identity-service replicas with hashed keys, sliding expiry, and clear on login', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const sharedRepo = new InMemoryIdentityRepository();
  const redisA = createRedisClient(resp.url, { connectionName: 'id-a', commandTimeoutMs: 500 });
  const redisB = createRedisClient(resp.url, { connectionName: 'id-b', commandTimeoutMs: 500 });
  t.after(async () => {
    await closeRedisClient(redisA);
    await closeRedisClient(redisB);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(redisA), waitForRedisReady(redisB)]);

  const idA = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    repository: sharedRepo,
    redis: redisA,
    now: clock.now,
    autoStartRelay: false,
  });
  const idB = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    repository: sharedRepo,
    redis: redisB,
    now: clock.now,
    autoStartRelay: false,
  });
  const portA = await idA.listen(0);
  const portB = await idB.listen(0);
  t.after(async () => {
    await idA.stop();
    await idB.stop();
  });

  const email = 'maya.lockout@saferoam.example';
  const password = 'CorrectHorseBatteryStaple!9';
  const reg = await jsonFetch(`http://127.0.0.1:${portA}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Maya Lin',
      email,
      phone: '+14155550101',
      password,
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  const login = (port, pwd, ip = '203.0.113.20') =>
    jsonFetch(`http://127.0.0.1:${port}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ email, password: pwd }),
    });

  // 3 failures on replica A + 1 failure on replica B = 4 (still not locked)
  assert.equal((await login(portA, 'wrong-1')).status, 401);
  assert.equal((await login(portA, 'wrong-2')).status, 401);
  assert.equal((await login(portA, 'wrong-3')).status, 401);
  assert.equal((await login(portB, 'wrong-4')).status, 401);

  // Advance 10 minutes (still inside 15-minute sliding window) and send 5th failure to replica B
  clock.advanceMs(10 * 60_000);
  const fifth = await login(portB, 'wrong-5');
  assert.equal(fifth.status, 401);

  // Even the CORRECT password is now locked out on BOTH replicas
  const lockedOnA = await login(portA, password);
  assert.equal(lockedOnA.status, 429);
  assert.ok(Number(lockedOnA.headers.get('retry-after')) >= 1);

  const lockedOnB = await login(portB, password, '198.51.100.99');
  assert.equal(lockedOnB.status, 429);

  // Redis keys must NEVER contain plaintext email or IP
  for (const key of resp.keys()) {
    assert.equal(key.includes(email), false);
    assert.equal(key.includes('maya.lockout'), false);
    assert.equal(key.includes('203.0.113.20'), false);
  }

  // Advance past the 15-minute lockout window; account unlocks automatically across replicas
  clock.advanceMs(15 * 60_000 + 1000);
  const okAfterUnlock = await login(portA, password);
  assert.equal(okAfterUnlock.status, 200);

  // Successful login clears prior failure counters across both replicas:
  // 4 new failures spread across A and B should NOT lock the account.
  assert.equal((await login(portA, 'bad-1')).status, 401);
  assert.equal((await login(portB, 'bad-2')).status, 401);
  assert.equal((await login(portA, 'bad-3')).status, 401);
  assert.equal((await login(portB, 'bad-4')).status, 401);
  assert.equal((await login(portB, password)).status, 200);
});

test('SR-11: per-IP lockout holds across two identity-service replicas', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const sharedRepo = new InMemoryIdentityRepository();
  const redisA = createRedisClient(resp.url, { connectionName: 'id-ip-a', commandTimeoutMs: 500 });
  const redisB = createRedisClient(resp.url, { connectionName: 'id-ip-b', commandTimeoutMs: 500 });
  t.after(async () => {
    await closeRedisClient(redisA);
    await closeRedisClient(redisB);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(redisA), waitForRedisReady(redisB)]);

  const idA = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    repository: sharedRepo,
    redis: redisA,
    now: clock.now,
    autoStartRelay: false,
  });
  const idB = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    repository: sharedRepo,
    redis: redisB,
    now: clock.now,
    autoStartRelay: false,
  });
  const portA = await idA.listen(0);
  const portB = await idB.listen(0);
  t.after(async () => {
    await idA.stop();
    await idB.stop();
  });

  const victimIp = '203.0.113.88';
  // Spread 20 failed attempts across distinct emails alternating between replica A and replica B
  for (let i = 0; i < 20; i += 1) {
    const port = i % 2 === 0 ? portA : portB;
    const res = await jsonFetch(`http://127.0.0.1:${port}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': victimIp },
      body: JSON.stringify({ email: `spray-${i}@example.com`, password: 'WrongPassword123!' }),
    });
    assert.equal(res.status, 401);
  }

  // 21st attempt from the same IP with a brand-new email is locked on BOTH replicas
  const blockedOnA = await jsonFetch(`http://127.0.0.1:${portA}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': victimIp },
    body: JSON.stringify({ email: 'fresh-user@example.com', password: 'WrongPassword123!' }),
  });
  assert.equal(blockedOnA.status, 429);

  const blockedOnB = await jsonFetch(`http://127.0.0.1:${portB}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': victimIp },
    body: JSON.stringify({ email: 'another-user@example.com', password: 'WrongPassword123!' }),
  });
  assert.equal(blockedOnB.status, 429);
});

test('SR-11: local_fallback outage mode degrades gracefully, keeps local limits active, exposes metrics, and recovers when Redis returns', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const gwRedis = createRedisClient(resp.url, { connectionName: 'gw-outage', commandTimeoutMs: 200 });
  const idRedis = createRedisClient(resp.url, { connectionName: 'id-outage', commandTimeoutMs: 200 });
  t.after(async () => {
    await closeRedisClient(gwRedis);
    await closeRedisClient(idRedis);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(gwRedis), waitForRedisReady(idRedis)]);

  const gateway = await withEnv({ RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW_MS: '10000' }, () =>
    createApiGatewayApp({
      port: 0,
      signingSecret: SIGNING_SECRET,
      internalAuthSecret: INTERNAL_SECRET,
      redis: gwRedis,
      redisOutageMode: 'local_fallback',
      now: clock.now,
    })
  );
  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    redis: idRedis,
    redisOutageMode: 'local_fallback',
    now: clock.now,
    autoStartRelay: false,
  });

  const gwPort = await gateway.listen(0);
  const idPort = await identity.listen(0);
  t.after(async () => {
    await gateway.stop();
    await identity.stop();
  });

  // Register user while Redis is healthy
  const email = 'outage.fallback@saferoam.example';
  const password = 'SafeFallbackPassword!1';
  const reg = await jsonFetch(`http://127.0.0.1:${idPort}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Outage User',
      email,
      phone: '+14155550102',
      password,
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  // Take Redis offline
  resp.setAvailable(false);

  // Gateway degrades to per-replica local sliding-window limiter with header signal
  const g1 = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`, {
    headers: { 'x-forwarded-for': '203.0.113.41' },
  });
  assert.equal(g1.status, 200);
  assert.equal(g1.headers.get('x-ratelimit-degraded'), 'true');

  const g2 = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`, {
    headers: { 'x-forwarded-for': '203.0.113.41' },
  });
  assert.equal(g2.status, 200);
  assert.equal(g2.headers.get('x-ratelimit-degraded'), 'true');

  const g3 = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`, {
    headers: { 'x-forwarded-for': '203.0.113.41' },
  });
  assert.equal(g3.status, 429);
  assert.equal(g3.headers.get('x-ratelimit-degraded'), 'true');

  const gwMetricsDown = await (await fetch(`http://127.0.0.1:${gwPort}/metrics`)).text();
  assert.match(gwMetricsDown, /saferoam_redis_available\{service="api-gateway"\} 0/);
  assert.match(gwMetricsDown, /saferoam_rate_limiter_redis_errors_total [1-9]\d*/);
  assert.match(gwMetricsDown, /saferoam_rate_limiter_degraded_total\{mode="local_fallback"\} [1-9]\d*/);

  // Identity service degrades to local fallback lockout WITHOUT leaking outage headers
  for (let i = 0; i < 5; i += 1) {
    const attempt = await jsonFetch(`http://127.0.0.1:${idPort}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.42' },
      body: JSON.stringify({ email, password: `wrong-${i}` }),
    });
    assert.equal(attempt.status, 401);
    assert.equal(attempt.headers.get('x-ratelimit-degraded'), null);
  }
  const lockedLocal = await jsonFetch(`http://127.0.0.1:${idPort}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.42' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(lockedLocal.status, 429);

  const idMetricsDown = await (await fetch(`http://127.0.0.1:${idPort}/metrics`)).text();
  assert.match(idMetricsDown, /saferoam_redis_available\{service="identity-service"\} 0/);
  assert.match(idMetricsDown, /saferoam_lockout_redis_errors_total [1-9]\d*/);

  // Restore Redis and verify automatic recovery
  resp.setAvailable(true);
  await Promise.all([waitForRedisReady(gwRedis), waitForRedisReady(idRedis)]);

  const recoveredGw = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`, {
    headers: { 'x-forwarded-for': '203.0.113.49' },
  });
  assert.equal(recoveredGw.status, 200);
  assert.equal(recoveredGw.headers.get('x-ratelimit-degraded'), null);

  const gwMetricsUp = await (await fetch(`http://127.0.0.1:${gwPort}/metrics`)).text();
  assert.match(gwMetricsUp, /saferoam_redis_available\{service="api-gateway"\} 1/);
});

test('SR-11: fail_closed outage mode blocks non-SOS requests with 503 while STILL accepting authenticated SOS and rejecting unauthenticated SOS', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const broker = new InMemoryEventBroker();
  const gwRedis = createRedisClient(resp.url, { connectionName: 'gw-closed', commandTimeoutMs: 200 });
  const idRedis = createRedisClient(resp.url, { connectionName: 'id-closed', commandTimeoutMs: 200 });
  t.after(async () => {
    await closeRedisClient(gwRedis);
    await closeRedisClient(idRedis);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(gwRedis), waitForRedisReady(idRedis)]);

  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    redis: idRedis,
    redisOutageMode: 'fail_closed',
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
  });
  const idPort = await identity.listen(0);

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: ENCRYPTION_KEY,
    identityServiceUrl: `http://127.0.0.1:${idPort}`,
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const jrPort = await journey.listen(0);

  const gateway = await withEnv({ RATE_LIMIT_MAX: '5', RATE_LIMIT_WINDOW_MS: '10000' }, () =>
    createApiGatewayApp({
      port: 0,
      signingSecret: SIGNING_SECRET,
      internalAuthSecret: INTERNAL_SECRET,
      redis: gwRedis,
      redisOutageMode: 'fail_closed',
      now: clock.now,
      upstreams: {
        identity: `http://127.0.0.1:${idPort}`,
        journey: `http://127.0.0.1:${jrPort}`,
      },
    })
  );
  const gwPort = await gateway.listen(0);
  t.after(async () => {
    await gateway.stop();
    await journey.stop();
    await identity.stop();
  });

  // Start an active journey while Redis is healthy
  const userId = `usr_${crypto.randomUUID()}`;
  const token = signSessionToken({ sub: userId, role: 'user' }, SIGNING_SECRET, 3600);
  const startRes = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/sessions/start`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'x-saferoam-client': 'android',
    },
    body: JSON.stringify({
      originLat: 37.7749,
      originLng: -122.4194,
      destAddress: 'Home',
      expectedDurationS: 1800,
    }),
  });
  assert.equal(startRes.status, 201);
  const sessionId = startRes.body.data.sessionId;
  assert.ok(sessionId);

  // Kill Redis completely
  resp.setAvailable(false);

  // Non-SOS gateway endpoint fails closed with 503
  const nonSos = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`);
  assert.equal(nonSos.status, 503);

  // fail_closed identity login fails closed with 503
  const loginClosed = await jsonFetch(`http://127.0.0.1:${idPort}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'nobody@saferoam.example', password: 'Password123!' }),
  });
  assert.equal(loginClosed.status, 503);

  // Unauthenticated SOS is still rejected with 401
  const unauthSos = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-client': 'android',
    },
    body: JSON.stringify({ latitude: 37.7749, longitude: -122.4194 }),
  });
  assert.equal(unauthSos.status, 401);

  // Authenticated SOS MUST still be accepted even while Redis is down and fail_closed!
  const authSos = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      'x-saferoam-client': 'android',
    },
    body: JSON.stringify({ latitude: 37.7749, longitude: -122.4194 }),
  });
  assert.equal(authSos.status, 201);
  assert.ok(authSos.body.data.alertId);
  assert.equal(authSos.body.data.deliveryStatus, 'dispatched');
});

test('SR-11: fail_open outage mode permits requests with degraded header when Redis is down', async (t) => {
  const resp = await createTestRespServer();
  const clock = createControlledClock();
  const gwRedis = createRedisClient(resp.url, { connectionName: 'gw-open', commandTimeoutMs: 200 });
  const idRedis = createRedisClient(resp.url, { connectionName: 'id-open', commandTimeoutMs: 200 });
  t.after(async () => {
    await closeRedisClient(gwRedis);
    await closeRedisClient(idRedis);
    await resp.close();
  });
  await Promise.all([waitForRedisReady(gwRedis), waitForRedisReady(idRedis)]);

  const gateway = await withEnv({ RATE_LIMIT_MAX: '1', RATE_LIMIT_WINDOW_MS: '10000' }, () =>
    createApiGatewayApp({
      port: 0,
      signingSecret: SIGNING_SECRET,
      internalAuthSecret: INTERNAL_SECRET,
      redis: gwRedis,
      redisOutageMode: 'fail_open',
      now: clock.now,
    })
  );
  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    redis: idRedis,
    redisOutageMode: 'fail_open',
    now: clock.now,
    autoStartRelay: false,
  });

  const gwPort = await gateway.listen(0);
  const idPort = await identity.listen(0);
  t.after(async () => {
    await gateway.stop();
    await identity.stop();
  });

  resp.setAvailable(false);

  // Exceeds RATE_LIMIT_MAX=1, yet fail_open permits both requests with degraded header
  for (let i = 0; i < 3; i += 1) {
    const res = await jsonFetch(`http://127.0.0.1:${gwPort}/api/v1/config/client`, {
      headers: { 'x-forwarded-for': '203.0.113.99' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-ratelimit-degraded'), 'true');
  }

  // Identity service returns normal 401 (never 429 or 503) under fail_open
  for (let i = 0; i < 6; i += 1) {
    const res = await jsonFetch(`http://127.0.0.1:${idPort}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.99' },
      body: JSON.stringify({ email: 'open@saferoam.example', password: `wrong-${i}` }),
    });
    assert.equal(res.status, 401);
  }
});

test('SR-11: production startup fails when REDIS_URL is unset while test/dev keep in-memory fallback', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevRedisUrl = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;

    process.env.NODE_ENV = 'production';
    assert.throws(
      () =>
        createApiGatewayApp({
          signingSecret: SIGNING_SECRET,
          internalAuthSecret: INTERNAL_SECRET,
          redisUrl: '',
        }),
      /Missing required REDIS_URL in production/
    );
    assert.throws(
      () =>
        createIdentityApp({
          signingSecret: SIGNING_SECRET,
          internalAuthSecret: INTERNAL_SECRET,
          mfaEncryptionKey: MFA_KEY,
          redisUrl: '',
          autoStartRelay: false,
        }),
      /Missing required REDIS_URL in production/
    );

    // Non-production modes keep in-memory fallback cleanly
    for (const envMode of ['test', 'development']) {
      process.env.NODE_ENV = envMode;
      const gw = createApiGatewayApp({
        signingSecret: SIGNING_SECRET,
        internalAuthSecret: INTERNAL_SECRET,
        redisUrl: '',
      });
      assert.equal(gw.redisRateLimiter, null);

      const id = createIdentityApp({
        signingSecret: SIGNING_SECRET,
        internalAuthSecret: INTERNAL_SECRET,
        mfaEncryptionKey: MFA_KEY,
        redisUrl: '',
        autoStartRelay: false,
      });
      assert.ok(id);
    }
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedisUrl;
  }
});
