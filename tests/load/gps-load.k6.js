import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

/**
 * SafeRoam GPS Telemetry Load Test (k6)
 *
 * Scenarios:
 *  - smoke:     2 VUs for 30s (sanity)
 *  - ramp:      ramping 0 -> 100 -> 250 -> 0 VUs sending single GPS pings
 *  - spike:     sudden burst to 400 VUs simulating city-wide rush hour
 *  - batch:     offline-reconnect clients replaying 25-100 queued pings per batch
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:8080 SESSION_TOKEN=<jwt> SESSION_ID=<uuid> \
 *     k6 run tests/load/gps-load.k6.js
 */

const pingLatency = new Trend('gps_ping_latency_ms', true);
const batchLatency = new Trend('gps_batch_latency_ms', true);
const pingErrors = new Rate('gps_ping_error_rate');
const idempotentReplays = new Counter('gps_idempotent_replays');

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8080';
const SESSION_TOKEN = __ENV.SESSION_TOKEN || '';
const SESSION_ID = __ENV.SESSION_ID || '00000000-0000-4000-8000-000000000001';
const SCENARIO = __ENV.SCENARIO || 'all';

const allScenarios = {
  smoke: {
    executor: 'constant-vus',
    vus: 2,
    duration: '30s',
    exec: 'sendSinglePing',
  },
  ramp: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: '1m', target: 100 },
      { duration: '2m', target: 250 },
      { duration: '1m', target: 0 },
    ],
    startTime: '35s',
    exec: 'sendSinglePing',
  },
  spike: {
    executor: 'ramping-arrival-rate',
    startRate: 20,
    timeUnit: '1s',
    preAllocatedVUs: 200,
    maxVUs: 450,
    stages: [
      { duration: '20s', target: 400 },
      { duration: '40s', target: 400 },
      { duration: '20s', target: 20 },
    ],
    startTime: '4m40s',
    exec: 'sendSinglePing',
  },
  batch_reconnect: {
    executor: 'constant-arrival-rate',
    rate: 15,
    timeUnit: '1s',
    duration: '1m',
    preAllocatedVUs: 40,
    maxVUs: 100,
    startTime: '6m10s',
    exec: 'sendBatchPings',
  },
};

export const options = {
  scenarios: SCENARIO === 'all' ? allScenarios : { [SCENARIO]: allScenarios[SCENARIO] },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    gps_ping_error_rate: ['rate<0.01'],
    gps_ping_latency_ms: ['p(95)<250', 'p(99)<600'],
    gps_batch_latency_ms: ['p(95)<600', 'p(99)<1200'],
  },
};

function authHeaders(idempotencyKey) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Idempotency-Key': idempotencyKey,
  };
  if (SESSION_TOKEN) {
    headers['Cookie'] = `sr_session=${SESSION_TOKEN}`;
  }
  return headers;
}

function randomCoord(base, spread) {
  return Number((base + (Math.random() - 0.5) * spread).toFixed(6));
}

export function sendSinglePing() {
  const idemKey = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const payload = JSON.stringify({
    lat: randomCoord(12.9716, 0.08),
    lng: randomCoord(77.5946, 0.08),
    accuracy: 8 + Math.random() * 12,
    speed: 1.2 + Math.random() * 8.0,
    heading: Math.floor(Math.random() * 360),
    batteryLevel: Math.max(5, 100 - (__ITER % 80)),
    timestamp: Date.now(),
  });

  const url = `${BASE_URL}/api/v1/sessions/${SESSION_ID}/ping`;
  const res = http.post(url, payload, { headers: authHeaders(idemKey), tags: { endpoint: 'single_ping' } });
  pingLatency.add(res.timings.duration);

  const ok = check(res, {
    'single ping status is 200 or 202': (r) => r.status === 200 || r.status === 202,
  });
  pingErrors.add(!ok);

  // Every 20th request, replay the same idempotency key to verify duplicate suppression
  if (__ITER % 20 === 0 && ok) {
    const replay = http.post(url, payload, { headers: authHeaders(idemKey), tags: { endpoint: 'replay_ping' } });
    if (check(replay, { 'replay returns 200/202': (r) => r.status === 200 || r.status === 202 })) {
      idempotentReplays.add(1);
    }
  }

  sleep(0.25);
}

export function sendBatchPings() {
  const count = 25 + (__ITER % 76); // 25..100 pings per reconnect batch
  const now = Date.now();
  const pings = [];
  for (let i = 0; i < count; i += 1) {
    pings.push({
      idempotencyKey: `k6-batch-${__VU}-${__ITER}-${i}-${now}`,
      lat: randomCoord(12.9716, 0.05),
      lng: randomCoord(77.5946, 0.05),
      accuracy: 10,
      speed: 2.5,
      timestamp: now - (count - i) * 5000,
    });
  }

  const res = http.post(
    `${BASE_URL}/api/v1/sessions/${SESSION_ID}/pings/batch`,
    JSON.stringify({ pings }),
    {
      headers: authHeaders(`k6-batch-req-${__VU}-${__ITER}-${now}`),
      tags: { endpoint: 'batch_ping' },
    }
  );
  batchLatency.add(res.timings.duration);
  const ok = check(res, {
    'batch ping status is 200 or 202': (r) => r.status === 200 || r.status === 202,
  });
  pingErrors.add(!ok);
}
