import http from 'node:http';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { signGatewayIdentityHeaders } from '../../packages/contracts/dist/index.js';
import { createJourneyApp } from '../../services/journey-service/dist/app.js';
import { InMemoryJourneyRepository } from '../../services/journey-service/dist/infrastructure/repositories.js';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

async function run() {
  const repository = new InMemoryJourneyRepository();
  const internalToken = 'probe-internal-token-0123456789-abcdef-ghij';
  const { server, stop } = createJourneyApp({
    repository,
    encryptionKey: crypto.randomBytes(32),
    internalAuthSecret: internalToken,
    kafkaBrokers: [],
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const userId = '00000000-0000-4000-8000-000000000099';
  const headers = {
    'Content-Type': 'application/json',
    ...signGatewayIdentityHeaders(
      { userId, role: 'user', name: 'Load Probe' },
      internalToken
    ),
  };

  const started = await fetch(`${baseUrl}/sessions/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ durationMinutes: 60, clientPlatform: 'web', destAddress: 'Probe' }),
  });
  const startJson = await started.json();
  const sessionId = startJson.data?.sessionId;
  if (!sessionId) {
    throw new Error(`Failed to start session: ${started.status} ${JSON.stringify(startJson)}`);
  }

  const totalSingle = 400;
  const concurrency = 25;
  const latencies = [];
  let errors = 0;
  const sampleKey = 'probe-replay-key-1';

  const t0 = performance.now();
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const i = nextIdx;
      nextIdx += 1;
      if (i >= totalSingle) return;
      const s = performance.now();
      const res = await fetch(`${baseUrl}/sessions/${sessionId}/ping`, {
        method: 'POST',
        headers: {
          ...headers,
          'x-idempotency-key': i === 0 ? sampleKey : `probe-ping-${i}`,
        },
        body: JSON.stringify({
          lat: 12.9716 + (i % 100) * 0.0001,
          lng: 77.5946 + (i % 100) * 0.0001,
          accuracy: 10,
          speed: 3.2,
          timestamp: Date.now(),
        }),
      });
      latencies.push(performance.now() - s);
      if (res.status < 200 || res.status >= 300) errors += 1;
      await res.arrayBuffer();
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (performance.now() - t0) / 1000;

  // Verify idempotent replay does not increment pingCount
  const beforeReplay = (await repository.findSessionById(sessionId))?.pingCount ?? null;
  const replay = await fetch(`${baseUrl}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: { ...headers, 'x-idempotency-key': sampleKey },
    body: JSON.stringify({ lat: 12.9716, lng: 77.5946, accuracy: 10, timestamp: Date.now() }),
  });
  await replay.arrayBuffer();
  const afterReplay = (await repository.findSessionById(sessionId))?.pingCount ?? null;

  // Measure batch ping (100 pings)
  const batchPings = Array.from({ length: 100 }, (_, i) => ({
    idempotencyKey: `probe-batch-${i}`,
    lat: 12.97 + i * 0.0001,
    lng: 77.59 + i * 0.0001,
    accuracy: 8,
    timestamp: Date.now() - (100 - i) * 1000,
  }));
  const bs = performance.now();
  const batchRes = await fetch(`${baseUrl}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ pings: batchPings }),
  });
  const batchMs = Number((performance.now() - bs).toFixed(2));
  const batchBody = await batchRes.json();

  const sorted = [...latencies].sort((a, b) => a - b);
  const storedSession = await repository.findSessionById(sessionId);
  console.log(
    JSON.stringify(
      {
        singlePings: totalSingle,
        concurrency,
        throughputRps: Number((totalSingle / elapsedSec).toFixed(1)),
        errors,
        errorRate: Number((errors / totalSingle).toFixed(4)),
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
        replayStatus: replay.status,
        replaySuppressedDuplicate: beforeReplay === afterReplay,
        batchStatus: batchRes.status,
        batchDurationMs: batchMs,
        batchAccepted: batchBody.data?.accepted ?? batchBody.data?.processed ?? null,
        storedPingCount: storedSession?.pingCount ?? null,
      },
      null,
      2
    )
  );

  await stop();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
