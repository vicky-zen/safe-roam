import {
  ForbiddenError,
  GoneError,
  ValidationError,
} from '@saferoam/contracts';
import {
  computePqcFingerprint,
  decapsulateMlKem,
  decryptPqcEnvelope,
  derivePqcSessionMaterial,
  generateMlKemKeypair,
  generatePqcKeyId,
  pendingKeyAad,
  PQC_DEFAULT_EVIDENCE_AAD,
  PQC_MODE_SPECS,
  PqcKeyWrapCipher,
  sessionKeyAad,
  verifyConfirmationMac,
  type PqcCipherMode,
  type PqcEnvelope,
  type PqcKemAlgorithm,
  type PqcKeyStore,
} from '../domain/pqc.js';

export const DEFAULT_PENDING_KEY_TTL_SECONDS = 300; // 5 minutes
export const DEFAULT_SESSION_KEY_TTL_SECONDS = 3600; // 1 hour

export interface PqcServiceOptions {
  readonly now?: () => number;
  readonly pendingKeyTtlSeconds?: number;
  readonly sessionKeyTtlSeconds?: number;
  readonly requirePqc?: boolean;
}

export interface IssuedPqcPublicKey {
  readonly keyId: string;
  readonly generationId: string;
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly nistStandard: string;
  readonly publicKeyBase64: string;
  readonly fingerprint: string;
  readonly expiresAt: string;
}

export interface PqcHandshakeResult {
  readonly verified: true;
  readonly keyId: string;
  readonly generationId: string;
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly fingerprint: string;
  readonly establishedAt: string;
  readonly expiresAt: string;
}

export interface VerifiedPqcDecryption {
  readonly plaintext: string;
  readonly keyId: string;
  readonly generationId: string;
  readonly mode: PqcCipherMode;
  readonly algorithm: PqcKemAlgorithm;
  readonly fingerprint: string;
}

export class PqcApplicationService {
  private readonly now: () => number;
  private readonly pendingKeyTtlMs: number;
  private readonly sessionKeyTtlMs: number;
  private readonly requirePqc: boolean;

  constructor(
    private readonly keyStore: PqcKeyStore,
    private readonly wrapCipher: PqcKeyWrapCipher,
    options: PqcServiceOptions = {}
  ) {
    this.now = options.now ?? (() => Date.now());
    const pendingS =
      options.pendingKeyTtlSeconds ??
      parseInt(process.env.PQC_PENDING_KEY_TTL_SECONDS ?? String(DEFAULT_PENDING_KEY_TTL_SECONDS), 10);
    const sessionS =
      options.sessionKeyTtlSeconds ??
      parseInt(process.env.PQC_SESSION_KEY_TTL_SECONDS ?? String(DEFAULT_SESSION_KEY_TTL_SECONDS), 10);

    this.pendingKeyTtlMs =
      Math.max(1, Number.isFinite(pendingS) ? pendingS : DEFAULT_PENDING_KEY_TTL_SECONDS) * 1000;
    this.sessionKeyTtlMs =
      Math.max(1, Number.isFinite(sessionS) ? sessionS : DEFAULT_SESSION_KEY_TTL_SECONDS) * 1000;
    this.requirePqc = options.requirePqc ?? process.env.PQC_ENFORCE_EVIDENCE === 'true';
  }

  public isPqcRequired(): boolean {
    return this.requirePqc;
  }

