import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CircuitBreaker,
  CircuitOpenError,
  MemoryCacheStore,
  SlidingWindowRateLimiter,
  UpstreamTimeoutError,
  withRetry,
  withTimeout,
} from '../packages/contracts/dist/index.js';

test('Resilience: CircuitBreaker transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED', async () => {
  let clock = 1_000;
  const breaker = new CircuitBreaker({
    name: 'journey-service',
    failureThreshold: 2,
    resetTimeoutMs: 5_000,
    halfOpenSuccessThreshold: 2,
    now: () => clock,
  });

  assert.equal(breaker.getState(), 'CLOSED');

  // 2 consecutive failures trip circuit OPEN
  await assert.rejects(() => breaker.execute(async () => { throw new Error('boom-1'); }));
  assert.equal(breaker.getState(), 'CLOSED');
  await assert.rejects(() => breaker.execute(async () => { throw new Error('boom-2'); }));
  assert.equal(breaker.getState(), 'OPEN');

  // Open circuit fails fast without calling upstream
  let calledWhileOpen = false;
  await assert.rejects(
    () =>
      breaker.execute(async () => {
        calledWhileOpen = true;
        return 'ok';
      }),
    (err) => err instanceof CircuitOpenError
  );
  assert.equal(calledWhileOpen, false);
  assert.equal(breaker.getSnapshot().totalRejected, 1);

  // Advance clock past resetTimeoutMs -> HALF_OPEN
  clock += 5_001;
  assert.equal(breaker.getState(), 'HALF_OPEN');

  // Two consecutive successes close the circuit again
  assert.equal(await breaker.execute(async () => 'probe-1'), 'probe-1');
  assert.equal(breaker.getState(), 'HALF_OPEN');
  assert.equal(await breaker.execute(async () => 'probe-2'), 'probe-2');
  assert.equal(breaker.getState(), 'CLOSED');
});

test('Resilience: CircuitBreaker re-opens immediately on HALF_OPEN probe failure', async () => {
  let clock = 10_000;
  const breaker = new CircuitBreaker({
    name: 'alerting-service',
    failureThreshold: 1,
    resetTimeoutMs: 3_000,
    now: () => clock,
  });

  await assert.rejects(() => breaker.execute(async () => { throw new Error('fail'); }));
  assert.equal(breaker.getState(), 'OPEN');

  clock += 3_000;
  assert.equal(breaker.getState(), 'HALF_OPEN');

  await assert.rejects(() => breaker.execute(async () => { throw new Error('still-down'); }));
  assert.equal(breaker.getState(), 'OPEN');
});

test('Resilience: withRetry applies exponential backoff with jitter and stops on non-retryable errors', async () => {
  const delays = [];
  let attempts = 0;

  const result = await withRetry(
    async (attempt) => {
      attempts = attempt;
      if (attempt < 3) throw new Error(`transient-${attempt}`);
      return 'recovered';
    },
    {
      maxAttempts: 4,
      baseDelayMs: 100,
      maxDelayMs: 500,
      jitterRatio: 0.5,
      random: () => 1, // deterministic upper bound
      sleep: async (ms) => {
        delays.push(ms);
      },
    }
  );

  assert.equal(result, 'recovered');
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 200]);

  // Non-retryable error aborts on first attempt
  let nonRetryAttempts = 0;
  await assert.rejects(
    () =>
      withRetry(
        async (attempt) => {
          nonRetryAttempts = attempt;
          throw new Error('fatal-400');
        },
        {
          maxAttempts: 4,
          isRetryable: () => false,
          sleep: async () => {},
        }
      ),
    /fatal-400/
  );
  assert.equal(nonRetryAttempts, 1);
});

test('Resilience: withTimeout aborts slow operations cleanly', async () => {
  const fast = await withTimeout('fast-op', 200, async () => 'done');
  assert.equal(fast, 'done');

  let aborted = false;
  await assert.rejects(
    () =>
      withTimeout('slow-op', 25, (signal) => {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
        return new Promise((resolve) => setTimeout(resolve, 500));
      }),
    (err) => err instanceof UpstreamTimeoutError
  );
  assert.equal(aborted, true);
});

test('Resilience: SlidingWindowRateLimiter and MemoryCacheStore TTL/LRU eviction', async () => {
  let clock = 50_000;
  const limiter = new SlidingWindowRateLimiter(2, 10_000, () => clock);

  assert.equal((await limiter.consume('10.0.0.1')).allowed, true);
  assert.equal((await limiter.consume('10.0.0.1')).allowed, true);
  assert.equal((await limiter.consume('10.0.0.1')).allowed, false);

  clock += 10_001;
  assert.equal((await limiter.consume('10.0.0.1')).allowed, true);

  const cache = new MemoryCacheStore(2, () => clock);
  await cache.set('a', 1, 5_000);
  await cache.set('b', 2, 5_000);
  assert.equal(await cache.get('a'), 1); // touch 'a' so 'b' is LRU
  await cache.set('c', 3, 5_000); // evicts 'b'
  assert.equal(await cache.get('b'), null);
  assert.equal(await cache.get('a'), 1);
  assert.equal(await cache.get('c'), 3);

  clock += 6_000; // TTL expires
  assert.equal(await cache.get('a'), null);
});
