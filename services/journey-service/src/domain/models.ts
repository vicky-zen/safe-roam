import crypto from 'node:crypto';

export interface EncryptedEnvelope {
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface TravelSession {
  sessionId: string;
  userId: string;
  status: 'active' | 'completed';
  clientPlatform: 'android' | 'ios_pwa' | 'web';
  startedAt: string;
  expectedEndAt: string | null;
  destAddress: string | null;
  snoozedUntil: number | null;
  encryptedLastLocation: EncryptedEnvelope | null;
  lastPingAt: string | null;
  pingCount: number;
  shareTokenHash: string;
  endedShareTokenHash?: string | null;
  endedAt?: string | null;
  hasAlert: boolean;
}

export type CheckinStatus = 'pending' | 'reminded' | 'confirmed' | 'cancelled' | 'missed';

export interface Checkin {
  id: string;
  userId: string;
  deadline: string;
  message: string | null;
  contactIds: string[];
  status: CheckinStatus;
  reminderAt: string | null;
  remindedAt: string | null;
  missedAt: string | null;
  escalatedAlertId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListSessionsOptions {
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface AdminListSessionsOptions extends ListSessionsOptions {
  readonly status?: 'active' | 'completed';
  readonly userId?: string;
}

export interface JourneyRepository {
  createSession(session: TravelSession): Promise<TravelSession>;
  findSessionById(sessionId: string): Promise<TravelSession | null>;
  findSessionByIdForUpdate?(sessionId: string): Promise<TravelSession | null>;
  findActiveSessionByUser(userId: string): Promise<TravelSession | null>;
  findActiveSessionByShareTokenHash(tokenHash: string): Promise<TravelSession | null>;
  findEndedSessionByShareTokenHash?(tokenHash: string, sinceIso: string): Promise<TravelSession | null>;
  clearExpiredEndedShareTokens?(cutoffIso: string): Promise<number>;
  listAllActiveSessions(): Promise<TravelSession[]>;
  listCompletedSessionsByUser(userId: string, options?: ListSessionsOptions): Promise<TravelSession[]>;
  listAllSessions(options?: AdminListSessionsOptions): Promise<TravelSession[]>;
  countSessions(options?: { readonly status?: 'active' | 'completed'; readonly userId?: string }): Promise<number>;
  updateSession(session: TravelSession): Promise<void>;
  hasProcessedPingKey(idempotencyKey: string): Promise<boolean>;
  recordPingKey(idempotencyKey: string, sessionId: string): Promise<void>;
  tryRecordPingKey(idempotencyKey: string, sessionId: string): Promise<boolean>;
  deletePingKeys?(idempotencyKeys: readonly string[]): Promise<void>;
  findSosAlertIdByKey(idempotencyKey: string): Promise<string | null>;
  recordSosKey(
    idempotencyKey: string,
    sessionId: string,
    alertId: string
  ): Promise<{ alertId: string; inserted: boolean }>;
  listCheckinsByUser(userId: string): Promise<Checkin[]>;
  findCheckinById(checkinId: string): Promise<Checkin | null>;
  createCheckin(checkin: Checkin): Promise<Checkin>;
  updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed',
    updatedAt?: string
  ): Promise<Checkin | null>;
  claimDueReminders(nowIso: string, limit?: number): Promise<Checkin[]>;
  claimDueMissedCheckins(nowIso: string, limit?: number): Promise<Checkin[]>;
}

export class CoordinateCipher {
  constructor(
    private readonly key: Buffer,
    private readonly keyId = process.env.DATA_ENCRYPTION_KEY_ID ?? 'v1'
  ) {
    if (!Buffer.isBuffer(key) || key.length !== 32) {
      throw new Error(`CoordinateCipher requires a 32-byte AES-256 key (received ${key?.length ?? 0} bytes).`);
    }
  }

  public encrypt(lat: number, lng: number): EncryptedEnvelope {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = Buffer.from(JSON.stringify({ lat, lng }), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      keyId: this.keyId,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  public decrypt(env: EncryptedEnvelope): { lat: number; lng: number } {
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(env.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString('utf8')) as { lat: number; lng: number };
  }
}

export function hashShareToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}
