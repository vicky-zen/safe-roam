import crypto from 'node:crypto';
import { ml_kem1024, ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import {
  ForbiddenError,
  ValidationError,
} from '@saferoam/contracts';

export type PqcCipherMode = 'ML-KEM-768+AES-256-GCM' | 'ML-KEM-1024+AES-256-GCM';

export type PqcKemAlgorithm = 'ML-KEM-768' | 'ML-KEM-1024';

export type PqcKeyStatus = 'pending' | 'consumed' | 'rotated' | 'expired' | 'revoked';

export interface PqcModeSpec {
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly nistStandard: string;
  readonly publicKeyBytes: number;
  readonly secretKeyBytes: number;
  readonly cipherTextBytes: number;
  readonly sharedSecretBytes: number;
}

export const PQC_MODE_SPECS: Readonly<Record<PqcCipherMode, PqcModeSpec>> = Object.freeze({
  'ML-KEM-768+AES-256-GCM': {
    mode: 'ML-KEM-768+AES-256-GCM',
    algorithm: 'ML-KEM-768',
    nistStandard: 'NIST FIPS 203 (Level 3)',
    publicKeyBytes: 1184,
    secretKeyBytes: 2400,
    cipherTextBytes: 1088,
    sharedSecretBytes: 32,
  },
  'ML-KEM-1024+AES-256-GCM': {
    mode: 'ML-KEM-1024+AES-256-GCM',
    algorithm: 'ML-KEM-1024',
    nistStandard: 'NIST FIPS 203 (Level 5)',
    publicKeyBytes: 1568,
    secretKeyBytes: 3168,
    cipherTextBytes: 1568,
    sharedSecretBytes: 32,
  },
});

export const PQC_AES_KEY_INFO = 'saferoam-pqc-aes-256-gcm-v1';
export const PQC_KEY_CONFIRM_INFO = 'saferoam-pqc-key-confirm-v1';
export const PQC_DEFAULT_EVIDENCE_AAD = 'saferoam:evidence:v1';

export interface PqcEnvelope {
  readonly v: 1;
  readonly alg: PqcCipherMode;
  readonly keyId: string;
  readonly iv: string;
  readonly ct: string;
}

export interface PqcWrappedSecret {
  readonly version: 1;
  readonly keyId: string;
  readonly iv: string;
  readonly tag: string;
  readonly ciphertext: string;
}

export interface PqcPendingKeyRecord {
  readonly keyId: string;
  readonly generationId: string;
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly ownerUserId: string | null;
  readonly publicKeyBase64: string;
  readonly encryptedSecretKey: PqcWrappedSecret;
  readonly fingerprint: string;
  readonly status: PqcKeyStatus;
  readonly createdAt: string;
  readonly expiresAt: number; // epoch ms
  readonly consumedAt: string | null;
}

export interface PqcSessionKeyRecord {
  readonly keyId: string;
  readonly generationId: string;
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly ownerUserId: string | null;
  readonly encryptedSessionKey: PqcWrappedSecret;
  readonly fingerprint: string;
  readonly establishedAt: string;
  readonly expiresAt: number; // epoch ms
  readonly revokedAt: string | null;
  readonly revocationReason: string | null;
}

export interface PqcRotationState {
  readonly generationId: string;
  readonly rotatedAt: string;
  readonly rotatedBy: string;
  readonly reason: string | null;
}

export interface PqcKeyStore {
  getActiveGeneration(): Promise<PqcRotationState>;
  rotateGeneration(input: {
    readonly rotatedBy: string;
    readonly reason?: string | null;
    readonly revokeActiveSessions: boolean;
    readonly nowMs: number;
  }): Promise<{
    readonly generation: PqcRotationState;
    readonly revokedPendingKeys: number;
    readonly revokedSessionKeys: number;
  }>;
  savePendingKey(record: PqcPendingKeyRecord): Promise<void>;
  findPendingKey(keyId: string): Promise<PqcPendingKeyRecord | null>;
  consumePendingKey(
    keyId: string,
    ownerUserId: string | null,
    nowMs: number
  ): Promise<PqcPendingKeyRecord | null>;
  saveSessionKey(record: PqcSessionKeyRecord): Promise<void>;
  findSessionKey(keyId: string): Promise<PqcSessionKeyRecord | null>;
  revokeUserSessionKeys(userId: string, reason: string, nowMs: number): Promise<number>;
  cleanupExpired(nowMs: number, limit?: number): Promise<{
    readonly expiredPendingDeleted: number;
    readonly expiredSessionsDeleted: number;
  }>;
  countActive(): Promise<{
    readonly pendingKeys: number;
    readonly activeSessions: number;
  }>;
}

export function getKemImpl(mode: PqcCipherMode) {
  return mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
}

export function generatePqcKeyId(): string {
  return `pqc_${crypto.randomBytes(16).toString('hex')}`;
}

export function generatePqcGenerationId(): string {
  return `gen_${crypto.randomBytes(12).toString('hex')}`;
}

export function computePqcFingerprint(publicKey: Uint8Array, keyId: string): string {
  const keyIdBytes = Buffer.from(keyId, 'utf8');
  const digest = crypto
    .createHash('sha256')
    .update(Buffer.from(publicKey.buffer, publicKey.byteOffset, publicKey.byteLength))
    .update(keyIdBytes)
    .digest();
  return Array.from(digest.subarray(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export function derivePqcSessionMaterial(
  sharedSecret: Uint8Array,
  keyId: string
): { readonly aesKey: Buffer; readonly confirmationMac: Buffer } {
  const ikm = Buffer.from(sharedSecret.buffer, sharedSecret.byteOffset, sharedSecret.byteLength);
  const salt = Buffer.from(keyId, 'utf8');
  const aesKey = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from(PQC_AES_KEY_INFO, 'utf8'), 32)
  );
  const confirmationMac = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from(PQC_KEY_CONFIRM_INFO, 'utf8'), 32)
  );
  return { aesKey, confirmationMac };
}

