import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson, type EncryptedEnvelope } from './encryption.service.js';

describe('AES-256-GCM envelopes', () => {
  it('round-trips private telemetry', () => {
    const value = { lat: 12.9716, lng: 77.5946, speed: 3.2 };
    expect(decryptJson(encryptJson(value))).toEqual(value);
  });

  it('rejects ciphertext tampering', () => {
    const envelope = encryptJson({ lat: 12.9716 });
    const tampered: EncryptedEnvelope = {
      ...envelope,
      ciphertext: `${envelope.ciphertext.slice(0, -2)}AA`,
    };
    expect(() => decryptJson(tampered)).toThrow();
  });

  it('rejects an unavailable key version', () => {
    const envelope = encryptJson({ lat: 12.9716 });
    expect(() => decryptJson({ ...envelope, keyId: 'unknown' })).toThrow(/not loaded/);
  });
});
