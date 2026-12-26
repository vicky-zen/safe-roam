import crypto from 'node:crypto';

export const AUDIT_CHAIN_GENESIS_HASH = '0'.repeat(64);
export const AUDIT_CHAIN_VERSION = 1;

export interface AuditChainFields {
  readonly chainVersion: number;
  readonly seq: number;
  readonly id: string;
  readonly actorId: string;
  readonly actorRole: string;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly outcome: string;
  readonly metadata?: Record<string, unknown> | null;
  readonly recordedAt: string;
}

export interface ChainedAuditEntry extends AuditChainFields {
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface AuditChainVerificationResult {
  readonly valid: boolean;
  readonly checkedCount: number;
  readonly algorithm: 'hmac-sha256' | 'sha256';
  readonly genesisHash: string;
  readonly headHash: string | null;
  readonly headSeq: number;
  readonly brokenAtId: string | null;
  readonly brokenAtSeq: number | null;
  readonly reason: string | null;
}

/**
 * Produces deterministic key-sorted JSON so equivalent metadata objects hash identically
 * regardless of PostgreSQL JSONB key ordering.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(String(value));
}

export function resolveAuditChainHmacKey(explicit?: string): string | undefined {
  const key = (explicit ?? process.env.AUDIT_CHAIN_HMAC_KEY ?? '').trim();
  return key.length > 0 ? key : undefined;
}

export function computeAuditEntryHash(
  entry: AuditChainFields,
  prevHash: string,
  hmacKey?: string
): string {
  const canonicalPayload = canonicalizeJson({
    chainVersion: entry.chainVersion,
    seq: entry.seq,
    id: entry.id,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    outcome: entry.outcome,
    metadata: entry.metadata ?? null,
    recordedAt: entry.recordedAt,
    prevHash,
  });

  if (hmacKey) {
    return crypto.createHmac('sha256', hmacKey).update(canonicalPayload, 'utf8').digest('hex');
  }
  return crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}

function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function verifyAuditLogChain(
  entries: readonly ChainedAuditEntry[],
  hmacKey?: string
): AuditChainVerificationResult {
  const algorithm = hmacKey ? 'hmac-sha256' : 'sha256';
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);

  if (sorted.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      algorithm,
      genesisHash: AUDIT_CHAIN_GENESIS_HASH,
      headHash: null,
      headSeq: 0,
      brokenAtId: null,
      brokenAtSeq: null,
      reason: null,
    };
  }

  let expectedPrevHash = AUDIT_CHAIN_GENESIS_HASH;
  let expectedSeq = 1;

  for (const entry of sorted) {
    if (entry.seq !== expectedSeq) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        algorithm,
        genesisHash: AUDIT_CHAIN_GENESIS_HASH,
        headHash: expectedPrevHash === AUDIT_CHAIN_GENESIS_HASH ? null : expectedPrevHash,
        headSeq: expectedSeq - 1,
        brokenAtId: entry.id,
        brokenAtSeq: entry.seq,
        reason: `Sequence gap or duplicate detected: expected seq ${expectedSeq}, found ${entry.seq}.`,
      };
    }

    if (!hashesEqual(entry.prevHash ?? '', expectedPrevHash)) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        algorithm,
        genesisHash: AUDIT_CHAIN_GENESIS_HASH,
        headHash: expectedPrevHash === AUDIT_CHAIN_GENESIS_HASH ? null : expectedPrevHash,
        headSeq: expectedSeq - 1,
        brokenAtId: entry.id,
        brokenAtSeq: entry.seq,
        reason: `Broken prev_hash link at seq ${entry.seq}.`,
      };
    }

    const recomputed = computeAuditEntryHash(entry, expectedPrevHash, hmacKey);
    if (!hashesEqual(entry.entryHash ?? '', recomputed)) {
      return {
        valid: false,
        checkedCount: expectedSeq - 1,
        algorithm,
        genesisHash: AUDIT_CHAIN_GENESIS_HASH,
        headHash: expectedPrevHash === AUDIT_CHAIN_GENESIS_HASH ? null : expectedPrevHash,
        headSeq: expectedSeq - 1,
        brokenAtId: entry.id,
        brokenAtSeq: entry.seq,
        reason: `Entry hash mismatch at seq ${entry.seq} (record content was modified).`,
      };
    }

    expectedPrevHash = entry.entryHash;
    expectedSeq += 1;
  }

  return {
    valid: true,
    checkedCount: sorted.length,
    algorithm,
    genesisHash: AUDIT_CHAIN_GENESIS_HASH,
    headHash: expectedPrevHash,
    headSeq: sorted.length,
    brokenAtId: null,
    brokenAtSeq: null,
    reason: null,
  };
}