  public async issuePublicKey(
    mode: PqcCipherMode,
    ownerUserId: string | null
  ): Promise<IssuedPqcPublicKey> {
    const spec = PQC_MODE_SPECS[mode];
    const generation = await this.keyStore.getActiveGeneration();
    const { publicKey, secretKey } = generateMlKemKeypair(mode);
    const keyId = generatePqcKeyId();
    const nowMs = this.now();
    const expiresAtMs = nowMs + this.pendingKeyTtlMs;
    const fingerprint = computePqcFingerprint(publicKey, keyId);
    const aad = pendingKeyAad(keyId, mode, ownerUserId);

    try {
      const encryptedSecretKey = this.wrapCipher.wrap(secretKey, aad);
      await this.keyStore.savePendingKey({
        keyId,
        generationId: generation.generationId,
        mode,
        algorithm: spec.algorithm,
        ownerUserId,
        publicKeyBase64: Buffer.from(publicKey).toString('base64'),
        encryptedSecretKey,
        fingerprint,
        status: 'pending',
        createdAt: new Date(nowMs).toISOString(),
        expiresAt: expiresAtMs,
        consumedAt: null,
      });
    } finally {
      secretKey.fill(0);
    }

    return {
      keyId,
      generationId: generation.generationId,
      mode,
      algorithm: spec.algorithm,
      nistStandard: spec.nistStandard,
      publicKeyBase64: Buffer.from(publicKey).toString('base64'),
      fingerprint,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  public async completeHandshake(
    input: {
      readonly keyId: string;
      readonly mode: PqcCipherMode;
      readonly cipherTextBase64: string;
      readonly confirmationMac: string;
    },
    ownerUserId: string | null
  ): Promise<PqcHandshakeResult> {
    const nowMs = this.now();

    // Check ownership, expiry, and mode BEFORE consuming so an unauthorized caller cannot destroy someone else's key
    const peek = await this.keyStore.findPendingKey(input.keyId);
    if (!peek) {
      throw new ValidationError('Post-quantum key exchange session not found or already used. Retry handshake.');
    }
    if (peek.ownerUserId !== ownerUserId) {
      throw new ForbiddenError('Post-quantum key exchange session does not belong to this caller.');
    }
    if (peek.expiresAt <= nowMs) {
      await this.keyStore.consumePendingKey(input.keyId, ownerUserId, nowMs - 1);
      throw new GoneError('Post-quantum key exchange session expired. Retry handshake.');
    }
    if (peek.mode !== input.mode) {
      throw new ValidationError('Post-quantum cipher mode does not match issued key.');
    }

    const generation = await this.keyStore.getActiveGeneration();
    if (peek.generationId !== generation.generationId) {
      throw new GoneError('Post-quantum server key generation rotated. Retry handshake.');
    }

    // Atomically consume & wipe the stored encrypted private key (strict single-use forward secrecy)
    const pending = await this.keyStore.consumePendingKey(input.keyId, ownerUserId, nowMs);
    if (!pending) {
      throw new ValidationError('Post-quantum key exchange session already consumed or expired. Retry handshake.');
    }

    const skAad = pendingKeyAad(pending.keyId, pending.mode, pending.ownerUserId);
    let secretKeyBuf: Buffer | null = null;
    let sharedSecret: Uint8Array | null = null;
    let aesKey: Buffer | null = null;
    let expectedConfirm: Buffer | null = null;

    try {
      secretKeyBuf = this.wrapCipher.unwrap(pending.encryptedSecretKey, skAad);
      const secretKey = new Uint8Array(secretKeyBuf.buffer, secretKeyBuf.byteOffset, secretKeyBuf.byteLength);
      sharedSecret = decapsulateMlKem(pending.mode, input.cipherTextBase64, secretKey);

      const derived = derivePqcSessionMaterial(sharedSecret, pending.keyId);
      aesKey = derived.aesKey;
      expectedConfirm = derived.confirmationMac;

      if (!verifyConfirmationMac(expectedConfirm, input.confirmationMac)) {
        throw new ForbiddenError('Post-quantum key confirmation MAC mismatch.');
      }

      const establishedAt = new Date(nowMs).toISOString();
      const expiresAtMs = nowMs + this.sessionKeyTtlMs;
      const encryptedSessionKey = this.wrapCipher.wrap(
        aesKey,
        sessionKeyAad(pending.keyId, pending.mode, pending.ownerUserId)
      );

      await this.keyStore.saveSessionKey({
        keyId: pending.keyId,
        generationId: pending.generationId,
        mode: pending.mode,
        algorithm: pending.algorithm,
        ownerUserId: pending.ownerUserId,
        encryptedSessionKey,
        fingerprint: pending.fingerprint,
        establishedAt,
        expiresAt: expiresAtMs,
        revokedAt: null,
        revocationReason: null,
      });

      return {
        verified: true,
        keyId: pending.keyId,
        generationId: pending.generationId,
        mode: pending.mode,
        algorithm: pending.algorithm,
        fingerprint: pending.fingerprint,
        establishedAt,
        expiresAt: new Date(expiresAtMs).toISOString(),
      };
    } finally {
      secretKeyBuf?.fill(0);
      sharedSecret?.fill(0);
      aesKey?.fill(0);
      expectedConfirm?.fill(0);
    }
  }

  public async decryptAndVerifyEnvelope(
    userId: string,
    envelope: PqcEnvelope,
    aad: string = PQC_DEFAULT_EVIDENCE_AAD
  ): Promise<VerifiedPqcDecryption> {
    const session = await this.keyStore.findSessionKey(envelope.keyId);
    if (!session) {
      throw new ForbiddenError(
        'Post-quantum session key was not found or has been purged. Rotate session key and retry.'
      );
    }
    if (session.revokedAt) {
      throw new ForbiddenError(
        'Post-quantum session key has been revoked or rotated. Rotate session key and retry.'
      );
    }
    if (session.expiresAt <= this.now()) {
      throw new GoneError('Post-quantum session key expired. Rotate session key and retry.');
    }
    if (session.ownerUserId !== userId) {
      throw new ForbiddenError(
        'Post-quantum session key is not bound to the authenticated user. Re-run handshake while signed in.'
      );
    }
    if (session.mode !== envelope.alg) {
      throw new ForbiddenError('Post-quantum envelope cipher mode does not match negotiated session key.');
    }

    const generation = await this.keyStore.getActiveGeneration();
    if (session.generationId !== generation.generationId) {
      throw new ForbiddenError(
        'Post-quantum session key belongs to a rotated generation. Rotate session key and retry.'
      );
    }

    let aesKey: Buffer | null = null;
    try {
      aesKey = this.wrapCipher.unwrap(
        session.encryptedSessionKey,
        sessionKeyAad(session.keyId, session.mode, session.ownerUserId)
      );
      const plaintext = decryptPqcEnvelope(aesKey, envelope, aad);
      return {
        plaintext,
        keyId: session.keyId,
        generationId: session.generationId,
        mode: session.mode,
        algorithm: session.algorithm,
        fingerprint: session.fingerprint,
      };
    } finally {
      aesKey?.fill(0);
    }
  }

  public async rotateKeys(input: {
    readonly rotatedBy: string;
    readonly reason?: string;
    readonly revokeActiveSessions?: boolean;
  }) {
    return this.keyStore.rotateGeneration({
      rotatedBy: input.rotatedBy,
      reason: input.reason ?? 'manual_rotation',
      revokeActiveSessions: input.revokeActiveSessions ?? true,
      nowMs: this.now(),
    });
  }

  public async revokeUserKeys(userId: string, reason = 'user_rotation') {
    const revokedSessions = await this.keyStore.revokeUserSessionKeys(userId, reason, this.now());
    return { revokedSessions };
  }

  public async cleanupExpired(limit = 500) {
    return this.keyStore.cleanupExpired(this.now(), limit);
  }

  public async getStatus() {
    const [generation, counts] = await Promise.all([
      this.keyStore.getActiveGeneration(),
      this.keyStore.countActive(),
    ]);
    return {
      activeGenerationId: generation.generationId,
      rotatedAt: generation.rotatedAt,
      requirePqc: this.requirePqc,
      supportedModes: Object.values(PQC_MODE_SPECS).map((spec) => ({
        mode: spec.mode,
        algorithm: spec.algorithm,
        nistStandard: spec.nistStandard,
        publicKeyBytes: spec.publicKeyBytes,
        cipherTextBytes: spec.cipherTextBytes,
      })),
      wrapKeyId: this.wrapCipher.getKeyId(),
      pendingKeys: counts.pendingKeys,
      activeSessions: counts.activeSessions,
    };
  }
}