export function verifyConfirmationMac(expected: Buffer, receivedBase64: string): boolean {
  let received: Buffer;
  try {
    received = Buffer.from(receivedBase64, 'base64');
  } catch {
    return false;
  }
  if (received.length !== expected.length || received.length !== 32) {
    return false;
  }
  return crypto.timingSafeEqual(received, expected);
}

/**
 * Generates an ML-KEM keypair via the maintained @noble/post-quantum FIPS 203 implementation.
 * Validates returned key lengths match NIST FIPS 203 parameter sets.
 */
export function generateMlKemKeypair(mode: PqcCipherMode): {
  readonly publicKey: Uint8Array;
  readonly secretKey: Uint8Array;
} {
  const spec = PQC_MODE_SPECS[mode];
  const kem = getKemImpl(mode);
  const { publicKey, secretKey } = kem.keygen();
  if (publicKey.length !== spec.publicKeyBytes || secretKey.length !== spec.secretKeyBytes) {
    secretKey.fill(0);
    throw new Error(`Unexpected ${spec.algorithm} key size from ML-KEM provider.`);
  }
  return { publicKey, secretKey };
}

/**
 * Decapsulates a client ML-KEM ciphertext using the server's ephemeral secret key.
 * Validates ciphertext length strictly before invoking the KEM primitive.
 */
