import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { env } from '../config/env.js';

export interface EncryptedEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  keyId: string;
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function encryptBytes(plaintext: Buffer): EncryptedEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', env.DATA_ENCRYPTION_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    version: 1,
    algorithm: 'aes-256-gcm',
    keyId: env.DATA_ENCRYPTION_KEY_ID,
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptBytes(envelope: EncryptedEnvelope): Buffer {
  if (envelope.version !== 1 || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('Unsupported encrypted envelope version or algorithm.');
  }
  if (envelope.keyId !== env.DATA_ENCRYPTION_KEY_ID) {
    throw new Error(`Encryption key ${envelope.keyId} is not loaded.`);
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    env.DATA_ENCRYPTION_KEY,
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
}

export function encryptJson(value: unknown): EncryptedEnvelope {
  return encryptBytes(Buffer.from(JSON.stringify(value), 'utf8'));
}

export function decryptJson<T>(envelope: EncryptedEnvelope): T {
  return JSON.parse(decryptBytes(envelope).toString('utf8')) as T;
}
