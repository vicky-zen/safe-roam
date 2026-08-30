import { describe, expect, it } from 'vitest';
import { batchedPingSchema, snoozeSchema } from './sessions.validator.js';

describe('session production validators', () => {
  it.each([15, 30, 60])('accepts the supported %i-minute snooze', (durationMinutes) => {
    expect(snoozeSchema.validate({ durationMinutes }).error).toBeUndefined();
  });

  it.each([0, 10, 45, 61])('rejects unsupported %i-minute snooze values', (durationMinutes) => {
    expect(snoozeSchema.validate({ durationMinutes }).error).toBeDefined();
  });

  it('accepts an ordered idempotent offline ping batch', () => {
    const result = batchedPingSchema.validate({
      batchId: 'pwa:session:batch-1',
      pings: [{
        idempotencyKey: 'ping-00000001',
        capturedAt: '2026-08-30T05:00:00.000Z',
        ping: { lat: 12.9716, lng: 77.5946, accuracy: 8 },
      }],
    });
    expect(result.error).toBeUndefined();
  });

  it('rejects unknown batch and ping fields', () => {
    const result = batchedPingSchema.validate({
      batchId: 'pwa:session:batch-1',
      unexpected: true,
      pings: [{
        idempotencyKey: 'ping-00000001',
        capturedAt: '2026-08-30T05:00:00.000Z',
        ping: { lat: 12.9716, lng: 77.5946, secret: 'nope' },
      }],
    }, { abortEarly: false });
    expect(result.error?.details.map((detail) => detail.path.join('.'))).toEqual(expect.arrayContaining(['unexpected', 'pings.0.ping.secret']));
  });
});