export function decapsulateMlKem(
  mode: PqcCipherMode,
  cipherTextBase64: string,
  secretKey: Uint8Array
): Uint8Array {
  const spec = PQC_MODE_SPECS[mode];
  if (secretKey.length !== spec.secretKeyBytes) {
    throw new ValidationError(`Invalid ${spec.algorithm} secret key length.`);
  }
  const cipherTextBuf = Buffer.from(cipherTextBase64, 'base64');
  if (cipherTextBuf.length !== spec.cipherTextBytes) {
    throw new ValidationError(
      `Invalid ${spec.algorithm} ciphertext length (expected ${spec.cipherTextBytes} bytes, received ${cipherTextBuf.length}).`
    );
  }
  const kem = getKemImpl(mode);
  const cipherText = new Uint8Array(cipherTextBuf.buffer, cipherTextBuf.byteOffset, cipherTextBuf.byteLength);
  const sharedSecret = kem.decapsulate(cipherText, secretKey);
  if (sharedSecret.length !== spec.sharedSecretBytes) {
    sharedSecret.fill(0);
    throw new Error(`Unexpected ${spec.algorithm} shared secret length.`);
  }
  return sharedSecret;
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope produced with a verified ML-KEM session key.
 * Fails closed on IV length, auth tag mismatch, AAD mismatch, or invalid UTF-8 plaintext.
 */
export function decryptPqcEnvelope(
  aesKey: Buffer,
  envelope: PqcEnvelope,
  aad: string = PQC_DEFAULT_EVIDENCE_AAD
): string {
  if (aesKey.length !== 32) {
    throw new Error('PQC AES-256-GCM session key must be 32 bytes.');
  }
  const iv = Buffer.from(envelope.iv, 'base64');
  if (iv.length !== 12) {
    throw new ValidationError('Invalid pqcEnvelope IV length (expected 12 bytes).');
  }
  const combined = Buffer.from(envelope.ct, 'base64');
  if (combined.length < 16) {
    throw new ValidationError('Invalid pqcEnvelope ciphertext length.');
  }
  const tag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    throw new ForbiddenError(
      'Post-quantum encrypted evidence envelope failed authentication. Rotate your session key and retry.'
    );
  }
}

/**
 * Encrypts ML-KEM private keys and derived session AES keys at rest using a
 * dedicated HKDF-derived subkey from the service master key (never reusing the
 * evidence content encryption key directly).
 */
export class PqcKeyWrapCipher {
  private readonly wrapKey: Buffer;
  private readonly wrapKeyId: string;

  constructor(masterKey: Buffer, keyId = process.env.DATA_ENCRYPTION_KEY_ID ?? 'v1') {
    if (!Buffer.isBuffer(masterKey) || masterKey.length !== 32) {
      throw new Error(`PqcKeyWrapCipher requires a 32-byte master key (received ${masterKey?.length ?? 0} bytes).`);
    }
    this.wrapKey = Buffer.from(
      crypto.hkdfSync(
        'sha256',
        masterKey,
        Buffer.from(keyId, 'utf8'),
        Buffer.from('saferoam-pqc-key-wrap-v1', 'utf8'),
        32
      )
    );
    this.wrapKeyId = keyId;
  }

  public getKeyId(): string {
    return this.wrapKeyId;
  }

  public wrap(secret: Uint8Array | Buffer, aadContext: string): PqcWrappedSecret {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.wrapKey, iv, { authTagLength: 16 });
    cipher.setAAD(Buffer.from(aadContext, 'utf8'));
    const input = Buffer.isBuffer(secret)
      ? secret
      : Buffer.from(secret.buffer, secret.byteOffset, secret.byteLength);
    const ct = Buffer.concat([cipher.update(input), cipher.final()]);
    return {
      version: 1,
      keyId: this.wrapKeyId,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ct.toString('base64'),
    };
  }

  public unwrap(wrapped: PqcWrappedSecret, aadContext: string): Buffer {
    if (wrapped.version !== 1) {
      throw new Error(`Unsupported wrapped PQC key version: ${String(wrapped.version)}.`);
    }
    const iv = Buffer.from(wrapped.iv, 'base64');
    const tag = Buffer.from(wrapped.tag, 'base64');
    const ct = Buffer.from(wrapped.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.wrapKey, iv, { authTagLength: 16 });
    decipher.setAAD(Buffer.from(aadContext, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  }
}

export function pendingKeyAad(keyId: string, mode: PqcCipherMode, ownerUserId: string | null): string {
  return `saferoam:pqc-sk:${keyId}:${mode}:${ownerUserId ?? 'anon'}`;
}

export function sessionKeyAad(keyId: string, mode: PqcCipherMode, ownerUserId: string | null): string {
  return `saferoam:pqc-session:${keyId}:${mode}:${ownerUserId ?? 'anon'}`;
}
